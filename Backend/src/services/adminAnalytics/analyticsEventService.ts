import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import type { PoolClient } from "pg";
import type { LiveActivityEventDTO } from "../../../../shared/adminAnalytics/contracts.js";
import {
    ALLOWED_EVENT_MAP,
    PROHIBITED_METADATA_KEY_REGEX,
} from "../../../../shared/adminAnalytics/eventTaxonomy.js";
import { query } from "../../database/client.js";
import redis from "../../redis/client.js";

const LIVE_STREAM_KEY = "orbix:admin:live:events";
const LIVE_STREAM_MAXLEN = 5000;
const MAX_RECENT_IN_MEMORY = 250;

export const liveEventBus = new EventEmitter();
liveEventBus.setMaxListeners(100);

const recentLiveEventsBuffer: LiveActivityEventDTO[] = [];

const EMAIL_IN_VALUE_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

export interface SanitizedMetadataResult {
    clean: Record<string, string | number | boolean | null>;
    droppedPiiCount: number;
}

export function sanitizeAnalyticsMetadata(
    eventName: string,
    rawMetadata?: Record<string, unknown> | null,
): SanitizedMetadataResult {
    const schema = ALLOWED_EVENT_MAP.get(eventName);
    const allowedKeys = schema ? new Set(schema.allowedMetadataKeys) : new Set<string>();
    const clean: Record<string, string | number | boolean | null> = {};
    let droppedPiiCount = 0;

    if (!rawMetadata || typeof rawMetadata !== "object" || Array.isArray(rawMetadata)) {
        return { clean, droppedPiiCount };
    }

    for (const [key, val] of Object.entries(rawMetadata)) {
        if (PROHIBITED_METADATA_KEY_REGEX.test(key)) {
            droppedPiiCount += 1;
            continue;
        }
        if (schema && allowedKeys.size > 0 && !allowedKeys.has(key)) {
            continue;
        }
        if (val === null || val === undefined) {
            clean[key] = null;
            continue;
        }
        if (typeof val === "boolean") {
            clean[key] = val;
            continue;
        }
        if (typeof val === "number") {
            if (Number.isFinite(val)) {
                clean[key] = val;
            }
            continue;
        }
        if (typeof val === "string") {
            const stripped = val
                .replace(/[\u0000-\u001F\u007F]/g, " ")
                .replace(EMAIL_IN_VALUE_REGEX, "[redacted-email]")
                .trim()
                .slice(0, 160);
            clean[key] = stripped;
        }
    }

    return { clean, droppedPiiCount };
}

export interface RecordAnalyticsEventInput {
    eventName: string;
    subtitle?: string | undefined;
    title?: string | undefined;
    severity?: "info" | "warning" | "error" | "critical" | undefined;
    actorType?: LiveActivityEventDTO["actorType"] | undefined;
    actorRef?: string | null | undefined;
    entityType?: string | null | undefined;
    entityRef?: string | null | undefined;
    route?: string | null | undefined;
    statusCode?: number | null | undefined;
    durationMs?: number | null | undefined;
    correlationId?: string | null | undefined;
    source?: LiveActivityEventDTO["source"] | undefined;
    idempotencyKey?: string | null | undefined;
    occurredAt?: Date | string | undefined;
    metadata?: Record<string, unknown> | undefined;
}

function pushIntoMemoryRing(dto: LiveActivityEventDTO): void {
    recentLiveEventsBuffer.push(dto);
    if (recentLiveEventsBuffer.length > MAX_RECENT_IN_MEMORY) {
        recentLiveEventsBuffer.splice(0, recentLiveEventsBuffer.length - MAX_RECENT_IN_MEMORY);
    }
    liveEventBus.emit("event", dto);
}

function normalizeText(value: string | undefined | null, maxLen: number): string {
    if (!value) return "";
    return String(value)
        .replace(/[\u0000-\u001F\u007F]/g, " ")
        .replace(EMAIL_IN_VALUE_REGEX, "[redacted]")
        .trim()
        .slice(0, maxLen);
}

function sanitizeOpaqueRef(ref: string | undefined | null): string | null {
    if (!ref) return null;
    const clean = String(ref).replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 64);
    if (!clean) return null;
    return clean;
}

