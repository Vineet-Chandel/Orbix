import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import {
    BatchIssuanceProgressModal,
    computeBatchDisplayMetrics,
} from "./BatchIssuanceProgressModal";
import type { BatchProgressInfo } from "../../../types/certificateStudio";

const sampleActiveProgress: BatchProgressInfo = {
    id: "batch-123",
    clubId: "club-1",
    title: "Hackathon Finals 2026",
    status: "processing",
    stage: "issuing",
    totalRecipients: 29,
    processedCount: 6,
    successfulCount: 6,
    failedCount: 0,
    remainingCount: 23,
    notifiedCount: 0,
    notificationsTargetCount: 29,
    progressPercentage: 21,
    currentThroughput: 4.5,
    elapsedMs: 1300,
    estimatedRemainingMs: 5000,
    errorLog: [],
    isRecoverable: false,
    canRetry: false,
    canCancel: true,
    createdAt: "2026-12-10T03:00:00.000Z",
    updatedAt: "2026-12-10T03:00:02.000Z",
};

test("computeBatchDisplayMetrics computes real counts, remaining recipients, and percentages", () => {
    const active = computeBatchDisplayMetrics(sampleActiveProgress);
    assert.equal(active.total, 29);
    assert.equal(active.sent, 6);
    assert.equal(active.failed, 0);
    assert.equal(active.remaining, 23);
    assert.equal(active.percentage, 21);
    assert.equal(active.throughputLabel, "4.5");
    assert.equal(active.etaLabel, "~5s left");

    const queued = computeBatchDisplayMetrics(null, 29);
    assert.equal(queued.total, 29);
    assert.equal(queued.sent, 0);
    assert.equal(queued.percentage, 0);
    assert.equal(queued.isActive, true);
});

test("BatchIssuanceProgressModal removes Phase 13 tag, aligns status badge, shows real sent counts, and uses regular single-line buttons", () => {
    const html = renderToStaticMarkup(
        <BatchIssuanceProgressModal
            isOpen={true}
            batchProgress={sampleActiveProgress}
            fallbackTotal={29}
            onClose={() => {}}
            onCancelBatch={() => {}}
            onRetryFailed={() => {}}
            onDownloadReport={() => {}}
        />
    );

    // Phase 13 tag must be completely removed
    assert.doesNotMatch(html, /Phase 13/i);
    assert.doesNotMatch(html, /bounded worker concurrency/i);

    // Shows real recipient counts and percentage
    assert.match(html, /6<\/span> of 29 sent/);
    assert.match(html, /23 recipients remaining/);
    assert.match(html, /21/);
    assert.match(html, /4\.5/);
    assert.match(html, /Sending Certificates\.\.\./);

    // Status pill uses inline-flex items-center leading-none for clean alignment inside the box
    assert.match(html, /inline-flex items-center gap-1\.5 px-2\.5 py-1 rounded-lg border-2 border-black text-xs font-black leading-none/);

    // Progress bar carries accessible ARIA attributes
    assert.match(html, /role="progressbar"/);
    assert.match(html, /aria-valuenow="21"/);
    assert.match(html, /aria-valuemax="100"/);

    // Regular footer message and non-wrapping buttons
    assert.match(html, /You can safely close this modal; generation runs in the background\./);
    assert.match(html, /Cancel Batch/);
    assert.match(html, /Close Monitor/);
    assert.match(html, /whitespace-nowrap/);
});

test("BatchIssuanceProgressModal displays completed state with notification count and report actions", () => {
    const html = renderToStaticMarkup(
        <BatchIssuanceProgressModal
            isOpen={true}
            batchProgress={{
                ...sampleActiveProgress,
                status: "completed",
                stage: "completed",
                processedCount: 29,
                successfulCount: 29,
                remainingCount: 0,
                notifiedCount: 29,
                progressPercentage: 100,
                estimatedRemainingMs: null,
                canCancel: false,
            }}
            onClose={() => {}}
            onCancelBatch={() => {}}
            onRetryFailed={() => {}}
            onDownloadReport={() => {}}
            onViewHistory={() => {}}
        />
    );

    assert.match(html, /All Certificates Sent/);
    assert.match(html, /29<\/span> of 29 sent/);
    assert.match(html, /29 notified/);
    assert.match(html, /Report \(CSV\)/);
    assert.match(html, /View History/);
    assert.doesNotMatch(html, /Cancel Batch/);
});
