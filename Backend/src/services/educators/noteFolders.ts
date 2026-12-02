import type { PoolClient } from "pg";
import {
    NOTE_FOLDER_MAX_PRICE_PAISE,
    NOTE_LISTING_LIMIT,
    NOTE_PREVIEW_MAX_PAGES,
    OTHER_NOTE_SUBJECT,
    noteFolderKey,
    type EducatorNoteFolder,
    type MarketplaceFolderListing,
    type MarketplaceNoteFilters,
    type NoteFormat,
    type PublicNoteFolder,
    type PublicNoteListing,
} from "../../../../shared/educatorNotes.js";
import { query } from "../../database/client.js";
import { EducatorError } from "./errors.js";
import { educatorDisplayName } from "./identity.js";
import { PUBLIC_EDUCATOR_ELIGIBILITY } from "./publicProfiles.js";

const missing = () => new EducatorError(404, "NOTE_FOLDER_NOT_FOUND", "We could not find that folder.");
const missingPublic = () => new EducatorError(404, "NOTE_FOLDER_NOT_FOUND", "This notes folder is unavailable or has been unlisted.");

type QueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const runQuery = (client?: PoolClient): QueryFn =>
    client ? (sql, params) => client.query(sql, params) : (sql, params) => query(sql, params);

const folderSelectFields = `
    f.id,
    f.folder_key AS key,
    f.name,
    f.description,
    f.is_listed AS listed,
    f.price_paise AS "pricePaise",
    f.status,
    f.revision,
    f.verified,
    f.verification_requested_at AS "verificationRequestedAt",
    f.verification_rejected_at AS "verificationRejectedAt",
    f.first_published_at AS "firstPublishedAt",
    f.updated_at AS "updatedAt",
    (SELECT count(*)::int FROM public.educator_note_folder_likes l WHERE l.folder_id = f.id) AS "likeCount",
    (SELECT count(*)::int FROM public.educator_note_folder_shares s WHERE s.folder_id = f.id) AS "shareCount"
`;

function iso(value: unknown): string | null {
    if (!value) return null;
    return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function mapEducatorFolder(row: Record<string, unknown>): EducatorNoteFolder {
    return {
        id: String(row.id),
        key: String(row.key),
        name: String(row.name),
        description: String(row.description ?? ""),
        listed: Boolean(row.listed),
        pricePaise: row.pricePaise === null || row.pricePaise === undefined ? null : Number(row.pricePaise),
        status: row.status === "published" ? "published" : "unlisted",
        revision: Number(row.revision ?? 1),
        verified: Boolean(row.verified),
        verificationRequestedAt: iso(row.verificationRequestedAt),
        verificationRejectedAt: iso(row.verificationRejectedAt),
        firstPublishedAt: iso(row.firstPublishedAt),
        updatedAt: iso(row.updatedAt) ?? new Date().toISOString(),
        likeCount: Number(row.likeCount ?? 0),
        shareCount: Number(row.shareCount ?? 0),
    };
}

function normalizeFolderName(value: unknown): string {
    const clean = typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/gu, " ") : "";
    if (clean.length < 2 || clean.length > 80) {
        throw new EducatorError(400, "NOTE_FOLDER_NAME_INVALID", "Enter a folder name between 2 and 80 characters.");
    }
    return clean;
}

function normalizeFolderDescription(value: unknown): string {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string") {
        throw new EducatorError(400, "NOTE_FOLDER_DESCRIPTION_INVALID", "Folder description must be text.");
    }
    const clean = value.normalize("NFC").trim();
    if (clean.length > 600) {
        throw new EducatorError(400, "NOTE_FOLDER_DESCRIPTION_INVALID", "Folder summary must be 600 characters or fewer.");
    }
    return clean;
}

