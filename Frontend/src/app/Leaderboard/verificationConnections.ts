export interface VerificationConnection {
    portal: string;
    username: string;
    verified: boolean;
}

export interface PlatformVerificationCounts {
    verifiedCount: number;
    unverifiedCount: number;
    totalConnected: number;
}

export interface LeaderboardVerificationUIState {
    showModal: boolean;
    showStatusRow: boolean;
    verifiedCount: number;
    unverifiedCount: number;
    totalConnected: number;
    reason?: "loading" | "error" | "all_verified" | "no_connected_accounts";
}

/** Ownership must come from the server's explicit status, never a profile sync flag. */
export function getVerificationConnections(platforms: Array<Record<string, unknown>> = []): VerificationConnection[] {
    const connections = new Map<string, VerificationConnection>();
    for (const platform of platforms) {
        if (!platform || typeof platform !== "object") continue;
        if (platform.disconnected === true || platform.isDisconnected === true || platform.status === "disconnected") {
            continue;
        }

        const portal = String(platform.portal || "").trim().toLowerCase();
        const username = String(platform.portalUsername || platform.portal_username || platform.username || "").trim();
        if (!portal || !username) continue;

        const isVerified = (platform.ownershipStatus || platform.ownership_status) === "VERIFIED";

        const existing = connections.get(portal);
        // If an entry for this portal already exists, do not overwrite a verified connection with an unverified one
        if (existing?.verified && !isVerified) {
            continue;
        }

        connections.set(portal, {
            portal,
            username,
            verified: isVerified,
        });
    }
    return [...connections.values()];
}

/**
 * Calculates authoritative verified and unverified platform connection counts.
 * Disconnected platforms or platforms without handles are not counted.
 */
export function calculateVerificationCounts(connections: VerificationConnection[]): PlatformVerificationCounts {
    let verifiedCount = 0;
    let unverifiedCount = 0;
    for (const conn of connections) {
        if (conn.verified) {
            verifiedCount++;
        } else {
            unverifiedCount++;
        }
    }
    return {
        verifiedCount,
        unverifiedCount,
        totalConnected: connections.length,
    };
}

/**
 * Determines the authoritative leaderboard verification awareness UI state.
 *
 * Rules:
 * - 0 connected accounts -> showModal: false, showStatusRow: false (neither component)
 * - unverifiedCount > 0 -> showStatusRow: true (persistent status row visible)
 * - unverifiedCount > 0 && verifiedCount === 0 -> showModal: true (initial entry modal)
 * - unverifiedCount === 0 && totalConnected > 0 -> all verified, showModal: false, showStatusRow: false
 * - loading or error -> both components safely suppressed
 */
export function determineLeaderboardVerificationUIState(params: {
    verifiedCount: number;
    unverifiedCount: number;
    loading?: boolean;
    error?: boolean;
}): LeaderboardVerificationUIState {
    const { verifiedCount, unverifiedCount, loading, error } = params;
    const totalConnected = (verifiedCount || 0) + (unverifiedCount || 0);

    if (loading) {
        return {
            showModal: false,
            showStatusRow: false,
            verifiedCount: 0,
            unverifiedCount: 0,
            totalConnected: 0,
            reason: "loading",
        };
    }
    if (error) {
        return {
            showModal: false,
            showStatusRow: false,
            verifiedCount: 0,
            unverifiedCount: 0,
            totalConnected: 0,
            reason: "error",
        };
    }

    if (totalConnected === 0) {
        return {
            showModal: false,
            showStatusRow: false,
            verifiedCount: 0,
            unverifiedCount: 0,
            totalConnected: 0,
            reason: "no_connected_accounts",
        };
    }

    if (unverifiedCount === 0) {
        return {
            showModal: false,
            showStatusRow: false,
            verifiedCount,
            unverifiedCount: 0,
            totalConnected,
            reason: "all_verified",
        };
    }

    // unverifiedCount > 0
    return {
        showModal: verifiedCount === 0,
        showStatusRow: true,
        verifiedCount,
        unverifiedCount,
        totalConnected,
    };
}
