import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { RankCrown } from "./RankCrown";
import { getCrownTier } from "./crownTiers";
import { LeaderboardPodium } from "../../app/Leaderboard/LeaderboardPodium";
import { LeaderboardTable } from "../../app/Leaderboard/LeaderboardTable";
import type { LeaderboardEntry } from "../../app/Leaderboard/types";

test("getCrownTier maps ranks 1-10 to gold, silver, bronze, blue and omits unranked or 11+", () => {
    assert.equal(getCrownTier(1), "gold");
    assert.equal(getCrownTier(2), "silver");
    assert.equal(getCrownTier(3), "bronze");
    for (let rank = 4; rank <= 10; rank++) {
        assert.equal(getCrownTier(rank), "blue");
    }
    assert.equal(getCrownTier(11), null);
    assert.equal(getCrownTier(0), null);
    assert.equal(getCrownTier(null), null);
    assert.equal(getCrownTier(undefined), null);
});

test("RankCrown renders left-tilted 3D crown markup with periodic gleam only for Top 10", () => {
    for (const [rank, expectedTier] of [
        [1, "gold"],
        [2, "silver"],
        [3, "bronze"],
        [4, "blue"],
        [10, "blue"],
    ] as const) {
        const html = renderToStaticMarkup(<RankCrown rank={rank} size="sm" />);
        assert.match(html, new RegExp(`data-crown-tier="${expectedTier}"`));
        assert.match(html, new RegExp(`data-crown-rank="${rank}"`));
        assert.match(html, /orbix-rank-crown/);
        assert.match(html, /orbix-crown-glint/);
    }

    assert.equal(renderToStaticMarkup(<RankCrown rank={11} />), "");
    assert.equal(renderToStaticMarkup(<RankCrown rank={null} />), "");
});

test("LeaderboardPodium and LeaderboardTable render 3D crowns across Top 10 cards and rows", () => {
    const makeEntry = (rank: number): LeaderboardEntry => ({
        rank,
        userId: `u-${rank}`,
        username: `coder_${rank}`,
        displayName: `Coder ${rank}`,
        avatarUrl: null,
        college: "MIT",
        isVerified: true,
        score: 5000 - rank * 100,
        totalSolved: 500 - rank * 10,
        totalContests: 20,
        platformRatings: {},
        streak: 10,
        updatedAt: new Date().toISOString(),
    });

    const podiumHtml = renderToStaticMarkup(
        <MemoryRouter>
            <LeaderboardPodium podium={[makeEntry(1), makeEntry(2), makeEntry(3)]} />
        </MemoryRouter>
    );
    assert.match(podiumHtml, /data-crown-tier="gold"/);
    assert.match(podiumHtml, /data-crown-tier="silver"/);
    assert.match(podiumHtml, /data-crown-tier="bronze"/);

    const tableHtml = renderToStaticMarkup(
        <MemoryRouter>
            <LeaderboardTable entries={[makeEntry(4), makeEntry(10), makeEntry(11)]} />
        </MemoryRouter>
    );
    assert.match(tableHtml, /data-crown-tier="blue"/);
    assert.match(tableHtml, /data-crown-rank="4"/);
    assert.match(tableHtml, /data-crown-rank="10"/);
    assert.doesNotMatch(tableHtml, /data-crown-rank="11"/);
});
