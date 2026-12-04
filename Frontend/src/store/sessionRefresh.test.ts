import { test } from "node:test";
import assert from "node:assert/strict";
import { configureStore } from "@reduxjs/toolkit";
import reducer, { fetchUserProfile } from "./userSlice.ts";

const user = { id: "user-1", username: "user", firstName: "Test", lastName: "User", gmail: "user@example.com", accountType: "personal" };

test("expired access session is restored using refresh cookie and verified profile", async (t) => {
    const requests: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
        requests.push(url);
        assert.equal(options.credentials, "include");
        if (requests.length === 1) return new Response(null, { status: 401 });
        if (requests.length === 2) {
            assert.equal(options.method, "POST");
            assert.equal(options.headers, undefined);
            return Response.json({ token: "fresh-token" });
        }
        assert.equal((options.headers as Record<string, string>).Authorization, "Bearer fresh-token");
        return Response.json({ user });
    });
    const store = configureStore({ reducer });
    assert.equal((await store.dispatch(fetchUserProfile()).unwrap()).id, user.id);
    assert.equal(store.getState().isAuthenticated, true);
    assert.deepEqual(requests, ["/api/profile/me", "/api/auth/refresh", "/api/profile/me"]);
});

test("expired or revoked refresh session remains signed out", async (t) => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
        calls++;
        return new Response(null, { status: 401 });
    });
    const store = configureStore({ reducer });
    await assert.rejects(store.dispatch(fetchUserProfile()).unwrap());
    assert.equal(calls, 2);
    assert.equal(store.getState().isAuthenticated, false);
    assert.equal(store.getState().user, null);
});

test("valid access session requires no refresh", async (t) => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
        calls++;
        return Response.json({ user });
    });
    const store = configureStore({ reducer });
    await store.dispatch(fetchUserProfile()).unwrap();
    assert.equal(calls, 1);
    assert.equal(store.getState().isAuthenticated, true);
});
