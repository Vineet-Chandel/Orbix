import type { PoolClient } from "pg";
import { query } from "../../database/client.js";
import { NOTE_DESCRIPTION_MIN_LENGTH, NOTE_DESCRIPTION_MAX_LENGTH, NOTE_LISTING_LIMIT, NOTE_MAX_PRICE_PAISE, NOTE_MIN_PRICE_PAISE, NOTE_PREVIEW_MAX_PAGES, OTHER_NOTE_SUBJECT, noteFolderKey, noteFolderSorts, type EducatorNote, type NoteCataloguePreferences, type NoteDetails, type NoteFormat } from "../../../../shared/educatorNotes.js";
import { uuidPattern } from "./credentials.js";
import { ensureNoteFolder } from "./noteFolders.js";
import { EducatorError } from "./errors.js";

const storageLimit = 250 * 1024 * 1024;
const noteColumns = `n.id, n.folder_id AS "folderId", n.title, n.subject, n.course, n.description, n.sample, n.price_paise AS "pricePaise",
    n.revision, n.status, n.verified, n.verification_requested_at AS "verificationRequestedAt",
    n.verification_rejected_at AS "verificationRejectedAt", n.first_published_at AS "firstPublishedAt", n.updated_at AS "updatedAt",
    CASE WHEN n.status = 'published' THEN n.rights_confirmed_at END AS "publishedAt",
    s.format, s.page_count AS "pageCount", s.byte_size AS "fileSize", least(coalesce(s.preview_page_count, 0), ${NOTE_PREVIEW_MAX_PAGES}) AS "previewPageCount"`;
const noteFrom = "FROM public.educator_notes n JOIN public.educator_note_folders f ON f.id=n.folder_id AND f.deleted_at IS NULL AND n.deleted_at IS NULL LEFT JOIN public.educator_note_sources s ON s.note_id = n.id";
const noteMissing = () => new EducatorError(404, "NOTE_NOT_FOUND", "This note listing is unavailable.");

export function noteId(value: unknown): string {
    if (typeof value !== "string" || !uuidPattern.test(value)) throw noteMissing();
    return value;
}

export function noteRevision(value: unknown): number {
    if (typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2_147_483_647) return value;
    throw new EducatorError(400, "NOTE_REVISION", "Reload this listing before saving.");
}

export function readNoteDetails(raw: Partial<Record<keyof NoteDetails, unknown>> | null | undefined): NoteDetails {
    function field(value: unknown, label: string, min: number, max: number) {
        const clean = typeof value === "string" ? value.trim() : "";
        const length = [...clean].length;
        if (typeof value !== "string" || length < min || length > max ||
            /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(clean) || /[\uD800-\uDFFF]/u.test(clean)) {
            throw new EducatorError(400, "NOTE_DETAILS", min === 0
                ? `${label} must be at most ${max} characters and use valid text.`
                : `${label} must be ${min} to ${max} characters and use valid text.`);
        }
        return clean;
    }
    const pricePaise = raw?.pricePaise;
    if (typeof pricePaise !== "number" || !Number.isInteger(pricePaise)
        || pricePaise < NOTE_MIN_PRICE_PAISE || pricePaise > NOTE_MAX_PRICE_PAISE) {
        throw new EducatorError(400, "NOTE_PRICE", "Enter a price from ₹1 to ₹10,000.");
    }
    return {
        title: field(raw?.title, "Title", 3, 120),
        subject: field(raw?.subject, "Subject", 0, 80) || OTHER_NOTE_SUBJECT,
        course: field(raw?.course === undefined ? "" : raw.course, "Course", 0, 120),
        description: field(raw?.description, "Description", NOTE_DESCRIPTION_MIN_LENGTH, NOTE_DESCRIPTION_MAX_LENGTH),
        sample: field(raw?.sample, "Sample excerpt", 0, 1200),
        pricePaise,
    };
}

export async function listNotes(owner: string): Promise<EducatorNote[]> {
    const { rows } = await query(`SELECT ${noteColumns} ${noteFrom}
        WHERE n.educator_id = $1 ORDER BY n.updated_at DESC, n.id LIMIT $2`, [owner, NOTE_LISTING_LIMIT]);
    return rows;
}

