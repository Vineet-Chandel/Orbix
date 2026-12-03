import { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import type { PoolClient } from "pg";
import { pool } from "../../database/client.js";
import {
    applyAdminSecurityHeaders,
    createEnforceAdminHttpsMiddleware,
    createRequireAdminOriginAndCsrf,
    extractAdminRequestId,
    requireAdminAuthentication,
} from "../../middlewares/adminAuth.middleware.js";
import { recordAdminAuditEvent } from "../../services/adminAuth/adminAuditService.js";
import {
    AdminAuthRateLimitError,
    AdminRateLimitService,
    AdminSecurityDependencyUnavailableError,
} from "../../services/adminAuth/adminRateLimitService.js";
import { hashOpaqueAdminToken } from "../../services/adminAuth/adminSessionService.js";
import { parseAnalyticsQueryWindow } from "../../services/adminAnalytics/analyticsQueryUtils.js";
import {
    adjustOperatingExpense,
    BusinessModuleError,
    createRefundCase,
    decideRefundCase,
    exportFinanceTransactionsCsv,
    getFinanceOverview,
    getFinanceTransactionDetail,
    listCreatorFinancialStatements,
    listLedgerEntries,
    listOperatingExpenses,
    listReconciliationCases,
    listRefundCases,
    listSettlementsAndDisputes,
    listFinanceTransactions,
    recordOperatingExpense,
    runFinancialReconciliation,
    submitApprovedRefundToProvider,
} from "../../services/adminBusiness/financeService.js";
import {
    addSupportInternalNote,
    assignSupportTicket,
    claimSupportTicket,
    correlateSupportWithInfrastructure,
    createOrUpdateIncident,
    exportSupportTicketsCsv,
    getSupportOverview,
    getSupportTicketDetail,
    listSupportSettings,
    listSupportTickets,
    postSupportPublicReply,
    transitionSupportTicket,
    upsertCannedResponse,
    upsertKnowledgeBaseArticle,
    upsertSlaPolicy,
} from "../../services/adminBusiness/supportService.js";
import {
    approveAnnouncementBroadcast,
    createOrUpdateAnnouncement,
    estimateAnnouncementAudience,
    exportAnnouncementsCsv,
    getAnnouncementDetail,
    getAnnouncementsOverview,
    publishOrScheduleAnnouncement,
    sendAnnouncementAdminTestPreview,
    transitionAnnouncementLifecycle,
} from "../../services/adminBusiness/announcementsService.js";
import {
    cancelReportRequest,
    createOrUpdateReportSchedule,
    getReportDetailAndDownloadMeta,
    getReportsOverview,
    processQueuedReportJob,
    readVerifiedPrivateArtifact,
    requestReportGeneration,
} from "../../services/adminBusiness/reportsService.js";
import { assertUuid } from "../../services/adminBusiness/businessShared.js";
import { issueOperationProof } from "../../services/platformManagement/operations.js";
import { ManagementError } from "../../services/platformManagement/types.js";

type AdminRequest = Request & { admin: NonNullable<Request["admin"]> };
type LimitKind = "read" | "export" | "reauthenticate" | "execute";

async function inBusinessTx<T>(fn: (db: PoolClient) => Promise<T>, timeoutMs = "8s"): Promise<T> {
    const db = await pool.connect();
    let discard = false;
    try {
        await db.query("BEGIN");
        await db.query(`SET LOCAL statement_timeout = '${timeoutMs}'`);
        await db.query("SET LOCAL lock_timeout = '3s'");
        const res = await fn(db);
        await db.query("COMMIT");
        return res;
    } catch (err) {
        try {
            await db.query("ROLLBACK");
        } catch {
            discard = true;
        }
        throw err;
    } finally {
        db.release(discard);
    }
}

async function consumeOperationProof(
    db: PoolClient,
    sessionId: string,
    module: string,
    targetId: string,
    action: string,
    rawProof: unknown,
): Promise<void> {
    if (typeof rawProof !== "string" || rawProof.trim().length < 16) {
        throw new BusinessModuleError(
            403,
            "REAUTH_PROOF_REQUIRED",
            "Reauthenticate with your administrator password and authenticator code before executing this financial or broadcast action.",
        );
    }
    const proofHash = hashOpaqueAdminToken(rawProof.trim());
    const consumed = await db.query(
        `DELETE FROM orbix_admin.management_action_proofs
         WHERE proof_hash = $1 AND session_id = $2 AND module = $3 AND target_id = $4 AND action = $5 AND expires_at > NOW()
         RETURNING proof_hash`,
        [proofHash, sessionId, module, targetId, action],
    );
    if (consumed.rowCount !== 1) {
        throw new BusinessModuleError(
            403,
            "INVALID_OR_EXPIRED_PROOF",
            "Step-up reauthentication proof is invalid or expired. Verify your password and authenticator code again.",
        );
    }
}

function handleBusinessRouteError(err: unknown, res: Response): void {
    if (err instanceof BusinessModuleError) {
        res.status(err.status).json({ success: false, code: err.code, message: err.message });
        return;
    }
    if (err instanceof ManagementError) {
        res.status(err.status).json({ success: false, message: err.message });
        return;
    }
    if (err instanceof AdminAuthRateLimitError) {
        res.setHeader("Retry-After", String(err.retryAfterSeconds));
        res.status(429).json({ success: false, message: err.message, retryAfterSeconds: err.retryAfterSeconds });
        return;
    }
    if (err instanceof AdminSecurityDependencyUnavailableError) {
        res.status(503).json({ success: false, message: err.message });
        return;
    }
    console.error("[AdminBusiness] Unexpected route error:", err);
    res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : "Administrative operation failed.",
    });
}

