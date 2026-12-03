import { Router, type Request, type Response } from 'express';
import type { PoolClient } from 'pg';
import { performance } from 'node:perf_hooks';
import { pool } from '../../database/client.js';
import {
    applyAdminSecurityHeaders,
    createEnforceAdminHttpsMiddleware,
    createRequireAdminOriginAndCsrf,
    extractAdminRequestId,
    requireAdminAuthentication,
} from '../../middlewares/adminAuth.middleware.js';
import { recordAdminAuditEvent } from '../../services/adminAuth/adminAuditService.js';
import { AdminAuthRateLimitError, AdminRateLimitService, AdminSecurityDependencyUnavailableError } from '../../services/adminAuth/adminRateLimitService.js';
import { parseAnalyticsQueryWindow } from '../../services/adminAnalytics/analyticsQueryUtils.js';
import { recordAnalyticsEvent } from '../../services/adminAnalytics/analyticsEventService.js';
import { usersDomain } from '../../services/platformManagement/accounts.js';
import { clubsDomain } from '../../services/platformManagement/clubs.js';
import { eventsDomain } from '../../services/platformManagement/events.js';
import { creatorsDomain } from '../../services/platformManagement/creators.js';
import { marketplaceDomain, readMarketplaceReviewPreview } from '../../services/platformManagement/marketplace.js';
import { certificatesDomain } from '../../services/platformManagement/certificates.js';
import { leaderboardsDomain } from '../../services/platformManagement/leaderboards.js';
import { connectionsDomain } from '../../services/platformManagement/connections.js';
import { addManagementActions, issueOperationProof, performManagementAction, readActionInput, readTarget, validateCurrentAction } from '../../services/platformManagement/operations.js';
import { buildDirectoryCsv, parseManagementFilters, readDirectory } from '../../services/platformManagement/query.js';
import { ManagementError, type Detail, type Domain, type Summary } from '../../services/platformManagement/types.js';

export const managementDomains = {
    users: usersDomain,
    clubs: clubsDomain,
    events: eventsDomain,
    creators: creatorsDomain,
    marketplace: marketplaceDomain,
    certificates: certificatesDomain,
    leaderboards: leaderboardsDomain,
    'connected-profiles': connectionsDomain,
} satisfies Record<string, Domain>;

type Module = keyof typeof managementDomains;
type AdminRequest = Request & { admin: NonNullable<Request['admin']> };

const summaryCache = new Map<string, { expires: number; value: Promise<Summary & { asOf: string }> }>();
const SUMMARY_TTL_MS = 30_000;

async function inTransaction<T>(fn: (db: PoolClient) => Promise<T>): Promise<T> {
    const db = await pool.connect();
    let discard = false;
    try {
        await db.query('BEGIN');
        await db.query("SET LOCAL statement_timeout = '4s'");
        await db.query("SET LOCAL lock_timeout = '2s'");
        const result = await fn(db);
        await db.query('COMMIT');
        return result;
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            discard = true;
        }
        throw error;
    } finally {
        db.release(discard);
    }
}

function moduleFrom(req: Request): Module {
    const slug = req.params.module;
    if (typeof slug !== 'string' || !Object.hasOwn(managementDomains, slug)) {
        throw new ManagementError(404, 'Management workspace unavailable.');
    }
    return slug as Module;
}

function recordId(raw: unknown): string {
    if (typeof raw !== 'string' || !/^[0-9a-zA-Z][a-zA-Z0-9:_-]{0,179}$/.test(raw)) {
        throw new ManagementError(400, 'Invalid record identifier.');
    }
    return raw;
}

function bodyFrom(req: AdminRequest): Record<string, unknown> {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        throw new ManagementError(400, 'A JSON object is required.');
    }
    return req.body;
}

function safeReferences(req: Request) {
    const match = (v: unknown, max: number) =>
        typeof v === 'string' && v.length <= max && /^[a-zA-Z0-9:_-]+$/.test(v) ? v : undefined;
    return {
        module: match(req.params.module, 32),
        targetId: match(req.params.id, 180),
        operation: match(req.params.action ?? req.body?.action, 64),
    };
}

