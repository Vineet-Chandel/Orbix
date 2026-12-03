const TELEMETRY_ENDPOINT = (((import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL) || "/api").replace(/\/$/, "") + "/telemetry/events";
const BATCH_WINDOW_MS = 10_000;
const MAX_QUEUE_SIZE = 20;

interface TelemetryItem {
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

type FetchLaterHandle = { readonly activated: boolean };
type FetchLaterFn = (url: string, init?: RequestInit & { activateAfter?: number }) => FetchLaterHandle;

function ensureFetchLater(): FetchLaterFn | null {
    if (typeof window === "undefined") return null;
    const g = globalThis as unknown as { fetchLater?: FetchLaterFn };
    if (typeof g.fetchLater === "function") return g.fetchLater;

    g.fetchLater = function fetchLaterPolyfill(url: string, init: RequestInit & { activateAfter?: number } = {}): FetchLaterHandle {
        let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
        let activated = false;

        const destroy = () => {
            if (typeof document !== "undefined") {
                document.removeEventListener("visibilitychange", sendNow);
            }
            if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
        };

        function sendNow() {
            if (!(init.signal && init.signal.aborted)) {
                try {
                    if (typeof Request !== "undefined" && "keepalive" in Request.prototype) {
                        void fetch(url, { ...init, keepalive: true }).catch(() => {});
                        activated = true;
                    } else if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function" && init.body) {
                        activated = navigator.sendBeacon(url, init.body as BodyInit);
                    }
                } catch {
                    // Best-effort RUM transport
                }
            }
            destroy();
        }

        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
            queueMicrotask(sendNow);
        } else if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", sendNow);
            if (typeof init.activateAfter === "number" && init.activateAfter >= 0) {
                timeoutHandle = setTimeout(sendNow, init.activateAfter);
            }
        }

        init.signal?.addEventListener("abort", destroy);

        return {
            get activated() {
                return activated;
            },
        };
    };

    return g.fetchLater;
}

function getTotalForegroundTimeMs(): number {
    if (typeof performance === "undefined") return 0;
    try {
        const entries = performance.getEntriesByType("visibility-state");
        if (!entries || entries.length === 0) {
            return Math.round(performance.now());
        }
        let total = 0;
        for (let i = 0; i < entries.length; i += 1) {
            const entry = entries[i];
            if (entry && entry.name === "visible") {
                const start = entry.startTime;
                const end = i + 1 < entries.length ? entries[i + 1]!.startTime : performance.now();
                total += Math.max(0, end - start);
            }
        }
        return Math.round(total);
    } catch {
        return 0;
    }
}

export function normalizePublicRoutePattern(pathname: string): string {
    if (!pathname) return "/";
    const base = pathname.split("?")[0]?.split("#")[0]?.trim() || "/";
    return base
        .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "/:id")
        .replace(/\/\d{2,}(?=\/|$)/g, "/:id")
        .slice(0, 120) || "/";
}

let eventQueue: TelemetryItem[] = [];
let pendingHandle: FetchLaterHandle | null = null;
let pendingController: AbortController | null = null;
let rumBootstrapped = false;

function scheduleBatchBeacon(item: TelemetryItem): void {
    const fetchLaterFn = ensureFetchLater();
    if (!fetchLaterFn) return;

    if (pendingHandle?.activated || eventQueue.length >= MAX_QUEUE_SIZE) {
        pendingController = null;
        pendingHandle = null;
        eventQueue = [];
    }

    eventQueue.push(item);

    if (pendingController) {
        pendingController.abort();
    }
    pendingController = new AbortController();

    try {
        pendingHandle = fetchLaterFn(TELEMETRY_ENDPOINT, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ events: eventQueue }),
            signal: pendingController.signal,
            activateAfter: BATCH_WINDOW_MS,
        });
    } catch {
        // Guard fetchLater origin quota errors cleanly
    }
}

