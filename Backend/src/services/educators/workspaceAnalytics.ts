import { educatorAnalyticsRanges, type EducatorAnalyticsRange } from "../../../../shared/educatorWorkspace.js";
import { EducatorError } from "./errors.js";

export function analyticsRange(value: unknown): EducatorAnalyticsRange {
    const range = educatorAnalyticsRanges.find(days => String(days) === value);
    if (value === undefined) return 30;
    if (!range) throw new EducatorError(400, "INVALID_RANGE", "Choose 7, 30, or 90 days.");
    return range;
}

export function buildAnalytics(days: EducatorAnalyticsRange, today: string, rows: { date: string; visits: number }[]) {
    const counts = new Map(rows.map(row => [row.date, row.visits]));
    const midnight = Date.parse(`${today}T00:00:00.000Z`);
    const series = Array.from({ length: days }, (_, index) => {
        const date = new Date(midnight - (days - index - 1) * 86_400_000).toISOString().slice(0, 10);
        return { date, visits: counts.get(date) ?? 0 };
    });
    return { days, profileVisits: series.reduce((total, point) => total + point.visits, 0), series };
}
