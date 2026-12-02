import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    AlertTriangle,
    ArrowUpRight,
    CheckCircle2,
    HelpCircle,
    MinusCircle,
    ShieldAlert,
    XCircle,
} from "lucide-react";
import type { AttentionItemDTO, DependencyHealthDTO, HealthState } from "../../../shared/adminAnalytics/contracts";
import { useAdminAuth } from "./adminAuthState";
import { AdminApiRequestError } from "./adminAuthApi";
import { useAdminFilters } from "./adminFilterState";
import {
    fetchDashboardAttention,
    fetchDashboardHealth,
    fetchDashboardOverview,
    type DashboardHealthDTO,
    type DashboardOverviewDTO,
} from "./adminPhase2Api";
import { AdminKpiCard } from "./components/AdminKpiCard";
import { AdminEChart } from "./components/AdminEChart";

function HealthBadge({ state, dark }: { state: HealthState; dark: boolean }) {
    const config: Record<HealthState, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
        operational: {
            label: "Operational",
            cls: dark ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" : "bg-emerald-50 text-emerald-700 border-emerald-200",
            Icon: CheckCircle2,
        },
        degraded: {
            label: "Degraded",
            cls: dark ? "bg-amber-500/15 text-amber-400 border-amber-500/30" : "bg-amber-50 text-amber-700 border-amber-200",
            Icon: AlertTriangle,
        },
        unavailable: {
            label: "Unavailable",
            cls: dark ? "bg-rose-500/15 text-rose-400 border-rose-500/30" : "bg-rose-50 text-rose-700 border-rose-200",
            Icon: XCircle,
        },
        unknown: {
            label: "Unknown",
            cls: dark ? "bg-sky-500/15 text-sky-400 border-sky-500/30" : "bg-sky-50 text-sky-700 border-sky-200",
            Icon: HelpCircle,
        },
        not_configured: {
            label: "Not configured",
            cls: dark ? "bg-zinc-800 text-zinc-400 border-zinc-700" : "bg-zinc-100 text-zinc-600 border-zinc-200",
            Icon: MinusCircle,
        },
    };
    const { label, cls, Icon } = config[state];
    return (
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{label}</span>
        </span>
    );
}

