import crypto from "node:crypto";
import type { PoolClient } from "pg";
import {
    type AnalyticsQueryWindow,
    type KpiCardDTO,
} from "../../../../shared/adminAnalytics/contracts.js";
import {
    OFFICIAL_ANNOUNCEMENT_TYPES,
    type AnnouncementAudienceRules,
    type FinanceChartBundle,
    type OfficialAnnouncementChannel,
    type OfficialAnnouncementSeverity,
    type OfficialAnnouncementStatus,
    type OfficialAnnouncementType,
    type PublicAccountType,
} from "../../../../shared/adminBusiness/contracts.js";
import { recordAnalyticsEvent } from "../adminAnalytics/analyticsEventService.js";
import { escapeCsvCell } from "../adminAnalytics/analyticsQueryUtils.js";
import { dispatchEmail } from "../email/resendService.js";
import {
    assertUuid,
    buildTimeBucketKeys,
    BusinessModuleError,
    makeBusinessKpi,
} from "./businessShared.js";

const VALID_ANNOUNCEMENT_TYPES = new Map<string, (typeof OFFICIAL_ANNOUNCEMENT_TYPES)[number]>(
    OFFICIAL_ANNOUNCEMENT_TYPES.map((t) => [t.id, t]),
);
const VALID_CHANNELS = new Set<OfficialAnnouncementChannel>([
    "in_app_notification",
    "official_feed",
    "platform_banner",
    "announcement_modal",
    "email",
    "push",
]);
const VALID_ACCOUNT_TYPES = new Set<PublicAccountType>(["personal", "club", "educator"]);

function escapeHtml(raw: string): string {
    return raw
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export function sanitizeAnnouncementUrl(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
        return trimmed.slice(0, 255);
    }
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
            return parsed.toString().slice(0, 255);
        }
    } catch {
        return null;
    }
    return null;
}

/**
 * Converts admin Markdown to strictly sanitized HTML without ever allowing raw HTML tags,
 * inline event handlers, scripts, or unsafe URL schemes.
 */
export function renderSanitizedAnnouncementHtml(markdown: string): string {
    const clean = markdown.replace(/\r\n/g, "\n").trim();
    if (!clean) return "";

    const formatInline = (line: string): string => {
        let out = escapeHtml(line);
        out = out.replace(/\[([^\]]{1,80})\]\(([^)\s]+)\)/g, (_m, label, url) => {
            const safeUrl = sanitizeAnnouncementUrl(url);
            if (!safeUrl) return escapeHtml(String(label));
            return `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${String(label)}</a>`;
        });
        out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
        out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
        out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
        return out;
    };

    const lines = clean.split("\n");
    const blocks: string[] = [];
    let listItems: string[] = [];
    const flushList = () => {
        if (listItems.length > 0) {
            blocks.push(`<ul>${listItems.join("")}</ul>`);
            listItems = [];
        }
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            flushList();
            continue;
        }
        if (line.startsWith("### ")) {
            flushList();
            blocks.push(`<h4>${formatInline(line.slice(4))}</h4>`);
        } else if (line.startsWith("## ") || line.startsWith("# ")) {
            flushList();
            const text = line.startsWith("## ") ? line.slice(3) : line.slice(2);
            blocks.push(`<h3>${formatInline(text)}</h3>`);
        } else if (line.startsWith("- ") || line.startsWith("* ")) {
            listItems.push(`<li>${formatInline(line.slice(2))}</li>`);
        } else {
            flushList();
            blocks.push(`<p>${formatInline(line)}</p>`);
        }
    }
    flushList();
    return blocks.join("\n");
}

export function normalizeAudienceRules(raw: unknown): AnnouncementAudienceRules {
    const obj = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
    const rawTypes = Array.isArray(obj.accountTypes) ? obj.accountTypes : ["personal", "club", "educator"];
    const accountTypes = [...new Set(rawTypes.filter((t): t is PublicAccountType => typeof t === "string" && VALID_ACCOUNT_TYPES.has(t as PublicAccountType)))];
    if (accountTypes.length === 0) accountTypes.push("personal");

    const institutionIds = Array.isArray(obj.institutionIds)
        ? obj.institutionIds.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim()).slice(0, 50)
        : undefined;
    const excludeUserIds = Array.isArray(obj.excludeUserIds)
        ? obj.excludeUserIds.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim()).slice(0, 200)
        : undefined;
    const activeWithinDays = typeof obj.activeWithinDays === "number" && obj.activeWithinDays > 0
        ? Math.min(365, Math.round(obj.activeWithinDays))
        : null;

    return {
        accountTypes,
        verifiedOnly: Boolean(obj.verifiedOnly),
        marketplaceBuyersOnly: Boolean(obj.marketplaceBuyersOnly),
        activeWithinDays,
        ...(institutionIds && institutionIds.length > 0 ? { institutionIds } : {}),
        ...(excludeUserIds && excludeUserIds.length > 0 ? { excludeUserIds } : {}),
    };
}

export function normalizeChannels(raw: unknown): OfficialAnnouncementChannel[] {
    const arr = Array.isArray(raw) ? raw : ["in_app_notification", "official_feed"];
    const cleaned = [...new Set(arr.filter((c): c is OfficialAnnouncementChannel => typeof c === "string" && VALID_CHANNELS.has(c as OfficialAnnouncementChannel)))];
    return cleaned.length > 0 ? cleaned : ["official_feed"];
}

export interface TargetedRecipientRow {
    accountType: PublicAccountType;
    accountId: string;
    email: string | null;
    name: string;
    marketingEmailsEnabled: boolean;
    productUpdatesEnabled: boolean;
    inAppBannersEnabled: boolean;
    weeklyMarketingCount: number;
    maxWeeklyMarketing: number;
}

