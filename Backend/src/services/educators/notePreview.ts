import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { NOTE_PREVIEW_MAX_PAGES, NOTE_UPLOAD_MAX_PAGES, type NoteFormat } from "../../../../shared/educatorNotes.js";
import { publicErrorMessage } from "../../../../shared/publicErrors.js";
import { EducatorError } from "./errors.js";

const run = promisify(execFile);
const maxPageBytes = 512 * 1024;
const wordProfile = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
  <item oor:path="/org.openoffice.Office.Common/Security/Scripting">
    <prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>
  </item>
</oor:items>`;

function pdfRenderer() {
    return process.env.NOTES_PDF_RENDERER?.trim() || "pdftoppm";
}

async function withNoteSource<T>(source: Buffer, format: NoteFormat, task: (input: string, folder: string) => Promise<T>) {
    const folder = await mkdtemp(join(tmpdir(), "orbix-note-preview-"));
    const input = join(folder, `source.${format}`);
    try {
        await writeFile(input, source, { mode: 0o600 });
        return await task(input, folder);
    } finally {
        await rm(folder, { recursive: true, force: true });
    }
}

export function renderNotePreview(source: Buffer) {
    return withNoteSource(source, "pdf", renderPdfPreview);
}

function commandOptions(folder: string, timeout: number) {
    return {
        cwd: folder,
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: folder, TMPDIR: folder, LC_ALL: "C" },
        timeout, killSignal: "SIGKILL" as const, maxBuffer: 64 * 1024,
    };
}

function pageCheckError(error: unknown, step: "pdfinfo" | "word") {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "EACCES") {
        console.warn(JSON.stringify({ event: "note_page_check_unavailable", step, reason: code }));
        return new EducatorError(503, "NOTE_PAGE_CHECK_UNAVAILABLE", publicErrorMessage(undefined, 503, "NOTE_PAGE_CHECK_UNAVAILABLE"));
    }
    return invalidDocument();
}

function invalidDocument() {
    return new EducatorError(422, "NOTE_PAGE_CHECK_FAILED", "We couldn’t check the page count. Try an unprotected copy or export the document as a PDF.");
}

async function ensurePageLimit(input: string, folder: string) {
    const renderer = pdfRenderer();
    const counter = process.env.NOTES_PDF_INFO?.trim() || (isAbsolute(renderer) ? join(dirname(renderer), "pdfinfo") : "pdfinfo");
    const { stdout } = await run(counter, [input], commandOptions(folder, 15_000))
        .catch(error => { throw pageCheckError(error, "pdfinfo"); });
    // Require exactly one page count so misleading metadata cannot replace it.
    const pageLines = stdout.split("\n").filter(line => line.startsWith("Pages:"));
    const count = Number(pageLines[0]?.match(/^Pages:\s+(\d+)\s*$/)?.[1]);
    if (pageLines.length !== 1 || !Number.isSafeInteger(count) || count < 1) throw invalidDocument();
    if (count > NOTE_UPLOAD_MAX_PAGES) {
        throw new EducatorError(422, "NOTE_PAGE_LIMIT", `Choose a document with ${NOTE_UPLOAD_MAX_PAGES} pages or fewer.`);
    }
    return count;
}

export function prepareNoteUpload(source: Buffer, format: NoteFormat) {
    return withNotePdf(source, format, async (input, folder) => ({
        pageCount: await ensurePageLimit(input, folder),
        pages: await renderPdfPreview(input, folder),
    }));
}

export function readNotePageCount(source: Buffer, format: NoteFormat) {
    return withNotePdf(source, format, ensurePageLimit);
}

export function renderPurchasedNotePage(source: Buffer, format: NoteFormat, page: number) {
    return withNotePdf(source, format, async (input, folder) => {
        if (page > await ensurePageLimit(input, folder)) {
            throw new EducatorError(404, "NOTE_PAGE_NOT_FOUND", "This document page is unavailable.");
        }
        const [image] = await renderPdfPreview(input, folder, page, page, 1600);
        return image!;
    });
}

function withNotePdf<T>(source: Buffer, format: NoteFormat, task: (input: string, folder: string) => Promise<T>) {
    return withNoteSource(source, format, async (input, folder) => {
        if (format === "pdf") return task(input, folder);

        const profile = join(folder, "office-profile");
        await mkdir(join(profile, "user"), { recursive: true });
        await writeFile(join(profile, "user", "registrymodifications.xcu"), wordProfile, { mode: 0o600 });
        const settings = JSON.stringify({
            PageRange: { type: "string", value: `1-${NOTE_UPLOAD_MAX_PAGES + 1}` },
            IsSkipEmptyPages: { type: "boolean", value: "false" },
        });
        await run(process.env.NOTES_WORD_CONVERTER?.trim() || "soffice", [
            `-env:UserInstallation=${pathToFileURL(profile).href}`, "--headless", "--norestore",
            "--convert-to", `pdf:writer_pdf_Export:${settings}`, "--outdir", folder, input,
        ], commandOptions(folder, 60_000)).catch(error => { throw pageCheckError(error, "word"); });
        return task(join(folder, "source.pdf"), folder);
    });
}

async function renderPdfPreview(input: string, folder: string, first = 1, last = NOTE_PREVIEW_MAX_PAGES, size = 1200): Promise<Buffer[]> {
    const output = join(folder, "page");
    try {
        await run(pdfRenderer(), [
            "-f", String(first), "-l", String(last), "-scale-to", String(size),
            "-cropbox", "-hide-annotations", "-jpeg", "-jpegopt", "quality=75", input, output,
        ], commandOptions(folder, 15_000));
    } catch (failure) {
        const code = (failure as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "EACCES") {
            const reason = code === "ENOENT" ? "renderer_missing" : "renderer_permission";
            console.warn(JSON.stringify({ event: "note_preview_unavailable", reason }));
            const errorCode = "NOTE_PREVIEW_UNAVAILABLE";
            throw new EducatorError(503, errorCode, publicErrorMessage(undefined, 503, errorCode));
        }
        throw new EducatorError(422, "NOTE_PREVIEW_FAILED", "This PDF could not be rendered. Try exporting it as a new, unprotected PDF.");
    }
    const files = (await readdir(folder))
        .flatMap(name => {
            const page = /^page-(\d+)\.jpg$/.exec(name)?.[1];
            return page ? [{ name, page: Number(page) }] : [];
        })
        .sort((left, right) => left.page - right.page);
    if (!files.length || files.some((file, index) => file.page !== index + first)) throw invalidPreview();
    return await Promise.all(files.slice(0, last - first + 1).map(async file => {
        const bytes = await readFile(join(folder, file.name));
        if (bytes.length > (size > 1200 ? 2 * maxPageBytes : maxPageBytes) || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw invalidPreview();
        return bytes;
    }));
}

function invalidPreview() {
    return new EducatorError(422, "NOTE_PREVIEW_FAILED", "This PDF could not be rendered as a preview. Try exporting it as a new PDF.");
}
