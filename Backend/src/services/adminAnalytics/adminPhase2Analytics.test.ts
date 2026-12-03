import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import type { AddressInfo } from "node:net";
import {
    ANALYTICS_SECTIONS,
    computePeriodDelta,
    formatMetricValue,
    formatPaiseToInr,
} from "../../../../shared/adminAnalytics/contracts.js";
import { ORBIX_ANALYTICS_COVERAGE_MATRIX } from "../../../../shared/adminAnalytics/coverageMatrix.js";
import { pool } from "../../database/client.js";
import { getRetentionSection } from "./growthAnalyticsService.js";
import { escapeCsvCell } from "./analyticsQueryUtils.js";
import { sanitizeAnalyticsMetadata } from "./analyticsEventService.js";
import {
    __resetTelemetryCollectorForTests,
    drainPendingRouteBuckets,
    getLiveTrafficSummary,
    recordHttpObservation,
} from "./telemetryCollector.js";
import {
    normalizeRoutePattern,
    publicTelemetryRouter,
} from "../../Routes/telemetry/publicTelemetryRoutes.js";
import {
    adminAnalyticsRouter,
    adminDashboardRouter,
    adminLiveRouter,
} from "../../Routes/admin/adminPhase2Routes.js";
import {
    issueAdminCsrfToken,
    requireAdminAuthentication,
} from "../../middlewares/adminAuth.middleware.js";

test("Zero-denominator period delta handles 0 baselines and negative/positive shifts honestly", () => {
    const fromZero = computePeriodDelta(15, 0);
    assert.equal(fromZero.zeroBaseline, true);
    assert.equal(fromZero.percentDelta, null);
    assert.equal(fromZero.percentDisplay, "New from 0");
    assert.equal(fromZero.trend, "up");

    const bothZero = computePeriodDelta(0, 0);
    assert.equal(bothZero.zeroBaseline, true);
    assert.equal(bothZero.percentDelta, 0);
    assert.equal(bothZero.percentDisplay, "0.0%");
    assert.equal(bothZero.trend, "flat");

    const normal = computePeriodDelta(120, 100);
    assert.equal(normal.percentDelta, 20);
    assert.equal(normal.percentDisplay, "+20.0%");
    assert.equal(normal.trend, "up");

    const missing = computePeriodDelta(null, 50);
    assert.equal(missing.trend, "unavailable");
    assert.equal(missing.percentDisplay, "—");
});

test("Currency formatting converts integer paise cleanly to INR without float drift", () => {
    assert.equal(formatPaiseToInr(2486000), "₹24,860");
    assert.equal(formatPaiseToInr(14950), "₹149.50");
    assert.equal(formatMetricValue(14900, "currency_paise"), "₹149");
    assert.equal(formatMetricValue(null, "currency_paise"), "—");
});

test("Coverage matrix covers all 24 declared analytics sections 1:1", () => {
    assert.equal(ANALYTICS_SECTIONS.length, 24);
    assert.equal(ORBIX_ANALYTICS_COVERAGE_MATRIX.length, 24);
    const matrixSlugs = new Set(ORBIX_ANALYTICS_COVERAGE_MATRIX.map((c) => c.domain));
    for (const sec of ANALYTICS_SECTIONS) {
        assert.equal(matrixSlugs.has(sec.slug), true, `Missing coverage matrix entry for ${sec.slug}`);
    }
});

test("sanitizeAnalyticsMetadata enforces event allowlist and strips PII & raw emails", () => {
    const res = sanitizeAnalyticsMetadata("auth.user.signin", {
        accountType: "personal",
        loginMethod: "password",
        email: "victim@orbix.world",
        password: "super-secret-password",
        authorization: "Bearer xyz",
        extraUnallowedKey: "should-be-dropped",
        countryCode: "IN",
        browser: "Chrome user@email.com",
    });

    assert.equal(res.droppedPiiCount, 3);
    assert.equal(res.clean.accountType, "personal");
    assert.equal(res.clean.loginMethod, "password");
    assert.equal(res.clean.countryCode, "IN");
    assert.equal(res.clean.browser, "Chrome [redacted-email]");
    assert.equal("email" in res.clean, false);
    assert.equal("password" in res.clean, false);
    assert.equal("extraUnallowedKey" in res.clean, false);
});

