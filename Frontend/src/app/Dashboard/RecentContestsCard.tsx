import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronDown, Trophy } from "lucide-react";
import { useAppSelector, type UnifiedContestData, type UnifiedRecentContestItem } from "../../store";
import { getPortalIcon } from "../../utils/portalIcons";
import {
    formatRecentContestDate,
    getPortalDisplayName,
    getSafeContestUrl,
    normalizeContestTimestampMs,
} from "./recentContestsUtils";

interface RecentContestsCardProps {
    connectedPortals?: Record<string, unknown>;
    username?: string;
    embedded?: boolean;
}

export interface RecentContestsCardViewProps {
    remoteData?: UnifiedContestData | null;
    isLoading?: boolean;
    embedded?: boolean;
}

const INITIAL_LIMIT = 6;

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface ContestRowProps {
    contest: UnifiedRecentContestItem;
}

const ContestRow: React.FC<ContestRowProps> = ({ contest }) => {
    const delta = contest.ratingChange;
    const isPositive = delta !== null && delta !== undefined && delta > 0;
    const isNegative = delta !== null && delta !== undefined && delta < 0;
    const isZero = delta === 0;
    const isUnrated = delta === null || delta === undefined;

    const formattedDate = formatRecentContestDate(contest.date, contest.timestamp);
    const hasRank = contest.rank !== null && contest.rank !== undefined;
    const safeUrl = getSafeContestUrl(contest.contestUrl);
    const portalDisplayName = getPortalDisplayName(contest.portal, contest.portalName);

    const badgeVariantClass = isPositive
        ? "bg-[#86EFAC] text-black border-black shadow-[2px_2px_0px_#000]"
        : isNegative
        ? "bg-[#FECDD3] text-black border-black shadow-[2px_2px_0px_#000]"
        : isZero
        ? "bg-[#FAF6EE] text-black border-black shadow-[2px_2px_0px_#000]"
        : "bg-neutral-100 text-neutral-500 border-black/25 shadow-none";

    const rowContent = (
        <>
            {/* Left Zone: Platform Logo */}
            <div
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl border-2 border-black bg-white flex items-center justify-center shadow-[2px_2px_0px_#000] shrink-0 transition-transform duration-200 group-hover:scale-105 group-focus-visible:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100 motion-reduce:group-focus-visible:scale-100"
                aria-hidden="true"
            >
                {getPortalIcon(contest.portal, "w-5 h-5 object-contain")}
            </div>

            {/* Center Zone: Contest Name & Metadata */}
            <div className="min-w-0 flex-1">
                <h4 className="font-bold text-sm sm:text-base text-neutral-950 truncate group-hover:underline group-focus-visible:underline decoration-2 underline-offset-2">
                    {contest.contestName}
                </h4>
                <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-0.5 text-xs text-neutral-500">
                    {formattedDate && <span className="whitespace-nowrap">{formattedDate}</span>}
                    {hasRank && (
                        <>
                            {formattedDate && <span aria-hidden="true">•</span>}
                            <span className="tabular-nums font-semibold text-neutral-700 whitespace-nowrap">
                                Rank #{contest.rank!.toLocaleString()}
                            </span>
                        </>
                    )}
                    {contest.division && (
                        <>
                            {(formattedDate || hasRank) && <span aria-hidden="true">•</span>}
                            <span className="truncate text-neutral-600">{contest.division}</span>
                        </>
                    )}
                </div>
            </div>

            {/* Right Zone: Rating Delta Badge */}
            <div className="shrink-0">
                <span
                    className={`inline-flex items-center justify-center min-w-[60px] text-center font-mono tabular-nums text-xs sm:text-sm font-bold px-2.5 py-1 rounded-lg border-2 ${badgeVariantClass}`}
                >
                    {isPositive && `+${delta}`}
                    {isNegative && `${delta}`}
                    {isZero && "0"}
                    {isUnrated && (
                        <>
                            <span className="sr-only">Unrated</span>
                            <span aria-hidden="true">—</span>
                        </>
                    )}
                </span>
            </div>

            {safeUrl && (
                <span className="sr-only"> — View on {portalDisplayName} (opens in new tab)</span>
            )}
        </>
    );

    const baseRowClass =
        "group flex items-center justify-between gap-3 sm:gap-4 p-3 sm:p-4 rounded-2xl bg-white border-[1.5px] border-black/15 transition-all duration-200 ease-out";

    if (safeUrl) {
        return (
            <li>
                <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${baseRowClass} cursor-pointer hover:border-black hover:bg-[#FAF8F5] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_#000] focus-visible:border-black focus-visible:bg-[#FAF8F5] focus-visible:-translate-y-0.5 focus-visible:shadow-[3px_3px_0px_#000] focus-visible:outline focus-visible:outline-2 focus-visible:outline-black focus-visible:outline-offset-2 active:translate-y-0 active:shadow-[1px_1px_0px_#000] motion-reduce:hover:translate-y-0 motion-reduce:focus-visible:translate-y-0 motion-reduce:active:translate-y-0`}
                >
                    {rowContent}
                </a>
            </li>
        );
    }

    return (
        <li>
            <div className={baseRowClass}>{rowContent}</div>
        </li>
    );
};

export const RecentContestsCardView: React.FC<RecentContestsCardViewProps> = ({
    remoteData,
    isLoading = false,
    embedded = false,
}) => {
    const [isExpanded, setIsExpanded] = useState<boolean>(false);
    const [selectedPortal, setSelectedPortal] = useState<string>("all");

    const instanceId = useId();
    const listId = `${instanceId}-list`;
    const listContainerRef = useRef<HTMLDivElement>(null);
    const pendingPrevHeightRef = useRef<number | null>(null);
    const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

    // Unified chronological list of all contests participated in across platforms
    const allContests: UnifiedRecentContestItem[] = useMemo(() => {
        if (remoteData?.recentContests && remoteData.recentContests.length > 0) {
            return [...remoteData.recentContests].sort(
                (a, b) => normalizeContestTimestampMs(b.timestamp, b.date) - normalizeContestTimestampMs(a.timestamp, a.date)
            );
        }

        // Fallback: derive from platforms history if recentContests is not yet populated
        const list: UnifiedRecentContestItem[] = [];
        for (const p of remoteData?.platforms || []) {
            if (!p.connected || !p.history) continue;
            for (const h of p.history) {
                list.push({
                    portal: p.portal,
                    portalName: p.portalName,
                    contestId: String(h.contestId),
                    contestName: h.contestName,
                    contestUrl: p.exploreContestsUrl || p.profileUrl || `https://${p.portal}.com`,
                    date: h.date,
                    timestamp: h.timestamp,
                    rank: h.rank ?? null,
                    rating: h.rating,
                    ratingBefore: h.ratingBefore ?? null,
                    ratingChange: h.ratingChange ?? null,
                    division: h.division ?? null,
                    problemsSolved: h.problemsSolved ?? null,
                    totalProblems: h.totalProblems ?? null,
                });
            }
        }
        list.sort(
            (a, b) => normalizeContestTimestampMs(b.timestamp, b.date) - normalizeContestTimestampMs(a.timestamp, a.date)
        );
        return list;
    }, [remoteData]);

    // Unique participating platforms with proper display names and counts
    const platformsList = useMemo(() => {
        const map = new Map<string, { key: string; label: string; count: number }>();
        for (const c of allContests) {
            const key = c.portal.toLowerCase().trim();
            if (!key) continue;
            const existing = map.get(key);
            if (existing) {
                existing.count += 1;
            } else {
                map.set(key, {
                    key,
                    label: getPortalDisplayName(key, c.portalName),
                    count: 1,
                });
            }
        }
        return Array.from(map.values());
    }, [allContests]);

    // Guard against selected platform disappearing when remote data updates
    const activePortal = useMemo(() => {
        if (selectedPortal === "all") return "all";
        return platformsList.some((p) => p.key === selectedPortal) ? selectedPortal : "all";
    }, [selectedPortal, platformsList]);

    const filteredContests = useMemo(() => {
        if (activePortal === "all") return allContests;
        return allContests.filter((c) => c.portal.toLowerCase().trim() === activePortal);
    }, [allContests, activePortal]);

    const initialContests = useMemo(
        () => filteredContests.slice(0, INITIAL_LIMIT),
        [filteredContests]
    );
    const extraContests = useMemo(
        () => filteredContests.slice(INITIAL_LIMIT),
        [filteredContests]
    );

    const handleSelectPortal = useCallback(
        (portalKey: string) => {
            if (portalKey === activePortal) return;

            if (
                typeof window !== "undefined" &&
                !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches &&
                listContainerRef.current
            ) {
                pendingPrevHeightRef.current = listContainerRef.current.getBoundingClientRect().height;
            } else {
                pendingPrevHeightRef.current = null;
            }

            setSelectedPortal(portalKey);
            setIsExpanded(false);

            const targetBtn = tabRefs.current[portalKey];
            if (targetBtn && typeof targetBtn.scrollIntoView === "function") {
                const prefersReduced =
                    typeof window !== "undefined" &&
                    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
                targetBtn.scrollIntoView({
                    behavior: prefersReduced ? "auto" : "smooth",
                    block: "nearest",
                    inline: "nearest",
                });
            }
        },
        [activePortal]
    );

    const handleTabKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLDivElement>) => {
            const tabOrder = ["all", ...platformsList.map((p) => p.key)];
            const currentIndex = tabOrder.indexOf(activePortal);
            if (currentIndex === -1) return;

            let nextIndex: number | null = null;
            if (e.key === "ArrowRight") {
                nextIndex = (currentIndex + 1) % tabOrder.length;
            } else if (e.key === "ArrowLeft") {
                nextIndex = (currentIndex - 1 + tabOrder.length) % tabOrder.length;
            } else if (e.key === "Home") {
                nextIndex = 0;
            } else if (e.key === "End") {
                nextIndex = tabOrder.length - 1;
            }

            if (nextIndex === null) return;
            e.preventDefault();

            const nextKey = tabOrder[nextIndex];
            if (!nextKey) return;
            handleSelectPortal(nextKey);
            tabRefs.current[nextKey]?.focus();
        },
        [activePortal, platformsList, handleSelectPortal]
    );

    // Smoothly transition list container height across filter tab changes without layout snapping
    useIsomorphicLayoutEffect(() => {
        const el = listContainerRef.current;
        const prevHeight = pendingPrevHeightRef.current;
        pendingPrevHeightRef.current = null;
        if (!el || prevHeight === null || prevHeight <= 0) return;

        el.style.transition = "none";
        el.style.height = "auto";
        el.style.overflow = "";
        const nextHeight = el.getBoundingClientRect().height;

        if (nextHeight <= 0 || Math.abs(prevHeight - nextHeight) < 2) {
            el.style.transition = "";
            el.style.height = "";
            return;
        }

        el.style.height = `${prevHeight}px`;
        el.style.overflow = "hidden";
        void el.offsetHeight;

        el.style.transition = "height 220ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.height = `${nextHeight}px`;

        let cleaned = false;
        const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            el.style.height = "";
            el.style.overflow = "";
            el.style.transition = "";
        };

        const handleTransitionEnd = (event: TransitionEvent) => {
            if (event.target === el && event.propertyName === "height") {
                cleanup();
            }
        };

        el.addEventListener("transitionend", handleTransitionEnd);
        const timer = window.setTimeout(cleanup, 260);
        return () => {
            el.removeEventListener("transitionend", handleTransitionEnd);
            window.clearTimeout(timer);
        };
    }, [activePortal]);

    const showFilterTabs = platformsList.length > 1;
    const totalBadgeLabel = allContests.length > 0 ? `${allContests.length} total` : "0 recorded";

    return (
        <section
            aria-labelledby={`${instanceId}-title`}
            className={
                embedded
                    ? "w-full min-w-0 text-neutral-900 select-none flex flex-col justify-between"
                    : "w-full min-w-0 rounded-2xl bg-white text-neutral-900 p-4 sm:p-6 lg:p-7 border-2 border-black shadow-[4px_4px_0px_#000] relative overflow-hidden select-none flex flex-col justify-between"
            }
        >
            <div className="min-w-0">
                {/* 1. Header Row */}
                <div className="flex items-center justify-between gap-3 pb-3.5 border-b-2 border-black/15 relative z-10">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                            className="w-10 h-10 shrink-0 rounded-xl bg-[#FAF6EE] border-2 border-black flex items-center justify-center text-black shadow-[2px_2px_0px_#000]"
                            aria-hidden="true"
                        >
                            <Calendar className="w-5 h-5 text-black shrink-0" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <h3
                                id={`${instanceId}-title`}
                                className="text-lg sm:text-xl font-semibold text-black tracking-tight"
                            >
                                Recent contests
                            </h3>
                            <p className="text-xs sm:text-sm text-neutral-600 font-bold leading-snug mt-0.5">
                                Unified chronological contest participation and rating changes
                            </p>
                        </div>
                    </div>

                    <span className="bg-[#FDE047] border-2 border-black shadow-[2px_2px_0px_#000] px-3.5 py-1 rounded-full text-xs font-bold text-black whitespace-nowrap shrink-0 tabular-nums">
                        {totalBadgeLabel}
                    </span>
                </div>

                {/* 2. Responsive Single-Row Platform Filter Strip */}
                {showFilterTabs && (
                    <div
                        role="tablist"
                        aria-label="Filter contests by platform"
                        onKeyDown={handleTabKeyDown}
                        className="overflow-x-auto no-scrollbar flex items-center gap-2 py-3 px-1 -mx-1 scroll-px-3 border-b-2 border-black/15 relative z-10"
                    >
                        <button
                            ref={(el) => {
                                tabRefs.current["all"] = el;
                            }}
                            id={`${instanceId}-tab-all`}
                            type="button"
                            role="tab"
                            aria-selected={activePortal === "all"}
                            tabIndex={activePortal === "all" ? 0 : -1}
                            onClick={() => handleSelectPortal("all")}
                            className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border-2 border-black text-xs font-semibold transition-all duration-150 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-black focus-visible:outline-offset-1 ${
                                activePortal === "all"
                                    ? "bg-black text-white shadow-[2px_2px_0px_rgba(0,0,0,0.3)]"
                                    : "bg-white text-black hover:bg-neutral-100"
                            }`}
                        >
                            <span>All</span>
                            <span
                                className={`font-mono tabular-nums text-[11px] ${
                                    activePortal === "all" ? "text-neutral-300" : "text-neutral-500"
                                }`}
                            >
                                ({allContests.length})
                            </span>
                        </button>

                        {platformsList.map((platform) => {
                            const isActive = activePortal === platform.key;
                            return (
                                <button
                                    key={platform.key}
                                    ref={(el) => {
                                        tabRefs.current[platform.key] = el;
                                    }}
                                    id={`${instanceId}-tab-${platform.key}`}
                                    type="button"
                                    role="tab"
                                    aria-selected={isActive}
                                    tabIndex={isActive ? 0 : -1}
                                    onClick={() => handleSelectPortal(platform.key)}
                                    className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border-2 border-black text-xs font-semibold transition-all duration-150 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-black focus-visible:outline-offset-1 ${
                                        isActive
                                            ? "bg-black text-white shadow-[2px_2px_0px_rgba(0,0,0,0.3)]"
                                            : "bg-white text-black hover:bg-neutral-100"
                                    }`}
                                >
                                    <span
                                        className="w-3.5 h-3.5 flex items-center justify-center shrink-0"
                                        aria-hidden="true"
                                    >
                                        {getPortalIcon(platform.key, "w-full h-full object-contain")}
                                    </span>
                                    <span>{platform.label}</span>
                                    <span
                                        className={`font-mono tabular-nums text-[11px] ${
                                            isActive ? "text-neutral-300" : "text-neutral-500"
                                        }`}
                                    >
                                        ({platform.count})
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* 3. Content Area */}
                <div
                    ref={listContainerRef}
                    role={showFilterTabs ? "tabpanel" : undefined}
                    aria-labelledby={showFilterTabs ? `${instanceId}-tab-${activePortal}` : undefined}
                    className="pt-3.5 pb-1 px-1 -mx-1 relative z-10"
                >
                    {isLoading && allContests.length === 0 ? (
                        <div className="space-y-2.5" role="status" aria-label="Loading recent contests">
                            {Array.from({ length: INITIAL_LIMIT }).map((_, idx) => (
                                <div
                                    key={idx}
                                    className="flex items-center justify-between gap-3 sm:gap-4 p-3 sm:p-4 rounded-2xl bg-white border-[1.5px] border-black/15 animate-pulse motion-reduce:animate-none"
                                >
                                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-neutral-200/80 border-2 border-black/10 shrink-0" />
                                    <div className="min-w-0 flex-1 space-y-2">
                                        <div className="h-4 w-3/5 max-w-[240px] bg-neutral-200/80 rounded-full" />
                                        <div className="h-3 w-36 bg-neutral-200/70 rounded-full" />
                                    </div>
                                    <div className="w-[60px] h-7 bg-neutral-200/80 rounded-lg border-2 border-black/10 shrink-0" />
                                </div>
                            ))}
                        </div>
                    ) : filteredContests.length === 0 ? (
                        <div className="py-10 sm:py-12 text-center max-w-xs mx-auto space-y-3">
                            <div
                                className="w-12 h-12 rounded-2xl bg-[#FAF6EE] border-2 border-black flex items-center justify-center mx-auto text-black shadow-[2px_2px_0px_#000]"
                                aria-hidden="true"
                            >
                                <Trophy className="w-6 h-6 text-black" />
                            </div>
                            <h4 className="text-base font-semibold text-black">No contest history yet</h4>
                            <p className="text-sm text-neutral-600 font-medium leading-relaxed">
                                Participate in a contest on a supported platform (Codeforces, LeetCode, CodeChef, AtCoder) to build your contest history.
                            </p>
                            {activePortal !== "all" && allContests.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => handleSelectPortal("all")}
                                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border-2 border-black bg-white text-xs font-bold text-black shadow-[2px_2px_0px_#000] hover:bg-black hover:text-white transition-all duration-150 cursor-pointer"
                                >
                                    Show all contests
                                </button>
                            )}
                        </div>
                    ) : (
                        <div key={activePortal} className="recent-contests-enter">
                            <ul id={listId} className="space-y-2.5">
                                {initialContests.map((contest, index) => (
                                    <ContestRow
                                        key={`${contest.portal}-${contest.contestId}-${contest.timestamp}-${index}`}
                                        contest={contest}
                                    />
                                ))}
                            </ul>

                            {extraContests.length > 0 && (
                                <div
                                    className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
                                        isExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                                    }`}
                                    aria-hidden={!isExpanded}
                                    inert={!isExpanded}
                                >
                                    <div className="overflow-hidden px-1 -mx-1">
                                        <ul className="space-y-2.5 pt-2.5 pb-1">
                                            {extraContests.map((contest, index) => (
                                                <ContestRow
                                                    key={`${contest.portal}-${contest.contestId}-${contest.timestamp}-${INITIAL_LIMIT + index}`}
                                                    contest={contest}
                                                />
                                            ))}
                                        </ul>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* 5. Footer Toggle Button */}
            {extraContests.length > 0 && (
                <div className="pt-4 mt-2 border-t-2 border-black/15 text-center relative z-10">
                    <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={listId}
                        onClick={() => setIsExpanded((prev) => !prev)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border-2 border-black bg-white text-black text-xs sm:text-sm font-bold shadow-[3px_3px_0px_#000] hover:bg-black hover:text-white active:translate-y-0.5 active:shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-black focus-visible:outline-offset-2 motion-reduce:active:translate-y-0 transition-all duration-150 cursor-pointer"
                    >
                        <span>
                            {isExpanded
                                ? `Show latest ${INITIAL_LIMIT} contests`
                                : `View all ${filteredContests.length} contests`}
                        </span>
                        <ChevronDown
                            className={`w-4 h-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                                isExpanded ? "rotate-180" : ""
                            }`}
                            aria-hidden="true"
                        />
                    </button>
                </div>
            )}
        </section>
    );
};

export const RecentContestsCard: React.FC<RecentContestsCardProps> = ({
    username,
    embedded = false,
}) => {
    const authUser = useAppSelector((state) => state.user.user);
    const effectiveUser = (username || authUser?.username || "").trim();
    const remoteData = useAppSelector((state) => (effectiveUser ? state.contests.dataByUser[effectiveUser] : undefined));
    const isLoading = useAppSelector((state) =>
        effectiveUser ? (state.contests.loadingByUser[effectiveUser] && !state.contests.dataByUser[effectiveUser]) || false : false
    );

    return <RecentContestsCardView remoteData={remoteData} isLoading={isLoading} embedded={embedded} />;
};

export default RecentContestsCard;
