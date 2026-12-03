import { pool } from "../src/database/client.js";
import { readNotePageCount, renderNotePreview } from "../src/services/educators/notePreview.js";
import { replaceNotePreview } from "../src/services/educators/notes.js";
import { EducatorError } from "../src/services/educators/errors.js";
import { NOTE_PREVIEW_MAX_PAGES, type NoteFormat } from "../../shared/educatorNotes.js";

const pageCountOnly = process.argv.includes("--page-count-only");
const refreshExisting = process.argv.includes("--refresh-existing");
const noteFilter = process.argv.find(arg => arg.startsWith("--note-id="))?.slice("--note-id=".length);
const needsPreview = pageCountOnly ? "s.page_count IS NULL" : refreshExisting
    ? `(s.preview_page_count IS NULL OR s.preview_page_count < ${NOTE_PREVIEW_MAX_PAGES})`
    : "coalesce(s.preview_page_count, 0) = 0";

const eligible = `${pageCountOnly ? "" : "s.format = 'pdf' AND "}${needsPreview}`;

try {
    if (noteFilter !== undefined && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(noteFilter)) {
        throw new Error("Pass a valid UUID to --note-id.");
    }
    let after: string | null = null;
    let updated = 0;
    let failed = 0;
    for (;;) {
        const { rows }: { rows: { id: string }[] } = await pool.query(`SELECT s.note_id AS id
            FROM public.educator_note_sources s WHERE ${eligible}
            AND ($1::uuid IS NULL OR s.note_id > $1)
            AND ($2::uuid IS NULL OR s.note_id = $2) ORDER BY s.note_id LIMIT 20`, [after, noteFilter ?? null]);
        if (!rows.length) break;
        for (const { id } of rows) {
            after = id;
            const { rows: [source] } = await pool.query<{ source_bytes: Buffer; revision: number; format: NoteFormat }>(`
                SELECT s.source_bytes, s.format, n.revision FROM public.educator_note_sources s
                JOIN public.educator_notes n ON n.id = s.note_id
                WHERE n.id = $1 AND ${eligible}`, [id]);
            if (!source) continue;
            try {
                const count = pageCountOnly ? await readNotePageCount(source.source_bytes, source.format) : null;
                const pages = pageCountOnly ? null : await renderNotePreview(source.source_bytes);
                const client = await pool.connect();
                try {
                    await client.query("BEGIN");
                    const listing = await client.query(`SELECT n.id FROM public.educator_notes n
                        JOIN public.educator_note_sources s ON s.note_id = n.id
                        WHERE n.id = $1 AND n.revision = $2 AND ${eligible} FOR UPDATE OF n`, [id, source.revision]);
                    if (listing.rowCount) {
                        if (pages) await replaceNotePreview(client, id, pages);
                        else await client.query("UPDATE public.educator_note_sources SET page_count = $2 WHERE note_id = $1", [id, count]);
                    }
                    await client.query("COMMIT");
                    if (listing.rowCount) updated++;
                } catch (error) {
                    await client.query("ROLLBACK");
                    throw error;
                } finally {
                    client.release();
                }
            } catch (error) {
                if (error instanceof EducatorError && error.code === "NOTE_PREVIEW_UNAVAILABLE") throw error;
                console.error(`Could not process document metadata or preview for note ${id}.`);
                failed++;
            }
        }
    }
    console.info(`Saved ${updated} ${pageCountOnly ? "page counts" : "PDF previews"}. ${failed} listings need a retry.`);
    if (failed) process.exitCode = 1;
} finally {
    await pool.end();
}
