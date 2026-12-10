import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
    ChevronLeft,
    ChevronRight,
    GraduationCap,
    MapPin,
} from "lucide-react";
import { ConnectButton } from "../../components/buttons";
import { DeveloperIdentityHeader } from "./DeveloperIdentityHeader";
import { exploreCardClass, exploreCardFooterClass } from "./exploreCardStyles";
import { ExploreScoreTag } from "./ExploreScoreTag";
import { resolveExploreLeaderboardRank } from "./exploreRank";
import { DeveloperCardProfileButton } from "./DeveloperCardProfileButton";
import { useAppSelector } from "../../store";
import { DEFAULT_AVATAR_URL } from "../../utils/avatarConstants";
import { getPlatformIcon } from "../../utils/platformLinks";
import { fetchExploreProfiles, type ExploreDeveloper } from "../../utils/profileApi";

interface RecentDevelopersCarouselProps {
    currentUsername: string;
    onSelectCandidate: (username: string) => void;
    onConnect: (candidate: ExploreDeveloper) => Promise<boolean>;
    connectingIds: ReadonlySet<string>;
    renderCardActionMenu: (
        menuKey: string,
        target: {
            userId: string;
            username: string;
            displayName: string;
            avatarUrl?: string | null;
            headline?: string | null;
        }
    ) => React.ReactNode;
    fallbackDevelopers?: ExploreDeveloper[];
    actionMenuOpen?: boolean;
}

