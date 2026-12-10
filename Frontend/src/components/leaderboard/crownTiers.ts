export type CrownTier = "gold" | "silver" | "bronze" | "blue";

export interface CrownPalette {
    label: string;
    highlight: string;
    mid: string;
    deep: string;
    innerBowl: string;
    rimShadow: string;
    gemCenter: string;
    gemSide: string;
    badgeBg: string;
}

export const CROWN_TIER_PALETTES: Record<CrownTier, CrownPalette> = {
    gold: {
        label: "Gold",
        highlight: "#FFF6BE",
        mid: "#FFD43B",
        deep: "#D97706",
        innerBowl: "#78350F",
        rimShadow: "#92400E",
        gemCenter: "#EF4444",
        gemSide: "#10B981",
        badgeBg: "bg-[#FFE566] text-black",
    },
    silver: {
        label: "Silver",
        highlight: "#FFFFFF",
        mid: "#E2E8F0",
        deep: "#64748B",
        innerBowl: "#334155",
        rimShadow: "#475569",
        gemCenter: "#3B82F6",
        gemSide: "#A855F7",
        badgeBg: "bg-[#E2E8F0] text-black",
    },
    bronze: {
        label: "Bronze",
        highlight: "#FDE68A",
        mid: "#E09145",
        deep: "#9A4217",
        innerBowl: "#451A03",
        rimShadow: "#7C2D12",
        gemCenter: "#F59E0B",
        gemSide: "#14B8A6",
        badgeBg: "bg-[#E5B88C] text-black",
    },
    blue: {
        label: "Top 10",
        highlight: "#E0F2FE",
        mid: "#3B82F6",
        deep: "#1D4ED8",
        innerBowl: "#172554",
        rimShadow: "#1E3A8A",
        gemCenter: "#22D3EE",
        gemSide: "#F8FAFC",
        badgeBg: "bg-[#DBEAFE] text-black",
    },
};

export function getCrownTier(rank: number | null | undefined): CrownTier | null {
    if (typeof rank !== "number" || !Number.isFinite(rank) || rank < 1 || rank > 10) {
        return null;
    }
    const whole = Math.floor(rank);
    if (whole === 1) return "gold";
    if (whole === 2) return "silver";
    if (whole === 3) return "bronze";
    return "blue";
}
