import assert from "node:assert/strict";
import { test } from "node:test";
import type { PoolClient } from "pg";
import { noteFormat, validateNoteSource } from "./noteUpload.js";
import { changeNoteStatus, noteRevision, readNoteDetails, restoreMissingNotePreview } from "./notes.js";

test("upload validation bounds bytes and rejects mismatched note format markers", () => {
    const pdf = Buffer.from("%PDF-1.7\nTest document\n%%EOF\n");
    const doc = Buffer.alloc(512);
    Buffer.from("d0cf11e0a1b11ae1", "hex").copy(doc);
    Buffer.from("WordDocument\0", "utf16le").copy(doc, 100);
    const docx = Buffer.concat([Buffer.from("504b0304", "hex"), Buffer.from("[Content_Types].xml word/document.xml")]);

    for (const [format, source] of [["pdf", pdf], ["doc", doc], ["docx", docx]] as const) {
        assert.equal(validateNoteSource(source, noteFormat(format)), source);
        assert.throws(() => validateNoteSource(Buffer.from("different document"), format), { code: "NOTE_INVALID_DOCUMENT" });
    }
    assert.throws(() => validateNoteSource(Buffer.from("%PDF-1.7\ntruncated"), "pdf"), { code: "NOTE_INVALID_DOCUMENT" });
    assert.throws(() => validateNoteSource(Buffer.alloc(0), "pdf"), { code: "NOTE_SIZE" });
    assert.throws(() => noteFormat("docm"), { code: "NOTE_FORMAT" });
});

test("PDF, DOC and DOCX accept 60 MiB and reject anything larger", () => {
    const limit = 60 * 1024 * 1024;
    const source = Buffer.alloc(limit + 1);
    const file = source.subarray(0, limit);
    source.write("%%EOF\n", limit - 6);
    const headers = {
        pdf: Buffer.from("%PDF-1.7\n"),
        doc: Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.from("WordDocument\0", "utf16le")]),
        docx: Buffer.concat([Buffer.from("504b0304", "hex"), Buffer.from("[Content_Types].xml word/document.xml")]),
    };
    for (const format of ["pdf", "doc", "docx"] as const) {
        headers[format].copy(source);
        assert.equal(validateNoteSource(file, format), file);
        assert.throws(() => validateNoteSource(source, format), { code: "NOTE_SIZE", message: /60 MB/ });
    }
});

test("listing details validate exact prices and PostgreSQL-safe Unicode text", () => {
    const valid = { title: " TCP notes ", subject: "Networks", description: "A study guide for TCP connections.", sample: "", pricePaise: 23950 };
    assert.deepEqual(readNoteDetails(valid), { ...valid, title: "TCP notes", course: "" });
    assert.equal(readNoteDetails({ ...valid, course: " B.Tech " }).course, "B.Tech");
    for (const pricePaise of [99, 100.1, 1_000_001, "23950"]) {
        assert.throws(() => readNoteDetails({ ...valid, pricePaise }), { code: "NOTE_PRICE" });
    }
    for (const title of ["ab", "x\0y", "bad\uD800"]) {
        assert.throws(() => readNoteDetails({ ...valid, title }), { code: "NOTE_DETAILS" });
    }
    assert.equal(readNoteDetails({ ...valid, title: "नेटवर्क 🌐" }).title, "नेटवर्क 🌐");
    assert.throws(() => noteRevision("1"), { code: "NOTE_REVISION" });
    assert.equal(noteRevision(1), 1);
});

