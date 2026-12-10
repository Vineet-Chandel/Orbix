import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles, Building2, Trophy, ArrowUpRight } from "lucide-react";
import { LeaderboardHeader } from "./LeaderboardHeader";
import { CollegeSelector } from "./CollegeSelector";
import { LeaderboardPodium } from "./LeaderboardPodium";
import { LeaderboardTable } from "./LeaderboardTable";
import { LeaderboardPagination } from "./LeaderboardPagination";
import { AlgorithmModal } from "./AlgorithmModal";
import { SectionBottomIllustration } from "../common/SectionBottomIllustration";
import type {
    LeaderboardEntry,
    LeaderboardMetadata,
    ParticipatingCollege,
} from "./types";

export interface LeaderboardViewProps {
    activeTab: "global" | "college";
    onTabChange: (tab: "global" | "college") => void;
    searchQuery: string;
    onSearchChange: (q: string) => void;
    debouncedSearch?: string;
    filter?: "all" | "verified";
    onFilterChange?: (filter: "all" | "verified") => void;
    period?: string;
    onPeriodChange?: (period: string) => void;
    onSyncNow: () => void;
    isSyncing?: boolean;
    isLoading?: boolean;
    metadata: LeaderboardMetadata | null;
    podium: LeaderboardEntry[];
    entries: LeaderboardEntry[];
    currentUserRank?: LeaderboardEntry | null;
    currentUsername?: string | null;
    page: number;
    limit: number;
    onPageChange: (page: number) => void;
    participatingColleges: ParticipatingCollege[];
    collegesRepresentedCount: number;
    selectedCollege: ParticipatingCollege | null;
    selectedCollegeMeta?: {
        id: string;
        name?: string | null;
        officialName?: string | null;
        city?: string | null;
    } | null;
    onSelectCollege: (college: ParticipatingCollege) => void;
    userCollegeId?: string | null;
    userCollegeName?: string | null;
    onSwitchToUserCollege?: () => void;
    onOpenMobileSidebar?: () => void;
    verificationSlot?: React.ReactNode;
    showLinkCollegePrompt?: boolean;
    disableRemoteCollegeSearch?: boolean;
    showBottomIllustration?: boolean;
    headingAs?: "h1" | "h2";
    sectionClassName?: string;
}

const DEFAULT_SECTION_CLASS =
    "flex-1 w-full min-h-0 bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] overflow-y-auto scrollbar-none flex flex-col justify-between";

/**
 * Pure presentational Leaderboard view shared by the authenticated `/leaderboard`
 * route and the landing page showcase (zero Redux/RTK/network dependencies).
 */