export const RecentDevelopersCarousel: React.FC<RecentDevelopersCarouselProps> = ({
    currentUsername,
    onSelectCandidate,
    onConnect,
    connectingIds,
    renderCardActionMenu,
    fallbackDevelopers = [],
    actionMenuOpen = false,
}) => {
    // Use only real developers already returned by Explore.
    const initialCandidates = useMemo(() => {
        return fallbackDevelopers
            .filter((d) => d.username.toLowerCase() !== currentUsername.toLowerCase())
            .slice(0, 10);
    }, [fallbackDevelopers, currentUsername]);

    const [recent, setRecent] = useState<{ currentUsername: string; developers: ExploreDeveloper[] }>();
    const developers = recent?.currentUsername === currentUsername ? recent.developers : initialCandidates;
    const [currentIndex, setCurrentIndex] = useState<number>(0);
    const [isPaused, setIsPaused] = useState<boolean>(false);
    const [requestedUsernames, setRequestedUsernames] = useState<Set<string>>(new Set());
    const globalLeaderboardCache = useAppSelector((state) => state.leaderboard.globalCache);

    // Measure the carousel itself, including space reserved for its navigation.
    const carouselRef = useRef<HTMLElement>(null);
    const previousWide = useRef(false);
    const [isDesktop, setIsDesktop] = useState(false);
    useEffect(() => {
        const element = carouselRef.current;
        if (!element) return;
        const observer = new ResizeObserver(() => {
            const wide = element.clientWidth >= 800;
            if (wide === previousWide.current) return;
            previousWide.current = wide;
            setIsDesktop(wide);
            setCurrentIndex(prev => wide ? Math.floor(prev / 2) : Math.min(prev * 2, Math.max(0, developers.length - 1)));
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [developers.length]);
    const cardsPerPage = isDesktop ? 2 : 1;
    const totalPages = Math.max(1, Math.ceil(developers.length / cardsPerPage));
    const activeIndex = Math.min(currentIndex, totalPages - 1);

    // Fetch up to 10 recent developers excluding current candidate and authenticated user
    useEffect(() => {
        let isMounted = true;
        const controller = new AbortController();
        async function loadRecent() {
            try {
                const res = await fetchExploreProfiles({
                    sortBy: "recent",
                    limit: 10,
                    excludeUsername: currentUsername,
                }, controller.signal);
                if (isMounted && res.success && Array.isArray(res.users)) {
                    setRecent({ currentUsername, developers: res.users });
                    setCurrentIndex(0);
                }
            } catch (err) {
                if (!controller.signal.aborted) console.error("Failed to fetch recent active developers:", err);
            }
        }
        loadRecent();
        return () => {
            isMounted = false;
            controller.abort();
        };
    }, [currentUsername]);

    const handleNext = useCallback(() => {
        if (totalPages <= 1) return;
        setCurrentIndex((prev) => (prev + 1) % totalPages);
    }, [totalPages]);

    const handlePrev = useCallback(() => {
        if (totalPages <= 1) return;
        setCurrentIndex((prev) => (prev - 1 + totalPages) % totalPages);
    }, [totalPages]);

    // 4-second auto-advancing carousel
    useEffect(() => {
        if (isPaused || actionMenuOpen || totalPages <= 1) return;

        const interval = setInterval(() => {
            handleNext();
        }, 4000);

        return () => clearInterval(interval);
    }, [isPaused, actionMenuOpen, totalPages, handleNext]);

    // Mobile touch gestures: tap pauses, swipe left/right navigates
    const touchStartX = useRef<number | null>(null);

    const handleTouchStart = (e: React.TouchEvent) => {
        setIsPaused(true);
        touchStartX.current = e.touches[0].clientX;
    };

    const handleTouchEnd = (e: React.TouchEvent) => {
        setIsPaused(false);
        if (touchStartX.current === null) return;
        const diff = touchStartX.current - e.changedTouches[0].clientX;
        const SWIPE_THRESHOLD = 45;
        if (diff > SWIPE_THRESHOLD) {
            handleNext();
        } else if (diff < -SWIPE_THRESHOLD) {
            handlePrev();
        }
        touchStartX.current = null;
    };

    const handleLocalConnect = async (candidate: ExploreDeveloper) => {
        if (await onConnect(candidate)) {
            setRequestedUsernames(prev => new Set(prev).add(candidate.username));
        }
    };

    if (developers.length === 0) {
        return null;
    }

    // Visible cards: exactly 1 on mobile, 2 confronting cards on desktop
    const startIndex = activeIndex * cardsPerPage;
    const currentCards = developers.slice(startIndex, startIndex + cardsPerPage);

    return (
        <section
            ref={carouselRef}
            aria-label="Recently Active Developers Carousel"
            className="space-y-3.5 sm:space-y-4 transition-all"
            onMouseEnter={() => setIsPaused(true)}
            onMouseLeave={() => setIsPaused(false)}
            onFocus={() => setIsPaused(true)}
            onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setIsPaused(false); }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
        >
            {/* Carousel Body: Flanked by Side Buttons on Desktop, Full-Width on Mobile */}
            <div className="relative flex items-center gap-2 sm:gap-4 min-w-0">
                {/* Left Moving Button (Desktop md+ only; hidden on mobile to give card 100% width) */}
                <button
                    type="button"
                    onClick={handlePrev}
                    disabled={totalPages <= 1}
                    className={`${isDesktop ? "flex" : "hidden"} shrink-0 p-2 sm:p-3 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] hover:bg-[#FFE566] hover:shadow-[4px_4px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] cursor-pointer transition-all disabled:opacity-30 disabled:cursor-not-allowed z-10 items-center justify-center`}
                    title="Previous Developers"
                    aria-label="Previous Developers"
                >
                    <ChevronLeft className="w-5 h-5 stroke-[3] text-black" />
                </button>

                {/* Cards Container: 1 full-width card on mobile (< md), 2 confronting cards on desktop (md+) */}
                <div className={`flex-1 grid ${isDesktop ? "grid-cols-2" : "grid-cols-1"} gap-4 min-w-0`}>
                    {currentCards.map((candidate) => {
                        const avatar =
                            candidate.photoUrl && candidate.photoUrl !== DEFAULT_AVATAR_URL
                                ? candidate.photoUrl
                                : candidate.avatarUrl || candidate.photoUrl || DEFAULT_AVATAR_URL;

                        const isConnecting = connectingIds.has(candidate.id || candidate.username);
                        const justRequested = requestedUsernames.has(candidate.username);
                        const isRequested = justRequested || candidate.relationshipState === "outgoing_pending";
                        const leaderboardRank = resolveExploreLeaderboardRank(candidate, globalLeaderboardCache);

                        return (
                            <article
                                key={candidate.id || candidate.username}
                                className={`${exploreCardClass} group animate-in fade-in duration-300 w-full`}
                            >
                                <DeveloperCardProfileButton candidate={candidate} onSelect={onSelectCandidate} />
                                <div className="explore-card-body space-y-3.5 sm:space-y-4">
                                    <DeveloperIdentityHeader candidate={candidate} avatar={avatar} rank={leaderboardRank} menu={renderCardActionMenu(`recent-${candidate.id || candidate.username}`, {
                                        userId: candidate.id || candidate.username,
                                        username: candidate.username,
                                        displayName: candidate.displayName,
                                        avatarUrl: candidate.avatarUrl || candidate.photoUrl || null,
                                        headline: candidate.headline || null,
                                    })} />

                                    {/* Headline */}
                                    {candidate.headline ? (
                                        <p className="text-xs font-bold text-neutral-800 line-clamp-2 leading-relaxed break-words">
                                            {candidate.headline}
                                        </p>
                                    ) : (
                                        <p className="text-xs font-medium text-neutral-500 italic">
                                            Verified Orbix Engineer
                                        </p>
                                    )}

                                    {/* Meta: College & Location */}
                                    <div className="space-y-1 text-[11px] font-bold text-neutral-600">
                                        {candidate.college && (
                                            <div className="flex items-start gap-1.5 min-w-0">
                                                <GraduationCap className="w-3.5 h-3.5 text-black shrink-0" />
                                                <span className="min-w-0 [overflow-wrap:anywhere]">{candidate.college}</span>
                                            </div>
                                        )}
                                        {candidate.location && (
                                            <div className="flex items-start gap-1.5 min-w-0">
                                                <MapPin className="w-3.5 h-3.5 text-black shrink-0" />
                                                <span className="min-w-0 [overflow-wrap:anywhere]">{candidate.location}</span>
                                            </div>
                                        )}
                                    </div>

                                    {/* Skills Badges */}
                                    {candidate.skills && candidate.skills.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                            {candidate.skills.slice(0, 3).map((skill, sIdx) => (
                                                <span
                                                    key={sIdx}
                                                    className="max-w-full [overflow-wrap:anywhere] px-2 py-0.5 rounded-lg bg-[#FAF6EE] border border-black text-[11px] font-mono font-bold text-black"
                                                >
                                                    {skill}
                                                </span>
                                            ))}
                                            {candidate.skills.length > 3 && (
                                                <span className="px-1.5 py-0.5 rounded-lg bg-neutral-100 border border-black/30 text-[10px] font-mono font-bold text-neutral-500">
                                                    +{candidate.skills.length - 3}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {/* Connected Portals Icons */}
                                    {candidate.connectedPortals.length > 0 && (
                                        <div className="pt-2 border-t border-black/10 flex items-center justify-between text-[11px] font-mono font-bold text-neutral-600 flex-wrap gap-2">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                {candidate.connectedPortals.map((p, pIdx) => {
                                                    const icon = getPlatformIcon(p.portal, "w-4 h-4");
                                                    return (
                                                        <span
                                                            key={pIdx}
                                                            title={`${p.portal}: @${p.portalUsername} (${p.verified ? "Verified" : "Unverified"})`}
                                                            className="p-1 rounded bg-[#FAF6EE] border border-black shrink-0"
                                                        >
                                                            {icon}
                                                        </span>
                                                    );
                                                })}
                                            </div>

                                            {candidate.totalSolved > 0 && (
                                                <span className="text-black font-black shrink-0">
                                                    {candidate.totalSolved} Solved
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Connection action & Orbix Score */}
                                <div className={exploreCardFooterClass}>
                                    <div className="relative z-10 inline-flex shrink-0">
                                        <ConnectButton
                                            name={candidate.displayName}
                                            connecting={isConnecting}
                                            requested={isRequested}
                                            animateConfirmation={justRequested}
                                            onConnect={() => void handleLocalConnect(candidate)}
                                        />
                                    </div>
                                    <div className="relative z-10 inline-flex ml-auto shrink-0">
                                        <ExploreScoreTag candidate={candidate} rank={leaderboardRank} />
                                    </div>
                                </div>
                            </article>
                        );
                    })}
                </div>

                {/* Right Moving Button (Desktop md+ only; hidden on mobile to give card 100% width) */}
                <button
                    type="button"
                    onClick={handleNext}
                    disabled={totalPages <= 1}
                    className={`${isDesktop ? "flex" : "hidden"} shrink-0 p-2 sm:p-3 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] hover:bg-[#FFE566] hover:shadow-[4px_4px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] cursor-pointer transition-all disabled:opacity-30 disabled:cursor-not-allowed z-10 items-center justify-center`}
                    title="Next Developers"
                    aria-label="Next Developers"
                >
                    <ChevronRight className="w-5 h-5 stroke-[3] text-black" />
                </button>
            </div>

            {/* Centered Pagination Blocks at the very bottom */}
            <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 pt-2">
                {/* Mobile Previous Developer Button (visible on mobile where side arrows are hidden) */}
                <button
                    type="button"
                    onClick={handlePrev}
                    disabled={totalPages <= 1}
                    className={`${isDesktop ? "hidden" : "flex"} shrink-0 p-2 rounded-xl bg-white border-2 border-black shadow-[2px_2px_0px_#000] hover:bg-[#FFE566] active:translate-x-[1px] active:translate-y-[1px] cursor-pointer transition-all disabled:opacity-30 disabled:cursor-not-allowed items-center justify-center`}
                    title="Previous Developer"
                    aria-label="Previous Developer"
                >
                    <ChevronLeft className="w-4 h-4 stroke-[3] text-black" />
                </button>

                {/* Slide indicator dots */}
                {totalPages > 1 && (
                    <div className="flex items-center gap-1.5">
                        {Array.from({ length: totalPages }).map((_, idx) => (
                            <button
                                key={idx}
                                type="button"
                                onClick={() => setCurrentIndex(idx)}
                                className={`h-2 transition-all rounded-full border border-black cursor-pointer ${idx === activeIndex
                                    ? "w-6 bg-black"
                                    : "w-2 bg-neutral-300 hover:bg-neutral-400"
                                    }`}
                                title={`Go to slide ${idx + 1}`}
                                aria-label={`Slide ${idx + 1}`}
                            />
                        ))}
                    </div>
                )}

                {/* Position Counter Pill */}
                <span className="text-xs font-mono font-black text-neutral-700 bg-white px-2.5 py-1 rounded-xl border-2 border-black shadow-[1.5px_1.5px_0px_#000]">
                    {activeIndex + 1} / {totalPages}
                </span>

                {/* Mobile Next Developer Button (visible on mobile where side arrows are hidden) */}
                <button
                    type="button"
                    onClick={handleNext}
                    disabled={totalPages <= 1}
                    className={`${isDesktop ? "hidden" : "flex"} shrink-0 p-2 rounded-xl bg-white border-2 border-black shadow-[2px_2px_0px_#000] hover:bg-[#FFE566] active:translate-x-[1px] active:translate-y-[1px] cursor-pointer transition-all disabled:opacity-30 disabled:cursor-not-allowed items-center justify-center`}
                    title="Next Developer"
                    aria-label="Next Developer"
                >
                    <ChevronRight className="w-4 h-4 stroke-[3] text-black" />
                </button>
            </div>
        </section>
    );
};
