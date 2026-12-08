import React, { useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import {
    Flame,
    Code2,
    Layers,
    CheckCircle2,
    ArrowRight,
    Trophy,
    RotateCw,
} from "lucide-react";
import { useAppDispatch, useAppSelector, fetchUnifiedSubmissions, invalidateSubmissions, type UnifiedSubmissionsData } from "../../store";
import { getPortalIcon } from "../../utils/portalIcons";
import {
    CODING_PRACTICE_PLATFORMS,
    aggregateClientPortalsSubmissions,
    buildWeeklySubmissionColumns,
    calculateUnifiedStreak,
    normalizeDateKey,
    type DaySubmissionCell,
    type PlatformSubmissionStat,
} from "../../utils/submissionsAggregator";
import { InteractiveActivityHeatmap } from "../../components/charts/InteractiveActivityHeatmap";
import { isDemoProfileUsername, demoUnifiedSubmissions } from "../../data/demoProfileData";

interface CodingSubmissionsTableProps {
    connectedPortals: Record<string, any>;
    username?: string;
}

export interface CodingSubmissionsViewProps {
    connectedPortals: Record<string, any>;
    remoteData?: UnifiedSubmissionsData | null;
    isLoading?: boolean;
    isDemo?: boolean;
    syncing?: boolean;
    syncError?: string | null;
    cooldownSeconds?: number;
    onSyncClick?: () => void;
    userPlatforms?: any[];
    observeResize?: boolean;
}

export const CodingSubmissionsView: React.FC<CodingSubmissionsViewProps> = ({
    connectedPortals,
    remoteData,
    isLoading = false,
    isDemo = false,
    syncing = false,
    syncError = null,
    cooldownSeconds = 0,
    onSyncClick,
    userPlatforms,
    observeResize = true,
}) => {
    const [selectedPortal, setSelectedPortal] = useState<string>("all");
    const [hoveredCell, setHoveredCell] = useState<DaySubmissionCell | null>(null);

    const formatCooldownTime = (secs: number) => {
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        if (m > 0) {
            return `${m}m ${s < 10 ? `0${s}` : s}s`;
        }
        return `${s}s`;
    };

    const weeksCount = 52; // Full 1 Year activity heatmap

    // Map of currently active connected portals and usernames (strictly targeting verified coding platforms)
    const activePortalsMap = useMemo(() => {
        const map = new Map<string, string>();
        if (connectedPortals && typeof connectedPortals === "object") {
            for (const [k, v] of Object.entries(connectedPortals)) {
                const lk = k.toLowerCase().trim();
                if (!CODING_PRACTICE_PLATFORMS.has(lk)) continue;
                const handle = (v?.username || v?.portal_username || "").trim().toLowerCase();
                if (handle) map.set(lk, handle);
            }
        }
        if (map.size === 0 && Array.isArray(userPlatforms)) {
            for (const p of userPlatforms) {
                const lk = (p.portal || "").toLowerCase().trim();
                if (!CODING_PRACTICE_PLATFORMS.has(lk)) continue;
                const handle = (p.portalUsername || p.portal_username || p.username || "").trim().toLowerCase();
                if (handle) map.set(lk, handle);
            }
        }
        return map;
    }, [connectedPortals, userPlatforms]);

    // Compute instant fallback client aggregation
    const clientAgg = useMemo(() => {
        return aggregateClientPortalsSubmissions(connectedPortals, weeksCount);
    }, [connectedPortals, weeksCount]);

    // Dynamically filtered platform breakdown: ONLY contains currently connected platforms
    const platformBreakdown = useMemo(() => {
        const source = remoteData && Object.keys(remoteData.platformBreakdown).length > 0
            ? remoteData.platformBreakdown
            : clientAgg.platformBreakdown;

        const result: Record<string, PlatformSubmissionStat> = {};

        // 1. Include server platform stats ONLY if the platform is currently connected
        for (const [portal, stat] of Object.entries(source)) {
            const lk = portal.toLowerCase().trim();
            if (lk === "github") continue;
            if (!activePortalsMap.has(lk)) continue; // STRICTLY PRUNE REMOVED PLATFORMS

            const activeHandle = activePortalsMap.get(lk);
            if (stat.username && stat.username.toLowerCase().trim() !== activeHandle) continue;

            result[lk] = stat;
        }

        // 2. Include any newly added client platforms that might not be in remoteData yet
        for (const [portal, stat] of Object.entries(clientAgg.platformBreakdown)) {
            const lk = portal.toLowerCase().trim();
            if (lk === "github") continue;
            if (activePortalsMap.has(lk) && !result[lk]) {
                result[lk] = stat;
            }
        }

        return result;
    }, [remoteData, clientAgg, activePortalsMap]);

    // Series of platforms sorted strictly from largest number of submissions to lowest
    // Displays all practice platforms the user currently has connected
    const connectedPlatformsList = useMemo(() => {
        const list = Object.values(platformBreakdown).filter((p) => p.portal !== "github");
        // Ensure every currently connected platform in activePortalsMap is represented
        for (const [portalKey, handle] of activePortalsMap.entries()) {
            if (!list.some((p) => p.portal.toLowerCase() === portalKey)) {
                list.push({
                    name: portalKey.charAt(0).toUpperCase() + portalKey.slice(1),
                    portal: portalKey,
                    username: handle,
                    solved: 0,
                    submissions: 0,
                    activeDays: 0,
                });
            }
        }
        return list.sort((a, b) => {
            const countA = Math.max(a.submissions || 0, a.solved || 0);
            const countB = Math.max(b.submissions || 0, b.solved || 0);
            if (countB !== countA) return countB - countA;
            return a.portal.localeCompare(b.portal);
        });
    }, [platformBreakdown, activePortalsMap]);

    // Reset selected portal back to "all" if the currently selected portal is no longer in the list
    useEffect(() => {
        if (selectedPortal !== "all" && !connectedPlatformsList.some((p) => p.portal === selectedPortal)) {
            setSelectedPortal("all");
        }
    }, [selectedPortal, connectedPlatformsList]);

    // Build weeks, daily counts, and totals from sanitized data (strictly excluding removed platforms)
    const { weeks, monthNames, totalSubmissions, streakMetrics } = useMemo(() => {
        // Robust multi-source calendar merger: merges client cached submissions with remote server submissions
        // so no connected platform's submission history is ever lost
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

        if (remoteData?.dailyMerged) {
            for (const [dateKey, val] of Object.entries(remoteData.dailyMerged)) {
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
                        if (!existing.platforms.includes(p)) {
                            existing.platforms.push(p);
                        }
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

        const activePortalsSet = new Set(Object.keys(platformBreakdown).map((p) => p.toLowerCase()));

        const sanitizedMap: Record<string, { count: number; platforms: string[] }> = {};
        let totalCount = 0;

        const isPlatformSpecific = selectedPortal !== "all";
        const targetPortal = selectedPortal.toLowerCase().trim();

        for (const [rawDateStr, entry] of Object.entries(rawMap)) {
            if (!entry || entry.count <= 0) continue;
            const dateStr = normalizeDateKey(rawDateStr) || rawDateStr;

            const entryPlatforms = (entry.platforms || []).map((p) => p.toLowerCase().trim());
            const platformCounts = (entry as any).platformCounts as Record<string, number> | undefined;

            if (isPlatformSpecific) {
                // Strictly verify if this entry has submissions for the selected platform
                let specificCount = 0;
                if (platformCounts && typeof platformCounts === "object") {
                    specificCount = platformCounts[targetPortal] ?? 0;
                } else if (entryPlatforms.length === 1 && entryPlatforms[0] === targetPortal) {
                    specificCount = entry.count;
                } else if (entryPlatforms.includes(targetPortal)) {
                    // Fallback if platformCounts was omitted
                    specificCount = entry.count;
                }

                // STRICT FILTERING: If there were 0 submissions on targetPortal on this day, SKIP!
                if (specificCount <= 0) {
                    continue;
                }

                sanitizedMap[dateStr] = {
                    count: specificCount,
                    platforms: [targetPortal], // STRICTLY only the selected platform!
                };
                totalCount += specificCount;
            } else {
                // "all" platforms view: filter only by active portals
                const filteredPlatforms = entryPlatforms.filter((p) => activePortalsSet.has(p));
                if (activePortalsSet.size > 0 && entryPlatforms.length > 0 && filteredPlatforms.length === 0) {
                    continue;
                }

                let cellCount = entry.count;
                if (platformCounts && filteredPlatforms.length > 0) {
                    const sum = filteredPlatforms.reduce(
                        (s: number, p: string) => s + (platformCounts[p] || 0),
                        0
                    );
                    if (sum > 0) cellCount = sum;
                }
                if (cellCount <= 0) continue; // STRICT: never fabricate active days

                const effectivePlatforms = filteredPlatforms.length > 0 ? filteredPlatforms : entryPlatforms;

                if (!sanitizedMap[dateStr]) {
                    sanitizedMap[dateStr] = {
                        count: cellCount,
                        platforms: effectivePlatforms,
                    };
                } else {
                    sanitizedMap[dateStr].count += cellCount;
                    for (const p of effectivePlatforms) {
                        if (!sanitizedMap[dateStr].platforms.includes(p)) {
                            sanitizedMap[dateStr].platforms.push(p);
                        }
                    }
                }
                totalCount += cellCount;
            }
        }

        const built = buildWeeklySubmissionColumns(sanitizedMap, weeksCount);
        const daysCount = Object.keys(sanitizedMap).length;

        const sumPlatform = Object.values(platformBreakdown).reduce(
            (acc, p) => acc + Math.max(p.submissions || 0, p.solved || 0),
            0
        );

        const finalTotal = selectedPortal === "all"
            ? Math.max(totalCount, sumPlatform)
            : (platformBreakdown[selectedPortal]?.submissions || totalCount);

        // Production unified streak algorithm across all active platforms
        const computedStreak = calculateUnifiedStreak(sanitizedMap);

        // Synchronize with remote server metrics if available and larger ONLY when selectedPortal === "all"
        if (selectedPortal === "all") {
            if (remoteData?.dayStreak && remoteData.dayStreak > computedStreak.currentStreak) {
                computedStreak.currentStreak = remoteData.dayStreak;
            }
            if (remoteData?.maxStreak && remoteData.maxStreak > computedStreak.maxStreak) {
                computedStreak.maxStreak = remoteData.maxStreak;
            }
        }
        computedStreak.maxStreak = Math.max(computedStreak.maxStreak, computedStreak.currentStreak);

        return {
            weeks: built.weeks,
            monthNames: built.monthNames,
            totalSubmissions: finalTotal,
            activeDays: daysCount || (finalTotal > 0 ? 1 : 0),
            streakMetrics: computedStreak,
        };
    }, [remoteData, clientAgg, platformBreakdown, selectedPortal, weeksCount]);

    // Neo-Brutalist Practice Shader mapping - visually distinct from Development (GitHub Green)
    const PRACTICE_PALETTES = {
        default: {
            colors: ["#FAF6EE", "#fed7aa", "#fb923c", "#ea580c", "#c2410c"],
            4: "bg-[#c2410c] border-black shadow-[1px_1px_0px_#000]",
            3: "bg-[#ea580c] border-black shadow-[1px_1px_0px_#000]",
            2: "bg-[#fb923c] border-black",
            1: "bg-[#fed7aa] border-black",
            0: "bg-[#FAF6EE] border-black/25 hover:border-black",
            legend: [
                "bg-[#FAF6EE] border border-black/30",
                "bg-[#fed7aa] border border-black",
                "bg-[#fb923c] border border-black",
                "bg-[#ea580c] border border-black shadow-xs",
                "bg-[#c2410c] border border-black shadow-xs",
            ],
        },
        codeforces: {
            colors: ["#FAF6EE", "#bfdbfe", "#60a5fa", "#2563eb", "#1e40af"],
            4: "bg-[#1e40af] border-black shadow-[1px_1px_0px_#000]",
            3: "bg-[#2563eb] border-black shadow-[1px_1px_0px_#000]",
            2: "bg-[#60a5fa] border-black",
            1: "bg-[#bfdbfe] border-black",
            0: "bg-[#FAF6EE] border-black/25 hover:border-black",
            legend: [
                "bg-[#FAF6EE] border border-black/30",
                "bg-[#bfdbfe] border border-black",
                "bg-[#60a5fa] border border-black",
                "bg-[#2563eb] border border-black shadow-xs",
                "bg-[#1e40af] border border-black shadow-xs",
            ],
        },
        codechef: {
            colors: ["#FAF6EE", "#fde68a", "#f59e0b", "#d97706", "#78350f"],
            4: "bg-[#78350f] border-black shadow-[1px_1px_0px_#000]",
            3: "bg-[#d97706] border-black shadow-[1px_1px_0px_#000]",
            2: "bg-[#f59e0b] border-black",
            1: "bg-[#fde68a] border-black",
            0: "bg-[#FAF6EE] border-black/25 hover:border-black",
            legend: [
                "bg-[#FAF6EE] border border-black/30",
                "bg-[#fde68a] border border-black",
                "bg-[#f59e0b] border border-black",
                "bg-[#d97706] border border-black shadow-xs",
                "bg-[#78350f] border border-black shadow-xs",
            ],
        },
    };

    const activePalette = useMemo(() => {
        const portal = (selectedPortal || "").toLowerCase();
        if (portal === "codeforces") return PRACTICE_PALETTES.codeforces;
        if (portal === "codechef") return PRACTICE_PALETTES.codechef;
        return PRACTICE_PALETTES.default;
    }, [selectedPortal]);

    const hasConnectedPlatforms = useMemo(() => {
        return activePortalsMap.size > 0;
    }, [activePortalsMap]);

    if (!hasConnectedPlatforms) {
        return (
            <div className="w-full rounded-2xl bg-white text-neutral-900 p-4 sm:p-6 border-2 border-black shadow-[4px_4px_0px_#000] relative overflow-hidden select-none">
                <div className="relative z-10 flex flex-col items-center justify-center text-center max-w-lg mx-auto py-4 space-y-4">
                    <div className="w-16 h-16 rounded-2xl bg-[#FAF6EE] border-2 border-black flex items-center justify-center text-neutral-900 shadow-[3px_3px_0px_#000]">
                        <Code2 className="w-8 h-8 text-black" />
                    </div>

                    <div className="space-y-2">
                        <h3 className="text-2xl sm:text-3xl font-semibold text-black tracking-tight">
                            No Practice Platforms Connected
                        </h3>
                        <p className="text-sm text-neutral-700 leading-relaxed max-w-md font-bold">
                            Connect your coding handles (LeetCode, Codeforces, HackerRank, CodeChef, AtCoder & more) to track daily submissions, active streaks, and solve metrics.
                        </p>
                    </div>

                    <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
                        <Link
                            to="/onboarding"
                            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-black hover:bg-neutral-900 text-[#FFE566] font-black text-xs border-2 border-black shadow-[3px_3px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] transition-all cursor-pointer"
                        >
                            <span>Connect Coding Platforms</span>
                            <ArrowRight className="w-4 h-4" />
                        </Link>
                        <Link
                            to="/profile"
                            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#FAF6EE] hover:bg-neutral-200 text-black font-black text-xs border-2 border-black shadow-[3px_3px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] transition-all cursor-pointer"
                        >
                            <span>Manage Profile</span>
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <section aria-label="Practice Activity" className="w-full min-w-0 rounded-2xl bg-white text-neutral-900 p-3.5 sm:p-6 lg:p-7 border-2 border-black shadow-[4px_4px_0px_#000]">
            <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">

                    <div className="min-w-0">
                        <h3 className="text-lg sm:text-2xl font-semibold text-black tracking-tight leading-tight">Practice Activity</h3>
                        <p className="hidden sm:block text-sm text-neutral-600 mt-1">Your coding activity across connected platforms.</p>
                    </div>
                </div>
                {onSyncClick && (
                <button type="button" onClick={onSyncClick}
                    disabled={isDemo || cooldownSeconds > 0 || isLoading || syncing}
                    aria-label={syncing || isLoading ? "Syncing platforms" : cooldownSeconds > 0 ? `Sync cooldown: ${formatCooldownTime(cooldownSeconds)}` : "Sync platforms"}
                    title={cooldownSeconds > 0 ? `Cooldown (${formatCooldownTime(cooldownSeconds)})` : "Sync platforms"}
                    className="shrink-0 inline-flex items-center justify-center gap-2 min-h-11 min-w-11 px-2 sm:px-3 rounded-lg border border-black bg-[#FAF6EE] text-black text-xs font-semibold hover:bg-[#FFE566] disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
                    <RotateCw className={`w-4 h-4 ${syncing || isLoading ? "motion-safe:animate-spin" : ""}`} />
                    <span className="hidden sm:inline">{syncing || isLoading ? "Syncing..." : cooldownSeconds > 0 ? formatCooldownTime(cooldownSeconds) : "Sync Platforms"}</span>
                </button>
                )}
            </div>
            {!isDemo && syncError && <p role="alert" className="mt-2 text-xs text-red-700">Could not sync activity. Please try again.</p>}
            <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 gap-y-4 items-end py-5 sm:py-6 tabular-nums" aria-busy={isLoading}>
                <div className="col-span-2 sm:col-span-1 min-w-0">
                    <div className="text-3xl sm:text-4xl font-semibold tracking-tight break-words leading-none">{totalSubmissions.toLocaleString()}</div>
                    <div className="mt-1 text-xs sm:text-sm text-neutral-600">Total submissions</div>
                </div>
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-lg sm:text-xl font-semibold"><Flame className={`w-4 h-4 shrink-0 ${streakMetrics.currentStreak > 0 ? "text-orange-500 fill-orange-400" : "text-neutral-400"}`} /><span>{streakMetrics.currentStreak} {streakMetrics.currentStreak === 1 ? "day" : "days"}</span></div>
                    <div className="text-xs text-neutral-600 mt-1">Current streak</div>
                </div>
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-lg sm:text-xl font-semibold"><Trophy className="w-4 h-4 shrink-0 text-amber-500 fill-amber-300" /><span>{streakMetrics.maxStreak} {streakMetrics.maxStreak === 1 ? "day" : "days"}</span></div>
                    <div className="text-xs text-neutral-600 mt-1">Best streak</div>
                </div>
            </div>
            <div role="group" aria-label="Practice platforms" className="flex flex-wrap items-center gap-1.5 sm:gap-2 border-t border-black/15 pt-3">
                <button type="button" aria-pressed={selectedPortal === "all"} onClick={() => setSelectedPortal("all")}
                    className={`inline-flex items-center gap-1.5 min-h-11 px-2.5 sm:px-3 rounded-lg text-xs sm:text-sm font-semibold border transition-colors focus-visible:outline focus-visible:outline-2 ${selectedPortal === "all" ? "bg-black text-[#FFE566] border-black" : "border-transparent hover:border-black/30 hover:bg-[#FAF6EE]"}`}>
                    <Layers className="w-3.5 h-3.5 shrink-0" /> <span>All<span className="hidden sm:inline"> Platforms</span> ({connectedPlatformsList.length})</span>
                </button>
                {connectedPlatformsList.map(plat => (
                    <button key={plat.portal} type="button" aria-pressed={selectedPortal === plat.portal} onClick={() => setSelectedPortal(plat.portal)}
                        className={`inline-flex items-center gap-1.5 min-h-11 px-2 sm:px-3 rounded-lg text-xs sm:text-sm font-medium border transition-colors focus-visible:outline focus-visible:outline-2 ${selectedPortal === plat.portal ? "bg-black text-[#FFE566] border-black" : "border-transparent hover:border-black/30 hover:bg-[#FAF6EE]"}`}>
                        <span className="w-4 h-4 shrink-0">{getPortalIcon(plat.portal, "w-full h-full object-contain")}</span>
                        <span className="capitalize">{plat.portal}</span>
                        <span className="tabular-nums opacity-75">{Math.max(plat.submissions || 0, plat.solved || 0).toLocaleString()}</span>
                    </button>
                ))}
            </div>
            <InteractiveActivityHeatmap weeks={weeks} monthNames={monthNames} colors={activePalette.colors} activity="submissions" onHoverDay={setHoveredCell} observeResize={observeResize} />
            <div className="min-h-8 text-xs text-neutral-600 break-words">
                {hoveredCell ? <><span className="font-semibold text-black">{hoveredCell.displayDate}: {hoveredCell.count.toLocaleString()} {hoveredCell.count === 1 ? "submission" : "submissions"}</span>{hoveredCell.platforms.length > 0 && <> · <span className="capitalize">{hoveredCell.platforms.join(", ")}</span></>}</> : "Daily details: tap, hover or use arrow keys."}
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 border-t border-black/10 pt-3 text-xs text-neutral-600">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-orange-600" />{selectedPortal === "all" ? `${connectedPlatformsList.length} platform${connectedPlatformsList.length === 1 ? "" : "s"} synced` : `${selectedPortal} active`}</span>
                    {streakMetrics.isActiveToday ? <span className="text-orange-700">● Active today</span> : streakMetrics.canExtendToday ? <span className="text-amber-800">Extend today</span> : null}
                </div>
                <div className="flex items-center justify-center gap-2 shrink-0" aria-label="Contribution intensity, less to more">
                    <span>Less</span>{activePalette.legend.map((dotClass, idx) => <span key={idx} className={`w-3 h-3 rounded-full ${dotClass}`} />)}<span>More</span>
                </div>
            </div>
        </section>
    );
};

export const CodingSubmissionsTable: React.FC<CodingSubmissionsTableProps> = ({
    connectedPortals,
    username = "",
}) => {
    const syncingRef = useRef(false);
    const [syncing, setSyncing] = useState(false);

    const effectiveUser = (username || "").trim();
    const isDemo = isDemoProfileUsername(effectiveUser);
    const dispatch = useAppDispatch();
    const reduxRemoteData = useAppSelector((state) => (effectiveUser ? state.submissions.dataByUser[effectiveUser] : undefined));
    const reduxLoading = useAppSelector((state) => (effectiveUser ? Boolean(state.submissions.loadingByUser[effectiveUser]) : false));
    const syncError = useAppSelector(state => effectiveUser ? state.submissions.errorByUser[effectiveUser] : null);
    const user = useAppSelector((state) => state.user.user);

    const remoteData = isDemo ? demoUnifiedSubmissions : reduxRemoteData;
    const isLoading = isDemo ? false : reduxLoading;

    const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);

    useEffect(() => {
        if (remoteData?.cooldownExpiresAt) {
            const diff = Math.ceil((remoteData.cooldownExpiresAt - Date.now()) / 1000);
            setCooldownSeconds(diff > 0 ? diff : 0);
        } else if (remoteData?.cooldownRemaining) {
            setCooldownSeconds(remoteData.cooldownRemaining > 0 ? remoteData.cooldownRemaining : 0);
        } else {
            setCooldownSeconds(0);
        }
    }, [remoteData?.cooldownExpiresAt, remoteData?.cooldownRemaining]);

    useEffect(() => {
        if (cooldownSeconds <= 0) return;
        const timer = setInterval(() => {
            setCooldownSeconds((prev) => {
                if (prev <= 1) {
                    clearInterval(timer);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [cooldownSeconds]);

    const portalsFingerprint = useMemo(() => {
        if (!connectedPortals) return "";
        const map = new Map<string, string>();
        for (const [k, v] of Object.entries(connectedPortals)) {
            const lk = k.toLowerCase().trim();
            if (!CODING_PRACTICE_PLATFORMS.has(lk)) continue;
            const handle = (v?.username || v?.portal_username || "").trim().toLowerCase();
            if (handle) map.set(lk, handle);
        }
        return Array.from(map.entries())
            .map(([portal, handle]) => `${portal}:${handle}`)
            .sort()
            .join(",");
    }, [connectedPortals]);

    const prevFingerprintRef = React.useRef<string | null>(null);

    useEffect(() => {
        if (!effectiveUser || isDemo) return;

        if (prevFingerprintRef.current === null) {
            prevFingerprintRef.current = portalsFingerprint;
            dispatch(fetchUnifiedSubmissions({ username: effectiveUser, portals: connectedPortals }));
        } else if (prevFingerprintRef.current !== portalsFingerprint) {
            prevFingerprintRef.current = portalsFingerprint;
            dispatch(invalidateSubmissions(effectiveUser));
            dispatch(fetchUnifiedSubmissions({ username: effectiveUser, force: true, portals: connectedPortals }));
        }
    }, [effectiveUser, portalsFingerprint, connectedPortals, dispatch, isDemo]);

    const handleSyncClick = async () => {
        if (isDemo || cooldownSeconds > 0 || isLoading || syncingRef.current || !effectiveUser) return;
        syncingRef.current = true;
        setSyncing(true);
        try {
            await dispatch(fetchUnifiedSubmissions({ username: effectiveUser, force: true, portals: connectedPortals }));
        } finally {
            syncingRef.current = false;
            setSyncing(false);
        }
    };

    return (
        <CodingSubmissionsView
            connectedPortals={connectedPortals}
            remoteData={remoteData}
            isLoading={isLoading}
            isDemo={isDemo}
            syncing={syncing}
            syncError={syncError}
            cooldownSeconds={cooldownSeconds}
            onSyncClick={effectiveUser ? handleSyncClick : undefined}
            userPlatforms={user?.platforms}
        />
    );
};