export async function resolveTargetedRecipients(
    rules: AnnouncementAudienceRules,
    communicationClass: "essential" | "product" | "marketing",
    db: PoolClient,
    limit = 5000,
): Promise<{
    eligible: TargetedRecipientRow[];
    suppressedCount: number;
    byAccountType: Record<PublicAccountType, number>;
}> {
    const candidates: TargetedRecipientRow[] = [];
    const excludeSet = new Set(rules.excludeUserIds ?? []);

    if (rules.accountTypes.includes("personal") || rules.accountTypes.includes("club")) {
        const wantPersonal = rules.accountTypes.includes("personal");
        const wantClub = rules.accountTypes.includes("club");
        const typeClause =
            wantPersonal && wantClub
                ? `COALESCE(u.account_type, 'personal') IN ('personal', 'club')`
                : wantClub
                    ? `u.account_type = 'club'`
                    : `COALESCE(u.account_type, 'personal') <> 'club'`;

        const params: unknown[] = [];
        const extras: string[] = [typeClause, `COALESCE(u.is_active, true) = true`];
        if (rules.verifiedOnly) {
            extras.push(`COALESCE(u.is_verified, false) = true`);
        }
        if (rules.institutionIds?.length) {
            params.push(rules.institutionIds);
            extras.push(`(u.college = ANY($${params.length}::text[]) OR u.id::text = ANY($${params.length}::text[]))`);
        }
        if (rules.activeWithinDays) {
            params.push(rules.activeWithinDays);
            extras.push(`COALESCE(u.last_login_at, u.updated_at, u.created_at) >= NOW() - ($${params.length} * INTERVAL '1 day')`);
        }
        if (rules.marketplaceBuyersOnly) {
            extras.push(
                `(EXISTS (SELECT 1 FROM public.educator_note_purchases np WHERE np.buyer_id = u.id AND np.captured_at IS NOT NULL)
                  OR EXISTS (SELECT 1 FROM public.educator_note_folder_purchases fp WHERE fp.buyer_id = u.id AND fp.captured_at IS NOT NULL))`,
            );
        }

        const res = await db.query(
            `SELECT u.id,
                    CASE WHEN u.account_type = 'club' THEN 'club' ELSE 'personal' END AS acc_type,
                    u.email,
                    COALESCE(u.first_name, u.username, 'Orbix member') AS display_name,
                    COALESCE(p.marketing_emails_enabled, true) AS marketing_emails_enabled,
                    COALESCE(p.product_updates_enabled, true) AS product_updates_enabled,
                    COALESCE(p.in_app_banners_enabled, true) AS in_app_banners_enabled,
                    COALESCE(p.max_weekly_marketing_notices, 3) AS max_weekly_marketing_notices,
                    (SELECT COUNT(*)::int
                     FROM orbix_comms.official_announcement_deliveries d
                     JOIN orbix_comms.official_announcements oa ON oa.id = d.announcement_id
                     WHERE d.account_type = CASE WHEN u.account_type = 'club' THEN 'club' ELSE 'personal' END
                       AND d.account_id = u.id
                       AND oa.communication_class = 'marketing'
                       AND d.status IN ('delivered', 'accepted')
                       AND d.created_at >= NOW() - INTERVAL '7 days') AS weekly_mkt
             FROM public.users u
             LEFT JOIN orbix_comms.account_communication_preferences p
               ON p.account_id = u.id
              AND p.account_type = CASE WHEN u.account_type = 'club' THEN 'club' ELSE 'personal' END
             WHERE ${extras.join(" AND ")}
             LIMIT ${limit}`,
            params,
        ).catch(() => ({ rows: [] }));

        for (const r of res.rows) {
            if (excludeSet.has(r.id)) continue;
            candidates.push({
                accountType: r.acc_type === "club" ? "club" : "personal",
                accountId: r.id,
                email: r.email ?? null,
                name: r.display_name ?? "Orbix member",
                marketingEmailsEnabled: Boolean(r.marketing_emails_enabled),
                productUpdatesEnabled: Boolean(r.product_updates_enabled),
                inAppBannersEnabled: Boolean(r.in_app_banners_enabled),
                weeklyMarketingCount: Number(r.weekly_mkt ?? 0),
                maxWeeklyMarketing: Number(r.max_weekly_marketing_notices ?? 3),
            });
        }
    }

    if (rules.accountTypes.includes("educator")) {
        const params: unknown[] = [];
        const extras: string[] = [`e.deactivated_at IS NULL`, `e.status IN ('active', 'verification_required')`];
        if (rules.verifiedOnly) {
            extras.push(`e.verification_status = 'verified'`);
        }
        const res = await db.query(
            `SELECT e.id, e.email, COALESCE(e.username, 'Creator') AS display_name,
                    COALESCE(p.marketing_emails_enabled, true) AS marketing_emails_enabled,
                    COALESCE(p.product_updates_enabled, true) AS product_updates_enabled,
                    COALESCE(p.in_app_banners_enabled, true) AS in_app_banners_enabled,
                    COALESCE(p.max_weekly_marketing_notices, 3) AS max_weekly_marketing_notices,
                    (SELECT COUNT(*)::int
                     FROM orbix_comms.official_announcement_deliveries d
                     JOIN orbix_comms.official_announcements oa ON oa.id = d.announcement_id
                     WHERE d.account_type = 'educator' AND d.account_id = e.id
                       AND oa.communication_class = 'marketing'
                       AND d.status IN ('delivered', 'accepted')
                       AND d.created_at >= NOW() - INTERVAL '7 days') AS weekly_mkt
             FROM public.educator_accounts e
             LEFT JOIN orbix_comms.account_communication_preferences p
               ON p.account_id = e.id AND p.account_type = 'educator'
             WHERE ${extras.join(" AND ")}
             LIMIT ${limit}`,
            params,
        ).catch(() => ({ rows: [] }));

        for (const r of res.rows) {
            if (excludeSet.has(r.id)) continue;
            candidates.push({
                accountType: "educator",
                accountId: r.id,
                email: r.email ?? null,
                name: r.display_name ?? "Creator",
                marketingEmailsEnabled: Boolean(r.marketing_emails_enabled),
                productUpdatesEnabled: Boolean(r.product_updates_enabled),
                inAppBannersEnabled: Boolean(r.in_app_banners_enabled),
                weeklyMarketingCount: Number(r.weekly_mkt ?? 0),
                maxWeeklyMarketing: Number(r.max_weekly_marketing_notices ?? 3),
            });
        }
    }

    const eligible: TargetedRecipientRow[] = [];
    let suppressedCount = 0;
    const byAccountType: Record<PublicAccountType, number> = { personal: 0, club: 0, educator: 0 };

    for (const c of candidates) {
        if (communicationClass === "marketing") {
            if (!c.marketingEmailsEnabled || c.weeklyMarketingCount >= c.maxWeeklyMarketing) {
                suppressedCount += 1;
                continue;
            }
        } else if (communicationClass === "product" && !c.productUpdatesEnabled) {
            suppressedCount += 1;
            continue;
        }
        eligible.push(c);
        byAccountType[c.accountType] = (byAccountType[c.accountType] ?? 0) + 1;
    }

    return { eligible, suppressedCount, byAccountType };
}