function normalizeFolderPrice(value: unknown, required = false): number | null {
    if (value === undefined || value === null || value === "") {
        if (required) {
            throw new EducatorError(400, "NOTE_FOLDER_PRICE_INVALID", "Enter a folder listing price between ₹1 and ₹1,00,000.");
        }
        return null;
    }
    const num = typeof value === "number" ? value : Number(value);
    if (!Number.isInteger(num) || num < 100 || num > NOTE_FOLDER_MAX_PRICE_PAISE) {
        throw new EducatorError(400, "NOTE_FOLDER_PRICE_INVALID", "Enter a folder listing price between ₹1 and ₹1,00,000.");
    }
    return num;
}

function isUniqueViolation(err: unknown): boolean {
    return typeof err === "object" && err !== null && "code" in err && (err as { code?: unknown }).code === "23505";
}

function mapPgConstraint(err: unknown): never {
    if (isUniqueViolation(err)) {
        throw new EducatorError(409, "NOTE_FOLDER_EXISTS", "Another folder already uses this name.");
    }
    throw err;
}

export async function listNoteFolders(educatorId: string, client?: PoolClient): Promise<EducatorNoteFolder[]> {
    const db = runQuery(client);
    const { rows } = await db(
        `SELECT ${folderSelectFields}
         FROM public.educator_note_folders f
         WHERE f.educator_id = $1 AND f.deleted_at IS NULL
         ORDER BY lower(f.name), f.id`,
        [educatorId],
    );
    return rows.map(mapEducatorFolder);
}

export async function readFolderDetails(educatorId: string, folderId: string, client?: PoolClient): Promise<EducatorNoteFolder> {
    const db = runQuery(client);
    const { rows: [row] } = await db(
        `SELECT ${folderSelectFields}
         FROM public.educator_note_folders f
         WHERE f.educator_id = $1 AND f.id = $2 AND f.deleted_at IS NULL`,
        [educatorId, folderId],
    );
    if (!row) throw missing();
    return mapEducatorFolder(row);
}

export async function ensureNoteFolder(
    client: PoolClient,
    educatorId: string,
    subject: string,
): Promise<{ id: string; key: string; name: string }> {
    const clean = subject.normalize("NFC").trim().replace(/\s+/gu, " ") || OTHER_NOTE_SUBJECT;
    const key = noteFolderKey(clean);
    const { rows: [existing] } = await client.query(
        `SELECT id, folder_key AS key, name
         FROM public.educator_note_folders
         WHERE educator_id = $1 AND folder_key = $2 AND deleted_at IS NULL`,
        [educatorId, key],
    );
    if (existing) {
        return { id: String(existing.id), key: String(existing.key), name: String(existing.name) };
    }
    const { rows: [created] } = await client.query(
        `INSERT INTO public.educator_note_folders (educator_id, folder_key, name, is_listed, status)
         VALUES ($1, $2, $3, true, 'unlisted')
         ON CONFLICT (educator_id, folder_key) WHERE deleted_at IS NULL DO UPDATE
            SET name = excluded.name
         RETURNING id, folder_key AS key, name`,
        [educatorId, key, clean],
    );
    return { id: String(created.id), key: String(created.key), name: String(created.name) };
}

export async function createNoteFolder(
    client: PoolClient,
    educatorId: string,
    input: Record<string, unknown>,
): Promise<EducatorNoteFolder> {
    const name = normalizeFolderName(input.name);
    const description = normalizeFolderDescription(input.description);
    const pricePaise = normalizeFolderPrice(input.pricePaise, true);
    const key = noteFolderKey(name);

    const { rows: [dupe] } = await client.query(
        `SELECT 1 FROM public.educator_note_folders
         WHERE educator_id = $1 AND folder_key = $2 AND deleted_at IS NULL`,
        [educatorId, key],
    );
    if (dupe) {
        throw new EducatorError(409, "NOTE_FOLDER_EXISTS", "A folder with this name already exists.");
    }

    let createdId: string;
    try {
        const { rows: [created] } = await client.query(
            `INSERT INTO public.educator_note_folders (educator_id, folder_key, name, description, is_listed, price_paise, status)
             VALUES ($1, $2, $3, $4, false, $5, 'unlisted')
             RETURNING id`,
            [educatorId, key, name, description, pricePaise],
        );
        createdId = String(created.id);
    } catch (err) {
        mapPgConstraint(err);
    }
    return readFolderDetails(educatorId, createdId, client);
}