function wrapAdmin(
    kind: LimitKind,
    handler: (req: AdminRequest, res: Response, requestId: string) => Promise<void>,
): RequestHandler {
    return (req: Request, res: Response, _next: NextFunction) => {
        const requestId = extractAdminRequestId(req);
        res.setHeader("X-Request-Id", requestId);
        const admin = req.admin;
        if (!admin) {
            res.status(401).json({ success: false, message: "Administrator authentication required." });
            return;
        }
        AdminRateLimitService.checkManagementLimit(admin.adminId, kind)
            .then(() => handler(req as AdminRequest, res, requestId))
            .catch((err) => handleBusinessRouteError(err, res));
    };
}

function applyGuards(router: Router): RequestHandler {
    router.use(createEnforceAdminHttpsMiddleware());
    router.use(applyAdminSecurityHeaders);
    router.use(requireAdminAuthentication({ touchIdle: true }));
    return createRequireAdminOriginAndCsrf();
}

function safeBody(req: Request): Record<string, any> {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        return {};
    }
    return req.body as Record<string, any>;
}

/* ============================================================================
 * 1. FINANCE & TRANSACTIONS ROUTER (/api/admin/finance)
 * ========================================================================== */
export function createAdminFinanceRouter(): Router {
    const router = Router();
    const csrf = applyGuards(router);

    router.get("/overview", wrapAdmin("read", async (req, res) => {
        const window = parseAnalyticsQueryWindow(req);
        const data = await inBusinessTx((db) => getFinanceOverview(window, db));
        res.json({ success: true, data });
    }));

    router.get("/transactions", wrapAdmin("read", async (req, res) => {
        const filters = {
            ...(typeof req.query.search === "string" ? { search: req.query.search } : {}),
            ...(typeof req.query.status === "string" ? { status: req.query.status } : {}),
            ...(typeof req.query.reconciliationStatus === "string" ? { reconciliation: req.query.reconciliationStatus } : {}),
            ...(typeof req.query.type === "string" ? { type: req.query.type } : {}),
            ...(typeof req.query.paymentMethod === "string" ? { method: req.query.paymentMethod } : {}),
            ...(typeof req.query.from === "string" ? { from: req.query.from } : {}),
            ...(typeof req.query.to === "string" ? { to: req.query.to } : {}),
            page: Math.max(1, Number(req.query.page ?? 1)),
            limit: Math.min(100, Math.max(1, Number(req.query.limit ?? 30))),
        };
        const data = await inBusinessTx((db) => listFinanceTransactions(db, filters));
        res.json({ success: true, data });
    }));

    router.get("/transactions/:id", wrapAdmin("read", async (req, res, requestId) => {
        const idOrRef = String(req.params.id || "").trim();
        const data = await inBusinessTx(async (db) => {
            const detail = await getFinanceTransactionDetail(db, idOrRef);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.finance.transaction.inspect", outcome: "success", metadata: { target: idOrRef } },
                db,
                false,
            );
            return detail;
        });
        res.json({ success: true, data });
    }));

    router.post("/transactions/export", csrf, wrapAdmin("export", async (req, res, requestId) => {
        const body = safeBody(req);
        const csv = await inBusinessTx(async (db) => {
            const out = await exportFinanceTransactionsCsv(db, {
                ...(typeof body.search === "string" ? { search: body.search } : {}),
                ...(typeof body.status === "string" ? { status: body.status } : {}),
                ...(typeof body.type === "string" ? { type: body.type } : {}),
                ...(typeof body.from === "string" ? { from: body.from } : {}),
                ...(typeof body.to === "string" ? { to: body.to } : {}),
                page: 1,
                limit: 1000,
            });
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.finance.export", outcome: "success", metadata: { scope: "transactions" } },
                db,
            );
            return out;
        });
        res.setHeader("Content-Disposition", 'attachment; filename="orbix-finance-transactions.csv"');
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.type("text/csv").send(csv);
    }));

    router.get("/creators", wrapAdmin("read", async (req, res) => {
        const page = Math.max(1, Number(req.query.page ?? 1));
        const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 40)));
        const data = await inBusinessTx((db) => listCreatorFinancialStatements(db, limit, page));
        res.json({ success: true, data });
    }));

    router.get("/settlements", wrapAdmin("read", async (_req, res) => {
        const data = await inBusinessTx((db) => listSettlementsAndDisputes(db));
        res.json({ success: true, data });
    }));

    router.get("/reconciliation", wrapAdmin("read", async (req, res) => {
        const status = typeof req.query.status === "string" ? req.query.status : undefined;
        const data = await inBusinessTx((db) => listReconciliationCases(db, status));
        res.json({ success: true, data });
    }));

    router.post("/reconciliation/run", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const result = await runFinancialReconciliation(db, req.admin.adminId, requestId, {
                checkRazorpayApi: Boolean(body.checkRazorpayApi),
            });
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.finance.reconciliation.run", outcome: "success", metadata: result as unknown as Record<string, unknown> },
                db,
            );
            return result;
        }, "15s");
        res.json({ success: true, data });
    }));

    router.get("/refunds", wrapAdmin("read", async (req, res) => {
        const status = typeof req.query.status === "string" ? req.query.status : undefined;
        const data = await inBusinessTx((db) => listRefundCases(db, status));
        res.json({ success: true, data });
    }));

    router.post("/refunds", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const created = await createRefundCase(db, req.admin.adminId, {
                transactionId: assertUuid(body.transactionId, "transactionId"),
                requestedAmountPaise: Number(body.requestedAmountPaise),
                reasonCategory: String(body.reasonCategory || "customer_request"),
                reasonDetail: String(body.reasonDetail || ""),
                relatedTicketId: body.relatedTicketId ? assertUuid(body.relatedTicketId, "relatedTicketId") : null,
                revokeEntitlement: body.revokeEntitlement !== false,
                ...(typeof body.idempotencyKey === "string" ? { idempotencyKey: body.idempotencyKey } : {}),
            });
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.finance.refund.create", outcome: "success", metadata: created as unknown as Record<string, unknown> },
                db,
            );
            return created;
        });
        res.status(201).json({ success: true, data });
    }));

    router.post("/refunds/:id/reauthenticate", csrf, wrapAdmin("reauthenticate", async (req, res, requestId) => {
        const refundId = assertUuid(req.params.id, "refundCaseId");
        const body = safeBody(req);
        const action = String(body.action || "decide_refund");
        if (!["decide_refund", "submit_refund"].includes(action)) {
            throw new BusinessModuleError(400, "INVALID_PROOF_ACTION", "Unsupported finance reauthentication action.");
        }
        const proof = await inBusinessTx(async (db) => {
            const p = await issueOperationProof(db, req.admin, { module: "finance", id: refundId, action, version: "1" }, body.password, body.code);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.finance.reauthenticate", outcome: "success", metadata: { refundId, action } },
                db,
                false,
            );
            return p;
        });
        res.json({ success: true, proof });
    }));

    router.post("/refunds/:id/decide", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const refundId = assertUuid(req.params.id, "refundCaseId");
        const body = safeBody(req);
        const decision = body.decision === "reject" ? "reject" : "approve";
        const note = String(body.decisionNote || "").trim();
        const data = await inBusinessTx(async (db) => {
            if (decision === "approve") {
                await consumeOperationProof(db, req.admin.sessionId, "finance", refundId, "decide_refund", body.proof);
            }
            const out = await decideRefundCase(db, refundId, req.admin.adminId, decision, note);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: `admin.finance.refund.${decision}`, outcome: "success", metadata: { refundId } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/refunds/:id/submit", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const refundId = assertUuid(req.params.id, "refundCaseId");
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            await consumeOperationProof(db, req.admin.sessionId, "finance", refundId, "submit_refund", body.proof);
            const out = await submitApprovedRefundToProvider(db, refundId);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.finance.refund.submit_provider", outcome: "success", metadata: { refundId } },
                db,
            );
            return out;
        }, "15s");
        res.json({ success: true, data });
    }));

    router.get("/expenses", wrapAdmin("read", async (_req, res) => {
        const data = await inBusinessTx((db) => listOperatingExpenses(db));
        res.json({ success: true, data });
    }));

    router.post("/expenses", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await recordOperatingExpense(db, req.admin.adminId, {
                category: body.category,
                vendor: String(body.vendor || ""),
                invoiceRef: String(body.invoiceRef || ""),
                sourceType: body.sourceType,
                originalCurrency: String(body.originalCurrency || "INR"),
                originalAmountMinor: Number(body.originalAmountMinor),
                periodStart: String(body.periodStart || ""),
                periodEnd: String(body.periodEnd || ""),
                recurrence: body.recurrence || "monthly",
                ...(typeof body.notes === "string" ? { notes: body.notes } : {}),
                exchangeRateId: body.exchangeRateId ? String(body.exchangeRateId) : null,
            });
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.finance.expense.record", outcome: "success", metadata: out },
                db,
            );
            return out;
        });
        res.status(201).json({ success: true, data });
    }));

    router.post("/expenses/:id/adjust", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const expenseId = assertUuid(req.params.id, "expenseId");
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await adjustOperatingExpense(db, expenseId, req.admin.adminId, Number(body.deltaInrPaise), String(body.reason || ""));
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.finance.expense.adjust", outcome: "success", metadata: { expenseId } },
                db,
            );
            return out;
        });
        res.status(201).json({ success: true, data });
    }));

    router.get("/ledger", wrapAdmin("read", async (req, res) => {
        const page = Math.max(1, Number(req.query.page ?? 1));
        const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
        const data = await inBusinessTx((db) => listLedgerEntries(db, page, limit));
        res.json({ success: true, data });
    }));

    return router;
}

