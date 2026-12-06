import type { User } from "../../store/userSlice";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";

export type NavAccountKind = "personal" | "club" | "creator";

export type NavAccountIconKey =
    | "leaderboard"
    | "explore"
    | "events"
    | "clubs"
    | "projects"
    | "resume"
    | "profile"
    | "settings"
    | "dashboard"
    | "analytics"
    | "certificates"
    | "workspace"
    | "recruitment"
    | "announcements"
    | "status"
    | "docs"
    | "blogs"
    | "notes"
    | "roadmaps"
    | "marketplace";

export interface NavAccountField {
    id: string;
    label: string;
    description: string;
    to: string;
    icon: NavAccountIconKey;
    accentColor: string;
}

export interface NavAccountHeaderLink {
    label: string;
    to: string;
}

export function resolveNavAccountKind(params: {
    isLoggedIn: boolean;
    accountType?: string;
    hasCreator: boolean;
}): NavAccountKind | null {
    if (params.isLoggedIn) {
        return params.accountType === "club" ? "club" : "personal";
    }
    if (params.hasCreator) {
        return "creator";
    }
    return null;
}

export function isApprovedClubAccount(user: User | null | undefined): boolean {
    if (!user || user.accountType !== "club") return false;
    return user.clubStatus === "approved" || Boolean(user.verifiedClub);
}

export function getNavAccountBadge(
    kind: NavAccountKind,
    user?: User | null,
    creator?: EducatorStatus | null
): { label: string; bgClass: string } {
    if (kind === "creator") {
        return {
            label: creator?.platform?.verifiedAt ? "CREATOR" : "CREATOR · SETUP",
            bgClass: "bg-[#38BDF8] text-black",
        };
    }
    if (kind === "club") {
        return isApprovedClubAccount(user)
            ? { label: "CLUB", bgClass: "bg-[#FFE566] text-black" }
            : { label: "CLUB · REVIEW", bgClass: "bg-amber-200 text-black" };
    }
    return {
        label: "PERSONAL",
        bgClass: "bg-[#a2ff86] text-black",
    };
}

export function getNavAccountSectionTitle(
    kind: NavAccountKind,
    user?: User | null
): string {
    if (kind === "creator") return "Creator Studio";
    if (kind === "club") {
        return isApprovedClubAccount(user) ? "Club Workspace" : "Club Onboarding";
    }
    return "Personal Shortcuts";
}

export function getNavAccountHeaderLink(
    kind: NavAccountKind,
    user?: User | null,
    creator?: EducatorStatus | null
): NavAccountHeaderLink | null {
    if (kind === "personal" && user?.username) {
        return {
            label: "Public Card",
            to: `/profile/u/${encodeURIComponent(user.username)}`,
        };
    }
    if (kind === "club" && isApprovedClubAccount(user) && user?.verifiedClub?.slug) {
        return {
            label: "Public Page",
            to: `/clubs/${encodeURIComponent(user.verifiedClub.slug)}`,
        };
    }
    if (kind === "creator" && creator) {
        return {
            label: creator.platform?.verifiedAt ? "Public Settings" : "Verify Platform",
            to: "/educator/status",
        };
    }
    return null;
}