async function lockFolderRow(client: PoolClient, educatorId: string, folderId: string) {
    const { rows: [folder] } = await client.query(
        `SELECT id, folder_key AS key, name, description, is_listed, price_paise, status, revision, verified, verification_requested_at
         FROM public.educator_note_folders
         WHERE educator_id = $1 AND id = $2 AND deleted_at IS NULL
         FOR UPDATE`,
        [educatorId, folderId],
    );
    if (!folder) throw missing();
    return folder;
}

async function applyFolderContentAndPriceUpdate(
    client: PoolClient,
    educatorId: string,
    folderId: string,
    current: Record<string, unknown>,
    fields: { name?: string | undefined; description?: string | undefined; pricePaise?: number | null | undefined; listed?: boolean | undefined },
) {
    const nextName = fields.name !== undefined ? normalizeFolderName(fields.name) : String(current.name);
    const nextKey = noteFolderKey(nextName);
    const nextDescription = fields.description !== undefined ? normalizeFolderDescription(fields.description) : String(current.description ?? "");
    const nextPrice = fields.pricePaise !== undefined
        ? normalizeFolderPrice(fields.pricePaise, current.status === "published")
        : (current.price_paise === null || current.price_paise === undefined ? null : Number(current.price_paise));
    const nextListed = fields.listed !== undefined ? Boolean(fields.listed) : Boolean(current.is_listed);

    if (nextListed && current.is_listed === false && fields.listed === true) {
        // Explicit listing via Settings keeps existing bundle status rules intact.
    }

    const nameChanged = nextName !== String(current.name);
    const contentChanged = nameChanged || nextDescription !== String(current.description ?? "");

    if (nextKey !== String(current.key)) {
        const { rows: [dupe] } = await client.query(
            `SELECT 1 FROM public.educator_note_folders
             WHERE educator_id = $1 AND folder_key = $2 AND id <> $3 AND deleted_at IS NULL`,
            [educatorId, nextKey, folderId],
        );
        if (dupe) {
            throw new EducatorError(409, "NOTE_FOLDER_EXISTS", "Another folder already uses this name.");
        }
    }

    try {
        await client.query(
            `UPDATE public.educator_note_folders
             SET folder_key = $3,
                 name = $4,
                 description = $5,
                 price_paise = $6,
                 is_listed = $7,
                 verification_rejected_at = CASE WHEN $8::boolean THEN NULL ELSE verification_rejected_at END,
                 updated_at = now()
             WHERE educator_id = $1 AND id = $2`,
            [educatorId, folderId, nextKey, nextName, nextDescription, nextPrice, nextListed, contentChanged],
        );
    } catch (err) {
        mapPgConstraint(err);
    }

    if (nextKey !== String(current.key)) {
        await client.query(`UPDATE public.educator_accounts SET note_folder_order=array_replace(note_folder_order,$2,$3)
            WHERE id=$1`, [educatorId, current.key, nextKey]);
    }

    if (nameChanged) {
        await client.query(
            `UPDATE public.educator_notes
             SET subject = $3
             WHERE educator_id = $1 AND folder_id = $2 AND deleted_at IS NULL`,
            [educatorId, folderId, nextName],
        );
    }

    if (Boolean(current.is_listed) && !nextListed) {
        await client.query(
            `UPDATE public.educator_notes
             SET status = 'unlisted',
                 updated_at = now()
             WHERE educator_id = $1 AND folder_id = $2 AND deleted_at IS NULL AND status = 'published'`,
            [educatorId, folderId],
        );
    }
}

export async function updateNoteFolderDetails(
    client: PoolClient,
    educatorId: string,
    folderId: string,
    revision: number,
    input: Record<string, unknown>,
): Promise<EducatorNoteFolder> {
    const current = await lockFolderRow(client, educatorId, folderId);
    if (Number(current.revision) !== revision) {
        throw new EducatorError(409, "NOTE_FOLDER_STALE", "This folder changed in another tab. Refresh to continue.");
    }
    await applyFolderContentAndPriceUpdate(client, educatorId, folderId, current, {
        name: input.name !== undefined ? String(input.name) : undefined,
        description: input.description !== undefined ? String(input.description) : undefined,
        pricePaise: input.pricePaise !== undefined ? (input.pricePaise as number | null) : undefined,
    });
    return readFolderDetails(educatorId, folderId, client);
}