test("CSV export helper neutralizes spreadsheet formula injection prefixes", () => {
    assert.equal(escapeCsvCell("=CMD()"), "'=CMD()");
    assert.equal(escapeCsvCell("+1+1"), "'+1+1");
    assert.equal(escapeCsvCell("-2+3"), "'-2+3");
    assert.equal(escapeCsvCell("@SUM(A1)"), "'@SUM(A1)");
    assert.equal(escapeCsvCell("Normal, value"), '"Normal, value"');
});

test("Telemetry collector excludes internal /health and /admin polling from live traffic stats and computes percentiles", () => {
    __resetTelemetryCollectorForTests();
    const now = Date.now();
    recordHttpObservation({ method: "GET", namespace: "leaderboard", routeTemplate: "/", statusCode: 200, durationMs: 40, databaseMs: 10, queries: 1, occurredAtMs: now });
    recordHttpObservation({ method: "GET", namespace: "leaderboard", routeTemplate: "/", statusCode: 200, durationMs: 120, databaseMs: 30, queries: 2, occurredAtMs: now });
    recordHttpObservation({ method: "GET", namespace: "events", routeTemplate: "/:id", statusCode: 500, durationMs: 310, databaseMs: 50, queries: 3, occurredAtMs: now });
    // Should be ignored in public live traffic summary
    recordHttpObservation({ method: "GET", namespace: "health", routeTemplate: "/health", statusCode: 200, durationMs: 5, databaseMs: 0, queries: 0, occurredAtMs: now });
    recordHttpObservation({ method: "GET", namespace: "admin", routeTemplate: "/admin/live/summary", statusCode: 200, durationMs: 12, databaseMs: 4, queries: 1, occurredAtMs: now });

    const summary = getLiveTrafficSummary(now + 100);
    assert.equal(summary.requestsPerMin, 3);
    assert.equal(summary.errorsPerMin, 1);
    assert.equal(summary.p50Ms, 120);
    assert.equal(summary.p95Ms, 310);

    const drained = drainPendingRouteBuckets(now + 120_000);
    assert.equal(drained.length, 4);
    __resetTelemetryCollectorForTests();
});

test("normalizeRoutePattern strips UUIDs, emails, numeric IDs, and query params", () => {
    assert.equal(normalizeRoutePattern("/events/123e4567-e89b-12d3-a456-426614174000?utm_source=x#top"), "/events/:uuid");
    assert.equal(normalizeRoutePattern("/blogs/99123/alice@example.com"), "/blogs/:id/:email");
});

