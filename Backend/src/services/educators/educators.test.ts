import assert from "node:assert/strict";
import test from "node:test";
import { emailAddress, emailCodeHash, educatorPassword, generateOtp, sameCodeHash } from "./credentials.js";
import { generateChallengeToken } from "../verification/challengeCryptoService.js";
import { checkOwnershipProof } from "./proof.js";
import { facebookPageMetadata, isVerificationProvider, normalizeReference, parsePlatform, platformCapabilities, resolvePlatform } from "./platforms.js";

const channelId = "UC" + "a".repeat(22);
const youtube = { EDUCATOR_YOUTUBE_API_KEY: "mock-key" };
const instagram = { EDUCATOR_INSTAGRAM_ACCOUNT_ID: "123", EDUCATOR_INSTAGRAM_ACCESS_TOKEN: "mock-token", EDUCATOR_META_API_VERSION: "v27.0" };

test("platform selection normalizes supported identifiers and rejects unrelated URLs", () => {
    assert.equal(normalizeReference("youtube", "youtube.com/@ScienceWithMe/videos"), "@ScienceWithMe");
    assert.equal(normalizeReference("youtube", "https://www.youtube.com/channel/" + channelId), "channel/" + channelId);
    assert.equal(normalizeReference("youtube", "https://www.youtube.com/user/legacy"), "user/legacy");
    assert.equal(normalizeReference("instagram", "https://www.instagram.com/Our_Language/?igsh=x"), "our_language");
    assert.equal(normalizeReference("twitch", "@coding"), "coding");
    assert.equal(normalizeReference("twitch", "https://www.twitch.tv/Coding"), "coding");
    assert.throws(() => parsePlatform("x"), { code: "PLATFORM_REQUIRED" });
    assert.equal(normalizeReference("website", "example.org"), "https://example.org/");
    assert.equal(normalizeReference("website", "https://example.org/learn?tracking=1#anchor"), "https://example.org/learn");
    assert.throws(() => parsePlatform("__proto__"), { code: "PLATFORM_REQUIRED" });
    for (const value of ["https://youtube.com.evil.com/@abx", "https://youtube.com@other.com/@abx",
        "https://www.youtube.com/watch?v=y", "https://www.youtube.com:444/@abx", "http://127.0.0.1/@abx"]) {
        assert.throws(() => normalizeReference("youtube", value), { code: "INVALID_PROFILE" });
    }
    assert.throws(() => normalizeReference("instagram", "https://www.instagram.com/p/some_post/"), { code: "INVALID_PROFILE" });
    assert.throws(() => normalizeReference("website", "javascript:alert(1)"), { code: "INVALID_PROFILE" });
});

test("configuration distinguishes supported verification from display-only links", async () => {
    assert.equal(isVerificationProvider("medium"), false);
    assert.equal(isVerificationProvider("linkedin"), false);
    assert.deepEqual(platformCapabilities({}), { youtube: false, instagram: false, twitch: false, facebook: false });
    assert.equal(platformCapabilities({ ...instagram }).instagram, true);
    assert.equal(platformCapabilities({ ...instagram, EDUCATOR_META_API_VERSION: ".../internal" }).instagram, false);
    const calls = test.mock.fn<typeof fetch>();
    await assert.rejects(() => resolvePlatform("youtube", "@test", calls, {}), { code: "PROVIDER_NOT_CONFIGURED" });
    assert.equal(calls.mock.callCount(), 0);
});

test("YouTube uses the official channel endpoint and represents rounded, missing and hidden counts", async () => {
    for (const [statistics, expected, state] of [
        [{ subscriberCount: "2350" }, 2350, "approximate"],
        [{ subscriberCount: "2350", hiddenSubscriberCount: true }, null, "hidden"],
        [{}, null, "unavailable"],
    ] as const) {
        const fetcher: typeof fetch = async (input, options) => {
            const url = new URL(String(input));
            assert.equal(url.origin, "https://www.googleapis.com");
            assert.equal(url.searchParams.get("forHandle"), "@science");
            assert.equal(options?.redirect, "error");
            assert.ok(options.signal);
            return Response.json({ items: [{ id: channelId, snippet: { title: "Science", customUrl: "@newscience", description: "About",
                thumbnails: { default: { url: "https://yt3.ggpht.com/avatar" } } }, statistics }] });
        };
        const profile = await resolvePlatform("youtube", "@science", fetcher, youtube);
        assert.equal(profile.id, channelId);
        assert.equal(profile.lookupReference, "channel/" + channelId);
        assert.equal(profile.preview.url, "https://www.youtube.com/channel/" + channelId);
        assert.equal(profile.preview.handle, "@newscience");
        assert.equal(profile.preview.count, expected);
        assert.equal(profile.preview.countStatus, state);
        assert.equal(profile.proofText, "About");
    }
});