export async function deleteNoteFolder(
    client: PoolClient,
    educatorId: string,
    folderId: string,
    revision?: number,
): Promise<{ deleted: true; preservedForBuyers: boolean }> {
    const current = await lockFolderRow(client, educatorId, folderId);
    if (revision !== undefined && Number(current.revision) !== revision) {
        throw new EducatorError(409, "NOTE_FOLDER_STALE", "This folder changed in another tab. Refresh to continue.");
    }

    const { rows: folderNotes } = await client.query(
        `SELECT n.id,
                (EXISTS (SELECT 1 FROM public.educator_note_purchases p WHERE p.note_id = n.id)
                 OR EXISTS (SELECT 1 FROM public.educator_note_folder_purchase_items fpi WHERE fpi.note_id = n.id)) AS "hasPurchase"
         FROM public.educator_notes n
         WHERE n.educator_id = $1 AND n.folder_id = $2 AND n.deleted_at IS NULL
         FOR UPDATE`,
        [educatorId, folderId],
    );

    const purchasedNoteIds: string[] = [];
    const unpurchasedNoteIds: string[] = [];
    for (const row of folderNotes) {
        if (row.hasPurchase) purchasedNoteIds.push(String(row.id));
        else unpurchasedNoteIds.push(String(row.id));
    }

    if (purchasedNoteIds.length > 0) {
        await client.query(
            `UPDATE public.educator_notes
             SET deleted_at = now(),
                 status = 'unlisted',
                 verified = false,
                 verification_requested_at = NULL,
                 verification_rejected_at = NULL,
                 revision = revision + 1,
                 updated_at = now()
             WHERE educator_id = $1 AND id = ANY($2::uuid[])`,
            [educatorId, purchasedNoteIds],
        );
    }

    if (unpurchasedNoteIds.length > 0) {
        await client.query(
            `DELETE FROM public.educator_notes
             WHERE educator_id = $1 AND id = ANY($2::uuid[])`,
            [educatorId, unpurchasedNoteIds],
        );
    }

    const { rows: [folderRefs] } = await client.query(
        `SELECT (
            EXISTS (SELECT 1 FROM public.educator_note_folder_purchases fp WHERE fp.folder_id = $1)
            OR EXISTS (SELECT 1 FROM public.educator_note_purchases p WHERE p.folder_id = $1)
            OR EXISTS (SELECT 1 FROM public.educator_notes n WHERE n.folder_id = $1)
        ) AS "hasRefs"`,
        [folderId],
    );

    await client.query(`UPDATE public.educator_accounts SET note_folder_order=array_remove(note_folder_order,$2)
        WHERE id=$1`, [educatorId, current.key]);

    if (folderRefs?.hasRefs) {
        await client.query(
            `UPDATE public.educator_note_folders
             SET deleted_at = now(),
                 is_listed = false,
                 status = 'unlisted',
                 verified = false,
                 verification_requested_at = NULL,
                 verification_rejected_at = NULL,
                 revision = revision + 1,
                 updated_at = now()
             WHERE educator_id = $1 AND id = $2`,
            [educatorId, folderId],
        );
        return { deleted: true, preservedForBuyers: true };
    }

    await client.query(
        `DELETE FROM public.educator_note_folders
         WHERE educator_id = $1 AND id = $2`,
        [educatorId, folderId],
    );
    return { deleted: true, preservedForBuyers: false };
}

