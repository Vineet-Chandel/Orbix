export type PixelButtonPresetColor =
    | "blue"
    | "green"
    | "red"
    | "yellow"
    | "black"
    | "purple"
    | "orange"
    | "cyan"
    | "pink"
    | "lime"
    | "white";

export type PixelButtonColor = PixelButtonPresetColor | `#${string}`;

export interface PixelButtonPalette {
    id: string;
    base: string;
    baseGradientEnd: string;
    border: string;
    innerHighlight: string;
    innerRing: string;
    text: string;
    iconBadgeBg: string;
    shadowColor: string;
    focusRing: string;
    isLightSurface: boolean;
    pixelBaseColors: readonly string[];
    pixelGlowColors: readonly string[];
    pixelSparkColor: string;
}

export const PIXEL_BUTTON_PALETTES: Record<PixelButtonPresetColor, PixelButtonPalette> = {
    blue: {
        id: "blue",
        base: "#2B5CFD",
        baseGradientEnd: "#1E46D6",
        border: "#1534A8",
        innerHighlight: "rgba(255, 255, 255, 0.34)",
        innerRing: "rgba(191, 219, 254, 0.28)",
        text: "#FFFFFF",
        iconBadgeBg: "rgba(255, 255, 255, 0.16)",
        shadowColor: "rgba(43, 92, 253, 0.44)",
        focusRing: "#1E40AF",
        isLightSurface: false,
        pixelBaseColors: ["#1D3FB8", "#234BE0", "#2B5CFD", "#3467FF", "#2753E8"],
        pixelGlowColors: ["#3B6EFF", "#5487FF", "#6FA0FF", "#8EB7FF"],
        pixelSparkColor: "#B8D2FF",
    },
    green: {
        id: "green",
        base: "#15803D",
        baseGradientEnd: "#166534",
        border: "#0D4722",
        innerHighlight: "rgba(255, 255, 255, 0.30)",
        innerRing: "rgba(187, 247, 208, 0.26)",
        text: "#FFFFFF",
        iconBadgeBg: "rgba(255, 255, 255, 0.16)",
        shadowColor: "rgba(22, 163, 74, 0.40)",
        focusRing: "#14532D",
        isLightSurface: false,
        pixelBaseColors: ["#124D29", "#166534", "#15803D", "#169848", "#197A3F"],
        pixelGlowColors: ["#1FB556", "#34D36E", "#5EE68E", "#86EFAC"],
        pixelSparkColor: "#B6F7CD",
    },
    red: {
        id: "red",
        base: "#DC2626",
        baseGradientEnd: "#B91C1C",
        border: "#7F1D1D",
        innerHighlight: "rgba(255, 255, 255, 0.32)",
        innerRing: "rgba(254, 202, 202, 0.26)",
        text: "#FFFFFF",
        iconBadgeBg: "rgba(255, 255, 255, 0.16)",
        shadowColor: "rgba(220, 38, 38, 0.42)",
        focusRing: "#991B1B",
        isLightSurface: false,
        pixelBaseColors: ["#991B1B", "#B91C1C", "#DC2626", "#E11D48", "#C52222"],
        pixelGlowColors: ["#EA3C3C", "#F45C5C", "#F87D7D", "#FCA5A5"],
        pixelSparkColor: "#FECACA",
    },
    yellow: {
        id: "yellow",
        base: "#FFE34A",
        baseGradientEnd: "#FACC15",
        border: "#000000",
        innerHighlight: "rgba(255, 255, 255, 0.52)",
        innerRing: "rgba(255, 255, 255, 0.36)",
        text: "#000000",
        iconBadgeBg: "rgba(0, 0, 0, 0.10)",
        shadowColor: "rgba(234, 179, 8, 0.42)",
        focusRing: "#000000",
        isLightSurface: true,
        pixelBaseColors: ["#EAB308", "#FACC15", "#FDE047", "#FFE34A", "#F5C418"],
        pixelGlowColors: ["#FDE668", "#FEF08A", "#FEF6AE", "#FEF9C3"],
        pixelSparkColor: "#FFFCE0",
    },
    black: {
        id: "black",
        base: "#0B0D12",
        baseGradientEnd: "#171B24",
        border: "#000000",
        innerHighlight: "rgba(255, 255, 255, 0.20)",
        innerRing: "rgba(255, 255, 255, 0.14)",
        text: "#FFFFFF",
        iconBadgeBg: "rgba(255, 255, 255, 0.14)",
        shadowColor: "rgba(15, 23, 42, 0.38)",
        focusRing: "#000000",
        isLightSurface: false,
        pixelBaseColors: ["#08090D", "#11151E", "#191E2A", "#222938", "#151924"],
        pixelGlowColors: ["#2D3748", "#475569", "#64748B", "#94A3B8"],
        pixelSparkColor: "#CBD5E1",
    },
    purple: {
        id: "purple",
        base: "#6D28D9",
        baseGradientEnd: "#5B21B6",
        border: "#4C1D95",
        innerHighlight: "rgba(255, 255, 255, 0.32)",
        innerRing: "rgba(221, 214, 254, 0.26)",
        text: "#FFFFFF",
        iconBadgeBg: "rgba(255, 255, 255, 0.16)",
        shadowColor: "rgba(109, 40, 217, 0.42)",
        focusRing: "#4C1D95",
        isLightSurface: false,
        pixelBaseColors: ["#4C1D95", "#5B21B6", "#6D28D9", "#7C3AED", "#6526CC"],
        pixelGlowColors: ["#7E4BF5", "#936BF8", "#A78BFA", "#C4B5FD"],
        pixelSparkColor: "#DDD6FE",
    },
    orange: {
        id: "orange",
        base: "#C2410C",
        baseGradientEnd: "#9A3412",
        border: "#7C2D12",
        innerHighlight: "rgba(255, 255, 255, 0.32)",
        innerRing: "rgba(254, 215, 170, 0.26)",
        text: "#FFFFFF",
        iconBadgeBg: "rgba(255, 255, 255, 0.16)",
        shadowColor: "rgba(234, 88, 12, 0.40)",
        focusRing: "#9A3412",
        isLightSurface: false,
        pixelBaseColors: ["#7C2D12", "#9A3412", "#C2410C", "#EA580C", "#B43B0B"],
        pixelGlowColors: ["#EA681C", "#F97316", "#FB923C", "#FDBA74"],
        pixelSparkColor: "#FED7AA",
    },
    cyan: {
        id: "cyan",
        base: "#0E7490",
        baseGradientEnd: "#155E75",
        border: "#164E63",
        innerHighlight: "rgba(255, 255, 255, 0.34)",
        innerRing: "rgba(165, 243, 252, 0.26)",
        text: "#FFFFFF",
        iconBadgeBg: "rgba(255, 255, 255, 0.16)",
        shadowColor: "rgba(8, 145, 178, 0.40)",
        focusRing: "#155E75",
        isLightSurface: false,
        pixelBaseColors: ["#164E63", "#155E75", "#0E7490", "#0891B2", "#116982"],
        pixelGlowColors: ["#0EA5C6", "#22D3EE", "#4CDDF3", "#7AE8F9"],
        pixelSparkColor: "#B3F4FD",
    },
    pink: {
        id: "pink",
        base: "#BE185D",
        baseGradientEnd: "#9D174D",
        border: "#831843",
        innerHighlight: "rgba(255, 255, 255, 0.32)",
        innerRing: "rgba(251, 207, 232, 0.26)",
        text: "#FFFFFF",
        iconBadgeBg: "rgba(255, 255, 255, 0.16)",
        shadowColor: "rgba(219, 39, 119, 0.42)",
        focusRing: "#831843",
        isLightSurface: false,
        pixelBaseColors: ["#831843", "#9D174D", "#BE185D", "#DB2777", "#B01656"],
        pixelGlowColors: ["#E33A85", "#EC4899", "#F472B6", "#F9A8D4"],
        pixelSparkColor: "#FBCFE8",
    },
    lime: {
        id: "lime",
        base: "#A2FF86",
        baseGradientEnd: "#7CF55D",
        border: "#000000",
        innerHighlight: "rgba(255, 255, 255, 0.52)",
        innerRing: "rgba(255, 255, 255, 0.36)",
        text: "#000000",
        iconBadgeBg: "rgba(0, 0, 0, 0.10)",
        shadowColor: "rgba(74, 222, 128, 0.42)",
        focusRing: "#000000",
        isLightSurface: true,
        pixelBaseColors: ["#4ADE80", "#76F356", "#8DFB70", "#A2FF86", "#64EB44"],
        pixelGlowColors: ["#9AFD82", "#B5FEB0", "#CCFECA", "#DCFCE7"],
        pixelSparkColor: "#EBFFEE",
    },
    white: {
        id: "white",
        base: "#FAF6EE",
        baseGradientEnd: "#EFE9DC",
        border: "#000000",
        innerHighlight: "rgba(255, 255, 255, 0.80)",
        innerRing: "rgba(0, 0, 0, 0.08)",
        text: "#000000",
        iconBadgeBg: "rgba(0, 0, 0, 0.08)",
        shadowColor: "rgba(0, 0, 0, 0.16)",
        focusRing: "#000000",
        isLightSurface: true,
        pixelBaseColors: ["#E5DEC9", "#EFE9D8", "#F4EFE2", "#FAF6EE", "#EBE4D3"],
        pixelGlowColors: ["#FDE047", "#FEF08A", "#FEF6BE", "#FFFBEB"],
        pixelSparkColor: "#FFFDF2",
    },
};

