import express, { Router, type Request, type Response } from "express";
import crypto from "node:crypto";
import {
    ALLOWED_CLIENT_RUM_EVENTS,
    PROHIBITED_METADATA_KEY_REGEX,
} from "../../../../shared/adminAnalytics/eventTaxonomy.js";
import { query } from "../../database/client.js";
import redis from "../../redis/client.js";
import { recordAnalyticsEvent, recordIngestionQuality } from "../../services/adminAnalytics/analyticsEventService.js";

const telemetryRateBuckets = new Map<string, { count: number; resetAt: number }>();

function hashIpOpaque(ip: string): string {
    const salt = process.env.ADMIN_CSRF_SECRET || process.env.JWT_SECRET || "orbix-telemetry-salt";
    return crypto.createHmac("sha256", salt).update(ip || "unknown").digest("hex").slice(0, 24);
}

async function checkTelemetryRateLimit(req: Request): Promise<boolean> {
    const rawIp = req.ip || req.socket?.remoteAddress || "unknown";
    const key = `telemetry:rl:${hashIpOpaque(rawIp)}`;
    const maxPerMinute = 120;

    if (redis && redis.status === "ready") {
        try {
            const count = await redis.incr(key);
            if (count === 1) await redis.expire(key, 60);
            return count <= maxPerMinute;
        } catch {
            // Fall through to in-memory limiter
        }
    }

    const now = Date.now();
    const cur = telemetryRateBuckets.get(key);
    if (!cur || now >= cur.resetAt) {
        telemetryRateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
        if (telemetryRateBuckets.size > 5000) {
            for (const [k, v] of telemetryRateBuckets.entries()) {
                if (now >= v.resetAt) telemetryRateBuckets.delete(k);
            }
        }
        return true;
    }
    cur.count += 1;
    return cur.count <= maxPerMinute;
}

export function normalizeRoutePattern(rawRoute: unknown): string {
    if (typeof rawRoute !== "string" || !rawRoute.trim()) return "/";
    const pathOnly = rawRoute.split("?")[0]?.split("#")[0]?.trim() || "/";
    // Never retain UUIDs, long hex strings, emails, or numeric IDs in URL path segments
    const normalized = pathOnly
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":uuid")
        .replace(/\/[0-9a-f]{24,64}(?=\/|$)/gi, "/:hex")
        .replace(/\/\d{3,}(?=\/|$)/g, "/:id")
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, ":email");
    return normalized.slice(0, 140) || "/";
}

export function coarsenUserAgent(rawUa: string | undefined): {
    deviceType: "desktop" | "tablet" | "mobile" | "unknown";
    browserFamily: string;
    osFamily: string;
} {
    const ua = (rawUa || "").toLowerCase();
    if (!ua) return { deviceType: "unknown", browserFamily: "Unknown", osFamily: "Unknown" };

    const deviceType: "desktop" | "tablet" | "mobile" | "unknown" =
        /ipad|tablet/.test(ua)
            ? "tablet"
            : /mobi|android|iphone/.test(ua)
                ? "mobile"
                : "desktop";

    const browserFamily = ua.includes("edg/")
        ? "Edge"
        : ua.includes("firefox/")
            ? "Firefox"
            : ua.includes("chrome/") || ua.includes("crios/")
                ? "Chrome"
                : ua.includes("safari/")
                    ? "Safari"
                    : "Other";

    const osFamily = ua.includes("iphone") || ua.includes("ipad")
        ? "iOS"
        : ua.includes("android")
            ? "Android"
            : ua.includes("mac os") || ua.includes("macintosh")
                ? "macOS"
                : ua.includes("windows")
                    ? "Windows"
                    : ua.includes("linux")
                        ? "Linux"
                        : "Other";

    return { deviceType, browserFamily, osFamily };
}

function cleanReferrerDomain(rawReferrer: unknown): string {
    if (typeof rawReferrer !== "string" || !rawReferrer.trim()) return "direct";
    try {
        const parsed = new URL(rawReferrer.trim());
        return parsed.hostname.toLowerCase().slice(0, 80) || "direct";
    } catch {
        return "direct";
    }
}

function cleanShortTag(val: unknown, fallback = ""): string {
    if (typeof val !== "string") return fallback;
    return val.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 64);
}

