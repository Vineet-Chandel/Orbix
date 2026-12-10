import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

process.env.TARGET_ENV = "test";
process.env.SUPABASE_DB_URL = "postgresql://localhost:1/orbix_certificate_queue_test";
process.env.REDIS_CACHE_URL = "redis://127.0.0.1:1";

const { pool } = await import("../../database/client.js");
const { default: redis } = await import("../../redis/client.js");
redis.disconnect();

const { CertificateQueueService, computeBatchProgressMetrics } = await import("./certificateQueueService.js");
const { CertificatePdfService } = await import("./certificatePdfService.js");
const { ClubCredibilityService } = await import("./clubCredibilityService.js");

after(async () => {
    redis.disconnect();
    await pool.end();
});

beforeEach(() => {
    CertificateQueueService.resetMetricsForTest();
    CertificateQueueService.resetRateLimitsForTest();
    CertificatePdfService.clearAssetCache();
});

test("computeBatchProgressMetrics calculates accurate percentages, remaining counts, and frozen terminal throughput", () => {
    const queued = computeBatchProgressMetrics({
        status: "queued",
        totalRecipients: 29,
        successfulCount: 0,
        failedCount: 0,
        startTimeMs: 1_000,
        nowMs: 2_000,
    });
    assert.equal(queued.progressPercentage, 0);
    assert.equal(queued.remainingCount, 29);
    assert.equal(queued.currentThroughput, 0);
    assert.equal(queued.estimatedRemainingMs, null);

    const active = computeBatchProgressMetrics({
        status: "processing",
        totalRecipients: 29,
        successfulCount: 6,
        failedCount: 0,
        startTimeMs: 1_000,
        nowMs: 4_000,
    });
    assert.equal(active.progressPercentage, 21);
    assert.equal(active.processedCount, 6);
    assert.equal(active.remainingCount, 23);
    assert.equal(active.currentThroughput, 2);
    assert.equal(active.estimatedRemainingMs, 11_500);

    const notifying = computeBatchProgressMetrics({
        status: "processing",
        stage: "notifying",
        totalRecipients: 29,
        successfulCount: 29,
        failedCount: 0,
        startTimeMs: 1_000,
        nowMs: 6_000,
    });
    assert.equal(notifying.progressPercentage, 99);
    assert.equal(notifying.remainingCount, 0);

    // Terminal throughput must remain frozen at endTimeMs even when polled much later
    const completedEarly = computeBatchProgressMetrics({
        status: "completed",
        totalRecipients: 29,
        successfulCount: 29,
        failedCount: 0,
        startTimeMs: 1_000,
        endTimeMs: 6_800,
        nowMs: 6_800,
    });
    const completedLater = computeBatchProgressMetrics({
        status: "completed",
        totalRecipients: 29,
        successfulCount: 29,
        failedCount: 0,
        startTimeMs: 1_000,
        endTimeMs: 6_800,
        nowMs: 120_000,
    });
    assert.equal(completedEarly.progressPercentage, 100);
    assert.equal(completedEarly.currentThroughput, 5);
    assert.equal(completedLater.currentThroughput, completedEarly.currentThroughput);

    const cancelled = computeBatchProgressMetrics({
        status: "cancelled",
        totalRecipients: 29,
        successfulCount: 10,
        failedCount: 0,
        startTimeMs: 1_000,
        endTimeMs: 5_000,
        nowMs: 5_000,
    });
    assert.equal(cancelled.progressPercentage, 34);
    assert.equal(cancelled.remainingCount, 19);
    assert.equal(cancelled.isTerminal, true);
});

