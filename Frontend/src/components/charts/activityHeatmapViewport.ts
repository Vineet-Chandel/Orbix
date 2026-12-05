/** Presentation geometry only; no activity data is changed. */
export const HEATMAP_WIDTH = 1100;
export const HEATMAP_LEFT = 42;
export const HEATMAP_PLOT_WIDTH = 1044;
export const MIN_WEEK_PITCH = 14;

export function heatmapRenderWidth(viewport: number, weeks: number) {
    return Math.max(viewport, Math.ceil(Math.max(1, weeks) * MIN_WEEK_PITCH * HEATMAP_WIDTH / HEATMAP_PLOT_WIDTH));
}

export function visibleHeatmapWeeks(scroll: number, viewport: number, width: number, count: number) {
    if (count <= 0 || width <= 0) return { first: 0, last: 0 };
    const pitch = HEATMAP_PLOT_WIDTH / count;
    const first = Math.floor((scroll / width * HEATMAP_WIDTH - HEATMAP_LEFT) / pitch);
    const last = Math.ceil(((scroll + viewport) / width * HEATMAP_WIDTH - HEATMAP_LEFT) / pitch) - 1;
    return { first: Math.max(0, Math.min(count - 1, first)), last: Math.max(0, Math.min(count - 1, last)) };
}

export function monthColumns(weeks: { dateStr: string }[][]) {
    const months: { month: string; column: number }[] = [];
    let previous = "";
    weeks.forEach((week, column) => {
        for (const day of week) {
            const key = day.dateStr.slice(0, 7);
            if (key !== previous) {
                const date = new Date(day.dateStr + "T12:00:00");
                if (Number.isFinite(date.getTime())) months.push({ month: date.toLocaleDateString("en-US", { month: "short" }), column });
                previous = key;
            }
        }
    });
    // A partial first week may include two months. Prefer the newer month in that column.
    return months.filter((entry, index) => months[index + 1]?.column !== entry.column);
}