export async function recordIngestionQuality(params: {
    source: string;
    acceptedDelta: number;
    rejectedDelta: number;
    droppedPiiDelta: number;
    lastRejectionReason?: string | null;
}): Promise<void> {
    try {
        await query(
            `INSERT INTO orbix_analytics.ingestion_quality_log
                (bucket_hour, source, accepted_count, rejected_count, dropped_pii_fields, last_rejection_reason, updated_at)
             VALUES (date_trunc('hour', NOW()), $1, $2, $3, $4, $5, NOW())
             ON CONFLICT (bucket_hour, source) DO UPDATE SET
                accepted_count = orbix_analytics.ingestion_quality_log.accepted_count + EXCLUDED.accepted_count,
                rejected_count = orbix_analytics.ingestion_quality_log.rejected_count + EXCLUDED.rejected_count,
                dropped_pii_fields = orbix_analytics.ingestion_quality_log.dropped_pii_fields + EXCLUDED.dropped_pii_fields,
                last_rejection_reason = COALESCE(EXCLUDED.last_rejection_reason, orbix_analytics.ingestion_quality_log.last_rejection_reason),
                updated_at = NOW()`,
            [
                params.source.slice(0, 32),
                Math.max(0, Math.round(params.acceptedDelta)),
                Math.max(0, Math.round(params.rejectedDelta)),
                Math.max(0, Math.round(params.droppedPiiDelta)),
                params.lastRejectionReason ? params.lastRejectionReason.slice(0, 160) : null,
            ],
        );
    } catch {
        // Non-blocking metrics accounting
    }
}

export async function recordAnalyticsEvent(
    input: RecordAnalyticsEventInput,
    dbClient?: PoolClient,
): Promise<LiveActivityEventDTO | null> {
    const taxonomy = ALLOWED_EVENT_MAP.get(input.eventName);
    if (!taxonomy) {
        await recordIngestionQuality({
            source: input.source ?? "server",
            acceptedDelta: 0,
            rejectedDelta: 1,
            droppedPiiDelta: 0,
            lastRejectionReason: `unknown_event:${String(input.eventName).slice(0, 64)}`,
        });
        return null;
    }

    const { clean: cleanMetadata, droppedPiiCount } = sanitizeAnalyticsMetadata(input.eventName, input.metadata);
    const eventId = crypto.randomUUID();
    const title = normalizeText(input.title || taxonomy.titleTemplate, 180) || taxonomy.titleTemplate;
    const subtitle = normalizeText(input.subtitle || "", 260);
    const severity = input.severity ?? taxonomy.defaultSeverity;
    const actorType = input.actorType ?? "system";
    const actorRef = sanitizeOpaqueRef(input.actorRef);
    const entityType = sanitizeOpaqueRef(input.entityType);
    const entityRef = sanitizeOpaqueRef(input.entityRef);
    const route = normalizeText(input.route, 180) || null;
    const statusCode = typeof input.statusCode === "number" && Number.isFinite(input.statusCode)
        ? Math.round(input.statusCode)
        : null;
    const durationMs = typeof input.durationMs === "number" && Number.isFinite(input.durationMs)
        ? Math.max(0, Math.round(input.durationMs))
        : null;
    const correlationId = sanitizeOpaqueRef(input.correlationId);
    const source = input.source ?? taxonomy.source;
    const idempotencyKey = sanitizeOpaqueRef(input.idempotencyKey);
    const occurredAtDate = input.occurredAt instanceof Date
        ? input.occurredAt
        : typeof input.occurredAt === "string" && !Number.isNaN(Date.parse(input.occurredAt))
            ? new Date(input.occurredAt)
            : new Date();

    const exec = async (sql: string, params: unknown[]) => {
        if (dbClient) return dbClient.query(sql, params);
        return query(sql, params);
    };

    try {
        const res = await exec(
            `INSERT INTO orbix_analytics.analytics_events (
                event_id, idempotency_key, event_name, category, severity,
                title, subtitle, actor_type, actor_ref, entity_type, entity_ref,
                route, status_code, duration_ms, correlation_id, source, metadata, occurred_at
            ) VALUES (
                $1, $2, $3, $4, $5,
                $6, $7, $8, $9, $10, $11,
                $12, $13, $14, $15, $16, $17::jsonb, $18
            )
            ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
            RETURNING sequence_id, occurred_at`,
            [
                eventId,
                idempotencyKey,
                input.eventName,
                taxonomy.category,
                severity,
                title,
                subtitle,
                actorType,
                actorRef,
                entityType,
                entityRef,
                route,
                statusCode,
                durationMs,
                correlationId,
                source,
                JSON.stringify(cleanMetadata),
                occurredAtDate.toISOString(),
            ],
        );

        const row = res.rows[0];
        if (!row) {
            return null;
        }

        const sequenceId = Number(row.sequence_id);
        const dto: LiveActivityEventDTO = {
            streamId: String(sequenceId),
            sequenceId,
            eventId,
            eventName: input.eventName,
            category: taxonomy.category,
            severity,
            title,
            subtitle,
            actorType,
            actorRef,
            entityType,
            entityRef,
            route,
            statusCode,
            durationMs,
            correlationId,
            source,
            occurredAt: new Date(row.occurred_at).toISOString(),
            metadata: cleanMetadata,
        };

        if (droppedPiiCount > 0) {
            void recordIngestionQuality({
                source,
                acceptedDelta: 1,
                rejectedDelta: 0,
                droppedPiiDelta: droppedPiiCount,
            });
        }

        if (dbClient) {
            // Queue into durable outbox inside caller's transaction so uncommitted tx never streams phantom live events
            await dbClient.query(
                `INSERT INTO orbix_analytics.event_outbox (event_id, event_name, payload, status)
                 VALUES ($1, $2, $3::jsonb, 'pending')`,
                [eventId, input.eventName, JSON.stringify(dto)],
            );
        } else {
            publishLiveEvent(dto);
        }

        return dto;
    } catch {
        // Fallback so live feed degrades gracefully even before migration 107 runs in unit environments
        const fallbackSeq = Date.now();
        const dto: LiveActivityEventDTO = {
            streamId: String(fallbackSeq),
            sequenceId: fallbackSeq,
            eventId,
            eventName: input.eventName,
            category: taxonomy.category,
            severity,
            title,
            subtitle,
            actorType,
            actorRef,
            entityType,
            entityRef,
            route,
            statusCode,
            durationMs,
            correlationId,
            source,
            occurredAt: occurredAtDate.toISOString(),
            metadata: cleanMetadata,
        };
        if (!dbClient) {
            pushIntoMemoryRing(dto);
        }
        return dto;
    }
}

