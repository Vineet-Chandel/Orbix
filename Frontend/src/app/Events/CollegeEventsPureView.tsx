import React, { useEffect, useState, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import {
    Clock,
    Calendar,
    MapPin,
    Search,
    X,
    ExternalLink,
    Users,
    CheckCircle2,
    SlidersHorizontal,
    Filter,
    RotateCcw,
    Globe2,
    GraduationCap,
    Share2,
    Copy,
    Check,
    MessageCircle,
    ArrowUpRight,
    Trophy,
    Flame,
    Lock,
} from "lucide-react";
import { useToast } from "../../context/ToastContext";
import type { CollegeEventItem } from "../../api/collegeEventsApi";
import { EventActionRow, EngagementActionButtons } from "../../components/events/EventActionRow";
import { SectionBottomIllustration } from "../common/SectionBottomIllustration";
import { OrbixLoader } from "../../components/ui/loader";
import {
    PixelButton,
    type PixelButtonAnimation,
    type PixelButtonPresetColor,
} from "../../components/buttons";
import { HorizontalEventCarousel } from "./HorizontalEventCarousel";
import {
    isEventCompleted,
    isEventRegistrationClosed,
    partitionHubEvents,
    type HubTimeFilter,
} from "./collegeEventsHubUtils";
import {
    InviteCampusLeadsModal,
    getInviteUrl,
    getInviteMessageTemplates,
} from "../../components/InviteCampusLeadsModal";
import { IndiaMapBackdrop, CampusPillarsBackdrop } from "../../components/ScopeBackdrops";

export interface CollegeEventsPureViewProps {
    events: CollegeEventItem[];
    collegeName: string;
    collegeId?: string | null;
    hasNoCollege?: boolean;
    loading?: boolean;
    onOpenMobileSidebar?: () => void;
    onSelectEvent?: (ev: CollegeEventItem) => void;
    onInitiateRegistration?: (ev: CollegeEventItem) => void;
    onViewPass?: (ev: CollegeEventItem) => void;
    staticEngagement?: boolean;
    onToggleLike?: (ev: CollegeEventItem) => void;
    showBottomIllustration?: boolean;
    headingAs?: "h1" | "h2";
    sectionClassName?: string;
    extraModals?: React.ReactNode;
}

const DEFAULT_SECTION_CLASS =
    "flex-1 w-full min-w-0 min-h-0 bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] overflow-y-auto scrollbar-none flex flex-col justify-between";

/** Helper: is an event truly completed? */
export const checkEventIsCompleted = isEventCompleted;

/** Helper: has the registration deadline passed for this event? */
export const checkEventIsRegistrationClosed = isEventRegistrationClosed;

type EventFooterActionKind = "viewPass" | "register" | "details";

interface EventFooterActionConfig {
    label: string;
    color: PixelButtonPresetColor;
    animation: PixelButtonAnimation;
    action: EventFooterActionKind;
    title: string;
    iconLeft?: React.ReactNode;
    iconRight?: React.ReactNode;
    twinkling?: boolean;
}

/** Map event & user registration stage to a distinct PixelButton color, animation, and action. */
function getEventFooterAction(params: {
    isRegistered: boolean;
    isPending: boolean;
    isRejected: boolean;
    isCompleted: boolean;
    isRegClosed: boolean;
    isRegUpcoming: boolean;
    isPanIndia: boolean;
}): EventFooterActionConfig {
    if (params.isRegistered) {
        return {
            label: "View Pass",
            color: "lime",
            animation: "sparkle",
            action: "viewPass",
            title: "View your event pass",
            iconLeft: <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />,
            twinkling: true,
        };
    }
    if (params.isPending) {
        return {
            label: "Under Review",
            color: "yellow",
            animation: "wave",
            action: "details",
            title: "Application submitted to coordinators for review",
            iconLeft: <Clock className="w-3.5 h-3.5" aria-hidden="true" />,
            twinkling: true,
        };
    }
    if (params.isRejected) {
        return {
            label: "Re-Apply",
            color: "pink",
            animation: "gather",
            action: "register",
            title: "Application was not selected. Click to re-apply.",
            twinkling: true,
        };
    }
    if (params.isCompleted) {
        return {
            label: "Completed",
            color: "purple",
            animation: "orbit",
            action: "details",
            title: "Event completed — view event recap",
            twinkling: true,
        };
    }
    if (params.isRegClosed) {
        return {
            label: "Reg Closed",
            color: "red",
            animation: "matrix",
            action: "details",
            title: "Registrations closed — view event details",
            iconLeft: <Lock className="w-3 h-3" aria-hidden="true" />,
            twinkling: true,
        };
    }
    if (params.isRegUpcoming) {
        return {
            label: "Opens Soon",
            color: "cyan",
            animation: "aurora",
            action: "details",
            title: "Registrations open soon — view schedule",
            iconLeft: <Clock className="w-3 h-3" aria-hidden="true" />,
            twinkling: true,
        };
    }
    if (params.isPanIndia) {
        return {
            label: "Register",
            color: "orange",
            animation: "sparkle",
            action: "register",
            title: "Register for this national event",
            iconRight: <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />,
            twinkling: true,
        };
    }
    return {
        label: "Enroll Now",
        color: "blue",
        animation: "aurora",
        action: "register",
        title: "Enroll in this campus event",
        iconRight: <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />,
        twinkling: true,
    };
}

/**
 * Pure presentational College & National Events Hub view shared by the live
 * `/college-events` route and the landing page showcase (zero Redux/RTK calls).
 */
export const CollegeEventsPureView: React.FC<CollegeEventsPureViewProps> = ({
    events,
    collegeName,
    collegeId = null,
    hasNoCollege = false,
    loading = false,
    onOpenMobileSidebar,
    onSelectEvent,
    onInitiateRegistration,
    onViewPass,
    staticEngagement = false,
    onToggleLike,
    showBottomIllustration = true,
    headingAs = "h1",
    sectionClassName = DEFAULT_SECTION_CLASS,
    extraModals,
}) => {
    const HeadingTag = headingAs;
    const toast = useToast();
    const [searchQuery, setSearchQuery] = useState("");
    const [timeFilter, setTimeFilter] = useState<HubTimeFilter>("live");
    const [isFilterOpen, setIsFilterOpen] = useState(false);
    const filterContainerRef = useRef<HTMLDivElement>(null);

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

    // Invite leaders modal state
    const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
    const [inviteModalTab, setInviteModalTab] = useState<"wakeUpCall" | "official" | "panIndiaChallenge">("wakeUpCall");
    const [copiedWidgetLink, setCopiedWidgetLink] = useState(false);

    const checkIsLiveNow = (ev: CollegeEventItem): boolean => {
        if (checkEventIsCompleted(ev)) return false;
        const nowMs = new Date().getTime();
        const startsMs = new Date(ev.startsAt).getTime();
        if (isNaN(startsMs)) return false;
        return startsMs <= nowMs;
    };

    const checkIsToday = (ev: CollegeEventItem): boolean => {
        if (!ev.startsAt) return false;
        const startsDate = new Date(ev.startsAt);
        return startsDate.toDateString() === new Date().toDateString();
    };

    const checkIsRegistrationUpcoming = (ev: CollegeEventItem): boolean => {
        if (checkEventIsCompleted(ev)) return false;
        if (typeof ev.isRegistrationUpcoming === "boolean") return ev.isRegistrationUpcoming;
        if (ev.registrationStartsAt) {
            const startsMs = new Date(ev.registrationStartsAt).getTime();
            if (!isNaN(startsMs)) return startsMs > Date.now();
        }
        return false;
    };

    const hubData = useMemo(
        () =>
            partitionHubEvents({
                events,
                timeFilter,
                selectedClubId: "all",
                searchQuery,
            }),
        [events, timeFilter, searchQuery]
    );

    const {
        panIndiaEvents: filteredPanIndiaEvents,
        campusEvents: filteredCampusEvents,
        recentEvents: filteredRecentEvents,
        allFilteredEvents: filteredEvents,
        activeEventsCount,
        todayEventsCount,
        registrationClosedCount,
        completedCount,
        myRegisteredCount: myRegisteredEventsCount,
        panIndiaTotalCount,
        campusTotalCount,
        hasActiveOrClosedPool,
    } = hubData;

    const hasAnyPanIndia = panIndiaTotalCount > 0;
    const hasAnyCampus = campusTotalCount > 0;
    const shouldElevateCampus = !hasAnyPanIndia && hasAnyCampus;

    // Invite Helpers
    const inviteUrl = getInviteUrl(collegeName, collegeId);
    const templates = getInviteMessageTemplates(collegeName, inviteUrl);

    const handleCopyWidgetLink = async (e?: React.MouseEvent) => {
        e?.stopPropagation();
        try {
            await navigator.clipboard.writeText(inviteUrl);
            setCopiedWidgetLink(true);
            toast.success("College club invite link copied!", { title: "Link Copied" });
            setTimeout(() => setCopiedWidgetLink(false), 2200);
        } catch {
            toast.error("Failed to copy link.");
        }
    };

    const handleOpenInviteModal = (tab: "wakeUpCall" | "official" | "panIndiaChallenge" = "wakeUpCall") => {
        setInviteModalTab(tab);
        setIsInviteModalOpen(true);
    };

    // Shared Neo-Brutalist Event Card Renderer
    const renderEventCard = (ev: CollegeEventItem, isPanIndia: boolean) => {
        const isCompleted = checkEventIsCompleted(ev);
        const isLiveNow = checkIsLiveNow(ev);
        const isToday = checkIsToday(ev);
        const isRegClosed = checkEventIsRegistrationClosed(ev);
        const isRegUpcoming = checkIsRegistrationUpcoming(ev);
        const isRegistered =
            ev.registrationStatus === "registered" ||
            ev.registrationStatus === "attended" ||
            (ev.isRegistered && ev.registrationStatus !== "pending");
        const isPending = ev.registrationStatus === "pending" || ev.isPending;

        const venueText =
            ev.venueOrLocation ||
            (ev.locationType === "virtual"
                ? "Virtual National Arena"
                : ev.locationType === "hybrid"
                ? "Hybrid Session"
                : "Campus Hall");

        const teamFormatText = ev.isTeamEvent
            ? `${ev.minTeamSize || 2}–${ev.maxTeamSize || 4} Members`
            : "Individual Participation";

        const registrationsCount = ev.registrationsCount || 0;
        const footerAction = getEventFooterAction({
            isRegistered: Boolean(isRegistered),
            isPending: Boolean(isPending),
            isRejected: ev.registrationStatus === "rejected",
            isCompleted,
            isRegClosed,
            isRegUpcoming,
            isPanIndia,
        });

        const statusLabel = isCompleted
            ? "COMPLETED"
            : isRegClosed
            ? "CLOSED"
            : isRegUpcoming
            ? "OPENS SOON"
            : isLiveNow
            ? "LIVE NOW"
            : isToday
            ? "OPEN"
            : "OPEN";

        const statusBadgeClass = isCompleted
            ? "bg-neutral-100 text-neutral-600"
            : isRegClosed
            ? "bg-neutral-200 text-neutral-700"
            : isRegUpcoming
            ? "bg-[#FDE047] text-black"
            : "bg-[#86EFAC] text-black";

        return (
            <div
                key={ev.id}
                onClick={() => onSelectEvent?.(ev)}
                className="relative w-[min(85vw,336px)] sm:w-[340px] md:w-[356px] lg:w-[364px] shrink-0 snap-start group flex flex-col h-full rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] overflow-hidden cursor-pointer"
            >
                {/* Scope Architectural SVG Backdrop */}
                <div className="pointer-events-none select-none absolute inset-0 overflow-hidden z-0">
                    {isPanIndia ? (
                        <div className="absolute -right-6 -bottom-6 w-48 sm:w-56 h-48 sm:h-56 opacity-[0.06] group-hover:opacity-[0.13] transition-opacity duration-300 text-neutral-950">
                            <IndiaMapBackdrop className="w-full h-full object-contain" />
                        </div>
                    ) : (
                        <div className="absolute -right-4 -bottom-6 w-40 sm:w-48 h-40 sm:h-48 opacity-[0.07] group-hover:opacity-[0.14] transition-opacity duration-300 text-neutral-900">
                            <CampusPillarsBackdrop className="w-full h-full object-contain" />
                        </div>
                    )}
                </div>

                <div className="relative z-10 flex flex-col flex-1 min-w-0">
                    {/* Full-Width, Bottom-Rounded Unobstructed Artwork Banner */}
                    <div className="w-full aspect-[16/10] sm:aspect-[16/9] overflow-hidden bg-neutral-900 rounded-b-2xl border-b-2 border-black shrink-0">
                        {ev.coverImageUrl ? (
                            <img
                                src={ev.coverImageUrl}
                                alt={ev.title}
                                className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                        ) : (
                            <div className="w-full h-full bg-[#FAF8F5] flex items-center justify-center font-black text-neutral-400 text-sm px-4 text-center">
                                {ev.clubName}
                            </div>
                        )}
                    </div>

                    {/* Below-Banner Status & Social Row */}
                    <div className="px-4 pt-3 flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span
                                className={`px-2 py-0.5 rounded-md border border-black text-[10px] font-extrabold uppercase tracking-wider ${statusBadgeClass}`}
                            >
                                {statusLabel}
                            </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                            {staticEngagement ? (
                                <EngagementActionButtons
                                    resource="event"
                                    size="sm"
                                    variant="pill"
                                    likeCount={ev.likesCount}
                                    likedByViewer={Boolean(ev.hasLiked)}
                                    shareCount={ev.sharesCount || 0}
                                    onLike={() => onToggleLike?.(ev)}
                                    onShare={() => {
                                        if (typeof window !== "undefined") {
                                            const url = `${window.location.origin}/college-events/${ev.id}${ev.slug ? `/${ev.slug}` : ""}`;
                                            navigator.clipboard?.writeText(url).catch(() => {});
                                            toast.success("Event link copied!", { title: "Link Copied" });
                                        }
                                    }}
                                />
                            ) : (
                                <EventActionRow
                                    eventId={ev.id}
                                    eventTitle={ev.title}
                                    eventSummary={ev.summary || undefined}
                                    initialLikeCount={ev.likesCount}
                                    initialLiked={ev.hasLiked}
                                    initialShareCount={ev.sharesCount}
                                    size="sm"
                                    variant="pill"
                                />
                            )}
                        </div>
                    </div>

                    {/* Club, Title & Description */}
                    <div className="px-4 pt-2.5 min-w-0">
                        <div className="flex items-center gap-2 text-xs text-neutral-600 font-semibold min-w-0">
                            <Link
                                to={`/clubs/${ev.clubSlug}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-2 min-w-0 hover:text-black transition-colors"
                            >
                                {ev.clubLogoUrl ? (
                                    <img
                                        src={ev.clubLogoUrl}
                                        alt={ev.clubName}
                                        className="w-5 h-5 rounded-md border border-black object-cover shrink-0"
                                    />
                                ) : (
                                    <span className="w-5 h-5 rounded-md border border-black bg-[#86EFAC] flex items-center justify-center font-black text-[9px] text-black shrink-0">
                                        {ev.clubName.slice(0, 2).toUpperCase()}
                                    </span>
                                )}
                                <span className="truncate font-bold text-neutral-800">{ev.clubName}</span>
                            </Link>
                            <span aria-hidden="true" className="text-neutral-400">
                                •
                            </span>
                            <span suppressHydrationWarning className="shrink-0 whitespace-nowrap tabular-nums">
                                {new Date(ev.startsAt).toLocaleDateString("en-GB", {
                                    day: "numeric",
                                    month: "short",
                                })}
                            </span>
                        </div>

                        <h3 className="mt-1.5 text-base sm:text-lg font-black text-neutral-950 leading-snug line-clamp-2">
                            {ev.title}
                        </h3>
                        <p className="mt-1 text-xs sm:text-sm text-neutral-600 leading-relaxed line-clamp-2">
                            {ev.summary ||
                                ev.description ||
                                (isPanIndia ? "Compete against students across India." : "Join this chapter meetup on campus.")}
                        </p>
                    </div>

                    {/* Compact Logistics Box */}
                    <div className="mx-4 mt-3 mb-3.5 p-2.5 rounded-xl bg-[#FAF8F5]/90 border border-black/15 grid grid-cols-2 gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0 font-semibold text-neutral-700">
                        <Clock className="w-3.5 h-3.5 text-neutral-500 shrink-0" aria-hidden="true" />
                        <span suppressHydrationWarning className="truncate tabular-nums">
                            {new Date(ev.startsAt).toLocaleTimeString("en-GB", {
                                hour: "2-digit",
                                minute: "2-digit",
                            })}
                            {ev.endsAt && (
                                <span>
                                    {" "}
                                    –{" "}
                                    {new Date(ev.endsAt).toLocaleTimeString("en-GB", {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                    })}
                                </span>
                            )}
                        </span>
                    </div>

                    <div className="flex items-center gap-1.5 min-w-0 font-semibold text-neutral-700">
                        <MapPin className="w-3.5 h-3.5 text-neutral-500 shrink-0" aria-hidden="true" />
                        <span className="truncate">{venueText}</span>
                    </div>

                    <div className="col-span-2 pt-1.5 border-t border-black/10 flex items-center justify-between gap-2 font-semibold text-neutral-700">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                            <Users className="w-3.5 h-3.5 text-neutral-500 shrink-0" aria-hidden="true" />
                            <span className="truncate">{teamFormatText}</span>
                        </span>
                        {isPanIndia && isRegistered && (
                            <span className="text-[10px] font-bold text-emerald-700 inline-flex items-center gap-1 shrink-0">
                                <Check className="w-3 h-3 stroke-[2.5]" aria-hidden="true" />
                                <span>Synced</span>
                            </span>
                        )}
                    </div>
                </div>

                {/* Pinned Action Footer */}
                <div className="mt-auto px-4 py-3 border-t border-black/10 flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-neutral-600 tabular-nums truncate">
                        {registrationsCount === 0 ? "Be first to join" : `${registrationsCount} registered`}
                    </span>

                    <div className="flex items-center gap-1.5 shrink-0">
                        <PixelButton
                            type="button"
                            size="sm"
                            rounded="xl"
                            surface="brutal"
                            color={footerAction.color}
                            animation={footerAction.animation}
                            twinkling={footerAction.twinkling}
                            sparkRate={0.22}
                            iconLeft={footerAction.iconLeft}
                            iconRight={footerAction.iconRight}
                            title={footerAction.title}
                            onClick={(e) => {
                                e.stopPropagation();
                                if (footerAction.action === "viewPass") {
                                    onViewPass?.(ev);
                                } else if (footerAction.action === "register") {
                                    onInitiateRegistration?.(ev);
                                } else {
                                    onSelectEvent?.(ev);
                                }
                            }}
                            className="font-extrabold"
                        >
                            {footerAction.label}
                        </PixelButton>

                        {ev.registrationUrl && (
                            <a
                                href={ev.registrationUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="p-1.5 rounded-xl bg-white hover:bg-[#FAF8F5] text-black border border-black/30 hover:border-black transition-colors"
                                title="External RSVP / Portal Link"
                                aria-label="External RSVP or Portal Link"
                            >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                    )}
                </div>
            </div>
            </div>
            </div>
        );
    };

    const hasActiveFilters = timeFilter !== "live";

    const resetEventFilters = () => {
        setTimeFilter("live");
    };

    // SECTION 1: Pan-India National Arenas (Horizontal Scroll)
    const renderPanIndiaSection = () => (
        <HorizontalEventCarousel
            title="Inter-College Hackathons"
            items={filteredPanIndiaEvents}
            renderItem={(ev) => renderEventCard(ev, true)}
            emptyState={
                <div className="p-5 sm:p-6 rounded-2xl bg-white border-2 border-black text-center space-y-2">
                    <Globe2 className="w-7 h-7 text-neutral-400 mx-auto" />
                    <h4 className="text-sm font-semibold text-black">No Pan-India Events Match Current Filters</h4>
                    <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                        {searchQuery ? "Try refining your search keywords or clear your query." : "No active national arenas match this timeline view."}
                    </p>
                    {(hasActiveFilters || searchQuery.trim()) && (
                        <button
                            type="button"
                            onClick={() => {
                                setSearchQuery("");
                                resetEventFilters();
                            }}
                            className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#86EFAC] hover:bg-[#4ADE80] text-black border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] cursor-pointer"
                        >
                            <RotateCcw className="w-3 h-3 stroke-[2.5]" aria-hidden="true" />
                            <span>Reset Filters</span>
                        </button>
                    )}
                </div>
            }
        />
    );

    // SECTION 2: Campus Events (Horizontal Scroll)
    const renderCampusSection = () => (
        <HorizontalEventCarousel
            title="Campus Sessions"
            items={filteredCampusEvents}
            renderItem={(ev) => renderEventCard(ev, false)}
            emptyState={
                <div className="p-5 sm:p-6 rounded-2xl bg-white border-2 border-black text-center space-y-2">
                    <GraduationCap className="w-7 h-7 text-neutral-400 mx-auto" />
                    <h4 className="text-sm font-semibold text-black">No Campus Sessions Match Current Filters</h4>
                    <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                        {searchQuery ? "Try searching with different keywords." : "No club sessions scheduled for this timeline filter."}
                    </p>
                    {(hasActiveFilters || searchQuery.trim()) && (
                        <button
                            type="button"
                            onClick={() => {
                                setSearchQuery("");
                                resetEventFilters();
                            }}
                            className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#86EFAC] hover:bg-[#4ADE80] text-black border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] cursor-pointer"
                        >
                            <RotateCcw className="w-3 h-3 stroke-[2.5]" aria-hidden="true" />
                            <span>Reset Filters</span>
                        </button>
                    )}
                </div>
            }
        />
    );

    // SECTION 3: Most Recent Hackathons & Organized Events (Only shown when populated)
    const renderRecentSection = () => {
        if (filteredRecentEvents.length === 0) return null;
        return (
            <HorizontalEventCarousel
                title="Recent Events"
                items={filteredRecentEvents}
                renderItem={(ev) => renderEventCard(ev, ev.scope === "PAN_INDIA")}
            />
        );
    };

    // SMART SWAP WIDGET A: Pan-India National Spotlight & Host Callout
    const renderPanIndiaSpotlightWidget = () => (
        <div className="p-6 rounded-2xl bg-white border-3 border-black shadow-[5px_5px_0px_#000] relative overflow-hidden space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1.5 max-w-2xl">
                    <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-[#FF9933] text-black border border-black text-xs font-black uppercase tracking-wider shadow-[1.5px_1.5px_0px_#000]">
                        <Trophy className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>National Spotlight • Pan-India Arenas Opening Soon</span>
                    </div>
                    <h3 className="text-lg sm:text-xl font-semibold text-black tracking-tight">
                        Put {collegeName} on the National Tech Map!
                    </h3>
                    <p className="text-xs sm:text-sm text-neutral-700 font-medium leading-relaxed">
                        Want our campus to host India's next premier hackathon, AI sprint, or design conference? You don't have to wait for faculty. Invite your club coordinators to publish a nationwide challenge on Orbix and bring thousands of student developers to our institution.
                    </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => handleOpenInviteModal("panIndiaChallenge")}
                        className="px-4 py-2.5 rounded-xl bg-[#FFE566] hover:bg-yellow-300 text-black border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer flex items-center justify-center gap-1.5 transition-transform active:translate-x-0.5 active:translate-y-0.5"
                    >
                        <Share2 className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Invite Clubs to Host</span>
                    </button>

                    <Link
                        to={`/auth/signup?tab=club&ref=panindia-spotlight&college=${encodeURIComponent(collegeName)}`}
                        className="px-4 py-2.5 rounded-xl bg-black text-white hover:bg-neutral-800 border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 transition-transform active:translate-x-0.5 active:translate-y-0.5"
                    >
                        <span>Host as Club Chapter</span>
                        <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" />
                    </Link>
                </div>
            </div>
        </div>
    );

    // SMART SWAP WIDGET B: Campus Wake-Up Call & Viral Lead Invite Hub
    const renderCampusWakeUpCallWidget = () => {
        const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(templates.wakeUpCall)}`;

        return (
            <div className="p-4 sm:p-6 rounded-2xl bg-[#FFF5F5] border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                    <div className="space-y-2 max-w-2xl">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-100 text-rose-950 border-2 border-black text-[11px] font-black uppercase tracking-wider">
                            <Flame className="w-3.5 h-3.5 text-rose-600 stroke-[2.5] fill-rose-600" />
                            <span>Campus Wake-Up Call · Zero Active Sessions</span>
                        </div>

                        <h3 className="text-xl sm:text-2xl font-semibold text-black tracking-tight leading-tight">
                            Don't Let {collegeName} Stay Inactive on Orbix!
                        </h3>

                        <p className="text-xs sm:text-sm text-neutral-800 font-medium leading-relaxed">
                            While student squads at IITs, NITs, and top tech universities are publishing weekly hackathons, attending verified workshops, and earning national leaderboard badges, our campus has <strong>0 active sessions</strong>.
                        </p>
                        <p className="text-xs sm:text-sm text-neutral-800 font-bold leading-relaxed">
                            Call out your club presidents, student council leads, and technical societies to start publishing their sessions on Orbix today!
                        </p>
                    </div>

                    {/* Viral Share Actions */}
                    <div className="flex flex-col sm:flex-row md:flex-col items-stretch gap-2.5 shrink-0 min-w-[220px]">
                        <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2.5 rounded-xl bg-[#25D366] hover:brightness-105 text-white border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-2 cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5"
                        >
                            <MessageCircle className="w-4 h-4 stroke-[2.5]" />
                            <span>WhatsApp Blast Groups</span>
                        </a>

                        <button
                            type="button"
                            onClick={handleCopyWidgetLink}
                            className="px-4 py-2.5 rounded-xl bg-[#FFE566] hover:bg-yellow-300 text-black border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5"
                        >
                            {copiedWidgetLink ? (
                                <>
                                    <Check className="w-4 h-4 stroke-[3]" />
                                    <span>Invite Link Copied!</span>
                                </>
                            ) : (
                                <>
                                    <Copy className="w-4 h-4 stroke-[2.5]" />
                                    <span>Copy Invite Link</span>
                                </>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => handleOpenInviteModal("wakeUpCall")}
                            className="px-4 py-2 rounded-xl bg-white hover:bg-neutral-100 text-black border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5"
                        >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Open Full Invite Toolkit</span>
                        </button>
                    </div>
                </div>

                {/* Pre-written message snippet */}
                <div className="p-3.5 rounded-xl bg-white border-2 border-black shadow-[2px_2px_0px_#000] space-y-1.5">
                    <span className="text-[10px] font-black uppercase text-neutral-500 tracking-wider">
                        Copy-Paste for Class & Society WhatsApp Chats:
                    </span>
                    <pre className="text-xs text-neutral-800 font-sans whitespace-pre-wrap leading-relaxed select-all">
                        {templates.wakeUpCall}
                    </pre>
                </div>
            </div>
        );
    };

    return (
        <section
            aria-label="College Events Hub"
            className={sectionClassName}
        >
            <div className={`p-4 sm:p-6 lg:p-8 flex-1 min-w-0 space-y-6 ${showBottomIllustration ? "pb-[var(--mobile-dock-clearance)] lg:pb-8" : ""}`}>
                {/* Header Banner (left on lg+) & Compact Search/Filter Bar (right on lg+, below on < lg) */}
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0 lg:flex-1">
                        {onOpenMobileSidebar && (
                            <button
                                type="button"
                                onClick={onOpenMobileSidebar}
                                className="lg:hidden mt-1 p-2 bg-white text-black rounded-xl border-2 border-black shadow-[2px_2px_0px_#000] hover:bg-neutral-100 cursor-pointer shrink-0"
                                aria-label="Open sidebar"
                            >
                                <svg className="w-4 h-4 stroke-[2.5]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <line x1="3" y1="12" x2="21" y2="12" />
                                    <line x1="3" y1="6" x2="21" y2="6" />
                                    <line x1="3" y1="18" x2="21" y2="18" />
                                </svg>
                            </button>
                        )}
                        <div className="w-11 h-11 shrink-0 mt-0.5 rounded-xl bg-[#FDE047] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center">
                            <Calendar className="w-5 h-5 text-black stroke-[2.5]" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <HeadingTag className="text-xl sm:text-2xl font-black tracking-tight leading-tight text-black">
                                College &amp; National Events Hub
                            </HeadingTag>
                            <p className="mt-1 text-xs sm:text-sm text-neutral-600 font-medium leading-relaxed">
                                {staticEngagement ? "Illustrative examples of hackathons, hands-on workshops, and inter-college competitions." : "Discover flagship hackathons, hands-on club workshops, and inter-college competitions."}
                            </p>
                        </div>
                    </div>

                    {/* Grounded Search & Filter Foundation Card */}
                    {!hasNoCollege && (
                        <div className="w-full lg:w-[23rem] xl:w-[27rem] shrink-0 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] p-2 sm:p-2.5">
                            {/* Top Row: Search Input + Compact Filter Button */}
                            <div className="flex items-center gap-2">
                                <div className="h-10 flex-1 min-w-0 rounded-xl bg-[#FAF8F5] border border-black/15 px-3 text-xs sm:text-sm focus-within:border-black focus-within:bg-white flex items-center gap-2 transition-colors">
                                    <Search className="w-4 h-4 text-neutral-500 stroke-[2.5] shrink-0" aria-hidden="true" />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Search events, clubs, topics..."
                                        aria-label="Search events, clubs, and topics"
                                        className="w-full min-w-0 bg-transparent text-xs sm:text-sm font-medium text-black placeholder:text-neutral-500 focus:outline-none"
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery("")}
                                            className="text-neutral-500 hover:text-black cursor-pointer p-0.5 shrink-0"
                                            aria-label="Clear search"
                                            title="Clear search"
                                        >
                                            <X className="w-3.5 h-3.5 stroke-[2.5]" />
                                        </button>
                                    )}
                                </div>

                                <div className="relative shrink-0" ref={filterContainerRef}>
                                    <button
                                        type="button"
                                        onClick={() => setIsFilterOpen((prev) => !prev)}
                                        aria-label="Filter events and invite club leads"
                                        aria-expanded={isFilterOpen}
                                        aria-haspopup="dialog"
                                        title="Filters & Invite Club Leads"
                                        className={`relative h-10 px-3 shrink-0 rounded-xl border-[1.5px] border-black text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                            isFilterOpen || hasActiveFilters
                                                ? "bg-[#FDE047] text-black"
                                                : "bg-white hover:bg-[#FDE047] text-black"
                                        }`}
                                    >
                                        <Filter className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                                        <span>Filter</span>
                                        {hasActiveFilters && (
                                            <span
                                                className="w-2 h-2 rounded-full bg-black"
                                                aria-hidden="true"
                                            />
                                        )}
                                    </button>

                                    {isFilterOpen && (
                                        <div
                                            role="dialog"
                                            aria-label="Event filters and club actions"
                                            className="absolute right-0 top-full mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-white border-2 border-black shadow-[5px_5px_0px_#000] p-3.5 space-y-3.5 z-[100]"
                                        >
                                            {/* Top Summary & Reset */}
                                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/15">
                                                <div className="flex items-center gap-1.5">
                                                    <SlidersHorizontal className="w-3.5 h-3.5 text-black stroke-[2.5]" aria-hidden="true" />
                                                    <span className="text-[11px] font-black uppercase tracking-wider text-black">
                                                        Event Filters
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[10px] font-mono font-bold text-neutral-600 bg-[#FAF8F5] px-2 py-0.5 rounded-md border border-black/25">
                                                        {filteredEvents.length} shown
                                                    </span>
                                                    {hasActiveFilters && (
                                                        <button
                                                            type="button"
                                                            onClick={resetEventFilters}
                                                            className="inline-flex items-center gap-1 text-[10px] font-black text-neutral-700 hover:text-black cursor-pointer"
                                                        >
                                                            <RotateCcw className="w-2.5 h-2.5 stroke-[2.5]" aria-hidden="true" />
                                                            <span>Reset</span>
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Timeline / Event Status Filter */}
                                            <div className="space-y-1.5">
                                                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block">
                                                    Event Timeline
                                                </span>
                                                <div className="space-y-1">
                                                    {[
                                                        { id: "live" as const, label: "Live & Upcoming", count: activeEventsCount },
                                                        { id: "today" as const, label: "Today", count: todayEventsCount },
                                                        { id: "closed" as const, label: "Registration Closed", count: registrationClosedCount },
                                                        { id: "completed" as const, label: "Completed", count: completedCount },
                                                        { id: "passes" as const, label: "My Passes", count: myRegisteredEventsCount },
                                                    ].map((item) => {
                                                        const isSelected =
                                                            item.id === "live"
                                                                ? timeFilter === "live" || timeFilter === "all"
                                                                : timeFilter === item.id;
                                                        return (
                                                            <button
                                                                key={item.id}
                                                                type="button"
                                                                onClick={() => setTimeFilter(item.id)}
                                                                className={`w-full px-3 py-2 text-xs rounded-xl cursor-pointer flex items-center justify-between gap-2 transition-colors select-none ${
                                                                    isSelected
                                                                        ? "bg-[#86EFAC] text-black font-black border border-black shadow-[1px_1px_0px_#000]"
                                                                        : "text-neutral-800 font-bold hover:bg-[#FAF8F5] hover:text-black border border-transparent"
                                                                }`}
                                                            >
                                                                <span className="flex items-center gap-2 truncate">
                                                                    <span className="truncate">{item.label}</span>
                                                                    <span className={`px-1.5 py-0.2 rounded-md text-[10px] font-mono border ${
                                                                        isSelected
                                                                            ? "bg-white border-black text-black"
                                                                            : "bg-[#FAF8F5] border-black/20 text-neutral-600"
                                                                    }`}>
                                                                        {item.count}
                                                                    </span>
                                                                </span>
                                                                {isSelected && (
                                                                    <Check className="w-3.5 h-3.5 stroke-[3] text-black shrink-0" aria-hidden="true" />
                                                                )}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>

                                            {/* Invite Club Leads Action */}
                                            <div className="pt-2.5 border-t-2 border-black/15">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsFilterOpen(false);
                                                        handleOpenInviteModal("wakeUpCall");
                                                    }}
                                                    className="w-full px-3 py-2 rounded-xl bg-[#FDE047] hover:bg-yellow-300 text-black border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer flex items-center justify-center gap-1.5 transition-transform active:translate-x-[1px] active:translate-y-[1px]"
                                                    title="Invite club presidents and societies to publish on Orbix"
                                                >
                                                    <Share2 className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                                                    <span>Invite Club Leads</span>
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* State: No College Affiliation Linked */}
                {hasNoCollege ? (
                    <div className="p-6 sm:p-8 rounded-2xl bg-[#FFE566]/20 border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
                        <div className="flex items-start gap-3.5">
                            <div className="p-2.5 rounded-xl bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] flex-shrink-0">
                                <GraduationCap className="w-6 h-6 text-black stroke-[2.5]" />
                            </div>
                            <div className="space-y-1">
                                <h3 className="text-lg font-semibold text-black">
                                    Link Your College to Access Campus &amp; National Events
                                </h3>
                                <p className="text-xs sm:text-sm font-medium text-neutral-700 leading-relaxed max-w-2xl">
                                    You haven't set your college affiliation yet. Once you connect your college in your profile, you'll be able to discover campus sessions, registered hackathons, and student meetups organized by clubs at your institution.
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
                ) : (
                    <>
                        {loading ? (
                            <div className="p-16 flex flex-col items-center justify-center gap-3">
                                <OrbixLoader size="lg" />
                                <span className="text-xs font-black text-black">Loading college &amp; national events...</span>
                            </div>
                        ) : events.length === 0 ? (
                            <div className="space-y-6">
                                <div className="p-12 rounded-2xl bg-white border-3 border-black shadow-[6px_6px_0px_#000] text-center space-y-4">
                                    <Trophy className="w-12 h-12 text-[#FF9933] mx-auto stroke-[2.2]" />
                                    <h3 className="font-semibold text-xl text-black">
                                        Events Ecosystem Getting Started at {collegeName}
                                    </h3>
                                    <p className="text-xs sm:text-sm font-medium text-neutral-600 max-w-lg mx-auto">
                                        No published events found on your campus or nationally right now. Be the catalyst: invite your student club leaders or register your campus society to host an event!
                                    </p>
                                    <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                                        <button
                                            type="button"
                                            onClick={() => handleOpenInviteModal("wakeUpCall")}
                                            className="px-4 py-2.5 rounded-xl bg-[#FFE566] hover:bg-yellow-300 text-black border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] cursor-pointer flex items-center gap-1.5"
                                        >
                                            <Share2 className="w-4 h-4 stroke-[2.5]" />
                                            <span>Invite Campus Leaders</span>
                                        </button>
                                        <Link
                                            to={`/auth/signup?tab=club&ref=zero-state&college=${encodeURIComponent(collegeName)}`}
                                            className="px-4 py-2.5 rounded-xl bg-[#a2ff86] hover:bg-[#8ee673] text-black border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] flex items-center gap-1.5"
                                        >
                                            <span>Register a Club Chapter</span>
                                            <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                                        </Link>
                                    </div>
                                </div>

                                {renderCampusWakeUpCallWidget()}
                            </div>
                        ) : (
                            <div className="space-y-8 min-w-0">
                                {(() => {
                                    const hasRecent = filteredRecentEvents.length > 0;
                                    const hasQueryOrFilter = hasActiveFilters || Boolean(searchQuery.trim());
                                    const noMatchesAnywhere = filteredEvents.length === 0;
                                    const showPanIndia =
                                        filteredPanIndiaEvents.length > 0 ||
                                        noMatchesAnywhere ||
                                        (hasActiveOrClosedPool && !hasQueryOrFilter) ||
                                        (!hasRecent && !hasQueryOrFilter);
                                    const showCampus =
                                        filteredCampusEvents.length > 0 ||
                                        noMatchesAnywhere ||
                                        (hasActiveOrClosedPool && !hasQueryOrFilter) ||
                                        (!hasRecent && !hasQueryOrFilter);

                                    if (shouldElevateCampus) {
                                        return (
                                            <>
                                                {showCampus && renderCampusSection()}
                                                {renderRecentSection()}
                                                {renderPanIndiaSpotlightWidget()}
                                            </>
                                        );
                                    }

                                    return (
                                        <>
                                            {showPanIndia && renderPanIndiaSection()}
                                            {hasAnyCampus ? showCampus && renderCampusSection() : renderCampusWakeUpCallWidget()}
                                            {renderRecentSection()}
                                        </>
                                    );
                                })()}
                            </div>
                        )}
                    </>
                )}
            </div>

            {extraModals}

            {/* Viral Invite Campus Leads Modal */}
            <InviteCampusLeadsModal
                isOpen={isInviteModalOpen}
                onClose={() => setIsInviteModalOpen(false)}
                collegeName={collegeName}
                collegeId={collegeId}
                initialTab={inviteModalTab}
            />

            {/* Neo-brutalist Section Bottom Illustration */}
            {showBottomIllustration && (
                <SectionBottomIllustration alt="Orbix college events illustration" />
            )}
        </section>
    );
};

export default CollegeEventsPureView;
