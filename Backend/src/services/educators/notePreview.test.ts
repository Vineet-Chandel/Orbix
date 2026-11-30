import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { notePreviewPageCount, renderNotePreview } from "./notePreview.js";

test("the sample contains at most four pages and leaves a short document incomplete", () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5, 100].map(notePreviewPageCount), [0, 0, 1, 2, 3, 4, 4]);
});

test("the renderer saves ordered JPEG derivatives and drops the look-ahead page", async t => {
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
const { writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
assert.equal(args[args.indexOf("-l") + 1], "5");
assert.ok(args.includes("-hide-annotations"));
for (const page of [5, 3, 2, 4, 1]) {
    writeFileSync(args.at(-1) + "-" + page + ".jpg", Buffer.from([0xff, 0xd8, 0xff, page]));
}
`, { mode: 0o700 });
    process.env.NOTES_PDF_RENDERER = renderer;
    const pages = await renderNotePreview(Buffer.from("private test source"));
    assert.deepEqual(pages.map(page => page[3]), [1, 2, 3, 4]);
    process.env.NOTES_PDF_RENDERER = join(folder, "missing");
    await assert.rejects(renderNotePreview(Buffer.from("private test source")), { code: "NOTE_PREVIEW_UNAVAILABLE" });
});