export async function readNote(owner: string, id: string): Promise<EducatorNote> {
    const { rows: [note] } = await query(`SELECT ${noteColumns} ${noteFrom}
        WHERE n.educator_id = $1 AND n.id = $2`, [owner, id]);
    if (!note) throw noteMissing();
    return note;
}

export async function readNoteCatalogue(owner: string): Promise<NoteCataloguePreferences | undefined> {
    const { rows } = await query(`SELECT note_folder_sort AS sort, note_folder_order AS "folderOrder"
        FROM public.educator_accounts WHERE id = $1`, [owner]);
    return rows[0];
}

export async function saveNoteCatalogue(client: PoolClient, owner: string, requestedSort: unknown, requestedOrder: unknown) {
    const sort = noteFolderSorts.find(mode => mode === requestedSort);
    if (!sort || (sort === "manual" && (!Array.isArray(requestedOrder) || requestedOrder.length > NOTE_LISTING_LIMIT + 1 ||
        requestedOrder.some(value => typeof value !== "string" || value.length > 512)))) {
        throw new EducatorError(400, "NOTE_FOLDER_ORDER_INVALID", "Choose a valid folder sort and order.");
    }
    let order: string[] | null = null;
    if (sort === "manual") {
        const { rows } = await client.query<{ folder_key: string }>("SELECT folder_key FROM public.educator_note_folders WHERE educator_id=$1 AND deleted_at IS NULL", [owner]);
        const current = new Set(rows.map(row => row.folder_key));
        order = [...new Set((requestedOrder as string[]).map(noteFolderKey))];
        if (order.length !== (requestedOrder as string[]).length || order.length !== current.size || order.some(key => !current.has(key))) {
            throw new EducatorError(409, "NOTE_FOLDERS_CHANGED", "Your subject folders changed. Refresh the catalogue and try again.");
        }
    }
    const { rows } = await client.query<NoteCataloguePreferences>(`UPDATE public.educator_accounts
        SET note_folder_sort = $2, note_folder_order = coalesce($3::text[], note_folder_order)
        WHERE id = $1 RETURNING note_folder_sort AS sort, note_folder_order AS "folderOrder"`, [owner, sort, order]);
    return rows[0];
}

async function findNote(client: PoolClient, owner: string, id: string, lock = false): Promise<EducatorNote | undefined> {
    return (await client.query<EducatorNote>(`SELECT ${noteColumns} ${noteFrom}
        WHERE n.educator_id = $1 AND n.id = $2 ${lock ? "FOR UPDATE OF n" : ""}`, [owner, id])).rows[0];
}

async function currentNote(client: PoolClient, owner: string, id: string, revision: number) {
    const listing = await findNote(client, owner, id, true);
    if (!listing) throw noteMissing();
    if (listing.revision !== revision) throw new EducatorError(409, "NOTE_CHANGED", "This listing changed. Refresh your notes and try again.");
    return listing;
}

export async function lockNoteOwner(client: PoolClient, owner: string, sessionHash: string) {
    const account = await client.query(`SELECT id FROM public.educator_accounts
        WHERE id = $1 AND status = 'active' AND deactivated_at IS NULL FOR UPDATE`, [owner]);
    const session = await client.query(`SELECT 1 FROM public.educator_sessions
        WHERE educator_id = $1 AND token_hash = $2 AND expires_at > clock_timestamp()`, [owner, sessionHash]);
    if (!account.rowCount || !session.rowCount) {
        throw new EducatorError(401, "EDUCATOR_SESSION_REQUIRED", "Sign in to your educator account to continue.");
    }
}

function detailValues(details: NoteDetails) {
    return [details.title, details.subject, details.description, details.sample, details.pricePaise, details.course];
}

