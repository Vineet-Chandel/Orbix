import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import {
    Trophy,
    GraduationCap,
    Medal,
    ArrowRight,
    BookOpen,
} from "lucide-react";
import { LeaderboardView } from "../../../../app/Leaderboard/LeaderboardView";
import { LeaderboardPodium } from "../../../../app/Leaderboard/LeaderboardPodium";
import { LeaderboardTable } from "../../../../app/Leaderboard/LeaderboardTable";
import { AlgorithmModal } from "../../../../app/Leaderboard/AlgorithmModal";
import type {
    LeaderboardEntry,
    ParticipatingCollege,
    LeaderboardMetadata,
} from "../../../../app/Leaderboard/types";

const DEMO_PARTICIPATING_COLLEGES: ParticipatingCollege[] = [
    {
        id: "iitd",
        name: "IIT Delhi",
        officialName: "Indian Institute of Technology Delhi (IIT Delhi)",
        city: "New Delhi",
        state: "Delhi",
        aisheCode: "U-0108",
        totalCoders: 820,
        topScore: 2985,
    },
    {
        id: "bits",
        name: "BITS Pilani",
        officialName: "BITS Pilani, Pilani Campus",
        city: "Pilani",
        state: "Rajasthan",
        aisheCode: "U-0391",
        totalCoders: 1140,
        topScore: 2870,
    },
    {
        id: "iiith",
        name: "IIIT Hyderabad",
        officialName: "IIIT Hyderabad",
        city: "Hyderabad",
        state: "Telangana",
        aisheCode: "U-0013",
        totalCoders: 650,
        topScore: 2795,
    },
    {
        id: "nsut",
        name: "NSUT Delhi",
        officialName: "Netaji Subhas University of Technology (NSUT)",
        city: "New Delhi",
        state: "Delhi",
        aisheCode: "U-0118",
        totalCoders: 740,
        topScore: 2740,
    },
    {
        id: "nitt",
        name: "NIT Trichy",
        officialName: "NIT Tiruchirappalli (NIT Trichy)",
        city: "Tiruchirappalli",
        state: "Tamil Nadu",
        aisheCode: "U-0467",
        totalCoders: 890,
        topScore: 2680,
    },
    {
        id: "dtu",
        name: "DTU Delhi",
        officialName: "Delhi Technological University (DTU)",
        city: "New Delhi",
        state: "Delhi",
        aisheCode: "U-0100",
        totalCoders: 980,
        topScore: 2610,
    },
];

