import { cleanupExpiredAdminAuthRecords } from "./adminSessionService.js";
import { AdminRateLimitService } from "./adminRateLimitService.js";
import { logServiceEvent } from "../../utils/serviceLog.js";

const CLEANUP_INTERVAL_MS = 30 * 60 * 1000; // Every 30 minutes
let cleanupTimer: NodeJS.Timeout | null = null;

export function startAdminSessionCleanupWorker(): void {
    if (cleanupTimer) return;
    cleanupTimer = setInterval(() => {
        void cleanupExpiredAdminAuthRecords().catch((err) => {
            logServiceEvent(
                "worker.start_failed",
                { worker: "admin_session_cleanup", error: err instanceof Error ? err.message : "cleanup_failed" },
                "warn",
            );
        });
    }, CLEANUP_INTERVAL_MS);
    cleanupTimer.unref();
}

export async function stopAdminSessionCleanupWorker(): Promise<void> {
    if (cleanupTimer) {
        clearInterval(cleanupTimer);
        cleanupTimer = null;
    }
    await AdminRateLimitService.close();
}