export async function changeNoteFolderStatus(
    client: PoolClient,
    educatorId: string,
    folderId: string,
    revision: number,
    action: unknown,
    rights: unknown,
): Promise<{ folder: EducatorNoteFolder | null; deleted?: boolean; preservedForBuyers?: boolean }> {
    const current = await lockFolderRow(client, educatorId, folderId);
    if (Number(current.revision) !== revision) {
        throw new EducatorError(409, "NOTE_FOLDER_STALE", "This folder changed in another tab. Refresh to continue.");
    }

    if (action === "discard") {
        const result = await deleteNoteFolder(client, educatorId, folderId);
        return { folder: null, deleted: true, preservedForBuyers: result.preservedForBuyers };
    }

    if (action === "submit") {
        normalizeFolderPrice(current.price_paise, true);
        const { rows: [verifiedNote] } = await client.query(
            `SELECT 1
             FROM public.educator_notes n
             JOIN public.educator_note_sources s ON s.note_id = n.id
             WHERE n.educator_id = $1 AND n.folder_id = $2 AND n.deleted_at IS NULL AND n.verified IS TRUE
             LIMIT 1`,
            [educatorId, folderId],
        );
        if (!verifiedNote) {
            throw new EducatorError(
                409,
                "NOTE_FOLDER_NOTES_REQUIRED",
                "Verify at least one note inside this folder before requesting folder verification.",
            );
        }
        if (current.verified) {
            return { folder: await readFolderDetails(educatorId, folderId, client) };
        }
        await client.query(
            `UPDATE public.educator_note_folders
             SET verification_requested_at = now(),
                 verification_rejected_at = NULL,
                 updated_at = now()
             WHERE educator_id = $1 AND id = $2`,
            [educatorId, folderId],
        );
        return { folder: await readFolderDetails(educatorId, folderId, client) };
    }

    if (action === "publish") {
        if (!current.verified) {
            throw new EducatorError(409, "NOTE_FOLDER_VERIFICATION_REQUIRED", "Orbix verification is required before publishing this folder.");
        }
        normalizeFolderPrice(current.price_paise, true);
        if (rights !== true) {
            throw new EducatorError(400, "NOTE_RIGHTS_REQUIRED", "Confirm you hold full rights to publish this folder bundle.");
        }
        const { rows: [publishableNote] } = await client.query(
            `SELECT 1
             FROM public.educator_notes n
             WHERE n.educator_id = $1 AND n.folder_id = $2 AND n.deleted_at IS NULL AND n.status = 'published' AND n.verified IS TRUE
             LIMIT 1`,
            [educatorId, folderId],
        );
        if (!publishableNote) {
            throw new EducatorError(
                409,
                "NOTE_FOLDER_NOTES_REQUIRED",
                "Publish at least one verified note inside this folder before publishing the folder bundle.",
            );
        }
        await client.query(
            `UPDATE public.educator_note_folders
             SET status = 'published',
                 is_listed = true,
                 first_published_at = coalesce(first_published_at, now()),
                 rights_confirmed_at = coalesce(rights_confirmed_at, now()),
                 updated_at = now()
             WHERE educator_id = $1 AND id = $2`,
            [educatorId, folderId],
        );
        return { folder: await readFolderDetails(educatorId, folderId, client) };
    }

    if (action === "unlist") {
        await client.query(
            `UPDATE public.educator_note_folders
             SET status = 'unlisted',
                 is_listed = false,
                 updated_at = now()
             WHERE educator_id = $1 AND id = $2`,
            [educatorId, folderId],
        );
        await client.query(
            `UPDATE public.educator_notes
             SET status = 'unlisted',
                 updated_at = now()
             WHERE educator_id = $1 AND folder_id = $2 AND deleted_at IS NULL AND status = 'published'`,
            [educatorId, folderId],
        );
        return { folder: await readFolderDetails(educatorId, folderId, client) };
    }

    throw new EducatorError(409, "NOTE_ACTION_UNAVAILABLE", "This action is unavailable for the current folder.");
}

