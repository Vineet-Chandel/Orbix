import type { PoolClient } from "pg";
import { query } from "../../database/client.js";
import { NOTE_LISTING_LIMIT, OTHER_NOTE_SUBJECT, noteFolderKey, type EducatorNoteFolder, type PublicNoteFolder } from "../../../../shared/educatorNotes.js";
import { EducatorError } from "./errors.js";
import { publicNoteFields, publicNoteFrom, publicNoteEligibility } from "./noteMarketplace.js";

const missing = () => new EducatorError(404, "NOTE_FOLDER_NOT_FOUND", "This notes folder is unavailable.");
const folderFields = `f.id, f.folder_key AS key, f.name, f.description, f.is_listed AS listed, f.share_count AS "shareCount",
    (SELECT count(*)::int FROM public.educator_note_folder_likes WHERE folder_id=f.id) AS "likeCount"`;
const publicFolderEligibility = `f.deleted_at IS NULL AND f.is_listed AND e.status='active'
    AND e.deactivated_at IS NULL AND e.email_verified_at IS NOT NULL`;

export async function listNoteFolders(owner: string): Promise<EducatorNoteFolder[]> {
    return (await query(`SELECT ${folderFields} FROM public.educator_note_folders f
        WHERE f.educator_id=$1 AND f.deleted_at IS NULL`, [owner])).rows;
}

export async function ensureNoteFolder(client: PoolClient, owner: string, subject: string): Promise<string> {
    const key = noteFolderKey(subject);
    const name = subject.normalize("NFC").trim().replace(/\s+/gu, " ") || OTHER_NOTE_SUBJECT;
    const params = [owner, key];
    const existing = await client.query<{ id: string }>(`SELECT id FROM public.educator_note_folders
        WHERE educator_id=$1 AND folder_key=$2 AND deleted_at IS NULL`, params);
    if (existing.rows[0]) return existing.rows[0].id;
    const limit = await client.query<{ count: number }>("SELECT count(*)::int FROM public.educator_note_folders WHERE educator_id=$1 AND deleted_at IS NULL", [owner]);
    if (limit.rows[0]!.count >= NOTE_LISTING_LIMIT + 1) {
        throw new EducatorError(409, "NOTE_FOLDER_LIMIT", "Your workspace has reached its folder limit. Use an existing folder.");
    }
    return (await client.query<{ id: string }>(`INSERT INTO public.educator_note_folders(educator_id, folder_key, name)
        VALUES ($1,$2,$3) RETURNING id`, [...params, name])).rows[0]!.id;
}

export async function changeNoteFolder(client: PoolClient, owner: string, id: string, input: Record<string, unknown>) {
    const current = (await client.query<EducatorNoteFolder>(`SELECT id, folder_key AS key, name, description, is_listed AS listed
        FROM public.educator_note_folders WHERE educator_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE`, [owner, id])).rows[0];
    if (!current) throw missing();
    if (input.action === "delete") {
        await client.query("UPDATE public.educator_note_folders SET deleted_at=now() WHERE id=$1", [id]);
        // Keep originals for captured payments and orders still awaiting capture.
        await client.query(`DELETE FROM public.educator_notes n WHERE n.folder_id=$1
            AND NOT EXISTS (SELECT 1 FROM public.educator_note_purchases p WHERE p.note_id=n.id)`, [id]);
        await client.query(`UPDATE public.educator_notes SET status='unlisted',
            verification_requested_at=CASE WHEN verified THEN verification_requested_at ELSE NULL END,
            revision=revision+1, updated_at=now() WHERE folder_id=$1`, [id]);
        await client.query("UPDATE public.educator_accounts SET note_folder_order=array_remove(note_folder_order,$2) WHERE id=$1", [owner, current.key]);
        return;
    }
    if (input.action !== "save" || typeof input.name !== "string" || typeof input.description !== "string" || typeof input.listed !== "boolean") {
        throw new EducatorError(400, "NOTE_FOLDER_SETTINGS", "Enter a valid folder name, description, and visibility.");
    }
    const name = input.name.normalize("NFC").trim().replace(/\s+/gu, " ");
    const description = input.description.trim();
    if (!name || [...name].length > 80 || [...description].length > 300 ||
        /\x00|[\uD800-\uDFFF]/u.test(name + description)) {
        throw new EducatorError(400, "NOTE_FOLDER_SETTINGS", "Use 1–80 characters for the name and up to 300 for the description.");
    }
    const key = noteFolderKey(name);
    if (key !== current.key && (await client.query(`SELECT 1 FROM public.educator_note_folders
        WHERE educator_id=$1 AND folder_key=$2 AND deleted_at IS NULL`, [owner, key])).rowCount) {
        throw new EducatorError(409, "NOTE_FOLDER_DUPLICATE", "A folder with that name already exists.");
    }
    await client.query(`UPDATE public.educator_note_folders SET name=$2, folder_key=$3, description=$4, is_listed=$5
        WHERE id=$1`, [id, name, key, description, input.listed]);
    if (key !== current.key) {
        await client.query("UPDATE public.educator_accounts SET note_folder_order=array_replace(note_folder_order,$2,$3) WHERE id=$1", [owner, current.key, key]);
    }
}