export const PIXEL_BUTTON_COLORS = Object.keys(PIXEL_BUTTON_PALETTES) as PixelButtonPresetColor[];

interface RgbColor {
    r: number;
    g: number;
    b: number;
}

function parseHexColor(hex: string): RgbColor | null {
    const clean = hex.trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
        return {
            r: parseInt(clean[0] + clean[0], 16),
            g: parseInt(clean[1] + clean[1], 16),
            b: parseInt(clean[2] + clean[2], 16),
        };
    }
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
        return {
            r: parseInt(clean.slice(0, 2), 16),
            g: parseInt(clean.slice(2, 4), 16),
            b: parseInt(clean.slice(4, 6), 16),
        };
    }
    return null;
}

function toHex({ r, g, b }: RgbColor): string {
    const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
    return (
        "#" +
        [clampByte(r), clampByte(g), clampByte(b)]
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("")
    );
}

function mixRgb(a: RgbColor, b: RgbColor, weightB: number): RgbColor {
    const w = Math.max(0, Math.min(1, weightB));
    return {
        r: a.r + (b.r - a.r) * w,
        g: a.g + (b.g - a.g) * w,
        b: a.b + (b.b - a.b) * w,
    };
}

function relativeLuminance({ r, g, b }: RgbColor): number {
    const toLinear = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Resolves either a named PixelButton preset color ("blue", "green", "red", "yellow", "black", etc.)
 * or an arbitrary hex color ("#2B5CFD") into a complete, WCAG-contrast-aware pixel palette.
 */
export function resolvePixelPalette(color: PixelButtonColor = "blue"): PixelButtonPalette {
    if (color in PIXEL_BUTTON_PALETTES) {
        return PIXEL_BUTTON_PALETTES[color as PixelButtonPresetColor];
    }

    const parsed = parseHexColor(color);
    if (!parsed) {
        return PIXEL_BUTTON_PALETTES.blue;
    }

    const lum = relativeLuminance(parsed);
    const isLightSurface = lum > 0.36;
    const white: RgbColor = { r: 255, g: 255, b: 255 };
    const black: RgbColor = { r: 10, g: 12, b: 18 };

    return {
        id: color,
        base: toHex(parsed),
        baseGradientEnd: toHex(mixRgb(parsed, black, 0.22)),
        border: isLightSurface ? "#000000" : toHex(mixRgb(parsed, black, 0.38)),
        innerHighlight: isLightSurface ? "rgba(255, 255, 255, 0.65)" : "rgba(255, 255, 255, 0.40)",
        innerRing: isLightSurface ? "rgba(255, 255, 255, 0.45)" : "rgba(255, 255, 255, 0.24)",
        text: isLightSurface ? "#000000" : "#FFFFFF",
        iconBadgeBg: isLightSurface ? "rgba(0, 0, 0, 0.10)" : "rgba(255, 255, 255, 0.16)",
        shadowColor: `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, 0.40)`,
        focusRing: isLightSurface ? "#000000" : toHex(mixRgb(parsed, black, 0.45)),
        isLightSurface,
        pixelBaseColors: [
            toHex(mixRgb(parsed, black, 0.28)),
            toHex(mixRgb(parsed, black, 0.14)),
            toHex(parsed),
            toHex(mixRgb(parsed, white, 0.10)),
            toHex(mixRgb(parsed, black, 0.08)),
        ],
        pixelGlowColors: [
            toHex(mixRgb(parsed, white, 0.18)),
            toHex(mixRgb(parsed, white, 0.34)),
            toHex(mixRgb(parsed, white, 0.50)),
            toHex(mixRgb(parsed, white, 0.66)),
        ],
        pixelSparkColor: toHex(mixRgb(parsed, white, 0.72)),
    };
}
