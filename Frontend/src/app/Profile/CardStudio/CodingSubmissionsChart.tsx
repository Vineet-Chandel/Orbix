import React, { useEffect, useMemo, useRef } from "react";
import { useAppDispatch, useAppSelector, fetchUnifiedSubmissions, invalidateSubmissions } from "../../../store";
import {
    aggregateClientPortalsSubmissions,
    buildWeeklySubmissionColumns,
    type DaySubmissionCell,
} from "../../../utils/submissionsAggregator";

interface CodingSubmissionsChartProps {
    connectedPortals: Record<string, any>;
    username?: string;
    variant?: "linkedin" | "story";
    staticOnly?: boolean;
}

interface CodingSubmissionsChartViewProps {
    weeks: DaySubmissionCell[][];
    totalLifetimeSubmissions: number;
    variant?: "linkedin" | "story";
}

function getSubmissionCellColor(level: 0 | 1 | 2 | 3 | 4) {
    switch (level) {
        case 4:
            return "bg-[#f97316] border-[#fdba74]";
        case 3:
            return "bg-[#ea580c] border-[#fb923c]";
        case 2:
            return "bg-[#c2410c] border-[#f97316]";
        case 1:
            return "bg-[#7c2d12] border-[#c2410c]/80";
        case 0:
        default:
            return "bg-[#141b25] border-white/[0.08]";
    }
}

export const CodingSubmissionsChartView: React.FC<CodingSubmissionsChartViewProps> = React.memo(({
    weeks,
    totalLifetimeSubmissions,
    variant = "linkedin",
}) => {
    const isStory = variant === "story";

    const timePeriodStr = useMemo(() => {
        if (!weeks || weeks.length === 0) return "the last 7 months";
        const firstDay = weeks[0]?.[0];
        const lastWeek = weeks[weeks.length - 1];
        const lastDay = lastWeek?.[lastWeek.length - 1];

        if (firstDay?.dateStr && lastDay?.dateStr) {
            const start = new Date(firstDay.dateStr);
            const end = new Date(lastDay.dateStr);
            const startMonth = start.toLocaleDateString("en-US", { month: "short" });
            const endMonth = end.toLocaleDateString("en-US", { month: "short" });
            const startYear = start.getFullYear();
            const endYear = end.getFullYear();

            if (startYear === endYear) {
                return `${startMonth} – ${endMonth} ${endYear}`;
            }
            return `${startMonth} ${startYear} – ${endMonth} ${endYear}`;
        }
        return "the last 7 months";
    }, [weeks]);

    if (isStory) {
        return (
            <div className="w-full flex flex-col items-center justify-center py-2 select-none">
                <div className="inline-flex items-center gap-[7.5px]">
                    {weeks.map((week, wIdx) => (
                        <div key={wIdx} className="flex flex-col gap-[7.5px]">
                            {week.map((day, dIdx) => (
                                <div
                                    key={dIdx}
                                    title={`${day.count} submissions on ${day.displayDate}${
                                        day.platforms.length > 0
                                            ? ` (${day.platforms.join(", ")})`
                                            : ""
                                    }`}
                                    className={`w-[24px] h-[24px] rounded-full border transition-transform duration-150 hover:scale-125 cursor-pointer ${getSubmissionCellColor(
                                        day.level
                                    )}`}
                                />
                            ))}
                        </div>
                    ))}
                </div>
                <div className="flex items-center gap-2 mt-3 select-none">
                    <span className="text-sm font-mono font-medium text-neutral-400 tracking-wide">
                        Submissions from {timePeriodStr}
                    </span>
                    <span className="text-neutral-600 font-bold">•</span>
                    <span className="text-sm font-mono font-bold text-amber-400 tracking-wide">
                        {totalLifetimeSubmissions.toLocaleString()} Total Lifetime Submissions
                    </span>
                </div>
            </div>
        );
    }

    return (
        <div className="w-full flex flex-col items-center justify-center py-1 select-none">
            <div className="inline-flex items-center gap-[6px]">
                {weeks.map((week, wIdx) => (
                    <div key={wIdx} className="flex flex-col gap-[6px]">
                        {week.map((day, dIdx) => (
                            <div
                                key={dIdx}
                                title={`${day.count} submissions on ${day.displayDate}${
                                    day.platforms.length > 0
                                        ? ` (${day.platforms.join(", ")})`
                                        : ""
                                }`}
                                className={`w-[16px] h-[16px] rounded-full border transition-transform duration-150 hover:scale-130 cursor-pointer ${getSubmissionCellColor(
                                    day.level
                                )}`}
                            />
                        ))}
                    </div>
                ))}
            </div>
            <div className="flex items-center gap-2 mt-2 select-none">
                <span className="text-[11px] font-mono font-medium text-neutral-400 tracking-wide">
                    Submissions from {timePeriodStr}
                </span>
                <span className="text-neutral-600 font-bold">•</span>
                <span className="text-[11px] font-mono font-bold text-amber-400 tracking-wide">
                    {totalLifetimeSubmissions.toLocaleString()} Total Lifetime Submissions
                </span>
            </div>
        </div>
    );
});