export async function getAnnouncementsOverview(window: AnalyticsQueryWindow, db: PoolClient) {
    const bucketTrunc = window.granularity === "hour" ? "hour" : "day";
    const bucketFormat = window.granularity === "hour" ? "YYYY-MM-DD HH24:00" : "YYYY-MM-DD";
    const keys = buildTimeBucketKeys(window);

    const [
        summaryRes,
        deliveryTrendRes,
        eventTrendRes,
        typePerfRes,
        channelRes,
        audienceRes,
        heatmapRes,
        latencyRes,
        failCatRes,
        campaignPerfRes,
        fatigueRes,
        recentRes,
        templatesRes,
        demoRes,
    ] = await Promise.all([
        db.query(`
            SELECT
                (SELECT COUNT(*)::int FROM orbix_comms.official_announcements WHERE status IN ('published', 'partially_delivered') AND (expires_at IS NULL OR expires_at > NOW())) AS active_count,
                (SELECT COUNT(*)::int FROM orbix_comms.official_announcements WHERE status = 'scheduled') AS scheduled_count,
                (SELECT COUNT(*)::int FROM orbix_comms.official_announcement_deliveries WHERE status IN ('delivered', 'accepted') AND created_at BETWEEN $1 AND $2) AS delivered_cur,
                (SELECT COUNT(*)::int FROM orbix_comms.official_announcement_deliveries WHERE status IN ('delivered', 'accepted') AND created_at BETWEEN $3 AND $4) AS delivered_prev,
                (SELECT COUNT(DISTINCT (account_type, account_id))::int FROM orbix_comms.official_announcement_deliveries WHERE status IN ('delivered', 'accepted') AND created_at BETWEEN $1 AND $2) AS unique_reached_cur,
                (SELECT COUNT(*)::int FROM orbix_comms.official_announcement_deliveries WHERE status = 'failed' AND created_at BETWEEN $1 AND $2) AS failed_cur,
                (SELECT COUNT(*)::int FROM orbix_comms.official_announcement_deliveries WHERE status = 'suppressed' AND created_at BETWEEN $1 AND $2) AS suppressed_cur,
                (SELECT COUNT(DISTINCT (account_type, account_id))::int FROM orbix_comms.official_announcement_events WHERE event_type = 'read' AND occurred_at BETWEEN $1 AND $2) AS unique_reads_cur,
                (SELECT COUNT(DISTINCT (account_type, account_id))::int FROM orbix_comms.official_announcement_events WHERE event_type = 'cta_click' AND occurred_at BETWEEN $1 AND $2) AS unique_clicks_cur,
                (SELECT COUNT(DISTINCT (account_type, account_id))::int FROM orbix_comms.official_announcement_events WHERE event_type = 'dismiss' AND occurred_at BETWEEN $1 AND $2) AS unique_dismiss_cur
        `, [window.fromIso, window.toIso, window.prevFromIso, window.prevToIso]),
        db.query(`
            SELECT to_char(date_trunc('${bucketTrunc}', created_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                   COUNT(*) FILTER (WHERE status IN ('delivered', 'accepted'))::int AS delivered,
                   COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
                   COUNT(*) FILTER (WHERE status = 'suppressed')::int AS suppressed,
                   COUNT(DISTINCT (account_type, account_id)) FILTER (WHERE status IN ('delivered', 'accepted'))::int AS unique_reach
            FROM orbix_comms.official_announcement_deliveries
            WHERE created_at BETWEEN $1 AND $2
            GROUP BY 1
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT to_char(date_trunc('${bucketTrunc}', occurred_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                   COUNT(*) FILTER (WHERE event_type = 'impression')::int AS impressions,
                   COUNT(*) FILTER (WHERE event_type = 'read')::int AS reads,
                   COUNT(*) FILTER (WHERE event_type = 'cta_click')::int AS clicks,
                   COUNT(*) FILTER (WHERE event_type = 'dismiss')::int AS dismissals
            FROM orbix_comms.official_announcement_events
            WHERE occurred_at BETWEEN $1 AND $2
            GROUP BY 1
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT oa.announcement_type,
                   COUNT(DISTINCT oa.id)::int AS campaigns,
                   COUNT(ev.id) FILTER (WHERE ev.event_type IN ('read', 'cta_click'))::int AS engagements,
                   COUNT(DISTINCT d.id) FILTER (WHERE d.status IN ('delivered', 'accepted'))::int AS deliveries
            FROM orbix_comms.official_announcements oa
            LEFT JOIN orbix_comms.official_announcement_deliveries d ON d.announcement_id = oa.id AND d.created_at BETWEEN $1 AND $2
            LEFT JOIN orbix_comms.official_announcement_events ev ON ev.announcement_id = oa.id AND ev.occurred_at BETWEEN $1 AND $2
            GROUP BY oa.announcement_type
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT d.channel,
                   COUNT(DISTINCT (d.account_type, d.account_id)) FILTER (WHERE d.status IN ('delivered', 'accepted'))::int AS delivered,
                   COUNT(DISTINCT (ev.account_type, ev.account_id)) FILTER (WHERE ev.event_type = 'read')::int AS reads,
                   COUNT(DISTINCT (ev.account_type, ev.account_id)) FILTER (WHERE ev.event_type = 'cta_click')::int AS clicks
            FROM orbix_comms.official_announcement_deliveries d
            LEFT JOIN orbix_comms.official_announcement_events ev
              ON ev.announcement_id = d.announcement_id AND ev.account_type = d.account_type AND ev.account_id = d.account_id AND ev.channel = d.channel
            WHERE d.created_at BETWEEN $1 AND $2
            GROUP BY d.channel
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT d.account_type,
                   COUNT(DISTINCT (d.account_type, d.account_id)) FILTER (WHERE d.status IN ('delivered', 'accepted'))::int AS reached,
                   COUNT(DISTINCT (ev.account_type, ev.account_id)) FILTER (WHERE ev.event_type = 'read')::int AS reads,
                   COUNT(DISTINCT (ev.account_type, ev.account_id)) FILTER (WHERE ev.event_type = 'cta_click')::int AS clicks
            FROM orbix_comms.official_announcement_deliveries d
            LEFT JOIN orbix_comms.official_announcement_events ev
              ON ev.announcement_id = d.announcement_id AND ev.account_type = d.account_type AND ev.account_id = d.account_id
            WHERE d.created_at BETWEEN $1 AND $2
            GROUP BY d.account_type
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT EXTRACT(DOW FROM occurred_at AT TIME ZONE $3)::int AS dow,
                   EXTRACT(HOUR FROM occurred_at AT TIME ZONE $3)::int AS hr,
                   COUNT(*)::int AS cnt
            FROM orbix_comms.official_announcement_events
            WHERE occurred_at BETWEEN $1 AND $2
            GROUP BY 1, 2
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT CASE
                     WHEN delivery_latency_ms < 100 THEN '< 100ms'
                     WHEN delivery_latency_ms < 500 THEN '100-500ms'
                     WHEN delivery_latency_ms < 2000 THEN '0.5-2s'
                     WHEN delivery_latency_ms < 10000 THEN '2-10s'
                     ELSE '10s+'
                   END AS bucket,
                   COUNT(*)::int AS cnt
            FROM orbix_comms.official_announcement_deliveries
            WHERE delivery_latency_ms IS NOT NULL AND created_at BETWEEN $1 AND $2
            GROUP BY 1
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT COALESCE(error_category, 'unknown_error') AS err_cat, COUNT(*)::int AS cnt
            FROM orbix_comms.official_announcement_deliveries
            WHERE status IN ('failed', 'suppressed') AND created_at BETWEEN $1 AND $2
            GROUP BY 1
            ORDER BY cnt DESC
            LIMIT 10
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT oa.id, oa.title, oa.announcement_type, oa.severity, oa.status, oa.published_at,
                   COUNT(d.id) FILTER (WHERE d.status IN ('delivered', 'accepted'))::int AS delivered,
                   COUNT(d.id) FILTER (WHERE d.status = 'failed')::int AS failed,
                   COUNT(ev.id) FILTER (WHERE ev.event_type = 'read')::int AS reads,
                   COUNT(ev.id) FILTER (WHERE ev.event_type = 'cta_click')::int AS clicks,
                   COUNT(ev.id) FILTER (WHERE ev.event_type = 'dismiss')::int AS dismissals
            FROM orbix_comms.official_announcements oa
            LEFT JOIN orbix_comms.official_announcement_deliveries d ON d.announcement_id = oa.id
            LEFT JOIN orbix_comms.official_announcement_events ev ON ev.announcement_id = oa.id
            GROUP BY oa.id
            ORDER BY COALESCE(oa.published_at, oa.created_at) DESC
            LIMIT 15
        `),
        db.query(`
            WITH per_user AS (
                SELECT account_type, account_id, COUNT(*)::int AS notices
                FROM orbix_comms.official_announcement_deliveries
                WHERE status IN ('delivered', 'accepted') AND created_at >= NOW() - INTERVAL '7 days'
                GROUP BY account_type, account_id
            )
            SELECT CASE
                     WHEN notices = 1 THEN '1 notice'
                     WHEN notices = 2 THEN '2 notices'
                     WHEN notices = 3 THEN '3 notices'
                     ELSE '4+ notices'
                   END AS freq_bucket,
                   COUNT(*)::int AS users
            FROM per_user
            GROUP BY 1
        `),
        db.query(`
            SELECT id, internal_name, title, announcement_type, severity, communication_class,
                   audience_rules, channels, status, estimated_recipients, suppressed_recipients,
                   scheduled_for, published_at, expires_at, created_at, is_demo
            FROM orbix_comms.official_announcements
            ORDER BY COALESCE(scheduled_for, published_at, created_at) DESC
            LIMIT 30
        `),
        db.query(`SELECT * FROM orbix_comms.official_announcement_templates ORDER BY name ASC`),
        db.query(`SELECT EXISTS (SELECT 1 FROM orbix_comms.official_announcements WHERE is_demo = true LIMIT 1) AS has_demo`),
    ]);

    const s = summaryRes.rows[0] ?? {};
    const reachedCur = Number(s.unique_reached_cur ?? 0);
    const readsCur = Number(s.unique_reads_cur ?? 0);
    const clicksCur = Number(s.unique_clicks_cur ?? 0);
    const readRate = reachedCur > 0 ? Math.round((readsCur / reachedCur) * 1000) / 10 : null;
    const clickRate = readsCur > 0 ? Math.round((clicksCur / readsCur) * 1000) / 10 : null;

    const kpis: KpiCardDTO[] = [
        makeBusinessKpi({ id: "active_announcements", metricId: "announcements_active", label: "Active broadcasts", current: Number(s.active_count ?? 0), unit: "integer" }),
        makeBusinessKpi({ id: "scheduled_announcements", metricId: "announcements_scheduled", label: "Scheduled", current: Number(s.scheduled_count ?? 0), unit: "integer" }),
        makeBusinessKpi({
            id: "delivered_period",
            metricId: "announcements_delivered",
            label: "Deliveries in period",
            current: Number(s.delivered_cur ?? 0),
            previous: Number(s.delivered_prev ?? 0),
            unit: "integer",
            higherIsBetter: true,
        }),
        makeBusinessKpi({ id: "unique_reach", metricId: "announcements_unique_reach", label: "Unique accounts reached", current: reachedCur, unit: "integer" }),
        makeBusinessKpi({ id: "unique_read_rate", metricId: "announcement_unique_read_rate", label: "Unique read rate", current: readRate, unit: "percent", higherIsBetter: true }),
        makeBusinessKpi({ id: "cta_ctr", metricId: "announcements_cta_ctr", label: "CTA click-through", current: clickRate, unit: "percent", higherIsBetter: true }),
        makeBusinessKpi({ id: "failed_deliveries", metricId: "announcements_failed_deliveries", label: "Failed deliveries", current: Number(s.failed_cur ?? 0), unit: "integer", higherIsBetter: false }),
        makeBusinessKpi({ id: "suppressed_count", metricId: "announcements_suppressed", label: "Suppressed (prefs/caps)", current: Number(s.suppressed_cur ?? 0), unit: "integer" }),
    ];

    const dMap = new Map(deliveryTrendRes.rows.map((r) => [r.bucket, r]));
    const eMap = new Map(eventTrendRes.rows.map((r) => [r.bucket, r]));
    const latOrder = ["< 100ms", "100-500ms", "0.5-2s", "2-10s", "10s+"];
    const latMap = new Map(latencyRes.rows.map((r) => [r.bucket, Number(r.cnt)]));

    const failTotal = failCatRes.rows.reduce((acc, r) => acc + Number(r.cnt), 0);
    let failCum = 0;
    const failPareto = failCatRes.rows.map((r) => {
        failCum += Number(r.cnt);
        return { label: r.err_cat, count: Number(r.cnt), cumPct: failTotal > 0 ? Math.round((failCum / failTotal) * 1000) / 10 : 0 };
    });

    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
    const heatLookup = new Map(heatmapRes.rows.map((r) => [`${r.dow}-${r.hr}`, Number(r.cnt)]));
    const heatmapCells: Array<[number, number, number | null]> = [];
    for (let d = 0; d < 7; d += 1) {
        for (let h = 0; h < 24; h += 1) {
            heatmapCells.push([h, d, heatLookup.get(`${d}-${h}`) ?? 0]);
        }
    }

    const typeLabels = new Map<string, string>(OFFICIAL_ANNOUNCEMENT_TYPES.map((t) => [t.id, t.label]));
    const charts: FinanceChartBundle[] = [
        {
            id: "announcement_delivery_timeline",
            title: "Announcement delivery volume",
            kind: "line",
            unit: "integer",
            xAxis: keys,
            series: [{ name: "Delivered", data: keys.map((k) => Number(dMap.get(k)?.delivered ?? 0)), color: "#60a5fa" }],
        },
        {
            id: "delivery_success_failure",
            title: "Delivery success, suppressed & failure",
            kind: "bar",
            stacked: true,
            unit: "integer",
            xAxis: keys,
            series: [
                { name: "Delivered", data: keys.map((k) => Number(dMap.get(k)?.delivered ?? 0)), color: "#34d399" },
                { name: "Suppressed", data: keys.map((k) => Number(dMap.get(k)?.suppressed ?? 0)), color: "#f59e0b" },
                { name: "Failed", data: keys.map((k) => Number(dMap.get(k)?.failed ?? 0)), color: "#fb7185" },
            ],
        },
        {
            id: "unique_reach",
            title: "Unique reach",
            kind: "area",
            unit: "integer",
            xAxis: keys,
            series: [{ name: "Unique accounts", data: keys.map((k) => Number(dMap.get(k)?.unique_reach ?? 0)), area: true, color: "#38bdf8" }],
        },
        {
            id: "read_rate_trend",
            title: "Read rate & engagement trend",
            kind: "line",
            unit: "integer",
            xAxis: keys,
            series: [
                { name: "Reads", data: keys.map((k) => Number(eMap.get(k)?.reads ?? 0)), color: "#34d399" },
                { name: "Impressions", data: keys.map((k) => Number(eMap.get(k)?.impressions ?? 0)), color: "#a78bfa" },
            ],
        },
        {
            id: "cta_ctr_funnel",
            title: "CTA click-through conversion funnel",
            kind: "funnel",
            unit: "integer",
            items: [
                { name: "Delivered Accounts", value: reachedCur },
                { name: "Unique Reads", value: readsCur },
                { name: "CTA Clicks", value: clicksCur },
            ],
        },
        {
            id: "engagement_by_audience",
            title: "Engagement by public account type",
            kind: "bar",
            unit: "integer",
            xAxis: audienceRes.rows.map((r) => r.account_type),
            series: [
                { name: "Reached", data: audienceRes.rows.map((r) => Number(r.reached)), color: "#60a5fa" },
                { name: "Read", data: audienceRes.rows.map((r) => Number(r.reads)), color: "#34d399" },
                { name: "Clicked CTA", data: audienceRes.rows.map((r) => Number(r.clicks)), color: "#f59e0b" },
            ],
            emptyReason: audienceRes.rows.length ? undefined : "No targeted deliveries recorded in period.",
        },
        {
            id: "announcement_type_performance",
            title: "Announcement type performance",
            kind: "treemap",
            unit: "integer",
            items: typePerfRes.rows.map((r) => ({
                name: typeLabels.get(r.announcement_type) ?? r.announcement_type,
                value: Number(r.engagements) || Number(r.deliveries) || Number(r.campaigns),
            })),
            emptyReason: typePerfRes.rows.length ? undefined : "No official announcements sent in window.",
        },
        {
            id: "engagement_by_channel",
            title: "Engagement by channel",
            kind: "bar",
            unit: "integer",
            xAxis: channelRes.rows.map((r) => r.channel),
            series: [
                { name: "Delivered", data: channelRes.rows.map((r) => Number(r.delivered)), color: "#60a5fa" },
                { name: "Reads", data: channelRes.rows.map((r) => Number(r.reads)), color: "#34d399" },
                { name: "Clicks", data: channelRes.rows.map((r) => Number(r.clicks)), color: "#f59e0b" },
            ],
            emptyReason: channelRes.rows.length ? undefined : "No channel deliveries recorded in window.",
        },
        {
            id: "engagement_heatmap",
            title: "Engagement by weekday & hour",
            kind: "heatmap",
            xAxis: hours,
            yAxis: days,
            heatmapCells,
        },
        {
            id: "delivery_latency_histogram",
            title: "Delivery latency distribution",
            kind: "bar",
            unit: "integer",
            xAxis: latOrder,
            series: [{ name: "Deliveries", data: latOrder.map((b) => latMap.get(b) ?? 0), color: "#a78bfa" }],
        },
        {
            id: "dismissal_rate_trend",
            title: "Announcement dismissal trend",
            kind: "line",
            unit: "integer",
            xAxis: keys,
            series: [{ name: "Dismissals", data: keys.map((k) => Number(eMap.get(k)?.dismissals ?? 0)), color: "#f472b6" }],
        },
        {
            id: "delivery_failure_categories",
            title: "Delivery failures & suppressions (Pareto)",
            kind: "bar",
            unit: "integer",
            xAxis: failPareto.map((f) => f.label),
            series: [
                { name: "Count", data: failPareto.map((f) => f.count), color: "#fb7185" },
                { name: "Cumulative %", data: failPareto.map((f) => f.cumPct), color: "#f59e0b" },
            ],
            emptyReason: failPareto.length ? undefined : "Zero failed or suppressed deliveries in period.",
        },
        {
            id: "notification_fatigue",
            title: "Notification fatigue (7-day frequency per account)",
            kind: "bar",
            unit: "integer",
            xAxis: ["1 notice", "2 notices", "3 notices", "4+ notices"],
            series: [
                {
                    name: "Accounts",
                    data: ["1 notice", "2 notices", "3 notices", "4+ notices"].map(
                        (b) => Number(fatigueRes.rows.find((r) => r.freq_bucket === b)?.users ?? 0),
                    ),
                    color: "#38bdf8",
                },
            ],
        },
    ];

    return {
        generatedAt: new Date().toISOString(),
        window,
        demoDataPresent: Boolean(demoRes.rows[0]?.has_demo),
        kpis,
        charts,
        campaignPerformanceTable: campaignPerfRes.rows.map((r) => ({
            id: r.id,
            title: r.title,
            announcementType: r.announcement_type,
            severity: r.severity,
            status: r.status,
            publishedAt: r.published_at,
            delivered: Number(r.delivered),
            failed: Number(r.failed),
            reads: Number(r.reads),
            clicks: Number(r.clicks),
            dismissals: Number(r.dismissals),
            readRatePct: Number(r.delivered) > 0 ? Math.round((Number(r.reads) / Number(r.delivered)) * 1000) / 10 : 0,
            ctrPct: Number(r.reads) > 0 ? Math.round((Number(r.clicks) / Number(r.reads)) * 1000) / 10 : 0,
        })),
        announcements: recentRes.rows,
        templates: templatesRes.rows,
        metricCaveats: [
            "Official Orbix announcements live strictly in orbix_comms and are never writable by clubs or public accounts.",
            "Archiving stops further in-app visibility and cancels unsent queued items; already dispatched emails cannot be recalled.",
            "External broadcast email (100+ recipients or all-platform reach) enforces two-administrator approval.",
        ],
    };
}

