import {
    Award, Building2, CalendarDays, Link2, Palette, ShoppingBag, Trophy, Users,
} from "lucide-react";

export const MANAGEMENT_WORKSPACES = [
    {
        id: "users", label: "Users & Accounts", icon: Users,
        description: "Investigate Personal, Club and Creator accounts and review their verification history.",
        directory: "Account directory", views: { "student-verification": "Student verification" },
    },
    {
        id: "clubs", label: "Clubs", icon: Building2,
        description: "Review institutional communities, verification requests and credibility records.",
        directory: "Club directory", views: { verifications: "Verification queue", disputes: "Credibility disputes" },
    },
    {
        id: "events", label: "Events", icon: CalendarDays,
        description: "Inspect event publication, participation and credential issuance.",
        directory: "Event directory", views: { calendar: "Calendar" },
    },
    {
        id: "creators", label: "Creators", icon: Palette,
        description: "Review creator profiles, publishing activity, verification and recorded earnings.",
        directory: "Creator directory", views: { verification: "Verification" },
    },
    {
        id: "marketplace", label: "Marketplace", icon: ShoppingBag,
        description: "Review digital listings, document security and purchase records.",
        directory: "Listing directory", views: { listings: "Listings", reviews: "Review queue", security: "Document security", orders: "Orders" },
    },
    {
        id: "certificates", label: "Certificates", icon: Award,
        description: "Inspect issued credentials, generation jobs and verification integrity.",
        directory: "Certificate registry", views: { jobs: "Generation jobs", integrity: "Credential integrity" },
    },
    {
        id: "leaderboards", label: "Leaderboards", icon: Trophy,
        description: "Investigate ranked developers, authoritative scores and eligibility signals.",
        directory: "Global ranking directory", views: { institutions: "Institutions", integrity: "Ranking integrity", excluded: "Excluded developers" },
    },
    {
        id: "connected-profiles", label: "Connected Profiles", icon: Link2,
        description: "Review provider adoption, ownership verification and synchronization freshness.",
        directory: "Connection directory", views: { providers: "Providers", conflicts: "Ownership conflicts" },
    },
] as const;

export type ManagementWorkspace = (typeof MANAGEMENT_WORKSPACES)[number];
export type ManagementModule = ManagementWorkspace["id"];

export function managementRecordPath(module: ManagementModule, id: string) {
    const [type, key] = id.split(":");
    const encoded = encodeURIComponent(id);
    const base = `/admin/${module}`;

    if (module === "users" && key && ["personal", "club", "creator"].includes(type)) {
        return `${base}/${type}/${encodeURIComponent(key)}`;
    }
    if (module === "leaderboards") return `${base}/developers/${encoded}`;
    if (module === "marketplace") return `${base}/${type.endsWith("order") ? "orders" : "listings"}/${encoded}`;
    if (id.includes(":")) return `${base}/records/${encoded}`;
    return `${base}/${encoded}`;
}

type Page = { kind: "directory"; view: string; title: string } | { kind: "detail"; id: string } | { kind: "unavailable" };

export function resolveManagementPage(workspace: ManagementWorkspace, route: string): Page {
    const [section, id, unmatched] = route.replace(/\/$/, "").split("/");
    if (unmatched !== undefined) return { kind: "unavailable" };
    if (!section) return { kind: "directory", view: "", title: workspace.directory };

    const views: Record<string, string> = workspace.views;
    if (!id && Object.hasOwn(views, section)) return { kind: "directory", view: section, title: views[section] };
    if (id && section === "records") return { kind: "detail", id };
    if (workspace.id === "users" && id && ["personal", "club", "creator"].includes(section)) {
        return { kind: "detail", id: `${section}:${id}` };
    }
    if (workspace.id === "marketplace" && id && ["listings", "orders"].includes(section)) return { kind: "detail", id };
    if (workspace.id === "marketplace" && section === "listings") {
        return { kind: "directory", view: "", title: workspace.directory };
    }
    if (workspace.id === "leaderboards" && id && section === "developers") return { kind: "detail", id };
    if (!id && !["users", "marketplace"].includes(workspace.id)) return { kind: "detail", id: section };
    return { kind: "unavailable" };
}

