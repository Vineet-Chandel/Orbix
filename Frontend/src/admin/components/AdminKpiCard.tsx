import type { KpiCardDTO, MetricStatus } from "../../../../shared/adminAnalytics/contracts";

function statusLabel(status: MetricStatus): string | null {
    switch (status) {
        case "implemented_and_verified":
            return null;
        case "implemented_not_verified":
            return "Unverified";
        case "requires_historical_data":
            return "Requires history";
        case "requires_external_integration":
            return "Integration missing";
        case "not_applicable":
            return "Not configured";
        case "blocked":
            return "Blocked";
        default:
            return null;
    }
}

export function AdminKpiCard({
    kpi,
    dark,
    liveBadge,
}: {
    kpi: KpiCardDTO;
    dark: boolean;
    liveBadge?: boolean;
}) {
    const surface = dark
        ? "bg-[#111114] border-zinc-800/90 text-zinc-100 hover:border-zinc-700"
        : "bg-white border-zinc-200 text-zinc-900 hover:border-zinc-300 shadow-sm";
    const muted = dark ? "text-zinc-400" : "text-zinc-500";
    const statusPill = statusLabel(kpi.status);

    let deltaClass = dark ? "text-zinc-400" : "text-zinc-500";
    if (kpi.delta.trend === "up") {
        deltaClass = kpi.higherIsBetter === false
            ? (dark ? "text-rose-400" : "text-rose-600")
            : (dark ? "text-emerald-400" : "text-emerald-600");
    } else if (kpi.delta.trend === "down") {
        deltaClass = kpi.higherIsBetter === false
            ? (dark ? "text-emerald-400" : "text-emerald-600")
            : (dark ? "text-rose-400" : "text-rose-600");
    }

    return (
        <article className={`rounded-xl border p-4 transition-colors ${surface}`}>
            <div className="flex items-start justify-between gap-2">
                <span className={`text-xs font-medium tracking-tight ${muted}`}>{kpi.label}</span>
                {statusPill && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${dark ? "bg-zinc-800 text-zinc-300" : "bg-zinc-100 text-zinc-600"}`}>
                        {statusPill}
                    </span>
                )}
            </div>
            <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums leading-none">
                {kpi.formattedValue}
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                {liveBadge ? (
                    <span className={dark ? "text-emerald-400 font-medium" : "text-emerald-600 font-medium"}>Live</span>
                ) : (
                    <span className={`font-medium tabular-nums ${deltaClass}`}>
                        {kpi.delta.percentDisplay}
                    </span>
                )}
                {kpi.footnote && (
                    <span className={`truncate text-[11px] ${muted}`} title={kpi.footnote}>
                        {kpi.footnote}
                    </span>
                )}
            </div>
        </article>
    );
}
