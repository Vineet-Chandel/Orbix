import React, { useId } from "react";
import { CROWN_TIER_PALETTES, getCrownTier } from "./crownTiers";

export type RankCrownSize = "xs" | "sm" | "lg";

const CROWN_SIZE_CLASSES: Record<RankCrownSize, string> = {
    xs: "w-[32px] h-[27px] -top-[17px] -left-[11px]",
    sm: "w-[40px] h-[34px] sm:w-[46px] sm:h-[39px] -top-[25px] -left-[15px] sm:-top-[29px] sm:-left-[17px]",
    lg: "w-[62px] h-[52px] sm:w-[68px] sm:h-[57px] -top-[35px] -left-[15px] sm:-top-[37px] sm:-left-[17px]",
};

export interface RankCrownProps {
    rank: number | null | undefined;
    size?: RankCrownSize;
    className?: string;
}

/**
 * RankCrown
 *
 * Sculpted 3D SVG crown tailored for Top-10 avatar frames (#1 Gold, #2 Silver,
 * #3 Bronze, #4-10 Blue), with a parallel curved brow collar that wraps right
 * onto the upper-left avatar border edge and gleams in periodic intervals.
 */
export const RankCrown: React.FC<RankCrownProps> = ({ rank, size = "sm", className = "" }) => {
    const tier = getCrownTier(rank);
    const uid = useId().replace(/:/g, "");

    if (!tier || typeof rank !== "number") return null;

    const palette = CROWN_TIER_PALETTES[tier];
    const wholeRank = Math.floor(rank);
    const delayStyle = { "--crown-delay": `${(wholeRank - 1) * 260}ms` } as React.CSSProperties;

    return (
        <span
            aria-hidden="true"
            data-crown-tier={tier}
            data-crown-rank={wholeRank}
            style={delayStyle}
            className={`orbix-rank-crown pointer-events-none select-none absolute z-20 ${CROWN_SIZE_CLASSES[size]} ${className}`.trim()}
        >
            <svg viewBox="0 0 64 54" fill="none" className="w-full h-full overflow-visible">
                <defs>
                    <linearGradient id={`${uid}-metal`} x1="6" y1="10" x2="58" y2="46" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor={palette.highlight} />
                        <stop offset="38%" stopColor={palette.mid} />
                        <stop offset="100%" stopColor={palette.deep} />
                    </linearGradient>
                    <linearGradient id={`${uid}-rim`} x1="8" y1="36" x2="56" y2="49" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor={palette.highlight} />
                        <stop offset="48%" stopColor={palette.mid} />
                        <stop offset="100%" stopColor={palette.rimShadow} />
                    </linearGradient>
                    <linearGradient id={`${uid}-shade`} x1="32" y1="12" x2="58" y2="44" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#000000" stopOpacity="0" />
                        <stop offset="100%" stopColor="#000000" stopOpacity="0.32" />
                    </linearGradient>
                    <clipPath id={`${uid}-clip`}>
                        <path d="M9 42 L6 17 L19 28 L32 9 L45 28 L58 17 L55 42 Q32 36 9 42 Z" />
                    </clipPath>
                </defs>

                {/* Back inner concave crown wall showing hollow 3D ring interior */}
                <path
                    d="M11 40 L15.5 21 L25 30 L32 16.5 L39 30 L48.5 21 L53 40 Q32 35 11 40 Z"
                    fill={palette.innerBowl}
                    stroke="#111111"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                />

                {/* Main 3D cylindrical front crown spires */}
                <path
                    d="M9 42 L6 17 L19 28 L32 9 L45 28 L58 17 L55 42 Q32 36 9 42 Z"
                    fill={`url(#${uid}-metal)`}
                    stroke="#111111"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                />

                {/* Sculpted right-half shade for 3D volumetric turn */}
                <path
                    d="M32 9 L45 28 L58 17 L55 42 Q43 38 32 39 Z"
                    fill={`url(#${uid}-shade)`}
                />

                {/* Specular ridge highlight along left faces */}
                <path
                    d="M11 39 L8.5 20.5 L19.5 30 L32 12"
                    stroke="#FFFFFF"
                    strokeOpacity="0.7"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />

                {/* Periodic metallic gleam sweep */}
                <g clipPath={`url(#${uid}-clip)`}>
                    <rect
                        x="-16"
                        y="6"
                        width="14"
                        height="44"
                        transform="skewX(-20)"
                        fill="#FFFFFF"
                        fillOpacity="0.62"
                        className="orbix-crown-glint"
                    />
                </g>

                {/* Subtle dark contact shadow along the curved underside */}
                <path
                    d="M10.5 48.5 Q32 41.5 53.5 48.5"
                    stroke="#000000"
                    strokeOpacity="0.44"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                />

                {/* Parallel curved 3D brow collar hugging the rounded corner/ring border */}
                <path
                    d="M8.5 41.5 Q32 34.5 55.5 41.5 L54 47.8 Q32 40.8 10 47.8 Z"
                    fill={`url(#${uid}-rim)`}
                    stroke="#111111"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                />

                {/* Left, center, and right royal spire orbs */}
                <circle cx="6" cy="15.5" r="3.4" fill={palette.gemSide} stroke="#111111" strokeWidth="1.8" />
                <circle cx="32" cy="7.5" r="4.2" fill={palette.gemCenter} stroke="#111111" strokeWidth="1.9" />
                <circle cx="58" cy="15.5" r="3.4" fill={palette.gemSide} stroke="#111111" strokeWidth="1.8" />
                <circle cx="30.7" cy="6.2" r="1.2" fill="#FFFFFF" fillOpacity="0.92" />

                {/* Center faceted jewel clasp set into the band */}
                <path
                    d="M32 30 L35.8 34.5 L32 39 L28.2 34.5 Z"
                    fill={palette.gemCenter}
                    stroke="#111111"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                />
            </svg>
        </span>
    );
};
