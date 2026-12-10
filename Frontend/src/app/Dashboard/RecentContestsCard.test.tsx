import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecentContestsCardView } from "./RecentContestsCard.js";
import {
    formatRecentContestDate,
    getPortalDisplayName,
    normalizeContestTimestampMs,
} from "./recentContestsUtils.js";
import { demoContestsData } from "../../data/demoProfileData.js";
import type { UnifiedContestData } from "../../store/contestsSlice.js";

describe("RecentContestsCard helpers", () => {
    test("normalizes Unix seconds and milliseconds timestamps without 1970 drift", () => {
        const secTs = 1734832800; // 2024-12-22T02:00:00Z
        const msTs = 1734832800000;

        assert.equal(normalizeContestTimestampMs(secTs), msTs);
        assert.equal(normalizeContestTimestampMs(msTs), msTs);
        assert.equal(normalizeContestTimestampMs(String(secTs)), msTs);

        const formatted = formatRecentContestDate("2024-12-22", secTs);
        assert.ok(!formatted.includes("1970"), `Expected 2024 date, got "${formatted}"`);
        assert.match(formatted, /2024$/);
    });

    test("formats ISO date-only strings when timestamp is missing or zero", () => {
        assert.equal(formatRecentContestDate("2024-12-22", 0), "22 Dec 2024");
        assert.equal(formatRecentContestDate("2026-12-10", null), "10 Dec 2026");
    });

    test("formats competitive programming portal names cleanly", () => {
        assert.equal(getPortalDisplayName("leetcode", "leetcode"), "LeetCode");
        assert.equal(getPortalDisplayName("codechef", "codechef"), "CodeChef");
        assert.equal(getPortalDisplayName("codeforces"), "Codeforces");
        assert.equal(getPortalDisplayName("geeksforgeeks"), "GeeksforGeeks");
    });
});

describe("RecentContestsCardView rendering", () => {
    test("renders demo contests with uniform cards, neo-brutalist badges, proper dates, and Rank capitalization", () => {
        const html = renderToStaticMarkup(
            createElement(RecentContestsCardView, {
                remoteData: demoContestsData,
                embedded: true,
            })
        );

        // Header alignment & badge protection
        assert.ok(html.includes("w-10 h-10 shrink-0 rounded-xl"));
        assert.ok(html.includes("bg-[#FDE047] border-2 border-black shadow-[2px_2px_0px_#000] px-3.5 py-1 rounded-full text-xs font-bold"));
        assert.ok(html.includes("whitespace-nowrap shrink-0"));
        assert.ok(html.includes("8 total"));

        // Filter pill strip
        assert.ok(html.includes("overflow-x-auto no-scrollbar flex items-center gap-2"));
        assert.ok(html.includes(">All<"));
        assert.ok(html.includes(">LeetCode<"));
        assert.ok(html.includes(">CodeChef<"));
        assert.ok(html.includes(">Codeforces<"));
        assert.ok(!html.includes("portal-filter-container"));

        // Uniform row cards & hover classes (no divide-y, no 1970 dates)
        assert.ok(!html.includes("divide-y"));
        assert.ok(!html.includes("1970"), "Should never render 21 Jan 1970 from Unix seconds");
        assert.ok(html.includes("border-[1.5px] border-black/15"));
        assert.ok(html.includes("hover:border-black hover:bg-[#FAF8F5] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_#000]"));
        assert.ok(html.includes("Rank #510"));
        assert.ok(!html.includes("rank 510"));

        // Positive & negative delta badges
        assert.ok(html.includes("bg-[#86EFAC] text-black"));
        assert.ok(html.includes("bg-[#FECDD3] text-black"));

        // Footer button
        assert.ok(html.includes("View all 8 contests"));
        assert.ok(html.includes("rounded-full border-2 border-black bg-white"));
    });

    test("renders single unrated contest without min-h-[460px] dead space or broken badge", () => {
        const singleContestData: UnifiedContestData = {
            username: "tester",
            timestamp: "2026-12-10T10:00:00Z",
            platforms: [],
            recentContests: [
                {
                    portal: "geeksforgeeks",
                    portalName: "GeeksforGeeks",
                    contestId: "gfg-score",
                    contestName: "GeeksforGeeks Weekly Contests & Practice",
                    contestUrl: "https://practice.geeksforgeeks.org/events/rec/gfg-weekly-coding-contest",
                    date: "2026-12-10",
                    timestamp: 1796897840000,
                    rank: null,
                    rating: 420,
                    ratingBefore: null,
                    ratingChange: null,
                },
            ],
            summary: {
                totalRatedContests: 1,
                platformContestCounts: { geeksforgeeks: 1 },
            },
        };

        const html = renderToStaticMarkup(
            createElement(RecentContestsCardView, {
                remoteData: singleContestData,
                embedded: true,
            })
        );

        assert.ok(!html.includes("min-h-[460px]"));
        assert.ok(html.includes("1 total"));
        assert.ok(html.includes("10 Dec 2026"));
        assert.ok(html.includes("bg-neutral-100 text-neutral-500 border-black/25 shadow-none"));
        assert.ok(html.includes("Unrated"));
    });
});