test("Phase 2 admin routers enforce fail-closed authentication and public telemetry blocks spoofed events", async () => {
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use("/api/telemetry", publicTelemetryRouter);
    app.use("/api/admin/dashboard", adminDashboardRouter);
    app.use("/api/admin/live", adminLiveRouter);
    app.use("/api/admin/analytics", adminAnalyticsRouter);
    app.use("/api/admin", requireAdminAuthentication(), (_req, res) => {
        res.status(404).json({ success: false });
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
        const port = (server.address() as AddressInfo).port;
        const base = `http://127.0.0.1:${port}`;

        // Every protected Phase 2 admin route must fail closed (401) when unauthenticated or holding forged cookies
        for (const path of [
            "/api/admin/dashboard/overview",
            "/api/admin/dashboard/health",
            "/api/admin/dashboard/attention",
            "/api/admin/live/summary",
            "/api/admin/live/events",
            "/api/admin/live/stream",
            "/api/admin/analytics/catalog",
            "/api/admin/analytics/overview/overview",
            "/api/admin/analytics/finance/overview",
            "/api/admin/analytics/funnels",
            "/api/admin/analytics/cohorts",
        ]) {
            const res = await fetch(`${base}${path}`, {
                headers: { Cookie: "token=public-user-jwt; orbix_admin_session=forged-session" },
            });
            assert.equal(res.status, 401, `Expected 401 on unauthenticated GET ${path}`);
        }

        const exportRes = await fetch(`${base}/api/admin/analytics/export`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ section: "overview", format: "csv" }),
        });
        assert.equal(exportRes.status, 401);

        // Public telemetry rejects server-only spoofed business events and /admin paths
        const spoofRes = await fetch(`${base}/api/telemetry/events`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                events: [
                    { eventName: "payment.razorpay.captured", routePattern: "/notes/1" },
                    { eventName: "auth.user.signup", routePattern: "/auth/signup" },
                    { eventName: "rum.page.viewed", routePattern: "/admin/dashboard" },
                    { eventName: "rum.page.viewed", routePattern: "/leaderboard", foregroundMs: 2400 },
                ],
            }),
        });
        assert.equal(spoofRes.status, 202);
        const body = await spoofRes.json() as { accepted: number; rejected: number };
        assert.equal(body.accepted, 1);
        assert.equal(body.rejected, 3);

        // Rejects oversized batches (> 25)
        const tooManyRes = await fetch(`${base}/api/telemetry/events`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                events: Array.from({ length: 26 }, () => ({ eventName: "rum.page.viewed", routePattern: "/" })),
            }),
        });
        assert.equal(tooManyRes.status, 400);
    } finally {
        await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
});