export function createPublicTelemetryRouter(): Router {
    const router = Router();
    router.use(express.json({ limit: "32kb" }));

    const handleBatchIngestion = async (req: Request, res: Response) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Robots-Tag", "noindex, nofollow");

        const allowed = await checkTelemetryRateLimit(req);
        if (!allowed) {
            void recordIngestionQuality({
                source: "client_rum",
                acceptedDelta: 0,
                rejectedDelta: 1,
                droppedPiiDelta: 0,
                lastRejectionReason: "rate_limited",
            });
            res.status(429).json({ success: false, message: "Telemetry rate limit exceeded." });
            return;
        }

        const rawItems = Array.isArray(req.body)
            ? req.body
            : Array.isArray(req.body?.events)
                ? req.body.events
                : req.body && typeof req.body === "object"
                    ? [req.body]
                    : null;

        if (!rawItems || rawItems.length === 0 || rawItems.length > 25) {
            void recordIngestionQuality({
                source: "client_rum",
                acceptedDelta: 0,
                rejectedDelta: 1,
                droppedPiiDelta: 0,
                lastRejectionReason: "invalid_batch_size",
            });
            res.status(400).json({ success: false, message: "Provide between 1 and 25 telemetry events." });
            return;
        }

        const uaInfo = coarsenUserAgent(req.get("user-agent"));
        const anonVisitorRef = cleanShortTag(req.body?.visitorKey) || hashIpOpaque(req.ip || "anon");

        let accepted = 0;
        let rejected = 0;
        let droppedPii = 0;
        let lastRejectReason: string | null = null;

        for (const item of rawItems) {
            if (!item || typeof item !== "object" || Array.isArray(item)) {
                rejected += 1;
                lastRejectReason = "malformed_item";
                continue;
            }

            const eventName = typeof item.eventName === "string"
                ? item.eventName.trim()
                : item.lcpMs !== undefined || item.inpMs !== undefined || item.cls !== undefined
                    ? "rum.web_vitals"
                    : "";

            // Strictly allow ONLY client RUM event types so external callers cannot spoof server business/payment events
            if (!ALLOWED_CLIENT_RUM_EVENTS.has(eventName)) {
                rejected += 1;
                lastRejectReason = `disallowed_client_event:${eventName.slice(0, 48)}`;
                continue;
            }

            const routePattern = normalizeRoutePattern(item.routePattern || item.route || "/");
            if (routePattern === "/admin" || routePattern.startsWith("/admin/")) {
                rejected += 1;
                lastRejectReason = "admin_route_excluded";
                continue;
            }

            for (const key of Object.keys(item)) {
                if (PROHIBITED_METADATA_KEY_REGEX.test(key)) {
                    droppedPii += 1;
                }
            }

            if (eventName === "rum.web_vitals") {
                const lcpMs = typeof item.lcpMs === "number" && item.lcpMs >= 0 && item.lcpMs <= 60_000 ? Number(item.lcpMs.toFixed(2)) : null;
                const inpMs = typeof item.inpMs === "number" && item.inpMs >= 0 && item.inpMs <= 30_000 ? Number(item.inpMs.toFixed(2)) : null;
                const cls = typeof item.cls === "number" && item.cls >= 0 && item.cls <= 10 ? Number(item.cls.toFixed(4)) : null;
                const ttfbMs = typeof item.ttfbMs === "number" && item.ttfbMs >= 0 && item.ttfbMs <= 60_000 ? Number(item.ttfbMs.toFixed(2)) : null;
                const foregroundMs = typeof item.foregroundMs === "number" && item.foregroundMs >= 0 && item.foregroundMs <= 86_400_000 ? Math.round(item.foregroundMs) : null;

                await query(
                    `INSERT INTO orbix_analytics.rum_vitals (
                        route_pattern, device_type, browser_family, os_family,
                        lcp_ms, inp_ms, cls, ttfb_ms, foreground_ms
                    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                    [routePattern, uaInfo.deviceType, uaInfo.browserFamily, uaInfo.osFamily, lcpMs, inpMs, cls, ttfbMs, foregroundMs],
                ).catch(() => {});

                void recordAnalyticsEvent({
                    eventName: "rum.web_vitals",
                    subtitle: `${routePattern} (${uaInfo.deviceType})`,
                    actorType: "anonymous",
                    actorRef: anonVisitorRef,
                    route: routePattern,
                    source: "client_rum",
                    metadata: {
                        routePattern,
                        ...(lcpMs !== null ? { lcpMs } : {}),
                        ...(inpMs !== null ? { inpMs } : {}),
                        ...(cls !== null ? { cls } : {}),
                        ...(ttfbMs !== null ? { ttfbMs } : {}),
                        deviceType: uaInfo.deviceType,
                    },
                });
                accepted += 1;
                continue;
            }

            if (eventName === "rum.page.viewed") {
                const foregroundMs = typeof item.foregroundMs === "number" && item.foregroundMs >= 0 && item.foregroundMs <= 86_400_000
                    ? Math.round(item.foregroundMs)
                    : 0;
                const referrerDomain = cleanReferrerDomain(item.referrer);
                const utmSource = cleanShortTag(item.utmSource, "direct");
                const utmMedium = cleanShortTag(item.utmMedium, "none");
                const utmCampaign = cleanShortTag(item.utmCampaign);

                void recordAnalyticsEvent({
                    eventName: "rum.page.viewed",
                    subtitle: `${routePattern} via ${referrerDomain}`,
                    actorType: "anonymous",
                    actorRef: anonVisitorRef,
                    route: routePattern,
                    source: "client_rum",
                    durationMs: foregroundMs,
                    metadata: {
                        routePattern,
                        referrerDomain,
                        utmSource,
                        utmMedium,
                        ...(utmCampaign ? { utmCampaign } : {}),
                        deviceType: uaInfo.deviceType,
                        osFamily: uaInfo.osFamily,
                        browserFamily: uaInfo.browserFamily,
                        foregroundMs,
                    },
                });
                accepted += 1;
                continue;
            }

            if (eventName === "rum.client_error") {
                const errorKind = cleanShortTag(item.errorKind, "runtime_error");
                void recordAnalyticsEvent({
                    eventName: "rum.client_error",
                    subtitle: `${errorKind} on ${routePattern}`,
                    severity: "warning",
                    actorType: "anonymous",
                    actorRef: anonVisitorRef,
                    route: routePattern,
                    source: "client_rum",
                    metadata: {
                        routePattern,
                        errorKind,
                        browserFamily: uaInfo.browserFamily,
                        deviceType: uaInfo.deviceType,
                    },
                });
                accepted += 1;
            }
        }

        void recordIngestionQuality({
            source: "client_rum",
            acceptedDelta: accepted,
            rejectedDelta: rejected,
            droppedPiiDelta: droppedPii,
            lastRejectionReason: lastRejectReason,
        });

        res.status(202).json({ success: true, accepted, rejected });
    };

    router.post("/events", handleBatchIngestion);
    router.post("/vitals", handleBatchIngestion);
    router.post("/batch", handleBatchIngestion);

    return router;
}

export const publicTelemetryRouter = createPublicTelemetryRouter();
