import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PracticeAnalyticsData } from "../../../store";
import { PersonalProblemsSolvedCard } from "./PersonalProblemsSolvedCard";

const fixture: PracticeAnalyticsData = {
    username: "sample", totalSolved: 33, donutTotal: 0,
    difficulty: { easy: 0, medium: 0, hard: 0, total: 0 },
    platformBreakdown: [
        { portal: "codechef", platformName: "CodeChef", count: 0, percentage: 0 },
        { portal: "hackerrank", platformName: "HackerRank", count: 13, percentage: 39 },
        { portal: "geeksforgeeks", platformName: "GeeksforGeeks", count: 20, percentage: 61 },
        { portal: "codeforces", platformName: "Codeforces", count: 0, percentage: 0 },
    ],
    recentlySolved: [], dsaTopics: [], topicStrength: [], timestamp: "",
};

test("uncategorized problems use striped track and sorted platform shares; zero tracks have no fill", () => {
    const html = renderToStaticMarkup(createElement(PersonalProblemsSolvedCard, { data: fixture }));
    assert.match(html, /33 total/);
    assert.match(html, /Difficulty breakdown unavailable for current platforms/);
    assert.match(html, /stroke="url\(#.*difficulty-stripes\)"/);
    assert.ok(html.indexOf("GeeksforGeeks:") < html.indexOf("HackerRank:"));
    assert.match(html, /aria-label="GeeksforGeeks share of solved problems"[^>]*aria-valuenow="61"/);
    assert.match(html, /aria-label="HackerRank share of solved problems"[^>]*aria-valuenow="39"/);
    assert.equal((html.match(/border-r-\[1\.5px\]/g) || []).length, 2);
    assert.deepEqual(fixture.platformBreakdown.map(p => p.portal), ["codechef", "hackerrank", "geeksforgeeks", "codeforces"]);
});

test("categorized solutions show actual proportions and total, including partial coverage", () => {
    const html = renderToStaticMarkup(createElement(PersonalProblemsSolvedCard, {
        data: { ...fixture, donutTotal: 10, difficulty: { easy: 5, medium: 3, hard: 2, total: 10 } },
    }));
    assert.match(html, /\(50%\)/);
    assert.match(html, /\(30%\)/);
    assert.match(html, /\(20%\)/);
    assert.match(html, /Difficulty available for 10 of 33 solved problems/);
    assert.doesNotMatch(html, /Difficulty breakdown unavailable/);
});

test("empty and loading states have no phantom bars or misleading fallback", () => {
    const empty = renderToStaticMarkup(createElement(PersonalProblemsSolvedCard, { data: null }));
    assert.match(empty, /0 total/);
    assert.match(empty, /No platform problem data available/);
    assert.doesNotMatch(empty, /Difficulty breakdown unavailable/);
    const loading = renderToStaticMarkup(createElement(PersonalProblemsSolvedCard, { isLoading: true }));
    assert.match(loading, /Loading problem analytics/);
    assert.doesNotMatch(loading, /0 total/);
});