export async function createOrUpdateAnnouncement(
    adminId: string,
    input: {
        id?: string | undefined;
        internalName?: string | undefined;
        title: string;
        bodyMarkdown: string;
        announcementType: OfficialAnnouncementType;
        severity?: OfficialAnnouncementSeverity | undefined;
        audienceRules?: unknown;
        channels?: unknown;
        ctaLabel?: string | null | undefined;
        ctaUrl?: string | null | undefined;
        dismissible?: boolean | undefined;
        priority?: number | undefined;
        expiresAt?: string | null | undefined;
        timezone?: "Asia/Kolkata" | "UTC" | undefined;
    },
    db: PoolClient,
) {
    const typeSpec = VALID_ANNOUNCEMENT_TYPES.get(input.announcementType);
    if (!typeSpec) {
        throw new BusinessModuleError(400, "INVALID_TYPE", "Invalid official announcement type.");
    }
    const title = input.title.trim();
    const markdown = input.bodyMarkdown.trim();
    if (title.length < 4 || title.length > 200 || markdown.length < 10) {
        throw new BusinessModuleError(400, "INVALID_CONTENT", "Title (min 4 chars) and message body (min 10 chars) are required.");
    }

    const sanitizedHtml = renderSanitizedAnnouncementHtml(markdown);
    const audienceRules = normalizeAudienceRules(input.audienceRules);
    const channels = normalizeChannels(input.channels);
    const severity: OfficialAnnouncementSeverity = input.severity ?? typeSpec.defaultSeverity;
    const communicationClass = typeSpec.communicationClass;
    const ctaUrl = input.ctaUrl ? sanitizeAnnouncementUrl(input.ctaUrl) : null;
    if (input.ctaUrl && !ctaUrl) {
        throw new BusinessModuleError(400, "INVALID_CTA_URL", "CTA URL must start with '/' or use https:// or http://.");
    }
    const ctaLabel = input.ctaLabel?.trim().slice(0, 64) || null;
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
        throw new BusinessModuleError(400, "INVALID_EXPIRY", "Invalid expiresAt timestamp.");
    }

    const estimate = await resolveTargetedRecipients(audienceRules, communicationClass, db, 10_000);

    if (input.id) {
        const annId = assertUuid(input.id, "announcementId");
        const cur = await db.query(`SELECT * FROM orbix_comms.official_announcements WHERE id = $1 FOR UPDATE`, [annId]);
        const row = cur.rows[0];
        if (!row) throw new BusinessModuleError(404, "ANNOUNCEMENT_NOT_FOUND", "Official announcement not found.");
        if (!["draft", "scheduled"].includes(row.status)) {
            throw new BusinessModuleError(400, "IMMUTABLE_ANNOUNCEMENT", `Cannot edit announcement in status '${row.status}'. Duplicate or create a new update instead.`);
        }
        const nextRev = Number(row.current_revision) + 1;
        const updated = await db.query(
            `UPDATE orbix_comms.official_announcements
             SET internal_name = $1, title = $2, body_markdown = $3, body_html_sanitized = $4,
                 announcement_type = $5, severity = $6, communication_class = $7,
                 audience_rules = $8::jsonb, channels = $9::jsonb,
                 cta_label = $10, cta_url = $11, dismissible = $12, priority = $13,
                 expires_at = $14, timezone = $15,
                 current_revision = $16,
                 approved_by_admin_id = NULL,
                 approved_revision = NULL,
                 estimated_recipients = $17,
                 suppressed_recipients = $18,
                 updated_at = NOW()
             WHERE id = $19
             RETURNING *`,
            [
                input.internalName?.trim().slice(0, 140) || title.slice(0, 140),
                title,
                markdown,
                sanitizedHtml,
                input.announcementType,
                severity,
                communicationClass,
                JSON.stringify(audienceRules),
                JSON.stringify(channels),
                ctaLabel,
                ctaUrl,
                input.dismissible ?? true,
                Math.min(100, Math.max(-10, Number(input.priority ?? 0))),
                expiresAt,
                input.timezone ?? "Asia/Kolkata",
                nextRev,
                estimate.eligible.length,
                estimate.suppressedCount,
                annId,
            ],
        );
        await db.query(
            `INSERT INTO orbix_comms.official_announcement_revisions
                (announcement_id, revision_number, title, body_markdown, body_html_sanitized, audience_rules, channels, cta_label, cta_url, edited_by_admin_id)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10)`,
            [annId, nextRev, title, markdown, sanitizedHtml, JSON.stringify(audienceRules), JSON.stringify(channels), ctaLabel, ctaUrl, adminId],
        );
        return { announcement: updated.rows[0], audienceEstimate: estimate.byAccountType, totalEligible: estimate.eligible.length, suppressedCount: estimate.suppressedCount };
    }

    const ins = await db.query(
        `INSERT INTO orbix_comms.official_announcements
            (internal_name, title, body_markdown, body_html_sanitized, announcement_type, severity, communication_class,
             audience_rules, channels, cta_label, cta_url, dismissible, priority, expires_at, timezone,
             current_revision, estimated_recipients, suppressed_recipients, created_by_admin_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12, $13, $14, $15, 1, $16, $17, $18)
         RETURNING *`,
        [
            input.internalName?.trim().slice(0, 140) || title.slice(0, 140),
            title,
            markdown,
            sanitizedHtml,
            input.announcementType,
            severity,
            communicationClass,
            JSON.stringify(audienceRules),
            JSON.stringify(channels),
            ctaLabel,
            ctaUrl,
            input.dismissible ?? true,
            Math.min(100, Math.max(-10, Number(input.priority ?? 0))),
            expiresAt,
            input.timezone ?? "Asia/Kolkata",
            estimate.eligible.length,
            estimate.suppressedCount,
            adminId,
        ],
    );
    const ann = ins.rows[0];
    await db.query(
        `INSERT INTO orbix_comms.official_announcement_revisions
            (announcement_id, revision_number, title, body_markdown, body_html_sanitized, audience_rules, channels, cta_label, cta_url, edited_by_admin_id)
         VALUES ($1, 1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9)`,
        [ann.id, title, markdown, sanitizedHtml, JSON.stringify(audienceRules), JSON.stringify(channels), ctaLabel, ctaUrl, adminId],
    );

    return { announcement: ann, audienceEstimate: estimate.byAccountType, totalEligible: estimate.eligible.length, suppressedCount: estimate.suppressedCount };
}

