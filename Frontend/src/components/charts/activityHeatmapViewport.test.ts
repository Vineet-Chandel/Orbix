import assert from "node:assert/strict";
import { test } from "node:test";
import { heatmapRenderWidth, visibleHeatmapWeeks, monthColumns, HEATMAP_WIDTH, HEATMAP_PLOT_WIDTH, MIN_WEEK_PITCH } from "./activityHeatmapViewport";

test("all requested container widths keep readable cells and the latest week visible", () => {
    for (const viewport of [320, 360, 375, 390, 430, 600, 768, 820, 1024, 1280, 1440, 1920, 2560]) {
        // Model a narrower card after page padding and desktop sidebar.
        const container = viewport < 1024 ? viewport - 60 : viewport - 300;
        const width = heatmapRenderWidth(container, 52);
        assert.ok(width >= container);
        assert.ok(width / HEATMAP_WIDTH * HEATMAP_PLOT_WIDTH / 52 >= MIN_WEEK_PITCH);
        const range = visibleHeatmapWeeks(width - container, container, width, 52);
        assert.equal(range.last, 51);
        if (width - container > 50) assert.ok(range.first > 0);
        else if (width === container) assert.equal(range.first, 0);
        assert.equal(visibleHeatmapWeeks(0, container, width, 52).first, 0);
    }
});

test("month labels follow actual week boundaries instead of evenly spaced guesses", () => {
    const weeks = [
        [{ dateStr: "2026-01-25" }, { dateStr: "2026-01-31" }],
        [{ dateStr: "2026-02-01" }, { dateStr: "2026-02-07" }],
        [{ dateStr: "2026-02-28" }, { dateStr: "2026-03-01" }],
    ];
    assert.deepEqual(monthColumns(weeks), [{ month: "Jan", column: 0 }, { month: "Feb", column: 1 }, { month: "Mar", column: 2 }]);
    assert.deepEqual(monthColumns([]), []);
});

test("scrolling through narrow containers exposes all 52 weeks", () => {
    const viewport = 250, width = heatmapRenderWidth(viewport, 52);
    const seen = new Set<number>();
    for (let x = 0; x < width - viewport; x += 50) {
        const { first, last } = visibleHeatmapWeeks(x, viewport, width, 52);
        for (let w = first; w <= last; w++) seen.add(w);
    }
    const { first, last } = visibleHeatmapWeeks(width - viewport, viewport, width, 52);
    for (let w = first; w <= last; w++) seen.add(w);
    assert.equal(seen.size, 52);
});
