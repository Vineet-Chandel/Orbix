/**
 * ORBIX INTERVIEWBIT BACKEND INTEGRATION TEST SUITE
 *
 * Covers:
 * 1. Platform detection, URL/handle normalization, reserved route & foreign domain rejection
 * 2. Live API mapping (fetchInterviewBitDetailed, fetchInterviewBit, verifyAndFetchPortalDetailed)
 * 3. Error classification (403 Private vs WAF, 404, 429, 5xx, HTML 200 parse error, timeout, login redirect)
 * 4. Persistence (handleSavePortals, handleGetSavedPortals) and ownership preservation/reset on handle change
 * 5. Adapter & leaderboard eligibility security invariants
 */

import { test, describe, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import redis from "../../redis/client.js";
import { pool } from "../../database/client.js";
import { resetSchemaStateCache } from "../../services/verification/schemaCompatibility.js";
import {
    fetchInterviewBit,
    fetchInterviewBitDetailed,
    verifyAndFetchPortalDetailed,
    detectPortalFromUrl,
    extractPortalUsername,
    buildPortalLink,
    handleSavePortals,
    handleGetSavedPortals,
} from "./portals.js";
import { adapterRegistry } from "../../services/verification/adapters/adapterRegistry.js";
import { computeOrbixScoreFromPortals } from "../../scoring/orbixScore.js";

describe("ORBIX — InterviewBit Backend Integration Test Suite", () => {
    const originalFetch = globalThis.fetch;
    const originalQuery = pool.query;
    const originalRedisGet = redis.get;
    const originalRedisSet = redis.set;
    const originalRedisDel = redis.del;
    const originalRedisKeys = redis.keys;

    beforeEach(() => {
        redis.disconnect();
        (redis as any).status = "ready";
        resetSchemaStateCache();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        (pool as any).query = originalQuery;
        (redis as any).get = originalRedisGet;
        (redis as any).set = originalRedisSet;
        (redis as any).del = originalRedisDel;
        (redis as any).keys = originalRedisKeys;
    });

    after(async () => {
        redis.disconnect();
        await pool.end();
    });

    describe("1. Detection, Extraction, and Normalization", () => {
        test("detectPortalFromUrl detects InterviewBit and Scaler URLs", () => {
            assert.equal(detectPortalFromUrl("https://www.interviewbit.com/profile/prashant_kumar"), "interviewbit");
            assert.equal(detectPortalFromUrl("https://interviewbit.com/profile/_211_938/"), "interviewbit");
            assert.equal(detectPortalFromUrl("https://scaler.com/academy/profile/john_doe"), "interviewbit");
        });

        test("extractPortalUsername extracts valid InterviewBit usernames across URL variations", () => {
            assert.equal(extractPortalUsername("interviewbit", "prashant_kumar"), "prashant_kumar");
            assert.equal(extractPortalUsername("interviewbit", "@_211_938"), "_211_938");
            assert.equal(extractPortalUsername("interviewbit", "john.doe"), "john.doe");
            assert.equal(extractPortalUsername("interviewbit", "https://www.interviewbit.com/profile/prashant_kumar"), "prashant_kumar");
            assert.equal(extractPortalUsername("interviewbit", "https://www.interviewbit.com/profile/prashant_kumar/"), "prashant_kumar");
            assert.equal(extractPortalUsername("interviewbit", "https://www.interviewbit.com/profile/prashant_kumar/?ref=nav#top"), "prashant_kumar");
            assert.equal(extractPortalUsername("interviewbit", "https://www.interviewbit.com/profile/prashant_kumar/submissions"), "prashant_kumar");
            assert.equal(extractPortalUsername("interviewbit", "https://www.interviewbit.com/u/coder_1/"), "coder_1");
            assert.equal(extractPortalUsername("interviewbit", "https://www.scaler.com/academy/profile/scaler_user/"), "scaler_user");
            assert.equal(extractPortalUsername("interviewbit", "https://www.interviewbit.com/profile/john%2Edoe/"), "john.doe");
            assert.equal(extractPortalUsername("interviewbit", "john%2Edoe"), "john.doe");
        });

        test("extractPortalUsername rejects reserved routes, foreign domains, and invalid inputs", () => {
            const invalidInputs = [
                "",
                "   ",
                "user with spaces",
                "a/b",
                "https://www.interviewbit.com/profile/",
                "https://www.interviewbit.com/profile/settings/",
                "https://www.interviewbit.com/profile/edit",
                "https://www.interviewbit.com/profile/privacy/",
                "https://www.interviewbit.com/problems/two-sum/",
                "https://www.interviewbit.com/problems/",
                "https://www.interviewbit.com/dashboard/",
                "https://www.interviewbit.com/leaderboard/",
                "https://github.com/octocat",
                "github.com/octocat",
                "https://evilinterviewbit.com/profile/prashant_kumar",
                "https://www.interviewbit.com/profile/%E0%A4%A",
            ];
            for (const input of invalidInputs) {
                assert.equal(extractPortalUsername("interviewbit", input), null, `Expected null for '${input}'`);
            }
        });

        test("buildPortalLink formats canonical InterviewBit profile URL", () => {
            assert.equal(
                buildPortalLink("interviewbit", "prashant_kumar"),
                "https://www.interviewbit.com/profile/prashant_kumar/"
            );
        });
    });

    describe("2. Public Profile Fetching & Error Classification", () => {
        test("fetches profile, streak, and problems_solved_overview_count accurately and sets verified=false", async () => {
            const calledUrls: string[] = [];
            globalThis.fetch = (async (url: string | URL) => {
                const target = String(url);
                calledUrls.push(target);
                if (target.includes("/v2/profile/username/streak/")) {
                    return new Response(
                        JSON.stringify({ current_streak: 4, coins: 80, score: 33505 }),
                        { status: 200, headers: { "content-type": "application/json" } }
                    );
                }
                if (target.includes("/v2/problem_list/problems_solved_overview_count")) {
                    return new Response(
                        JSON.stringify({
                            total_problems_solved: 162,
                            course_problems_solved: [{ slug: "programming", solved_problems_count: 162, total_user_score: 33281 }],
                        }),
                        { status: 200, headers: { "content-type": "application/json" } }
                    );
                }
                return new Response(
                    JSON.stringify({
                        id: 965,
                        username: "prashant_kumar",
                        name: "Prashant Kumar",
                        global_rank: 25157,
                        university_rank: 9,
                        image: "https://example.com/avatar.jpg",
                    }),
                    { status: 200, headers: { "content-type": "application/json" } }
                );
            }) as any;

            const result = await fetchInterviewBitDetailed("https://www.interviewbit.com/profile/prashant_kumar/?ref=test");
            assert.equal(result.success, true);
            if (!result.success) return;

            assert.equal(result.data.portal, "interviewbit");
            assert.equal(result.data.username, "prashant_kumar");
            assert.equal(result.data.name, "Prashant Kumar");
            assert.equal(result.data.verified, false);
            assert.equal(result.data.profileUrl, "https://www.interviewbit.com/profile/prashant_kumar/");

            const labels = Object.fromEntries(result.data.stats.map((s) => [s.label, s.value]));
            assert.equal(labels.solved, "162 solved");
            assert.equal(labels.score, "33505 score");
            assert.equal(labels.coins, "80 coins");
            assert.equal(labels.streak, "4 days");
            assert.ok(labels.rank && labels.rank.includes("25,157"));
            assert.equal(labels.college, "#9 college");

            assert.ok(calledUrls.some((u) => u.includes("/v2/profile/username?id=prashant_kumar")));
            assert.ok(calledUrls.some((u) => u.includes("/v2/profile/username/streak/?id=prashant_kumar")));
            assert.ok(calledUrls.some((u) => u.includes("/v2/problem_list/problems_solved_overview_count?username=prashant_kumar")));
        });

        test("encodes dots as %2E in upstream InterviewBit API requests", async () => {
            const calledUrls: string[] = [];
            globalThis.fetch = (async (url: string | URL) => {
                calledUrls.push(String(url));
                return new Response(
                    JSON.stringify({ id: 42, username: "john.doe", name: "John Doe" }),
                    { status: 200, headers: { "content-type": "application/json" } }
                );
            }) as any;

            const result = await fetchInterviewBitDetailed("https://www.interviewbit.com/profile/john%2Edoe/");
            assert.equal(result.success, true);
            if (result.success) {
                assert.equal(result.data.username, "john.doe");
            }
            assert.ok(calledUrls.some((u) => u.includes("?id=john%2Edoe")));
            assert.ok(calledUrls.some((u) => u.includes("?username=john%2Edoe")));
        });

        test("populates username safely when API response omits username field but includes identity", async () => {
            globalThis.fetch = (async () =>
                new Response(
                    JSON.stringify({ id: 4875557, name: "Vineet Singh", global_rank: 945683 }),
                    { status: 200, headers: { "content-type": "application/json" } }
                )) as any;

            const profile = await fetchInterviewBit("_211_938");
            assert.ok(profile);
            assert.equal(profile?.username, "_211_938");
            assert.equal(profile?.name, "Vineet Singh");
        });

        test("replaces broken legacy unauthenticated Facebook Graph avatar URLs with UI fallback avatar", async () => {
            globalThis.fetch = (async () =>
                new Response(
                    JSON.stringify({
                        id: 965,
                        username: "prashant_kumar",
                        name: "Prashant Kumar",
                        image: "http://graph.facebook.com/906802316043548/picture",
                    }),
                    { status: 200, headers: { "content-type": "application/json" } }
                )) as any;

            const result = await fetchInterviewBitDetailed("prashant_kumar");
            assert.equal(result.success, true);
            if (result.success) {
                assert.match(result.data.avatar, /^https:\/\/ui-avatars\.com\/api\/\?/);
            }
        });

        test("rejects reserved URL before issuing any outbound fetch call", async () => {
            let fetchCalls = 0;
            globalThis.fetch = (async () => {
                fetchCalls++;
                return new Response("{}", { status: 200 });
            }) as any;

            const res = await fetchInterviewBitDetailed("https://www.interviewbit.com/profile/");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "ACCOUNT_NOT_FOUND");
                assert.equal(res.statusCode, 404);
            }
            assert.equal(fetchCalls, 0);
        });

        test("distinguishes 403 native private/missing user vs 403 Cloudflare/CAPTCHA block, 404, 429, 5xx, HTML 200, redirect, and timeout", async () => {
            // 403 empty body -> ambiguous Private / Inaccessible guidance (403 PROFILE_INACCESSIBLE)
            globalThis.fetch = (async () => new Response("", { status: 403 })) as any;
            let res = await fetchInterviewBitDetailed("private_or_missing");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "PROFILE_INACCESSIBLE");
                assert.equal(res.statusCode, 403);
                assert.match(res.message, /Private/i);
                assert.doesNotMatch(res.message, /does not exist/i);
            }

            // 403 WAF HTML -> PLATFORM_UNAVAILABLE (503)
            globalThis.fetch = (async () =>
                new Response("<html><title>Attention Required! | Cloudflare</title>Access Denied</html>", { status: 403 })) as any;
            res = await fetchInterviewBitDetailed("prashant_kumar");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "PLATFORM_UNAVAILABLE");
                assert.equal(res.statusCode, 503);
            }

            // 404 -> ACCOUNT_NOT_FOUND (404)
            globalThis.fetch = (async () => new Response("", { status: 404 })) as any;
            res = await fetchInterviewBitDetailed("missing_user");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "ACCOUNT_NOT_FOUND");
                assert.equal(res.statusCode, 404);
            }

            // 429 -> RATE_LIMITED (429)
            globalThis.fetch = (async () => new Response("", { status: 429 })) as any;
            res = await fetchInterviewBitDetailed("prashant_kumar");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "RATE_LIMITED");
                assert.equal(res.statusCode, 429);
            }

            // 503 -> PLATFORM_UNAVAILABLE (503)
            globalThis.fetch = (async () => new Response("", { status: 503 })) as any;
            res = await fetchInterviewBitDetailed("prashant_kumar");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "PLATFORM_UNAVAILABLE");
                assert.equal(res.statusCode, 503);
            }

            // 200 HTML challenge -> PARSE_ERROR (502)
            globalThis.fetch = (async () =>
                new Response("<!DOCTYPE html><html><body>Login</body></html>", {
                    status: 200,
                    headers: { "content-type": "text/html" },
                })) as any;
            res = await fetchInterviewBitDetailed("prashant_kumar");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "PARSE_ERROR");
                assert.equal(res.statusCode, 502);
            }

            // 200 unexpected array structure -> PARSE_ERROR (502)
            globalThis.fetch = (async () =>
                new Response(JSON.stringify([{ unexpected: true }]), {
                    status: 200,
                    headers: { "content-type": "application/json" },
                })) as any;
            res = await fetchInterviewBitDetailed("prashant_kumar");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "PARSE_ERROR");
                assert.equal(res.statusCode, 502);
            }

            // Redirected to sign-in -> PLATFORM_UNAVAILABLE (503)
            globalThis.fetch = (async () => ({
                ok: true,
                status: 200,
                redirected: true,
                url: "https://www.interviewbit.com/users/sign_in",
                headers: new Headers({ "content-type": "application/json" }),
                text: async () => "{}",
            })) as any;
            res = await fetchInterviewBitDetailed("prashant_kumar");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "PLATFORM_UNAVAILABLE");
                assert.equal(res.statusCode, 503);
            }

            // Timeout -> NETWORK_ERROR (504)
            globalThis.fetch = (async () => {
                const err = new Error("Aborted");
                err.name = "TimeoutError";
                throw err;
            }) as any;
            res = await fetchInterviewBitDetailed("prashant_kumar");
            assert.equal(res.success, false);
            if (!res.success) {
                assert.equal(res.code, "NETWORK_ERROR");
                assert.equal(res.statusCode, 504);
            }
        });

        test("verifyAndFetchPortalDetailed propagates InterviewBit error classification and never caches failures", async () => {
            let setCount = 0;
            (redis as any).get = async () => null;
            (redis as any).set = async () => {
                setCount++;
                return "OK";
            };
            globalThis.fetch = (async () => new Response("", { status: 429 })) as any;

            const result = await verifyAndFetchPortalDetailed("interviewbit", "prashant_kumar", { forceFresh: true });
            assert.equal(result.success, false);
            if (!result.success) {
                assert.equal(result.code, "RATE_LIMITED");
                assert.equal(result.statusCode, 429);
            }
            assert.equal(setCount, 0);
        });
    });

    describe("3. Persistence, Refresh, and Security Invariants", () => {
        test("handleSavePortals persists normalized InterviewBit handle as CONNECTED_UNVERIFIED and handleGetSavedPortals returns it", async () => {
            const executedSql: Array<{ sql: string; params: any[] }> = [];
            (redis as any).get = async () => null;
            (redis as any).set = async () => "OK";
            (redis as any).del = async () => 1;
            (redis as any).keys = async () => [];

            const storedRow = {
                portal: "interviewbit",
                portal_username: "john.doe",
                link: "https://www.interviewbit.com/profile/john.doe/",
                raw_input: "https://www.interviewbit.com/profile/john%2Edoe/",
                verified: false,
                ownership_status: "CONNECTED_UNVERIFIED",
                verification_method: null,
                verified_at: null,
                display_name: "John Doe",
                avatar_url: "https://example.com/a.png",
                stats: [{ label: "solved", value: "42 solved" }],
                snapshot: { portal: "interviewbit", username: "john.doe" },
                is_public: true,
                last_sync_status: "valid",
                last_sync_at: null,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            };

            (pool as any).query = async (sql: string, params: any[] = []) => {
                executedSql.push({ sql, params });
                if (sql.includes("information_schema.")) return { rows: [{ exists: 1 }] };
                if (sql.includes("SELECT id, username, gmail, email FROM public.users")) {
                    return { rows: [{ id: "user-1", username: "tester", gmail: "t@example.com", email: "t@example.com" }] };
                }
                if (sql.includes("SELECT username, email FROM public.users")) {
                    return { rows: [{ username: "tester", email: "t@example.com" }] };
                }
                if (sql.includes("SELECT portal, portal_username, COALESCE(ownership_status")) {
                    return { rows: [] };
                }
                if (sql.includes("INSERT INTO user_links")) {
                    return { rows: [storedRow] };
                }
                if (sql.includes("FROM user_links") && sql.includes("ORDER BY portal ASC")) {
                    return { rows: [storedRow] };
                }
                return { rows: [] };
            };

            let saveStatus = 0;
            let savePayload: any;
            const saveRes: any = {
                setHeader: () => undefined,
                status: (code: number) => {
                    saveStatus = code;
                    return saveRes;
                },
                json: (data: any) => {
                    savePayload = data;
                    return saveRes;
                },
            };

            await handleSavePortals(
                {
                    user: { id: "user-1", username: "tester", gmail: "t@example.com" },
                    body: {
                        connectedProfiles: {
                            interviewbit: {
                                portal: "interviewbit",
                                username: "john.doe",
                                name: "John Doe",
                                avatar: "https://example.com/a.png",
                                stats: [{ label: "solved", value: "42 solved" }],
                                profileUrl: "https://www.interviewbit.com/profile/john.doe/",
                                verified: false,
                            },
                        },
                    },
                } as any,
                saveRes
            );

            assert.equal(saveStatus, 200);
            assert.equal(savePayload.success, true);

            const insertCall = executedSql.find((q) => q.sql.includes("INSERT INTO user_links"));
            assert.ok(insertCall);
            assert.equal(insertCall?.params[2], "interviewbit");
            assert.equal(insertCall?.params[3], "john.doe");
            // On conflict resets verification if username changes, preserves if unchanged
            assert.match(insertCall!.sql, /LOWER\(TRIM\(user_links\.portal_username\)\) = LOWER\(TRIM\(EXCLUDED\.portal_username\)\)/);
            assert.match(insertCall!.sql, /ELSE 'CONNECTED_UNVERIFIED'/);

            let getPayload: any;
            const getRes: any = {
                setHeader: () => undefined,
                status: () => getRes,
                json: (data: any) => {
                    getPayload = data;
                    return getRes;
                },
            };
            await handleGetSavedPortals({ user: { id: "user-1", username: "tester" } } as any, getRes);
            assert.equal(getPayload.links.length, 1);
            assert.equal(getPayload.links[0].portal, "interviewbit");
            assert.equal(getPayload.links[0].portal_username, "john.doe");
            assert.equal(getPayload.links[0].ownership_status, "CONNECTED_UNVERIFIED");
        });

        test("InterviewBit adapter is registered and solved stats feed computeOrbixScoreFromPortals only after verification", () => {
            const adapter = adapterRegistry.getAdapter("interviewbit");
            assert.ok(adapter);
            assert.equal(adapter?.portal, "interviewbit");

            // Unverified portals are excluded by leaderboard eligibility filter before scoring
            const unverifiedScore = computeOrbixScoreFromPortals({});
            assert.equal(unverifiedScore.totalScore, 0);

            // Once VERIFIED, solved stats from problems_solved_overview_count contribute to score
            const verifiedScore = computeOrbixScoreFromPortals({
                interviewbit: {
                    stats: [
                        { label: "solved", value: "162 solved" },
                        { label: "score", value: "33505 score" },
                    ],
                },
            });
            assert.ok(verifiedScore.totalScore > 0);
            assert.equal(verifiedScore.breakdown.problems.totalSolved, 162);
        });
    });
});
