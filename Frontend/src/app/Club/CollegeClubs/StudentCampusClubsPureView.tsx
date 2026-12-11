import React, { useState, useMemo, useRef, useEffect } from "react";
import { Link } from "react-router-dom";
import {
    Building2,
    GraduationCap,
    Search,
    X,
    Radio,
    AlertCircle,
    Rocket,
    Share2,
    ArrowUpRight,
    SlidersHorizontal,
    Filter,
    Check,
    RotateCcw,
} from "lucide-react";
import type { CollegeClubItem } from "../../../utils/clubProfileApi";
import { ClubCard } from "../../../components/ClubCard/ClubCard";
import { ClubDetailModal } from "../../../components/ClubDetailModal";
import { InviteCampusLeadsModal } from "../../../components/InviteCampusLeadsModal";
import { NeoSelect } from "../../../components/NeoSelect";
import { SectionBottomIllustration } from "../../common/SectionBottomIllustration";
import { OrbixLoader } from "../../../components/ui/loader";

export interface StudentCampusClubsCollegeMeta {
    collegeName: string;
    collegeId?: string | null;
    collegeCity?: string | null;
    collegeState?: string | null;
    collegeAisheCode?: string | null;
}

export interface StudentCampusClubsPureViewProps {
    clubs: CollegeClubItem[];
    collegeData: StudentCampusClubsCollegeMeta;
    hasNoCollege?: boolean;
    loading?: boolean;
    error?: string | null;
    onRetry?: () => void;
    onOpenMobileSidebar?: () => void;
    disableRemoteModalFetch?: boolean;
    showcaseContent?: boolean;
    hideDirectoryControls?: boolean;
    showBottomIllustration?: boolean;
    headingAs?: "h1" | "h2";
    sectionClassName?: string;
}

const DEFAULT_SECTION_CLASS =
    "flex-1 w-full min-h-0 bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] overflow-y-auto scrollbar-none flex flex-col justify-between";

/**
 * Pure presentational Campus Clubs & Chapters view shared by the authenticated
 * `/clubs` route and the landing page showcase (zero Redux/RTK dependencies).
 */
