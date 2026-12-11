import React from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { LeaderboardShowcase } from "./LeaderboardShowcase";

test("landing leaderboard preview contains only global podium and standings controls", () => {
    const html = renderToStaticMarkup(<MemoryRouter><LeaderboardShowcase /></MemoryRouter>);
    assert.ok(html.includes('aria-label="Global leaderboard preview"'));
    assert.ok(html.includes("Global Standings"));
    assert.ok(html.includes("Open the leaderboard"));
    assert.doesNotMatch(html, /Global Ranking|Ranked by|Sync Now|Search coder, handle, or college|Global Podium Leaders|Top 3 Ranked|College League|Deterministic tie-breaking|Showing<!--/);
    assert.doesNotMatch(html, /aria-label="(Next page|Previous page|Page 2)"/i);
});

test("embedded documentation preserves the full interactive leaderboard", () => {
    const html = renderToStaticMarkup(<MemoryRouter><LeaderboardShowcase embedded /></MemoryRouter>);
    assert.ok(html.includes("Global Ranking"));
    assert.ok(html.includes("Sync Now"));
    assert.ok(html.includes("College League"));
    assert.ok(html.includes("Global Podium Leaders"));
    assert.ok(html.includes("Search coder, handle, or college"));
});