export function publishLiveEvent(dto: LiveActivityEventDTO): void {
    pushIntoMemoryRing(dto);
    if (redis && redis.status === "ready") {
        void redis
            .xadd(LIVE_STREAM_KEY, "MAXLEN", "~", String(LIVE_STREAM_MAXLEN), "*", "payload", JSON.stringify(dto))
            .catch(() => {});
    }
}

export async function fetchRecentLiveEvents(options: {
    limit?: number | undefined;
    afterSequenceId?: number | undefined;
    category?: string | undefined;
    severity?: string | undefined;
    search?: string | undefined;
}): Promise<LiveActivityEventDTO[]> {
    const limit = Math.min(200, Math.max(1, options.limit ?? 80));
    const afterSeq = options.afterSequenceId && Number.isFinite(options.afterSequenceId)
        ? Math.max(0, Math.trunc(options.afterSequenceId))
        : 0;

    try {
        const clauses: string[] = [];
        const params: unknown[] = [];

        if (afterSeq > 0) {
            params.push(afterSeq);
            clauses.push(`sequence_id > $${params.length}`);
        }
        if (options.category && options.category !== "all") {
            params.push(options.category);
            clauses.push(`category = $${params.length}`);
        }
        if (options.severity && options.severity !== "all") {
            params.push(options.severity);
            clauses.push(`severity = $${params.length}`);
        }
        if (options.search && options.search.trim()) {
            const pattern = `%${options.search.trim().slice(0, 80)}%`;
            params.push(pattern);
            const idx = params.length;
            clauses.push(`(title ILIKE $${idx} OR subtitle ILIKE $${idx} OR event_name ILIKE $${idx} OR COALESCE(route,'') ILIKE $${idx})`);
        }

        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
        params.push(limit);

        const orderSql = afterSeq > 0 ? "ORDER BY sequence_id ASC" : "ORDER BY sequence_id DESC";
        const res = await query(
            `SELECT sequence_id, event_id, event_name, category, severity, title, subtitle,
                    actor_type, actor_ref, entity_type, entity_ref, route, status_code, duration_ms,
                    correlation_id, source, metadata, occurred_at
             FROM orbix_analytics.analytics_events
             ${whereSql}
             ${orderSql}
             LIMIT $${params.length}`,
            params,
        );

        const items: LiveActivityEventDTO[] = res.rows.map((r: any) => ({
            streamId: String(r.sequence_id),
            sequenceId: Number(r.sequence_id),
            eventId: String(r.event_id),
            eventName: String(r.event_name),
            category: r.category,
            severity: r.severity,
            title: String(r.title),
            subtitle: String(r.subtitle || ""),
            actorType: r.actor_type,
            actorRef: r.actor_ref ?? null,
            entityType: r.entity_type ?? null,
            entityRef: r.entity_ref ?? null,
            route: r.route ?? null,
            statusCode: r.status_code !== null && r.status_code !== undefined ? Number(r.status_code) : null,
            durationMs: r.duration_ms !== null && r.duration_ms !== undefined ? Number(r.duration_ms) : null,
            correlationId: r.correlation_id ?? null,
            source: r.source,
            occurredAt: new Date(r.occurred_at).toISOString(),
            metadata: typeof r.metadata === "object" && r.metadata !== null ? r.metadata : {},
        }));

        return afterSeq > 0 ? items : items.reverse();
    } catch {
        // Return bounded in-memory ring events if DB unavailable
        return recentLiveEventsBuffer
            .filter((e) => (afterSeq > 0 ? e.sequenceId > afterSeq : true))
            .filter((e) => (!options.category || options.category === "all" ? true : e.category === options.category))
            .filter((e) => (!options.severity || options.severity === "all" ? true : e.severity === options.severity))
            .slice(-limit);
    }
}
