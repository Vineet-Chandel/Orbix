import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from "react";
import { DEFAULT_AVATAR_URL } from "../../utils/avatarConstants";
import { ProfileCardActionMenu } from "../../components/media/ProfileCardActionMenu";
import {
    Compass,
    Search,
    ShieldCheck,
    SlidersHorizontal,
    Trophy,
    GraduationCap,
    MapPin,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    RefreshCw,
    Users,
    WifiOff,
} from "lucide-react";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { invalidatePublicProfileClientCache, type ExploreDeveloper } from "../../utils/profileApi";
import { lazyWithRetry } from "../../utils/lazyWithRetry";
const PublicProfilePage = lazyWithRetry(() => import("../Profile/PublicProfilePage"));
import { EducatorDirectory } from "./EducatorDirectory";
import { ConnectButton } from "../../components/ConnectButton";
import { DeveloperCardProfileButton } from "./DeveloperCardProfileButton";
import { exploreCardClass, exploreCardGridClass } from "./exploreCardStyles";
import { RecentDevelopersCarousel } from "./RecentDevelopersCarousel";
import { useToast } from "../../context/ToastContext";
import { useAppDispatch, useAppSelector } from "../../store";
import { useEducatorDirectoryInfiniteQuery } from "../../store/educatorApi";
import {
    fetchExploreDevelopersThunk,
    sendExploreConnectionRequestThunk,
    blockUserThunk,
    clearExploreError,
} from "../../store/networkSlice";
import { getPlatformIcon } from "../../utils/platformLinks";
import { NeoSelect } from "../../components/NeoSelect";
import { ConfirmationModal } from "../../components/ConfirmationModal";
import { SectionBottomIllustration } from "../common/SectionBottomIllustration";

interface ExploreViewProps {
    onOpenMobileSidebar?: () => void;
}

// Match the two-column (md) and three-column (lg) card layouts.
const TABLET_QUERY = "(min-width: 768px)";
const LAPTOP_QUERY = "(min-width: 1024px)";
const ERROR_COOLDOWN_MS = 4000; // 4-second minimum backoff cooldown after fetch failure

function getDeveloperPageSize() {
    if (typeof window === "undefined" || window.matchMedia(LAPTOP_QUERY).matches) return 6;
    return window.matchMedia(TABLET_QUERY).matches ? 4 : 20;
}

