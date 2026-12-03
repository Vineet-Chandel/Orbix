import type { NextFunction, Request, Response } from "express";
import { recordAnalyticsEvent } from "../services/adminAnalytics/analyticsEventService.js";
import { recordHttpObservation } from "../services/adminAnalytics/telemetryCollector.js";

function extractNamespace(reqPath: string): string {
    const clean = (reqPath || "/").split("?")[0] || "/";
    const segments = clean.split("/").filter(Boolean);
    if (segments.length === 0) return "root";
    if (segments[0] === "api" && segments[1]) return segments[1].slice(0, 48);
    return segments[0]?.slice(0, 48) || "root";
}

function extractRouteTemplate(req: Request): string {
    const routePath = typeof req.route?.path === "string" ? req.route.path : "";
    const base = typeof req.baseUrl === "string" ? req.baseUrl : "";
    const combined = `${base}${routePath}`.replace(/^\/api/, "") || "/";
    if (routePath) return combined;
    // Redact IDs if route template unavailable (e.g., 404 or early reject)
    const fallback = (req.path || "/")
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":uuid")
        .replace(/\/\d{3,}(?=\/|$)/g, "/:id");
    return fallback.slice(0, 140) || "/";
}

export function apiTelemetryObserver(req: Request, res: Response, next: NextFunction): void {
    const started = performance.now();

    res.once("finish", () => {
        const durationMs = Math.max(0, Math.round(performance.now() - started));
        const namespace = extractNamespace(req.originalUrl || req.path);
        const routeTemplate = extractRouteTemplate(req);
        const statusCode = res.statusCode || 200;

        recordHttpObservation({
            method: req.method,
            namespace,
            routeTemplate,
            statusCode,
            durationMs,
            databaseMs: 0,
            queries: 0,
        });

        // Skip self-referential event storms on telemetry/live/health endpoints
        if (
            namespace === "telemetry" ||
            namespace === "health" ||
            routeTemplate.startsWith("/admin/live") ||
            routeTemplate.startsWith("/admin/analytics") ||
            routeTemplate.startsWith("/admin/dashboard")
        ) {
            return;
        }

        if (statusCode >= 500) {
            void recordAnalyticsEvent({
                eventName: "api.request.error",
                title: `${req.method} ${routeTemplate} returned ${statusCode}`,
                subtitle: `${namespace} · ${durationMs} ms`,
                severity: "error",
                route: routeTemplate,
                statusCode,
                durationMs,
                correlationId: req.get("x-request-id") || undefined,
                metadata: { namespace, routeTemplate, method: req.method, statusCode, durationMs },
            });
        } else if (statusCode === 429) {
            void recordAnalyticsEvent({
                eventName: "security.rate_limit_triggered",
                subtitle: `429 throttled on ${req.method} ${routeTemplate}`,
                severity: "warning",
                route: routeTemplate,
                statusCode,
                durationMs,
                correlationId: req.get("x-request-id") || undefined,
                metadata: { limiter: "http_middleware", namespace, routeTemplate },
            });
        } else if ((statusCode === 401 || statusCode === 403) && (namespace === "admin" || namespace === "account" || namespace === "educators")) {
            void recordAnalyticsEvent({
                eventName: "security.unauthorized_request",
                subtitle: `HTTP ${statusCode} rejected on ${req.method} ${routeTemplate}`,
                severity: "warning",
                route: routeTemplate,
                statusCode,
                durationMs,
                correlationId: req.get("x-request-id") || undefined,
                metadata: { namespace, routeTemplate, statusCode, reason: statusCode === 401 ? "unauthenticated" : "forbidden" },
            });
        } else if (durationMs >= 1000) {
            void recordAnalyticsEvent({
                eventName: "api.request.slow",
                title: `Slow response on ${req.method} ${routeTemplate}`,
                subtitle: `${namespace} · ${durationMs} ms (HTTP ${statusCode})`,
                severity: "warning",
                route: routeTemplate,
                statusCode,
                durationMs,
                correlationId: req.get("x-request-id") || undefined,
                metadata: { namespace, routeTemplate, method: req.method, statusCode, durationMs },
            });
        }
    });

    next();
}