test("CertificateQueueService processes recipients with bounded concurrency and accurate final progress", async (t) => {
    const batchId = "11111111-1111-4111-8111-111111111111";
    const clubId = "22222222-2222-4222-8222-222222222222";
    const staffUserId = "33333333-3333-4333-8333-333333333333";

    let inFlightRenders = 0;
    let peakInFlightRenders = 0;
    let persistedBatchStatus = "queued";
    let persistedSuccessful = 0;
    let persistedFailed = 0;
    let notifiedUsers = 0;

    t.mock.method(ClubCredibilityService, "recordCredibilityEvent", async () => ({} as any));

    t.mock.method(CertificatePdfService, "renderCertificatePdf", async () => {
        inFlightRenders++;
        peakInFlightRenders = Math.max(peakInFlightRenders, inFlightRenders);
        await new Promise((resolve) => setTimeout(resolve, 25));
        inFlightRenders--;
        return {
            pdfBuffer: Buffer.from("%PDF-1.4"),
            sha256Hash: "abc123",
            pageCount: 1,
        };
    });

    t.mock.method(pool, "query", async (sql: string, params?: any[]) => {
        if (sql.includes("INSERT INTO club_certificates")) {
            return {
                rows: [{
                    id: `cert-${Math.random()}`,
                    credential_code: params?.[12] || "ORB-TEST-2026-ABCDEF01",
                    public_verification_id: "pub-123",
                    title: "Workshop Certificate",
                    certificate_type: "participation",
                    issue_date: new Date().toISOString(),
                }],
                rowCount: 1,
            };
        }
        if (sql.includes("INSERT INTO user_notifications")) {
            notifiedUsers++;
            return { rows: [], rowCount: 1 };
        }
        if (sql.includes("UPDATE certificate_batches SET") && sql.includes("status = $1")) {
            persistedBatchStatus = params?.[0];
            persistedSuccessful = Number(params?.[1] || 0);
            persistedFailed = Number(params?.[2] || 0);
            return { rows: [], rowCount: 1 };
        }
        if (sql.includes("UPDATE certificate_batches SET")) {
            if (sql.includes("successful_count = $1")) {
                persistedSuccessful = Number(params?.[0] || 0);
                persistedFailed = Number(params?.[1] || 0);
            }
            return { rows: [], rowCount: 1 };
        }
        if (sql.includes("FROM certificate_batches") && sql.includes("WHERE id = $1 AND club_id = $2")) {
            return {
                rows: [{
                    id: batchId,
                    clubId,
                    title: "Workshop Certificate",
                    status: persistedBatchStatus,
                    totalRecipients: 10,
                    successfulCount: persistedSuccessful,
                    failedCount: persistedFailed,
                    errorLog: [],
                    issuedByUserId: staffUserId,
                    hasPayload: true,
                    createdAt: new Date(Date.now() - 2000).toISOString(),
                    updatedAt: new Date().toISOString(),
                }],
                rowCount: 1,
            };
        }
        return { rows: [], rowCount: 1 };
    });

    const eligibleUsers = Array.from({ length: 10 }, (_, idx) => ({
        id: `00000000-0000-4000-8000-0000000000${String(idx).padStart(2, "0")}`,
        name: `Student ${idx + 1}`,
        username: `student_${idx + 1}`,
        email: `student${idx + 1}@example.test`,
        collegeName: "Orbix Institute",
    }));

    await CertificateQueueService.enqueueBatch({
        batchId,
        clubId,
        staffUserId,
        title: "Workshop Certificate",
        certificateType: "participation",
        issuanceSource: "event",
        design: {
            page: { width: 842, height: 595, orientation: "landscape", unit: "pt" },
            background: { type: "color", color: "#ffffff" },
            elements: [],
        },
        resolvedTemplateId: null,
        templateVersion: 1,
        club: { id: clubId, name: "Orbix Club", slug: "orbix", college_name: "Orbix Institute" },
        eventRecord: null,
        willIssueTeams: false,
        willIssueIndividuals: true,
        finalTeamSnapshots: [],
        eligibleUsers,
    });

    // Wait for background queue execution to reach completed
    let finalProgress = await CertificateQueueService.getBatchProgress(batchId, clubId);
    for (let i = 0; i < 40 && finalProgress?.status !== "completed"; i++) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        finalProgress = await CertificateQueueService.getBatchProgress(batchId, clubId);
    }

    assert.ok(peakInFlightRenders > 1 && peakInFlightRenders <= 4, `expected bounded concurrency 2..4, got ${peakInFlightRenders}`);
    assert.equal(finalProgress?.status, "completed");
    assert.equal(finalProgress?.successfulCount, 10);
    assert.equal(finalProgress?.failedCount, 0);
    assert.equal(finalProgress?.remainingCount, 0);
    assert.equal(finalProgress?.progressPercentage, 100);
    assert.equal(finalProgress?.notifiedCount, 10);
    assert.equal(notifiedUsers, 10);
    assert.ok((finalProgress?.currentThroughput || 0) > 0);
    assert.equal(persistedBatchStatus, "completed");
    assert.equal(persistedSuccessful, 10);
});