export async function changeNoteFolder(
    client: PoolClient,
    educatorId: string,
    folderId: string,
    input: Record<string, unknown>,
) {
    if (input.action === "delete") {
        return deleteNoteFolder(client, educatorId, folderId);
    }
    const current = await lockFolderRow(client, educatorId, folderId);
    await applyFolderContentAndPriceUpdate(client, educatorId, folderId, current, {
        name: input.name !== undefined ? String(input.name) : undefined,
        description: input.description !== undefined ? String(input.description) : undefined,
        pricePaise: input.pricePaise !== undefined ? (input.pricePaise as number | null) : undefined,
        listed: typeof input.listed === "boolean" ? input.listed : undefined,
    });
    return readFolderDetails(educatorId, folderId, client);
}

export async function listMarketplaceFolders(filters: MarketplaceNoteFilters = {}): Promise<MarketplaceFolderListing[]> {
    const terms = (filters.q ?? "").toLowerCase().split(/\s+/u).filter(Boolean).slice(0, 10);
    const priceOrder = filters.sort === "price-asc" ? "f.price_paise ASC,"
        : filters.sort === "price-desc" ? "f.price_paise DESC," : "";
    const { rows } = await query(
        `SELECT f.id,
                f.folder_key AS key,
                f.name,
                f.description,
                ${educatorDisplayName} AS "creatorName",
                f.price_paise AS "pricePaise",
                products."noteCount", products."individualTotalPaise", products."coverNotes",
                (SELECT count(*)::int FROM public.educator_note_folder_likes l WHERE l.folder_id = f.id) AS "likeCount",
                (SELECT count(*)::int FROM public.educator_note_folder_shares s WHERE s.folder_id = f.id) AS "shareCount",
                f.updated_at AS "updatedAt"
         FROM public.educator_note_folders f
         JOIN public.educator_public_profiles p ON p.educator_id = f.educator_id
         JOIN public.educator_accounts e ON e.id = f.educator_id
         LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
         LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
         CROSS JOIN LATERAL (
             SELECT count(*)::int AS "noteCount", sum(products."pricePaise")::int AS "individualTotalPaise",
                    jsonb_agg(to_jsonb(products) - 'rank' - 'pricePaise' - 'matches' ORDER BY rank)
                        FILTER (WHERE rank <= 3) AS "coverNotes",
                    bool_or(products.matches) AS matches
             FROM (
                 SELECT n.id, n.title, n.subject, n.revision, n.price_paise AS "pricePaise",
                        least(coalesce(s.preview_page_count, 0), ${NOTE_PREVIEW_MAX_PAGES}) AS "previewPageCount",
                        row_number() OVER (ORDER BY n.first_published_at DESC NULLS LAST, n.id DESC) AS rank,
                        (($3::text = '' OR n.subject = $3)
                            AND ($4::text = '' OR n.course = $4)
                            AND ($5::text = '' OR s.format = $5)
                            AND NOT EXISTS (
                                SELECT 1 FROM unnest($2::text[]) AS search(term)
                                WHERE strpos(lower(concat_ws(' ', f.name, f.description, n.title, n.subject, n.course,
                                    n.description, ${educatorDisplayName}, e.username)), search.term) = 0
                            )) AS matches
                 FROM public.educator_notes n
                 JOIN public.educator_note_sources s ON s.note_id = n.id
                 WHERE n.folder_id = f.id AND n.deleted_at IS NULL AND n.status = 'published' AND n.verified IS TRUE
             ) products
         ) products
         WHERE ${PUBLIC_EDUCATOR_ELIGIBILITY}
           AND f.deleted_at IS NULL
           AND f.is_listed IS TRUE
           AND f.status = 'published'
           AND f.verified IS TRUE
           AND f.price_paise IS NOT NULL
           AND products.matches
           AND ($6::integer IS NULL OR f.price_paise >= $6)
           AND ($7::integer IS NULL OR f.price_paise <= $7)
         ORDER BY ${priceOrder} f.first_published_at DESC NULLS LAST, f.updated_at DESC, f.id DESC
         LIMIT $1`,
        [NOTE_LISTING_LIMIT, terms, filters.subject ?? "", filters.course ?? "", filters.format ?? "",
            filters.minPrice ?? null, filters.maxPrice ?? null],
    );
    return rows.map((row) => ({
        id: String(row.id),
        key: String(row.key),
        name: String(row.name),
        description: String(row.description ?? ""),
        creatorName: String(row.creatorName ?? ""),
        pricePaise: Number(row.pricePaise),
        noteCount: Number(row.noteCount ?? 0),
        individualTotalPaise: Number(row.individualTotalPaise),
        coverNotes: row.coverNotes ?? [],
        likeCount: Number(row.likeCount ?? 0),
        shareCount: Number(row.shareCount ?? 0),
        updatedAt: iso(row.updatedAt) ?? new Date().toISOString(),
    }));
}

