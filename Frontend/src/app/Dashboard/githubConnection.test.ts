import { test } from "node:test";
import assert from "node:assert/strict";
import { getGithubConnection, normalizeGithubHandle } from "./githubConnection";
import { computeDevelopmentCharts } from "../../utils/submissionsAggregator";

test("no GitHub and other platforms remain disconnected", () => {
    assert.equal(getGithubConnection([]), null);
    assert.equal(getGithubConnection([{ portal: "leetcode", username: "alice" }]), null);
});
test("verified and unverified Github connections are accepted", () => {
    assert.equal(getGithubConnection([{ portal: "GitHub", portalUsername: "alice" }])?.ownershipStatus, "CONNECTED_UNVERIFIED");
    assert.equal(getGithubConnection([{ portal: "github", portal_username: "https://github.com/bob", ownership_status: "VERIFIED" }])?.username, "bob");
});
test("connection errors cannot masquerade as no connection", () => {
    assert.throws(() => getGithubConnection(undefined));
    assert.throws(() => getGithubConnection([{ portal: "github" }]));
});
test("normalizes profile URLs without accepting repository URLs", () => {
    assert.equal(normalizeGithubHandle("https://github.com/alice"), "alice");
    assert.equal(normalizeGithubHandle("@alice"), "alice");
    assert.equal(normalizeGithubHandle("https://github.com/alice/repo"), "");
});
test("zero activity has no busiest day or month", () => {
    const data = computeDevelopmentCharts({}, 0);
    assert.equal(data.busiestDay, "—");
    assert.equal(data.maxMonth, "—");
    assert.ok(data.monthlyContributions.every(m => m.count === 0 && !m.isMax));
});

test("missing daily data cannot create synthetic contribution trends", () => {
    const data = computeDevelopmentCharts({}, 100);
    assert.ok(data.monthlyContributions.every(m => m.count === 0));
    assert.ok(data.dayOfWeekContributions.every(d => d.count === 0));
});

test("analytics failure rejects instead of creating zero statistics", async () => {
    const { configureStore } = await import("@reduxjs/toolkit");
    const { default: reducer, fetchDevelopmentAnalytics } = await import("../../store/developmentAnalyticsSlice");
    const store = configureStore({ reducer: { developmentAnalytics: reducer } });
    const originalFetch = globalThis.fetch;
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem: () => {} } });
    let requests = 0;
    globalThis.fetch = async () => { requests++; return new Response("Unavailable", { status: 503 }); };
    try {
        const disconnected = await store.dispatch(fetchDevelopmentAnalytics({ username: "test-user" }));
        assert.equal(disconnected.meta.requestStatus, "rejected");
        assert.equal(requests, 0);
        const failed = await store.dispatch(fetchDevelopmentAnalytics({ username: "test-user", githubHandle: "alice" }));
        assert.equal(failed.meta.requestStatus, "rejected");
        assert.equal(requests, 1);
        assert.equal(store.getState().developmentAnalytics.dataByUser["test-user"], undefined);
        assert.ok(store.getState().developmentAnalytics.errorByUser["test-user"]);
    } finally {
        globalThis.fetch = originalFetch;
        if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
        else Reflect.deleteProperty(globalThis, "localStorage");
    }
});

test("analytics responses for an old GitHub handle are rejected", async () => {
    const { configureStore } = await import("@reduxjs/toolkit");
    const { default: reducer, fetchDevelopmentAnalytics } = await import("../../store/developmentAnalyticsSlice");
    const store = configureStore({ reducer: { developmentAnalytics: reducer } });
    const originalFetch = globalThis.fetch;
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem: () => {} } });
    globalThis.fetch = async () => Response.json({ success: true, githubHandle: "old-account", contributions: 20, repos: 4, stars: 0, followers: 0 });
    try {
        const result = await store.dispatch(fetchDevelopmentAnalytics({ username: "test-user", githubHandle: "new-account" }));
        assert.equal(result.meta.requestStatus, "rejected");
        assert.equal(store.getState().developmentAnalytics.dataByUser["test-user"], undefined);
    } finally {
        globalThis.fetch = originalFetch;
        if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
        else Reflect.deleteProperty(globalThis, "localStorage");
    }
});