export async function createNote(client: PoolClient, owner: string, id: string, details: NoteDetails) {
    const existing = await findNote(client, owner, id);
    if (existing) return existing;
    const { rows: [usage] } = await client.query<{ listings: number }>(
        `SELECT count(*)::int AS listings FROM public.educator_notes n JOIN public.educator_note_folders f ON f.id=n.folder_id
        WHERE n.educator_id=$1 AND f.deleted_at IS NULL AND n.deleted_at IS NULL`, [owner]);
    if (usage!.listings >= NOTE_LISTING_LIMIT) {
        throw new EducatorError(409, "NOTE_LIMIT", "Your workspace has reached its 100-listing limit.");
    }
    const { id: folderId } = await ensureNoteFolder(client, owner, details.subject);
    await client.query(`INSERT INTO public.educator_notes (educator_id, id, title, subject, description, sample, price_paise, course, folder_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING`, [owner, id, ...detailValues(details), folderId]);
    const listing = await findNote(client, owner, id);
    if (!listing) throw noteMissing();
    return listing;
}

export async function updateNote(client: PoolClient, owner: string, id: string, revision: number, details: NoteDetails) {
    const note = await currentNote(client, owner, id, revision);
    const folderId = noteFolderKey(note.subject) === noteFolderKey(details.subject)
        ? note.folderId : (await ensureNoteFolder(client, owner, details.subject)).id;
    await client.query(`UPDATE public.educator_notes SET title=$3, subject=$4, description=$5, sample=$6, price_paise=$7, course=$8, folder_id=$9,
        revision=revision+1, updated_at=now() WHERE educator_id=$1 AND id=$2`, [owner, id, ...detailValues(details), folderId]);
    return findNote(client, owner, id);
}

export async function checkSourceUpload(owner: string, id: string, revision: number) {
    const { rows: [listing] } = await query(`SELECT n.revision
        FROM public.educator_notes n JOIN public.educator_note_folders f ON f.id=n.folder_id
        WHERE n.educator_id=$1 AND n.id=$2 AND f.deleted_at IS NULL AND n.deleted_at IS NULL`, [owner, id]);
    if (!listing) throw noteMissing();
    if (listing.revision !== revision) throw new EducatorError(409, "NOTE_CHANGED", "This listing changed. Refresh your notes and try again.");
}

export async function readNoteSource(owner: string, id: string): Promise<{ format: NoteFormat; bytes: Buffer }> {
    const { rows: [source] } = await query(`SELECT s.format, s.source_bytes AS bytes
        FROM public.educator_note_sources s JOIN public.educator_notes n ON n.id = s.note_id
        JOIN public.educator_note_folders f ON f.id=n.folder_id
        WHERE n.educator_id=$1 AND n.id=$2 AND f.deleted_at IS NULL AND n.deleted_at IS NULL`, [owner, id]);
    if (!source) throw noteMissing();
    return source;
}

export async function storeNoteSource(client: PoolClient, owner: string, id: string, revision: number, source: Buffer, format: NoteFormat, pages: Buffer[], pageCount: number) {
    await currentNote(client, owner, id, revision);
    const { rows: [usage] } = await client.query<{ bytes: number }>(
        `SELECT coalesce(sum(s.byte_size), 0)::int AS bytes FROM public.educator_note_sources s
        JOIN public.educator_notes n ON n.id = s.note_id WHERE n.educator_id = $1 AND n.id <> $2`, [owner, id]);
    if (usage!.bytes + source.length > storageLimit) {
        throw new EducatorError(409, "NOTE_STORAGE_LIMIT", "Your workspace has reached its 250 MB notes storage limit.");
    }
    // The upload handler validates, scans, counts and renders these exact bytes before calling this function.
    await client.query(`INSERT INTO public.educator_note_sources
        (note_id, format, byte_size, source_bytes, page_count, review_source_sha256)
        VALUES ($1, $2, $3, $4, $5, sha256($4::bytea)) ON CONFLICT (note_id) DO UPDATE
        SET format = excluded.format, byte_size = excluded.byte_size, source_bytes = excluded.source_bytes,
            page_count = excluded.page_count, review_source_sha256 = excluded.review_source_sha256, scanned_at = now()`,
    [id, format, source.length, source, pageCount]);
    await replaceNotePreview(client, id, pages);
    // The source trigger may already have advanced the locked note's revision.
    await client.query(`UPDATE public.educator_notes SET status = 'unlisted', verified = false,
        verification_requested_at = NULL, verification_rejected_at = NULL,
        revision = greatest(revision, $3::integer + 1), updated_at = now() WHERE educator_id = $1 AND id = $2`, [owner, id, revision]);
    return findNote(client, owner, id);
}

