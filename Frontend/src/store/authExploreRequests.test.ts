import { test } from "node:test";
import assert from "node:assert/strict";
import { configureStore } from "@reduxjs/toolkit";
import userReducer, { setUser, clearUser, fetchUserProfile } from "./userSlice.ts";
import networkReducer, { fetchExploreDevelopersThunk, fetchPendingRequestsThunk } from "./networkSlice.ts";

const user = { id: "new-user", firstName: "New", lastName: "User", username: "new", gmail: "new@example.com" };

test("a late profile response cannot restore a signed-out user", () => {
    let state = userReducer(undefined, fetchUserProfile.pending("old", undefined));
    state = userReducer(state, clearUser());
    state = userReducer(state, fetchUserProfile.fulfilled(user, "old", undefined));
    assert.equal(state.user, null);
    assert.equal(state.loading, false);
});

test("an older session's 401 cannot log out a fresh login", () => {
    let state = userReducer(undefined, fetchUserProfile.pending("old", undefined));
    state = userReducer(state, setUser(user));
    state = userReducer(state, fetchUserProfile.rejected(null, "old", undefined, "Unauthorized"));
    assert.equal(state.user?.id, "new-user");
    assert.equal(state.isAuthenticated, true);
});

const params = { isInitial: true, search: "new" };
const page = { users: [], total: 0, page: 1, totalPages: 1, isInitial: true, availableColleges: [] };

test("an old Explore response cannot replace results for newer filters", () => {
    let state = networkReducer(undefined, fetchExploreDevelopersThunk.pending("old", { isInitial: true }));
    state = networkReducer(state, fetchExploreDevelopersThunk.pending("new", params));
    state = networkReducer(state, fetchExploreDevelopersThunk.fulfilled({ ...page, total: 123 }, "old", {}));
    assert.equal(state.explore.total, 0);
    assert.equal(state.explore.isLoading, true);
    state = networkReducer(state, fetchExploreDevelopersThunk.fulfilled(page, "new", params));
    assert.equal(state.explore.isLoading, false);
});

test("signout clears discovery data and ignores its pending request", () => {
    let state = networkReducer(undefined, fetchExploreDevelopersThunk.pending("old", params));
    state = networkReducer(state, clearUser());
    state = networkReducer(state, fetchExploreDevelopersThunk.fulfilled({ ...page, total: 99 }, "old", params));
    assert.equal(state.explore.total, 0);
    assert.deepEqual(state.explore.items, []);
});

test("offline network failure prevents unverified session access", () => {
    let state = userReducer(undefined, { type: "@@INIT" });
    assert.equal(state.user, null);
    assert.equal(state.isAuthenticated, false);

    state = userReducer(state, fetchUserProfile.pending("req1", undefined));
    state = userReducer(state, fetchUserProfile.rejected(null, "req1", undefined, "Offline: Internet connection is unavailable."));
    assert.equal(state.user, null);
    assert.equal(state.isAuthenticated, false);
    assert.equal(state.loading, false);
});

test("server confirmation is required to enter workspace authenticated state", () => {
    let state = userReducer(undefined, fetchUserProfile.pending("req2", undefined));
    assert.equal(state.isAuthenticated, false);

    state = userReducer(state, fetchUserProfile.fulfilled(user, "req2", undefined));
    assert.equal(state.isAuthenticated, true);
    assert.equal(state.user?.id, "new-user");
    assert.equal(state.loading, false);
});

test("Explore appends six-card pages, deduplicates and stops at the end", () => {
    type Candidate = ReturnType<typeof networkReducer>["explore"]["items"][number];
    const candidates = (start: number, end: number) => Array.from({ length: end - start }, (_, index) =>
        ({ id: String(start + index), username: `user-${start + index}` } as Candidate));
    const first = { isInitial: true, search: "test", offset: 0, limit: 6 };
    let state = networkReducer(undefined, fetchExploreDevelopersThunk.pending("first", first));
    state = networkReducer(state, fetchExploreDevelopersThunk.fulfilled({
        ...page, users: candidates(0, 6), total: 11, nextOffset: 6,
    }, "first", first));
    assert.equal(state.explore.items.length, 6);
    assert.equal(state.explore.nextOffset, 6);
    const more = { search: "test", offset: 6, limit: 6 };
    state = networkReducer(state, fetchExploreDevelopersThunk.pending("more", more));
    state = networkReducer(state, fetchExploreDevelopersThunk.fulfilled({
        ...page, isInitial: false, users: candidates(5, 11), total: 11, nextOffset: null,
    }, "more", more));
    assert.equal(state.explore.items.length, 11);
    assert.equal(new Set(state.explore.items.map(item => item.id)).size, 11);
    assert.equal(state.explore.hasMore, false);
    const tablet = { ...first, limit: 4 };
    state = networkReducer(state, fetchExploreDevelopersThunk.pending("tablet", tablet));
    assert.deepEqual(state.explore.items, []);
    state = networkReducer(state, fetchExploreDevelopersThunk.fulfilled({
        ...page, users: candidates(0, 4), total: 11, nextOffset: 4,
    }, "tablet", tablet));
    assert.equal(state.explore.items.length, 4);
    assert.equal(state.explore.nextOffset, 4);
    state = networkReducer(state, fetchExploreDevelopersThunk.pending("filtered", { ...first, search: "another" }));
    assert.equal(state.explore.items.length, 0);
    assert.equal(state.explore.nextOffset, null);
});

test("connection requests load sent and received items across pages", async (t) => {
    const cursor = "2026-11-30T10:20:53.123456Z|relationship-1";
    const requestedCursors: Array<string | null> = [];
    t.mock.method(globalThis, "fetch", async (input: string) => {
        const url = new URL(input, "https://example.test");
        assert.equal(url.pathname, "/api/relationships/requests/pending");
        assert.equal(url.searchParams.get("type"), "all");
        assert.equal(url.searchParams.get("limit"), "50");
        const pageCursor = url.searchParams.get("cursor");
        requestedCursors.push(pageCursor);
        return Response.json({
            success: true,
            requests: pageCursor
                ? [{ relationshipId: "relationship-2", type: "incoming" }]
                : [{ relationshipId: "relationship-1", type: "outgoing" }],
            nextCursor: pageCursor ? null : cursor,
            totalCount: 2,
        });
    });

    const store = configureStore({ reducer: networkReducer });
    await store.dispatch(fetchPendingRequestsThunk()).unwrap();

    const { requests } = store.getState();
    assert.deepEqual(requestedCursors, [null, cursor]);
    assert.deepEqual(requests.incoming.map(({ relationshipId }) => relationshipId), ["relationship-2"]);
    assert.deepEqual(requests.outgoing.map(({ relationshipId }) => relationshipId), ["relationship-1"]);
    assert.equal(requests.totalIncoming, 1);
    assert.equal(requests.totalOutgoing, 1);
});
