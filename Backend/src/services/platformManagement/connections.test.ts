import assert from "node:assert/strict";
import test from "node:test";
import type { PoolClient } from "pg";
import { connectionsDomain } from "./connections.js";
import { ManagementError } from "./types.js";

const connection = "10000000-0000-4000-8000-000000000001";
const account = "20000000-0000-4000-8000-000000000001";
const input = {
    adminId: "30000000-0000-4000-8000-000000000001",
    version: "reviewed",
    reason: "Internal investigation details",
    checklist: [],
};
const dbClient = (query: (sql: string, values?: unknown[]) => unknown) =>
    ({ query } as unknown as PoolClient);

test("personal reverification request records an idempotent recipient notification without changing proof", async () => {
    const notifications: unknown[][] = [];
    const db = dbClient((sql, values) => {
        if (sql.includes("FOR UPDATE")) {
            assert.deepEqual(values, [connection]);
            return { rows: [{ id: connection, user_id: account, portal: "github", ownership_status: "REVOKED", version: "reviewed" }] };
        }
        assert.match(sql, /INSERT INTO public\.user_notifications/);
        assert.match(sql, /ON CONFLICT \(idempotency_key\) DO NOTHING/);
        assert.match(sql, /interval '24 hours'/);
        assert.equal(values?.[0], account);
        assert.equal(values?.[3], connection);
        assert.ok(!values?.includes(input.reason));
        notifications.push(values ?? []);
        return { rowCount: notifications.length === 1 ? 1 : 0 };
    });
    assert.equal(await connectionsDomain.act!(db, `personal:${connection}`, "request-reverification", input),
        "Reverification request added to account notifications.");
    assert.equal(await connectionsDomain.act!(db, `personal:${connection}`, "request-reverification", input),
        "A recent reverification request already exists.");
});

test("a stale review cannot notify the account after its connection has changed", async () => {
    const db = dbClient((sql) => {
        assert.match(sql, /FOR UPDATE/);
        return { rows: [{ id: connection, user_id: account, portal: "github", ownership_status: "VERIFIED", version: "updated" }] };
    });
    await assert.rejects(
        connectionsDomain.act!(db, `personal:${connection}`, "request-reverification", input),
        (error) => error instanceof ManagementError && error.status === 409,
    );
});

test("creator ownership cannot be changed or reverified with a personal notification command", async () => {
    const db = dbClient(() => assert.fail("Creator operation must be rejected before accessing the database"));
    await assert.rejects(
        connectionsDomain.act!(db, `creator:${connection}`, "request-reverification", input),
        (error) => error instanceof ManagementError && error.status === 404,
    );
});

test("record inspection returns curated timestamps and removes credentials and signed query strings from URLs", async () => {
    const inspectedAt = new Date("2026-11-01T09:00:00.000Z");
    function makeClient(profileUrl: string) {
        return dbClient((sql) => {
            assert.doesNotMatch(sql, /token_hash|verification_metadata/);
            if (sql.includes("WHERE c.id")) {
                return {
                    rows: [{
                        id: connection, owner_id: account, account_type: "personal", provider: "github",
                        match_reference: "example", reference: "example", ownership: "VERIFIED",
                        latest_sync: "valid", recorded_success: inspectedAt, recorded_attempt: inspectedAt,
                        created_at: inspectedAt, profile_url: profileUrl, version: "reviewed", verified_at: inspectedAt,
                        verification_method: "oauth", publicly_visible: true, provider_snapshot: true,
                    }],
                };
            }
            return { rows: [] };
        });
    }
    const details = await connectionsDomain.detail(makeClient("https://github.com/example?token=secret#fragment"), `personal:${connection}`);
    assert.equal(details?.tabs[0]?.rows[0]?.["Public profile URL"], "https://github.com/example");
    assert.equal(details?.tabs[0]?.rows[0]?.["Linked at"], inspectedAt.toISOString());
    assert.equal(details?.tabs.find((tab) => tab.title === "Score Contribution")?.rows[0]?.["Matching provider snapshot present"], true);
    assert.deepEqual(details?.actions, []);
    assert.ok(!JSON.stringify(details).includes("secret"));
    const rejectedUrl = await connectionsDomain.detail(makeClient("https://example:secret@github.com/example"), `personal:${connection}`);
    assert.equal(rejectedUrl?.tabs[0]?.rows[0]?.["Public profile URL"], null);
});
