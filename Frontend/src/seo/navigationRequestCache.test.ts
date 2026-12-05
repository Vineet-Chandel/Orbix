import test from "node:test";
import assert from "node:assert/strict";
import { createNavigationRequestCache } from "./navigationRequestCache";

test("metadata and lazy content share one completed anonymous request within a navigation", async () => {
    let calls = 0;
    const cache = createNavigationRequestCache<number>();
    const request = (nav: string) => cache.request(nav, "/events?page=1", async () => ++calls, () => true);
    assert.equal(await request("navigation-1"), 1);
    assert.equal(await request("navigation-1"), 1);
    assert.equal(calls, 1);
    assert.equal(await request("navigation-2"), 2);
    assert.equal(await request("navigation-1"), 3, "back navigation must revalidate");
});
test("failed and expired anonymous responses remain retryable", async () => {
    let now = 0;
    let calls = 0;
    const cache = createNavigationRequestCache<number>(10, () => now);
    const request = () => cache.request("nav", "/clubs", async () => ++calls, count => count > 1);
    assert.equal(await request(), 1);
    assert.equal(await request(), 2);
    assert.equal(await request(), 2);
    now = 11;
    assert.equal(await request(), 3);
});
test("navigation changes abort outstanding requests so stale data cannot win", async () => {
    const cache = createNavigationRequestCache<number>();
    const old = cache.request("old", "/events", signal => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
    }), () => true);
    await Promise.resolve();
    cache.begin("new");
    await assert.rejects(old, /cancelled/);
    assert.equal(await cache.request("new", "/events", async () => 7, () => true), 7);
});
