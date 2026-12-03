import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareNoteUpload, renderNotePreview, renderPurchasedNotePage } from "./notePreview.js";

test("the renderer saves the first three ordered JPEGs and includes one-page PDFs", async t => {
    const folder = await mkdtemp(join(tmpdir(), "orbix-test-renderer-"));
    const renderer = join(folder, "render");
    const previous = process.env.NOTES_PDF_RENDERER;
    t.after(async () => {
        if (previous === undefined) delete process.env.NOTES_PDF_RENDERER;
        else process.env.NOTES_PDF_RENDERER = previous;
        await rm(folder, { recursive: true, force: true });
    });
    await writeFile(renderer, `#!${process.execPath}
const assert = require("node:assert/strict");
const { readFileSync, writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
assert.equal(args[args.indexOf("-l") + 1], "3");
assert.ok(args.includes("-hide-annotations"));
for (const page of [3, 2, 1].filter(page => page <= Number(readFileSync(args.at(-2), "utf8")))) {
    writeFileSync(args.at(-1) + "-" + page + ".jpg", Buffer.from([0xff, 0xd8, 0xff, page]));
}
`, { mode: 0o700 });
    process.env.NOTES_PDF_RENDERER = renderer;
    const pages = await renderNotePreview(Buffer.from("4"));
    assert.deepEqual(pages.map(page => page[3]), [1, 2, 3]);
    const short = await renderNotePreview(Buffer.from("1"));
    assert.deepEqual(short.map(page => page[3]), [1]);
    process.env.NOTES_PDF_RENDERER = join(folder, "missing");
    await assert.rejects(renderNotePreview(Buffer.from("private test source")), { code: "NOTE_PREVIEW_UNAVAILABLE" });
});

test("upload page checks accept 300 pages and reject 301 for all formats", async t => {
    const folder = await mkdtemp(join(tmpdir(), "orbix-test-page-check-"));
    const renderer = join(folder, "renderer");
    const counter = join(folder, "pdfinfo");
    const converter = join(folder, "soffice");
    const original = {
        NOTES_PDF_RENDERER: process.env.NOTES_PDF_RENDERER,
        NOTES_PDF_INFO: process.env.NOTES_PDF_INFO,
        NOTES_WORD_CONVERTER: process.env.NOTES_WORD_CONVERTER,
    };
    t.after(async () => {
        for (const [key, value] of Object.entries(original)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        await rm(folder, { recursive: true, force: true });
    });
    await writeFile(renderer, `#!${process.execPath}
const args = process.argv.slice(2);
const first = Number(args[args.indexOf("-f") + 1]);
const last = Number(args[args.indexOf("-l") + 1]);
if (first > 1) require("node:assert/strict").equal(first, last);
require("node:fs").writeFileSync(args.at(-1) + "-" + first + ".jpg", Buffer.from([255, 216, 255, first]));
`, { mode: 0o700 });
    await writeFile(counter, `#!${process.execPath}
const count = require("node:fs").readFileSync(process.argv[2], "utf8");
process.stdout.write("Pages: " + count + "\\n");
`, { mode: 0o700 });
    await writeFile(converter, `#!${process.execPath}
const assert = require("node:assert/strict");
const { copyFileSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
const profile = new URL(args[0].split("=")[1] + "/user/registrymodifications.xcu");
assert.match(readFileSync(profile, "utf8"), /DisableMacrosExecution.*true/);
const filter = args[args.indexOf("--convert-to") + 1];
assert.equal(JSON.parse(filter.slice("pdf:writer_pdf_Export:".length)).PageRange.value, "1-301");
copyFileSync(args.at(-1), join(args[args.indexOf("--outdir") + 1], "source.pdf"));
`, { mode: 0o700 });
    Object.assign(process.env, { NOTES_PDF_RENDERER: renderer, NOTES_PDF_INFO: counter, NOTES_WORD_CONVERTER: converter });
    for (const format of ["pdf", "doc", "docx"] as const) {
        const { pages, pageCount } = await prepareNoteUpload(Buffer.from("300"), format);
        assert.equal(pageCount, 300);
        assert.equal(pages.length, 1);
        await assert.rejects(prepareNoteUpload(Buffer.from("301"), format), { code: "NOTE_PAGE_LIMIT" });
    }
    assert.equal((await renderPurchasedNotePage(Buffer.from("8"), "pdf", 7))[3], 7);
    assert.equal((await renderPurchasedNotePage(Buffer.from("8"), "docx", 7))[3], 7);
    await assert.rejects(renderPurchasedNotePage(Buffer.from("8"), "pdf", 9), { code: "NOTE_PAGE_NOT_FOUND" });
    await assert.rejects(prepareNoteUpload(Buffer.from("1\nPages: 301"), "pdf"), { code: "NOTE_PAGE_CHECK_FAILED" });
    process.env.NOTES_WORD_CONVERTER = join(folder, "missing");
    await assert.rejects(prepareNoteUpload(Buffer.from("300"), "docx"), { code: "NOTE_PAGE_CHECK_UNAVAILABLE" });
});
