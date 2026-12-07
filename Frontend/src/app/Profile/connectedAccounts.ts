import type { OwnershipStatus } from "../../types/platformVerification";
import type { PublicProfilePlatform } from "../../utils/profileApi";
import { DASHBOARD_PLATFORMS_ORDER, PORTALS } from "../../utils/portalParser";

export interface ConnectedAccountItem {
    portal: string;
    name: string;
    username: string;
    link: string;
    isVerified: boolean;
    ownershipStatus: OwnershipStatus;
    verificationMethod: string | null;
    verifiedAt: string | null;
}

export interface RawConnectedPortalEntry {
    portal?: string;
    username?: string;
    portalUsername?: string;
    portal_username?: string;
    link?: string;
    profileUrl?: string;
    url?: string;
    verified?: boolean;
    ownershipStatus?: OwnershipStatus | string | null;
    ownership_status?: OwnershipStatus | string | null;
    verificationMethod?: string | null;
    verification_method?: string | null;
    verifiedAt?: string | null;
    verified_at?: string | null;
    displayName?: string | null;
    name?: string | null;
}

const PORTAL_ORDER_INDEX = new Map<string, number>(
    DASHBOARD_PLATFORMS_ORDER.map((id, idx) => [id.toLowerCase(), idx])
);

const PORTAL_DISPLAY_NAMES: Record<string, string> = {
    aws: "AWS Builder Center",
    awsbuildercenter: "AWS Builder Center",
    gitlab: "GitLab",
    devto: "Dev.to",
    hashnode: "Hashnode",
};

/**
 * Resolves canonical ownership verification status for a connected platform account.
 * Explicit ownershipStatus always takes precedence over legacy boolean `verified`.
 */
export function resolveAccountOwnershipStatus(entry: {
    ownershipStatus?: OwnershipStatus | string | null;
    ownership_status?: OwnershipStatus | string | null;
    verified?: boolean | null;
}): OwnershipStatus {
    const rawStatus = String(entry.ownershipStatus || entry.ownership_status || "")
        .trim()
        .toUpperCase();

    if (rawStatus === "VERIFIED") return "VERIFIED";
    if (rawStatus === "REVOKED") return "REVOKED";
    if (rawStatus === "CONNECTED_UNVERIFIED") return "CONNECTED_UNVERIFIED";

    return entry.verified === true ? "VERIFIED" : "CONNECTED_UNVERIFIED";
}

function formatPortalDisplayName(portalId: string, fallbackName?: string | null): string {
    if (PORTALS[portalId]?.name) return PORTALS[portalId].name;
    if (PORTAL_DISPLAY_NAMES[portalId]) return PORTAL_DISPLAY_NAMES[portalId];
    if (fallbackName && fallbackName.trim()) return fallbackName.trim();
    return portalId.charAt(0).toUpperCase() + portalId.slice(1);
}

function normalizeUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (!trimmed) return "";
    if (/^(javascript|data|vbscript):/i.test(trimmed)) return "";
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://${trimmed.replace(/^\/+/, "")}`;
}

/**
 * Normalizes, deduplicates, and sorts connected platform accounts for public profile display.
 * Returns all connected accounts (both verified and unverified) so visitors can inspect transparency.
 */
export function resolveConnectedAccounts(
    platforms?: PublicProfilePlatform[] | null,
    connectedPortals?: Record<string, RawConnectedPortalEntry> | null
): ConnectedAccountItem[] {
    const byPortal = new Map<string, ConnectedAccountItem>();

    const upsertEntry = (portalKey: string, entry: RawConnectedPortalEntry) => {
        const portal = portalKey.toLowerCase().trim();
        if (!portal || portal.startsWith("_") || portal === "theme") return;

        const username = String(
            entry.portalUsername || entry.username || entry.portal_username || ""
        ).trim();
        const rawLink = String(entry.link || entry.profileUrl || entry.url || "").trim();
        const resolvedLink = rawLink
            ? normalizeUrl(rawLink)
            : username && PORTALS[portal]
                ? PORTALS[portal].buildUrl(username)
                : "";

        if (!username && !resolvedLink) return;

        const ownershipStatus = resolveAccountOwnershipStatus(entry);
        const isVerified = ownershipStatus === "VERIFIED";
        const candidate: ConnectedAccountItem = {
            portal,
            name: formatPortalDisplayName(portal, entry.displayName || entry.name),
            username,
            link: resolvedLink,
            isVerified,
            ownershipStatus,
            verificationMethod: entry.verificationMethod ?? entry.verification_method ?? null,
            verifiedAt: entry.verifiedAt ?? entry.verified_at ?? null,
        };

        const existing = byPortal.get(portal);
        if (!existing || (!existing.isVerified && candidate.isVerified)) {
            byPortal.set(portal, candidate);
        }
    };

    if (Array.isArray(platforms) && platforms.length > 0) {
        for (const p of platforms) {
            if (!p || !p.portal) continue;
            upsertEntry(p.portal, p);
        }
    } else if (connectedPortals && typeof connectedPortals === "object") {
        for (const [key, value] of Object.entries(connectedPortals)) {
            if (!value || typeof value !== "object") continue;
            upsertEntry(value.portal || key, value);
        }
    }

    return Array.from(byPortal.values()).sort((a, b) => {
        const idxA = PORTAL_ORDER_INDEX.get(a.portal);
        const idxB = PORTAL_ORDER_INDEX.get(b.portal);
        if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
        if (idxA !== undefined) return -1;
        if (idxB !== undefined) return 1;
        return a.name.localeCompare(b.name);
    });
}
