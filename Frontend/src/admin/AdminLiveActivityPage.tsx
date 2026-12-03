import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    Activity,
    AlertTriangle,
    Pause,
    Play,
    Radio,
    Search,
    Trash2,
} from "lucide-react";
import {
    LIVE_ACTIVITY_CATEGORIES,
    type LiveActivityEventDTO,
    type LiveSummaryDTO,
} from "../../../shared/adminAnalytics/contracts";
import { AdminApiRequestError } from "./adminAuthApi";
import { useAdminAuth } from "./adminAuthState";
import { useAdminFilters } from "./adminFilterState";
import {
    buildLiveStreamUrl,
    fetchDashboardHealth,
    fetchLiveEvents,
    fetchLiveSummary,
    type DashboardHealthDTO,
} from "./adminPhase2Api";
import { AdminDetailDrawer } from "./components/AdminDetailDrawer";
import { AdminEChart } from "./components/AdminEChart";

const MAX_FEED_ITEMS = 200;

export default function AdminLiveActivityPage() {
    const navigate = useNavigate();
    const { refreshSession } = useAdminAuth();
    const { resolvedDark, filters, markRefreshed } = useAdminFilters();

    const [summary, setSummary] = useState<LiveSummaryDTO | null>(null);
    const [trafficPoints, setTrafficPoints] = useState<DashboardHealthDTO["traffic"]["last60Minutes"]>([]);
    const [events, setEvents] = useState<LiveActivityEventDTO[]>([]);
    const [queuedEvents, setQueuedEvents] = useState<LiveActivityEventDTO[]>([]);
    const [paused, setPaused] = useState<boolean>(false);
    const [category, setCategory] = useState<string>("all");
    const [severity, setSeverity] = useState<string>("all");
    const [searchText, setSearchText] = useState<string>("");
    const [connectionState, setConnectionState] = useState<"connecting" | "live" | "reconnecting" | "paused" | "expired">("connecting");
    const [selectedEvent, setSelectedEvent] = useState<LiveActivityEventDTO | null>(null);

    const pausedRef = useRef<boolean>(paused);
    useEffect(() => {
        pausedRef.current = paused;
    }, [paused]);

    const loadInitialAndTraffic = useCallback(async (signal?: AbortSignal) => {
        try {
            const [sumData, healthData, initialEvents] = await Promise.all([
                fetchLiveSummary(signal),
                fetchDashboardHealth(signal),
                fetchLiveEvents({ limit: 80, category, severity, search: searchText }, signal),
            ]);
            if (signal?.aborted) return;
            setSummary(sumData);
            setTrafficPoints(healthData.traffic.last60Minutes);
            setEvents(initialEvents.events);
            markRefreshed(sumData.sampledAt);
        } catch (err) {
            if (signal?.aborted) return;
            if (err instanceof AdminApiRequestError && err.status === 401) {
                setConnectionState("expired");
                void refreshSession().then(() => navigate("/admin/signin", { replace: true }));
            }
        }
    }, [category, severity, searchText, markRefreshed, refreshSession, navigate]);

    useEffect(() => {
        const controller = new AbortController();
        void Promise.resolve().then(() => loadInitialAndTraffic(controller.signal));
        const trafficTimer = setInterval(() => {
            void fetchDashboardHealth(controller.signal)
                .then((h) => setTrafficPoints(h.traffic.last60Minutes))
                .catch(() => {});
        }, 20_000);
        return () => {
            controller.abort();
            clearInterval(trafficTimer);
        };
    }, [loadInitialAndTraffic]);

    // Real-time SSE connection with cursor recovery and session expiry handling
    useEffect(() => {
        if (typeof window === "undefined" || typeof EventSource === "undefined") return;

        const streamUrl = buildLiveStreamUrl({ category, severity });
        const source = new EventSource(streamUrl, { withCredentials: true });

        source.onopen = () => {
            setConnectionState(pausedRef.current ? "paused" : "live");
        };

        source.addEventListener("activity", (rawEv: MessageEvent) => {
            try {
                const parsed = JSON.parse(rawEv.data) as LiveActivityEventDTO;
                if (pausedRef.current) {
                    setQueuedEvents((prev) => {
                        if (prev.some((p) => p.eventId === parsed.eventId)) return prev;
                        return [parsed, ...prev].slice(0, MAX_FEED_ITEMS);
                    });
                } else {
                    setEvents((prev) => {
                        if (prev.some((p) => p.eventId === parsed.eventId)) return prev;
                        return [parsed, ...prev].slice(0, MAX_FEED_ITEMS);
                    });
                }
            } catch {
                // Ignore malformed frame
            }
        });

        source.addEventListener("summary", (rawEv: MessageEvent) => {
            try {
                const sum = JSON.parse(rawEv.data) as LiveSummaryDTO;
                setSummary(sum);
                markRefreshed(sum.sampledAt);
            } catch {
                // Ignore
            }
        });

        source.addEventListener("session_expired", () => {
            setConnectionState("expired");
            source.close();
            void refreshSession().then(() => navigate("/admin/signin", { replace: true }));
        });

        source.onerror = () => {
            if (source.readyState === EventSource.CLOSED) {
                setConnectionState("expired");
            } else {
                setConnectionState("reconnecting");
            }
        };

        return () => {
            source.close();
        };
    }, [category, severity, markRefreshed, refreshSession, navigate]);

    const handleTogglePause = () => {
        if (paused) {
            setPaused(false);
            setConnectionState("live");
            if (queuedEvents.length > 0) {
                setEvents((prev) => {
                    const seen = new Set(prev.map((e) => e.eventId));
                    const merged = [...queuedEvents.filter((q) => !seen.has(q.eventId)), ...prev];
                    return merged.slice(0, MAX_FEED_ITEMS);
                });
                setQueuedEvents([]);
            }
        } else {
            setPaused(true);
            setConnectionState("paused");
        }
    };

    const visibleEvents = useMemo(() => {
        const needle = searchText.trim().toLowerCase();
        return events.filter((ev) => {
            if (category !== "all" && ev.category !== category) return false;
            if (severity !== "all" && ev.severity !== severity) return false;
            if (!needle) return true;
            return (
                ev.title.toLowerCase().includes(needle) ||
                ev.subtitle.toLowerCase().includes(needle) ||
                ev.eventName.toLowerCase().includes(needle) ||
                (ev.route || "").toLowerCase().includes(needle) ||
                (ev.entityRef || "").toLowerCase().includes(needle) ||
                (ev.actorRef || "").toLowerCase().includes(needle)
            );
        });
    }, [events, category, severity, searchText]);

    const border = resolvedDark ? "border-zinc-800/90" : "border-zinc-200";
    const card = resolvedDark ? "bg-[#111114] text-zinc-100" : "bg-white text-zinc-900 shadow-sm";
    const muted = resolvedDark ? "text-zinc-400" : "text-zinc-500";
    const inputCls = resolvedDark
        ? "bg-[#151519] border-zinc-800 text-zinc-100 focus:border-zinc-600"
        : "bg-white border-zinc-300 text-zinc-900 focus:border-zinc-500";

    const formatTime = (iso: string) =>
        new Intl.DateTimeFormat("en-IN", {
            timeZone: filters.timezone,
            hour12: false,
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        }).format(new Date(iso));

    return (
        <div className="space-y-6">
            {/* Header + SSE State + Pause */}
            <section className={`rounded-2xl border ${border} ${card} p-5 flex flex-wrap items-center justify-between gap-4`}>
                <div>
                    <div className="flex items-center gap-3 flex-wrap">
                        <h1 className="text-xl font-semibold tracking-tight">Live Activity</h1>
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            connectionState === "live"
                                ? "bg-emerald-500/15 text-emerald-400"
                                : connectionState === "paused"
                                    ? "bg-amber-500/15 text-amber-400"
                                    : "bg-rose-500/15 text-rose-400"
                        }`}>
                            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                                {connectionState === "live"
                                    ? "SSE stream connected"
                                    : connectionState === "paused"
                                        ? `Paused (${queuedEvents.length} buffered)`
                                        : connectionState === "reconnecting"
                                            ? "Reconnecting..."
                                            : "Session expired"}
                            </span>
                        </span>
                    </div>
                    <p className={`mt-1 text-xs ${muted}`}>
                        {summary?.onlineUsersDefinition || "Real-time sanitized backend activity stream across authentication, events, scores, marketplace & infrastructure."}
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleTogglePause}
                        className={`inline-flex items-center gap-1.5 rounded-lg border ${border} px-3.5 py-2 text-xs font-medium transition-colors ${
                            paused
                                ? "bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-500"
                                : resolvedDark
                                    ? "hover:bg-zinc-800"
                                    : "hover:bg-zinc-100"
                        }`}
                    >
                        {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                        <span>{paused ? `Resume${queuedEvents.length > 0 ? ` (${queuedEvents.length})` : ""}` : "Pause"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setEvents([])}
                        title="Clear visible feed buffer"
                        className={`inline-flex items-center gap-1.5 rounded-lg border ${border} px-3 py-2 text-xs font-medium ${resolvedDark ? "hover:bg-zinc-800 text-zinc-300" : "hover:bg-zinc-100 text-zinc-700"}`}
                    >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Clear</span>
                    </button>
                </div>
            </section>

            {/* Top 6 Live Metrics */}
            <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
                {[
                    { label: "Online users", val: summary?.onlineUsers ?? 0 },
                    { label: "Requests/min", val: summary?.requestsPerMin ?? 0 },
                    { label: "Events/min", val: summary?.eventsPerMin ?? 0 },
                    { label: "Active sessions", val: (summary?.activeUserSessions ?? 0) + (summary?.activeEducatorSessions ?? 0) },
                    { label: "Jobs running", val: summary?.jobsRunning ?? 0 },
                    { label: "Errors/min", val: summary?.errorsPerMin ?? 0, warn: (summary?.errorsPerMin ?? 0) > 0 },
                ].map((m) => (
                    <article key={m.label} className={`rounded-xl border ${border} ${card} p-4`}>
                        <div className={`text-xs ${muted}`}>{m.label}</div>
                        <div className={`mt-2 text-2xl font-semibold tabular-nums ${m.warn ? "text-rose-500" : ""}`}>
                            {m.val.toLocaleString("en-IN")}
                        </div>
                    </article>
                ))}
            </section>

            {/* 60-minute live Traffic Chart */}
            <AdminEChart
                dark={resolvedDark}
                height={250}
                spec={{
                    id: "live-traffic-60m",
                    title: "Traffic — Last 60 minutes",
                    subtitle: `Public API requests/min excluding /health and admin telemetry (${filters.timezone})`,
                    kind: "line",
                    xAxis: trafficPoints.map((pt) =>
                        new Intl.DateTimeFormat("en-IN", {
                            timeZone: filters.timezone,
                            hour12: false,
                            hour: "2-digit",
                            minute: "2-digit",
                        }).format(new Date(pt.minuteIso)),
                    ),
                    series: [
                        { name: "Requests/min", color: "#3b82f6", area: true, data: trafficPoints.map((p) => p.requests) },
                        { name: "5xx Errors", color: "#f43f5e", data: trafficPoints.map((p) => p.errors5xx) },
                    ],
                }}
            />

            {/* Filter Bar & Activity Stream */}
            <section className={`rounded-xl border ${border} ${card} overflow-hidden`}>
                <header className={`flex flex-wrap items-center justify-between gap-3 border-b ${border} px-4 py-3.5`}>
                    <div className="flex items-center gap-2">
                        <Activity className="h-4 w-4 text-blue-500" aria-hidden="true" />
                        <h2 className="text-sm font-semibold tracking-tight">Activity Stream</h2>
                        <span className={`text-xs ${muted}`}>({visibleEvents.length} shown)</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <div className="relative">
                            <Search className={`pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 ${muted}`} aria-hidden="true" />
                            <input
                                type="search"
                                value={searchText}
                                onChange={(e) => setSearchText(e.target.value)}
                                placeholder="Search events, routes..."
                                aria-label="Search live events"
                                className={`rounded-lg border pl-8 pr-3 py-1.5 text-xs outline-none w-48 sm:w-56 ${inputCls}`}
                            />
                        </div>

                        <select
                            aria-label="Filter category"
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                        >
                            <option value="all">All categories</option>
                            {LIVE_ACTIVITY_CATEGORIES.map((c) => (
                                <option key={c.id} value={c.id}>{c.label}</option>
                            ))}
                        </select>

                        <select
                            aria-label="Filter severity"
                            value={severity}
                            onChange={(e) => setSeverity(e.target.value)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                        >
                            <option value="all">All severities</option>
                            <option value="info">Info</option>
                            <option value="warning">Warning</option>
                            <option value="error">Error</option>
                            <option value="critical">Critical</option>
                        </select>
                    </div>
                </header>

                {visibleEvents.length === 0 ? (
                    <div className={`px-6 py-12 text-center text-xs ${muted}`}>
                        No live events match the current filter yet. Real backend actions and RUM beacons appear here automatically.
                    </div>
                ) : (
                    <ul className="divide-y divide-zinc-800/40 max-h-[600px] overflow-y-auto">
                        {visibleEvents.map((ev) => {
                            const sevDot =
                                ev.severity === "critical" || ev.severity === "error"
                                    ? "bg-rose-500"
                                    : ev.severity === "warning"
                                        ? "bg-amber-400"
                                        : "bg-emerald-400";
                            return (
                                <li key={ev.eventId}>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedEvent(ev)}
                                        className={`w-full text-left px-4 py-3 flex items-center justify-between gap-4 transition-colors ${
                                            resolvedDark ? "hover:bg-zinc-900/70" : "hover:bg-zinc-50"
                                        }`}
                                    >
                                        <div className="flex items-start gap-3 min-w-0">
                                            <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${sevDot}`} aria-hidden="true" />
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-xs font-medium truncate">{ev.title}</span>
                                                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${resolvedDark ? "bg-zinc-800 text-zinc-300" : "bg-zinc-100 text-zinc-700"}`}>
                                                        {ev.category}
                                                    </span>
                                                </div>
                                                <p className={`mt-0.5 text-xs truncate ${muted}`}>
                                                    {ev.subtitle || ev.eventName}
                                                    {ev.actorRef ? ` · ${ev.actorRef}` : ""}
                                                    {ev.durationMs !== null ? ` · ${ev.durationMs} ms` : ""}
                                                </p>
                                            </div>
                                        </div>
                                        <span className={`shrink-0 text-xs tabular-nums ${muted}`}>
                                            {formatTime(ev.occurredAt)}
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>

            {/* Accessible Slide-Over Event Detail Drawer */}
            <AdminDetailDrawer
                open={selectedEvent !== null}
                onClose={() => setSelectedEvent(null)}
                title={selectedEvent?.title || "Event Detail"}
                subtitle={selectedEvent ? `${selectedEvent.eventName} · seq #${selectedEvent.sequenceId}` : undefined}
                dark={resolvedDark}
            >
                {selectedEvent && (
                    <div className="space-y-4">
                        <dl className={`grid grid-cols-2 gap-3 rounded-xl border ${border} p-3.5`}>
                            <div>
                                <dt className={muted}>Category</dt>
                                <dd className="font-medium mt-0.5">{selectedEvent.category}</dd>
                            </div>
                            <div>
                                <dt className={muted}>Severity</dt>
                                <dd className="font-medium mt-0.5 uppercase flex items-center gap-1">
                                    {(selectedEvent.severity === "error" || selectedEvent.severity === "critical") && (
                                        <AlertTriangle className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                                    )}
                                    <span>{selectedEvent.severity}</span>
                                </dd>
                            </div>
                            <div>
                                <dt className={muted}>Timestamp ({filters.timezone})</dt>
                                <dd className="font-medium mt-0.5 tabular-nums">{formatTime(selectedEvent.occurredAt)}</dd>
                            </div>
                            <div>
                                <dt className={muted}>Producer Source</dt>
                                <dd className="font-medium mt-0.5">{selectedEvent.source}</dd>
                            </div>
                            <div>
                                <dt className={muted}>Actor Ref</dt>
                                <dd className="font-mono mt-0.5">{selectedEvent.actorRef || "—"}</dd>
                            </div>
                            <div>
                                <dt className={muted}>Correlation ID</dt>
                                <dd className="font-mono mt-0.5 truncate" title={selectedEvent.correlationId || ""}>
                                    {selectedEvent.correlationId || "—"}
                                </dd>
                            </div>
                            {selectedEvent.route && (
                                <div className="col-span-2">
                                    <dt className={muted}>Route</dt>
                                    <dd className="font-mono mt-0.5 break-all">{selectedEvent.route}</dd>
                                </div>
                            )}
                        </dl>

                        <div>
                            <h3 className="text-xs font-semibold mb-2">Sanitized Metadata (PII-Stripped)</h3>
                            <pre className={`rounded-xl border ${border} p-3.5 overflow-x-auto text-[11px] font-mono ${resolvedDark ? "bg-[#09090B]" : "bg-zinc-50"}`}>
                                {JSON.stringify(selectedEvent.metadata, null, 2)}
                            </pre>
                        </div>
                    </div>
                )}
            </AdminDetailDrawer>
        </div>
    );
}
