import { personalDataApi, useCampusEventsQuery } from "../../store/personalDataApi";
import React, { useEffect, useState, useMemo, useRef } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
    Clock,
    Calendar,
    MapPin,
    Search,
    X,
    ExternalLink,
    Building2,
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
    Zap,
    Bell,
    Lock,
} from "lucide-react";
import { useToast } from "../../context/ToastContext";
import { useAppDispatch, useAppSelector } from "../../store";
import {
    type CollegeEventItem,
} from "../../api/collegeEventsApi";
import { DynamicEventRegistrationModal } from "./DynamicEventRegistrationModal";
import { CollegeEventDetailView } from "./CollegeEventDetailView";
import { EventActionRow } from "../../components/events/EventActionRow";
import { primeEventEngagementCache } from "../../hooks/useEventEngagement";
import { CollegeRestrictionModal } from "../../components/CollegeRestrictionModal";
import { NeoSelect } from "../../components/NeoSelect";
import { SectionBottomIllustration } from "../common/SectionBottomIllustration";
import { OrbixLoader } from "../../components/ui/loader";
import {
    InviteCampusLeadsModal,
    getInviteUrl,
    getInviteMessageTemplates,
} from "../../components/InviteCampusLeadsModal";
import { IndiaMapBackdrop, CampusPillarsBackdrop } from "../../components/ScopeBackdrops";

interface CollegeEventsViewProps {
    onOpenMobileSidebar?: () => void;
}

