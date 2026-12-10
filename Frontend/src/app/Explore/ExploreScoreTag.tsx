import React, { useId, useState } from "react";
import { Trophy } from "lucide-react";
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
 * Interactive Orbix Score pill rendered on the right of the Explore card
 * Connect button. Reveals the developer's live leaderboard rank on hover,
 * focus, or tap per WCAG 1.4.13 tooltip rules.
 */
export const ExploreScoreTag: React.FC<ExploreScoreTagProps> = ({ candidate, rank }) => {
    const tooltipId = useId();
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const [toggled, setToggled] = useState(false);
    const [dismissed, setDismissed] = useState(false);

    const resolvedRank = rank !== undefined ? rank : resolveExploreLeaderboardRank(candidate);
    const crownTier = getCrownTier(resolvedRank);
    const isVisible = !dismissed && (hovered || focused || toggled);
    const formattedScore = candidate.orbixScore.toLocaleString();
    const rankSummary = resolvedRank !== null ? `Leaderboard Rank #${resolvedRank}` : "Unranked on Leaderboard";

    const show = () => {
        setDismissed(false);
        setHovered(true);
    };

    const hide = () => {
        setHovered(false);
        setToggled(false);
        setDismissed(false);
    };

    const tierPalette = crownTier ? CROWN_TIER_PALETTES[crownTier] : null;

    return (
        <div
            className="relative inline-flex shrink-0"
            onMouseEnter={show}
            onMouseLeave={hide}
            onKeyDown={(e) => {
                if (e.key === "Escape" && isVisible) {
                    e.stopPropagation();
                    setDismissed(true);
                    setToggled(false);
                }
            }}
        >
            <button
                type="button"
                aria-describedby={tooltipId}
                aria-label={`Orbix Score ${formattedScore}, ${rankSummary}`}
                onFocus={() => {
                    setDismissed(false);
                    setFocused(true);
                }}
                onBlur={() => {
                    setFocused(false);
                    setToggled(false);
                    setDismissed(false);
                }}
                onClick={(e) => {
                    e.stopPropagation();
                    setDismissed(false);
                    setToggled((prev) => !prev);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border-2 border-black bg-[#FFE566] px-2.5 py-1.5 text-xs font-black text-black shadow-[2px_2px_0px_#000] transition-colors hover:bg-[#ffd91a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer"
            >
                <Trophy className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" aria-hidden="true" />
                <span className="min-w-0 font-mono">{formattedScore}</span>
            </button>

            <div
                id={tooltipId}
                role="tooltip"
                aria-hidden={!isVisible}
                className={`absolute bottom-full right-0 pb-2 z-30 transition-all duration-150 ${
                    isVisible
                        ? "opacity-100 visible translate-y-0 pointer-events-auto"
                        : "opacity-0 invisible translate-y-1 pointer-events-none"
                }`}
            >
                <div className="relative flex items-center gap-2 whitespace-nowrap rounded-xl border-2 border-black bg-neutral-950 px-3 py-1.5 text-[11px] font-bold text-white shadow-[3px_3px_0px_#000]">
                    {resolvedRank !== null ? (
                        <>
                            <span className="text-neutral-300">Leaderboard</span>
                            <span className="font-mono font-black text-[#FFE566]">#{resolvedRank}</span>
                            {tierPalette && (
                                <span className={`px-1.5 py-0.5 rounded-md border border-black text-[10px] font-black leading-none ${tierPalette.badgeBg}`}>
                                    {tierPalette.label}
                                </span>
                            )}
                        </>
                    ) : (
                        <span className="text-neutral-200">Unranked on Leaderboard</span>
                    )}
                    <span
                        aria-hidden="true"
                        className="absolute -bottom-[6px] right-4 h-2.5 w-2.5 rotate-45 border-r-2 border-b-2 border-black bg-neutral-950"
                    />
                </div>
            </div>
        </div>
    );
};