const DEMO_LEADERBOARD_ENTRIES: LeaderboardEntry[] = [
    {
        rank: 1,
        collegeRank: 1,
        userId: "demo-1",
        username: "aradhy_bajpai",
        displayName: "Aradhy Bajpai",
        avatarUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1793855185/acd4f9fe-0a0a-426a-a7f6-04a3983935f7.png",
        college: "Indian Institute of Technology Delhi (IIT Delhi)",
        collegeId: "iitd",
        collegeCity: "New Delhi",
        collegeState: "Delhi",
        isVerified: true,
        score: 2985,
        totalSolved: 2410,
        totalContests: 114,
        streak: 420,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2680, tier: "Guardian", color: "#D97706" },
            codeforces: { rating: 2410, tier: "Grandmaster", color: "#E02424" },
            codechef: { rating: 2540, tier: "7★", color: "#854D0E" },
        },
    },
    {
        rank: 2,
        collegeRank: 1,
        userId: "demo-2",
        username: "krishna_tripathi",
        displayName: "Krishna Tripathi",
        avatarUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1793855116/5985c311-0778-41af-b034-da3ddb26a12a.png",
        college: "BITS Pilani, Pilani Campus",
        collegeId: "bits",
        collegeCity: "Pilani",
        collegeState: "Rajasthan",
        isVerified: true,
        score: 2870,
        totalSolved: 2180,
        totalContests: 98,
        streak: 365,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2510, tier: "Guardian", color: "#D97706" },
            codeforces: { rating: 2240, tier: "Master", color: "#E02424" },
        },
    },
    {
        rank: 3,
        collegeRank: 1,
        userId: "demo-3",
        username: "sadaf",
        displayName: "Sadaf",
        avatarUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1793855089/5f5bf665-8bf8-442b-853f-5955d38e1496.png",
        college: "IIIT Hyderabad",
        collegeId: "iiith",
        collegeCity: "Hyderabad",
        collegeState: "Telangana",
        isVerified: true,
        score: 2795,
        totalSolved: 1940,
        totalContests: 86,
        streak: 290,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2460, tier: "Guardian", color: "#D97706" },
            codeforces: { rating: 2080, tier: "Candidate Master", color: "#E02424" },
        },
    },
    {
        rank: 4,
        collegeRank: 1,
        userId: "demo-4",
        username: "Vineet-Chandel",
        displayName: "Vineet Chandel",
        avatarUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1793856371/3343c8a5-4542-48d3-9e84-06e5da152a89.png",
        college: "Netaji Subhas University of Technology (NSUT)",
        collegeId: "nsut",
        collegeCity: "New Delhi",
        collegeState: "Delhi",
        isVerified: true,
        score: 2740,
        totalSolved: 1820,
        totalContests: 79,
        streak: 310,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2340, tier: "Guardian", color: "#D97706" },
            codeforces: { rating: 2045, tier: "Candidate Master", color: "#E02424" },
        },
    },
    {
        rank: 5,
        collegeRank: 1,
        userId: "demo-5",
        username: "rahul_tripathi",
        displayName: "Rahul Tripathi",
        avatarUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1793857750/e0c28c7f-b6b1-4154-9a6e-46785aa15f27.png",
        college: "NIT Tiruchirappalli (NIT Trichy)",
        collegeId: "nitt",
        collegeCity: "Tiruchirappalli",
        collegeState: "Tamil Nadu",
        isVerified: true,
        score: 2680,
        totalSolved: 1730,
        totalContests: 72,
        streak: 245,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2280, tier: "Knight", color: "#D97706" },
            codeforces: { rating: 1890, tier: "Expert", color: "#E02424" },
        },
    },
    {
        rank: 6,
        collegeRank: 1,
        userId: "demo-6",
        username: "ambuj_singh",
        displayName: "Ambuj Singh",
        avatarUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1793857839/11c273cc-5eb3-48ba-95eb-d812fb1edbc3.png",
        college: "Delhi Technological University (DTU)",
        collegeId: "dtu",
        collegeCity: "New Delhi",
        collegeState: "Delhi",
        isVerified: true,
        score: 2610,
        totalSolved: 1620,
        totalContests: 64,
        streak: 198,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2210, tier: "Knight", color: "#D97706" },
            codeforces: { rating: 1840, tier: "Expert", color: "#E02424" },
        },
    },
    {
        rank: 7,
        collegeRank: 2,
        userId: "demo-7",
        username: "aarav_mehta",
        displayName: "Aarav Mehta",
        avatarUrl: null,
        college: "Indian Institute of Technology Delhi (IIT Delhi)",
        collegeId: "iitd",
        collegeCity: "New Delhi",
        collegeState: "Delhi",
        isVerified: true,
        score: 2565,
        totalSolved: 1580,
        totalContests: 61,
        streak: 184,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2180, tier: "Knight", color: "#D97706" },
            codeforces: { rating: 1795, tier: "Expert", color: "#E02424" },
            atcoder: { rating: 1480, tier: "Cyan", color: "#0284C7" },
        },
    },
    {
        rank: 8,
        collegeRank: 2,
        userId: "demo-8",
        username: "ishita_verma",
        displayName: "Ishita Verma",
        avatarUrl: null,
        college: "BITS Pilani, Pilani Campus",
        collegeId: "bits",
        collegeCity: "Pilani",
        collegeState: "Rajasthan",
        isVerified: true,
        score: 2510,
        totalSolved: 1510,
        totalContests: 57,
        streak: 162,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2145, tier: "Knight", color: "#D97706" },
            codeforces: { rating: 1740, tier: "Expert", color: "#E02424" },
        },
    },
    {
        rank: 9,
        collegeRank: 2,
        userId: "demo-9",
        username: "rohan_kapoor",
        displayName: "Rohan Kapoor",
        avatarUrl: null,
        college: "IIIT Hyderabad",
        collegeId: "iiith",
        collegeCity: "Hyderabad",
        collegeState: "Telangana",
        isVerified: true,
        score: 2475,
        totalSolved: 1460,
        totalContests: 52,
        streak: 149,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2105, tier: "Knight", color: "#D97706" },
            codechef: { rating: 2040, tier: "5★", color: "#854D0E" },
        },
    },
    {
        rank: 10,
        collegeRank: 3,
        userId: "demo-10",
        username: "devansh_nair",
        displayName: "Devansh Nair",
        avatarUrl: null,
        college: "Indian Institute of Technology Delhi (IIT Delhi)",
        collegeId: "iitd",
        collegeCity: "New Delhi",
        collegeState: "Delhi",
        isVerified: true,
        score: 2420,
        totalSolved: 1390,
        totalContests: 48,
        streak: 131,
        updatedAt: "2026-12-07T00:00:00Z",
        platformRatings: {
            leetcode: { rating: 2060, tier: "Knight", color: "#D97706" },
            codeforces: { rating: 1690, tier: "Expert", color: "#E02424" },
        },
    },
];

