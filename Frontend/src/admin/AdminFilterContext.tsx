import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AdminTimezone, DateRangePreset } from "../../../shared/adminAnalytics/contracts";
import type { AnalyticsFilterQuery } from "./adminPhase2Api";
import { AdminFilterContext, type AdminFilterContextValue, type AdminThemePreference } from "./adminFilterState";

function detectSystemDark(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function AdminFilterProvider({ children }: { children: ReactNode }) {
    const [range, setRange] = useState<DateRangePreset>("30d");
    const [customFrom, setCustomFrom] = useState<string>("");
    const [customTo, setCustomTo] = useState<string>("");
    const [compare, setCompare] = useState<boolean>(true);
    const [timezone, setTimezone] = useState<AdminTimezone>("Asia/Kolkata");
    const [themeMode, setThemeMode] = useState<AdminThemePreference>("dark");
    const [systemDark, setSystemDark] = useState<boolean>(detectSystemDark);
    const [refreshTick, setRefreshTick] = useState<number>(0);
    const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);

    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const mq = window.matchMedia("(prefers-color-scheme: dark)");
        const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
        mq.addEventListener("change", onChange);
        return () => mq.removeEventListener("change", onChange);
    }, []);

    const resolvedDark = themeMode === "dark" ? true : themeMode === "light" ? false : systemDark;

    useEffect(() => {
        if (typeof document === "undefined") return;
        let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
        let created = false;
        const prevContent = meta?.getAttribute("content") ?? null;
        if (!meta) {
            meta = document.createElement("meta");
            meta.name = "color-scheme";
            document.head.appendChild(meta);
            created = true;
        }
        meta.content = themeMode === "system" ? "light dark" : themeMode;
        return () => {
            if (created && meta?.parentNode) {
                meta.parentNode.removeChild(meta);
            } else if (meta && prevContent !== null) {
                meta.content = prevContent;
            }
        };
    }, [themeMode]);

    const setCustomDates = useCallback((from: string, to: string) => {
        setCustomFrom(from);
        setCustomTo(to);
        setRange("custom");
    }, []);

    const triggerRefresh = useCallback(() => {
        setRefreshTick((t) => t + 1);
    }, []);

    const markRefreshed = useCallback((iso?: string) => {
        setLastRefreshedAt(iso || new Date().toISOString());
    }, []);

    const filters = useMemo<AnalyticsFilterQuery>(
        () => ({
            range,
            compare,
            timezone,
            ...(range === "custom" && customFrom ? { from: customFrom } : {}),
            ...(range === "custom" && customTo ? { to: customTo } : {}),
        }),
        [range, compare, timezone, customFrom, customTo],
    );

    const value = useMemo<AdminFilterContextValue>(
        () => ({
            filters,
            setRange,
            setCustomDates,
            setCompare,
            setTimezone,
            themeMode,
            setThemeMode,
            resolvedDark,
            refreshTick,
            triggerRefresh,
            lastRefreshedAt,
            markRefreshed,
        }),
        [filters, setCustomDates, themeMode, resolvedDark, refreshTick, triggerRefresh, lastRefreshedAt, markRefreshed],
    );

    return <AdminFilterContext.Provider value={value}>{children}</AdminFilterContext.Provider>;
}
