import os from "node:os";
import type { PoolClient } from "pg";
import { pool } from "../database/client.js";
import { processQueuedReportJob, requestReportGeneration } from "../services/adminBusiness/reportsService.js";
import type { ReportOutputFormat, ReportPeriodPreset } from "../../../shared/adminBusiness/contracts.js";

const WORKER_INSTANCE = `${os.hostname()}-${process.pid}`;
let timer: NodeJS.Timeout | null = null;
let inFlight = false;

function nextRunFromFrequency(from: Date, frequency: string): Date {
    const d = new Date(from.getTime());
    if (frequency === "daily") d.setUTCDate(d.getUTCDate() + 1);
    else if (frequency === "weekly") d.setUTCDate(d.getUTCDate() + 7);
    else if (frequency === "monthly") d.setUTCMonth(d.getUTCMonth() + 1);
    else if (frequency === "quarterly") d.setUTCMonth(d.getUTCMonth() + 3);
    else d.setUTCFullYear(d.getUTCFullYear() + 1);
    return d;
}

export async function runReportGenerationWorkerTick(externalClient?: PoolClient): Promise<{
    schedulesTriggered: number;
    jobsProcessed: number;
}> {
    const ownsClient = !externalClient;
    const db = externalClient ?? (await pool.connect());
    let schedulesTriggered = 0;
    let jobsProcessed = 0;

    try {
        if (ownsClient) await db.query("BEGIN");

        // 1. Lease active due schedules (paused schedules never auto-fire)
        const dueSchedules = await db.query(
            `SELECT *
             FROM orbix_reports.report_schedules
             WHERE status = 'active'
               AND next_run_at <= NOW()
               AND (locked_at IS NULL OR locked_at < NOW() - INTERVAL '5 minutes')
             ORDER BY next_run_at ASC
             LIMIT 3
             FOR UPDATE SKIP LOCKED`,
        );

        for (const sched of dueSchedules.rows) {
            await db.query(
                `UPDATE orbix_reports.report_schedules SET locked_by = $1, locked_at = NOW(), updated_at = NOW() WHERE id = $2`,
                [WORKER_INSTANCE, sched.id],
            );

            const presetMap: Record<string, ReportPeriodPreset> = {
                daily: "yesterday",
                weekly: "last_7d",
                monthly: "previous_month",
                quarterly: "previous_quarter",
                annual: "year_to_date",
            };

            const occurrenceIso = new Date(sched.next_run_at).toISOString();
            const existingOcc = await db.query(
                `SELECT id FROM orbix_reports.report_requests WHERE schedule_id = $1 AND schedule_occurrence_at = $2 LIMIT 1`,
                [sched.id, occurrenceIso],
            );
            if (!existingOcc.rows[0]) {
                await requestReportGeneration(
                    sched.created_by_admin_id,
                    {
                        templateSlug: sched.template_slug,
                        name: `${sched.name} (${occurrenceIso.slice(0, 10)})`,
                        periodPreset: presetMap[sched.frequency] ?? "last_30d",
                        outputFormat: (sched.output_format as ReportOutputFormat) ?? "pdf",
                        timezone: sched.timezone === "UTC" ? "UTC" : "Asia/Kolkata",
                        scheduleId: sched.id,
                        scheduleOccurrenceAt: occurrenceIso,
                    },
                    db,
                );
                schedulesTriggered += 1;
            }

            const nextDue = nextRunFromFrequency(new Date(sched.next_run_at), sched.frequency);
            await db.query(
                `UPDATE orbix_reports.report_schedules
                 SET last_run_at = NOW(), next_run_at = $1, locked_by = NULL, locked_at = NULL, updated_at = NOW()
                 WHERE id = $2`,
                [nextDue, sched.id],
            );
        }

        // 2. Claim next queued report jobs using FOR UPDATE SKIP LOCKED
        const queued = await db.query(
            `SELECT id
             FROM orbix_reports.report_requests
             WHERE status = 'queued'
             ORDER BY created_at ASC
             LIMIT 3
             FOR UPDATE SKIP LOCKED`,
        );

        for (const row of queued.rows) {
            await processQueuedReportJob(row.id, db).catch(() => {});
            jobsProcessed += 1;
        }

        if (ownsClient) await db.query("COMMIT");
        return { schedulesTriggered, jobsProcessed };
    } catch (err) {
        if (ownsClient) await db.query("ROLLBACK").catch(() => {});
        throw err;
    } finally {
        if (ownsClient) db.release();
    }
}

export function startReportGenerationWorker(): void {
    if (timer) return;
    timer = setInterval(() => {
        if (inFlight) return;
        inFlight = true;
        void runReportGenerationWorkerTick()
            .catch((err) => {
                console.warn("[ReportWorker] tick skipped:", err instanceof Error ? err.message : err);
            })
            .finally(() => {
                inFlight = false;
            });
    }, 10_000);
    timer.unref?.();
}

export function stopReportGenerationWorker(): void {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
}
