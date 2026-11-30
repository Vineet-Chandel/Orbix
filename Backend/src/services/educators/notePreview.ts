import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { NOTE_PREVIEW_MAX_PAGES } from "../../../../shared/educatorNotes.js";
import { EducatorError } from "./errors.js";

const run = promisify(execFile);
const maxPageBytes = 512 * 1024;

export function notePreviewPageCount(renderedPages: number) {
    // The extra raster lets short files keep at least one page outside the sample.
    return Math.min(NOTE_PREVIEW_MAX_PAGES, Math.max(0, renderedPages - 1));
}

export async function renderNotePreview(source: Buffer): Promise<Buffer[]> {
    const folder = await mkdtemp(join(tmpdir(), "orbix-note-preview-"));
    const input = join(folder, "source.pdf");
    const output = join(folder, "page");
    try {
        await writeFile(input, source, { mode: 0o600 });
        try {
            await run(process.env.NOTES_PDF_RENDERER || "pdftoppm", [
                "-f", "1", "-l", String(NOTE_PREVIEW_MAX_PAGES + 1), "-scale-to", "1200",
                "-cropbox", "-hide-annotations", "-jpeg", "-jpegopt", "quality=75", input, output,
            ], {
                cwd: folder, env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
                timeout: 15_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024,
            });
        } catch (failure) {
            const code = (failure as NodeJS.ErrnoException).code;
            if (code === "ENOENT" || code === "EACCES") {
                throw new EducatorError(503, "NOTE_PREVIEW_UNAVAILABLE", "PDF preview rendering is temporarily unavailable. Your draft is saved.");
            }
            throw new EducatorError(422, "NOTE_PREVIEW_FAILED", "This PDF could not be rendered. Try exporting it as a new, unprotected PDF.");
        }
        const files = (await readdir(folder))
            .flatMap(name => {
                const page = /^page-(\d+)\.jpg$/.exec(name)?.[1];
                return page ? [{ name, page: Number(page) }] : [];
            })
            .sort((left, right) => left.page - right.page);
        if (!files.length || files.some((file, index) => file.page !== index + 1)) throw invalidPreview();
        return await Promise.all(files.slice(0, notePreviewPageCount(files.length)).map(async file => {
            const bytes = await readFile(join(folder, file.name));
            if (bytes.length > maxPageBytes || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw invalidPreview();
            return bytes;
        }));
    } finally {
        await rm(folder, { recursive: true, force: true });
    }
}

function invalidPreview() {
    return new EducatorError(422, "NOTE_PREVIEW_FAILED", "This PDF could not be rendered as a preview. Try exporting it as a new PDF.");
}
