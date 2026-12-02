import { test, describe, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import { pool } from "../../database/client.js";
import redis from "../../redis/client.js";
import { EmailQueueService } from "../../services/email/emailQueueService.js";

const JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-at-least-32-chars-long";
process.env.JWT_SECRET = JWT_SECRET;

const { emailMonitoringRouter } = await import("./emailMonitoringRoutes.js");

const PERSONAL_USER_ID = "11111111-1111-4111-8111-111111111111";
const CLUB_USER_ID = "22222222-2222-4222-8222-222222222222";
const SUPPORT_AGENT_ID = "33333333-3333-4333-8333-333333333333";
const OPS_ADMIN_ID = "44444444-4444-4444-8444-444444444444";
const JOB_ID = "55555555-5555-4555-8555-555555555555";
const DLQ_ID = "66666666-6666-4666-8666-666666666666";

function signAccessToken(sub: string, accountType: "personal" | "club", email: string): string {
    return jwt.sign(
        { sub, gmail: email, username: email.split("@")[0], accountType },
        JWT_SECRET,
        { expiresIn: "1h", issuer: "orbix", audience: "orbix-users" }
    );
}

describe("SEC-02 Email Admin Router Security", () => {
    const originalPoolQuery = pool.query.bind(pool);
    const originalRedisGet = redis.get.bind(redis);
    const originalQueueHealth = EmailQueueService.getQueueHealth;
    const originalQueueCounts = EmailQueueService.getQueueCounts;

    let server: http.Server;
    let baseUrl = "";
    let executedQueries: Array<{ sql: string; values: any[] }> = [];
    let retriedIds: string[] = [];
    let discardedIds: string[] = [];

    const userDirectory = new Map<string, { id: string; email: string; username: string; account_type: string; staff_role: string }>([
        [PERSONAL_USER_ID, { id: PERSONAL_USER_ID, email: "user@example.com", username: "user1", account_type: "personal", staff_role: "user" }],
        [CLUB_USER_ID, { id: CLUB_USER_ID, email: "club@club.orbix", username: "club1", account_type: "club", staff_role: "operations_admin" }],
        [SUPPORT_AGENT_ID, { id: SUPPORT_AGENT_ID, email: "agent@example.com", username: "agent1", account_type: "personal", staff_role: "support_agent" }],
        [OPS_ADMIN_ID, { id: OPS_ADMIN_ID, email: "ops@example.com", username: "opsadmin", account_type: "personal", staff_role: "operations_admin" }],
    ]);

    before(async () => {
        const app = express();
        app.use(cookieParser());
        app.use(express.json());
        app.use("/api/admin/email", emailMonitoringRouter);

        await new Promise<void>((resolve) => {
            server = app.listen(0, "127.0.0.1", () => {
                const addr = server.address();
                if (addr && typeof addr === "object") {
                    baseUrl = `http://127.0.0.1:${addr.port}`;
                }
                resolve();
            });
        });
    });

    beforeEach(() => {
        executedQueries = [];
        retriedIds = [];
        discardedIds = [];

        redis.disconnect();
        (redis as any).status = "close";
        (redis as any).get = async () => null;

        EmailQueueService.getQueueHealth = async () => ({
            redisAvailable: false,
            queues: { HIGH: false, NORMAL: false, LOW: false, CAMPAIGN_FANOUT: false },
        });
        EmailQueueService.getQueueCounts = async () => ({
            HIGH: { waiting: 0, active: 0, delayed: 0, failed: 0 },
        });

        (pool as any).query = async (sql: string, values: any[] = []) => {
            executedQueries.push({ sql, values });

            if (sql.includes("FROM users") && sql.includes("WHERE id = $1::uuid")) {
                const u = userDirectory.get(String(values[0]));
                return {
                    rows: u
                        ? [{ id: u.id, firstName: "Test", middleName: null, lastName: "User", gmail: u.email, username: u.username, termsAccepted: true, accountType: u.account_type }]
                        : [],
                    rowCount: u ? 1 : 0,
                };
            }
            if (sql.includes("SELECT staff_role, account_type FROM users WHERE id = $1")) {
                const u = userDirectory.get(String(values[0]));
                return { rows: u ? [{ staff_role: u.staff_role, account_type: u.account_type }] : [], rowCount: u ? 1 : 0 };
            }
            if (sql.includes("FROM public.email_dead_letters") && sql.includes("COUNT(*)")) {
                return { rows: [{ total: 1 }], rowCount: 1 };
            }
            if (sql.includes("FROM public.email_delivery_jobs") && sql.includes("COUNT(*)")) {
                return { rows: [{ total: 1 }], rowCount: 1 };
            }
            if (sql.includes("FROM public.email_delivery_jobs") && sql.includes("GROUP BY status")) {
                return { rows: [{ status: "SENT", count: 5 }], rowCount: 1 };
            }
            if (sql.includes("FROM public.email_outbox_campaigns")) {
                return { rows: [{ total: 1, pending: 0, processing: 0, completed: 1 }], rowCount: 1 };
            }
            if (sql.includes("FROM public.email_delivery_jobs") && sql.includes("recipient_email")) {
                assert.equal(sql.includes("SELECT *"), false, "Admin job query must never use SELECT *");
                return {
                    rows: [
                        {
                            id: JOB_ID,
                            campaign_id: null,
                            event_id: null,
                            user_id: PERSONAL_USER_ID,
                            recipient_email: "victim@example.com",
                            email_type: "2fa_otp",
                            priority: "HIGH",
                            status: "DEAD_LETTER",
                            attempts: 3,
                            max_attempts: 8,
                            next_attempt_at: new Date().toISOString(),
                            last_attempt_at: new Date().toISOString(),
                            sent_at: null,
                            failed_at: new Date().toISOString(),
                            error_category: "TRANSIENT",
                            created_at: new Date().toISOString(),
                            updated_at: new Date().toISOString(),
                        },
                    ],
                    rowCount: 1,
                };
            }
            if (sql.includes("FROM public.email_delivery_attempts")) {
                assert.equal(sql.includes("SELECT *"), false, "Admin attempt query must never use SELECT *");
                return {
                    rows: [
                        {
                            id: "77777777-7777-4777-8777-777777777777",
                            jobId: JOB_ID,
                            attemptNumber: 1,
                            startedAt: new Date().toISOString(),
                            completedAt: new Date().toISOString(),
                            durationMs: 120,
                            status: "TRANSIENT_FAILURE",
                            errorCategory: "TIMEOUT",
                            errorCode: "ETIMEDOUT",
                            nextRetryAt: new Date().toISOString(),
                            createdAt: new Date().toISOString(),
                        },
                    ],
                    rowCount: 1,
                };
            }
            if (sql.includes("FROM public.email_dead_letters") && sql.includes("recipient_email")) {
                assert.equal(sql.includes("SELECT *"), false, "Admin DLQ query must never use SELECT *");
                return {
                    rows: [
                        {
                            id: DLQ_ID,
                            original_job_id: JOB_ID,
                            campaign_id: null,
                            event_id: null,
                            user_id: PERSONAL_USER_ID,
                            recipient_email: "victim@example.com",
                            email_type: "password_reset",
                            failure_stage: "WORKER_DISPATCH",
                            failure_category: "PROVIDER_ERROR",
                            error_code: "503",
                            total_attempts: 8,
                            first_attempt_at: new Date().toISOString(),
                            last_attempt_at: new Date().toISOString(),
                            failed_at: new Date().toISOString(),
                            recovered_at: null,
                            recovered_by: null,
                            discarded: false,
                            discarded_at: null,
                            discarded_reason: null,
                            created_at: new Date().toISOString(),
                            updated_at: new Date().toISOString(),
                        },
                    ],
                    rowCount: 1,
                };
            }
            if (sql.includes("SELECT id FROM public.email_dead_letters")) {
                return { rows: [{ id: DLQ_ID }], rowCount: 1 };
            }
            if (sql.includes("SELECT id, original_job_id, recovered_at, discarded")) {
                return {
                    rows: [{ id: DLQ_ID, original_job_id: JOB_ID, recovered_at: null, discarded: false }],
                    rowCount: 1,
                };
            }
            if (sql.includes("UPDATE public.email_dead_letters") && sql.includes("recovered_at = now()")) {
                retriedIds.push(String(values[0]));
                return { rows: [{ id: values[0] }], rowCount: 1 };
            }
            if (sql.includes("UPDATE public.email_dead_letters") && sql.includes("discarded = true")) {
                discardedIds.push(String(values[0]));
                return { rows: [{ id: values[0] }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        };
    });

    after(async () => {
        (pool as any).query = originalPoolQuery;
        (redis as any).get = originalRedisGet;
        EmailQueueService.getQueueHealth = originalQueueHealth;
        EmailQueueService.getQueueCounts = originalQueueCounts;
        await new Promise<void>((resolve) => server.close(() => resolve()));
        redis.disconnect();
        await pool.end();
    });

    test("denies unauthenticated, standard personal, club, and non-ops staff across all 9 email admin routes", async () => {
        const endpoints: Array<{ method: "GET" | "POST"; path: string; body?: any }> = [
            { method: "GET", path: "/api/admin/email/health" },
            { method: "GET", path: "/api/admin/email/queue/stats" },
            { method: "GET", path: "/api/admin/email/jobs" },
            { method: "GET", path: `/api/admin/email/jobs/${JOB_ID}` },
            { method: "GET", path: "/api/admin/email/dead-letters" },
            { method: "GET", path: `/api/admin/email/dead-letters/${DLQ_ID}` },
            { method: "POST", path: `/api/admin/email/dead-letters/${DLQ_ID}/retry` },
            { method: "POST", path: "/api/admin/email/dead-letters/bulk-retry", body: { limit: 10 } },
            { method: "POST", path: `/api/admin/email/dead-letters/${DLQ_ID}/discard`, body: { reason: "test" } },
        ];

        for (const ep of endpoints) {
            const unauth = await fetch(`${baseUrl}${ep.path}`, {
                method: ep.method,
                headers: ep.body ? { "Content-Type": "application/json" } : {},
                ...(ep.body ? { body: JSON.stringify(ep.body) } : {}),
            });
            assert.equal(unauth.status, 401, `Unauthenticated ${ep.method} ${ep.path} must return 401`);
        }

        const deniedTokens = [
            signAccessToken(PERSONAL_USER_ID, "personal", "user@example.com"),
            signAccessToken(CLUB_USER_ID, "club", "club@club.orbix"),
            signAccessToken(SUPPORT_AGENT_ID, "personal", "agent@example.com"),
        ];

        for (const token of deniedTokens) {
            for (const ep of endpoints) {
                const res = await fetch(`${baseUrl}${ep.path}`, {
                    method: ep.method,
                    headers: {
                        Authorization: `Bearer ${token}`,
                        ...(ep.body ? { "Content-Type": "application/json" } : {}),
                    },
                    ...(ep.body ? { body: JSON.stringify(ep.body) } : {}),
                });
                assert.equal(res.status, 403, `Unauthorized ${ep.method} ${ep.path} must return 403`);
            }
        }
    });

    test("allows operations_admin and enforces strict output field allowlists without recipient PII, payload, or provider details", async () => {
        const opsToken = signAccessToken(OPS_ADMIN_ID, "personal", "ops@example.com");

        const jobsRes = await fetch(`${baseUrl}/api/admin/email/jobs`, {
            headers: { Authorization: `Bearer ${opsToken}` },
        });
        assert.equal(jobsRes.status, 200);
        const jobsBody: any = await jobsRes.json();
        const job = jobsBody.jobs[0];
        assert.equal(job.recipientMasked, "vi***@example.com");
        for (const forbidden of [
            "recipientEmail",
            "recipientName",
            "subject",
            "htmlBody",
            "textBody",
            "metadata",
            "lastError",
            "provider",
            "providerMessageId",
            "lockedBy",
            "idempotencyKey",
        ]) {
            assert.equal(job[forbidden], undefined, `Job response must not expose ${forbidden}`);
        }

        const jobDetailRes = await fetch(`${baseUrl}/api/admin/email/jobs/${JOB_ID}`, {
            headers: { Authorization: `Bearer ${opsToken}` },
        });
        assert.equal(jobDetailRes.status, 200);
        const jobDetail: any = await jobDetailRes.json();
        assert.equal(jobDetail.job.recipientMasked, "vi***@example.com");
        assert.equal(jobDetail.job.htmlBody, undefined);
        assert.equal(jobDetail.attempts[0].providerResponse, undefined);
        assert.equal(jobDetail.attempts[0].workerId, undefined);
        assert.equal(jobDetail.attempts[0].errorMessage, undefined);

        const dlqListRes = await fetch(`${baseUrl}/api/admin/email/dead-letters`, {
            headers: { Authorization: `Bearer ${opsToken}` },
        });
        assert.equal(dlqListRes.status, 200);
        const dlqList: any = await dlqListRes.json();
        const dlq = dlqList.items[0];
        assert.equal(dlq.recipientMasked, "vi***@example.com");
        for (const forbidden of [
            "recipientEmail",
            "subject",
            "payload",
            "errorMessage",
            "errorStack",
            "provider",
            "providerMessageId",
            "providerResponse",
            "idempotencyKey",
        ]) {
            assert.equal(dlq[forbidden], undefined, `DLQ response must not expose ${forbidden}`);
        }

        const dlqDetailRes = await fetch(`${baseUrl}/api/admin/email/dead-letters/${DLQ_ID}`, {
            headers: { Authorization: `Bearer ${opsToken}` },
        });
        assert.equal(dlqDetailRes.status, 200);
        const dlqDetail: any = await dlqDetailRes.json();
        assert.equal(dlqDetail.deadLetter.payload, undefined);
        assert.equal(dlqDetail.deadLetter.errorStack, undefined);
        assert.equal(dlqDetail.deadLetter.providerResponse, undefined);
    });

    test("enforces upper bound and input validation on bulk-retry and IDs", async () => {
        const opsToken = signAccessToken(OPS_ADMIN_ID, "personal", "ops@example.com");

        for (const badLimit of [0, -5, 101, 100000, 1.5, "all"]) {
            const res = await fetch(`${baseUrl}/api/admin/email/dead-letters/bulk-retry`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${opsToken}`,
                },
                body: JSON.stringify({ limit: badLimit }),
            });
            assert.equal(res.status, 400, `Limit ${String(badLimit)} must be rejected with 400`);
        }

        const badIdRes = await fetch(`${baseUrl}/api/admin/email/dead-letters/not-a-uuid/retry`, {
            method: "POST",
            headers: { Authorization: `Bearer ${opsToken}` },
        });
        assert.equal(badIdRes.status, 400);

        const okRes = await fetch(`${baseUrl}/api/admin/email/dead-letters/bulk-retry`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${opsToken}`,
            },
            body: JSON.stringify({ category: "PROVIDER_ERROR", limit: 25 }),
        });
        assert.equal(okRes.status, 200);
        const okBody: any = await okRes.json();
        assert.equal(okBody.retriedCount, 1);
        assert.equal(okBody.limit, 25);
        assert.deepEqual(retriedIds, [DLQ_ID]);

        const discardRes = await fetch(`${baseUrl}/api/admin/email/dead-letters/${DLQ_ID}/discard`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${opsToken}`,
            },
            body: JSON.stringify({ reason: "Permanent bounce" }),
        });
        assert.equal(discardRes.status, 200);
        assert.deepEqual(discardedIds, [DLQ_ID]);
    });
});