test("only an approved revision can publish and submitting for review is idempotent", async () => {
    const owner = "owner";
    const id = "note";
    let row = {
        revision: 1, status: "unlisted", verified: false, verificationRequestedAt: null as string | null,
        format: "pdf", previewPageCount: 1, sample: "",
    };
    const updates: string[] = [];
    const client = { query: async (sql: string, params: unknown[]) => {
        assert.deepEqual(params, [owner, id]);
        if (sql.startsWith("UPDATE")) {
            updates.push(sql);
            if (sql.includes("verification_requested_at=now()")) {
                row = { ...row, revision: row.revision + 1, verificationRequestedAt: "2026-11-30T13:00:00Z" };
            } else if (sql.includes("status='published'")) {
                row = { ...row, revision: row.revision + 1, status: "published" };
            }
        }
        return { rows: [row] };
    } } as unknown as PoolClient;

    await assert.rejects(changeNoteStatus(client, owner, id, 1, "publish", true), { code: "NOTE_VERIFICATION_REQUIRED" });
    assert.deepEqual(updates, []);
    const requested = await changeNoteStatus(client, owner, id, 1, "request-verification", true);
    assert.equal(requested?.verified, false);
    assert.equal(requested?.status, "unlisted");
    await changeNoteStatus(client, owner, id, 2, "request-verification", true);
    assert.equal(updates.length, 1);
    await assert.rejects(changeNoteStatus(client, owner, id, 2, "publish", true), { code: "NOTE_VERIFICATION_REQUIRED" });
    row = { ...row, revision: 3, verified: true };
    await assert.rejects(changeNoteStatus(client, owner, id, 2, "publish", true), { code: "NOTE_CHANGED" });
    assert.equal((await changeNoteStatus(client, owner, id, 3, "publish", true))?.status, "published");
});

test("missing PDF previews are saved in order for the same revision and preserve review status", async () => {
    const listing = { revision: 2, status: "unlisted", verified: true, previewPageCount: 0 };
    const writes: { sql: string; params: unknown[] }[] = [];
    const client = { query: async (sql: string, params: unknown[]) => {
        if (sql.startsWith("SELECT")) {
            assert.match(sql, /FOR UPDATE OF n/);
            assert.deepEqual(params, ["owner", "note"]);
            return { rows: [listing] };
        }
        writes.push({ sql, params });
        return { rows: [] };
    } } as unknown as PoolClient;
    const pages = [Buffer.from("first"), Buffer.from("second"), Buffer.from("third")];

    await assert.rejects(restoreMissingNotePreview(client, "owner", "note", 1, pages), { code: "NOTE_CHANGED" });
    assert.equal(writes.length, 0);
    assert.deepEqual(await restoreMissingNotePreview(client, "owner", "note", 2, pages),
        { ...listing, previewPageCount: 3 });
    assert.deepEqual(writes.map(write => write.params), [["note"], ["note", pages], ["note", 3]]);
    assert.match(writes[1]!.sql, /WITH ORDINALITY/);
    listing.previewPageCount = 3;
    assert.equal(await restoreMissingNotePreview(client, "owner", "note", 2, pages), listing);
    assert.equal(writes.length, 3);
});

test("deletion accepts every note stage and keeps records for existing orders", async () => {
    const firstPublishedAt = "2026-11-30T13:00:00Z";
    const stages = [
        { status: "unlisted", firstPublishedAt: null, verified: false, verificationRequestedAt: null },
        { status: "unlisted", firstPublishedAt: null, verified: false, verificationRequestedAt: firstPublishedAt },
        { status: "unlisted", firstPublishedAt, verified: true, verificationRequestedAt: firstPublishedAt },
        { status: "published", firstPublishedAt, verified: true, verificationRequestedAt: firstPublishedAt },
    ];
    for (const stage of stages) {
        for (const hasOrder of [false, true]) {
            const writes: string[] = [];
            const client = { query: async (sql: string, params: unknown[]) => {
                if (sql.startsWith("SELECT 1 FROM public.educator_note_purchases")) {
                    assert.deepEqual(params, ["note"]);
                    return { rowCount: Number(hasOrder) };
                }
                assert.deepEqual(params, ["owner", "note"]);
                if (sql.startsWith("SELECT")) {
                    assert.match(sql, /FOR UPDATE OF n/);
                    return { rows: [{ ...stage, revision: 2 }] };
                }
                writes.push(sql);
                return { rowCount: 1 };
            } } as unknown as PoolClient;
            await assert.rejects(changeNoteStatus(client, "owner", "note", 1, "discard", false), { code: "NOTE_CHANGED" });
            assert.equal(writes.length, 0);
            assert.equal(await changeNoteStatus(client, "owner", "note", 2, "discard", false), null);
            assert.equal(writes.length, 1);
            assert.match(writes[0]!, hasOrder ? /UPDATE.*deleted_at=now\(\).*status='unlisted'/ : /^DELETE FROM public\.educator_notes/);
        }
    }
});
