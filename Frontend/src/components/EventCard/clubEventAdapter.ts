import type { CollegeEventItem } from "../../api/collegeEventsApi";
import type { ClubEvent } from "../../store/clubEventsSlice";
import type { EventCardOrganizerOptions } from "./EventCard";

interface EventClubIdentity {
    name: string;
    slug?: string | null;
    logoUrl?: string | null;
    coverImageUrl?: string | null;
    collegeName?: string | null;
}

export function adaptClubEvent(event: ClubEvent, club: EventClubIdentity): CollegeEventItem {
    return {
        ...event,
        clubName: club.name,
        clubSlug: club.slug || "",
        clubLogoUrl: club.logoUrl || "",
        clubBannerUrl: club.coverImageUrl || "",
        collegeName: club.collegeName || "",
        likesCount: event.likesCount ?? 0,
        registrationsCount: event.registrationsCount ?? 0,
        hasLiked: false,
        isRegistered: false,
        registrationStatus: null,
        ticketCode: null,
    };
}

export function clubEventOrganizerOptions(event: ClubEvent): EventCardOrganizerOptions {
    return {
        attendeesCount: event.attendeesCount,
        rejectedCount: event.rejectedCount,
        isOptimistic: event.isOptimistic,
    };
}
