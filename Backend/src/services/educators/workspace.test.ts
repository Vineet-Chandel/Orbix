import assert from "node:assert/strict";
import { test } from "node:test";
import { findPublicEducator, listPublicEducators, publicEducator, visibilityInput } from "./publicProfiles.js";
import { analyticsRange, buildAnalytics } from "./workspaceAnalytics.js";

const id = "16bd34e7-df84-4c27-aad2-abcdef012345";
const row = {
    publicId: id, creatorName: "Science Club", bio: "Chemistry lessons", category: "Academics",
    platform: "youtube", reference: "@science", canonical_url: "https://www.youtube.com/channel/123",
    published_at: new Date("2026-11-28T08:33:00.122Z"), email: "private@example.com", password_hash: "private",
};

test("public mapping allowlists educator fields and excludes platform links without a verified claim", () => {
    const unverified = publicEducator(row);
    assert.deepEqual(Object.keys(unverified).sort(), ["bio", "creatorName", "platform", "publicId"]);
    assert.equal(unverified.platform, null);
    const verified = publicEducator({ ...row, verified_at: row.published_at });
    assert.equal(verified.platform?.verifiedAt, row.published_at.toISOString());
    assert.equal(verified.platform?.url, row.canonical_url);
    assert.equal(publicEducator({ ...row, platform: null }).platform, null);
    assert.equal(publicEducator({ ...row, platform: "website", reference: "javascript:alert(1)" }).platform, null);
});

test("public lookups and pagination share eligibility and deterministic cursor order", async () => {
    let calls = 0;
    let cursorArgs: unknown[] | undefined;
    const lookup = async (sql: string, params?: unknown[]) => {
        calls++;
        assert.match(sql, /p\.visible IS TRUE AND e\.status = 'active' AND e\.deactivated_at IS NULL AND e\.email_verified_at IS NOT NULL/);
        assert.match(sql, /a\.id = e\.primary_platform_id AND a\.educator_id = e\.id/);
        if (sql.includes("LIMIT 11")) {
            assert.match(sql, /ORDER BY p\.published_at DESC, p\.public_id DESC/);
            if (params?.length) {
                cursorArgs = params;
                assert.match(sql, /\(p\.published_at, p\.public_id\) </);
                return { rows: [] };
            }
            return { rows: Array.from({ length: 11 }, () => row) };
        }
        assert.deepEqual(params, [id]);
        return { rows: [row] };
    };
    assert.equal(await findPublicEducator("invalid", lookup), null);
    assert.equal(calls, 0);
    assert.equal((await findPublicEducator(id, lookup))?.publicId, id);
    const profile = await findPublicEducator(id, async sql => {
        assert.match(sql, /c\.id=e\.primary_platform_id OR c\.show_on_public_profile/);
        return { rows: [{ ...row, platforms: [
            { ...row, id, verifiedAt: row.published_at, isPrimary: true, canonicalUrl: row.canonical_url,
                metadata: { name: "Science", description: "excluded", avatar: "javascript:unsafe()" } },
            { platform: "youtube", canonicalUrl: "https://example.com" },
        ] }] };
    });
    assert.equal(profile?.platforms?.length, 1);
    assert.equal(profile?.platforms?.[0]?.profile?.avatar, null);
    assert.equal(Object.hasOwn(profile!.platforms![0]!.profile!, "description"), false);
    const first = await listPublicEducators(undefined, undefined, lookup);
    assert.equal(first.educators.length, 10);
    assert.ok(first.nextCursor);
    assert.deepEqual(await listPublicEducators(first.nextCursor, undefined, lookup), { educators: [], nextCursor: null });
    assert.deepEqual(cursorArgs, [row.published_at.toISOString(), id]);
    await assert.rejects(listPublicEducators("not+a-cursor", undefined, lookup), { code: "INVALID_CURSOR" });
});

