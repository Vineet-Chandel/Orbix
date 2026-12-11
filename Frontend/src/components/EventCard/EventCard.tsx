import React from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Check, CheckCircle2, Clock, ExternalLink, Lock, MapPin, Users, UserCheck } from "lucide-react";
import type { CollegeEventItem } from "../../api/collegeEventsApi";
import { useToast } from "../../context/ToastContext";
import { EventActionRow, EngagementActionButtons } from "../events/EventActionRow";
import { PixelButton, type PixelButtonAnimation, type PixelButtonPresetColor } from "../buttons";
import { IndiaMapBackdrop, CampusPillarsBackdrop } from "../ScopeBackdrops";
import { isEventCompleted, isEventRegistrationClosed } from "../../utils/collegeEventStatus";

export interface EventCardOrganizerOptions {
    actionLabel?: string;
    footerSubtitle?: string;
    attendeesCount?: number;
    rejectedCount?: number;
    isOptimistic?: boolean;
}

export interface EventCardProps {
    event: CollegeEventItem;
    organizer?: EventCardOrganizerOptions;
    isPanIndia?: boolean;
    staticEngagement?: boolean;
    onSelectEvent?: (event: CollegeEventItem) => void;
    onInitiateRegistration?: (event: CollegeEventItem) => void;
    onViewPass?: (event: CollegeEventItem) => void;
    onToggleLike?: (event: CollegeEventItem) => void;
}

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

const checkIsLiveNow = (ev: CollegeEventItem): boolean => {
    if (isEventCompleted(ev)) return false;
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
    if (isEventCompleted(ev)) return false;
    if (typeof ev.isRegistrationUpcoming === "boolean") return ev.isRegistrationUpcoming;
    if (ev.registrationStartsAt) {
        const startsMs = new Date(ev.registrationStartsAt).getTime();
        if (!isNaN(startsMs)) return startsMs > Date.now();
    }
    return false;
};


/** Reusable event listing card for live and showcase event data. */
export const EventCard: React.FC<EventCardProps> = ({
    event: ev,
    organizer,
    isPanIndia = ev.scope === "PAN_INDIA",
    staticEngagement = false,
    onSelectEvent,
    onInitiateRegistration,
    onViewPass,
    onToggleLike,
}) => {
    const toast = useToast();
    const isCompleted = isEventCompleted(ev);
    const isLiveNow = checkIsLiveNow(ev);
    const isToday = checkIsToday(ev);
    const isRegClosed = isEventRegistrationClosed(ev);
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
    const footerAction: EventFooterActionConfig = organizer ? {
        label: organizer.actionLabel || "Open Event",
        color: "lime", animation: "sparkle", action: "details",
        title: organizer.actionLabel || "Open Event",
        iconRight: <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />,
    } : getEventFooterAction({
        isRegistered: Boolean(isRegistered),
        isPending: Boolean(isPending),
        isRejected: ev.registrationStatus === "rejected",
        isCompleted,
        isRegClosed,
        isRegUpcoming,
        isPanIndia,
    });

    const statusLabel = organizer && ev.status === "draft" ? "DRAFT"
        : organizer && ev.status === "cancelled" ? "CANCELLED"
        : isCompleted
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

    const statusBadgeClass = organizer && ev.status === "draft" ? "bg-amber-200 text-black"
        : organizer && ev.status === "cancelled" ? "bg-rose-200 text-black"
        : isCompleted
        ? "bg-neutral-100 text-neutral-600"
        : isRegClosed
        ? "bg-neutral-200 text-neutral-700"
        : isRegUpcoming
        ? "bg-[#FDE047] text-black"
        : "bg-[#86EFAC] text-black";

    return (
        <div
            onClick={() => onSelectEvent?.(ev)}
            className="relative w-[min(85vw,336px)] sm:w-[340px] md:w-[356px] lg:w-[364px] max-w-full shrink-0 snap-start group flex flex-col h-full rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] overflow-hidden cursor-pointer"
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
                        {organizer?.isOptimistic && <span className="text-[10px] font-bold animate-pulse">Syncing...</span>}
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
                            to={ev.clubSlug ? `/clubs/${ev.clubSlug}` : "/clubs"}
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

            {organizer && (
                <div className="px-4 pb-3 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <span className="inline-flex items-center gap-1 rounded-md border border-black/20 bg-sky-50 px-2 py-0.5 text-sky-950"><Users className="w-3 h-3" />{registrationsCount} RSVPs</span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-black/20 bg-emerald-50 px-2 py-0.5 text-emerald-950"><UserCheck className="w-3 h-3" />{organizer.attendeesCount ?? 0} Attended</span>
                    {(organizer.rejectedCount ?? 0) > 0 && <span className="rounded-md border border-black/20 bg-rose-50 px-2 py-0.5 text-rose-950">{organizer.rejectedCount} Rejected</span>}
                    {registrationsCount > 0 && <span className="rounded-md border border-black/20 bg-[#FAF8F5] px-2 py-0.5">{Math.round((organizer.attendeesCount ?? 0) / registrationsCount * 100)}% Turnout</span>}
                </div>
            )}

            {/* Pinned Action Footer */}
            <div className="mt-auto px-4 py-3 border-t border-black/10 flex items-center justify-between gap-3">
                <span className={`text-xs font-semibold text-neutral-600 tabular-nums ${organizer ? "min-w-0" : "truncate"}`} title={organizer?.footerSubtitle}>
                    {organizer ? (organizer.footerSubtitle || "Manage roster, agenda & analytics") : registrationsCount === 0 ? "Be first to join" : `${registrationsCount} registered`}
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
