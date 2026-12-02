/**
 * Privacy-safe, cookie-free First-Party RUM & Public Route Telemetry Client.
 * - Strictly excludes /admin and /admin/* routes.
 * - Uses fetchLater() with official visibilitychange + keepalive/sendBeacon polyfill (Modern Web Guidance).
 * - Calculates foreground viewing duration using Performance VisibilityStateEntry API.
 * - Captures Core Web Vitals via native PerformanceObserver without third-party trackers or PII.
 */

const TELEMETRY_ENDPOINT = `${(((import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL) || "/api").replace(/\/$/, "")}/telemetry/events`;
const BATCH_WINDOW_MS = 10_000;
const MAX_BATCH_QUEUE = 25;

interface TelemetryPayloadItem {
    eventName: "rum.page.viewed" | "rum.web_vitals" | "rum.client_error";
    routePattern: string;
    referrer?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    foregroundMs?: number;
    lcpMs?: number;
    inpMs?: number;
    cls?: number;
    ttfbMs?: number;
    errorKind?: string;
}

interface FetchLaterHandle {
    readonly activated: boolean;
}

type FetchLaterFn = (
    input: string,
    init?: RequestInit & { activateAfter?: number; signal?: AbortSignal },
) => FetchLaterHandle;

let initialized = false;
let currentRoutePattern = "/";
let routeEnteredAtMs = 0;
let queuedEvents: TelemetryPayloadItem[] = [];
let pendingHandle: FetchLaterHandle | null = null;
let pendingController: AbortController | null = null;
let visitorKey: string | null = null;

function isAdminPath(pathname: string): boolean {
    return pathname === "/admin" || pathname.startsWith("/admin/");
}

function getOpaqueEphemeralVisitorKey(): string {
    if (!visitorKey) {
        visitorKey = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID().slice(0, 16)
            : Math.random().toString(36).slice(2, 14);
    }
    return visitorKey;
}

function getTotalForegroundTimeSinceMount(): number {
    if (typeof performance === "undefined") return 0;
    const entries = typeof performance.getEntriesByType === "function"
        ? (performance.getEntriesByType("visibility-state") as Array<{ name: string; startTime: number }>)
        : [];
    if (entries.length === 0) {
        return Math.max(0, Math.round(performance.now() - routeEnteredAtMs));
    }
    let total = 0;
    for (let i = 0; i < entries.length; i += 1) {
        const cur = entries[i]!;
        if (cur.name === "visible") {
            const start = Math.max(cur.startTime, routeEnteredAtMs);
            const end = i + 1 < entries.length ? entries[i + 1]!.startTime : performance.now();
            if (end > start) {
                total += end - start;
            }
        }
    }
    return Math.max(0, Math.round(total));
}

function scheduleFetchLater(body: string): void {
    if (typeof window === "undefined") return;

    const nativeFetchLater = (globalThis as unknown as { fetchLater?: FetchLaterFn }).fetchLater;
    if (typeof nativeFetchLater === "function") {
        try {
            pendingHandle = nativeFetchLater(TELEMETRY_ENDPOINT, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body,
                ...(pendingController ? { signal: pendingController.signal } : {}),
                activateAfter: BATCH_WINDOW_MS,
            });
            return;
        } catch {
            // Fall through to visibilitychange keepalive/sendBeacon fallback below
        }
    }

    let activated = false;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const sendNow = () => {
        if (activated || pendingController?.signal.aborted) {
            destroy();
            return;
        }
        activated = true;
        destroy();
        try {
            if (typeof Request !== "undefined" && "keepalive" in Request.prototype) {
                void fetch(TELEMETRY_ENDPOINT, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body,
                    keepalive: true,
                    credentials: "omit",
                }).catch(() => {});
            } else if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
                const blob = new Blob([body], { type: "application/json" });
                navigator.sendBeacon(TELEMETRY_ENDPOINT, blob);
            }
        } catch {
            // Never throw telemetry errors into user app
        }
    };

    const destroy = () => {
        document.removeEventListener("visibilitychange", onVis);
        if (timerId !== undefined) clearTimeout(timerId);
    };

    const onVis = () => {
        if (document.visibilityState === "hidden") sendNow();
    };

    if (document.visibilityState === "hidden") {
        queueMicrotask(sendNow);
    } else {
        document.addEventListener("visibilitychange", onVis);
        timerId = setTimeout(sendNow, BATCH_WINDOW_MS);
    }

    if (pendingController) {
        pendingController.signal.addEventListener("abort", destroy, { once: true });
    }

    pendingHandle = {
        get activated() {
            return activated;
        },
    };
}