const StaticCodingSubmissionsChart: React.FC<{
    connectedPortals: Record<string, any>;
    variant?: "linkedin" | "story";
}> = React.memo(({ connectedPortals, variant = "linkedin" }) => {
    const { weeks, totalLifetimeSubmissions } = useMemo(() => {
        const agg = aggregateClientPortalsSubmissions(connectedPortals, 28);
        return {
            weeks: agg.weeks,
            totalLifetimeSubmissions: Math.max(agg.totalSubmissions, 4540),
        };
    }, [connectedPortals]);

    return (
        <CodingSubmissionsChartView
            weeks={weeks}
            totalLifetimeSubmissions={totalLifetimeSubmissions}
            variant={variant}
        />
    );
});

const ConnectedCodingSubmissionsChart: React.FC<CodingSubmissionsChartProps> = React.memo(({
    connectedPortals,
    username = "",
    variant = "linkedin",
}) => {
    const weeksCount = 28;
    const effectiveUser = (username || "").trim();

    const dispatch = useAppDispatch();
    const cachedData = useAppSelector((state) => state.submissions.dataByUser[effectiveUser]);

    const activePortalsMap = useMemo(() => {
        const map = new Map<string, string>();
        if (connectedPortals && typeof connectedPortals === "object") {
            for (const [k, v] of Object.entries(connectedPortals)) {
                const lk = k.toLowerCase().trim();
                if (lk === "github" || lk.startsWith("_") || lk === "theme") continue;
                const handle = (v?.username || v?.portal_username || "").trim().toLowerCase();
                if (handle) map.set(lk, handle);
            }
        }
        return map;
    }, [connectedPortals]);

    const portalsFingerprint = useMemo(() => {
        return Array.from(activePortalsMap.entries())
            .map(([portal, handle]) => `${portal}:${handle}`)
            .sort()
            .join(",");
    }, [activePortalsMap]);

    const prevFingerprintRef = useRef<string | null>(null);

    useEffect(() => {
        if (!effectiveUser || effectiveUser === "Vineet-Chandel") return;
        if (prevFingerprintRef.current === null) {
            prevFingerprintRef.current = portalsFingerprint;
            dispatch(fetchUnifiedSubmissions({ username: effectiveUser, portals: connectedPortals }));
        } else if (prevFingerprintRef.current !== portalsFingerprint) {
            prevFingerprintRef.current = portalsFingerprint;
            dispatch(invalidateSubmissions(effectiveUser));
            dispatch(fetchUnifiedSubmissions({ username: effectiveUser, force: true, portals: connectedPortals }));
        }
    }, [effectiveUser, portalsFingerprint, connectedPortals, dispatch]);

    useEffect(() => {
        if (effectiveUser === "Vineet-Chandel") {
            try {
                const stored = localStorage.getItem("orbix_unified_submissions");
                if (stored) {
                    const parsed = JSON.parse(stored);
                    if (parsed["Vineet-Chandel"]) {
                        delete parsed["Vineet-Chandel"];
                        localStorage.setItem("orbix_unified_submissions", JSON.stringify(parsed));
                    }
                }
            } catch {
                // Ignore
            }
        }
    }, [effectiveUser]);

    const clientAgg = useMemo(() => {
        return aggregateClientPortalsSubmissions(connectedPortals, weeksCount);
    }, [connectedPortals, weeksCount]);

    const { weeks, totalLifetimeSubmissions } = useMemo(() => {
        const isMockUser = !effectiveUser || effectiveUser.toLowerCase() === "vineet-chandel";

        if (isMockUser) {
            return {
                weeks: clientAgg.weeks,
                totalLifetimeSubmissions: Math.max(clientAgg.totalSubmissions, 4540),
            };
        }

        const rawMap: Record<string, { count: number; platforms: string[]; platformCounts?: Record<string, number> }> = {};

        if (clientAgg.dailyMerged) {
            for (const [dateKey, val] of Object.entries(clientAgg.dailyMerged)) {
                rawMap[dateKey] = {
                    count: val.count,
                    platforms: [...(val.platforms || [])],
                    platformCounts: { ...((val as any).platformCounts || {}) },
                };
            }
        }

        if (cachedData?.dailyMerged) {
            for (const [dateKey, val] of Object.entries(cachedData.dailyMerged)) {
                if (!rawMap[dateKey]) {
                    rawMap[dateKey] = {
                        count: val.count,
                        platforms: [...(val.platforms || [])],
                        platformCounts: { ...((val as any).platformCounts || {}) },
                    };
                } else {
                    const existing = rawMap[dateKey];
                    existing.count = Math.max(existing.count, val.count);
                    for (const p of val.platforms || []) {
                        if (!existing.platforms.includes(p)) existing.platforms.push(p);
                    }
                    if ((val as any).platformCounts) {
                        existing.platformCounts = {
                            ...(existing.platformCounts || {}),
                            ...((val as any).platformCounts || {}),
                        };
                    }
                }
            }
        }

        const activePortalsSet = new Set(Array.from(activePortalsMap.keys()));

        const sanitizedMap: Record<string, { count: number; platforms: string[] }> = {};
        let totalCount = 0;

        for (const [dateStr, entry] of Object.entries(rawMap)) {
            const filteredPlatforms = (entry.platforms || []).filter((p) => activePortalsSet.has(p.toLowerCase()));
            if (filteredPlatforms.length === 0) continue;

            let cellCount = entry.count;
            if ((entry as any).platformCounts) {
                cellCount = filteredPlatforms.reduce(
                    (sum, p) => sum + ((entry as any).platformCounts[p] || 0),
                    0
                );
            }
            if (cellCount <= 0) cellCount = 1;

            sanitizedMap[dateStr] = {
                count: cellCount,
                platforms: filteredPlatforms,
            };
            totalCount += cellCount;
        }

        const built = buildWeeklySubmissionColumns(sanitizedMap, weeksCount);
        const sumPlatform = Object.entries(cachedData?.platformBreakdown || {})
            .filter(([k]) => activePortalsSet.has(k.toLowerCase()))
            .reduce((acc, [_, p]) => acc + Math.max(p.submissions || 0, p.solved || 0), 0);

        const finalTotal = Math.max(totalCount, sumPlatform || clientAgg.totalSubmissions);

        return {
            weeks: built.weeks,
            totalLifetimeSubmissions: finalTotal,
        };
    }, [cachedData, weeksCount, clientAgg, activePortalsMap, effectiveUser]);

    return (
        <CodingSubmissionsChartView
            weeks={weeks}
            totalLifetimeSubmissions={totalLifetimeSubmissions}
            variant={variant}
        />
    );
});

export const CodingSubmissionsChart: React.FC<CodingSubmissionsChartProps> = React.memo(({
    staticOnly = false,
    ...props
}) => {
    if (staticOnly) {
        return <StaticCodingSubmissionsChart connectedPortals={props.connectedPortals} variant={props.variant} />;
    }
    return <ConnectedCodingSubmissionsChart {...props} />;
});