test("CertificateQueueService reconciles issued certificates and avoids UUID errors during stall recovery", async (t) => {
    const batchId = "44444444-4444-4444-8444-444444444444";
    const clubId = "55555555-5555-4555-8555-555555555555";
    const staleDate = new Date(Date.now() - 45_000).toISOString();

    t.mock.method(pool, "query", async (sql: string) => {
        if (sql.includes("FROM certificate_batches") && sql.includes("WHERE id = $1 AND club_id = $2")) {
            return {
                rows: [{
                    id: batchId,
                    clubId,
                    title: "Stalled Batch",
                    status: "processing",
                    totalRecipients: 29,
                    successfulCount: 0,
                    failedCount: 0,
                    errorLog: [],
                    issuedByUserId: null,
                    hasPayload: false,
                    createdAt: staleDate,
                    updatedAt: staleDate,
                }],
                rowCount: 1,
            };
        }
        if (sql.includes("SELECT COUNT(*)::int AS cnt FROM club_certificates")) {
            return { rows: [{ cnt: 6 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
    });

    const progress = await CertificateQueueService.getBatchProgress(batchId, clubId);
    assert.ok(progress);
    assert.equal(progress.successfulCount, 6);
    assert.equal(progress.processedCount, 6);
    assert.equal(progress.remainingCount, 23);
    assert.equal(progress.progressPercentage, 21);
    assert.equal(progress.isStalled, true);
    assert.equal(progress.canRetry, true);
});

test("CertificateQueueService.cancelBatch preserves cancelled status and aborts remaining items", async (t) => {
    const batchId = "66666666-6666-4666-8666-666666666666";
    const clubId = "77777777-7777-4777-8777-777777777777";
    const staffUserId = "88888888-8888-4888-8888-888888888888";

    let persistedStatus = "queued";
    let persistedSuccess = 0;
    let renderedCount = 0;

    t.mock.method(ClubCredibilityService, "recordCredibilityEvent", async () => ({} as any));
    t.mock.method(CertificatePdfService, "renderCertificatePdf", async () => {
        renderedCount++;
        await new Promise((resolve) => setTimeout(resolve, 40));
        return { pdfBuffer: Buffer.from("%PDF-1.4"), sha256Hash: "cancelhash", pageCount: 1 };
    });

    t.mock.method(pool, "query", async (sql: string, params?: any[]) => {
        if (sql.includes("INSERT INTO club_certificates")) {
            return {
                rows: [{
                    id: `cert-${renderedCount}`,
                    credential_code: params?.[12] || "ORB-TEST-2026-ABCDEF01",
                    public_verification_id: "pub-cancel",
                    title: "Cancel Test",
                    certificate_type: "participation",
                    issue_date: new Date().toISOString(),
                }],
                rowCount: 1,
            };
        }
        if (sql.includes("INSERT INTO user_notifications")) {
            return { rows: [], rowCount: 1 };
        }
        if (sql.includes("UPDATE certificate_batches SET") && sql.includes("status = 'cancelled'")) {
            persistedStatus = "cancelled";
            return { rows: [], rowCount: 1 };
        }
        if (sql.includes("UPDATE certificate_batches SET") && sql.includes("status = $1")) {
            if (persistedStatus !== "cancelled") persistedStatus = params?.[0];
            persistedSuccess = Number(params?.[1] || 0);
            return { rows: [], rowCount: 1 };
        }
        if (sql.includes("FROM certificate_batches") && sql.includes("WHERE id = $1 AND club_id = $2")) {
            return {
                rows: [{
                    id: batchId,
                    clubId,
                    title: "Cancel Test",
                    status: persistedStatus,
                    totalRecipients: 12,
                    successfulCount: persistedSuccess,
                    failedCount: 0,
                    errorLog: [],
                    issuedByUserId: staffUserId,
                    hasPayload: true,
                    createdAt: new Date(Date.now() - 1000).toISOString(),
                    updatedAt: new Date().toISOString(),
                }],
                rowCount: 1,
            };
        }
        return { rows: [], rowCount: 1 };
    });

    const eligibleUsers = Array.from({ length: 12 }, (_, idx) => ({
        id: `00000000-0000-4000-9000-0000000000${String(idx).padStart(2, "0")}`,
        name: `User ${idx + 1}`,
        username: `user_${idx + 1}`,
        email: `user${idx + 1}@example.test`,
    }));

    await CertificateQueueService.enqueueBatch({
        batchId,
        clubId,
        staffUserId,
        title: "Cancel Test",
        certificateType: "participation",
        issuanceSource: "event",
        design: {
            page: { width: 842, height: 595, orientation: "landscape", unit: "pt" },
            background: { type: "color", color: "#ffffff" },
            elements: [],
        },
        resolvedTemplateId: null,
        templateVersion: 1,
        club: { id: clubId, name: "Orbix Club", slug: "orbix", college_name: "Orbix Institute" },
        eventRecord: null,
        willIssueTeams: false,
        willIssueIndividuals: true,
        finalTeamSnapshots: [],
        eligibleUsers,
    });

    await new Promise((resolve) => setTimeout(resolve, 60));
    const cancelRes = await CertificateQueueService.cancelBatch(batchId, clubId, staffUserId);
    assert.equal(cancelRes.success, true);

    await new Promise((resolve) => setTimeout(resolve, 120));
    const prog = await CertificateQueueService.getBatchProgress(batchId, clubId);
    assert.equal(prog?.status, "cancelled");
    assert.equal(persistedStatus, "cancelled");
    assert.ok(renderedCount < 12, `expected cancellation to stop remaining renders, got ${renderedCount}`);
});

test("CertificatePdfService caches failed remote background URLs negatively and supports legacy dimensions", async (t) => {
    let fetchCalls = 0;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
        fetchCalls++;
        return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    t.after(() => {
        globalThis.fetch = originalFetch;
    });

    const failedAssetUrls = new Set<string>();
    const assetCache = new Map<string, { buffer: Buffer; isPng: boolean }>();
    const legacyDesign = {
        dimensions: { width: 600, height: 400, orientation: "landscape" as const },
        background: { type: "image" as const, imageUrl: "https://example.test/missing-bg.png" },
        elements: [{ id: "t1", type: "static-text" as const, text: "Certificate", x: 40, y: 40, width: 300, height: 40, zIndex: 1 }],
    } as any;

    const snapshot = {
        recipient: { id: "u1", name: "Test Student", username: "test" },
        club: { id: "c1", name: "Club", slug: "club" },
        award: { title: "Award", type: "participation", description: "Desc" },
        certificate: {
            credentialCode: "ORB-CLUB-2026-12345678",
            issueDate: "Dec 10, 2026",
            verificationUrl: "https://theorbix.world/certifications/verify/test",
            signerName: "Lead",
            signerRole: "Coordinator",
        },
    };

    const res1 = await CertificatePdfService.renderCertificatePdf(legacyDesign, snapshot, undefined, { assetCache, failedAssetUrls });
    const res2 = await CertificatePdfService.renderCertificatePdf(legacyDesign, snapshot, undefined, { assetCache, failedAssetUrls });

    assert.equal(fetchCalls, 1, "dead background URL must be negative-cached after first failure");
    assert.equal(res1.pageCount, 1);
    assert.equal(res2.pageCount, 1);
});
