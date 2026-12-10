import React, { useState, useEffect, useMemo } from "react";
import { useAppDispatch, useAppSelector } from "../../store";
import {
    setActiveTab,
    setSelectedCollege,
    setPage,
    setSearchQuery,
    setDebouncedSearch,
    setFilter,
    fetchGlobalLeaderboard,
    fetchCollegeLeaderboard,
    fetchParticipatingColleges,
    syncLeaderboardNow,
    getGlobalCacheKey,
    getCollegeCacheKey,
} from "../../store/leaderboardSlice";
import { useToast } from "../../context/ToastContext";
import { LeaderboardVerificationPrompt } from "./LeaderboardVerificationPrompt";
import { LeaderboardView } from "./LeaderboardView";
import type { ParticipatingCollege } from "./types";
import { useSearchParams } from "react-router-dom";
import { DEV_AUTH_FIXTURES } from "./LeaderboardVerificationPrompt";
import { personalWorkspaceInsetClass } from "../Dashboard/personalWorkspaceStyles";

export const LeaderboardPage: React.FC = () => {
    const toast = useToast();
    const dispatch = useAppDispatch();

    const { user: reduxUser } = useAppSelector((state) => state.user);
    const [localUser, setLocalUser] = useState<any>(() => {
        if (typeof window !== "undefined") {
            try {
                const raw = localStorage.getItem("orbix_user");
                return raw ? JSON.parse(raw) : null;
            } catch {
                return null;
            }
        }
        return null;
    });

    useEffect(() => {
        const handleStorage = () => {
            try {
                const raw = localStorage.getItem("orbix_user");
                setLocalUser(raw ? JSON.parse(raw) : null);
            } catch {}
        };
        window.addEventListener("storage", handleStorage);
        window.addEventListener("orbix:user_updated", handleStorage);
        return () => {
            window.removeEventListener("storage", handleStorage);
            window.removeEventListener("orbix:user_updated", handleStorage);
        };
    }, []);

    const [searchParams] = useSearchParams();
    const devAuthState = searchParams.get("mockAuthState") || searchParams.get("devAuthState");
    const devFixture = devAuthState ? DEV_AUTH_FIXTURES[devAuthState] : null;

    const user = devFixture?.user || reduxUser || localUser || null;
    const currentUsername = user?.username || (localUser?.username ?? null);
    const platforms = devFixture?.platforms || user?.platforms || [];

    // Redux Leaderboard State & Caching
    const {
        activeTab,
        selectedCollege,
        page,
        limit,
        period,
        filter,
        searchQuery,
        debouncedSearch,
        globalCache,
        collegeCache,
        participatingColleges,
        collegesRepresentedCount,
        isGlobalLoading,
        isCollegeLoading,
        isSyncing,
    } = useAppSelector((state) => state.leaderboard);

    // -------------------------------------------------------------------------
    // 1. Instant Cache Resolution for Active Tab & View
    // -------------------------------------------------------------------------
    const globalKey = useMemo(
        () => getGlobalCacheKey(page, limit, period, filter, debouncedSearch, currentUsername),
        [page, limit, period, filter, debouncedSearch, currentUsername]
    );

    const collegeKey = useMemo(
        () =>
            selectedCollege?.id
                ? getCollegeCacheKey(selectedCollege.id, page, limit, period, filter, debouncedSearch, currentUsername)
                : "",
        [selectedCollege?.id, page, limit, period, filter, debouncedSearch, currentUsername]
    );

    // When toggling tabs, activeData is read synchronously from Redux cache with 0ms latency
    const activeData = activeTab === "global" ? globalCache[globalKey] : (collegeKey ? collegeCache[collegeKey] : null);

    const podium = activeData?.podium || [];
    const entries = activeData?.entries || [];
    const metadata = activeData?.metadata || null;
    const currentUserRank = activeData?.currentUser || null;
    const selectedCollegeMeta = activeData?.collegeMeta || null;

    // Non-blocking loading: Only show skeleton if we have NO cached data to display
    const isLoading = activeTab === "global"
        ? isGlobalLoading && !activeData
        : isCollegeLoading && !activeData;

    // -------------------------------------------------------------------------
    // 2. Initial Load: Fetch Participating Colleges & Auto-Detect User College
    // -------------------------------------------------------------------------
    useEffect(() => {
        dispatch(fetchParticipatingColleges());
    }, [dispatch]);

    useEffect(() => {
        if (selectedCollege) return;
        const userCollegeId = user?.collegeId || user?.college?.id;
        if (!userCollegeId && !user?.college) return;

        let matchedCollege: ParticipatingCollege | null = null;
        if (userCollegeId && participatingColleges.length > 0) {
            matchedCollege = participatingColleges.find((c) => c.id === userCollegeId) || null;
        }
        if (!matchedCollege && (user?.college || (user as any)?.collegeName) && participatingColleges.length > 0) {
            const targetName = typeof user?.college === "string" ? user.college : (user?.college?.officialName || (user as any)?.collegeName);
            if (targetName) {
                matchedCollege = participatingColleges.find((c) =>
                    (c.officialName && c.officialName.toLowerCase() === String(targetName).toLowerCase()) ||
                    (c.name && c.name.toLowerCase() === String(targetName).toLowerCase())
                ) || null;
            }
        }
        if (!matchedCollege && userCollegeId && user?.college) {
            matchedCollege = {
                id: userCollegeId,
                name: typeof user.college === "string" ? user.college : (user.college.officialName || "My College"),
                officialName: typeof user.college === "string" ? user.college : (user.college.officialName || "My College"),
                city: typeof user.college === "object" ? user.college.city ?? null : null,
                studentCount: 1,
            };
        }
        if (matchedCollege) {
            dispatch(setSelectedCollege(matchedCollege));
        }
    }, [user?.collegeId, user?.college, participatingColleges, selectedCollege, dispatch]);

    // -------------------------------------------------------------------------
    // 3. Debounce Search Input
    // -------------------------------------------------------------------------
    useEffect(() => {
        const timer = setTimeout(() => {
            dispatch(setDebouncedSearch(searchQuery));
        }, 300);
        return () => clearTimeout(timer);
    }, [searchQuery, dispatch]);

    // -------------------------------------------------------------------------
    // 4. Fetch Leaderboard via Redux (Cached & Stale-While-Revalidate)
    // -------------------------------------------------------------------------
    useEffect(() => {
        if (activeTab === "global") {
            dispatch(
                fetchGlobalLeaderboard({
                    page,
                    limit,
                    period,
                    filter,
                    search: debouncedSearch,
                    user: currentUsername,
                })
            );
        } else if (activeTab === "college" && selectedCollege?.id) {
            dispatch(
                fetchCollegeLeaderboard({
                    collegeId: selectedCollege.id,
                    page,
                    limit,
                    period,
                    filter,
                    search: debouncedSearch,
                    user: currentUsername,
                })
            );
        }
    }, [activeTab, selectedCollege?.id, page, limit, period, filter, debouncedSearch, currentUsername, dispatch]);

    // -------------------------------------------------------------------------
    // 5. Navigation & Filter Handlers
    // -------------------------------------------------------------------------
    const handleTabChange = (tab: "global" | "college") => {
        dispatch(setActiveTab(tab));
    };

    const handleSelectCollege = (college: ParticipatingCollege) => {
        dispatch(setSelectedCollege(college));
    };

    const handleFilterChange = (newFilter: "all" | "verified") => {
        dispatch(setFilter(newFilter));
    };

    const handlePageChange = (newPage: number) => {
        dispatch(setPage(newPage));
    };

    // -------------------------------------------------------------------------
    // 6. Authorized Sync Now Handler (Server Recompute + Cache Invalidation)
    // -------------------------------------------------------------------------
    const handleSyncNow = async () => {
        try {
            await dispatch(syncLeaderboardNow()).unwrap();
            toast.success("Leaderboard synced successfully.", { title: "Synced" });
            if (activeTab === "global") {
                dispatch(
                    fetchGlobalLeaderboard({
                        page,
                        limit,
                        period,
                        filter,
                        search: debouncedSearch,
                        user: currentUsername,
                        forceRefresh: true,
                    })
                );
            } else if (selectedCollege?.id) {
                dispatch(
                    fetchCollegeLeaderboard({
                        collegeId: selectedCollege.id,
                        page,
                        limit,
                        period,
                        filter,
                        search: debouncedSearch,
                        user: currentUsername,
                        forceRefresh: true,
                    })
                );
            }
        } catch (err: any) {
            toast.error(err || "Failed to sync leaderboard.", { title: "Sync Failed" });
        }
    };

    // User's college info
    const userCollegeId = user?.collegeId || user?.college?.id || null;
    const userCollegeName = user?.college?.officialName || null;

    const handleSwitchToUserCollege = () => {
        if (!userCollegeId) return;
        const myCol = participatingColleges.find((c) => c.id === userCollegeId);
        if (myCol) {
            dispatch(setSelectedCollege(myCol));
        } else if (user?.college) {
            dispatch(
                setSelectedCollege({
                    id: userCollegeId,
                    officialName: user.college.officialName,
                    city: user.college.city ?? null,
                })
            );
        }
    };

    return (
        <div className={`flex-1 flex flex-col h-full min-h-0 overflow-y-auto min-w-0 ${personalWorkspaceInsetClass}`}>
            <LeaderboardView
                activeTab={activeTab}
                onTabChange={handleTabChange}
                searchQuery={searchQuery}
                onSearchChange={(q) => dispatch(setSearchQuery(q))}
                debouncedSearch={debouncedSearch}
                filter={filter}
                onFilterChange={handleFilterChange}
                period={period}
                onPeriodChange={() => {}}
                onSyncNow={handleSyncNow}
                isSyncing={isSyncing}
                isLoading={isLoading}
                metadata={metadata}
                podium={podium}
                entries={entries}
                currentUserRank={currentUserRank}
                currentUsername={currentUsername}
                page={page}
                limit={limit}
                onPageChange={handlePageChange}
                participatingColleges={participatingColleges}
                collegesRepresentedCount={collegesRepresentedCount}
                selectedCollege={selectedCollege}
                selectedCollegeMeta={selectedCollegeMeta}
                onSelectCollege={handleSelectCollege}
                userCollegeId={userCollegeId}
                userCollegeName={userCollegeName}
                onSwitchToUserCollege={handleSwitchToUserCollege}
                verificationSlot={
                    user ? (
                        <LeaderboardVerificationPrompt
                            key={user.id || currentUsername || "authenticated-user"}
                            user={user}
                            platforms={platforms}
                            onVerified={handleSyncNow}
                        />
                    ) : undefined
                }
            />
        </div>
    );
};

export default LeaderboardPage;