test("profile lookup rejects missing, private, oversized and quota-limited responses", async () => {
    await assert.rejects(() => resolvePlatform("youtube", "@unknown", async () => Response.json({ items: [] }), youtube), { code: "PROFILE_NOT_FOUND" });
    await assert.rejects(() => resolvePlatform("youtube", "@unknown", async () => new Response("limited", { status: 429 }), youtube), { code: "PROVIDER_RATE_LIMITED" });
    await assert.rejects(() => resolvePlatform("youtube", "@unknown", async () => new Response("x".repeat(600_000)), youtube), { code: "PROVIDER_UNAVAILABLE" });
    await assert.rejects(() => resolvePlatform("instagram", "privateprofile", async () => Response.json({}), instagram), { code: "PROFILE_NOT_FOUND" });
});

test("Instagram verifies the resolved professional account's biography and reads its public follower count", async () => {
    const code = generateChallengeToken();
    let username = "teacher";
    const fetcher: typeof fetch = async (input, options) => {
        const url = new URL(String(input));
        assert.equal(url.origin, "https://graph.facebook.com");
        assert.equal(url.pathname, "/v27.0/123");
        assert.match(url.searchParams.get("fields")!, /^business_discovery\.username\(teacher\)/);
        assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer mock-token");
        return Response.json({ business_discovery: { id: "456", username, name: "Language Teacher",
            biography: code.plaintextToken, followers_count: 0, profile_picture_url: "https://scontent.cdninstagram.com/avatar" } });
    };
    const profile = await resolvePlatform("instagram", "teacher", fetcher, instagram);
    assert.equal(profile.preview.count, 0);
    assert.equal(profile.preview.avatar, "https://scontent.cdninstagram.com/avatar");
    checkOwnershipProof(profile, { external_id: "456", token_hash: code.tokenHash });
    username = "renamed";
    await assert.rejects(() => resolvePlatform("instagram", "teacher", fetcher, instagram), { code: "PROFILE_NOT_FOUND" });
});

test("Twitch finds a channel by login and verifies the bio by stable user ID", async () => {
    const env = { EDUCATOR_TWITCH_CLIENT_ID: "client", EDUCATOR_TWITCH_CLIENT_SECRET: "secret" };
    const code = generateChallengeToken();
    const fetcher: typeof fetch = async (input, options) => {
        const url = new URL(String(input));
        if (url.hostname === "id.twitch.tv") {
            assert.equal(url.pathname, "/oauth2/token");
            assert.equal(String(options?.body), "client_id=client&client_secret=secret&grant_type=client_credentials");
            return Response.json({ access_token: "access-token", expires_in: 3600 });
        }
        const headers = new Headers(options?.headers);
        assert.equal(headers.get("Authorization"), "Bearer access-token");
        assert.equal(headers.get("Client-Id"), "client");
        if (url.href === "https://api.twitch.tv/helix/users?login=oldhandle") {
            return Response.json({ data: [{ id: "456", login: "oldhandle", display_name: "Teaching" }] });
        }
        assert.equal(url.href, "https://api.twitch.tv/helix/users?id=456");
        return Response.json({ data: [{ id: "456", login: "newhandle", display_name: "Teaching",
            description: code.plaintextToken, profile_image_url: "https://static-cdn.jtvnw.net/avatar.png" }] });
    };
    const profile = await resolvePlatform("twitch", "oldhandle", fetcher, env);
    assert.equal(profile.lookupReference, "id:456");
    const verified = await resolvePlatform("twitch", profile.lookupReference, fetcher, env, "access-token");
    checkOwnershipProof(verified, { external_id: profile.id, token_hash: code.tokenHash });
    assert.equal(verified.preview.url, "https://www.twitch.tv/newhandle");
    assert.equal(verified.preview.handle, "@newhandle");
    assert.equal(verified.preview.avatar, "https://static-cdn.jtvnw.net/avatar.png");
    assert.equal(verified.preview.count, null);
    assert.equal(verified.preview.description, undefined);
    await assert.rejects(() => resolvePlatform("twitch", "id:456",
        async () => Response.json({ data: [{ id: "999", login: "newhandle" }] }), env, "access-token"), { code: "PROFILE_NOT_FOUND" });
});