export const StudentCampusClubsPureView: React.FC<StudentCampusClubsPureViewProps> = ({
    clubs,
    collegeData,
    hasNoCollege = false,
    loading = false,
    error = null,
    onRetry,
    onOpenMobileSidebar,
    disableRemoteModalFetch = false,
    showcaseContent = false,
    hideDirectoryControls = false,
    showBottomIllustration = true,
    headingAs = "h1",
    sectionClassName = DEFAULT_SECTION_CLASS,
}) => {
    const HeadingTag = headingAs;
    const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);

    // Filters and Search
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedCategory, setSelectedCategory] = useState<string>("all");
    const [onlyRecruiting, setOnlyRecruiting] = useState<boolean>(false);
    const [sortBy, setSortBy] = useState<"name" | "members" | "events" | "recent">("name");
    const [isFilterOpen, setIsFilterOpen] = useState(false);
    const filterContainerRef = useRef<HTMLDivElement>(null);

    // Close filter dropdown on outside click or Escape
    useEffect(() => {
        if (!isFilterOpen) return;
        const handleOutside = (e: MouseEvent) => {
            if (filterContainerRef.current && !filterContainerRef.current.contains(e.target as Node)) {
                setIsFilterOpen(false);
            }
        };
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setIsFilterOpen(false);
            }
        };
        document.addEventListener("mousedown", handleOutside);
        document.addEventListener("keydown", handleEscape);
        return () => {
            document.removeEventListener("mousedown", handleOutside);
            document.removeEventListener("keydown", handleEscape);
        };
    }, [isFilterOpen]);

    // Modal state for viewing expanded club details
    const [selectedClubForModal, setSelectedClubForModal] = useState<CollegeClubItem | null>(null);

    // Unique categories extracted from available clubs
    const availableCategories = useMemo(() => {
        const set = new Set<string>();
        clubs.forEach((c) => {
            if (c.category && c.category.trim()) {
                set.add(c.category.trim());
            }
        });
        return Array.from(set);
    }, [clubs]);

    // Filtered and Sorted Clubs
    const filteredClubs = useMemo(() => {
        const result = clubs.filter((c) => {
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase().trim();
                const matchName = c.name?.toLowerCase().includes(q);
                const matchSlug = c.slug?.toLowerCase().includes(q);
                const matchCategory = c.category?.toLowerCase().includes(q);
                const matchShort = c.shortDescription?.toLowerCase().includes(q);
                const matchAbout = c.about?.toLowerCase().includes(q);
                const matchTags = Array.isArray(c.focusAreas) && c.focusAreas.some((t) => t.toLowerCase().includes(q));

                if (!matchName && !matchSlug && !matchCategory && !matchShort && !matchAbout && !matchTags) {
                    return false;
                }
            }

            if (selectedCategory !== "all") {
                if (c.category?.toLowerCase() !== selectedCategory.toLowerCase()) {
                    return false;
                }
            }

            if (onlyRecruiting && c.recruitmentStatus !== "open") {
                return false;
            }

            return true;
        });

        result.sort((a, b) => {
            if (sortBy === "name") {
                return a.name.localeCompare(b.name);
            }
            if (sortBy === "members") {
                return (b.memberCount || 0) - (a.memberCount || 0);
            }
            if (sortBy === "events") {
                return (b.eventsCount || 0) - (a.eventsCount || 0);
            }
            if (sortBy === "recent") {
                const dateA = a.verifiedAt ? new Date(a.verifiedAt).getTime() : 0;
                const dateB = b.verifiedAt ? new Date(b.verifiedAt).getTime() : 0;
                return dateB - dateA;
            }
            return 0;
        });

        return result;
    }, [clubs, searchQuery, selectedCategory, onlyRecruiting, sortBy]);

    const recruitingCount = useMemo(() => {
        return clubs.filter((c) => c.recruitmentStatus === "open").length;
    }, [clubs]);

    const displayCollegeName = collegeData.collegeName || "Your College Campus";
    const hasActiveFilters = selectedCategory !== "all" || onlyRecruiting || sortBy !== "name";

    const resetFilters = () => {
        setSelectedCategory("all");
        setOnlyRecruiting(false);
        setSortBy("name");
    };

    return (
        <section
            aria-label="Campus Clubs and Chapters"
            className={sectionClassName}
        >
            <div className={`p-4 sm:p-6 lg:p-8 flex-1 space-y-6 ${showBottomIllustration ? "pb-[var(--mobile-dock-clearance)] lg:pb-8" : ""}`}>
                {/* Header Bar */}
                {!hideDirectoryControls && (
                    <header className="pb-5 border-b-2 border-black/55 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-3">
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
                                <div className="orbix-page-heading-icon p-2 rounded-xl bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center shrink-0">
                                    <Building2 className="w-5 h-5 text-black stroke-[2.5]" />
                                </div>
                                <HeadingTag className="text-2xl sm:text-3xl font-semibold text-black tracking-tight">
                                    Campus Clubs & Chapters
                                </HeadingTag>
                            </div>
                            <p className="text-xs sm:text-sm font-bold text-neutral-700">
                                {showcaseContent ? "Discover example student communities, technical chapters, and developer societies across institutions." : "Explore verified student organizations, technical chapters, and developer societies at your college."}
                            </p>
                        </div>

                        {/* Right Header Controls: Search Input + Icon-Only Filter Dropdown */}
                        {!hasNoCollege && (
                            <div className="w-full lg:w-auto lg:ml-auto flex items-center gap-2 shrink-0">
                                {/* Search Input */}
                                <div className="relative flex-1 lg:w-80 xl:w-96">
                                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 stroke-[2.5]" aria-hidden="true" />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Search by club name, category, or focus area..."
                                        aria-label="Search clubs by name, category, or focus area"
                                        className="w-full h-10 pl-9 pr-8 rounded-xl bg-white border-2 border-black shadow-[2px_2px_0px_#000] text-xs font-bold text-black placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-[#a2ff86] transition-all"
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery("")}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-black cursor-pointer p-0.5"
                                            aria-label="Clear search"
                                            title="Clear search"
                                        >
                                            <X className="w-3.5 h-3.5 stroke-[2.5]" />
                                        </button>
                                    )}
                                </div>

                                {/* Icon-Only Filter Trigger & Orbix Dropdown */}
                                <div className="relative shrink-0" ref={filterContainerRef}>
                                    <button
                                        type="button"
                                        onClick={() => setIsFilterOpen((prev) => !prev)}
                                        aria-label="Filter, sort, and invite leads"
                                        aria-expanded={isFilterOpen}
                                        aria-haspopup="dialog"
                                        title="Filters, sort & invite leads"
                                        className={`relative w-10 h-10 rounded-xl border-2 border-black shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0px_#000] flex items-center justify-center transition-all cursor-pointer ${isFilterOpen || hasActiveFilters
                                                ? "bg-[#a2ff86] text-black"
                                                : "bg-[#FAF6EE] hover:bg-white text-black"
                                            }`}
                                    >
                                        <Filter className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                                        {hasActiveFilters && (
                                            <span
                                                className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-black border border-white"
                                                aria-hidden="true"
                                            />
                                        )}
                                    </button>

                                    {isFilterOpen && (
                                        <div
                                            role="dialog"
                                            aria-label="Club filters, sorting, and actions"
                                            className="absolute right-0 top-full mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl bg-white border-2 border-black shadow-[5px_5px_0px_#000] p-3 space-y-3 z-[100]"
                                        >
                                            {/* Category Section */}
                                            <div className="space-y-1.5">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 flex items-center gap-1">
                                                        <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                                                        <span>Category</span>
                                                    </span>
                                                    {hasActiveFilters && (
                                                        <button
                                                            type="button"
                                                            onClick={resetFilters}
                                                            className="inline-flex items-center gap-1 text-[10px] font-black text-neutral-700 hover:text-black cursor-pointer"
                                                        >
                                                            <RotateCcw className="w-2.5 h-2.5 stroke-[2.5]" aria-hidden="true" />
                                                            <span>Reset</span>
                                                        </button>
                                                    )}
                                                </div>
                                                <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedCategory("all")}
                                                        className={`w-full px-3 py-2 text-xs rounded-xl cursor-pointer flex items-center justify-between gap-2 transition-colors select-none ${selectedCategory === "all"
                                                                ? "bg-[#a2ff86] text-black font-black border border-black shadow-[1px_1px_0px_#000]"
                                                                : "text-neutral-800 font-bold hover:bg-[#FAF6EE] hover:text-black border border-transparent"
                                                            }`}
                                                    >
                                                        <span className="truncate">All ({clubs.length})</span>
                                                        {selectedCategory === "all" && (
                                                            <Check className="w-3.5 h-3.5 stroke-[3] text-black shrink-0" aria-hidden="true" />
                                                        )}
                                                    </button>
                                                    {availableCategories.map((cat) => {
                                                        const count = clubs.filter((c) => c.category?.toLowerCase() === cat.toLowerCase()).length;
                                                        const isSelected = selectedCategory.toLowerCase() === cat.toLowerCase();
                                                        return (
                                                            <button
                                                                key={cat}
                                                                type="button"
                                                                onClick={() => setSelectedCategory(isSelected ? "all" : cat)}
                                                                className={`w-full px-3 py-2 text-xs rounded-xl cursor-pointer flex items-center justify-between gap-2 transition-colors select-none capitalize ${isSelected
                                                                        ? "bg-[#a2ff86] text-black font-black border border-black shadow-[1px_1px_0px_#000]"
                                                                        : "text-neutral-800 font-bold hover:bg-[#FAF6EE] hover:text-black border border-transparent"
                                                                    }`}
                                                            >
                                                                <span className="truncate">{cat} ({count})</span>
                                                                {isSelected && (
                                                                    <Check className="w-3.5 h-3.5 stroke-[3] text-black shrink-0" aria-hidden="true" />
                                                                )}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>

                                            {/* Recruitment Status Toggle */}
                                            <div className="pt-2.5 border-t border-black/15 space-y-1.5">
                                                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block">
                                                    Recruitment
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => setOnlyRecruiting((prev) => !prev)}
                                                    aria-pressed={onlyRecruiting}
                                                    className={`w-full px-3 py-2 text-xs rounded-xl cursor-pointer flex items-center justify-between gap-2 transition-colors select-none ${onlyRecruiting
                                                            ? "bg-[#a2ff86] text-black font-black border border-black shadow-[1px_1px_0px_#000]"
                                                            : "bg-[#FAF6EE] text-neutral-800 font-bold hover:bg-neutral-100 border border-black/25"
                                                        }`}
                                                >
                                                    <span className="flex items-center gap-2 truncate">
                                                        <Radio className={`w-3.5 h-3.5 shrink-0 ${onlyRecruiting ? "stroke-[3] text-black animate-pulse" : "text-neutral-600"}`} aria-hidden="true" />
                                                        <span>Recruiting Only{recruitingCount > 0 ? ` (${recruitingCount})` : ""}</span>
                                                    </span>
                                                    {onlyRecruiting && (
                                                        <Check className="w-3.5 h-3.5 stroke-[3] text-black shrink-0" aria-hidden="true" />
                                                    )}
                                                </button>
                                            </div>

                                            {/* Sort By using Redesigned NeoSelect */}
                                            <div className="pt-2.5 border-t border-black/15 space-y-1.5">
                                                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block">
                                                    Sort By
                                                </span>
                                                <NeoSelect
                                                    value={sortBy}
                                                    onChange={(v) => setSortBy(v as any)}
                                                    size="sm"
                                                    placement="bottom"
                                                    aria-label="Sort campus clubs"
                                                    options={[
                                                        { value: "name", label: "Sort: Name (A-Z)" },
                                                        { value: "members", label: "Sort: Most Members" },
                                                        { value: "events", label: "Sort: Most Events" },
                                                        { value: "recent", label: "Sort: Recently Verified" },
                                                    ]}
                                                />
                                            </div>

                                            {/* Invite Leads Action */}
                                            <div className="pt-2.5 border-t-2 border-black/15">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsFilterOpen(false);
                                                        setIsInviteModalOpen(true);
                                                    }}
                                                    className="w-full px-3 py-2 rounded-xl bg-[#FFE566] hover:bg-yellow-300 text-black border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer transition-transform active:translate-x-[1px] active:translate-y-[1px]"
                                                    title="Invite Campus Club Leads"
                                                >
                                                    <Share2 className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                                                    <span>Invite Leads</span>
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </header>
                )}

                {/* State: No College Affiliation Linked */}
                {hasNoCollege && (
                    <div className="p-6 sm:p-8 rounded-2xl bg-[#FFE566]/20 border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                        <div className="flex items-start gap-3.5">
                            <div className="p-2.5 rounded-xl bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] flex-shrink-0">
                                <GraduationCap className="w-6 h-6 text-black stroke-[2.5]" />
                            </div>
                            <div className="space-y-1">
                                <h3 className="text-lg font-semibold text-black">
                                    Link Your College to Discover Campus Clubs
                                </h3>
                                <p className="text-xs sm:text-sm font-medium text-neutral-700 leading-relaxed max-w-2xl">
                                    You haven't set your college affiliation yet. Once you connect your college, you'll be able to see all verified chapters, technical communities, and developer societies at your campus.
                                </p>
                            </div>
                        </div>

                        <div className="pt-2 flex items-center gap-3">
                            <Link
                                to="/profile"
                                className="px-5 py-2.5 rounded-xl bg-[#a2ff86] text-black hover:bg-[#8ee673] border-2 border-black text-xs font-black shadow-[3px_3px_0px_#000] flex items-center gap-2 transition-transform active:translate-x-[1px] active:translate-y-[1px]"
                            >
                                <span>Set College in Profile</span>
                                <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                            </Link>
                        </div>
                    </div>
                )}

                {/* State: Error */}
                {error && (
                    <div className="p-4 rounded-2xl bg-rose-50 border-2 border-black shadow-[3px_3px_0px_#000] flex items-center justify-between gap-3 text-rose-900 text-xs font-bold">
                        <div className="flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                            <span>{error}</span>
                        </div>
                        {onRetry && (
                            <button
                                type="button"
                                onClick={onRetry}
                                className="px-3 py-1 rounded-lg bg-rose-200 text-black border border-black font-black hover:bg-rose-300 cursor-pointer"
                            >
                                Retry
                            </button>
                        )}
                    </div>
                )}

                {/* State: Loading Skeletons */}
                {loading && (
                    <div className="py-20 flex flex-col items-center justify-center gap-4 text-center">
                        <OrbixLoader size="lg" />
                        <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
                            Discovering campus communities & verified chapters...
                        </span>
                    </div>
                )}

                {/* State: When 0 clubs are registered in this college */}
                {!loading && !hasNoCollege && clubs.length === 0 && (
                    <div className="p-6 sm:p-8 rounded-2xl bg-white border-2 border-black shadow-[5px_5px_0px_#000] relative overflow-hidden space-y-5">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                            <div className="space-y-2 max-w-2xl">
                                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFE566] border border-black text-xs font-black text-black uppercase tracking-wider shadow-[1.5px_1.5px_0px_#000]">
                                    <Rocket className="w-3.5 h-3.5 stroke-[2.5]" />
                                    <span>Pioneer Campus</span>
                                </div>
                                <h3 className="text-xl sm:text-2xl font-semibold text-black tracking-tight">
                                    No Student Organizations on Campus Yet!
                                </h3>
                                <p className="text-xs sm:text-sm text-neutral-700 font-medium leading-relaxed">
                                    Currently, no student clubs or developer chapters from <strong className="text-black">{displayCollegeName}</strong> have registered on Orbix yet. Are you a club lead, technical head, or community organizer? Register your student organization to launch your official campus presence on Orbix!
                                </p>
                            </div>

                            <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setIsInviteModalOpen(true)}
                                    className="px-4 py-2.5 rounded-xl bg-[#a2ff86] text-black hover:bg-[#8ee673] border-2 border-black font-black text-xs shadow-[2.5px_2.5px_0px_#000] flex items-center gap-2 cursor-pointer transition-transform active:translate-x-[1px] active:translate-y-[1px]"
                                >
                                    <Share2 className="w-4 h-4 stroke-[2.5]" />
                                    <span>Invite Campus Leads</span>
                                </button>

                                <Link
                                    to={`/auth/signup?tab=club&ref=campus-invite&college=${encodeURIComponent(displayCollegeName)}${collegeData.collegeId ? `&collegeId=${encodeURIComponent(collegeData.collegeId)}` : ""}`}
                                    className="px-4 py-2.5 rounded-xl bg-[#FFE566] hover:bg-yellow-300 text-black border-2 border-black font-black text-xs shadow-[2.5px_2.5px_0px_#000] flex items-center gap-1.5 cursor-pointer"
                                >
                                    <span>Register a Club</span>
                                    <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                                </Link>
                            </div>
                        </div>
                    </div>
                )}

                {/* State: Filter Results Empty */}
                {!loading && clubs.length > 0 && filteredClubs.length === 0 && (
                    <div className="p-8 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] text-center space-y-3">
                        <div className="w-12 h-12 rounded-xl bg-[#FAF6EE] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center mx-auto text-neutral-500">
                            <Search className="w-5 h-5 stroke-[2.5]" />
                        </div>
                        <h4 className="text-base font-semibold text-black">No clubs match your filters</h4>
                        <p className="text-xs text-neutral-600 font-medium max-w-sm mx-auto">
                            {searchQuery.trim()
                                ? `We couldn't find any student organizations matching "${searchQuery}". Try searching with different keywords or clear the filters.`
                                : "We couldn't find any student organizations matching your active filters. Try resetting your category or recruitment filters."}
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                setSearchQuery("");
                                resetFilters();
                            }}
                            className="px-4 py-2 rounded-xl bg-[#a2ff86] text-black hover:bg-[#8ee673] border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] cursor-pointer"
                        >
                            Reset All Filters
                        </button>
                    </div>
                )}

                {/* Clubs Grid Listing */}
                {!loading && filteredClubs.length > 0 && (
                    <div className="space-y-4">
                        {!hideDirectoryControls && (
                            <div className="flex items-center justify-between px-1">
                                <span className="text-xs font-bold text-neutral-600">
                                    Showing <strong>{filteredClubs.length}</strong> of <strong>{clubs.length}</strong> student organization{clubs.length === 1 ? "" : "s"} {showcaseContent ? "· Illustrative examples" : <>at <strong className="text-black">{displayCollegeName}</strong></>}
                                </span>
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                            {filteredClubs.map((clubItem) => (
                                <ClubCard
                                    key={clubItem.id}
                                    club={clubItem}
                                    onSelect={(selected) => setSelectedClubForModal(selected)}
                                    showCampusName={false}
                                />
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Expanded Club Detail Modal */}
            <ClubDetailModal
                club={selectedClubForModal}
                isOpen={!!selectedClubForModal}
                onClose={() => setSelectedClubForModal(null)}
                disableRemoteFetch={disableRemoteModalFetch}
            />

            {/* Invite Campus Leads Modal */}
            <InviteCampusLeadsModal
                isOpen={isInviteModalOpen}
                onClose={() => setIsInviteModalOpen(false)}
                collegeName={displayCollegeName}
                collegeId={collegeData.collegeId}
            />

            {/* Bottom Neo-Brutalist Illustration */}
            {showBottomIllustration && (
                <SectionBottomIllustration alt="Clubs illustration" />
            )}
        </section>
    );
};

export default StudentCampusClubsPureView;
