import React, { useState } from "react";
import { Award, Crown, Trophy } from "lucide-react";
import { CROWN_TIER_PALETTES, getCrownTier } from "../../components/leaderboard/crownTiers";
import type { ExploreDeveloper } from "../../utils/profileApi";
import { resolveExploreLeaderboardRank } from "./exploreRank";

export interface ExploreScoreTagProps {
    candidate: Pick<ExploreDeveloper, "id" | "username" | "orbixScore" | "leaderboardRank">;
    rank?: number | null;
}

/**
 * ExploreScoreTag
 *
 * Interactive Orbix Score pill rendered to the right of the Explore card
 * Connect button. Morphs in place on hover, focus, or tap to show the
 * user's leaderboard ranking using a dual-layer CSS grid so width never jumps.
 */
export const ExploreScoreTag: React.FC<ExploreScoreTagProps> = ({ candidate, rank }) => {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const [toggled, setToggled] = useState(false);

    const resolvedRank = rank !== undefined ? rank : resolveExploreLeaderboardRank(candidate);
    const crownTier = getCrownTier(resolvedRank);
    const showRank = hovered || focused || toggled;
    const formattedScore = candidate.orbixScore.toLocaleString();
    const rankLabel = resolvedRank !== null ? `Rank #${resolvedRank}` : "Unranked";
    const rankSummary = resolvedRank !== null ? `Leaderboard Rank #${resolvedRank}` : "Unranked on Leaderboard";
    const tierPalette = crownTier ? CROWN_TIER_PALETTES[crownTier] : null;

    return (
        <button
            type="button"
            aria-pressed={toggled || undefined}
            aria-label={`Orbix Score ${formattedScore}, ${rankSummary}`}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => {
                setHovered(false);
                setToggled(false);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => {
                setFocused(false);
                setToggled(false);
            }}
            onKeyDown={(e) => {
                if (e.key === "Escape" && showRank) {
                    e.stopPropagation();
                    setHovered(false);
                    setFocused(false);
                    setToggled(false);
                }
            }}
            onClick={(e) => {
                e.stopPropagation();
                setToggled((prev) => !prev);
            }}
            className="relative inline-flex min-h-[34px] items-center justify-center overflow-hidden rounded-xl border-2 border-black bg-[#FFE566] px-2.5 py-1.5 text-xs font-black text-black shadow-[2px_2px_0px_#000] transition-colors duration-150 hover:bg-[#ffd91a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer"
        >
            <span className="grid grid-cols-1 grid-rows-1 items-center justify-items-center">
                {/* Default Layer: Orbix Score */}
                <span
                    aria-hidden={showRank}
                    className={`col-start-1 row-start-1 inline-flex items-center gap-1.5 transition-[opacity,transform] duration-200 ease-out ${
                        showRank
                            ? "opacity-0 motion-safe:-translate-y-2 pointer-events-none select-none"
                            : "opacity-100 translate-y-0"
                    }`}
                >
                    <Trophy className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" aria-hidden="true" />
                    <span className="min-w-0 font-mono">{formattedScore}</span>
                </span>

                {/* Hover/Focus Layer: Leaderboard Ranking */}
                <span
                    aria-hidden={!showRank}
                    className={`col-start-1 row-start-1 inline-flex items-center gap-1.5 whitespace-nowrap transition-[opacity,transform] duration-200 ease-out ${
                        showRank
                            ? "opacity-100 translate-y-0"
                            : "opacity-0 motion-safe:translate-y-2 pointer-events-none select-none"
                    }`}
                >
                    {resolvedRank !== null ? (
                        <>
                            {crownTier ? (
                                <Crown
                                    className="w-3.5 h-3.5 shrink-0 stroke-[2.2] text-black"
                                    style={{ fill: tierPalette?.mid }}
                                    aria-hidden="true"
                                />
                            ) : (
                                <Award className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" aria-hidden="true" />
                            )}
                            <span className="font-mono font-black">{rankLabel}</span>
                        </>
                    ) : (
                        <span className="font-mono font-bold text-neutral-800">{rankLabel}</span>
                    )}
                </span>
            </span>
        </button>
    );
};