export const CollegeEventsView: React.FC<CollegeEventsViewProps> = ({
    onOpenMobileSidebar,
}) => {
    const toast = useToast();
    const { user } = useAppSelector((state) => state.user);

    const dispatch = useAppDispatch();
    const scope = {
        userId: user?.id || user?.username || "",
        collegeId: user?.collegeId || user?.college?.id || undefined,
        collegeName: user?.college?.officialName || (typeof user?.college === "string" ? user.college : undefined),
    };
    const { currentData: data, isFetching, error: queryError } = useCampusEventsQuery(scope, { skip: !user });
    const events = data?.events || [];
    const collegeName = data?.collegeName || scope.collegeName || "Your College";
    const hasNoCollege = !user?.collegeId && !user?.college && (!data?.collegeName || data?.collegeName === "Your College");
    const loading = !data && isFetching;
    useEffect(() => {
        if (data) primeEventEngagementCache(data.events || []);
    }, [data]);
    useEffect(() => {
        if (queryError) toast.error("Could not load campus events.");
    }, [queryError]);
    const [searchQuery, setSearchQuery] = useState("");
    const [timeFilter, setTimeFilter] = useState<"live" | "today" | "closed" | "completed" | "passes" | "all">("live");
    const [selectedClubId, setSelectedClubId] = useState<string>("all");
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

    // Modal state for registration & restriction
    const [selectedEventForModal, setSelectedEventForModal] = useState<CollegeEventItem | null>(null);
    const [restrictedEvent, setRestrictedEvent] = useState<CollegeEventItem | null>(null);

    // Invite leaders modal state
    const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
    const [inviteModalTab, setInviteModalTab] = useState<"wakeUpCall" | "official" | "panIndiaChallenge">("wakeUpCall");
    const [copiedWidgetLink, setCopiedWidgetLink] = useState(false);

    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const location = useLocation();
    const params = useParams<{ eventId?: string; slug?: string }>();

    const activeEventId = params.eventId || searchParams.get("eventId") || searchParams.get("event") || null;

    // Normalize legacy query param ?eventId=... to canonical route /college-events/:eventId
    useEffect(() => {
        const queryEventId = searchParams.get("eventId") || searchParams.get("event");
        if (queryEventId && !params.eventId) {
            const action = searchParams.get("action");
            const extra = action ? `?action=${action}` : "";
            navigate(`/college-events/${queryEventId}${extra}`, { replace: true });
        }
    }, [searchParams, params.eventId, navigate]);

    const handleInitiateRegistration = (ev: CollegeEventItem) => {
        if (!user) {
            const redirectUrl = `/college-events?eventId=${ev.id}`;
            navigate(`/auth/signin?redirect=${encodeURIComponent(redirectUrl)}`);
            return;
        }

        const userCollegeId = user?.collegeId || user?.college?.id;
        const userCollegeName = user?.college?.officialName || (typeof user?.college === "string" ? user.college : "");

        const isSameCollege =
            (ev.collegeId && userCollegeId && String(ev.collegeId).trim().toLowerCase() === String(userCollegeId).trim().toLowerCase()) ||
            (ev.collegeName && userCollegeName && ev.collegeName.trim().toLowerCase() === userCollegeName.trim().toLowerCase());

        const isEligible = ev.scope === "PAN_INDIA" || isSameCollege;

        if (!isEligible) {
            setRestrictedEvent(ev);
            return;
        }

        if (checkIsRegistrationClosed(ev)) {
            toast.error("Registration deadline has passed for this event. Applications are no longer accepted.");
            return;
        }

        setSelectedEventForModal(ev);
    };

    // Unique clubs for the filter dropdown
    const availableClubs = useMemo(() => {
        const map = new Map<string, string>();
        events.forEach((ev) => {
            if (ev.clubId && ev.clubName) {
                map.set(ev.clubId, ev.clubName);
            }
        });
        return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
    }, [events]);


    // Helper: is an event truly completed?
    const checkIsCompleted = (ev: CollegeEventItem): boolean => {
        if (ev.status === "completed" || ev.status === "cancelled") return true;
        const nowMs = new Date().getTime();

        if (ev.endsAt) {
            const endsMs = new Date(ev.endsAt).getTime();
            if (!isNaN(endsMs)) return endsMs < nowMs;
        }

        if (ev.startsAt) {
            const startsDate = new Date(ev.startsAt);
            const startsMs = startsDate.getTime();
            if (!isNaN(startsMs)) {
                if (startsMs > nowMs) return false;
                if (startsDate.toDateString() === new Date().toDateString()) return false;
                const endOfDay = new Date(startsDate);
                endOfDay.setHours(23, 59, 59, 999);
                return endOfDay.getTime() < nowMs;
            }
        }
        return false;
    };

    // Helper: is an event currently live / ongoing right now?
    const checkIsLiveNow = (ev: CollegeEventItem): boolean => {
        if (checkIsCompleted(ev)) return false;
        const nowMs = new Date().getTime();
        const startsMs = new Date(ev.startsAt).getTime();
        if (isNaN(startsMs)) return false;
        return startsMs <= nowMs;
    };

    // Helper: is an event occurring today?
    const checkIsToday = (ev: CollegeEventItem): boolean => {
        if (!ev.startsAt) return false;
        const startsDate = new Date(ev.startsAt);
        return startsDate.toDateString() === new Date().toDateString();
    };

    // Helper: has the registration deadline passed for this event?
    const checkIsRegistrationClosed = (ev: CollegeEventItem): boolean => {
        if (checkIsCompleted(ev)) return true;
        if (typeof ev.isRegistrationClosed === "boolean") return ev.isRegistrationClosed;
        if (ev.registrationDeadline) {
            const deadlineMs = new Date(ev.registrationDeadline).getTime();
            if (!isNaN(deadlineMs)) return deadlineMs < Date.now();
        }
        if (ev.endsAt) {
            const endsMs = new Date(ev.endsAt).getTime();
            if (!isNaN(endsMs)) return endsMs < Date.now();
        }
        return false;
    };

    // Helper: is registration scheduled for the future (not started yet)?
    const checkIsRegistrationUpcoming = (ev: CollegeEventItem): boolean => {
        if (checkIsCompleted(ev)) return false;
        if (typeof ev.isRegistrationUpcoming === "boolean") return ev.isRegistrationUpcoming;
        if (ev.registrationStartsAt) {
            const startsMs = new Date(ev.registrationStartsAt).getTime();
            if (!isNaN(startsMs)) return startsMs > Date.now();
        }
        return false;
    };

    // Subsets
    const registrationClosedEvents = useMemo(() => {
        return events.filter((e) => !checkIsCompleted(e) && checkIsRegistrationClosed(e));
    }, [events]);

    const activeEvents = useMemo(() => {
        return events.filter((e) => !checkIsCompleted(e) && !checkIsRegistrationClosed(e));
    }, [events]);

    const completedEvents = useMemo(() => {
        return events.filter((e) => checkIsCompleted(e));
    }, [events]);

    const todayEvents = useMemo(() => {
        return events.filter((e) => checkIsToday(e) && !checkIsCompleted(e));
    }, [events]);

    const myRegisteredEvents = useMemo(() => {
        return events.filter((e) => e.isRegistered);
    }, [events]);

    const myRegisteredEventsCount = myRegisteredEvents.length;

    // Base scope separation (before filters)
    const allPanIndiaEvents = useMemo(() => events.filter((e) => e.scope === "PAN_INDIA"), [events]);
    const allCampusEvents = useMemo(() => events.filter((e) => e.scope !== "PAN_INDIA"), [events]);

    const hasAnyPanIndia = allPanIndiaEvents.length > 0;
    const hasAnyCampus = allCampusEvents.length > 0;

    // Filtered events
    const filteredEvents = useMemo(() => {
        let list: CollegeEventItem[] = [];

        if (timeFilter === "completed") {
            list = completedEvents;
        } else if (timeFilter === "today") {
            list = todayEvents;
        } else if (timeFilter === "closed") {
            list = registrationClosedEvents;
        } else if (timeFilter === "passes") {
            list = myRegisteredEvents;
        } else {
            list = activeEvents.length > 0 ? activeEvents : (registrationClosedEvents.length > 0 ? registrationClosedEvents : completedEvents);
        }

        if (selectedClubId !== "all") {
            list = list.filter((e) => e.clubId === selectedClubId);
        }

        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            list = list.filter(
                (e) =>
                    e.title.toLowerCase().includes(q) ||
                    (e.summary && e.summary.toLowerCase().includes(q)) ||
                    (e.description && e.description.toLowerCase().includes(q)) ||
                    (e.venueOrLocation && e.venueOrLocation.toLowerCase().includes(q)) ||
                    e.clubName.toLowerCase().includes(q) ||
                    (e.clubCategory && e.clubCategory.toLowerCase().includes(q))
            );
        }

        return list;
    }, [events, timeFilter, activeEvents, registrationClosedEvents, completedEvents, todayEvents, myRegisteredEvents, selectedClubId, searchQuery]);

    const filteredPanIndiaEvents = useMemo(() => {
        return filteredEvents.filter((e) => e.scope === "PAN_INDIA");
    }, [filteredEvents]);

    const filteredCampusEvents = useMemo(() => {
        return filteredEvents.filter((e) => e.scope !== "PAN_INDIA");
    }, [filteredEvents]);

    // Smart Adaptive Order Decision:
    // When NO Pan India events exist, campus events swap to the upper primary stage!
    const shouldElevateCampus = !hasAnyPanIndia && hasAnyCampus;

    // Invite Helpers
    const inviteUrl = getInviteUrl(collegeName, user?.collegeId || user?.college?.id);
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
        const isCompleted = checkIsCompleted(ev);
        const isLiveNow = checkIsLiveNow(ev);
        const isToday = checkIsToday(ev);
        const isRegClosed = checkIsRegistrationClosed(ev);
        const isRegUpcoming = checkIsRegistrationUpcoming(ev);
        const isRegistered = ev.registrationStatus === "registered" || ev.registrationStatus === "attended" || (ev.isRegistered && ev.registrationStatus !== "pending");
        const isPending = ev.registrationStatus === "pending" || ev.isPending;

        return (
            <div
                key={ev.id}
                onClick={() => navigate(`/college-events/${ev.id}${ev.slug ? `/${ev.slug}` : ""}`)}
                className={`relative overflow-hidden p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] flex flex-col justify-between hover:translate-x-[-1px] hover:translate-y-[-1px] transition-all cursor-pointer group ${
                    isPanIndia ? "hover:border-[#FF9933]" : "hover:border-black"
                }`}
            >
                {/* Scope Architectural SVG Backdrop (India Map for Pan-India, Architectural Pillars for Campus) */}
                <div className="absolute inset-0 pointer-events-none overflow-hidden select-none z-0">
                    {isPanIndia ? (
                        <div className="absolute -right-6 -bottom-6 w-48 sm:w-56 h-48 sm:h-56 opacity-[0.05] group-hover:opacity-[0.13] transition-opacity duration-300 text-neutral-950">
                            <IndiaMapBackdrop className="w-full h-full object-contain" />
                        </div>
                    ) : (
                        <div className="absolute -right-4 -bottom-6 w-40 sm:w-48 h-40 sm:h-48 opacity-[0.06] group-hover:opacity-[0.14] transition-opacity duration-300 text-neutral-900">
                            <CampusPillarsBackdrop className="w-full h-full object-contain" />
                        </div>
                    )}
                </div>

                <div className="relative z-10 flex flex-col justify-between h-full">
                    <div>
                    {/* Cover Banner (100% full view, never cropped) */}
                    <div className="relative w-full aspect-[2.4/1] rounded-xl border-2 border-black overflow-hidden mb-3.5 bg-neutral-950 shadow-[2px_2px_0px_#000] flex items-center justify-center">
                        {ev.coverImageUrl ? (
                            <img
                                src={ev.coverImageUrl}
                                alt={ev.title}
                                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                            />
                        ) : (
                            <div className="w-full h-full bg-[#FAF6EE] flex items-center justify-center font-black text-neutral-400 text-sm">
                                {ev.clubName}
                            </div>
                        )}

                        {/* Compact Action Row Overlay (Like & Share) */}
                        <div className="absolute top-2.5 right-2.5 px-3 py-1 rounded-full border-2 border-black bg-white/95 shadow-[2px_2px_0px_#000] flex items-center backdrop-blur-sm">
                            <EventActionRow
                                eventId={ev.id}
                                eventTitle={ev.title}
                                eventSummary={ev.summary || undefined}
                                initialLikeCount={ev.likesCount}
                                initialLiked={ev.hasLiked}
                                initialShareCount={(ev as any).sharesCount}
                                size="sm"
                            />
                        </div>

                        {/* Timeline Status Badge & Scope Indicator */}
                        <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                            <span
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border-2 border-black shadow-[1px_1px_0px_#000] flex items-center gap-1 ${
                                    isCompleted
                                        ? "bg-neutral-200 text-neutral-800"
                                        : isRegClosed
                                        ? "bg-neutral-200 text-neutral-800"
                                        : isLiveNow
                                        ? "bg-emerald-300 text-black animate-pulse"
                                        : isToday
                                        ? "bg-amber-300 text-black"
                                        : "bg-[#a2ff86] text-black"
                                }`}
                            >
                                {isCompleted ? (
                                    "Completed"
                                ) : isRegClosed ? (
                                    <>
                                        <Lock className="w-2.5 h-2.5" />
                                        Reg Closed
                                    </>
                                ) : isLiveNow ? (
                                    <>
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 animate-ping inline-block" />
                                        Live Now
                                    </>
                                ) : isToday ? (
                                    "Live Today"
                                ) : (
                                    "Upcoming"
                                )}
                            </span>

                            <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border-2 border-black shadow-[1px_1px_0px_#000] flex items-center gap-1 ${
                                    isPanIndia
                                        ? "bg-[#FF9933] text-black"
                                        : "bg-sky-200 text-sky-950"
                                }`}
                            >
                                {isPanIndia ? (
                                    <>
                                        <Globe2 className="w-2.5 h-2.5" />
                                        Pan India
                                    </>
                                ) : (
                                    <>
                                        <GraduationCap className="w-2.5 h-2.5" />
                                        Campus
                                    </>
                                )}
                            </span>

                            {ev.isTeamEvent ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-[#a2ff86] text-black border-2 border-black shadow-[1px_1px_0px_#000] flex items-center gap-1">
                                    <Users className="w-2.5 h-2.5" />
                                    Team ({ev.minTeamSize || 2} - {ev.maxTeamSize || 4})
                                </span>
                            ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-white text-neutral-800 border-2 border-black shadow-[1px_1px_0px_#000] flex items-center gap-1">
                                    <Users className="w-2.5 h-2.5" />
                                    Individual
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Club Info Ribbon */}
                    <div className="flex items-center justify-between gap-2 mb-2">
                        <Link
                            to={`/clubs/${ev.clubSlug}`}
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-2 group min-w-0"
                        >
                            {ev.clubLogoUrl ? (
                                <img
                                    src={ev.clubLogoUrl}
                                    alt={ev.clubName}
                                    className="w-5 h-5 rounded-md border border-black object-cover shrink-0"
                                />
                            ) : (
                                <div className="w-5 h-5 rounded-md border border-black bg-[#a2ff86] flex items-center justify-center font-black text-[9px] shrink-0">
                                    {ev.clubName.slice(0, 2).toUpperCase()}
                                </div>
                            )}
                            <span className="text-xs font-black text-black group-hover:underline truncate">
                                {ev.clubName}
                            </span>
                        </Link>

                        <span className="text-[11px] font-bold text-neutral-500 shrink-0">
                            {new Date(ev.startsAt).toLocaleDateString(undefined, {
                                month: "short",
                                day: "numeric",
                            })}
                        </span>
                    </div>

                    {/* Title & Summary */}
                    <h3 className="text-base font-semibold text-neutral-900 line-clamp-1 group-hover:text-black">
                        {ev.title}
                    </h3>
                    <p className="text-xs text-neutral-600 line-clamp-2 mt-1 leading-relaxed">
                        {ev.summary || ev.description || (isPanIndia ? "Compete against students across India." : "Join this chapter meetup on campus.")}
                    </p>

                    {/* Timing and Location */}
                    <div className="mt-3.5 space-y-1.5 text-xs text-neutral-600 font-medium">
                        <div className="flex items-center gap-1.5 font-bold">
                            <Clock className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                            <span>
                                {new Date(ev.startsAt).toLocaleTimeString(undefined, {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                })}
                                {ev.endsAt && (
                                    <span>
                                        {" "}
                                        –{" "}
                                        {new Date(ev.endsAt).toLocaleTimeString(undefined, {
                                            hour: "2-digit",
                                            minute: "2-digit",
                                        })}
                                    </span>
                                )}
                            </span>
                        </div>

                        <div className="flex items-center gap-1.5 font-bold truncate">
                            <MapPin className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                            <span className="truncate">
                                {ev.venueOrLocation ||
                                    (ev.locationType === "virtual"
                                        ? "Virtual National Arena"
                                        : ev.locationType === "hybrid"
                                        ? "Hybrid Session"
                                        : "Campus Hall")}
                            </span>
                        </div>
                    </div>

                    {/* Team Size Widget */}
                    <div className="mt-3 flex items-center gap-2">
                        <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white border-2 border-black shadow-[2px_2px_0px_#000]">
                            <div className="w-6 h-6 rounded-lg border border-black bg-[#FAF6EE] flex items-center justify-center shrink-0">
                                <Users className="w-3.5 h-3.5 text-black stroke-[2.5]" />
                            </div>
                            <div className="flex items-center gap-1.5 text-xs">
                                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                                    Team Size:
                                </span>
                                <span className="font-black text-black">
                                    {ev.isTeamEvent
                                        ? `${ev.minTeamSize || 2} - ${ev.maxTeamSize || 4} Members`
                                        : "Individual Participation"}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Pan-India Tracking Status Banner */}
                    {isPanIndia && (
                        <div className="mt-3 p-2 rounded-xl bg-[#FAF6EE] border border-black/30 flex items-center justify-between text-[10px] font-bold">
                            <span className="flex items-center gap-1 text-neutral-700 truncate">
                                <Bell className="w-3 h-3 text-[#FF9933] shrink-0" />
                                <span className="truncate">
                                    {isRegistered
                                        ? "Live Tracking Active • Pass Synced"
                                        : "Registration required for start & deadline tracking"}
                                </span>
                            </span>
                            {isRegistered && (
                                <span className="text-emerald-700 font-black shrink-0 inline-flex items-center gap-1">
                                    <Check className="w-3 h-3 stroke-[2.5]" />
                                    <span>Synced</span>
                                </span>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer Action Bar */}
                <div className="mt-4 pt-3 border-t-2 border-black/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 text-[11px] font-bold text-neutral-600">
                        <Users className="w-3.5 h-3.5 text-neutral-500" />
                        <span>{ev.registrationsCount || 0} registered</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                        {isRegistered ? (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedEventForModal(ev);
                                }}
                                className="px-3 py-1.5 rounded-xl bg-emerald-100 hover:bg-emerald-200 text-emerald-950 border-2 border-black text-xs font-black shadow-[1.5px_1.5px_0px_#000] flex items-center gap-1 cursor-pointer transition-transform active:scale-95"
                            >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                                <span>View Pass</span>
                            </button>
                        ) : isPending ? (
                            <span
                                className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-950 border-2 border-black text-xs font-black shadow-[1.5px_1.5px_0px_#000] flex items-center gap-1 select-none"
                                title="Application submitted to coordinators for review"
                            >
                                <Clock className="w-3.5 h-3.5 text-amber-700" />
                                <span>Under Review</span>
                            </span>
                        ) : ev.registrationStatus === "rejected" ? (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleInitiateRegistration(ev);
                                }}
                                className="px-3 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-950 border-2 border-black text-xs font-black shadow-[1.5px_1.5px_0px_#000] flex items-center gap-1 cursor-pointer transition-transform active:scale-95"
                                title="Application was not selected. Click to re-apply."
                            >
                                <span>Re-Apply</span>
                            </button>
                        ) : isCompleted ? (
                            <span className="px-3 py-1.5 rounded-xl bg-neutral-100 text-neutral-500 border border-black/30 text-xs font-bold select-none">
                                Completed
                            </span>
                        ) : isRegClosed ? (
                            <span className="px-3 py-1.5 rounded-xl bg-neutral-200 text-neutral-700 border-2 border-neutral-400 text-xs font-black shadow-[1.5px_1.5px_0px_#000] inline-flex items-center gap-1 select-none">
                                <Lock className="w-3 h-3 text-neutral-600" />
                                <span>Registration Closed</span>
                            </span>
                        ) : isRegUpcoming ? (
                            <span className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 border-2 border-amber-300 text-xs font-black shadow-[1.5px_1.5px_0px_#000] inline-flex items-center gap-1 select-none">
                                <Clock className="w-3 h-3 text-amber-700" />
                                <span>Opens Soon</span>
                            </span>
                        ) : isPanIndia ? (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleInitiateRegistration(ev);
                                }}
                                className="px-3.5 py-1.5 rounded-xl bg-[#FF9933] hover:bg-[#ff881a] text-black border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer transition-transform active:translate-x-[1px] active:translate-y-[1px] flex items-center gap-1"
                            >
                                <span>Register & Track</span>
                                <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleInitiateRegistration(ev);
                                }}
                                className="px-3.5 py-1.5 rounded-xl bg-[#a2ff86] hover:bg-[#8ee673] text-black border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer transition-transform active:translate-x-[1px] active:translate-y-[1px]"
                            >
                                Apply
                            </button>
                        )}

                        {ev.registrationUrl && (
                            <a
                                href={ev.registrationUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="p-1.5 rounded-xl bg-white hover:bg-neutral-100 text-black border-2 border-black shadow-[1.5px_1.5px_0px_#000]"
                                title="External RSVP / Portal Link"
                            >
                                <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                        )}
                    </div>
                </div>
                </div>
            </div>
        );
    };

    // SECTION 1 COMPONENT: Pan-India National Arenas
    const renderPanIndiaSection = () => {
        return (
            <div className="space-y-4">
                {/* Section Header */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2.5 py-0.5 rounded-full bg-[#FF9933] text-black border border-black text-[11px] font-black uppercase tracking-wider shadow-[1.5px_1.5px_0px_#000] inline-flex items-center gap-1">
                                <Globe2 className="w-3 h-3 stroke-[2.5]" />
                                Pan-India National Arenas
                            </span>
                            <span className="text-xs font-bold text-neutral-500">
                                Open to verified college students throughout India
                            </span>
                        </div>
                        <h2 className="text-lg sm:text-xl font-semibold text-black tracking-tight">
                            Inter-College Hackathons & Competitions
                        </h2>
                    </div>

                    <div className="text-xs font-black text-neutral-700 bg-[#FAF6EE] px-3 py-1.5 rounded-xl border border-black shrink-0 self-start sm:self-auto">
                        Showing {filteredPanIndiaEvents.length} national arena{filteredPanIndiaEvents.length === 1 ? "" : "s"}
                    </div>
                </div>

                {/* Privacy & Notification Shield Banner */}
                <div className="p-3.5 rounded-xl bg-[#FFF9E6] border-2 border-black shadow-[2px_2px_0px_#000] flex items-start gap-2.5 text-xs text-amber-950">
                    <Zap className="w-4 h-4 text-[#FF9933] shrink-0 mt-0.5 stroke-[2.5]" />
                    <div className="space-y-0.5">
                        <span className="font-black text-black block">Pan-India Smart Notification Shield</span>
                        <p className="text-[11px] text-neutral-700 font-medium leading-relaxed">
                            To eliminate nationwide spam, <strong>start countdowns, schedule tracking, and cancellation alerts</strong> are only delivered once you register for an arena. Tap <strong>"Register & Track"</strong> on any event to sync your pass into Event Tracker.
                        </p>
                    </div>
                </div>

                {/* Cards Grid */}
                {filteredPanIndiaEvents.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] text-center space-y-2">
                        <Globe2 className="w-8 h-8 text-neutral-400 mx-auto" />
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
                                className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#a2ff86] hover:bg-[#8ee673] text-black border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] cursor-pointer"
                            >
                                <RotateCcw className="w-3 h-3 stroke-[2.5]" aria-hidden="true" />
                                <span>Reset Filters</span>
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {filteredPanIndiaEvents.map((ev) => renderEventCard(ev, true))}
                    </div>
                )}
            </div>
        );
    };

    // SECTION 2 COMPONENT: Campus Events
    const renderCampusSection = () => {
        return (
            <div className="space-y-4">
                {/* Section Header */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2.5 py-0.5 rounded-full bg-sky-200 text-sky-950 border border-black text-[11px] font-black uppercase tracking-wider shadow-[1.5px_1.5px_0px_#000] inline-flex items-center gap-1">
                                <GraduationCap className="w-3 h-3 stroke-[2.5]" />
                                Campus Exclusive
                            </span>
                            <span className="text-xs font-bold text-neutral-500">
                                Restricted to students of {collegeName}
                            </span>
                        </div>
                        <h2 className="text-lg sm:text-xl font-semibold text-black tracking-tight">
                            Campus Club Sessions & Workshops
                        </h2>
                    </div>

                    <div className="text-xs font-black text-neutral-700 bg-[#FAF6EE] px-3 py-1.5 rounded-xl border border-black shrink-0 self-start sm:self-auto">
                        Showing {filteredCampusEvents.length} campus session{filteredCampusEvents.length === 1 ? "" : "s"}
                    </div>
                </div>

                {/* Cards Grid */}
                {filteredCampusEvents.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] text-center space-y-2">
                        <GraduationCap className="w-8 h-8 text-neutral-400 mx-auto" />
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
                                className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#a2ff86] hover:bg-[#8ee673] text-black border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] cursor-pointer"
                            >
                                <RotateCcw className="w-3 h-3 stroke-[2.5]" aria-hidden="true" />
                                <span>Reset Filters</span>
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {filteredCampusEvents.map((ev) => renderEventCard(ev, false))}
                    </div>
                )}
            </div>
        );
    };

    // SMART SWAP WIDGET A: Pan-India National Spotlight & Host Callout (Shown when NO Pan-India events exist)
    const renderPanIndiaSpotlightWidget = () => {
        return (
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
    };

    // SMART SWAP WIDGET B: Campus Wake-Up Call & Viral Lead Invite Hub (Shown when NO Campus events exist)
    const renderCampusWakeUpCallWidget = () => {
        const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(templates.wakeUpCall)}`;

        return (
            <div className="p-6 sm:p-7 rounded-2xl bg-[#FFF5F5] border-3 border-black shadow-[6px_6px_0px_#000] space-y-5">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                    <div className="space-y-2 max-w-2xl">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 text-rose-950 border-2 border-black text-xs font-black uppercase tracking-wider shadow-[2px_2px_0px_#000]">
                            <Flame className="w-4 h-4 text-rose-600 stroke-[2.5] fill-rose-600" />
                            <span>Campus Wake-Up Call • Zero Active Sessions</span>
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
                        {/* 1-Click WhatsApp Blast */}
                        <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2.5 rounded-xl bg-[#25D366] hover:brightness-105 text-white border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-2 cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5"
                        >
                            <MessageCircle className="w-4 h-4 stroke-[2.5]" />
                            <span>WhatsApp Blast Groups</span>
                        </a>

                        {/* Copy Verified Invite Link */}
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

                        {/* Open Full Toolkit Modal */}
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

    if (activeEventId) {
        const foundEvent = events.find((e) => e.id === activeEventId || e.slug === activeEventId) || null;
        return (
            <section
                aria-label="College Event Details"
                className="flex-1 w-full min-h-0 bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] overflow-y-auto scrollbar-none p-4 sm:p-6 lg:p-8"
            >
                <CollegeEventDetailView
                    eventId={activeEventId}
                    initialEvent={foundEvent}
                    onBack={() => navigate("/college-events")}
                    onOpenMobileSidebar={onOpenMobileSidebar}
                />
            </section>
        );
    }

    const hasActiveFilters = timeFilter !== "live" || selectedClubId !== "all";

    const resetEventFilters = () => {
        setTimeFilter("live");
        setSelectedClubId("all");
    };

    return (
        <section
            aria-label="College Events Hub"
            className="flex-1 w-full min-h-0 bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] overflow-y-auto scrollbar-none flex flex-col justify-between"
        >
            <div className="p-4 sm:p-6 lg:p-8 flex-1 space-y-6">
                {/* Header Banner */}
                <div className="pb-5 border-b-2 border-black/55 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                            {onOpenMobileSidebar && (
                                <button
                                    type="button"
                                    onClick={onOpenMobileSidebar}
                                    className="lg:hidden p-2 bg-white text-black rounded-lg border-2 border-black shadow-[2px_2px_0px_#000] hover:bg-neutral-100 cursor-pointer shrink-0"
                                    aria-label="Open sidebar"
                                >
                                    <svg className="w-4 h-4 stroke-[2.5]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <line x1="3" y1="12" x2="21" y2="12" />
                                        <line x1="3" y1="6" x2="21" y2="6" />
                                        <line x1="3" y1="18" x2="21" y2="18" />
                                    </svg>
                                </button>
                            )}
                            <div className="orbix-page-heading-icon orbix-page-heading-icon--card-p5-b2 p-2 rounded-xl bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center shrink-0">
                                <Calendar className="w-5 h-5 text-black stroke-[2.5]" />
                            </div>
                            <h1 className="text-xl sm:text-2xl lg:text-3xl font-semibold text-black tracking-tight truncate">
                                College & National Events Hub
                            </h1>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap text-xs font-bold text-neutral-600">
                            <span className="inline-flex items-center gap-1.5">
                                <Building2 className="w-4 h-4 text-neutral-500 shrink-0" />
                                <span>Campus: <strong className="font-black text-black">{collegeName}</strong></span>
                            </span>
                            <span>•</span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FF9933]/20 border border-[#FF9933] text-black text-[11px] font-black">
                                <Globe2 className="w-3 h-3 text-[#FF9933]" />
                                {allPanIndiaEvents.length} Pan India Arenas
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-100 border border-sky-400 text-sky-950 text-[11px] font-black">
                                <GraduationCap className="w-3 h-3 text-sky-700" />
                                {allCampusEvents.length} Campus Sessions
                            </span>
                        </div>
                    </div>

                    {/* Right Header Controls: Search Input + Icon-Only Filter Dropdown */}
                    {!hasNoCollege && (
                        <div className="w-full lg:w-auto lg:ml-auto flex items-center gap-2 shrink-0">
                            <div className="relative flex-1 lg:w-72 xl:w-80">
                                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 stroke-[2.5]" aria-hidden="true" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Search by title, topics, hackathons, clubs, or location..."
                                    aria-label="Search events by title, topics, hackathons, clubs, or location"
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

                            <div className="relative shrink-0" ref={filterContainerRef}>
                                <button
                                    type="button"
                                    onClick={() => setIsFilterOpen((prev) => !prev)}
                                    aria-label="Filter events, select club, and invite club leads"
                                    aria-expanded={isFilterOpen}
                                    aria-haspopup="dialog"
                                    title="Filters & Invite Club Leads"
                                    className={`relative w-10 h-10 rounded-xl border-2 border-black shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0px_#000] flex items-center justify-center transition-all cursor-pointer ${
                                        isFilterOpen || hasActiveFilters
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
                                                <span className="text-[10px] font-mono font-bold text-neutral-600 bg-[#FAF6EE] px-2 py-0.5 rounded-md border border-black/25">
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
                                                    { id: "live" as const, label: "Live & Upcoming", count: activeEvents.length },
                                                    { id: "today" as const, label: "Today", count: todayEvents.length },
                                                    { id: "closed" as const, label: "Registration Closed", count: registrationClosedEvents.length },
                                                    { id: "completed" as const, label: "Completed", count: completedEvents.length },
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
                                                                    ? "bg-[#a2ff86] text-black font-black border border-black shadow-[1px_1px_0px_#000]"
                                                                    : "text-neutral-800 font-bold hover:bg-[#FAF6EE] hover:text-black border border-transparent"
                                                            }`}
                                                        >
                                                            <span className="flex items-center gap-2 truncate">
                                                                <span className="truncate">{item.label}</span>
                                                                <span className={`px-1.5 py-0.2 rounded-md text-[10px] font-mono border ${
                                                                    isSelected
                                                                        ? "bg-white border-black text-black"
                                                                        : "bg-[#FAF6EE] border-black/20 text-neutral-600"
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

                                        {/* Campus Club Filter using Redesigned NeoSelect */}
                                        {availableClubs.length > 0 && (
                                            <div className="pt-2.5 border-t border-black/15 space-y-1.5">
                                                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block">
                                                    Campus Club
                                                </span>
                                                <NeoSelect
                                                    value={selectedClubId}
                                                    onChange={(val) => setSelectedClubId(val)}
                                                    size="sm"
                                                    placement="bottom"
                                                    aria-label="Filter by campus club"
                                                    options={[
                                                        { value: "all", label: "All Campus Clubs" },
                                                        ...availableClubs.map((c) => ({
                                                            value: c.id,
                                                            label: c.name,
                                                        })),
                                                    ]}
                                                />
                                            </div>
                                        )}

                                        {/* Invite Club Leads Action */}
                                        <div className="pt-2.5 border-t-2 border-black/15">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsFilterOpen(false);
                                                    handleOpenInviteModal("wakeUpCall");
                                                }}
                                                className="w-full px-3 py-2 rounded-xl bg-[#FFE566] hover:bg-yellow-300 text-black border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer flex items-center justify-center gap-1.5 transition-transform active:translate-x-[1px] active:translate-y-[1px]"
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
                                    Link Your College to Access Campus & National Events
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
                {/* MAIN CONTENT AREA */}
                {loading ? (
                    <div className="p-16 flex flex-col items-center justify-center gap-3">
                        <OrbixLoader size="lg" />
                        <span className="text-xs font-black text-black">Loading college & national events...</span>
                    </div>
                ) : events.length === 0 ? (
                    /* Zero State when neither Pan-India nor Campus events exist at all */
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
                    /* Smart Adaptive Order:
                     * If Pan-India is unavailable: Campus events elevate to top, followed by Pan-India Spotlight.
                     * If Pan-India is available: Pan-India takes top, followed by Campus events (or Campus Wake-up widget).
                     */
                    <div className="space-y-8">
                        {shouldElevateCampus ? (
                            <>
                                {/* 1. Campus Sessions (Elevated to Upper Position) */}
                                {renderCampusSection()}

                                {/* 2. Pan-India National Spotlight (Secondary Position) */}
                                {renderPanIndiaSpotlightWidget()}
                            </>
                        ) : (
                            <>
                                {/* 1. Pan-India Flagship Arenas (Upper Position) */}
                                {renderPanIndiaSection()}

                                {/* 2. Campus Events OR Viral Campus Wake-Up Call (Lower Position) */}
                                {hasAnyCampus ? renderCampusSection() : renderCampusWakeUpCallWidget()}
                            </>
                        )}
                    </div>
                )}
                    </>
                )}
            </div>

            {/* Dynamic Registration Modal */}
            <DynamicEventRegistrationModal
                isOpen={Boolean(selectedEventForModal)}
                onClose={() => {
                    setSelectedEventForModal(null);
                    if (searchParams.has("action") || searchParams.has("register")) {
                        const newParams = new URLSearchParams(searchParams);
                        newParams.delete("action");
                        newParams.delete("register");
                        const searchStr = newParams.toString();
                        navigate(
                            { pathname: location.pathname, search: searchStr ? `?${searchStr}` : "" },
                            { replace: true }
                        );
                    }
                }}
                event={selectedEventForModal}
                onSuccess={(updated) => {
                    dispatch(personalDataApi.util.invalidateTags(["Applications"]));
                    dispatch(personalDataApi.util.updateQueryData("campusEvents", scope, (cached) => {
                        cached.events = cached.events.map((event) => event.id === updated.id ? updated : event);
                    }));
                }}
            />

            {/* College Restriction Modal */}
            <CollegeRestrictionModal
                isOpen={Boolean(restrictedEvent)}
                onClose={() => setRestrictedEvent(null)}
                eventTitle={restrictedEvent?.title || "Campus Event"}
                eventCollegeName={restrictedEvent?.collegeName || "Host Campus"}
                userCollegeName={user?.college?.officialName || (typeof user?.college === "string" ? user.college : "") || "Not Linked"}
                hostClubName={restrictedEvent?.clubName}
            />

            {/* Viral Invite Campus Leads Modal */}
            <InviteCampusLeadsModal
                isOpen={isInviteModalOpen}
                onClose={() => setIsInviteModalOpen(false)}
                collegeName={collegeName}
                collegeId={user?.collegeId || user?.college?.id}
                initialTab={inviteModalTab}
            />

            {/* Neo-brutalist Section Bottom Illustration */}
            <SectionBottomIllustration alt="Orbix college events illustration" />
        </section>
    );
};

export default CollegeEventsView;