function ResourceMeter({ label, valuePercent, dark }: { label: string; valuePercent: number | null; dark: boolean }) {
    const surface = dark ? "bg-[#16161B] border-zinc-800" : "bg-zinc-50 border-zinc-200";
    const track = dark ? "bg-zinc-800" : "bg-zinc-200";
    const muted = dark ? "text-zinc-400" : "text-zinc-500";
    const pct = valuePercent !== null ? Math.min(100, Math.max(0, valuePercent)) : null;
    const barColor = pct === null
        ? "bg-zinc-500"
        : pct >= 85
            ? "bg-rose-500"
            : pct >= 70
                ? "bg-amber-500"
                : "bg-emerald-500";

    return (
        <div className={`rounded-xl border p-3.5 ${surface}`}>
            <div className="flex items-center justify-between gap-2 text-xs">
                <span className={muted}>{label}</span>
                <span className="font-semibold tabular-nums">
                    {pct !== null ? `${pct.toFixed(1)}%` : "Unavailable"}
                </span>
            </div>
            <div className={`mt-2.5 h-1.5 w-full rounded-full overflow-hidden ${track}`}>
                <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct ?? 0}%` }} />
            </div>
        </div>
    );
}

export default function AdminDashboardPage() {
    const navigate = useNavigate();
    const { refreshSession } = useAdminAuth();
    const { filters, resolvedDark, refreshTick, markRefreshed } = useAdminFilters();

    const [overview, setOverview] = useState<DashboardOverviewDTO | null>(null);
    const [health, setHealth] = useState<DashboardHealthDTO | null>(null);
    const [attention, setAttention] = useState<AttentionItemDTO[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        void Promise.all([
            fetchDashboardOverview(filters, controller.signal),
            fetchDashboardHealth(controller.signal),
            fetchDashboardAttention(controller.signal),
        ])
            .then(([ovData, healthData, attData]) => {
                if (!active) return;
                setOverview(ovData);
                setHealth(healthData);
                setAttention(attData.items);
                setError(null);
                setLoading(false);
                markRefreshed(ovData.generatedAt);
            })
            .catch((err) => {
                if (!active || controller.signal.aborted) return;
                if (err instanceof AdminApiRequestError && err.status === 401) {
                    void refreshSession().then(() => navigate("/admin/signin", { replace: true }));
                    return;
                }
                setError(err instanceof Error ? err.message : "Failed to load dashboard intelligence.");
                setLoading(false);
            });

        return () => {
            active = false;
            controller.abort();
        };
    }, [filters, refreshTick, markRefreshed, refreshSession, navigate]);

    const border = resolvedDark ? "border-zinc-800/90" : "border-zinc-200";
    const card = resolvedDark ? "bg-[#111114] text-zinc-100" : "bg-white text-zinc-900 shadow-sm";
    const muted = resolvedDark ? "text-zinc-400" : "text-zinc-500";

    if (loading && !overview) {
        return (
            <div className="space-y-6" role="status" aria-label="Loading dashboard">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {Array.from({ length: 9 }).map((_, idx) => (
                        <div key={idx} className={`h-24 rounded-xl border ${border} ${card} motion-safe:animate-pulse`} />
                    ))}
                </div>
                <div className={`h-80 rounded-xl border ${border} ${card} motion-safe:animate-pulse`} />
            </div>
        );
    }

    if (error && !overview) {
        return (
            <div className={`rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-sm ${resolvedDark ? "text-rose-200" : "text-rose-900"}`}>
                <h2 className="font-semibold">Unable to load Platform Overview</h2>
                <p className="mt-1 text-xs opacity-90">{error}</p>
            </div>
        );
    }

    if (!overview) return null;

    return (
        <div className="space-y-6">
            {/* Executive Status Header */}
            <section className={`rounded-2xl border ${border} ${card} p-5 flex flex-wrap items-center justify-between gap-4`}>
                <div>
                    <div className="flex items-center gap-3 flex-wrap">
                        <h1 className="text-xl font-semibold tracking-tight">Platform Overview</h1>
                        <HealthBadge state={health?.overallState ?? overview.overallStatus} dark={resolvedDark} />
                    </div>
                    <p className={`mt-1 text-xs ${muted}`}>
                        Real-time PostgreSQL, Razorpay, Orbix Score, Developer Adapters, and live runtime telemetry.
                    </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                    <Link
                        to="/admin/live-activity"
                        className={`rounded-lg border ${border} px-3 py-1.5 font-medium transition-colors ${resolvedDark ? "hover:bg-zinc-800" : "hover:bg-zinc-100"}`}
                    >
                        Open Live Command Center
                    </Link>
                    <Link
                        to="/admin/analytics/overview"
                        className="rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500 transition-colors"
                    >
                        Explore 24 Domains
                    </Link>
                </div>
            </section>

            {/* 9 Executive KPI Cards */}
            <section aria-label="Executive Key Performance Indicators">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {overview.kpis.map((kpi) => (
                        <AdminKpiCard
                            key={kpi.id}
                            kpi={kpi}
                            dark={resolvedDark}
                            liveBadge={kpi.id === "online_now"}
                        />
                    ))}
                </div>
            </section>

            {/* Growth Chart + Account Distribution & Feature Adoption */}
            <section className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                <div className="xl:col-span-2">
                    <AdminEChart
                        dark={resolvedDark}
                        height={310}
                        spec={{
                            id: "dash-growth-engagement",
                            title: "Platform Growth & Engagement",
                            subtitle: `New account registrations vs unique active user sessions (${overview.window.timezone})`,
                            kind: "line",
                            xAxis: overview.growthTimeseries.map((p) => p.bucket),
                            series: [
                                {
                                    name: "Registered accounts",
                                    data: overview.growthTimeseries.map((p) => p.newAccounts),
                                    area: true,
                                    color: "#3b82f6",
                                },
                                {
                                    name: "Active users",
                                    data: overview.growthTimeseries.map((p) => p.activeUsers),
                                    area: false,
                                    color: "#10b981",
                                },
                            ],
                        }}
                    />
                </div>

                <div>
                    <AdminEChart
                        dark={resolvedDark}
                        height={310}
                        spec={{
                            id: "dash-account-dist",
                            title: "Account Distribution",
                            subtitle: "Personal, Club & Creator accounts",
                            kind: "donut",
                            items: overview.accountDistribution.map((d) => ({ name: d.label, value: d.count })),
                        }}
                    />
                </div>
            </section>

            {/* Feature Engagement + Orbix Score Snapshot */}
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2">
                    <AdminEChart
                        dark={resolvedDark}
                        height={280}
                        spec={{
                            id: "dash-feature-adoption",
                            title: "Feature Engagement (% of eligible users)",
                            subtitle: "Derived from authoritative database modules",
                            kind: "horizontal_bar",
                            items: overview.featureEngagement.map((f) => ({
                                name: `${f.label} (${f.users})`,
                                value: f.adoptionPercent,
                            })),
                        }}
                    />
                </div>

                <article className={`rounded-xl border ${border} ${card} p-5 flex flex-col justify-between`}>
                    <div>
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="text-sm font-semibold tracking-tight">Orbix Score Intelligence</h2>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${resolvedDark ? "bg-zinc-800 text-zinc-300" : "bg-zinc-100 text-zinc-700"}`}>
                                {overview.orbixScoreSummary.version}
                            </span>
                        </div>
                        <p className={`mt-1 text-xs ${muted}`}>
                            0–10,000 point scale across 6 verified engineering pillars (excluding demo fixtures).
                        </p>

                        <dl className="mt-5 space-y-3 text-xs">
                            <div className="flex items-center justify-between">
                                <dt className={muted}>Scored personal profiles</dt>
                                <dd className="font-semibold tabular-nums">{overview.orbixScoreSummary.scoredUsers.toLocaleString("en-IN")}</dd>
                            </div>
                            <div className="flex items-center justify-between">
                                <dt className={muted}>Mean Orbix Score</dt>
                                <dd className="font-semibold tabular-nums">{overview.orbixScoreSummary.meanScore.toLocaleString("en-IN")} pts</dd>
                            </div>
                            <div className="flex items-center justify-between">
                                <dt className={muted}>Highest verified score</dt>
                                <dd className="font-semibold tabular-nums">{overview.orbixScoreSummary.topScore.toLocaleString("en-IN")} pts</dd>
                            </div>
                        </dl>
                    </div>

                    <Link
                        to="/admin/analytics/personal"
                        className={`mt-6 inline-flex items-center justify-center gap-1.5 rounded-lg border ${border} px-3 py-2 text-xs font-medium transition-colors ${resolvedDark ? "hover:bg-zinc-800" : "hover:bg-zinc-100"}`}
                    >
                        <span>Inspect 6-pillar & adapter breakdown</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                </article>
            </section>

            {/* Infrastructure Overview */}
            <section className={`rounded-xl border ${border} ${card} p-5 space-y-5`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-semibold tracking-tight">Infrastructure & Runtime Overview</h2>
                        <p className={`text-xs mt-0.5 ${muted}`}>
                            Live OS/Node metrics, PostgreSQL query latency, Redis cache ratio, and probe availability.
                        </p>
                    </div>
                    <Link to="/admin/analytics/infrastructure" className="text-xs font-medium text-blue-500 hover:underline">
                        Runtime details →
                    </Link>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <ResourceMeter label="CPU load estimate" valuePercent={overview.infrastructure.cpuUsagePercent} dark={resolvedDark} />
                    <ResourceMeter label="Memory utilization" valuePercent={overview.infrastructure.memoryUsedPercent} dark={resolvedDark} />
                    <ResourceMeter label="Host disk utilization" valuePercent={overview.infrastructure.diskUsedPercent} dark={resolvedDark} />
                    <ResourceMeter label="Redis cache hit rate" valuePercent={overview.infrastructure.redisHitRatePercent} dark={resolvedDark} />
                </div>

                <div className={`grid grid-cols-1 sm:grid-cols-3 gap-4 border-t ${border} pt-4 text-xs`}>
                    <div>
                        <div className={muted}>API p95 latency</div>
                        <div className="mt-1 text-lg font-semibold tabular-nums">{overview.infrastructure.apiP95Ms} ms</div>
                    </div>
                    <div>
                        <div className={muted}>HTTP 5xx error rate</div>
                        <div className="mt-1 text-lg font-semibold tabular-nums">{overview.infrastructure.httpErrorRatePercent}%</div>
                    </div>
                    <div>
                        <div className={muted}>
                            Probe availability ({overview.infrastructure.uptimeHistoryDays}d observed)
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                            <span className="text-lg font-semibold tabular-nums">
                                {overview.infrastructure.uptime30dPercent !== null ? `${overview.infrastructure.uptime30dPercent}%` : "Awaiting probes"}
                            </span>
                            {overview.infrastructure.uptimeStatus === "requires_historical_data" && (
                                <span className={`rounded-full px-2 py-0.5 text-[10px] ${resolvedDark ? "bg-zinc-800 text-zinc-400" : "bg-zinc-100 text-zinc-600"}`}>
                                    Requires 30d history
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            {/* Attention Required & Dependency Probes */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <article className={`rounded-xl border ${border} ${card} p-5`}>
                    <header className="flex items-center justify-between gap-2 mb-4">
                        <div className="flex items-center gap-2">
                            <ShieldAlert className="h-4 w-4 text-amber-500" aria-hidden="true" />
                            <h2 className="text-sm font-semibold tracking-tight">Requires Attention</h2>
                        </div>
                        <span className={`text-xs ${muted}`}>{attention.length} active signal(s)</span>
                    </header>

                    {attention.length === 0 ? (
                        <div className={`rounded-lg border border-dashed ${border} px-4 py-8 text-center text-xs ${muted}`}>
                            All monitored queues, security checks, and core dependencies are clear right now.
                        </div>
                    ) : (
                        <ul className="space-y-3">
                            {attention.map((item) => {
                                const sevCls =
                                    item.severity === "critical"
                                        ? "border-rose-500/40 bg-rose-500/10"
                                        : item.severity === "warning"
                                            ? "border-amber-500/40 bg-amber-500/10"
                                            : `${border} ${resolvedDark ? "bg-[#151519]" : "bg-zinc-50"}`;
                                return (
                                    <li key={item.id} className={`rounded-xl border p-3.5 ${sevCls}`}>
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <div className="text-xs font-semibold">{item.title}</div>
                                                <p className={`mt-1 text-xs ${muted}`}>{item.summary}</p>
                                            </div>
                                            <Link
                                                to={item.actionHref}
                                                className="shrink-0 rounded-md bg-blue-600/15 px-2.5 py-1 text-[11px] font-medium text-blue-500 hover:bg-blue-600/25"
                                            >
                                                Investigate
                                            </Link>
                                        </div>
                                        {item.correlatedSignals.length > 0 && (
                                            <div className={`mt-2 flex flex-wrap gap-1.5 text-[11px] ${muted}`}>
                                                {item.correlatedSignals.map((sig, i) => (
                                                    <span key={i} className={`rounded-md border ${border} px-2 py-0.5`}>
                                                        {sig}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </article>

                <article className={`rounded-xl border ${border} ${card} p-5`}>
                    <header className="flex items-center justify-between gap-2 mb-4">
                        <h2 className="text-sm font-semibold tracking-tight">Probed Dependencies & Integrations</h2>
                        <Link to="/admin/analytics/integrations" className="text-xs font-medium text-blue-500 hover:underline">
                            Full matrix →
                        </Link>
                    </header>

                    <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                        {(health?.dependencies ?? []).map((dep: DependencyHealthDTO) => (
                            <div
                                key={dep.id}
                                className={`flex items-center justify-between gap-3 rounded-lg border ${border} px-3 py-2.5 text-xs`}
                            >
                                <div className="min-w-0">
                                    <div className="font-medium truncate">{dep.name}</div>
                                    <div className={`text-[11px] truncate ${muted}`}>{dep.summary}</div>
                                </div>
                                <div className="shrink-0 flex items-center gap-2">
                                    {dep.latencyMs !== null && (
                                        <span className={`text-[11px] tabular-nums ${muted}`}>{dep.latencyMs}ms</span>
                                    )}
                                    <HealthBadge state={dep.state} dark={resolvedDark} />
                                </div>
                            </div>
                        ))}
                    </div>
                </article>
            </section>
        </div>
    );
}
