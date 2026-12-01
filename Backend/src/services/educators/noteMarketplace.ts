import type { PoolClient } from "pg";
import { NOTE_PREVIEW_MAX_PAGES, type PublicNote, type PublicNoteListing } from "../../../../shared/educatorNotes.js";
import { query } from "../../database/client.js";
import { educatorDisplayName } from "./identity.js";
import { EducatorError } from "./errors.js";

export const publicNoteFrom = `FROM public.educator_notes n
    JOIN public.educator_accounts e ON e.id = n.educator_id
    JOIN public.educator_note_folders f ON f.id = n.folder_id
    JOIN public.educator_note_sources s ON s.note_id = n.id`;
export const publicNoteEligibility = `f.deleted_at IS NULL AND f.is_listed AND n.deleted_at IS NULL AND n.status = 'published' AND n.verified IS TRUE AND e.status = 'active' AND e.deactivated_at IS NULL
    AND e.email_verified_at IS NOT NULL`;
const baseNoteFields = `n.id, n.title, n.subject, n.course, n.price_paise AS "pricePaise",
    least(coalesce(s.preview_page_count, 0), ${NOTE_PREVIEW_MAX_PAGES}) AS "previewPageCount"`;
export const publicNoteFields = `${baseNoteFields}, e.username AS "creatorName"`;
const pageSize = 24;
const missing = () => new EducatorError(404, "NOTE_NOT_FOUND", "This note listing is unavailable.");

export async function listMarketplaceNotes(page: number): Promise<{ notes: PublicNoteListing[]; hasMore: boolean }> {
    const { rows } = await query(`SELECT ${publicNoteFields} ${publicNoteFrom} WHERE ${publicNoteEligibility}
        ORDER BY n.first_published_at DESC, n.id DESC LIMIT $1 OFFSET $2`, [pageSize + 1, (page - 1) * pageSize]);
    return { notes: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export async function marketplaceNote(id: string, viewer: string | null, client?: PoolClient): Promise<PublicNote> {
    const run = client ? client.query.bind(client) : query;
    const { rows: [note] } = await run(`SELECT ${baseNoteFields}, ${educatorDisplayName} AS "creatorName",
        n.description, n.sample, n.updated_at AS "updatedAt", n.revision, s.format, s.page_count AS "pageCount",
        p.public_id AS "creatorPublicId", nullif(p.subscriber_count, 0)::double precision AS "creatorSubscriberCount",
        (v.verified_at IS NOT NULL) AS "creatorVerified",
        CASE WHEN v.profile_metadata->>'avatar' LIKE 'https://%' THEN v.profile_metadata->>'avatar' END AS "creatorAvatar",
        (SELECT count(*)::int FROM public.educator_note_likes WHERE note_id = n.id) AS "likeCount",
        EXISTS (SELECT 1 FROM public.educator_note_likes WHERE note_id = n.id AND user_id = $2) AS liked
        ${publicNoteFrom}
        LEFT JOIN public.educator_public_profiles p ON p.educator_id=e.id AND p.visible
        LEFT JOIN public.educator_platform_accounts a ON a.id=e.primary_platform_id AND a.educator_id=e.id AND a.platform <> 'x'
        LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id=a.id
        WHERE ${publicNoteEligibility} AND n.id = $1 ${client ? "FOR SHARE OF f,n" : ""}`, [id, viewer]);
    if (!note) throw missing();
    return note;
}

export async function notePreviewPage(id: string, page: unknown, owner?: string): Promise<Buffer> {
    if (typeof page !== "string" || !/^[1-9]$/.test(page) || Number(page) > NOTE_PREVIEW_MAX_PAGES) throw missing();
    const { rows: [row] } = await query(`SELECT p.jpeg_bytes FROM public.educator_note_preview_pages p
        JOIN public.educator_notes n ON n.id = p.note_id JOIN public.educator_accounts e ON e.id = n.educator_id
        JOIN public.educator_note_folders f ON f.id = n.folder_id
        JOIN public.educator_note_sources s ON s.note_id = n.id
        WHERE p.page_number <= s.preview_page_count AND p.note_id = $1 AND p.page_number = $2 AND ${owner ? "n.educator_id = $3 AND f.deleted_at IS NULL AND n.deleted_at IS NULL" : publicNoteEligibility}`,
    owner ? [id, Number(page), owner] : [id, Number(page)]);
    if (!row) throw missing();
    return row.jpeg_bytes;
}

export async function setNoteLike(client: PoolClient, id: string, viewer: string, liked: boolean) {
    // Serialize reactions per listing so the returned count includes this change.
    if (!(await client.query(`SELECT n.id ${publicNoteFrom} WHERE ${publicNoteEligibility} AND n.id = $1 FOR NO KEY UPDATE OF n`, [id])).rowCount) {
        throw missing();
    }
    if (liked) await client.query("INSERT INTO public.educator_note_likes (note_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, viewer]);
    else await client.query("DELETE FROM public.educator_note_likes WHERE note_id = $1 AND user_id = $2", [id, viewer]);
    const { rows: [row] } = await client.query<{ likeCount: number }>(
        'SELECT count(*)::int AS "likeCount" FROM public.educator_note_likes WHERE note_id = $1', [id]);
    return { liked, likeCount: row!.likeCount };
}
