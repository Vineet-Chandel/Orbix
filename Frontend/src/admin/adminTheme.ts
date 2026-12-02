import type { AdminTimezone, DateRangePreset } from "../../../shared/adminAnalytics/contracts";

export type AdminThemePreference = "system" | "light" | "dark";
export type ResolvedAdminTheme = "light" | "dark";

const THEME_STORAGE_KEY = "orbix_admin_color_scheme";

export function readStoredAdminTheme(): AdminThemePreference {
    if (typeof window === "undefined") return "system";
    try {
        const val = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (val === "light" || val === "dark") return val;
    } catch {
        // Ignore blocked site storage
    }
    return "system";
}

export function writeStoredAdminTheme(pref: AdminThemePreference): void {
    if (typeof window === "undefined") return;
    try {
        if (pref === "system") {
            window.localStorage.removeItem(THEME_STORAGE_KEY);
        } else {
            window.localStorage.setItem(THEME_STORAGE_KEY, pref);
        }
    } catch {
        // Ignore blocked site storage
    }
    applyColorSchemeMeta(pref);
}

export function resolveSystemTheme(): ResolvedAdminTheme {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "dark";
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function resolveEffectiveAdminTheme(pref: AdminThemePreference): ResolvedAdminTheme {
    if (pref === "light" || pref === "dark") return pref;
    return resolveSystemTheme();
}

export function applyColorSchemeMeta(pref: AdminThemePreference): void {
    if (typeof document === "undefined") return;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (!meta) {
        meta = document.createElement("meta");
        meta.name = "color-scheme";
        document.head.appendChild(meta);
    }
    meta.content = pref === "system" ? "light dark" : pref;
}

export interface GlobalAnalyticsFilters {
    range: DateRangePreset;
    customFrom: string;
    customTo: string;
    compare: boolean;
    timezone: AdminTimezone;
}

export function formatAdminTimestamp(iso: string | Date, timezone: AdminTimezone): string {
    try {
        const date = typeof iso === "string" ? new Date(iso) : iso;
        if (Number.isNaN(date.getTime())) return String(iso);
        return new Intl.DateTimeFormat("en-IN", {
            timeZone: timezone,
            month: "short",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false,
        }).format(date);
    } catch {
        return String(iso);
    }
}
