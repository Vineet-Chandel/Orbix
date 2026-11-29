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

export type LeaderboardVerificationUIState =
    | {
          type: "modal";
          hasConnectedPlatforms: boolean;
          verifiedCount: 0;
          unverifiedCount: number;
          title: string;
          message: string;
          supportingText: string;
      }
    | {
          type: "banner";
          verifiedCount: number;
          unverifiedCount: number;
          title: string;
          message: string;
          countSummary: string;
      }
    | {
          type: "none";
          verifiedCount?: number;
          unverifiedCount?: number;
          reason?: "loading" | "error" | "all_verified";
      };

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
 * Mutually exclusive states:
 * - 0 verified, 0 unverified  -> modal (no connected accounts message)
 * - 0 verified, 1+ unverified -> modal (unverified connected accounts message)
 * - 1+ verified, 1+ unverified -> persistent banner
 * - 1+ verified, 0 unverified -> none
 * Loading and error states safely suppress modal and banner.
 */
export function determineLeaderboardVerificationUIState(params: {
    verifiedCount: number;
    unverifiedCount: number;
    loading?: boolean;
    error?: boolean;
}): LeaderboardVerificationUIState {
    if (params.loading) {
        return { type: "none", reason: "loading" };
    }
    if (params.error) {
        return { type: "none", reason: "error" };
    }

    const { verifiedCount, unverifiedCount } = params;

    if (verifiedCount === 0) {
        const hasConnectedPlatforms = unverifiedCount > 0;
        return {
            type: "modal",
            hasConnectedPlatforms,
            verifiedCount: 0,
            unverifiedCount,
            title: "You're not leaderboard-eligible yet!",
            message: hasConnectedPlatforms
                ? "You haven't verified ownership of any connected coding-platform account yet. Verify at least one platform to make its statistics eligible for leaderboard scoring."
                : "You haven't connected or verified any coding-platform accounts yet. Connect a platform and verify ownership to start contributing to the Orbix leaderboard.",
            supportingText:
                "You can still explore the leaderboard. Your competitive score contribution will remain zero until at least one platform is verified.",
        };
    }

    if (unverifiedCount > 0) {
        return {
            type: "banner",
            verifiedCount,
            unverifiedCount,
            title: "Not all your platforms are verified",
            message:
                "Some of your connected coding-platform accounts haven't been verified yet. Only verified platforms contribute to your leaderboard score.",
            countSummary: `${verifiedCount} verified · ${unverifiedCount} unverified`,
        };
    }

    return {
        type: "none",
        verifiedCount,
        unverifiedCount: 0,
        reason: "all_verified",
    };
}