function enqueueTelemetryItem(item: TelemetryPayloadItem): void {
    if (typeof window === "undefined" || isAdminPath(window.location.pathname)) return;
    if (pendingHandle?.activated || queuedEvents.length >= MAX_BATCH_QUEUE) {
        pendingHandle = null;
        pendingController = null;
        queuedEvents = [];
    }

    queuedEvents.push(item);

    if (pendingController) {
        pendingController.abort();
    }
    pendingController = new AbortController();

    const payload = JSON.stringify({
        visitorKey: getOpaqueEphemeralVisitorKey(),
        events: queuedEvents,
    });
    scheduleFetchLater(payload);
}

export function trackPublicRouteNavigation(pathname: string, search: string): void {
    if (typeof window === "undefined" || isAdminPath(pathname)) return;

    currentRoutePattern = pathname || "/";
    routeEnteredAtMs = typeof performance !== "undefined" ? performance.now() : 0;

    const params = new URLSearchParams(search);
    const utmSource = params.get("utm_source") || undefined;
    const utmMedium = params.get("utm_medium") || undefined;
    const utmCampaign = params.get("utm_campaign") || undefined;

    enqueueTelemetryItem({
        eventName: "rum.page.viewed",
        routePattern: currentRoutePattern,
        ...(document.referrer ? { referrer: document.referrer } : {}),
        ...(utmSource ? { utmSource } : {}),
        ...(utmMedium ? { utmMedium } : {}),
        ...(utmCampaign ? { utmCampaign } : {}),
        foregroundMs: getTotalForegroundTimeSinceMount(),
    });
}

export function initPublicRumObservers(): () => void {
    if (typeof window === "undefined" || initialized) return () => {};
    if (isAdminPath(window.location.pathname)) return () => {};
    initialized = true;

    const cleanups: Array<() => void> = [];
    let bestLcp = 0;
    let worstInp = 0;
    let clsTotal = 0;
    let vitalsFlushed = false;

    const flushVitalsSnapshot = () => {
        if (vitalsFlushed || isAdminPath(window.location.pathname)) return;
        const navEntry = typeof performance.getEntriesByType === "function"
            ? (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)
            : undefined;
        const ttfbMs = navEntry && navEntry.responseStart > 0 ? Math.round(navEntry.responseStart) : undefined;
        if (bestLcp === 0 && worstInp === 0 && clsTotal === 0 && ttfbMs === undefined) return;
        vitalsFlushed = true;

        enqueueTelemetryItem({
            eventName: "rum.web_vitals",
            routePattern: currentRoutePattern,
            ...(bestLcp > 0 ? { lcpMs: Math.round(bestLcp) } : {}),
            ...(worstInp > 0 ? { inpMs: Math.round(worstInp) } : {}),
            cls: Number(clsTotal.toFixed(4)),
            ...(ttfbMs !== undefined ? { ttfbMs } : {}),
            foregroundMs: getTotalForegroundTimeSinceMount(),
        });
    };

    if (typeof PerformanceObserver === "function") {
        try {
            const lcpObserver = new PerformanceObserver((list) => {
                const entries = list.getEntries();
                const last = entries[entries.length - 1];
                if (last) bestLcp = Math.max(bestLcp, last.startTime);
            });
            lcpObserver.observe({ type: "largest-contentful-paint", buffered: true });
            cleanups.push(() => lcpObserver.disconnect());
        } catch {
            // Unsupported entry type
        }

        try {
            const clsObserver = new PerformanceObserver((list) => {
                for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
                    if (!entry.hadRecentInput && typeof entry.value === "number") {
                        clsTotal += entry.value;
                    }
                }
            });
            clsObserver.observe({ type: "layout-shift", buffered: true });
            cleanups.push(() => clsObserver.disconnect());
        } catch {
            // Unsupported entry type
        }

        try {
            const inpObserver = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    if (entry.duration > worstInp) worstInp = entry.duration;
                }
            });
            inpObserver.observe({ type: "event", buffered: true });
            cleanups.push(() => inpObserver.disconnect());
        } catch {
            // Unsupported entry type
        }
    }

    const onError = (ev: ErrorEvent) => {
        if (isAdminPath(window.location.pathname)) return;
        enqueueTelemetryItem({
            eventName: "rum.client_error",
            routePattern: currentRoutePattern,
            errorKind: ev.error?.name ? String(ev.error.name).slice(0, 48) : "ErrorEvent",
        });
    };

    const onRejection = () => {
        if (isAdminPath(window.location.pathname)) return;
        enqueueTelemetryItem({
            eventName: "rum.client_error",
            routePattern: currentRoutePattern,
            errorKind: "UnhandledRejection",
        });
    };

    const onHide = () => {
        if (document.visibilityState === "hidden") {
            flushVitalsSnapshot();
        }
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    document.addEventListener("visibilitychange", onHide);
    const vitalsTimer = setTimeout(flushVitalsSnapshot, 6000);

    return () => {
        initialized = false;
        clearTimeout(vitalsTimer);
        window.removeEventListener("error", onError);
        window.removeEventListener("unhandledrejection", onRejection);
        document.removeEventListener("visibilitychange", onHide);
        cleanups.forEach((fn) => fn());
    };
}
