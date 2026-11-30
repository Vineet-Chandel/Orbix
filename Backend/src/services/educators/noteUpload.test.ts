import assert from "node:assert/strict";
import { test } from "node:test";
import { NOTE_MAX_BYTES } from "../../../../shared/educatorNotes.js";
import { noteFormat, validateNoteSource } from "./noteUpload.js";
import { noteRevision, readNoteDetails } from "./notes.js";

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
    assert.throws(() => validateNoteSource(Buffer.alloc(NOTE_MAX_BYTES + 1), "pdf"), { code: "NOTE_SIZE" });
    assert.throws(() => noteFormat("docm"), { code: "NOTE_FORMAT" });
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
