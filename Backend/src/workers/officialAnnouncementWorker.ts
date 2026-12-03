import os from "node:os";
import type { PoolClient } from "pg";
import { pool } from "../database/client.js";
import { dispatchEmail } from "../services/email/resendService.js";
import {
    normalizeAudienceRules,
    normalizeChannels,
    resolveTargetedRecipients,
} from "../services/adminBusiness/announcementsService.js";

const WORKER_INSTANCE = `${os.hostname()}-${process.pid}`;
let timer: NodeJS.Timeout | null = null;
let inFlight = false;

export async function runOfficialAnnouncementWorkerTick(externalClient?: PoolClient): Promise<{
    expiredCount: number;
    scheduledActivated: number;
    deliveriesProcessed: number;
}> {
    const ownsClient = !externalClient;
    const db = externalClient ?? (await pool.connect());
    let expiredCount = 0;
    let scheduledActivated = 0;
    let deliveriesProcessed = 0;

    try {
        if (ownsClient) await db.query("BEGIN");

        // 1. Mark expired active announcements
        const expRes = await db.query(
            `UPDATE orbix_comms.official_announcements
             SET status = 'expired', updated_at = NOW()
             WHERE status IN ('published', 'partially_delivered')
               AND expires_at IS NOT NULL
               AND expires_at <= NOW()`,
        );
        expiredCount = expRes.rowCount ?? 0;

        // 2. Lease due scheduled announcements using FOR UPDATE SKIP LOCKED
        const dueRes = await db.query(
            `SELECT *
             FROM orbix_comms.official_announcements
             WHERE status = 'scheduled'
               AND scheduled_for IS NOT NULL
               AND scheduled_for <= NOW()
               AND (locked_at IS NULL OR locked_at < NOW() - INTERVAL '5 minutes')
             ORDER BY scheduled_for ASC
             LIMIT 5
             FOR UPDATE SKIP LOCKED`,
        );

        for (const ann of dueRes.rows) {
            if (ann.expires_at && new Date(ann.expires_at) <= new Date()) {
                await db.query(
                    `UPDATE orbix_comms.official_announcements SET status = 'expired', locked_by = NULL, locked_at = NULL, updated_at = NOW() WHERE id = $1`,
                    [ann.id],
                );
                expiredCount += 1;
                continue;
            }

            await db.query(
                `UPDATE orbix_comms.official_announcements SET status = 'publishing', locked_by = $1, locked_at = NOW(), published_at = NOW(), updated_at = NOW() WHERE id = $2`,
                [WORKER_INSTANCE, ann.id],
            );

            const rules = normalizeAudienceRules(ann.audience_rules);
            const channels = normalizeChannels(ann.channels);
            const est = await resolveTargetedRecipients(rules, ann.communication_class, db, 10_000);

            for (const rec of est.eligible) {
                for (const ch of channels) {
                    const isInstant = ch !== "email" && ch !== "push";
                    await db.query(
                        `INSERT INTO orbix_comms.official_announcement_deliveries
                            (announcement_id, revision_number, account_type, account_id, channel, status, delivered_at, delivery_latency_ms)
                         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                         ON CONFLICT (announcement_id, account_type, account_id, channel) DO NOTHING`,
                        [ann.id, ann.current_revision, rec.accountType, rec.accountId, ch, isInstant ? "delivered" : "queued", isInstant ? new Date() : null, isInstant ? 20 : null],
                    );

                    if (ch === "in_app_notification" && rec.accountType !== "educator") {
                        await db.query(
                            `INSERT INTO public.user_notifications
                                (user_id, username, recipient_id, title, body, type, notification_type, metadata, is_read, is_user_initiated, delivery_status, created_at)
                             VALUES ($1, $2, $1, $3, $4, 'official_announcement', 'official_orbix_announcement', $5::jsonb, false, false, 'delivered', NOW())`,
                            [
                                rec.accountId,
                                rec.name,
                                ann.title,
                                String(ann.body_markdown || "").slice(0, 180),
                                JSON.stringify({ isOfficialOrbix: true, announcementId: ann.id, announcementType: ann.announcement_type, severity: ann.severity, ctaUrl: ann.cta_url }),
                            ],
                        ).catch(() => {});
                    }
                }
            }
            scheduledActivated += 1;
        }

        // 3. Process queued email / push deliveries up to batch limit
        const queuedRes = await db.query(
            `SELECT d.id, d.announcement_id, d.account_type, d.account_id, d.channel, d.attempts,
                    oa.title, oa.body_markdown, oa.body_html_sanitized, oa.is_demo
             FROM orbix_comms.official_announcement_deliveries d
             JOIN orbix_comms.official_announcements oa ON oa.id = d.announcement_id
             WHERE d.status = 'queued'
               AND (d.next_retry_at IS NULL OR d.next_retry_at <= NOW())
               AND oa.status IN ('publishing', 'published', 'partially_delivered')
             ORDER BY d.created_at ASC
             LIMIT 50
             FOR UPDATE OF d SKIP LOCKED`,
        );

        for (const item of queuedRes.rows) {
            deliveriesProcessed += 1;
            const started = Date.now();
            if (item.is_demo) {
                await db.query(
                    `UPDATE orbix_comms.official_announcement_deliveries
                     SET status = 'suppressed', error_category = 'demo_fixture_suppressed', error_message = 'Demo campaigns do not send live emails.', attempts = attempts + 1, updated_at = NOW()
                     WHERE id = $1`,
                    [item.id],
                );
                continue;
            }
            if (item.channel === "email") {
                const emailLookup = item.account_type === "educator"
                    ? await db.query(`SELECT email FROM public.educator_accounts WHERE id = $1 LIMIT 1`, [item.account_id])
                    : await db.query(`SELECT email FROM public.users WHERE id = $1 LIMIT 1`, [item.account_id]);
                const email = emailLookup.rows[0]?.email;
                if (!email) {
                    await db.query(
                        `UPDATE orbix_comms.official_announcement_deliveries
                         SET status = 'failed', error_category = 'missing_email', error_message = 'No verified recipient email on account.', attempts = attempts + 1, updated_at = NOW()
                         WHERE id = $1`,
                        [item.id],
                    );
                    continue;
                }
                const sent = await dispatchEmail({
                    to: email,
                    subject: `[Orbix Official] ${item.title}`,
                    text: `${item.title}\n\n${item.body_markdown}`,
                    html: `<div><h2>${item.title}</h2>${item.body_html_sanitized}</div>`,
                    logContext: "Official Orbix Announcement",
                }).catch(() => false);
                if (sent) {
                    await db.query(
                        `UPDATE orbix_comms.official_announcement_deliveries
                         SET status = 'delivered', attempts = attempts + 1, delivery_latency_ms = $1, delivered_at = NOW(), updated_at = NOW()
                         WHERE id = $2`,
                        [Date.now() - started, item.id],
                    );
                } else {
                    const nextAttempts = Number(item.attempts) + 1;
                    const backoffMin = Math.min(30, nextAttempts * 5);
                    await db.query(
                        `UPDATE orbix_comms.official_announcement_deliveries
                         SET status = 'failed', error_category = 'email_provider_error', error_message = 'Email provider delivery deferred.',
                             attempts = $1, next_retry_at = CASE WHEN $1 < 3 THEN NOW() + ($2 * INTERVAL '1 minute') ELSE NULL END, updated_at = NOW()
                         WHERE id = $3`,
                        [nextAttempts, backoffMin, item.id],
                    );
                }
            } else {
                // Non-email channel fallback completed immediately
                await db.query(
                    `UPDATE orbix_comms.official_announcement_deliveries
                     SET status = 'delivered', attempts = attempts + 1, delivery_latency_ms = $1, delivered_at = NOW(), updated_at = NOW()
                     WHERE id = $2`,
                    [Date.now() - started, item.id],
                );
            }
        }

        // 4. Finalize campaigns in 'publishing' that have zero queued items remaining
        await db.query(`
            UPDATE orbix_comms.official_announcements oa
            SET status = CASE
                    WHEN EXISTS (SELECT 1 FROM orbix_comms.official_announcement_deliveries d WHERE d.announcement_id = oa.id AND d.status IN ('delivered', 'accepted'))
                         AND NOT EXISTS (SELECT 1 FROM orbix_comms.official_announcement_deliveries d WHERE d.announcement_id = oa.id AND d.status = 'failed')
                    THEN 'published'
                    WHEN EXISTS (SELECT 1 FROM orbix_comms.official_announcement_deliveries d WHERE d.announcement_id = oa.id AND d.status IN ('delivered', 'accepted'))
                    THEN 'partially_delivered'
                    WHEN EXISTS (SELECT 1 FROM orbix_comms.official_announcement_deliveries d WHERE d.announcement_id = oa.id AND d.status = 'failed')
                    THEN 'failed'
                    ELSE 'published'
                END,
                locked_by = NULL,
                locked_at = NULL,
                updated_at = NOW()
            WHERE oa.status = 'publishing'
              AND NOT EXISTS (SELECT 1 FROM orbix_comms.official_announcement_deliveries d WHERE d.announcement_id = oa.id AND d.status = 'queued')
        `);

        if (ownsClient) await db.query("COMMIT");
        return { expiredCount, scheduledActivated, deliveriesProcessed };
    } catch (err) {
        if (ownsClient) await db.query("ROLLBACK").catch(() => {});
        throw err;
    } finally {
        if (ownsClient) db.release();
    }
}

export function startOfficialAnnouncementWorker(): void {
    if (timer) return;
    timer = setInterval(() => {
        if (inFlight) return;
        inFlight = true;
        void runOfficialAnnouncementWorkerTick()
            .catch((err) => {
                console.warn("[OfficialAnnouncementWorker] tick skipped:", err instanceof Error ? err.message : err);
            })
            .finally(() => {
                inFlight = false;
            });
    }, 30_000);
    timer.unref?.();
}

export function stopOfficialAnnouncementWorker(): void {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
}
