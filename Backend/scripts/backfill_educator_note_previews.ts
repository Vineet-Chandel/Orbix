import { pool } from "../src/database/client.js";
import { renderNotePreview } from "../src/services/educators/notePreview.js";
import { replaceNotePreview } from "../src/services/educators/notes.js";
import { EducatorError } from "../src/services/educators/errors.js";
import { NOTE_PREVIEW_MAX_PAGES } from "../../shared/educatorNotes.js";

const refreshExisting = process.argv.includes("--refresh-existing");
const needsPreview = refreshExisting
    ? `(s.preview_page_count IS NULL OR s.preview_page_count < ${NOTE_PREVIEW_MAX_PAGES})`
    : "coalesce(s.preview_page_count, 0) = 0";

try {
    let after: string | null = null;
    let updated = 0;
    let failed = 0;
    for (;;) {
        const { rows }: { rows: { id: string }[] } = await pool.query(`SELECT s.note_id AS id
            FROM public.educator_note_sources s WHERE s.format = 'pdf' AND ${needsPreview}
            AND ($1::uuid IS NULL OR s.note_id > $1) ORDER BY s.note_id LIMIT 20`, [after]);
        if (!rows.length) break;
        for (const { id } of rows) {
            after = id;
            const { rows: [source] } = await pool.query<{ source_bytes: Buffer; revision: number }>(`
                SELECT s.source_bytes, n.revision FROM public.educator_note_sources s
                JOIN public.educator_notes n ON n.id = s.note_id
                WHERE n.id = $1 AND s.format = 'pdf' AND ${needsPreview}`, [id]);
            if (!source) continue;
            try {
                const pages = await renderNotePreview(source.source_bytes);
                const client = await pool.connect();
                try {
                    await client.query("BEGIN");
                    const listing = await client.query(`SELECT n.id FROM public.educator_notes n
                        JOIN public.educator_note_sources s ON s.note_id = n.id
                        WHERE n.id = $1 AND n.revision = $2 AND s.format = 'pdf' AND ${needsPreview} FOR UPDATE OF n`, [id, source.revision]);
                    if (listing.rowCount) await replaceNotePreview(client, id, pages);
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
                console.error(`Could not render or save the preview for note ${id}.`);
                failed++;
            }
        }
    }
    console.info(`Saved ${updated} PDF previews. ${failed} listings need a retry.`);
    if (failed) process.exitCode = 1;
} finally {
    await pool.end();
}