export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
    activeTab,
    onTabChange,
    searchQuery,
    onSearchChange,
    debouncedSearch = searchQuery,
    filter = "all",
    onFilterChange,
    period = "all",
    onPeriodChange,
    onSyncNow,
    isSyncing = false,
    isLoading = false,
    metadata,
    podium,
    entries,
    currentUserRank = null,
    currentUsername = null,
    page,
    limit,
    onPageChange,
    participatingColleges,
    collegesRepresentedCount,
    selectedCollege,
    selectedCollegeMeta = null,
    onSelectCollege,
    userCollegeId = null,
    userCollegeName = null,
    onSwitchToUserCollege,
    onOpenMobileSidebar,
    verificationSlot,
    showLinkCollegePrompt = true,
    disableRemoteCollegeSearch = false,
    showBottomIllustration = true,
    headingAs = "h1",
    sectionClassName = DEFAULT_SECTION_CLASS,
}) => {
    const [isAlgorithmModalOpen, setIsAlgorithmModalOpen] = useState(false);

    const isUserEnrolledInSelectedCollege = Boolean(
        selectedCollege?.id &&
            userCollegeId &&
            userCollegeId === selectedCollege.id
    );

    const activeCollegeLabel =
        selectedCollegeMeta?.name ||
        selectedCollege?.officialName ||
        selectedCollege?.name;

    return (
        <>
            <section
                aria-label="Global Leaderboard & College League"
                className={sectionClassName}
            >
                <div className={`p-4 sm:p-6 lg:p-8 flex-1 space-y-6 ${showBottomIllustration ? "pb-[var(--mobile-dock-clearance)] lg:pb-8" : ""}`}>
                    {/* HEADER: Search Bar on Left, Tabs on Right, Sync & Algorithm */}
                    <LeaderboardHeader
                        metadata={metadata}
                        activeTab={activeTab}
                        onTabChange={onTabChange}
                        collegesRepresentedCount={collegesRepresentedCount}
                        searchQuery={searchQuery}
                        onSearchChange={onSearchChange}
                        filter={filter}
                        onFilterChange={onFilterChange}
                        period={period}
                        onPeriodChange={onPeriodChange}
                        onSyncNow={onSyncNow}
                        isSyncing={isSyncing}
                        onOpenMobileSidebar={onOpenMobileSidebar}
                        onCounterClick={() => onTabChange("college")}
                        onOpenAlgorithm={() => setIsAlgorithmModalOpen(true)}
                        verificationSlot={verificationSlot}
                        headingAs={headingAs}
                    />

                    {/* COLLEGE LEAGUE CONTROLS: Autocomplete Selector */}
                    {activeTab === "college" && (
                        <div className="space-y-4">
                            <CollegeSelector
                                selectedCollege={selectedCollege}
                                onSelectCollege={onSelectCollege}
                                participatingColleges={participatingColleges}
                                collegesRepresentedCount={collegesRepresentedCount}
                                userCollegeId={userCollegeId}
                                userCollegeName={userCollegeName}
                                isLoading={isLoading}
                                onCounterClick={() => {}}
                                disableRemoteSearch={disableRemoteCollegeSearch}
                            />
                        </div>
                    )}

                    {/* GLOBAL LEADERBOARD: CURRENT USER RANKING STRIP */}
                    {activeTab === "global" && currentUserRank && (
                        <div className="p-4 sm:p-5 rounded-xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-center gap-3.5">
                                <div className="w-12 h-12 rounded-xl bg-[#a2ff86] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center font-mono font-black text-black text-lg">
                                    #{currentUserRank.rank}
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <span className="text-[10px] font-black text-neutral-500 uppercase tracking-wider">
                                            Your Global Rank
                                        </span>
                                        <span className="text-[10px] font-mono font-black text-black bg-[#FFE566] px-1.5 py-0.5 rounded border border-black shadow-[1px_1px_0px_#000]">
                                            Active
                                        </span>
                                    </div>
                                    <div className="flex items-baseline gap-2 mt-0.5">
                                        <span className="text-base font-black text-black">
                                            {currentUserRank.displayName}
                                        </span>
                                        <span className="text-xs font-mono font-bold text-neutral-500">
                                            @{currentUserRank.username}
                                        </span>
                                    </div>
                                    {currentUserRank.college && (
                                        <div className="flex items-center gap-1 text-[11px] font-bold text-neutral-600 mt-0.5">
                                            <Building2 className="w-3 h-3 text-neutral-500" />
                                            <span className="truncate max-w-[240px] sm:max-w-[360px]">
                                                {currentUserRank.college}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="flex items-center gap-5 self-end sm:self-auto">
                                <div className="text-right">
                                    <span className="text-[10px] text-neutral-500 font-black uppercase tracking-wider block">
                                        Orbix Score
                                    </span>
                                    <span className="text-2xl font-mono font-black text-black">
                                        {currentUserRank.score.toLocaleString()}
                                    </span>
                                </div>
                                <Link
                                    to={`/profile/u/${encodeURIComponent(currentUserRank.username)}`}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-black hover:bg-neutral-800 text-xs font-black text-white border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all cursor-pointer"
                                >
                                    <span>View Profile</span>
                                    <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                </Link>
                            </div>
                        </div>
                    )}

                    {/* COLLEGE LEAGUE: USER ENROLLED IN SELECTED COLLEGE STRIP */}
                    {activeTab === "college" &&
                        isUserEnrolledInSelectedCollege &&
                        currentUserRank?.collegeRank && (
                            <div className="p-4 sm:p-5 rounded-xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-center gap-3.5">
                                    <div className="w-12 h-12 rounded-xl bg-[#a2ff86] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center font-mono font-black text-black text-lg">
                                        #{currentUserRank.collegeRank}
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] font-black text-neutral-500 uppercase tracking-wider">
                                                Your College Rank
                                            </span>
                                            <span className="text-[10px] font-mono font-black text-black bg-[#FFE566] px-1.5 py-0.5 rounded border border-black shadow-[1px_1px_0px_#000]">
                                                {selectedCollege?.officialName}
                                            </span>
                                        </div>
                                        <div className="flex items-baseline gap-2 mt-0.5">
                                            <span className="text-base font-black text-black">
                                                {currentUserRank.displayName}
                                            </span>
                                            <span className="text-xs font-mono font-bold text-neutral-500">
                                                @{currentUserRank.username}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-5 self-end sm:self-auto">
                                    <div className="text-right">
                                        <span className="text-[10px] text-neutral-500 font-black uppercase tracking-wider block">
                                            Orbix Score
                                        </span>
                                        <span className="text-2xl font-mono font-black text-black">
                                            {currentUserRank.score.toLocaleString()}
                                        </span>
                                    </div>
                                    <Link
                                        to={`/profile/u/${encodeURIComponent(currentUserRank.username)}`}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-black hover:bg-neutral-800 text-xs font-black text-white border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all cursor-pointer"
                                    >
                                        <span>View Profile</span>
                                        <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                    </Link>
                                </div>
                            </div>
                        )}

                    {/* COLLEGE LEAGUE: PROMPT TO LINK COLLEGE IF USER HAS NONE */}
                    {activeTab === "college" &&
                        showLinkCollegePrompt &&
                        !userCollegeId && (
                            <div className="p-4 sm:p-5 rounded-xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-lg bg-[#FFE566] border-2 border-black flex items-center justify-center font-black text-black shrink-0 shadow-[1px_1px_0px_#000]">
                                        <Building2 className="w-5 h-5 stroke-[2.5]" />
                                    </div>
                                    <div>
                                        <h3 className="text-xs sm:text-sm font-semibold text-black">
                                            You haven't linked a college to your profile yet
                                        </h3>
                                        <p className="text-xs font-medium text-neutral-600 mt-0.5">
                                            Select any institution above to explore its campus standings, or link your college in your profile to represent your university.
                                        </p>
                                    </div>
                                </div>
                                <Link
                                    to="/profile"
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#a2ff86] text-black text-xs font-black uppercase tracking-wider border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all cursor-pointer whitespace-nowrap self-start sm:self-auto"
                                >
                                    <span>Link College in Profile</span>
                                    <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                </Link>
                            </div>
                        )}

                    {/* COLLEGE LEAGUE: USER HAS A DIFFERENT COLLEGE, VIEWING ANOTHER */}
                    {activeTab === "college" &&
                        userCollegeId &&
                        selectedCollege &&
                        !isUserEnrolledInSelectedCollege &&
                        onSwitchToUserCollege && (
                            <div className="p-3.5 rounded-xl bg-white border-2 border-black shadow-[2px_2px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                                <span className="font-bold text-neutral-700">
                                    Viewing{" "}
                                    <strong className="text-black">
                                        {selectedCollege.officialName}
                                    </strong>{" "}
                                    standings. Your enrolled campus is{" "}
                                    <strong className="text-black">
                                        {userCollegeName || "your college"}
                                    </strong>
                                    .
                                </span>
                                <button
                                    type="button"
                                    onClick={onSwitchToUserCollege}
                                    className="px-3.5 py-1.5 rounded-lg bg-black text-white text-xs font-black border-2 border-black hover:bg-neutral-800 transition-all shadow-[1px_1px_0px_#000] whitespace-nowrap cursor-pointer self-start sm:self-auto"
                                >
                                    Switch to My Campus Standings →
                                </button>
                            </div>
                        )}

                    {/* COLLEGE LEAGUE: NO COLLEGE SELECTED EMPTY STATE */}
                    {activeTab === "college" && !selectedCollege ? (
                        <div className="w-full rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] p-10 sm:p-14 text-center space-y-3">
                            <div className="w-12 h-12 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center mx-auto shadow-[2px_2px_0px_#000]">
                                <Building2 className="w-6 h-6 text-black stroke-[2.5]" />
                            </div>
                            <div className="space-y-1.5 max-w-md mx-auto">
                                <h3 className="text-base sm:text-lg font-semibold text-black">
                                    Choose an Institution to View Standings
                                </h3>
                                <p className="text-xs font-medium text-neutral-600">
                                    Use the searchable institution selector above to browse rankings across 38,400+ colleges or view participating campuses.
                                </p>
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* TOP-3 PODIUM: Visible on Page 1 when not actively filtering by search */}
                            {page === 1 && !debouncedSearch && podium.length > 0 && (
                                <div className="space-y-4 pt-2 pb-6">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <Sparkles className="w-4 h-4 text-black stroke-[2.5]" />
                                            <h3 className="text-xs font-semibold uppercase tracking-wider text-black">
                                                {activeTab === "college"
                                                    ? `${activeCollegeLabel || "College"} Podium Leaders`
                                                    : "Global Podium Leaders"}
                                            </h3>
                                        </div>
                                        <span className="text-[11px] font-mono font-bold text-neutral-600">
                                            Top 3 Ranked
                                        </span>
                                    </div>
                                    <LeaderboardPodium
                                        podium={podium}
                                        scope={activeTab}
                                    />
                                </div>
                            )}

                            {/* RANKING TABLE SECTION */}
                            <div className="space-y-4 pt-6 sm:pt-8 border-t-2 border-black/15">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2">
                                        <Trophy className="w-4 h-4 text-black stroke-[2.5]" />
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-black">
                                            {activeTab === "college"
                                                ? `${activeCollegeLabel || "College"} Standings`
                                                : "Global Standings"}
                                        </h3>
                                    </div>
                                    <span className="text-xs font-bold text-neutral-600">
                                        Deterministic tie-breaking: Score → Solved → Alphabetical
                                    </span>
                                </div>

                                {/* Full Table */}
                                <LeaderboardTable
                                    entries={entries}
                                    currentUsername={currentUsername}
                                    isLoading={isLoading}
                                    scope={activeTab}
                                    selectedCollegeName={activeCollegeLabel}
                                    onOpenAlgorithm={() => setIsAlgorithmModalOpen(true)}
                                />

                                {/* Pagination Bar */}
                                <LeaderboardPagination
                                    currentPage={page}
                                    totalPages={metadata?.totalPages ?? 1}
                                    totalCoders={metadata?.totalCoders ?? 0}
                                    pageSize={limit}
                                    onPageChange={onPageChange}
                                    isLoading={isLoading}
                                />
                            </div>
                        </>
                    )}
                </div>

                {/* Bottom Full-Width Illustration */}
                {showBottomIllustration && (
                    <SectionBottomIllustration alt="Leaderboard workspace illustration" />
                )}
            </section>

            {/* Authoritative Orbix Score Algorithm Modal */}
            <AlgorithmModal
                isOpen={isAlgorithmModalOpen}
                onClose={() => setIsAlgorithmModalOpen(false)}
            />
        </>
    );
};

export default LeaderboardView;