// Call with the listing row locked in the same transaction.
export async function replaceNotePreview(client: PoolClient, id: string, pages: Buffer[]) {
    await client.query("DELETE FROM public.educator_note_preview_pages WHERE note_id = $1", [id]);
    if (pages.length) await client.query(`INSERT INTO public.educator_note_preview_pages (note_id, page_number, jpeg_bytes)
        SELECT $1, page_number::smallint, jpeg FROM unnest($2::bytea[]) WITH ORDINALITY AS p(jpeg, page_number)`, [id, pages]);
    await client.query("UPDATE public.educator_note_sources SET preview_page_count = $2 WHERE note_id = $1", [id, pages.length]);
}

export async function restoreMissingNotePreview(client: PoolClient, owner: string, id: string, revision: number, pages: Buffer[]) {
    const listing = await currentNote(client, owner, id, revision);
    if (listing.previewPageCount > 0) return listing;
    await replaceNotePreview(client, id, pages);
    return { ...listing, previewPageCount: pages.length };
}

function sampleRequired() {
    return new EducatorError(400, "NOTE_SAMPLE_REQUIRED", "Upload a PDF with preview pages or add a sample excerpt of at least 30 characters.");
}

function hasBuyerSample(sample: string, previewPageCount: number) {
    return previewPageCount > 0 || [...sample].length >= 30;
}

export async function changeNoteStatus(client: PoolClient, owner: string, id: string, revision: number, action: unknown, rights: unknown) {
    const listing = await currentNote(client, owner, id, revision);
    if (action === "discard") {
        // Checkout shares the note lock. Keep the original for existing note or folder orders.
        const purchases = await client.query(
            `SELECT 1 FROM public.educator_note_purchases WHERE note_id = $1
             UNION ALL
             SELECT 1 FROM public.educator_note_folder_purchase_items WHERE note_id = $1
             LIMIT 1`,
            [id],
        );
        if (purchases.rowCount) {
            await client.query(`UPDATE public.educator_notes SET deleted_at=now(), status='unlisted', verified=false,
                verification_requested_at=NULL, verification_rejected_at=NULL, revision=revision+1, updated_at=now()
                WHERE educator_id=$1 AND id=$2`, [owner, id]);
        } else {
            await client.query("DELETE FROM public.educator_notes WHERE educator_id = $1 AND id = $2", [owner, id]);
        }
        return null;
    }
    if (action === "request-verification" && listing.status === "unlisted") {
        if (listing.verified || listing.verificationRequestedAt) return listing;
        if (!listing.format) throw new EducatorError(409, "NOTE_SOURCE_REQUIRED", "Upload a document before requesting verification.");
        if (!hasBuyerSample(listing.sample, listing.previewPageCount)) throw sampleRequired();
        await client.query(`UPDATE public.educator_notes SET verification_requested_at=now(), verification_rejected_at=NULL
            WHERE educator_id=$1 AND id=$2`, [owner, id]);
    } else if (action === "publish" && listing.status !== "published") {
        if (!listing.verified) throw new EducatorError(409, "NOTE_VERIFICATION_REQUIRED", "Orbix must verify this note before you can publish it.");
        if (!listing.format) throw new EducatorError(409, "NOTE_SOURCE_REQUIRED", "Upload a document before publishing.");
        if (!hasBuyerSample(listing.sample, listing.previewPageCount)) throw sampleRequired();
        if (rights !== true) throw new EducatorError(400, "NOTE_RIGHTS_REQUIRED", "Confirm that you have permission to sell the entire document.");
        await client.query(`UPDATE public.educator_notes SET status='published',
            first_published_at=coalesce(first_published_at, now()), rights_confirmed_at=now(),
            revision=revision+1, updated_at=now() WHERE educator_id=$1 AND id=$2`, [owner, id]);
    } else if (action === "unlist" && listing.status === "published") {
        await client.query(`UPDATE public.educator_notes SET status='unlisted', revision=revision+1,
            updated_at=now() WHERE educator_id=$1 AND id=$2`, [owner, id]);
    } else {
        throw new EducatorError(409, "NOTE_ACTION_UNAVAILABLE", "This action is unavailable for the current listing.");
    }
    return findNote(client, owner, id);
}