function wrap(
    kind: 'read' | 'export' | 'reauthenticate' | 'execute',
    handler: (req: AdminRequest, res: Response, slug: Module, domain: Domain, requestId: string) => Promise<void>,
    auditedRead?: string,
) {
    return async (req: Request, res: Response) => {
        const requestId = extractAdminRequestId(req);
        res.setHeader('X-Request-ID', requestId);
        try {
            if (!req.admin) throw new ManagementError(401, 'Administrator authentication required.');
            const slug = moduleFrom(req);
            await AdminRateLimitService.checkManagementLimit(req.admin.adminId, kind);
            await handler(req as AdminRequest, res, slug, managementDomains[slug], requestId);
        } catch (err) {
            const status = err instanceof ManagementError ? err.status :
                err instanceof AdminAuthRateLimitError ? 429 :
                err instanceof AdminSecurityDependencyUnavailableError ? 503 :
                typeof err === 'object' && err && 'code' in err && ['40001', '40P01', '55P03'].includes(String(err.code)) ? 409 : 500;
            if ((kind !== 'read' || auditedRead) && req.admin) {
                const eventType = auditedRead ?? (kind === 'execute' ? 'action' : kind);
                await recordAdminAuditEvent({
                    adminId: req.admin.adminId,
                    requestId,
                    eventType: `admin.management.${eventType}`,
                    outcome: status === 403 || status === 429 ? 'blocked' : 'failure',
                    metadata: { ...safeReferences(req), status },
                });
            }
            if (err instanceof AdminAuthRateLimitError) res.setHeader('Retry-After', err.retryAfterSeconds);
            if (status === 500) {
                const sqlState = err && typeof err === 'object' && 'code' in err && /^[0-9A-Z]{5}$/.test(String(err.code))
                    ? String(err.code) : undefined;
                console.error('Admin management request failed', { requestId, ...safeReferences(req), sqlState });
            }
            const message = err instanceof ManagementError || err instanceof AdminAuthRateLimitError ? err.message :
                status === 409 ? 'The record changed or is busy. Refresh and try again.' :
                'Management data is temporarily unavailable.';
            res.status(status).json({ success: false, message });
        }
    };
}

async function readAuditHistory(db: PoolClient, slug: Module, id: string): Promise<Detail['tabs'][number]> {
    const result = await db.query(`
        SELECT id::text AS "Audit ID", created_at::text AS "Time", admin_id::text AS "Administrator",
               request_id AS "Request ID", outcome AS "Outcome", metadata->>'operation' AS "Operation",
               metadata->>'reason' AS "Reason", metadata->>'previousState' AS "Previous state",
               metadata->>'resultingState' AS "Resulting state", metadata->>'version' AS "Reviewed version"
        FROM orbix_admin.admin_audit_logs
        WHERE event_type = 'admin.management.action' AND metadata->>'module' = $1 AND metadata->>'targetId' = $2
        ORDER BY created_at DESC, id DESC LIMIT 50
    `, [slug, id]);
    return { title: 'Administrative history', rows: result.rows };
}

