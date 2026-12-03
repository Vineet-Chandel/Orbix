import { Router, type Request, type RequestHandler, type Response } from "express";
import type { PublicAccountType } from "../../../../shared/adminBusiness/contracts.js";
import { query } from "../../database/client.js";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { recordAnalyticsEvent } from "../../services/adminAnalytics/analyticsEventService.js";
import { UUID_RE } from "../../services/adminBusiness/businessShared.js";
import { educatorSessionHash } from "../../services/educators/session.js";

export const officialAnnouncementsRouter = Router();

interface ViewerAccount {
    id: string;
    type: PublicAccountType;
    email: string;
    name: string;
}

const authenticateViewerAccount: RequestHandler = (req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.get("X-Orbix-Educator") !== "1") {
        return authenticate(req, res, () => {
            const user = req.user;
            if (!user?.id) return res.sendStatus(401);
            res.locals.viewerAccount = {
                id: user.id,
                type: user.accountType === "club" ? "club" : "personal",
                email: user.gmail || user.email || "",
                name: user.firstName || user.username || "Orbix member",
            } satisfies ViewerAccount;
            next();
        });
    }
    const token = educatorSessionHash(req);
    if (!token) return res.status(401).json({ success: false, message: "Sign in required." });
    return query(
        `SELECT e.id, e.email, e.username FROM public.educator_sessions s
         JOIN public.educator_accounts e ON e.id = s.educator_id
         WHERE s.token_hash = $1 AND s.expires_at > now() AND e.deactivated_at IS NULL
           AND e.status IN ('active', 'verification_required')`,
        [token],
    )
        .then(({ rows: [acc] }) => {
            if (!acc) return res.status(401).json({ success: false, message: "Sign in required." });
            res.locals.viewerAccount = {
                id: acc.id,
                type: "educator",
                email: acc.email,
                name: acc.username,
            } satisfies ViewerAccount;
            next();
        })
        .catch(next);
};

/**
 * GET /api/announcements/official
 * Returns active Official Orbix Platform Communications for Personal, Club, or Educator accounts.
 * Strictly isolated from public.club_announcements so clubs cannot spoof Orbix badges.
 */
officialAnnouncementsRouter.get("/", authenticateViewerAccount, async (_req: Request, res: Response) => {
    try {
        const viewer: ViewerAccount = res.locals.viewerAccount;
        const [itemsRes, prefsRes] = await Promise.all([
            query(
                `SELECT oa.id, oa.title, oa.body_html_sanitized, oa.announcement_type, oa.severity,
                        oa.communication_class, oa.channels, oa.cta_label, oa.cta_url,
                        oa.dismissible, oa.priority, oa.published_at, oa.expires_at,
                        EXISTS (
                            SELECT 1 FROM orbix_comms.official_announcement_events ev
                            WHERE ev.announcement_id = oa.id AND ev.account_type = $1 AND ev.account_id = $2 AND ev.event_type = 'read'
                        ) AS is_read,
                        EXISTS (
                            SELECT 1 FROM orbix_comms.official_announcement_events ev
                            WHERE ev.announcement_id = oa.id AND ev.account_type = $1 AND ev.account_id = $2 AND ev.event_type = 'dismiss'
                        ) AS is_dismissed
                 FROM orbix_comms.official_announcements oa
                 WHERE oa.status IN ('published', 'partially_delivered')
                   AND (oa.expires_at IS NULL OR oa.expires_at > NOW())
                   AND (oa.audience_rules -> 'accountTypes') ? $1
                   AND (
                       EXISTS (
                           SELECT 1 FROM orbix_comms.official_announcement_deliveries d
                           WHERE d.announcement_id = oa.id AND d.account_type = $1 AND d.account_id = $2 AND d.status IN ('delivered', 'accepted')
                       )
                       OR oa.communication_class = 'essential'
                       OR oa.is_demo = true
                   )
                 ORDER BY oa.priority DESC, oa.published_at DESC
                 LIMIT 25`,
                [viewer.type, viewer.id],
            ).catch(() => ({ rows: [] })),
            query(
                `SELECT marketing_emails_enabled, product_updates_enabled, in_app_banners_enabled, max_weekly_marketing_notices
                 FROM orbix_comms.account_communication_preferences
                 WHERE account_type = $1 AND account_id = $2
                 LIMIT 1`,
                [viewer.type, viewer.id],
            ).catch(() => ({ rows: [] })),
        ]);

        const prefs = prefsRes.rows[0] ?? {
            marketing_emails_enabled: true,
            product_updates_enabled: true,
            in_app_banners_enabled: true,
            max_weekly_marketing_notices: 3,
        };

        const announcements = itemsRes.rows.map((r) => ({
            id: r.id,
            sourceBadge: "Orbix Official",
            title: r.title,
            bodyHtml: r.body_html_sanitized,
            announcementType: r.announcement_type,
            severity: r.severity,
            communicationClass: r.communication_class,
            channels: Array.isArray(r.channels) ? r.channels : [],
            ctaLabel: r.cta_label ?? null,
            ctaUrl: r.cta_url ?? null,
            dismissible: Boolean(r.dismissible),
            priority: Number(r.priority ?? 0),
            publishedAt: r.published_at,
            expiresAt: r.expires_at,
            isRead: Boolean(r.is_read),
            isDismissed: Boolean(r.is_dismissed),
        }));

        const banners = announcements.filter(
            (a) =>
                !a.isDismissed &&
                a.channels.includes("platform_banner") &&
                (prefs.in_app_banners_enabled || a.communicationClass === "essential"),
        );
        const modals = announcements.filter(
            (a) => !a.isDismissed && a.channels.includes("announcement_modal"),
        );

        return res.json({
            success: true,
            accountType: viewer.type,
            unreadCount: announcements.filter((a) => !a.isRead).length,
            banners,
            modals,
            announcements,
            preferences: {
                marketingEmailsEnabled: Boolean(prefs.marketing_emails_enabled),
                productUpdatesEnabled: Boolean(prefs.product_updates_enabled),
                inAppBannersEnabled: Boolean(prefs.in_app_banners_enabled),
                maxWeeklyMarketingNotices: Number(prefs.max_weekly_marketing_notices ?? 3),
            },
        });
    } catch (err: any) {
        console.error("[OfficialAnnouncements] fetch error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch official announcements." });
    }
});