export async function publicNoteFolder(folderId: string, viewer: string | null): Promise<PublicNoteFolder> {
    const { rows: [folder] } = await query(
        `SELECT f.id,
                f.educator_id AS "educatorId",
                f.folder_key AS key,
                f.name,
                f.description,
                f.price_paise AS "pricePaise",
                f.status,
                f.verified,
                f.is_listed AS listed,
                p.public_id AS "creatorPublicId",
                ${educatorDisplayName} AS "creatorName",
                v.verified_at IS NOT NULL AS "creatorVerified",
                (SELECT count(*)::int FROM public.educator_note_folder_likes l WHERE l.folder_id = f.id) AS "likeCount",
                (SELECT count(*)::int FROM public.educator_note_folder_shares s WHERE s.folder_id = f.id) AS "shareCount",
                ${viewer
                    ? `EXISTS (SELECT 1 FROM public.educator_note_folder_likes l WHERE l.folder_id = f.id AND l.user_id = $2)`
                    : "false"} AS liked,
                ${viewer
                    ? `EXISTS (SELECT 1 FROM public.educator_note_folder_purchases fp WHERE fp.folder_id = f.id AND fp.buyer_id = $2 AND fp.captured_at IS NOT NULL AND fp.refunded_at IS NULL)`
                    : "false"} AS purchased
         FROM public.educator_note_folders f
         JOIN public.educator_public_profiles p ON p.educator_id = f.educator_id
         JOIN public.educator_accounts e ON e.id = f.educator_id
         LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
         LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
         WHERE ${PUBLIC_EDUCATOR_ELIGIBILITY}
           AND f.id = $1
           AND f.deleted_at IS NULL
           AND f.is_listed IS TRUE`,
        viewer ? [folderId, viewer] : [folderId],
    );
    if (!folder) throw missingPublic();

    const { rows: noteRows } = await query(
        `SELECT n.id,
                n.title,
                n.subject,
                n.course,
                n.revision,
                count(*) OVER ()::int AS "noteCount",
                sum(n.price_paise) OVER ()::int AS "individualTotalPaise",
                n.price_paise AS "pricePaise",
                least(coalesce(s.preview_page_count, 0), ${NOTE_PREVIEW_MAX_PAGES}) AS "previewPageCount",
                ${educatorDisplayName} AS "creatorName",
                n.folder_id AS "folderId",
                s.format,
                s.page_count AS "pageCount"
         FROM public.educator_notes n
         JOIN public.educator_note_sources s ON s.note_id = n.id
         JOIN public.educator_accounts e ON e.id = n.educator_id
         LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
         LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
         WHERE n.folder_id = $1
           AND n.deleted_at IS NULL
           AND n.status = 'published'
           AND n.verified IS TRUE
         ORDER BY n.first_published_at DESC NULLS LAST, n.updated_at DESC, n.id DESC
         LIMIT $2`,
        [folderId, NOTE_LISTING_LIMIT],
    );

    const notes: PublicNoteListing[] = noteRows.map((row) => ({
        id: String(row.id),
        title: String(row.title),
        revision: Number(row.revision),
        subject: String(row.subject),
        course: String(row.course ?? ""),
        creatorName: String(row.creatorName ?? ""),
        pricePaise: Number(row.pricePaise),
        previewPageCount: Number(row.previewPageCount ?? 0),
        format: row.format as NoteFormat,
        folderId: String(row.folderId),
        pageCount: row.pageCount == null ? null : Number(row.pageCount),
    }));

    let ownedNoteIds: string[] = [];
    if (viewer && notes.length > 0) {
        const noteIds = notes.map((item) => item.id);
        const { rows: ownedRows } = await query(
            `SELECT DISTINCT note_id AS "noteId"
             FROM (
                 SELECT p.note_id
                 FROM public.educator_note_purchases p
                 WHERE p.buyer_id = $1 AND p.note_id = ANY($2::uuid[])
                   AND p.captured_at IS NOT NULL AND p.refunded_at IS NULL
                 UNION ALL
                 SELECT fpi.note_id
                 FROM public.educator_note_folder_purchases fp
                 JOIN public.educator_note_folder_purchase_items fpi ON fpi.folder_purchase_id = fp.id
                 WHERE fp.buyer_id = $1 AND fpi.note_id = ANY($2::uuid[])
                   AND fp.captured_at IS NOT NULL AND fp.refunded_at IS NULL
             ) owned`,
            [viewer, noteIds],
        );
        ownedNoteIds = ownedRows.map((row) => String(row.noteId));
    }

    const pricePaise = folder.pricePaise === null || folder.pricePaise === undefined ? null : Number(folder.pricePaise);
    const bundleAvailable = folder.status === "published" && Boolean(folder.verified) && Boolean(folder.listed) && pricePaise !== null && notes.length > 0;

    return {
        id: String(folder.id),
        name: String(folder.name),
        description: String(folder.description ?? ""),
        creatorName: String(folder.creatorName ?? ""),
        creatorPublicId: folder.creatorPublicId ? String(folder.creatorPublicId) : null,
        creatorVerified: Boolean(folder.creatorVerified),
        pricePaise,
        bundleAvailable,
        purchased: Boolean(folder.purchased),
        ownedNoteIds,
        likeCount: Number(folder.likeCount ?? 0),
        liked: Boolean(folder.liked),
        shareCount: Number(folder.shareCount ?? 0),
        noteCount: Number(noteRows[0]?.noteCount ?? 0),
        individualTotalPaise: Number(noteRows[0]?.individualTotalPaise ?? 0),
        notes,
    };
}

