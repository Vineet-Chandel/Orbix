import type { LeaderboardCachePayload } from "../../store/leaderboardSlice";
import type { ExploreDeveloper } from "../../utils/profileApi";

/**
 * Resolves a developer's global leaderboard rank using the authoritative rank
 * returned by `/api/profiles/explore`, falling back to cached Redux global
 * standings when present.
 */
export function resolveExploreLeaderboardRank(
    candidate: Pick<ExploreDeveloper, "id" | "username" | "leaderboardRank">,
    globalCache?: Record<string, LeaderboardCachePayload> | null
): number | null {
    if (
        typeof candidate.leaderboardRank === "number" &&
        Number.isFinite(candidate.leaderboardRank) &&
        candidate.leaderboardRank >= 1
    ) {
        return Math.floor(candidate.leaderboardRank);
    }

    if (!globalCache) return null;
    const normalizedUsername = candidate.username?.trim().toLowerCase();

    for (const key of Object.keys(globalCache)) {
        // Only match unscoped all-time standings (filter=all, search=empty) for global rank accuracy
        if (!key.includes("_prall_time_fall_s_")) continue;
        const bucket = globalCache[key];
        if (!bucket) continue;

        const sources = [...(bucket.podium || []), ...(bucket.entries || [])];
        for (const entry of sources) {
            const sameId = Boolean(candidate.id && entry.userId === candidate.id);
            const sameUser = Boolean(normalizedUsername && entry.username?.toLowerCase() === normalizedUsername);
            if ((sameId || sameUser) && typeof entry.rank === "number" && entry.rank >= 1) {
                return Math.floor(entry.rank);
            }
        }
    }

    return null;
}