export const ExploreView: React.FC<ExploreViewProps> = ({ onOpenMobileSidebar }) => {
    const toast = useToast();
    const dispatch = useAppDispatch();
    const { user } = useAppSelector((state) => state.user);
    const { explore } = useAppSelector((state) => state.network);
    const [developerPageSize, setDeveloperPageSize] = useState(getDeveloperPageSize);

    useEffect(() => {
        const tablet = window.matchMedia(TABLET_QUERY);
        const laptop = window.matchMedia(LAPTOP_QUERY);
        const updatePageSize = () => setDeveloperPageSize(getDeveloperPageSize());
        updatePageSize();
        tablet.addEventListener("change", updatePageSize);
        laptop.addEventListener("change", updatePageSize);
        return () => {
            tablet.removeEventListener("change", updatePageSize);
            laptop.removeEventListener("change", updatePageSize);
        };
    }, []);

    // -------------------------------------------------------------------------
    // Offline status & Connectivity awareness
    // -------------------------------------------------------------------------
    const [isOnline, setIsOnline] = useState<boolean>(() =>
        typeof navigator !== "undefined" ? navigator.onLine : true
    );

    // -------------------------------------------------------------------------
    // Navigation & Selection State
    // -------------------------------------------------------------------------
    const [selectedUsername, setSelectedUsername] = useState<string | null>(null);

    // 3-Dot Menu & Block User State
    const [openMenuId, setOpenMenuId] = useState<string | null>(null);
    const [blockTarget, setBlockTarget] = useState<{
        userId: string;
        username: string;
        displayName: string;
        avatarUrl?: string | null;
        headline?: string | null;
    } | null>(null);
    const [isBlocking, setIsBlocking] = useState(false);

    // Pending action in-flight flags
    const [connectingIds, setConnectingIds] = useState<ReadonlySet<string>>(() => new Set());

    // -------------------------------------------------------------------------
    // Query & Filter State (Explore Tab)
    // -------------------------------------------------------------------------
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
    const [showSubscriptions, setShowSubscriptions] = useState(false);
    const directoryViewer = useAppSelector(state => state.user.isAuthenticated && state.user.user?.accountType !== "club"
        ? state.user.user?.id ?? null : null);
    const following = Boolean(directoryViewer && showSubscriptions);
    const [selectedCollege, setSelectedCollege] = useState("all");
    const [sortBy, setSortBy] = useState<"score" | "solved" | "contests" | "streak" | "recent" | "name">("score");
    const search = debouncedSearchQuery.trim();
    const developerQuery = useMemo(() => ({
        search: search || undefined,
        college: selectedCollege !== "all" ? selectedCollege : undefined,
        sortBy,
        limit: developerPageSize,
    }), [search, selectedCollege, sortBy, developerPageSize]);
    const [settledDeveloperQuery, setSettledDeveloperQuery] = useState<typeof developerQuery | null>(null);
    const educatorDirectory = useEducatorDirectoryInfiniteQuery({ search, following, viewer: directoryViewer }, {
        skip: !isOnline,
        refetchOnMountOrArgChange: true,
    });
    const directoriesLoading = isOnline && (
        settledDeveloperQuery !== developerQuery || explore.isLoading ||
        (!following && !educatorDirectory.currentData && educatorDirectory.isFetching)
    );

    const filtersRef = useRef<HTMLDetailsElement>(null);
    const filtersTriggerRef = useRef<HTMLElement>(null);

    useEffect(() => {
        const closeFilters = (event: PointerEvent) => {
            const filters = filtersRef.current;
            if (filters?.open && event.target instanceof Node && !filters.contains(event.target)) {
                filters.open = false;
            }
        };

        document.addEventListener("pointerdown", closeFilters);
        return () => document.removeEventListener("pointerdown", closeFilters);
    }, []);

    // References to control scroll container and fetch lock
    const containerRef = useRef<HTMLElement | null>(null);
    const developerGridRef = useRef<HTMLDivElement>(null);
    const backToCatalogRef = useRef<HTMLButtonElement>(null);
    const catalogPosition = useRef<{ username: string; top: number; left: number } | null>(null);

    const selectCandidate = (username: string) => {
        if (!selectedUsername) {
            catalogPosition.current = {
                username,
                top: containerRef.current?.scrollTop ?? 0,
                left: developerGridRef.current?.scrollLeft ?? 0,
            };
        }
        setOpenMenuId(null);
        setSelectedUsername(username);
    };

    useLayoutEffect(() => {
        const container = containerRef.current;
        if (!selectedUsername || !container) return;
        container.scrollTop = 0;
        if (!container.contains(document.activeElement)) {
            backToCatalogRef.current?.focus({ preventScroll: true });
        }
    }, [selectedUsername]);

    useLayoutEffect(() => {
        const position = catalogPosition.current;
        const container = containerRef.current;
        if (selectedUsername || directoriesLoading || !position || !container) return;

        container.scrollTop = position.top;
        const grid = developerGridRef.current;
        if (grid) {
            grid.scrollLeft = position.left;
            Array.from(grid.querySelectorAll<HTMLButtonElement>("[data-developer-profile]"))
                .find(button => button.dataset.developerProfile === position.username)?.focus({ preventScroll: true });
        }
        catalogPosition.current = null;
    }, [directoriesLoading, selectedUsername]);
    const isFetchingRef = useRef<boolean>(false);
    const activeRequest = useRef<{ abort: () => void } | null>(null);
    const requestSequence = useRef(0);
    useEffect(() => () => { activeRequest.current?.abort(); }, []);
    const lastErrorTimeRef = useRef<number>(0);

    // Debounce search query input (300ms) to avoid over-fetching
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearchQuery(searchQuery);
        }, 300);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    // -------------------------------------------------------------------------
    // Online / Offline Status Event Listeners
    // -------------------------------------------------------------------------
    useEffect(() => {
        const handleOnline = () => {
            setIsOnline(true);
            lastErrorTimeRef.current = 0;
            dispatch(clearExploreError());
        };

        const handleOffline = () => {
            setIsOnline(false);
            setSettledDeveloperQuery(null);
            requestSequence.current++;
            activeRequest.current?.abort();
            isFetchingRef.current = false;
        };

        window.addEventListener("online", handleOnline);
        window.addEventListener("offline", handleOffline);
        return () => {
            window.removeEventListener("online", handleOnline);
            window.removeEventListener("offline", handleOffline);
        };
    }, [dispatch]);

    // -------------------------------------------------------------------------
    // Developer List Filtering Helper (Excludes self & applies soft filters)
    // -------------------------------------------------------------------------
    const filteredDevelopers = useMemo(() => {
        let list = explore.items;

        if (user) {
            const myId = user.id;
            const myUsername = (user.username || "").toLowerCase();
            const myEmailPrefix = ((user as any).email || (user as any).gmail || "").split("@")[0].toLowerCase();

            list = list.filter((u) => {
                if (myId && u.id === myId) return false;
                if (myUsername && u.username.toLowerCase() === myUsername) return false;
                if (myEmailPrefix && u.username.toLowerCase() === myEmailPrefix) return false;
                return true;
            });
        }

        return list;
    }, [explore.items, user]);

    // -------------------------------------------------------------------------
    // Fetch Explore Page
    // -------------------------------------------------------------------------
    const fetchPage = useCallback(
        async (offset: number, isInitial = false) => {
            // Strict offline guard: do NOT fire network calls when offline
            if (typeof navigator !== "undefined" && !navigator.onLine) {
                return;
            }

            // Cooldown guard: prevent continuous loop if an error occurred recently
            if (!isInitial && Date.now() - lastErrorTimeRef.current < ERROR_COOLDOWN_MS) {
                return;
            }

            if (isFetchingRef.current && !isInitial) return;
            if (isInitial) activeRequest.current?.abort();
            const sequence = ++requestSequence.current;
            isFetchingRef.current = true;

            try {
                const task = dispatch(
                    fetchExploreDevelopersThunk({
                        ...developerQuery,
                        offset,
                        isInitial,
                    })
                );
                activeRequest.current = task;
                await task.unwrap();
                lastErrorTimeRef.current = 0;
            } catch (err: any) {
                if (err?.name === "AbortError" || sequence !== requestSequence.current) return;
                console.error("Explore fetch error:", err);
                lastErrorTimeRef.current = Date.now();
            } finally {
                if (sequence === requestSequence.current) {
                    isFetchingRef.current = false;
                    if (isInitial) setSettledDeveloperQuery(developerQuery);
                }
            }
        },
        [
            dispatch,
            developerQuery,
        ]
    );

    // Reload from the first page when filters or the responsive page size change.
    useEffect(() => {
        lastErrorTimeRef.current = 0;
        void fetchPage(0, true);

        if (containerRef.current) {
            containerRef.current.scrollTop = 0;
        }
    }, [fetchPage]);

    // Recover once when connectivity returns; failures wait for an explicit retry.
    const wasOnline = useRef(isOnline);
    useEffect(() => {
        const reconnected = isOnline && !wasOnline.current;
        wasOnline.current = isOnline;
        if (reconnected) void fetchPage(0, true);
    }, [isOnline, fetchPage]);

    // -------------------------------------------------------------------------
    // Load More Action
    // -------------------------------------------------------------------------
    const handleLoadMore = useCallback(() => {
        if (
            isFetchingRef.current ||
            !isOnline ||
            (typeof navigator !== "undefined" && !navigator.onLine) ||
            explore.error ||
            Date.now() - lastErrorTimeRef.current < ERROR_COOLDOWN_MS ||
            explore.nextOffset === null ||
            !explore.hasMore ||
            explore.isLoading ||
            explore.isLoadingMore
        ) {
            return;
        }
        void fetchPage(explore.nextOffset);
    }, [
        isOnline,
        explore.error,
        explore.hasMore,
        explore.isLoading,
        explore.isLoadingMore,
        explore.nextOffset,
        fetchPage,
    ]);

    // -------------------------------------------------------------------------
    // Action: Connect With Developer (Immediately removes from Explore & updates Redux)
    // -------------------------------------------------------------------------
    const handleConnect = async (candidate: ExploreDeveloper) => {
        const id = candidate.id || candidate.username;
        setConnectingIds(current => new Set(current).add(id));
        try {
            const action = await dispatch(sendExploreConnectionRequestThunk(candidate));
            if (sendExploreConnectionRequestThunk.fulfilled.match(action)) {
                invalidatePublicProfileClientCache(candidate.username);
                toast.success(`Connection request sent to @${candidate.username}!`, {
                    title: "Request Sent",
                });
                return true;
            } else {
                const errMsg = (action.payload as string) || "Could not send connection request.";
                toast.error(errMsg, { title: "Limit Reached" });
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Network error sending request.");
        } finally {
            setConnectingIds(current => {
                const next = new Set(current);
                next.delete(id);
                return next;
            });
        }
        return false;
    };

    // -------------------------------------------------------------------------
    // Action: Block User from Card 3-Dot Menu (Removes from Redux across all views)
    // -------------------------------------------------------------------------
    const handleConfirmBlock = async () => {
        if (!blockTarget) return;
        const target = blockTarget;
        setIsBlocking(true);

        try {
            const action = await dispatch(
                blockUserThunk({
                    targetUserId: target.userId,
                    reason: "Blocked from card menu",
                    userPreview: {
                        username: target.username,
                        displayName: target.displayName,
                        avatarUrl: target.avatarUrl || null,
                        headline: target.headline || null,
                    },
                })
            );

            if (blockUserThunk.fulfilled.match(action)) {
                toast.success(`User @${target.username} blocked.`);
                setBlockTarget(null);
                if (selectedUsername?.toLowerCase() === target.username.toLowerCase()) setSelectedUsername(null);
            } else {
                toast.error((action.payload as string) || "Failed to block user.");
            }
        } catch (err: any) {
            toast.error(err.message || "Failed to block user.");
        } finally {
            setIsBlocking(false);
        }
    };

    const renderCardActionMenu = (menuKey: string, target: NonNullable<typeof blockTarget>) => (
        <div className="relative z-20 shrink-0">
            <ProfileCardActionMenu
                username={target.username}
                open={openMenuId === menuKey}
                onOpenChange={(open) => setOpenMenuId(open ? menuKey : null)}
                onBlock={() => setBlockTarget(target)}
            />
        </div>
    );

    // -------------------------------------------------------------------------
    // Colleges Extraction for Quick Filter (Persistent Master List)
    // -------------------------------------------------------------------------
    const [allKnownColleges, setAllKnownColleges] = useState<string[]>([]);

    // Merge colleges from backend availableColleges, explore items, and selectedCollege
    useEffect(() => {
        setAllKnownColleges((prev) => {
            const set = new Set(prev);
            if (Array.isArray(explore.availableColleges)) {
                explore.availableColleges.forEach((c) => {
                    if (c && c.trim()) set.add(c.trim());
                });
            }
            explore.items.forEach((d) => {
                if (d.college && d.college.trim()) {
                    set.add(d.college.trim());
                }
            });
            if (selectedCollege && selectedCollege !== "all" && selectedCollege.trim()) {
                set.add(selectedCollege.trim());
            }
            return Array.from(set).sort((a, b) => a.localeCompare(b));
        });
    }, [explore.items, explore.availableColleges, selectedCollege]);

    // Also fetch participating colleges on initial mount as an additional fallback
    useEffect(() => {
        let isMounted = true;
        fetch("/api/leaderboard/colleges/participating")
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (isMounted && data?.success && Array.isArray(data.colleges)) {
                    setAllKnownColleges((prev) => {
                        const set = new Set(prev);
                        data.colleges.forEach((c: any) => {
                            const name = c.officialName || c.name;
                            if (name && name.trim()) set.add(name.trim());
                        });
                        return Array.from(set).sort((a, b) => a.localeCompare(b));
                    });
                }
            })
            .catch(() => {
                // Ignore fallback network error
            });
        return () => {
            isMounted = false;
        };
    }, []);

    // -------------------------------------------------------------------------
    // Candidate Switching Helpers (Previous / Next in Embedded Profile Mode)
    // -------------------------------------------------------------------------
    const currentCandidateIndex = useMemo(() => {
        if (!selectedUsername) return -1;
        return filteredDevelopers.findIndex((d) => d.username.toLowerCase() === selectedUsername.toLowerCase());
    }, [filteredDevelopers, selectedUsername]);

    const handlePreviousCandidate = () => {
        if (currentCandidateIndex > 0) {
            selectCandidate(filteredDevelopers[currentCandidateIndex - 1].username);
        }
    };

    const handleNextCandidate = () => {
        if (currentCandidateIndex >= 0 && currentCandidateIndex < filteredDevelopers.length - 1) {
            selectCandidate(filteredDevelopers[currentCandidateIndex + 1].username);
        }
    };

    return (
        <section
            ref={containerRef}
            aria-label="Orbix Explore"
            className="flex-1 w-full min-h-0 bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] overflow-y-auto scrollbar-none flex flex-col justify-between"
        >
            <div className="p-4 sm:p-6 lg:p-8 flex-1 space-y-6">
                {/* ========================================================================= */}
                {/* EXPLORE TOP HEADER BAR                                                    */}
                {/* ========================================================================= */}
                <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-black/55 pb-5">
                    <div className="min-w-0 flex-[1_1_9rem] space-y-1">
                        <div className="flex flex-wrap items-center gap-3">
                            {onOpenMobileSidebar && (
                                <button
                                    type="button"
                                    onClick={onOpenMobileSidebar}
                                    className="lg:hidden p-2 bg-white text-black rounded-lg border-2 border-black shadow-[2px_2px_0px_#000] hover:bg-neutral-100 cursor-pointer"
                                    aria-label="Open sidebar"
                                >
                                    <svg className="w-4 h-4 stroke-[2.5]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <line x1="3" y1="12" x2="21" y2="12" />
                                        <line x1="3" y1="6" x2="21" y2="6" />
                                        <line x1="3" y1="18" x2="21" y2="18" />
                                    </svg>
                                </button>
                            )}
                            <div className="orbix-page-heading-icon p-2 rounded-xl bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center">
                                <Compass className="w-5 h-5 text-black stroke-[2.5]" />
                            </div>
                            <h1 className="text-2xl sm:text-3xl font-semibold text-black tracking-tight">
                                Explore
                            </h1>
                            {!isOnline && (
                                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFE566] text-black border-2 border-black text-xs font-mono font-black shadow-[2px_2px_0px_#000]">
                                    <WifiOff className="w-3.5 h-3.5 stroke-[2.5]" />
                                    <span>OFFLINE</span>
                                </div>
                            )}
                        </div>
                        <p className="text-xs sm:text-sm font-bold text-neutral-700">
                            Discover developers and educators.
                        </p>
                    </div>
                    {!selectedUsername && (
                        <div className="relative ml-auto min-w-[8rem] flex-[1_1_8rem] sm:flex-[0_1_20rem]">
                            <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-neutral-400 stroke-[2.5]" aria-hidden="true" />
                            <input
                                type="search"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                aria-label="Search developers and educators"
                                placeholder="Search developers and educators…"
                                className="h-10 w-full rounded-xl border-2 border-black bg-[#FAF6EE] pl-10 pr-3 text-xs font-bold text-black shadow-[2px_2px_0px_#000] transition-colors placeholder:text-neutral-500 focus:bg-white focus:outline-none"
                            />
                        </div>
                    )}
                </header>

                {/* ========================================================================= */}
                {/* CASE 1: EMBEDDED PROFILE INSPECTOR MODE (NO REDIRECTION)                 */}
                {/* ========================================================================= */}
                {selectedUsername ? (
                    <>
                        {/* Top Inspection Navigation Bar */}
                        <div className="relative z-10 p-3 sm:p-4 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] flex flex-col md:flex-row md:items-center justify-between gap-3 overflow-hidden">
                            <div className="flex items-center gap-3 flex-wrap">
                                <button
                                    ref={backToCatalogRef}
                                    type="button"
                                    onClick={() => setSelectedUsername(null)}
                                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-black text-[#a2ff86] hover:bg-neutral-900 border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer transition-transform hover:-translate-x-0.5"
                                >
                                    <ChevronLeft className="w-4 h-4 stroke-[3]" />
                                    <span>Back to Developers Catalog</span>
                                </button>

                                <div className="h-5 w-px bg-black/20 hidden sm:block" />

                                <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-800">
                                    <span className="text-neutral-500 font-mono">Viewing:</span>
                                    <span className="font-black text-black">@{selectedUsername}</span>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#a2ff86] border border-black text-black">
                                        Public Profile
                                    </span>
                                </div>
                            </div>

                            {/* Candidate Navigation */}
                            <div className="flex items-center gap-2.5 flex-wrap">
                                <div className="flex items-center gap-1">
                                    <button
                                        type="button"
                                        onClick={handlePreviousCandidate}
                                        disabled={currentCandidateIndex <= 0}
                                        className="p-2 rounded-xl bg-white text-black hover:bg-neutral-100 border-2 border-black shadow-[2px_2px_0px_#000] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                        title="Previous Candidate"
                                    >
                                        <ChevronLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                                    </button>
                                    <span className="text-xs font-mono font-bold px-2">
                                        {currentCandidateIndex >= 0 ? `${currentCandidateIndex + 1} / ${filteredDevelopers.length}` : ""}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleNextCandidate}
                                        disabled={currentCandidateIndex < 0 || currentCandidateIndex >= filteredDevelopers.length - 1}
                                        className="p-2 rounded-xl bg-white text-black hover:bg-neutral-100 border-2 border-black shadow-[2px_2px_0px_#000] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                        title="Next Candidate"
                                    >
                                        <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                    </button>
                                </div>
                            </div>
                        </div>

                        <React.Suspense fallback={<div className="flex min-h-64"><WorkspacePanelLoader label="Loading profile…" /></div>}>
                            <PublicProfilePage
                                key={selectedUsername}
                                overrideUsername={selectedUsername}
                                layout="explore"
                                onBlock={(profile) => setBlockTarget({
                                    userId: profile.id || profile.username,
                                    username: profile.username,
                                    displayName: profile.displayName,
                                    avatarUrl: profile.photoUrl || profile.avatarUrl,
                                    headline: profile.headline,
                                })}
                            />
                        </React.Suspense>

                        {/* Recent Developers 2-Card Auto-Moving Carousel (Explore exclusive) */}
                        <RecentDevelopersCarousel
                            currentUsername={selectedUsername}
                            onSelectCandidate={selectCandidate}
                            onConnect={handleConnect}
                            connectingIds={connectingIds}
                            renderCardActionMenu={renderCardActionMenu}
                            fallbackDevelopers={filteredDevelopers}
                        />
                    </>
                ) : directoriesLoading ? (
                    <div className="flex min-h-64">
                        <WorkspacePanelLoader label="Loading developers and educators…" />
                    </div>
                ) : (
                    <div className="space-y-8">
                        <section aria-labelledby="explore-developers" className="space-y-6">
                            <div className="relative flex items-center justify-between gap-3">
                                <h2 id="explore-developers" className="min-w-0 text-2xl sm:text-3xl font-semibold text-black tracking-tight">
                                    Developers,
                                </h2>
                                <details
                                    ref={filtersRef}
                                    className="group shrink-0"
                                    onKeyDown={(event) => {
                                        if (event.key === "Escape" && !event.defaultPrevented && event.currentTarget.open) {
                                            event.preventDefault();
                                            event.currentTarget.open = false;
                                            filtersTriggerRef.current?.focus();
                                        }
                                    }}
                                >
                                    <summary
                                        ref={filtersTriggerRef}
                                        className={`flex h-10 cursor-pointer list-none items-center gap-2 rounded-xl border-2 border-black px-2.5 text-xs font-black shadow-[2px_2px_0px_#000] focus-visible:outline focus-visible:outline-offset-4 sm:px-3 [&::-webkit-details-marker]:hidden ${selectedCollege !== "all" || sortBy !== "score" ? "bg-[#FFE566]" : "bg-[#FAF6EE] hover:bg-white"}`}
                                    >
                                        <SlidersHorizontal className="size-4" aria-hidden="true" />
                                        Filters
                                        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
                                    </summary>

                                    <div className="absolute right-0 top-full z-50 mt-2 w-72 max-w-full space-y-3 rounded-2xl border-2 border-black bg-white p-4 shadow-[4px_4px_0px_#000]">
                                        <NeoSelect
                                            label="College"
                                            value={selectedCollege}
                                            onChange={setSelectedCollege}
                                            size="sm"
                                            options={[
                                                { value: "all", label: "All Colleges" },
                                                ...allKnownColleges.map((college) => ({ value: college, label: college })),
                                            ]}
                                        />
                                        <NeoSelect
                                            label="Sort By"
                                            value={sortBy}
                                            onChange={(value) => setSortBy(value as typeof sortBy)}
                                            size="sm"
                                            options={[
                                                { value: "score", label: "Top Orbix Score" },
                                                { value: "solved", label: "Most Solved Problems" },
                                                { value: "contests", label: "Most Contests" },
                                                { value: "streak", label: "Highest Streak" },
                                                { value: "recent", label: "Recently Joined" },
                                                { value: "name", label: "Alphabetical" },
                                            ]}
                                        />
                                    </div>
                                </details>
                            </div>
                            {(!isOnline || explore.error) && filteredDevelopers.length === 0 ? (
                                <div className="p-12 text-center rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4 animate-in fade-in">
                                    <div className="w-14 h-14 rounded-2xl bg-[#FFE566] border-2 border-black flex items-center justify-center mx-auto shadow-[2px_2px_0px_#000]">
                                        <WifiOff className="w-7 h-7 text-black stroke-[2.5]" />
                                    </div>
                                    <div className="space-y-1.5 max-w-md mx-auto">
                                        <h3 className="text-lg font-semibold text-black">
                                            {!isOnline ? "No Internet Connection" : "Unable to Connect to Server"}
                                        </h3>
                                        <p className="text-xs text-neutral-600 font-medium leading-relaxed">
                                            {!isOnline
                                                ? "Your device appears to be offline. Reconnect to the internet to explore profiles."
                                                : explore.error || "A network error occurred while retrieving public profiles."}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            lastErrorTimeRef.current = 0;
                                            dispatch(clearExploreError());
                                            fetchPage(0, true);
                                        }}
                                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-black text-[#a2ff86] font-black text-xs uppercase border-2 border-black shadow-[3px_3px_0px_#000] hover:translate-x-0.5 hover:-translate-y-0.5 active:translate-x-1 active:translate-y-1 cursor-pointer transition-all"
                                    >
                                        <RefreshCw className="w-4 h-4 stroke-[2.5]" />
                                        <span>Retry Connection</span>
                                    </button>
                                </div>
                            ) : filteredDevelopers.length === 0 ? (
                                <div className="p-12 text-center rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-3">
                                    <div className="w-12 h-12 rounded-xl bg-[#FAF6EE] border-2 border-black flex items-center justify-center mx-auto shadow-[2px_2px_0px_#000]">
                                        <Users className="w-6 h-6 text-neutral-400 stroke-[2.5]" />
                                    </div>
                                    <h3 className="text-base font-semibold text-black">No Developers Available</h3>
                                    <p className="text-xs font-bold text-neutral-600 max-w-sm mx-auto">
                                        {searchQuery || selectedCollege !== "all"
                                            ? "Try clearing some filters or searching for another university or handle."
                                            : "All public developers are either already in your connections or pending requests!"}
                                    </p>
                                </div>
                            ) : (
                                <div ref={developerGridRef} className={exploreCardGridClass}>
                                    {filteredDevelopers.map((candidate) => {
                                        const avatar =
                                            (candidate.photoUrl && candidate.photoUrl !== DEFAULT_AVATAR_URL)
                                                ? candidate.photoUrl
                                                : (candidate.avatarUrl || candidate.photoUrl || DEFAULT_AVATAR_URL);

                                        const isConnecting = connectingIds.has(candidate.id || candidate.username);

                                        return (
                                            <article
                                                key={candidate.id || candidate.username}
                                                className={`${exploreCardClass} group max-md:snap-start`}
                                            >
                                                <DeveloperCardProfileButton candidate={candidate} onSelect={selectCandidate} />
                                                <div className="p-3 md:p-5 space-y-4">
                                                    {/* Top Row: Avatar + Name + Verification + Score */}
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div className="flex items-center gap-3 min-w-0">
                                                            <div className="relative shrink-0">
                                                                <img
                                                                    src={avatar}
                                                                    alt="" referrerPolicy="no-referrer"
                                                                    onError={({ currentTarget }) => {
                                                                        if (currentTarget.getAttribute("src") !== DEFAULT_AVATAR_URL) currentTarget.src = DEFAULT_AVATAR_URL;
                                                                    }}
                                                                    className="w-12 h-12 sm:w-16 sm:h-16 md:w-20 md:h-20 rounded-2xl object-cover border-2 border-black shadow-[2.5px_2.5px_0px_#000]"
                                                                />
                                                                {candidate.isOpenToWork && (
                                                                    <span
                                                                        className="absolute -top-1 -right-1 w-4 h-4 bg-emerald-400 rounded-full border-2 border-black"
                                                                        title="Open to Work"
                                                                    />
                                                                )}
                                                            </div>

                                                            <div className="min-w-0">
                                                                <div className="flex items-center gap-1.5">
                                                                    <h3 className="font-semibold text-base text-black tracking-tight truncate group-hover:text-emerald-700 transition-colors">
                                                                        {candidate.displayName}
                                                                    </h3>
                                                                    {Boolean(candidate.isVerifiedCoder) && (
                                                                        <span title="Verified Developer (Email OTP Verified)">
                                                                            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="text-xs font-mono font-bold text-neutral-500 truncate">
                                                                    @{candidate.username}
                                                                </p>
                                                            </div>
                                                        </div>

                                                        {/* Score Pill & 3-Dot Menu */}
                                                        <div className="flex items-center gap-2 shrink-0">
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#FFE566] text-black font-black text-xs border border-black shadow-[1.5px_1.5px_0px_#000]">
                                                                <Trophy className="w-3 h-3" />
                                                                <span>{candidate.orbixScore.toLocaleString()}</span>
                                                            </span>
                                                            {renderCardActionMenu(`explore-${candidate.id || candidate.username}`, {
                                                                userId: candidate.id || candidate.username,
                                                                username: candidate.username,
                                                                displayName: candidate.displayName,
                                                                avatarUrl: candidate.avatarUrl || candidate.photoUrl || null,
                                                                headline: candidate.headline || null,
                                                            })}
                                                        </div>
                                                    </div>

                                                    {/* Headline */}
                                                    {candidate.headline ? (
                                                        <p className="text-xs font-bold text-neutral-800 line-clamp-2 leading-relaxed">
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
                                                            <div className="flex items-center gap-1.5 truncate">
                                                                <GraduationCap className="w-3.5 h-3.5 text-black shrink-0" />
                                                                <span className="truncate">{candidate.college}</span>
                                                            </div>
                                                        )}
                                                        {candidate.location && (
                                                            <div className="flex items-center gap-1.5 truncate">
                                                                <MapPin className="w-3.5 h-3.5 text-black shrink-0" />
                                                                <span className="truncate">{candidate.location}</span>
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* Skills Badges */}
                                                    {candidate.skills && candidate.skills.length > 0 && (
                                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                                            {candidate.skills.slice(0, 4).map((skill, sIdx) => (
                                                                <span
                                                                    key={sIdx}
                                                                    className="px-2 py-0.5 rounded-md bg-[#FAF6EE] border border-black text-[10px] font-mono font-bold text-black"
                                                                >
                                                                    {skill}
                                                                </span>
                                                            ))}
                                                            {candidate.skills.length > 4 && (
                                                                <span className="px-1.5 py-0.5 rounded-md bg-neutral-100 border border-black/30 text-[10px] font-mono font-bold text-neutral-600">
                                                                    +{candidate.skills.length - 4}
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}

                                                    {/* Connected Portals Icons */}
                                                    {candidate.connectedPortals.length > 0 && (
                                                        <div className="pt-2 border-t border-black/10 flex items-center justify-between text-[11px] font-mono font-bold text-neutral-600">
                                                            <div className="flex items-center gap-1.5">
                                                                {candidate.connectedPortals.map((p, pIdx) => {
                                                                    const icon = getPlatformIcon(p.portal, "w-4 h-4");
                                                                    return (
                                                                        <span
                                                                            key={pIdx}
                                                                            title={`${p.portal}: @${p.portalUsername} (${p.verified ? "Verified" : "Unverified"})`}
                                                                            className="p-1 rounded bg-[#FAF6EE] border border-black"
                                                                        >
                                                                            {icon}
                                                                        </span>
                                                                    );
                                                                })}
                                                            </div>

                                                            {candidate.totalSolved > 0 && (
                                                                <span className="text-black font-black">
                                                                    {candidate.totalSolved} Solved
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Connection action */}
                                                <div className="p-3 bg-[#FAF6EE] border-t-2 border-black flex max-md:flex-wrap items-center gap-2">
                                                    <div className="relative z-10 inline-flex">
                                                        <ConnectButton
                                                            name={candidate.displayName}
                                                            connecting={isConnecting}
                                                            onConnect={() => void handleConnect(candidate)}
                                                        />
                                                    </div>
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Pagination loader */}
                            {explore.isLoadingMore && (
                                <div className="flex">
                                    <WorkspacePanelLoader label="Loading more developers…" />
                                </div>
                            )}

                            {/* Error on Loading More Banner */}
                            {explore.items.length > 0 && (explore.error || !isOnline) && (
                                <div className="py-6 flex flex-col items-center justify-center gap-2 animate-in fade-in">
                                    <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000]">
                                        <WifiOff className="w-4 h-4 text-black stroke-[2.5]" />
                                        <span className="text-xs font-bold text-black">
                                            {!isOnline
                                                ? "You are offline. Unable to load more developers."
                                                : explore.error || "Failed to load more developers."}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                lastErrorTimeRef.current = 0;
                                                dispatch(clearExploreError());
                                                void fetchPage(explore.nextOffset ?? 0, explore.nextOffset === null);
                                            }}
                                            className="ml-2 px-3 py-1 rounded-lg bg-black text-[#a2ff86] text-xs font-black hover:bg-neutral-800 transition-colors cursor-pointer"
                                        >
                                            Retry
                                        </button>
                                    </div>
                                </div>
                            )}

                            {explore.hasMore && !explore.error && !explore.isLoadingMore && (
                                <div className="hidden justify-center pb-2 md:flex">
                                    <button type="button" disabled={!isOnline || explore.isLoading || searchQuery !== debouncedSearchQuery}
                                        onClick={handleLoadMore}
                                        className="rounded-xl border-2 border-black bg-white px-5 py-2.5 text-sm font-black shadow-[2px_2px_0_#000] hover:bg-[#FFE566] focus-visible:outline focus-visible:outline-offset-4 disabled:opacity-50">
                                        Show More
                                    </button>
                                </div>
                            )}
                        </section>

                        <EducatorDirectory isOnline={isOnline} search={search} directory={educatorDirectory}
                            following={following} onFollowingChange={directoryViewer ? setShowSubscriptions : undefined} />
                    </div>
                )}
            </div>

            {/* Bottom Full-Width Desk Illustration (Matching all app sections) */}
            <SectionBottomIllustration alt="Explore workspace illustration" />

            {/* Modal: Confirm Block User */}
            <ConfirmationModal
                isOpen={!!blockTarget}
                title={`Block @${blockTarget?.username || "Developer"}`}
                message={`Are you sure you want to block ${blockTarget?.displayName || "this user"} (@${blockTarget?.username})? They will be removed from your explore, connections, and requests, and will no longer be able to interact with your profile.`}
                confirmLabel="Block Account"
                variant="danger"
                isLoading={isBlocking}
                onConfirm={handleConfirmBlock}
                onCancel={() => !isBlocking && setBlockTarget(null)}
            />
        </section>
    );
};

export default ExploreView;