const DEMO_PAGE_SIZE = 6;

export interface LeaderboardShowcaseProps {
    embedded?: boolean;
}

export const LeaderboardShowcase: React.FC<LeaderboardShowcaseProps> = ({ embedded = false }) => {
    const [activeTab, setActiveTab] = useState<"global" | "college">("global");
    const [selectedCollege, setSelectedCollege] = useState<ParticipatingCollege>(
        DEMO_PARTICIPATING_COLLEGES[0]
    );
    const [searchQuery, setSearchQuery] = useState("");
    const [page, setPage] = useState(1);
    const [isSyncing, setIsSyncing] = useState(false);
    const [isPreviewAlgorithmOpen, setIsPreviewAlgorithmOpen] = useState(false);

    const handleTabChange = (tab: "global" | "college") => {
        setActiveTab(tab);
        setPage(1);
    };

    const handleSearchChange = (q: string) => {
        setSearchQuery(q);
        setPage(1);
    };

    const handleSelectCollege = (college: ParticipatingCollege) => {
        setSelectedCollege(college);
        setPage(1);
    };

    const handleSyncNow = () => {
        if (isSyncing) return;
        setIsSyncing(true);
        setTimeout(() => setIsSyncing(false), 450);
    };

    // Filter dataset by active tab and search query
    const scopedEntries = useMemo(() => {
        const base =
            activeTab === "college"
                ? DEMO_LEADERBOARD_ENTRIES.filter((entry) => entry.collegeId === selectedCollege.id)
                : DEMO_LEADERBOARD_ENTRIES;

        // Re-index collegeRank cleanly when viewing a single campus
        const reindexed =
            activeTab === "college"
                ? base.map((entry, idx) => ({ ...entry, collegeRank: idx + 1 }))
                : base;

        const q = searchQuery.trim().toLowerCase();
        if (!q) return reindexed;

        return reindexed.filter(
            (entry) =>
                entry.displayName.toLowerCase().includes(q) ||
                entry.username.toLowerCase().includes(q) ||
                (entry.college && entry.college.toLowerCase().includes(q)) ||
                (entry.collegeCity && entry.collegeCity.toLowerCase().includes(q))
        );
    }, [activeTab, selectedCollege.id, searchQuery]);

    const podium = useMemo(() => scopedEntries.slice(0, 3), [scopedEntries]);

    const totalCoders = scopedEntries.length;
    const totalPages = Math.max(1, Math.ceil(totalCoders / DEMO_PAGE_SIZE));
    const safePage = Math.min(page, totalPages);

    const pagedEntries = useMemo(() => {
        const start = (safePage - 1) * DEMO_PAGE_SIZE;
        return scopedEntries.slice(start, start + DEMO_PAGE_SIZE);
    }, [scopedEntries, safePage]);

    const metadata: LeaderboardMetadata = useMemo(
        () => ({
            title: activeTab === "global" ? "Global Ranking" : "College League",
            description: "Real-time cross-platform leaderboard evaluated by the Orbix Algorithm",
            period: "all",
            totalCoders,
            page: safePage,
            limit: DEMO_PAGE_SIZE,
            totalPages,
            collegesRepresentedCount: DEMO_PARTICIPATING_COLLEGES.length,
            lastUpdated: "2026-12-07T00:00:00Z",
        }),
        [activeTab, totalCoders, safePage, totalPages]
    );

    const showcaseSectionClass = `${
        embedded
            ? "w-full rounded-2xl shadow-[5px_5px_0px_#000]"
            : "w-[96%] sm:w-[94%] max-w-[1550px] mx-auto rounded-[18px] sm:rounded-[24px] lg:rounded-[30px] shadow-[8px_8px_0px_#000]"
    } bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] border-2 border-black relative z-10 flex flex-col justify-between text-neutral-900`;

    return (
        <section
            className={`relative w-full bg-[#FAF6EE] text-neutral-900 overflow-x-clip font-sans select-none ${
                embedded
                    ? "py-6 sm:py-8 px-2.5 sm:px-5 rounded-2xl border-2 border-black shadow-[4px_4px_0_#000]"
                    : "py-16 sm:py-24 px-0"
            }`}
        >
            {/* Warm, eye-friendly dot grid matching Orbix platform canvas */}
            <div className="absolute inset-0 bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:20px_20px] pointer-events-none -z-10 opacity-70" />

            {/* SECTION HEADER */}
            <div
                className={
                    embedded
                        ? "w-full mx-auto mb-8 sm:mb-10"
                        : "w-[96%] sm:w-[94%] max-w-[1550px] mx-auto mb-12 sm:mb-16 px-4 sm:px-0"
                }
            >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
                    {/* Left Column: Bold Headline & Redirections */}
                    <div className="lg:col-span-6 space-y-6">
                        <h2
                            className={
                                embedded
                                    ? "text-3xl sm:text-5xl font-black text-black tracking-tight leading-[1.08]"
                                    : "text-4xl sm:text-6xl md:text-7xl font-black text-black tracking-tight leading-[1.08]"
                            }
                        >
                            See where you
                            <br />
                            <span className="inline-block mt-3 bg-[#FFE566] text-black px-5 sm:px-8 py-1.5 sm:py-2.5 rounded-2xl font-black -rotate-1 border-2 border-black shadow-[4px_4px_0px_#000]">
                                really stand
                            </span>
                        </h2>

                        <p className="text-neutral-700 font-medium text-base sm:text-lg md:text-xl max-w-xl leading-relaxed">
                            A live leaderboard across every platform. Every sync moves you up.
                        </p>

                        {!embedded && (
                            <div className="flex flex-wrap items-center gap-4 pt-2">
                                <Link
                                    to="/leaderboard"
                                    className="inline-flex items-center gap-2 text-base sm:text-lg font-black text-black hover:text-neutral-800 transition-colors group cursor-pointer"
                                    title="Open Orbix Leaderboard"
                                >
                                    <span className="underline decoration-4 underline-offset-4 decoration-[#FFE566] group-hover:decoration-black">
                                        Open the leaderboard
                                    </span>
                                    <ArrowRight className="w-5 h-5 text-black group-hover:translate-x-1.5 transition-transform stroke-[2.5]" />
                                </Link>

                                <span className="text-black/30 hidden sm:inline">•</span>

                                <Link
                                    to="/docs/orbix-score-algorithm"
                                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-neutral-600 hover:text-black transition-colors"
                                    title="Read Orbix Score Algorithm Documentation"
                                >
                                    <BookOpen className="w-3.5 h-3.5" />
                                    <span>Orbix Score Algorithm Docs →</span>
                                </Link>
                            </div>
                        )}
                    </div>

                    {/* Right Column: 3 Feature Cards */}
                    <div className="lg:col-span-6 space-y-4">
                        <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] hover:shadow-[6px_6px_0px_#000] transition-all">
                            <div className="flex items-start gap-4">
                                <div className="w-12 h-12 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center shrink-0 shadow-[2px_2px_0px_#000]">
                                    <Trophy className="w-6 h-6 text-black stroke-[2.5]" />
                                </div>
                                <div className="space-y-1 min-w-0">
                                    <h3 className="text-base sm:text-lg font-semibold text-black tracking-tight">
                                        Orbix Score
                                    </h3>
                                    <p className="text-xs sm:text-sm text-neutral-600 font-medium leading-relaxed">
                                        One number for your whole profile. Hard problems and contests count the most.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] hover:shadow-[6px_6px_0px_#000] transition-all">
                            <div className="flex items-start gap-4">
                                <div className="w-12 h-12 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center shrink-0 shadow-[2px_2px_0px_#000]">
                                    <GraduationCap className="w-6 h-6 text-black stroke-[2.5]" />
                                </div>
                                <div className="space-y-1 min-w-0">
                                    <h3 className="text-base sm:text-lg font-semibold text-black tracking-tight">
                                        College boards
                                    </h3>
                                    <p className="text-xs sm:text-sm text-neutral-600 font-medium leading-relaxed">
                                        See where you stand in your batch, not just the whole country. AISHE verified directories with 45,000+ campuses.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] hover:shadow-[6px_6px_0px_#000] transition-all">
                            <div className="flex items-start gap-4">
                                <div className="w-12 h-12 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center shrink-0 shadow-[2px_2px_0px_#000]">
                                    <Medal className="w-6 h-6 text-black stroke-[2.5]" />
                                </div>
                                <div className="space-y-1 min-w-0">
                                    <h3 className="text-base sm:text-lg font-semibold text-black tracking-tight">
                                        Ten ways to rank
                                    </h3>
                                    <p className="text-xs sm:text-sm text-neutral-600 font-medium leading-relaxed">
                                        Problems, contests, streaks, GitHub, or your rating on any platform. True cross-platform verification.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Keep the full interactive demo in documentation only. */}
            {embedded ? (
                <LeaderboardView
                    activeTab={activeTab}
                    onTabChange={handleTabChange}
                    searchQuery={searchQuery}
                    onSearchChange={handleSearchChange}
                    debouncedSearch={searchQuery}
                    filter="all"
                    onSyncNow={handleSyncNow}
                    isSyncing={isSyncing}
                    isLoading={false}
                    metadata={metadata}
                    podium={podium}
                    entries={pagedEntries}
                    currentUserRank={null}
                    currentUsername={null}
                    page={safePage}
                    limit={DEMO_PAGE_SIZE}
                    onPageChange={setPage}
                    participatingColleges={DEMO_PARTICIPATING_COLLEGES}
                    collegesRepresentedCount={DEMO_PARTICIPATING_COLLEGES.length}
                    selectedCollege={selectedCollege}
                    selectedCollegeMeta={selectedCollege}
                    onSelectCollege={handleSelectCollege}
                    showLinkCollegePrompt={false}
                    disableRemoteCollegeSearch={true}
                    showBottomIllustration={false}
                    headingAs="h2"
                    sectionClassName={showcaseSectionClass}
                />
            ) : (
                <section aria-label="Global leaderboard preview" className={showcaseSectionClass}>
                    <div className="p-4 sm:p-6 lg:p-8 flex-1 space-y-6">
                        <div className="pt-2 pb-6">
                            <LeaderboardPodium podium={DEMO_LEADERBOARD_ENTRIES.slice(0, 3)} scope="global" />
                        </div>
                        <div className="space-y-4 pt-6 sm:pt-8 border-t-2 border-black/15">
                            <div className="flex items-center gap-2">
                                <Trophy className="w-4 h-4 text-black stroke-[2.5]" />
                                <h3 className="text-xs font-semibold uppercase tracking-wider text-black">
                                    Global Standings
                                </h3>
                            </div>
                            <LeaderboardTable
                                entries={DEMO_LEADERBOARD_ENTRIES.slice(0, DEMO_PAGE_SIZE)}
                                scope="global"
                                onOpenAlgorithm={() => setIsPreviewAlgorithmOpen(true)}
                            />
                        </div>
                    </div>
                    {isPreviewAlgorithmOpen && (
                        <AlgorithmModal isOpen={isPreviewAlgorithmOpen} onClose={() => setIsPreviewAlgorithmOpen(false)} />
                    )}
                </section>
            )}
        </section>
    );
};

export default LeaderboardShowcase;
