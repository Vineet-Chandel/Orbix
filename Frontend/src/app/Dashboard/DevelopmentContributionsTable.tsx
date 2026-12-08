import React, { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import {
    GitBranch,
    Flame,
    Calendar,
    Layers,
    CheckCircle2,
    ArrowRight,
    ExternalLink,
} from "lucide-react";
import { useAppDispatch, useAppSelector, fetchUnifiedDevelopment, clearDevelopmentCache, fetchDevelopmentAnalytics, type UnifiedDevelopmentData } from "../../store";
import { DevelopmentMetricCards } from "./DevelopmentAnalytics/DevelopmentMetricCards";
import { DevelopmentActivityCharts, DevelopmentActivityChartsView } from "./DevelopmentAnalytics/DevelopmentActivityCharts";
import type { DevelopmentAnalyticsData } from "../../store/developmentAnalyticsSlice";
import { getPortalIcon } from "../../utils/portalIcons";
import {
    aggregateClientDevelopmentContributions,
    buildWeeklySubmissionColumns,
    type DaySubmissionCell,
} from "../../utils/submissionsAggregator";
import { isDemoProfileUsername, demoDevelopmentData, demoDevelopmentAnalytics } from "../../data/demoProfileData";

import { InteractiveActivityHeatmap } from "../../components/charts/InteractiveActivityHeatmap";

const DEVELOPMENT_COLORS = ["#FAF6EE", "#a2ff86", "#4ade80", "#22c55e", "#115e24"] as const;

interface DevelopmentContributionsTableProps {
    connectedPortals: Record<string, any>;
    username?: string;
    managed?: boolean;
}

export interface DevelopmentContributionsViewProps {
    connectedPortals: Record<string, any>;
    remoteData?: UnifiedDevelopmentData | null;
    analyticsData?: DevelopmentAnalyticsData | null;
    isAnalyticsLoading?: boolean;
    rawGhHandle?: string;
    staticCharts?: boolean;
    observeResize?: boolean;
}

export const DevelopmentContributionsView: React.FC<DevelopmentContributionsViewProps> = ({
    connectedPortals,
    remoteData,
    analyticsData,
    isAnalyticsLoading = false,
    rawGhHandle = "",
    staticCharts = false,
    observeResize = true,
}) => {
    const [selectedPortal, setSelectedPortal] = useState<string>("all");
    const [hoveredCell, setHoveredCell] = useState<DaySubmissionCell | null>(null);
    const weeksCount = 52;
    const githubHandle = rawGhHandle.toLowerCase();

    // Compute fallback client development aggregation
    const clientAgg = useMemo(() => {
        return aggregateClientDevelopmentContributions(connectedPortals, weeksCount);
    }, [connectedPortals, weeksCount]);

    // Active combined data
    const totalContributions = remoteData ? (remoteData.totalContributions ?? remoteData.totalSubmissions) : clientAgg.totalSubmissions;
    const activeDays = remoteData ? remoteData.activeDays : clientAgg.activeDays;
    const dayStreak = remoteData ? remoteData.dayStreak : clientAgg.dayStreak;
    const platformBreakdown = remoteData && Object.keys(remoteData.platformBreakdown).length > 0
        ? remoteData.platformBreakdown
        : clientAgg.platformBreakdown;

    // Build weeks from dailyMerged if remoteData is available, filtered by selected portal
    const { weeks, monthNames } = useMemo(() => {
        const rawMap = remoteData?.dailyMerged || {};
        if (remoteData) {
            let filteredMap = rawMap;
            if (selectedPortal !== "all") {
                filteredMap = {};
                for (const [d, entry] of Object.entries(rawMap)) {
                    if (entry.platforms.includes(selectedPortal)) {
                        filteredMap[d] = entry;
                    }
                }
            }
            return buildWeeklySubmissionColumns(filteredMap, weeksCount);
        }
        return { weeks: clientAgg.weeks, monthNames: clientAgg.monthNames };
    }, [remoteData, selectedPortal, weeksCount, clientAgg]);

    // Series of platforms sorted strictly from largest number of contributions to lowest
    // ONLY display platforms where contributions can be extracted (count > 0)
    const connectedPlatformsList = useMemo(() => {
        return Object.values(platformBreakdown)
            .filter((p) => {
                const count = Math.max(p.submissions || 0, p.solved || 0);
                return count > 0 || p.portal === "github";
            })
            .sort((a, b) => {
                const countA = Math.max(a.submissions || 0, a.solved || 0);
                const countB = Math.max(b.submissions || 0, b.solved || 0);
                if (countB !== countA) return countB - countA;
                return a.portal.localeCompare(b.portal);
            });
    }, [platformBreakdown]);

    // Reset selected portal back to "all" if the currently selected portal is no longer in the list
    useEffect(() => {
        if (selectedPortal !== "all" && !connectedPlatformsList.some((p) => p.portal === selectedPortal)) {
            setSelectedPortal("all");
        }
    }, [selectedPortal, connectedPlatformsList]);

    const isGitHubConnected = useMemo(() => {
        return Boolean(githubHandle);
    }, [githubHandle]);

    if (!isGitHubConnected) {
        return (
            <div className="w-full rounded-2xl bg-white text-black p-4 sm:p-6 border-2 border-black shadow-[4px_4px_0px_#000] relative overflow-hidden select-none">
                <div className="relative z-10 flex flex-col items-center justify-center text-center max-w-lg mx-auto py-4 space-y-4">
                    <div className="w-16 h-16 rounded-2xl bg-[#FFE566] border-2 border-black flex items-center justify-center text-black shadow-[3px_3px_0px_#000]">
                        <GitBranch className="w-8 h-8 text-black" />
                    </div>

                    <div className="space-y-2">
                        <h3 className="text-2xl sm:text-3xl font-semibold text-black tracking-tight">
                            GitHub Profile Not Connected
                        </h3>
                        <p className="text-sm text-neutral-600 leading-relaxed max-w-md font-medium">
                            Connect your GitHub profile to automatically sync your repository contributions, commits, pull requests, issues, and live 365-day development heatmaps.
                        </p>
                    </div>

                    <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
                        <Link
                            to="/onboarding"
                            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-black hover:bg-neutral-800 text-[#a2ff86] font-black text-xs border-2 border-black shadow-[3px_3px_0px_#000] hover:translate-x-0.5 hover:-translate-y-0.5 transition-all cursor-pointer"
                        >
                            <span>Connect GitHub Platform</span>
                            <ArrowRight className="w-4 h-4" />
                        </Link>
                        <Link
                            to="/profile"
                            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#FAF6EE] hover:bg-white text-black font-black text-xs border-2 border-black shadow-[3px_3px_0px_#000] hover:translate-x-0.5 hover:-translate-y-0.5 transition-all cursor-pointer"
                        >
                            <span>Manage Profile</span>
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <section aria-label="Development Activity" className="w-full min-w-0 rounded-2xl bg-white text-black p-3.5 sm:p-6 lg:p-7 border-2 border-black shadow-[4px_4px_0px_#000]">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                    <GitBranch className="w-5 h-5 shrink-0" />
                    <div className="min-w-0">
                        <h3 className="text-lg sm:text-2xl font-semibold tracking-tight">Development Activity</h3>
                        <p className="hidden sm:block text-sm text-neutral-600 mt-1">Contributions across your connected GitHub profile.</p>
                    </div>
                </div>
                {rawGhHandle && <a href={`https://github.com/${rawGhHandle}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-xs font-medium hover:underline focus-visible:outline focus-visible:outline-2" title={rawGhHandle}><span className="truncate">@{rawGhHandle}</span><ExternalLink className="w-3.5 h-3.5 shrink-0" /></a>}
            </div>
            <div className="py-5 sm:py-6">
                <DevelopmentMetricCards data={analyticsData} isLoading={isAnalyticsLoading} totalContributionsFallback={totalContributions} />
            </div>
            <div role="group" aria-label="Development platforms" className="flex flex-wrap items-center gap-1.5 sm:gap-2 border-t border-black/15 pt-3">
                <button type="button" aria-pressed={selectedPortal === "all"} onClick={() => setSelectedPortal("all")} className={`inline-flex items-center gap-1.5 min-h-11 px-2.5 sm:px-3 rounded-lg text-xs sm:text-sm font-semibold border focus-visible:outline focus-visible:outline-2 ${selectedPortal === "all" ? "bg-black text-[#a2ff86] border-black" : "border-transparent hover:border-black/30 hover:bg-[#FAF6EE]"}`}><Layers className="w-3.5 h-3.5 shrink-0" />All<span className="hidden sm:inline"> platforms</span> ({connectedPlatformsList.length})</button>
                {connectedPlatformsList.map(plat => <button key={plat.portal} type="button" aria-pressed={selectedPortal === plat.portal} onClick={() => setSelectedPortal(plat.portal)} className={`inline-flex items-center gap-1.5 min-h-11 px-2 sm:px-3 rounded-lg text-xs sm:text-sm font-medium border focus-visible:outline focus-visible:outline-2 ${selectedPortal === plat.portal ? "bg-black text-[#a2ff86] border-black" : "border-transparent hover:border-black/30 hover:bg-[#FAF6EE]"}`}><span className="w-4 h-4 shrink-0">{getPortalIcon(plat.portal, "w-full h-full object-contain")}</span><span className="capitalize">{plat.portal}</span><span className="tabular-nums opacity-75">{Math.max(plat.submissions || 0, plat.solved || 0).toLocaleString()}</span></button>)}
            </div>
            <InteractiveActivityHeatmap weeks={weeks} monthNames={monthNames} colors={DEVELOPMENT_COLORS} activity="contributions" onHoverDay={setHoveredCell} observeResize={observeResize} />
            <div className="min-h-8 text-xs text-neutral-600 break-words">
                {hoveredCell ? <><span className="font-semibold text-black">{hoveredCell.displayDate}: {hoveredCell.count.toLocaleString()} {hoveredCell.count === 1 ? "contribution" : "contributions"}</span>{hoveredCell.platforms.length > 0 && <> · <span className="capitalize">{hoveredCell.platforms.join(", ")}</span></>}</> : "Daily details: tap, hover or use arrow keys."}
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 border-t border-black/10 pt-3 text-xs text-neutral-600">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1"><Flame className="w-3.5 h-3.5" />{dayStreak} day streak</span>
                    <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" />{activeDays} active days</span>
                    <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />{connectedPlatformsList.length} platform{connectedPlatformsList.length === 1 ? "" : "s"}</span>
                </div>
                <div className="flex items-center justify-center gap-2 shrink-0" aria-label="Contribution intensity, less to more"><span>Less</span>{DEVELOPMENT_COLORS.map(color => <span key={color} className="w-3 h-3 rounded-full border border-black/40" style={{ backgroundColor: color }} />)}<span>More</span></div>
            </div>
            <div className="pt-5 mt-5 border-t border-black/15">
                {staticCharts ? (
                    <DevelopmentActivityChartsView
                        dailyMerged={remoteData?.dailyMerged || clientAgg.dailyMerged}
                        serverCharts={remoteData?.charts || clientAgg.charts}
                        totalContributions={totalContributions}
                        analyticsData={analyticsData}
                    />
                ) : (
                    <DevelopmentActivityCharts
                        dailyMerged={remoteData?.dailyMerged || clientAgg.dailyMerged}
                        serverCharts={remoteData?.charts || clientAgg.charts}
                        totalContributions={totalContributions}
                        githubHandle={rawGhHandle}
                    />
                )}
            </div>
        </section>
    );
};

export const DevelopmentContributionsTable: React.FC<DevelopmentContributionsTableProps> = ({
    connectedPortals,
    managed = false,
    username = "",
}) => {
    const effectiveUser = (username || "").trim();
    const isDemo = isDemoProfileUsername(effectiveUser);
    const dispatch = useAppDispatch();

    const reduxRemoteData = useAppSelector((state) => state.development.dataByUser[effectiveUser]);
    const remoteData = isDemo ? demoDevelopmentData : reduxRemoteData;
    const user = useAppSelector((state) => state.user.user);

    const gh = connectedPortals?.github || connectedPortals?.["GitHub"] || connectedPortals?.["Github"];
    const rawGhHandle = useMemo(() => {
        if (typeof gh === "object" && gh) {
            const h = (gh.username || gh.portal_username || gh.handle || "").trim();
            if (h) return h.replace(/^https?:\/\/(www\.)?github\.com\//i, "").split("/")[0];
        }
        if (typeof gh === "string" && gh.trim()) {
            return gh.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "").split("/")[0];
        }
        if (user?.platforms && Array.isArray(user.platforms)) {
            const ghPlatform = user.platforms.find(
                (p: any) => (p.portal || "").toLowerCase() === "github"
            );
            if (ghPlatform) {
                const h = (ghPlatform.portalUsername || ghPlatform.portal_username || ghPlatform.username || "").trim();
                if (h) return h.replace(/^https?:\/\/(www\.)?github\.com\//i, "").split("/")[0];
            }
        }
        if (user?.github) {
            return user.github.trim();
        }
        return "";
    }, [gh, user?.platforms, user?.github]);
    const githubHandle = rawGhHandle.toLowerCase();

    const reduxAnalyticsData = useAppSelector((state) => state.developmentAnalytics.dataByUser[effectiveUser]);
    const reduxAnalyticsLoading = useAppSelector(
        (state) => (state.developmentAnalytics.loadingByUser[effectiveUser] && !state.developmentAnalytics.dataByUser[effectiveUser]) || false
    );
    const analyticsError = useAppSelector(state => state.developmentAnalytics.errorByUser[effectiveUser]);
    const analyticsData = isDemo ? demoDevelopmentAnalytics : reduxAnalyticsData;
    const isAnalyticsLoading = isDemo ? false : reduxAnalyticsLoading;

    const prevGhRef = React.useRef<string | null>(null);

    useEffect(() => {
        if (managed || !effectiveUser || isDemo) return;
        if (prevGhRef.current === null) {
            prevGhRef.current = githubHandle;
            dispatch(fetchUnifiedDevelopment({ username: effectiveUser, portals: connectedPortals }));
        } else if (prevGhRef.current !== githubHandle) {
            prevGhRef.current = githubHandle;
            dispatch(clearDevelopmentCache(effectiveUser));
            dispatch(fetchUnifiedDevelopment({ username: effectiveUser, force: true, portals: connectedPortals }));
        }
    }, [effectiveUser, githubHandle, connectedPortals, dispatch, isDemo, managed]);

    useEffect(() => {
        if (managed || !effectiveUser || isDemo) return;
        if (githubHandle && !analyticsData && !isAnalyticsLoading && !analyticsError) {
            dispatch(
                fetchDevelopmentAnalytics({
                    username: effectiveUser,
                    githubHandle: rawGhHandle || effectiveUser,
                    portals: connectedPortals,
                })
            );
        }
    }, [effectiveUser, rawGhHandle, connectedPortals, analyticsData, isAnalyticsLoading, analyticsError, githubHandle, dispatch, isDemo, managed]);

    return (
        <DevelopmentContributionsView
            connectedPortals={connectedPortals}
            remoteData={remoteData}
            analyticsData={analyticsData}
            isAnalyticsLoading={isAnalyticsLoading}
            rawGhHandle={rawGhHandle}
            staticCharts={isDemo || managed}
        />
    );
};