test("proof is exact, profile-bound and ignores prior challenge codes", () => {
    const code = generateChallengeToken();
    const replaced = generateChallengeToken();
    const challenge = { external_id: "456", token_hash: code.tokenHash };
    assert.doesNotThrow(() => checkOwnershipProof({ id: "456", proofText: "About me\n" + code.plaintextToken }, challenge));
    assert.throws(() => checkOwnershipProof({ id: "457", proofText: code.plaintextToken }, challenge), { code: "PROFILE_CHANGED" });
    for (const proofText of [undefined, replaced.plaintextToken, code.plaintextToken + "x", "x" + code.plaintextToken]) {
        assert.throws(() => checkOwnershipProof({ id: "456", proofText }, challenge), { code: "CODE_NOT_FOUND" });
    }
});

test("email codes are keyed by challenge, intent and normalized email; password validation follows Orbix", () => {
    const email = emailAddress("Teacher@Example.com");
    const code = generateOtp();
    assert.equal(email, "teacher@example.com");
    assert.match(code, /^\d{6}$/);
    const hash = emailCodeHash("id", "signup", email, code, "secret");
    assert.ok(sameCodeHash(hash, emailCodeHash("id", "signup", email, code, "secret")));
    assert.equal(sameCodeHash(hash, emailCodeHash("id", "reset", email, code, "secret")), false);
    assert.equal(sameCodeHash(hash, emailCodeHash("new", "signup", email, code, "secret")), false);
    assert.equal(sameCodeHash(hash, emailCodeHash("id", "signup", "other@example.com", code, "secret")), false);
    assert.equal(educatorPassword("Z62*MaKxR", "Z62*MaKxR"), "Z62*MaKxR");
    assert.throws(() => educatorPassword("Z62*MaKxR", "wrong"), { code: "PASSWORD_MISMATCH" });
    assert.throws(() => educatorPassword("Z62*MaKxR".repeat(10), "Z62*MaKxR".repeat(10)), { code: "INVALID_PASSWORD" });
    assert.throws(() => educatorPassword("password", "password"));
});

test("lookup explains expired Meta access and YouTube quota without exposing provider messages", async () => {
    await assert.rejects(() => resolvePlatform("instagram", "teacher", async () =>
        Response.json({ error: { code: 190, error_subcode: 463, message: "private provider details" } }, { status: 401 }), instagram),
    { code: "PROVIDER_ACCESS_REQUIRED", providerStatus: 401, providerCode: 190, providerSubcode: 463,
        message: "Orbix’s access to the platform needs attention. Contact support or choose another platform." });
    await assert.rejects(() => resolvePlatform("youtube", "@science", async () =>
        Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 }), youtube),
    { code: "PROVIDER_RATE_LIMITED", providerStatus: 403 });
    await assert.rejects(() => resolvePlatform("instagram", "teacher", async () =>
        Response.json({ error: { message: "private provider details" } }, { status: 403 }), instagram),
    { code: "PROVIDER_ACCESS_REQUIRED", providerStatus: 403 });
    await assert.rejects(() => resolvePlatform("instagram", "teacher", async () =>
        new Response("gateway error", { status: 502 }), instagram),
    { code: "PROVIDER_UNAVAILABLE", providerStatus: 502 });
});

test("Facebook metadata uses the verified Page ID and ignores a mismatched response", async () => {
    const env = {EDUCATOR_META_API_VERSION: "v27.0", EDUCATOR_FACEBOOK_PAGE_READ_TOKEN: "mock-token"};
    const fetcher: typeof fetch = async (url, options) => {
        assert.equal(new URL(String(url)).pathname, "/v27.0/123");
        assert.equal(new Headers(options?.headers).get("authorization"), "Bearer mock-token");
        return Response.json({id:"123", username:"new.page", name:"New Page", picture:{data:{url:"https://scontent.fbcdn.net/new"}}, followers_count:4});
    };
    const profile = await facebookPageMetadata("123", fetcher, env);
    assert.equal(profile?.handle, "@new.page");
    assert.equal(profile?.url, "https://www.facebook.com/123");
    assert.equal(profile?.avatar, "https://scontent.fbcdn.net/new");
    assert.equal(await facebookPageMetadata("123", async () => Response.json({id:"456", name:"Wrong page"}), env), null);
});