export async function publicNoteFolder(id: string, viewer: string | null): Promise<PublicNoteFolder> {
    const { rows: [folder] } = await query(`SELECT f.id, f.name, f.description, e.username AS "creatorName",
        f.share_count AS "shareCount",
        (SELECT count(*)::int FROM public.educator_note_folder_likes WHERE folder_id=f.id) AS "likeCount",
        EXISTS (SELECT 1 FROM public.educator_note_folder_likes WHERE folder_id=f.id AND user_id=$2) AS liked,
        coalesce((SELECT json_agg(listing) FROM (
            SELECT ${publicNoteFields} ${publicNoteFrom} WHERE ${publicNoteEligibility} AND n.folder_id=$1
            ORDER BY n.first_published_at DESC, n.id LIMIT ${NOTE_LISTING_LIMIT}
        ) listing), '[]'::json) AS notes
        FROM public.educator_note_folders f JOIN public.educator_accounts e ON e.id=f.educator_id
        WHERE f.id=$1 AND ${publicFolderEligibility}`, [id, viewer]);
    if (!folder) throw missing();
    return folder;
}

export async function setNoteFolderLike(client: PoolClient, id: string, viewer: string, liked: boolean) {
    if (!(await client.query(`SELECT f.id FROM public.educator_note_folders f
        JOIN public.educator_accounts e ON e.id=f.educator_id WHERE f.id=$1 AND ${publicFolderEligibility}
        FOR NO KEY UPDATE OF f`, [id])).rowCount) throw missing();
    if (liked) await client.query("INSERT INTO public.educator_note_folder_likes(folder_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [id, viewer]);
    else await client.query("DELETE FROM public.educator_note_folder_likes WHERE folder_id=$1 AND user_id=$2", [id, viewer]);
    const { rows: [count] } = await client.query<{ likeCount: number }>(
        'SELECT count(*)::int AS "likeCount" FROM public.educator_note_folder_likes WHERE folder_id=$1', [id]);
    return { liked, likeCount: count!.likeCount };
}

export async function recordNoteFolderShare(client: PoolClient, id: string, requestId: string) {
    const { rows: [folder] } = await client.query<{ shareCount: number }>(`SELECT f.share_count AS "shareCount"
        FROM public.educator_note_folders f JOIN public.educator_accounts e ON e.id=f.educator_id
        WHERE f.id=$1 AND ${publicFolderEligibility} FOR NO KEY UPDATE OF f`, [id]);
    if (!folder) throw missing();
    if (!(await client.query("INSERT INTO public.educator_note_folder_shares(folder_id,request_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [id, requestId])).rowCount) return folder;
    return (await client.query<{ shareCount: number }>(`UPDATE public.educator_note_folders SET share_count=share_count+1
        WHERE id=$1 RETURNING share_count AS "shareCount"`, [id])).rows[0]!;
}