test("educator search uses public fields and keeps the search term on subsequent pages", async () => {
    const term = "Science 100%";
    const first = await listPublicEducators(undefined, ` ${term} `, async (sql, params) => {
        assert.match(sql, /p\.visible IS TRUE/);
        assert.match(sql, /profile_metadata->>'name'/);
        assert.match(sql, /strpos\(e\.username, lower\(NULLIF\(ltrim\(\$1/);
        assert.match(sql, /strpos\(lower\(p\.bio\), lower\(\$1\)\)/);
        assert.deepEqual(params, [term]);
        return { rows: Array.from({ length: 11 }, () => row) };
    });
    assert.ok(first.nextCursor);
    await listPublicEducators(first.nextCursor, term, async (sql, params) => {
        assert.match(sql, /\(p\.published_at, p\.public_id\) < \(\$1::timestamptz, \$2::uuid\)/);
        assert.match(sql, /strpos\(e\.username, lower\(NULLIF\(ltrim\(\$3/);
        assert.deepEqual(params, [row.published_at.toISOString(), id, term]);
        return { rows: [] };
    });
});

test("educator listings include the verified primary platform and its public card details", async () => {
    const { educators } = await listPublicEducators(undefined, undefined, async sql => {
        assert.match(sql, /a\.id AS primary_platform_account_id, v\.profile_metadata AS primary_platform_metadata/);
        assert.doesNotMatch(sql, /json_agg/);
        const platformRow = {
            ...row, primary_platform_account_id: id,
            primary_platform_metadata: {
                name: "Science", handle: "@science", avatar: "https://example.com/avatar.png",
                count: 0, metric: "subscribers", countStatus: "approximate", description: "Excluded",
            },
        };
        return { rows: [{ ...platformRow, verified_at: row.published_at }, platformRow] };
    });
    assert.deepEqual(educators[0]?.platforms, [{
        id, platform: "youtube", reference: "@science", canonicalUrl: row.canonical_url,
        isPrimary: true, verifiedAt: row.published_at.toISOString(),
        profile: {
            name: "Science", handle: "@science", avatar: "https://example.com/avatar.png", url: row.canonical_url,
            count: 0, metric: "subscribers", countStatus: "approximate",
        },
    }]);
    assert.equal(educators[1]?.platforms, undefined);
});

test("private profiles suppress platform links and validate explicit choices", () => {
    assert.deepEqual(visibilityInput({ bio: " hello ", visible: false, showPlatform: true }), { bio: "hello", visible: false, showPlatform: false });
    assert.throws(() => visibilityInput({ bio: "", visible: "true", showPlatform: false }), { code: "INVALID_PROFILE" });
});

test("the subscriptions directory filters by authenticated viewer and returns only public subscription state", async () => {
    const viewer = "bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb";
    const result = await listPublicEducators(undefined, "science", async (sql, params) => {
        assert.match(sql, /p\.visible IS TRUE/);
        assert.match(sql, /AND EXISTS \(SELECT 1 FROM public\.educator_subscriptions s\s+WHERE s\.educator_id=p\.educator_id AND s\.subscriber_id=\$2\)/);
        assert.deepEqual(params, ["science", viewer]);
        return { rows: [{ ...row, subscribed: true, subscriber_count: "42", subscriber_id: viewer }] };
    }, { id: viewer, followingOnly: true });
    assert.deepEqual(result.educators[0], { ...publicEducator(row), subscription: { subscribed: true, subscriberCount: 42 } });
});

test("visit totals include UTC dates within the selected period, including zero-activity days", () => {
    const result = buildAnalytics(7, "2026-01-02", [{ date: "2025-12-27", visits: 4 }, { date: "2026-01-02", visits: 2 }, { date: "2025-12-20", visits: 100 }]);
    assert.equal(result.profileVisits, 6);
    assert.equal(result.series.length, 7);
    assert.deepEqual(result.series[0], { date: "2025-12-27", visits: 4 });
    assert.equal(result.series[1]?.visits, 0);
    assert.equal(buildAnalytics(30, "2026-01-02", []).profileVisits, 0);
    assert.equal(analyticsRange("90"), 90);
    assert.throws(() => analyticsRange("365"), { code: "INVALID_RANGE" });
});