export async function estimateAnnouncementAudience(
    rawRules: unknown,
    announcementType: OfficialAnnouncementType,
    db: PoolClient,
) {
    const typeSpec = VALID_ANNOUNCEMENT_TYPES.get(announcementType) ?? OFFICIAL_ANNOUNCEMENT_TYPES[0];
    const rules = normalizeAudienceRules(rawRules);
    const est = await resolveTargetedRecipients(rules, typeSpec.communicationClass, db, 10_000);
    return {
        rules,
        eligibleCount: est.eligible.length,
        suppressedCount: est.suppressedCount,
        byAccountType: est.byAccountType,
    };
}

export async function approveAnnouncementBroadcast(
    rawId: string,
    approverAdminId: string,
    db: PoolClient,
) {
    const id = assertUuid(rawId, "announcementId");
    const locked = await db.query(`SELECT * FROM orbix_comms.official_announcements WHERE id = $1 FOR UPDATE`, [id]);
    const row = locked.rows[0];
    if (!row) throw new BusinessModuleError(404, "ANNOUNCEMENT_NOT_FOUND", "Official announcement not found.");
    if (row.created_by_admin_id === approverAdminId) {
        throw new BusinessModuleError(403, "FOUR_EYES_REQUIRED", "A second distinct administrator must approve large email broadcasts.");
    }
    const upd = await db.query(
        `UPDATE orbix_comms.official_announcements
         SET approved_by_admin_id = $1,
             approved_revision = current_revision,
             updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [approverAdminId, id],
    );
    return upd.rows[0];
}

export async function publishOrScheduleAnnouncement(
    rawId: string,
    adminId: string,
    input: { mode: "publish_now" | "schedule"; scheduledFor?: string | undefined; isDemo?: boolean | undefined },
    db: PoolClient,
) {
    const id = assertUuid(rawId, "announcementId");
    const locked = await db.query(`SELECT * FROM orbix_comms.official_announcements WHERE id = $1 FOR UPDATE`, [id]);
    const ann = locked.rows[0];
    if (!ann) throw new BusinessModuleError(404, "ANNOUNCEMENT_NOT_FOUND", "Official announcement not found.");
    if (!["draft", "scheduled"].includes(ann.status)) {
        throw new BusinessModuleError(400, "INVALID_STATE", `Announcement in state '${ann.status}' cannot be scheduled or published.`);
    }

    const channels = normalizeChannels(ann.channels);
    const rules = normalizeAudienceRules(ann.audience_rules);
    const est = await resolveTargetedRecipients(rules, ann.communication_class, db, 10_000);
    const requiresFourEyes =
        channels.includes("email") &&
        (est.eligible.length >= 100 || rules.accountTypes.length === 3);

    if (requiresFourEyes && (!ann.approved_by_admin_id || ann.approved_revision !== ann.current_revision)) {
        throw new BusinessModuleError(
            409,
            "FOUR_EYES_APPROVAL_REQUIRED",
            "Broad email broadcasts (100+ recipients or all 3 account types) require peer approval from a second administrator for the current revision.",
        );
    }

    if (input.mode === "schedule") {
        if (!input.scheduledFor) {
            throw new BusinessModuleError(400, "SCHEDULE_TIME_REQUIRED", "scheduledFor timestamp is required when scheduling.");
        }
        const schedAt = new Date(input.scheduledFor);
        if (Number.isNaN(schedAt.getTime()) || schedAt.getTime() <= Date.now() - 60_000) {
            throw new BusinessModuleError(400, "INVALID_SCHEDULE_TIME", "Scheduled time must be in the future.");
        }
        const res = await db.query(
            `UPDATE orbix_comms.official_announcements
             SET status = 'scheduled', scheduled_for = $1, estimated_recipients = $2, suppressed_recipients = $3, updated_at = NOW()
             WHERE id = $4
             RETURNING *`,
            [schedAt, est.eligible.length, est.suppressedCount, id],
        );
        return res.rows[0];
    }

    // Immediate publication: freeze deliveries deterministically inside outbox and mark publishing/published
    const now = new Date();
    const statusTarget: OfficialAnnouncementStatus = channels.includes("email") ? "publishing" : "published";

    await db.query(
        `UPDATE orbix_comms.official_announcements
         SET status = $1,
             scheduled_for = NULL,
             published_at = COALESCE(published_at, $2),
             estimated_recipients = $3,
             suppressed_recipients = $4,
             is_demo = COALESCE($5, is_demo),
             updated_at = NOW()
         WHERE id = $6`,
        [statusTarget, now, est.eligible.length, est.suppressedCount, input.isDemo ?? null, id],
    );

    for (const recipient of est.eligible) {
        for (const channel of channels) {
            const isInstantInApp = channel !== "email" && channel !== "push";
            await db.query(
                `INSERT INTO orbix_comms.official_announcement_deliveries
                    (announcement_id, revision_number, account_type, account_id, channel, status, delivered_at, delivery_latency_ms)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 ON CONFLICT (announcement_id, account_type, account_id, channel) DO NOTHING`,
                [
                    id,
                    ann.current_revision,
                    recipient.accountType,
                    recipient.accountId,
                    channel,
                    isInstantInApp ? "delivered" : "queued",
                    isInstantInApp ? now : null,
                    isInstantInApp ? 15 : null,
                ],
            );

            if (channel === "in_app_notification" && recipient.accountType !== "educator") {
                await db.query(
                    `INSERT INTO public.user_notifications
                        (user_id, username, recipient_id, title, body, type, notification_type, metadata, is_read, is_user_initiated, delivery_status, created_at)
                     VALUES ($1, $2, $1, $3, $4, 'official_announcement', 'official_orbix_announcement', $5::jsonb, false, false, 'delivered', NOW())`,
                    [
                        recipient.accountId,
                        recipient.name,
                        ann.title,
                        ann.body_markdown.slice(0, 180),
                        JSON.stringify({
                            isOfficialOrbix: true,
                            announcementId: id,
                            announcementType: ann.announcement_type,
                            severity: ann.severity,
                            ctaUrl: ann.cta_url,
                        }),
                    ],
                ).catch(() => {});
            }
        }
    }

    void recordAnalyticsEvent(
        {
            eventName: "announcement.published",
            subtitle: `Published official announcement (${est.eligible.length} accounts)`,
            actorType: "admin",
            actorRef: `adm:${adminId.slice(0, 8)}`,
            entityType: "official_announcement",
            entityRef: id,
            metadata: { eligibleCount: est.eligible.length, channels },
        },
        db,
    );

    const finalRes = await db.query(`SELECT * FROM orbix_comms.official_announcements WHERE id = $1`, [id]);
    return finalRes.rows[0];
}

export async function sendAnnouncementAdminTestPreview(
    rawId: string,
    admin: { id: string; username: string; email?: string | null },
    db: PoolClient,
) {
    const id = assertUuid(rawId, "announcementId");
    const rowRes = await db.query(`SELECT * FROM orbix_comms.official_announcements WHERE id = $1 LIMIT 1`, [id]);
    const ann = rowRes.rows[0];
    if (!ann) throw new BusinessModuleError(404, "ANNOUNCEMENT_NOT_FOUND", "Official announcement not found.");

    const emailRes = await db.query<{ email: string }>(`SELECT email FROM orbix_admin.admin_accounts WHERE id = $1 LIMIT 1`, [admin.id]);
    const to = emailRes.rows[0]?.email || admin.email;
    if (!to) {
        return { sent: false, note: "Admin test preview rendered in-console; no destination email configured on admin profile." };
    }
    const dispatched = await dispatchEmail({
        to,
        subject: `[TEST PREVIEW] ${ann.title}`,
        text: `${ann.title}\n\n${ann.body_markdown}`,
        html: `<div style="border-left:4px solid #3b82f6;padding:12px 16px;"><strong>TEST PREVIEW (${escapeHtml(ann.announcement_type)})</strong><h2>${escapeHtml(ann.title)}</h2>${ann.body_html_sanitized}</div>`,
        logContext: "Admin Announcement Preview",
    }).catch(() => ({ delivered: false }));

    return { sent: Boolean(dispatched), to, htmlPreview: ann.body_html_sanitized };
}

export async function transitionAnnouncementLifecycle(
    rawId: string,
    action: "cancel" | "archive" | "retry_failed",
    db: PoolClient,
) {
    const id = assertUuid(rawId, "announcementId");
    const locked = await db.query(`SELECT * FROM orbix_comms.official_announcements WHERE id = $1 FOR UPDATE`, [id]);
    const ann = locked.rows[0];
    if (!ann) throw new BusinessModuleError(404, "ANNOUNCEMENT_NOT_FOUND", "Official announcement not found.");

    if (action === "cancel") {
        if (!["scheduled", "publishing"].includes(ann.status)) {
            throw new BusinessModuleError(400, "CANNOT_CANCEL", "Only scheduled or in-flight publishing campaigns can be canceled.");
        }
        await db.query(
            `UPDATE orbix_comms.official_announcements SET status = 'canceled', canceled_at = NOW(), updated_at = NOW() WHERE id = $1`,
            [id],
        );
        await db.query(
            `UPDATE orbix_comms.official_announcement_deliveries SET status = 'canceled', updated_at = NOW() WHERE announcement_id = $1 AND status = 'queued'`,
            [id],
        );
        return { id, status: "canceled", note: "Pending schedule and unsent queued deliveries canceled." };
    }

    if (action === "archive") {
        await db.query(
            `UPDATE orbix_comms.official_announcements SET status = 'archived', archived_at = NOW(), updated_at = NOW() WHERE id = $1`,
            [id],
        );
        await db.query(
            `UPDATE orbix_comms.official_announcement_deliveries SET status = 'canceled', updated_at = NOW() WHERE announcement_id = $1 AND status = 'queued'`,
            [id],
        );
        return {
            id,
            status: "archived",
            note: "Announcement removed from active in-app surfaces. Emails or notifications already sent cannot be recalled.",
        };
    }

    // Bounded retry for failed deliveries (attempts < 3)
    const retryRes = await db.query(
        `UPDATE orbix_comms.official_announcement_deliveries
         SET status = 'queued', next_retry_at = NOW(), updated_at = NOW()
         WHERE announcement_id = $1 AND status = 'failed' AND attempts < 3
         RETURNING id`,
        [id],
    );
    if (retryRes.rowCount && retryRes.rowCount > 0) {
        await db.query(
            `UPDATE orbix_comms.official_announcements SET status = 'publishing', updated_at = NOW() WHERE id = $1`,
            [id],
        );
    }
    return { id, retriedCount: retryRes.rowCount ?? 0, note: "Failed deliveries under retry cap (max 3 attempts) requeued." };
}

export async function getAnnouncementDetail(rawId: string, db: PoolClient) {
    const id = assertUuid(rawId, "announcementId");
    const [annRes, revRes, summaryRes, deliveriesRes] = await Promise.all([
        db.query(`SELECT * FROM orbix_comms.official_announcements WHERE id = $1 LIMIT 1`, [id]),
        db.query(`SELECT * FROM orbix_comms.official_announcement_revisions WHERE announcement_id = $1 ORDER BY revision_number DESC`, [id]),
        db.query(
            `SELECT status, channel, COUNT(*)::int AS cnt
             FROM orbix_comms.official_announcement_deliveries
             WHERE announcement_id = $1
             GROUP BY status, channel`,
            [id],
        ),
        db.query(
            `SELECT id, account_type, account_id, channel, status, error_category, error_message, attempts, delivery_latency_ms, delivered_at, created_at
             FROM orbix_comms.official_announcement_deliveries
             WHERE announcement_id = $1
             ORDER BY created_at DESC
             LIMIT 100`,
            [id],
        ),
    ]);
    if (!annRes.rows[0]) throw new BusinessModuleError(404, "ANNOUNCEMENT_NOT_FOUND", "Official announcement not found.");
    return {
        announcement: annRes.rows[0],
        revisions: revRes.rows,
        deliveryBreakdown: summaryRes.rows,
        sampleDeliveries: deliveriesRes.rows,
    };
}

export async function exportAnnouncementsCsv(db: PoolClient): Promise<string> {
    const res = await db.query(`
        SELECT internal_name, title, announcement_type, severity, status, estimated_recipients, suppressed_recipients, scheduled_for, published_at, created_at
        FROM orbix_comms.official_announcements
        ORDER BY created_at DESC
        LIMIT 1000
    `);
    const headers = ["Internal Name", "Title", "Type", "Severity", "Status", "Estimated Recipients", "Suppressed", "Scheduled For", "Published At", "Created At"];
    const lines = [headers.map(escapeCsvCell).join(",")];
    for (const r of res.rows) {
        lines.push(
            [
                r.internal_name,
                r.title,
                r.announcement_type,
                r.severity,
                r.status,
                r.estimated_recipients,
                r.suppressed_recipients,
                r.scheduled_for ? new Date(r.scheduled_for).toISOString() : "",
                r.published_at ? new Date(r.published_at).toISOString() : "",
                new Date(r.created_at).toISOString(),
            ]
                .map(escapeCsvCell)
                .join(","),
        );
    }
    return lines.join("\r\n");
}