async function assertPublicFolderExists(client: PoolClient, folderId: string) {
    const { rows: [ok] } = await client.query(
        `SELECT 1
         FROM public.educator_note_folders f
         JOIN public.educator_public_profiles p ON p.educator_id = f.educator_id
         JOIN public.educator_accounts e ON e.id = f.educator_id
         WHERE ${PUBLIC_EDUCATOR_ELIGIBILITY}
           AND f.id = $1
           AND f.deleted_at IS NULL
           AND f.is_listed IS TRUE`,
        [folderId],
    );
    if (!ok) throw missingPublic();
}

export async function setNoteFolderLike(client: PoolClient, folderId: string, viewer: string, liked: boolean) {
    await assertPublicFolderExists(client, folderId);
    if (liked) {
        await client.query(
            `INSERT INTO public.educator_note_folder_likes (folder_id, user_id)
             VALUES ($1, $2)
             ON CONFLICT (folder_id, user_id) DO NOTHING`,
            [folderId, viewer],
        );
    } else {
        await client.query(
            `DELETE FROM public.educator_note_folder_likes
             WHERE folder_id = $1 AND user_id = $2`,
            [folderId, viewer],
        );
    }
    const { rows: [counts] } = await client.query(
        `SELECT (SELECT count(*)::int FROM public.educator_note_folder_likes WHERE folder_id = $1) AS "likeCount"`,
        [folderId],
    );
    return { likeCount: Number(counts?.likeCount ?? 0), liked };
}

export async function recordNoteFolderShare(client: PoolClient, folderId: string, requestId: string) {
    await assertPublicFolderExists(client, folderId);
    await client.query(
        `INSERT INTO public.educator_note_folder_shares (folder_id, request_id)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [folderId, requestId],
    );
    const { rows: [counts] } = await client.query(
        `SELECT (SELECT count(*)::int FROM public.educator_note_folder_shares WHERE folder_id = $1) AS "shareCount"`,
        [folderId],
    );
    return { shareCount: Number(counts?.shareCount ?? 0) };
}