export function createAdminManagementRouter(): Router {
    const router = Router();
    const csrf = createRequireAdminOriginAndCsrf();
    router.use(applyAdminSecurityHeaders);
    router.use(createEnforceAdminHttpsMiddleware());
    router.use(requireAdminAuthentication());

    router.get('/:module/records', wrap('read', async (req, res, _slug, domain) => {
        const filters = parseManagementFilters(req.query);
        const data = await inTransaction((db) => readDirectory(db, domain, filters));
        res.json({ success: true, data });
    }));

    router.get('/:module/summary', wrap('read', async (req, res, slug, domain) => {
        const filters = parseManagementFilters(req.query);
        const window = parseAnalyticsQueryWindow(req);
        const from = filters.from ?? window.fromIso;
        const to = filters.to ?? window.toIso;
        if (from >= to || Date.parse(to) - Date.parse(from) > 366 * 86_400_000) {
            throw new ManagementError(400, 'Select a reporting period of at most one year.');
        }
        const key = JSON.stringify([slug, filters.from ?? window.preset, filters.to ?? window.preset, window.compare, window.timezone]);
        let cached = summaryCache.get(key);
        if (!cached || cached.expires <= performance.now()) {
            if (summaryCache.size >= 96) summaryCache.delete(summaryCache.keys().next().value!);
            const summaryFilters = parseManagementFilters({});
            const value = inTransaction((db) => domain.summary(db, {
                ...summaryFilters, from, to, timezone: window.timezone, compare: window.compare,
            })).then((summary) => ({
                ...summary,
                kpis: window.compare ? summary.kpis : summary.kpis.map(({ label, value }) => ({ label, value })),
                asOf: new Date().toISOString(),
            }));
            cached = { expires: performance.now() + SUMMARY_TTL_MS, value };
            summaryCache.set(key, cached);
            void value.catch(() => {
                if (summaryCache.get(key)?.value === value) summaryCache.delete(key);
            });
        }
        res.json({ success: true, data: await cached.value });
    }));

    router.post('/:module/export', csrf, wrap('export', async (req, res, slug, domain, requestId) => {
        const filters = parseManagementFilters(req.query);
        const data = await inTransaction(async (db) => {
            const results = await readDirectory(db, domain, filters, true);
            await recordAdminAuditEvent({
                adminId: req.admin.adminId, requestId, eventType: 'admin.management.export', outcome: 'success',
                metadata: { module: slug, view: filters.view || 'records', records: results.rows.length, truncated: results.hasMore },
            }, db);
            return results;
        });
        res.setHeader('Content-Disposition', `attachment; filename="orbix-${slug}.csv"`);
        res.setHeader('X-Export-Truncated', String(data.hasMore));
        res.type('text/csv').send(buildDirectoryCsv(data.rows));
    }));

    router.get('/:module/records/:id', wrap('read', async (req, res, slug, domain, requestId) => {
        const id = recordId(req.params.id);
        const detail = await inTransaction(async (db) => {
            const found = await domain.detail(db, id);
            if (!found) throw new ManagementError(404, 'Record unavailable.');
            const history = await readAuditHistory(db, slug, id);
            await recordAdminAuditEvent({
                adminId: req.admin.adminId, requestId, eventType: 'admin.management.detail', outcome: 'success',
                metadata: { module: slug, targetId: id },
            }, db, false);
            return addManagementActions({ ...found, tabs: [...found.tabs, history] });
        });
        res.json({ success: true, data: detail });
    }, 'detail'));

    router.get('/:module/records/:id/preview/:page', wrap('read', async (req, res, slug, _domain, requestId) => {
        if (slug !== 'marketplace') throw new ManagementError(404, 'This preview is unavailable.');
        const id = recordId(req.params.id);
        const { version } = req.query;
        const page = Number(req.params.page);
        if (typeof version !== 'string' || !version || version.length > 240 || !Number.isInteger(page) || page < 1 || page > 300) {
            throw new ManagementError(400, 'Select a valid document version and page.');
        }
        const image = await inTransaction(async (db) => {
            const preview = await readMarketplaceReviewPreview(db, id, version, page);
            if (!preview) throw new ManagementError(404, 'This preview is unavailable.');
            await recordAdminAuditEvent({
                adminId: req.admin.adminId, requestId, eventType: 'admin.management.preview', outcome: 'success',
                metadata: { module: slug, targetId: id, version, page },
            }, db, false);
            return preview;
        });
        res.type('image/jpeg').send(image);
    }, 'preview'));

    router.post('/:module/records/:id/reauthenticate', csrf, wrap('reauthenticate', async (req, res, slug, domain, requestId) => {
        const body = bodyFrom(req);
        const target = readTarget(slug, recordId(req.params.id), body.action, body.version);
        const proof = await inTransaction(async (db) => {
            validateCurrentAction(await domain.detail(db, target.id), target);
            const authorization = await issueOperationProof(db, req.admin, target, body.password, body.code);
            await recordAdminAuditEvent({
                adminId: req.admin.adminId, requestId, eventType: 'admin.management.reauthenticate', outcome: 'success',
                metadata: { module: slug, targetId: target.id, operation: target.action, version: target.version },
            }, db);
            return authorization;
        });
        res.json({ success: true, data: { proof } });
    }));

    router.post('/:module/records/:id/actions/:action', csrf, wrap('execute', async (req, res, slug, domain, requestId) => {
        const body = bodyFrom(req);
        const target = readTarget(slug, recordId(req.params.id), req.params.action, body.version);
        const command = readActionInput(body, target, req.admin.adminId);
        const result = await inTransaction((db) => performManagementAction(db, domain, req.admin, target, command,
            async (previousState, resultingState, impact) => recordAdminAuditEvent({
                adminId: req.admin.adminId, requestId, eventType: 'admin.management.action', outcome: 'success',
                metadata: {
                    module: slug, targetId: target.id, operation: target.action, version: target.version,
                    reason: command.input.reason, previousState, resultingState, impact,
                },
            }, db, false)));
        if (!result.repeated) {
            summaryCache.clear();
            void recordAnalyticsEvent({
                eventName: 'admin.auth.audit', subtitle: `${target.action} completed`, actorType: 'admin',
                actorRef: `adm:${req.admin.adminId.slice(0, 8)}`, correlationId: requestId,
                metadata: { outcome: 'success', adminAuditEvent: 'admin.management.action', module: slug },
            });
        }
        res.json({ success: true, data: result });
    }));
    return router;
}

export const adminManagementRouter = createAdminManagementRouter();
