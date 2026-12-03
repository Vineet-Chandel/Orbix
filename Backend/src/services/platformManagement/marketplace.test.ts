import assert from "node:assert/strict";
import { test } from "node:test";
import type { PoolClient } from "pg";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://fixture@127.0.0.1:1/orbix_admin_marketplace_test";
process.env.SUPABASE_DB_URL = process.env.DATABASE_URL;

const { marketplaceDomain, readMarketplaceReviewPreview } = await import("./marketplace.js");
const noteId = "11111111-1111-4111-8111-111111111111";
const recordId = `note:${noteId}`;
const digest = "ab".repeat(32);
const version = `7.${digest}`;
const checklist = [
    "I reviewed the current rendered preview and its listing description.",
    "I reviewed the subject, price and preview metadata.",
];
const current = {
    revision: 7, sha256: digest, scanned_at: new Date(), byte_size: 2000, page_count: 12, review_pages: 3,
    review_open: true, previous_source: false,
};

function commandClient(record: Record<string, unknown>, updateCount = 1) {
    const queries: { text: string; args: unknown[] }[] = [];
    const client = { query: async (text: string, args: unknown[]) => {
        queries.push({ text, args });
        return text.startsWith("UPDATE") ? { rowCount: updateCount } : { rows: [record] };
    } } as unknown as PoolClient;
    return { client, queries };
}

function approve(client: PoolClient, expectedVersion = version, checks = checklist) {
    return marketplaceDomain.act!(client, recordId, "approve-version", {
        version: expectedVersion, checklist: checks, reason: "Isolated test review", adminId: "fixture",
    });
}

test("marketplace verification binds the review to the same locked listing revision and source receipt", async () => {
    const { client, queries } = commandClient(current);
    await approve(client);
    assert.equal(queries.length, 2);
    assert.match(queries[0]!.text, /FOR UPDATE OF item/);
    assert.deepEqual(queries[1]!.args, [noteId, 7, digest]);
    assert.match(queries[1]!.text, /source.review_source_sha256 = decode\(\$3, 'hex'\)/);
    assert.doesNotMatch(queries[1]!.text, /SET (status|rights_confirmed_at)/);
});

test("marketplace verification rejects absent, stale, partial or conflicting review evidence", async () => {
    const blocked = [
        { record: { ...current, sha256: null }, submitted: "7", checks: checklist, status: 409 },
        { record: { ...current, scanned_at: null }, submitted: version, checks: checklist, status: 409 },
        { record: { ...current, review_pages: 2 }, submitted: version, checks: checklist, status: 409 },
        { record: { ...current, previous_source: true }, submitted: version, checks: checklist, status: 409 },
        { record: { ...current, review_open: false }, submitted: version, checks: checklist, status: 409 },
        { record: current, submitted: `6.${digest}`, checks: checklist, status: 409 },
        { record: current, submitted: version, checks: [], status: 400 },
    ];
    for (const { record, submitted, checks, status } of blocked) {
        const { client, queries } = commandClient(record);
        await assert.rejects(approve(client, submitted, checks), { status });
        assert.equal(queries.length, 1);
    }
    await assert.rejects(approve(commandClient(current, 0).client), { status: 409 });
});

test("only current raster preview pages reach the database read", async () => {
    const jpeg = Buffer.from("ffd8ff0000", "hex");
    const { client, queries } = commandClient({ jpeg_bytes: jpeg });
    assert.equal(await readMarketplaceReviewPreview(client, recordId, version, 4), null);
    assert.equal(await readMarketplaceReviewPreview(client, recordId, "7", 1), null);
    assert.equal(await readMarketplaceReviewPreview(client, `folder:${noteId}`, version, 1), null);
    assert.equal(queries.length, 0);
    assert.deepEqual(await readMarketplaceReviewPreview(client, recordId, version, 2), jpeg);
    assert.equal(queries.length, 1);
    assert.deepEqual(queries[0]!.args, [noteId, 7, 2, digest]);
    assert.match(queries[0]!.text, /SELECT preview.jpeg_bytes/);
    assert.doesNotMatch(queries[0]!.text, /source_bytes/);
});