/* ============================================================================
 * 2. CUSTOMER SUPPORT ROUTER (/api/admin/support)
 * ========================================================================== */
export function createAdminSupportRouter(): Router {
    const router = Router();
    const csrf = applyGuards(router);

    router.get("/overview", wrapAdmin("read", async (req, res) => {
        const window = parseAnalyticsQueryWindow(req);
        const data = await inBusinessTx((db) => getSupportOverview(window, db));
        res.json({ success: true, data });
    }));

    router.get("/tickets", wrapAdmin("read", async (req, res) => {
        const data = await inBusinessTx((db) =>
            listSupportTickets(
                {
                    ...(typeof req.query.queue === "string" ? { queue: req.query.queue } : {}),
                    adminId: req.admin.adminId,
                    ...(typeof req.query.category === "string" ? { category: req.query.category } : {}),
                    ...(typeof req.query.priority === "string" ? { priority: req.query.priority } : {}),
                    ...(typeof req.query.status === "string" ? { status: req.query.status } : {}),
                    ...(typeof req.query.accountType === "string" ? { accountType: req.query.accountType } : {}),
                    ...(typeof req.query.slaState === "string" ? { slaState: req.query.slaState } : {}),
                    ...(typeof req.query.search === "string" ? { search: req.query.search } : {}),
                    limit: Number(req.query.limit ?? 40),
                    offset: Number(req.query.offset ?? 0),
                },
                db,
            ),
        );
        res.json({ success: true, data });
    }));

    router.get("/tickets/:id", wrapAdmin("read", async (req, res) => {
        const data = await inBusinessTx((db) => getSupportTicketDetail(String(req.params.id), db));
        res.json({ success: true, data });
    }));

    router.post("/tickets/:id/claim", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await claimSupportTicket(String(req.params.id), req.admin.adminId, body.expectedVersion, db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.ticket.claim", outcome: "success", metadata: { ticketId: req.params.id } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/tickets/:id/assign", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await assignSupportTicket(
                String(req.params.id),
                req.admin.adminId,
                body.targetAdminId ? String(body.targetAdminId) : null,
                body.expectedVersion,
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.ticket.assign", outcome: "success", metadata: { ticketId: req.params.id } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/tickets/:id/transition", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await transitionSupportTicket(
                String(req.params.id),
                req.admin.adminId,
                {
                    nextStatus: body.nextStatus,
                    priority: body.priority,
                    reason: typeof body.reason === "string" ? body.reason : undefined,
                    incidentId: body.incidentId,
                    resolutionNote: typeof body.resolutionNote === "string" ? body.resolutionNote : undefined,
                    expectedVersion: body.expectedVersion,
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.ticket.transition", outcome: "success", metadata: { ticketId: req.params.id, nextStatus: out.status } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/tickets/:id/reply", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await postSupportPublicReply(
                String(req.params.id),
                { id: req.admin.adminId, username: req.admin.username, displayName: `${req.admin.firstName} ${req.admin.lastName}`.trim() },
                {
                    message: String(body.message || ""),
                    nextStatus: body.nextStatus,
                    idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : undefined,
                    notifyEmail: Boolean(body.notifyEmail),
                    expectedVersion: body.expectedVersion,
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.ticket.reply", outcome: "success", metadata: { ticketId: req.params.id } },
                db,
            );
            return out;
        });
        res.status(201).json({ success: true, data });
    }));

    router.post("/tickets/:id/notes", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await addSupportInternalNote(String(req.params.id), req.admin.adminId, String(body.note || ""), db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.ticket.internal_note", outcome: "success", metadata: { ticketId: req.params.id } },
                db,
            );
            return out;
        });
        res.status(201).json({ success: true, data });
    }));

    router.post("/tickets/export", csrf, wrapAdmin("export", async (req, res, requestId) => {
        const csv = await inBusinessTx(async (db) => {
            const out = await exportSupportTicketsCsv(db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.export", outcome: "success" },
                db,
            );
            return out;
        });
        res.setHeader("Content-Disposition", 'attachment; filename="orbix-support-tickets.csv"');
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.type("text/csv").send(csv);
    }));

    router.get("/intelligence", wrapAdmin("read", async (req, res) => {
        const window = parseAnalyticsQueryWindow(req);
        const data = await inBusinessTx((db) => correlateSupportWithInfrastructure(window, db));
        res.json({ success: true, data });
    }));

    router.post("/incidents", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await createOrUpdateIncident(
                req.admin.adminId,
                {
                    id: typeof body.id === "string" ? body.id : undefined,
                    title: String(body.title || ""),
                    summary: typeof body.summary === "string" ? body.summary : undefined,
                    affectedService: String(body.affectedService || ""),
                    deploymentRef: typeof body.deploymentRef === "string" ? body.deploymentRef : undefined,
                    severity: body.severity,
                    status: body.status,
                    ticketIds: Array.isArray(body.ticketIds) ? body.ticketIds.map(String) : undefined,
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.incident.save", outcome: "success", metadata: { incidentRef: out.incident_ref } },
                db,
            );
            return out;
        });
        res.status(201).json({ success: true, data });
    }));

    router.get("/settings", wrapAdmin("read", async (_req, res) => {
        const data = await inBusinessTx((db) => listSupportSettings(db));
        res.json({ success: true, data });
    }));

    router.post("/settings/sla", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await upsertSlaPolicy(
                req.admin.adminId,
                {
                    priority: body.priority,
                    category: typeof body.category === "string" ? body.category : undefined,
                    firstResponseMinutes: Number(body.firstResponseMinutes),
                    resolutionMinutes: Number(body.resolutionMinutes),
                    clockMode: body.clockMode === "elapsed" ? "elapsed" : "business_hours",
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.sla.upsert", outcome: "success" },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/settings/canned-responses", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await upsertCannedResponse(
                req.admin.adminId,
                {
                    slug: String(body.slug || ""),
                    title: String(body.title || ""),
                    category: String(body.category || "general"),
                    bodyTemplate: String(body.bodyTemplate || ""),
                    isActive: body.isActive !== false,
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.canned.upsert", outcome: "success" },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/settings/kb", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await upsertKnowledgeBaseArticle(
                req.admin.adminId,
                {
                    slug: String(body.slug || ""),
                    category: String(body.category || "General"),
                    question: String(body.question || ""),
                    answer: String(body.answer || ""),
                    isPublished: body.isPublished !== false,
                    tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.support.kb.upsert", outcome: "success", metadata: { slug: out.slug } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    return router;
}

/* ============================================================================
 * 3. OFFICIAL ANNOUNCEMENTS ROUTER (/api/admin/announcements)
 * ========================================================================== */
export function createAdminAnnouncementsRouter(): Router {
    const router = Router();
    const csrf = applyGuards(router);

    router.get("/overview", wrapAdmin("read", async (req, res) => {
        const window = parseAnalyticsQueryWindow(req);
        const data = await inBusinessTx((db) => getAnnouncementsOverview(window, db));
        res.json({ success: true, data });
    }));

    router.post("/estimate-audience", csrf, wrapAdmin("read", async (req, res) => {
        const body = safeBody(req);
        const data = await inBusinessTx((db) =>
            estimateAnnouncementAudience(body.audienceRules, body.announcementType ?? "general", db),
        );
        res.json({ success: true, data });
    }));

    router.post("/", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await createOrUpdateAnnouncement(
                req.admin.adminId,
                {
                    internalName: typeof body.internalName === "string" ? body.internalName : undefined,
                    title: String(body.title || ""),
                    bodyMarkdown: String(body.bodyMarkdown || ""),
                    announcementType: body.announcementType,
                    severity: body.severity,
                    audienceRules: body.audienceRules,
                    channels: body.channels,
                    ctaLabel: body.ctaLabel,
                    ctaUrl: body.ctaUrl,
                    dismissible: body.dismissible,
                    priority: body.priority,
                    expiresAt: body.expiresAt,
                    timezone: body.timezone,
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.announcement.create", outcome: "success", metadata: { id: out.announcement.id } },
                db,
            );
            return out;
        });
        res.status(201).json({ success: true, data });
    }));

    router.put("/:id", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await createOrUpdateAnnouncement(
                req.admin.adminId,
                {
                    id: String(req.params.id),
                    internalName: typeof body.internalName === "string" ? body.internalName : undefined,
                    title: String(body.title || ""),
                    bodyMarkdown: String(body.bodyMarkdown || ""),
                    announcementType: body.announcementType,
                    severity: body.severity,
                    audienceRules: body.audienceRules,
                    channels: body.channels,
                    ctaLabel: body.ctaLabel,
                    ctaUrl: body.ctaUrl,
                    dismissible: body.dismissible,
                    priority: body.priority,
                    expiresAt: body.expiresAt,
                    timezone: body.timezone,
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.announcement.update", outcome: "success", metadata: { id: req.params.id } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.get("/:id", wrapAdmin("read", async (req, res) => {
        const data = await inBusinessTx((db) => getAnnouncementDetail(String(req.params.id), db));
        res.json({ success: true, data });
    }));

    router.post("/:id/reauthenticate", csrf, wrapAdmin("reauthenticate", async (req, res, requestId) => {
        const annId = assertUuid(req.params.id, "announcementId");
        const body = safeBody(req);
        const proof = await inBusinessTx(async (db) => {
            const p = await issueOperationProof(db, req.admin, { module: "announcements", id: annId, action: "publish_broadcast", version: "1" }, body.password, body.code);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.announcement.reauthenticate", outcome: "success", metadata: { annId } },
                db,
                false,
            );
            return p;
        });
        res.json({ success: true, proof });
    }));

    router.post("/:id/approve", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const data = await inBusinessTx(async (db) => {
            const out = await approveAnnouncementBroadcast(String(req.params.id), req.admin.adminId, db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.announcement.approve", outcome: "success", metadata: { id: req.params.id } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/:id/publish", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const annId = assertUuid(req.params.id, "announcementId");
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            if (body.proof) {
                await consumeOperationProof(db, req.admin.sessionId, "announcements", annId, "publish_broadcast", body.proof);
            }
            const out = await publishOrScheduleAnnouncement(
                annId,
                req.admin.adminId,
                {
                    mode: body.mode === "schedule" ? "schedule" : "publish_now",
                    scheduledFor: typeof body.scheduledFor === "string" ? body.scheduledFor : undefined,
                    isDemo: typeof body.isDemo === "boolean" ? body.isDemo : undefined,
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.announcement.publish", outcome: "success", metadata: { id: annId, status: out.status } },
                db,
            );
            return out;
        }, "15s");
        res.json({ success: true, data });
    }));

    router.post("/:id/test-preview", csrf, wrapAdmin("execute", async (req, res) => {
        const data = await inBusinessTx((db) =>
            sendAnnouncementAdminTestPreview(
                String(req.params.id),
                { id: req.admin.adminId, username: req.admin.username, email: req.admin.email },
                db,
            ),
        );
        res.json({ success: true, data });
    }));

    router.post("/:id/cancel", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const data = await inBusinessTx(async (db) => {
            const out = await transitionAnnouncementLifecycle(String(req.params.id), "cancel", db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.announcement.cancel", outcome: "success", metadata: { id: req.params.id } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/:id/archive", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const data = await inBusinessTx(async (db) => {
            const out = await transitionAnnouncementLifecycle(String(req.params.id), "archive", db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.announcement.archive", outcome: "success", metadata: { id: req.params.id } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/:id/retry", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const data = await inBusinessTx(async (db) => {
            const out = await transitionAnnouncementLifecycle(String(req.params.id), "retry_failed", db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.announcement.retry", outcome: "success", metadata: { id: req.params.id } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.post("/export", csrf, wrapAdmin("export", async (req, res, requestId) => {
        const csv = await inBusinessTx(async (db) => {
            const out = await exportAnnouncementsCsv(db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.announcement.export", outcome: "success" },
                db,
            );
            return out;
        });
        res.setHeader("Content-Disposition", 'attachment; filename="orbix-official-announcements.csv"');
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.type("text/csv").send(csv);
    }));

    return router;
}

/* ============================================================================
 * 4. REPORTS & BUSINESS INTELLIGENCE ROUTER (/api/admin/reports)
 * ========================================================================== */
export function createAdminReportsRouter(): Router {
    const router = Router();
    const csrf = applyGuards(router);

    router.get("/overview", wrapAdmin("read", async (req, res) => {
        const window = parseAnalyticsQueryWindow(req);
        const data = await inBusinessTx((db) => getReportsOverview(window, db));
        res.json({ success: true, data });
    }));

    router.post("/jobs", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const runImmediately = Boolean(body.runImmediately);
        const data = await inBusinessTx(async (db) => {
            const reqRow = await requestReportGeneration(
                req.admin.adminId,
                {
                    templateSlug: String(body.templateSlug || "executive_business"),
                    name: typeof body.name === "string" ? body.name : undefined,
                    sections: Array.isArray(body.sections) ? body.sections.map(String) : undefined,
                    periodPreset: body.periodPreset || "previous_month",
                    customFrom: typeof body.customFrom === "string" ? body.customFrom : undefined,
                    customTo: typeof body.customTo === "string" ? body.customTo : undefined,
                    comparePrevious: body.comparePrevious !== false,
                    timezone: body.timezone === "UTC" ? "UTC" : "Asia/Kolkata",
                    outputFormat: body.outputFormat || "pdf",
                    narrativeNotes: typeof body.narrativeNotes === "string" ? body.narrativeNotes : undefined,
                    filters: body.filters,
                },
                db,
            );
            let completed: unknown = null;
            if (runImmediately) {
                completed = await processQueuedReportJob(reqRow.id, db);
            }
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.report.request", outcome: "success", metadata: { reportRef: reqRow.report_ref, runImmediately } },
                db,
            );
            return { request: reqRow, completed };
        }, "20s");
        res.status(runImmediately ? 201 : 202).json({ success: true, data });
    }));

    router.get("/jobs/:id", wrapAdmin("read", async (req, res) => {
        const data = await inBusinessTx((db) => getReportDetailAndDownloadMeta(String(req.params.id), db));
        res.json({ success: true, data });
    }));

    router.post("/jobs/:id/run", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const data = await inBusinessTx(async (db) => {
            const result = await processQueuedReportJob(String(req.params.id), db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.report.build", outcome: "success", metadata: { id: req.params.id } },
                db,
            );
            return result;
        }, "20s");
        res.json({ success: true, data });
    }));

    router.post("/jobs/:id/cancel", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const data = await inBusinessTx(async (db) => {
            const out = await cancelReportRequest(String(req.params.id), db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.report.cancel", outcome: "success", metadata: { id: req.params.id } },
                db,
            );
            return out;
        });
        res.json({ success: true, data });
    }));

    router.get("/jobs/:id/download", wrapAdmin("export", async (req, res, requestId) => {
        const file = await inBusinessTx(async (db) => {
            const artifact = await readVerifiedPrivateArtifact(String(req.params.id), db);
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.report.download", outcome: "success", metadata: { id: req.params.id, fileName: artifact.fileName } },
                db,
            );
            return artifact;
        });
        res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("X-Artifact-Sha256", file.sha256Hash);
        res.type(file.mimeType).send(file.buffer);
    }));

    router.post("/schedules", csrf, wrapAdmin("execute", async (req, res, requestId) => {
        const body = safeBody(req);
        const data = await inBusinessTx(async (db) => {
            const out = await createOrUpdateReportSchedule(
                req.admin.adminId,
                {
                    id: typeof body.id === "string" ? body.id : undefined,
                    name: String(body.name || ""),
                    templateSlug: String(body.templateSlug || "executive_business"),
                    frequency: body.frequency || "monthly",
                    outputFormat: body.outputFormat || "pdf",
                    timezone: body.timezone === "UTC" ? "UTC" : "Asia/Kolkata",
                    status: body.status || "paused",
                    deliveryMode: body.deliveryMode || "in_console_only",
                    emailDeliveryEnabled: Boolean(body.emailDeliveryEnabled),
                },
                db,
            );
            await recordAdminAuditEvent(
                { adminId: req.admin.adminId, requestId, eventType: "admin.report.schedule.save", outcome: "success", metadata: { scheduleId: out.id } },
                db,
            );
            return out;
        });
        res.status(201).json({ success: true, data });
    }));

    return router;
}