test("Cohort maturity censors future weeks cleanly and authenticated CSV export is audited + CSRF-protected", async (t) => {
    const rawSessionToken = "phase2-admin-test-session-token-1234567890abcdef";
    const tokenHash = crypto.createHash("sha256").update(rawSessionToken, "utf8").digest("hex");
    const csrfSecret = "test-csrf-secret-key-at-least-32-chars-long-001";
    const prevCsrfEnv = process.env.ADMIN_CSRF_SECRET;
    process.env.ADMIN_CSRF_SECRET = csrfSecret;

    const now = new Date();
    const recentCohortDate = new Date(now.getTime() - 2 * 86_400_000).toISOString().slice(0, 10);
    const oldCohortDate = new Date(now.getTime() - 28 * 86_400_000).toISOString().slice(0, 10);
    const recordedAuditEvents: string[] = [];

    t.mock.method(pool, "query", async (sql: unknown, params?: unknown[]) => {
        const text = String(sql);

        if (text.includes("FROM orbix_admin.admin_sessions")) {
            const suppliedHash = Array.isArray(params) ? params[0] : "";
            if (suppliedHash !== tokenHash) return { rows: [], rowCount: 0 } as never;
            return {
                rows: [{
                    session_id: "11111111-1111-4111-8111-111111111111",
                    admin_id: "22222222-2222-4222-8222-222222222222",
                    email: "ops@orbix.world",
                    username: "ops.admin",
                    first_name: "Ops",
                    last_name: "Admin",
                    is_active: true,
                    disabled_at: null,
                    must_change_password: false,
                    mfa_enrolled: true,
                    password_changed_at: new Date(now.getTime() - 120_000).toISOString(),
                    last_login_at: now.toISOString(),
                    session_created_at: new Date(now.getTime() - 60_000).toISOString(),
                    last_activity_at: now.toISOString(),
                    expires_at: new Date(now.getTime() + 3_600_000).toISOString(),
                    revoked_at: null,
                    credentials_invalidated_at: new Date(now.getTime() - 120_000).toISOString(),
                }],
                rowCount: 1,
            } as never;
        }

        if (text.includes("INSERT INTO orbix_admin.admin_audit_logs")) {
            recordedAuditEvents.push(String(Array.isArray(params) ? params[1] : ""));
            return { rows: [], rowCount: 1 } as never;
        }

        if (text.includes("WITH cohorts AS")) {
            return {
                rows: [
                    { cohort_week: oldCohortDate, cohort_size: 10, w0: 10, w1: 6, w2: 4, w3: 3, w4: 0, w5: 0, w6: 0, w7: 0 },
                    { cohort_week: recentCohortDate, cohort_size: 5, w0: 5, w1: 0, w2: 0, w3: 0, w4: 0, w5: 0, w6: 0, w7: 0 },
                ],
                rowCount: 2,
            } as never;
        }

        return { rows: [], rowCount: 0 } as never;
    });

    try {
        // 1) Test Cohort maturity censoring directly
        const retention = await getRetentionSection({
            preset: "30d",
            fromIso: new Date(now.getTime() - 30 * 86_400_000).toISOString(),
            toIso: now.toISOString(),
            prevFromIso: new Date(now.getTime() - 60 * 86_400_000).toISOString(),
            prevToIso: new Date(now.getTime() - 30 * 86_400_000).toISOString(),
            granularity: "day",
            timezone: "Asia/Kolkata",
            compare: true,
        });

        const table = retention.tables[0]!;
        assert.equal(table.rows.length, 2);
        const matureRow = table.rows[0]!;
        assert.equal(matureRow.W0, "100%");
        assert.equal(matureRow.W1, "60%");
        const immatureRow = table.rows[1]!;
        assert.equal(immatureRow.W0, "100%");
        assert.equal(immatureRow.W1, null, "Immature cohort week W1 must be censored as null");

        // 2) Test Authenticated Phase 2 endpoints + Audited CSRF-protected CSV Export
        const app = express();
        app.use(cookieParser());
        app.use(express.json());
        app.use("/api/admin/analytics", adminAnalyticsRouter);

        const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
            const s = app.listen(0, "127.0.0.1", () => resolve(s));
        });

        try {
            const port = (server.address() as AddressInfo).port;
            const base = `http://127.0.0.1:${port}`;
            const csrfToken = issueAdminCsrfToken();

            const catalogRes = await fetch(`${base}/api/admin/analytics/catalog`, {
                headers: { Cookie: `orbix_admin_session=${rawSessionToken}` },
            });
            assert.equal(catalogRes.status, 200);
            const catalogJson = await catalogRes.json() as { data: { coverageMatrix: unknown[] } };
            assert.equal(catalogJson.data.coverageMatrix.length, 24);

            // Export without CSRF must reject 403
            const noCsrfExport = await fetch(`${base}/api/admin/analytics/export`, {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    Origin: "http://127.0.0.1:5173",
                    Cookie: `orbix_admin_session=${rawSessionToken}`,
                },
                body: JSON.stringify({ section: "overview", format: "csv" }),
            });
            assert.equal(noCsrfExport.status, 403);

            // Export with valid session + CSRF succeeds and writes admin audit log
            const validExport = await fetch(`${base}/api/admin/analytics/export`, {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    Origin: "http://127.0.0.1:5173",
                    Cookie: `orbix_admin_session=${rawSessionToken}; orbix_admin_csrf=${csrfToken}`,
                    "x-admin-csrf-token": csrfToken,
                },
                body: JSON.stringify({ section: "overview", format: "csv" }),
            });
            assert.equal(validExport.status, 200);
            assert.match(validExport.headers.get("content-type") || "", /text\/csv/);
            const csvBody = await validExport.text();
            assert.match(csvBody, /^Type,Section,Identifier,Label,Value,FormattedValue,PreviousPeriod,DeltaPercent,Status/);
            assert.match(csvBody, /KPI,overview,total_accounts/);
            assert.equal(recordedAuditEvents.includes("admin.analytics.exported"), true);
        } finally {
            await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
        }
    } finally {
        if (prevCsrfEnv === undefined) delete process.env.ADMIN_CSRF_SECRET;
        else process.env.ADMIN_CSRF_SECRET = prevCsrfEnv;
    }
});