/**
 * POST /api/announcements/official/:id/event
 * Deduplicated recipient engagement tracking: impression | read | dismiss | cta_click
 */
officialAnnouncementsRouter.post("/:id/event", authenticateViewerAccount, async (req: Request, res: Response) => {
    try {
        const viewer: ViewerAccount = res.locals.viewerAccount;
        const { id } = req.params;
        if (typeof id !== "string" || !UUID_RE.test(id)) {
            return res.status(400).json({ success: false, message: "Invalid announcement ID." });
        }
        const eventType = String(req.body?.eventType || "");
        const channel = String(req.body?.channel || "official_feed");
        if (!["impression", "read", "dismiss", "cta_click"].includes(eventType)) {
            return res.status(400).json({ success: false, message: "Invalid announcement event type." });
        }

        const annCheck = await query(
            `SELECT id, dismissible FROM orbix_comms.official_announcements WHERE id = $1 LIMIT 1`,
            [id],
        );
        if (!annCheck.rows[0]) {
            return res.status(404).json({ success: false, message: "Announcement not found." });
        }

        await query(
            `INSERT INTO orbix_comms.official_announcement_events
                (announcement_id, account_type, account_id, channel, event_type)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (announcement_id, account_type, account_id, event_type) DO NOTHING`,
            [id, viewer.type, viewer.id, channel.slice(0, 24), eventType],
        );

        void recordAnalyticsEvent({
            eventName: `announcement.${eventType}`,
            subtitle: `Official announcement ${eventType} (${channel})`,
            actorType: viewer.type,
            actorRef: viewer.id,
            entityType: "official_announcement",
            entityRef: id,
            metadata: { channel },
        });

        return res.json({ success: true, eventType });
    } catch (err: any) {
        console.error("[OfficialAnnouncements] event error:", err);
        return res.status(500).json({ success: false, message: "Failed to record announcement event." });
    }
});

/**
 * PUT /api/announcements/official/preferences
 * Allow Personal, Club, and Educator accounts to opt out of marketing/product broadcasts safely.
 */
officialAnnouncementsRouter.put("/preferences", authenticateViewerAccount, async (req: Request, res: Response) => {
    try {
        const viewer: ViewerAccount = res.locals.viewerAccount;
        const marketingEmailsEnabled = req.body?.marketingEmailsEnabled !== false;
        const productUpdatesEnabled = req.body?.productUpdatesEnabled !== false;
        const inAppBannersEnabled = req.body?.inAppBannersEnabled !== false;
        const maxWeekly = Math.min(20, Math.max(0, Number(req.body?.maxWeeklyMarketingNotices ?? 3) || 0));

        await query(
            `INSERT INTO orbix_comms.account_communication_preferences
                (account_type, account_id, marketing_emails_enabled, product_updates_enabled, in_app_banners_enabled, max_weekly_marketing_notices, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, NOW())
             ON CONFLICT (account_type, account_id) DO UPDATE SET
                marketing_emails_enabled = EXCLUDED.marketing_emails_enabled,
                product_updates_enabled = EXCLUDED.product_updates_enabled,
                in_app_banners_enabled = EXCLUDED.in_app_banners_enabled,
                max_weekly_marketing_notices = EXCLUDED.max_weekly_marketing_notices,
                updated_at = NOW()`,
            [viewer.type, viewer.id, marketingEmailsEnabled, productUpdatesEnabled, inAppBannersEnabled, maxWeekly],
        );

        return res.json({
            success: true,
            preferences: {
                marketingEmailsEnabled,
                productUpdatesEnabled,
                inAppBannersEnabled,
                maxWeeklyMarketingNotices: maxWeekly,
            },
        });
    } catch (err: any) {
        console.error("[OfficialAnnouncements] preferences error:", err);
        return res.status(500).json({ success: false, message: "Failed to save preferences." });
    }
});