export function getNavAccountFields(
    kind: NavAccountKind,
    user?: User | null
): NavAccountField[] {
    if (kind === "personal") {
        return [
            {
                id: "leaderboard",
                label: "Leaderboard",
                description: "Global & campus ranks",
                to: "/leaderboard",
                icon: "leaderboard",
                accentColor: "#FFE566",
            },
            {
                id: "explore",
                label: "Explore",
                description: "Discover developers",
                to: "/explore",
                icon: "explore",
                accentColor: "#38BDF8",
            },
            {
                id: "college-events",
                label: "College Events",
                description: "Hackathons & fests",
                to: "/college-events",
                icon: "events",
                accentColor: "#a2ff86",
            },
            {
                id: "campus-clubs",
                label: "Campus Clubs",
                description: "Chapters & teams",
                to: "/college-clubs",
                icon: "clubs",
                accentColor: "#FFE566",
            },
            {
                id: "projects",
                label: "Projects",
                description: "Showcase builds",
                to: "/projects",
                icon: "projects",
                accentColor: "#38BDF8",
            },
            {
                id: "resume",
                label: "Resume",
                description: "Analyzer & sync",
                to: "/resume",
                icon: "resume",
                accentColor: "#ff80d7",
            },
            {
                id: "profile",
                label: "Profile",
                description: "Edit developer card",
                to: "/profile",
                icon: "profile",
                accentColor: "#a2ff86",
            },
            {
                id: "settings",
                label: "Settings",
                description: "Account & privacy",
                to: "/settings",
                icon: "settings",
                accentColor: "#FAF6EE",
            },
        ];
    }

    if (kind === "club") {
        if (!isApprovedClubAccount(user)) {
            return [
                {
                    id: "club-status",
                    label: "Club Status",
                    description: "Review progress",
                    to: "/club/status",
                    icon: "status",
                    accentColor: "#FFE566",
                },
                {
                    id: "clubs-directory",
                    label: "Explore Clubs",
                    description: "Campus directory",
                    to: "/clubs",
                    icon: "clubs",
                    accentColor: "#a2ff86",
                },
                {
                    id: "docs",
                    label: "Verification Docs",
                    description: "Review standards",
                    to: "/docs",
                    icon: "docs",
                    accentColor: "#38BDF8",
                },
                {
                    id: "blogs",
                    label: "Blogs",
                    description: "Guides & updates",
                    to: "/blogs",
                    icon: "blogs",
                    accentColor: "#FAF6EE",
                },
            ];
        }

        return [
            {
                id: "club-events",
                label: "Events",
                description: "Host & manage",
                to: "/club/events",
                icon: "events",
                accentColor: "#FFE566",
            },
            {
                id: "club-analytics",
                label: "Event Tracking",
                description: "Metrics & insights",
                to: "/club/analytics",
                icon: "analytics",
                accentColor: "#38BDF8",
            },
            {
                id: "club-certificates",
                label: "Certificates",
                description: "Studio & issuance",
                to: "/club/certificates",
                icon: "certificates",
                accentColor: "#a2ff86",
            },
            {
                id: "club-workspace",
                label: "Team Workspace",
                description: "Channels & tasks",
                to: "/club/team-workspace",
                icon: "workspace",
                accentColor: "#FFE566",
            },
            {
                id: "club-recruitment",
                label: "Recruitment",
                description: "Member applications",
                to: "/club/recruitment",
                icon: "recruitment",
                accentColor: "#38BDF8",
            },
            {
                id: "club-announcements",
                label: "Announcements",
                description: "Member broadcasts",
                to: "/club/announcements",
                icon: "announcements",
                accentColor: "#a2ff86",
            },
            {
                id: "club-profile",
                label: "Manage Profile",
                description: "Club storefront",
                to: "/club/profile",
                icon: "profile",
                accentColor: "#ff80d7",
            },
            {
                id: "club-settings",
                label: "Settings",
                description: "Permissions & access",
                to: "/club/settings",
                icon: "settings",
                accentColor: "#FAF6EE",
            },
        ];
    }

    return [
        {
            id: "educator-overview",
            label: "Overview",
            description: "Creator home",
            to: "/educator",
            icon: "dashboard",
            accentColor: "#FFE566",
        },
        {
            id: "educator-notes",
            label: "My Notes",
            description: "Manage study notes",
            to: "/educator/content/notes",
            icon: "notes",
            accentColor: "#a2ff86",
        },
        {
            id: "educator-roadmaps",
            label: "Roadmaps",
            description: "Learning paths",
            to: "/educator/content/roadmaps",
            icon: "roadmaps",
            accentColor: "#38BDF8",
        },
        {
            id: "educator-blogs",
            label: "Creator Blogs",
            description: "Publish articles",
            to: "/educator/content/blogs",
            icon: "blogs",
            accentColor: "#FFE566",
        },
        {
            id: "educator-analytics",
            label: "Analytics",
            description: "Profile visit stats",
            to: "/educator/analytics",
            icon: "analytics",
            accentColor: "#38BDF8",
        },
        {
            id: "educator-profile",
            label: "Creator Profile",
            description: "Public visibility",
            to: "/educator/status",
            icon: "profile",
            accentColor: "#ff80d7",
        },
        {
            id: "notes-marketplace",
            label: "Marketplace",
            description: "Browse live notes",
            to: "/notes",
            icon: "marketplace",
            accentColor: "#a2ff86",
        },
        {
            id: "educator-settings",
            label: "Settings",
            description: "Platforms & security",
            to: "/educator/settings",
            icon: "settings",
            accentColor: "#FAF6EE",
        },
    ];
}
