import { createContext, useContext } from "react";
import type { AdminTimezone, DateRangePreset } from "../../../shared/adminAnalytics/contracts";
import type { AnalyticsFilterQuery } from "./adminPhase2Api";

export type AdminThemePreference = "system" | "light" | "dark";

export interface AdminFilterContextValue {
    filters: AnalyticsFilterQuery;
    setRange: (range: DateRangePreset) => void;
    setCustomDates: (from: string, to: string) => void;
    setCompare: (compare: boolean) => void;
    setTimezone: (tz: AdminTimezone) => void;
    themeMode: AdminThemePreference;
    setThemeMode: (mode: AdminThemePreference) => void;
    resolvedDark: boolean;
    refreshTick: number;
    triggerRefresh: () => void;
    lastRefreshedAt: string | null;
    markRefreshed: (iso?: string) => void;
}

export const AdminFilterContext = createContext<AdminFilterContextValue | null>(null);

export function useAdminFilters(): AdminFilterContextValue {
    const ctx = useContext(AdminFilterContext);
    if (!ctx) throw new Error("useAdminFilters must be used inside AdminFilterProvider.");
    return ctx;
}