export function recordPublicRouteTelemetry(pathname: string, search = ""): void {
    if (typeof window === "undefined") return;
    if (pathname === "/admin" || pathname.startsWith("/admin/")) return;

    const params = new URLSearchParams(search || "");
    const routePattern = normalizePublicRoutePattern(pathname);
    scheduleBatchBeacon({
        eventName: "rum.page.viewed",
        routePattern,
        ...(typeof document !== "undefined" && document.referrer ? { referrer: document.referrer } : {}),
        ...(params.get("utm_source") ? { utmSource: params.get("utm_source")!.slice(0, 64) } : {}),
        ...(params.get("utm_medium") ? { utmMedium: params.get("utm_medium")!.slice(0, 64) } : {}),
        ...(params.get("utm_campaign") ? { utmCampaign: params.get("utm_campaign")!.slice(0, 64) } : {}),
        foregroundMs: getTotalForegroundTimeMs(),
    });
}

export function initPublicWebVitalsObserver(): () => void {
    if (typeof window === "undefined" || rumBootstrapped) return () => {};
    if (window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/")) return () => {};
    rumBootstrapped = true;

    const cleanups: Array<() => void> = [];
    const routePattern = () => normalizePublicRoutePattern(window.location.pathname);

    try {
        if (typeof PerformanceObserver !== "undefined") {
            let latestLcp: number | undefined;
            let clsTotal = 0;
            let maxInp: number | undefined;
            let sentVitals = false;

            const lcpObserver = new PerformanceObserver((list) => {
                const entries = list.getEntries();
                const last = entries[entries.length - 1];
                if (last) latestLcp = Number(last.startTime.toFixed(1));
            });
            try {
                lcpObserver.observe({ type: "largest-contentful-paint", buffered: true });
                cleanups.push(() => lcpObserver.disconnect());
            } catch {
                // Unsupported entryType
            }

            const clsObserver = new PerformanceObserver((list) => {
                for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
                    if (!entry.hadRecentInput && typeof entry.value === "number") {
                        clsTotal += entry.value;
                    }
                }
            });
            try {
                clsObserver.observe({ type: "layout-shift", buffered: true });
                cleanups.push(() => clsObserver.disconnect());
            } catch {
                // Unsupported entryType
            }

            const inpObserver = new PerformanceObserver((list) => {
                for (const entry of list.getEntries() as Array<PerformanceEntry & { duration?: number }>) {
                    if (typeof entry.duration === "number") {
                        maxInp = Math.max(maxInp ?? 0, entry.duration);
                    }
                }
            });
            try {
                inpObserver.observe({ type: "event", buffered: true } as PerformanceObserverInit);
                cleanups.push(() => inpObserver.disconnect());
            } catch {
                // Unsupported entryType
            }

            const flushVitals = () => {
                if (sentVitals || document.visibilityState !== "hidden") return;
                if (window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/")) return;
                sentVitals = true;

                const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
                const ttfbMs = nav ? Math.max(0, Math.round(nav.responseStart - nav.requestStart)) : undefined;

                if (latestLcp !== undefined || maxInp !== undefined || clsTotal > 0 || ttfbMs !== undefined) {
                    scheduleBatchBeacon({
                        eventName: "rum.web_vitals",
                        routePattern: routePattern(),
                        ...(latestLcp !== undefined ? { lcpMs: latestLcp } : {}),
                        ...(maxInp !== undefined ? { inpMs: Math.round(maxInp) } : {}),
                        cls: Number(clsTotal.toFixed(4)),
                        ...(ttfbMs !== undefined ? { ttfbMs } : {}),
                        foregroundMs: getTotalForegroundTimeMs(),
                    });
                }
            };

            document.addEventListener("visibilitychange", flushVitals);
            cleanups.push(() => document.removeEventListener("visibilitychange", flushVitals));
        }

        const onWindowError = (event: ErrorEvent) => {
            if (window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/")) return;
            scheduleBatchBeacon({
                eventName: "rum.client_error",
                routePattern: routePattern(),
                errorKind: (event.error?.name || "Error").slice(0, 48),
            });
        };
        const onRejection = () => {
            if (window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/")) return;
            scheduleBatchBeacon({
                eventName: "rum.client_error",
                routePattern: routePattern(),
                errorKind: "UnhandledRejection",
            });
        };

        window.addEventListener("error", onWindowError);
        window.addEventListener("unhandledrejection", onRejection);
        cleanups.push(() => {
            window.removeEventListener("error", onWindowError);
            window.removeEventListener("unhandledrejection", onRejection);
        });
    } catch {
        // Non-blocking RUM setup
    }

    return () => {
        for (const fn of cleanups) fn();
    };
}
