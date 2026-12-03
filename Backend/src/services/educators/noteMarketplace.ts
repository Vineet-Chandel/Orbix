import type { PoolClient } from "pg";
import {
    NOTE_LISTING_LIMIT,
    NOTE_PREVIEW_MAX_PAGES,
    type MarketplaceNoteFilters,
    type MarketplaceNotesPage,
    type MarketplaceCreatorProfile,
    type MarketplaceCreatorStorefront,
    type PublicCreatorCatalogue,
    type PublicNote,
    type PublicNoteListing,
} from "../../../../shared/educatorNotes.js";
import { EDUCATOR_PUBLIC_ID } from "../../../../shared/educatorWorkspace.js";
import { query } from "../../database/client.js";
import { educatorDisplayName } from "./identity.js";
import { EducatorError } from "./errors.js";
import { PUBLIC_EDUCATOR_ELIGIBILITY } from "./publicProfiles.js";

export const publicNoteFrom = `FROM public.educator_notes n
    JOIN public.educator_accounts e ON e.id = n.educator_id
    JOIN public.educator_note_folders f ON f.id = n.folder_id
    JOIN public.educator_note_sources s ON s.note_id = n.id`;
export const publicNoteEligibility = `f.deleted_at IS NULL AND f.is_listed AND n.deleted_at IS NULL AND n.status = 'published' AND n.verified IS TRUE AND e.status = 'active' AND e.deactivated_at IS NULL
    AND e.email_verified_at IS NOT NULL`;
const baseNoteFields = `n.id, n.title, n.subject, n.course, s.format, n.price_paise AS "pricePaise",
    n.revision, least(coalesce(s.preview_page_count, 0), ${NOTE_PREVIEW_MAX_PAGES}) AS "previewPageCount"`;
export const publicNoteFields = `${baseNoteFields}, e.username AS "creatorName", n.folder_id AS "folderId", s.page_count AS "pageCount"`;
const pageSize = 24;
const missing = () => new EducatorError(404, "NOTE_NOT_FOUND", "This note listing is unavailable.");

const marketplaceCreatorQuery = `SELECT p.public_id AS "publicId",
        ${educatorDisplayName} AS "creatorName",
        e.username,
        p.bio,
        CASE WHEN v.profile_metadata->>'avatar' LIKE 'https://%' THEN v.profile_metadata->>'avatar' END AS "avatarUrl",
        CASE WHEN a.platform IS NOT NULL AND a.platform <> 'x' THEN a.platform END AS platform,
        (v.verified_at IS NOT NULL) AS "platformVerified",
        coalesce(p.subscriber_count, 0)::int AS "subscriberCount",
        (SELECT count(*)::int FROM (
            SELECT f.id ${publicNoteFrom}
            WHERE n.educator_id = e.id AND ${publicNoteEligibility}
            GROUP BY f.id
        ) listed_folders) AS "listedFolderCount",
        (SELECT count(*)::int FROM (
            SELECT f.id ${publicNoteFrom}
            WHERE n.educator_id = e.id AND ${publicNoteEligibility}
              AND f.status = 'published' AND f.verified IS TRUE AND f.price_paise IS NOT NULL
            GROUP BY f.id
        ) bundle_folders) AS "bundleFolderCount",
        (SELECT count(*)::int ${publicNoteFrom}
         WHERE n.educator_id = e.id AND ${publicNoteEligibility}) AS "publishedNoteCount",
        (
            (SELECT count(*)::int ${publicNoteFrom}
             JOIN public.educator_note_likes nl ON nl.note_id = n.id
             WHERE n.educator_id = e.id AND ${publicNoteEligibility})
            + (SELECT count(*)::int FROM public.educator_note_folder_likes fl
               JOIN public.educator_note_folders f ON f.id = fl.folder_id
               WHERE f.educator_id = e.id AND f.deleted_at IS NULL AND f.is_listed IS TRUE AND f.status = 'published' AND f.verified IS TRUE)
        )::int AS "totalLikes"
    FROM public.educator_public_profiles p
    JOIN public.educator_accounts e ON e.id = p.educator_id
    LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
    LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
    WHERE ${PUBLIC_EDUCATOR_ELIGIBILITY}`;

function mapMarketplaceCreator(row: Record<string, unknown>): MarketplaceCreatorProfile {
    return {
        publicId: String(row.publicId),
        creatorName: String(row.creatorName ?? ""),
        username: String(row.username ?? ""),
        bio: String(row.bio ?? ""),
        avatarUrl: typeof row.avatarUrl === "string" && row.avatarUrl ? row.avatarUrl : null,
        platform: typeof row.platform === "string" && row.platform ? row.platform : null,
        platformVerified: Boolean(row.platformVerified),
        listedFolderCount: Number(row.listedFolderCount ?? 0),
        bundleFolderCount: Number(row.bundleFolderCount ?? 0),
        publishedNoteCount: Number(row.publishedNoteCount ?? 0),
        totalLikes: Number(row.totalLikes ?? 0),
        subscriberCount: Number(row.subscriberCount ?? 0),
    };
}

/** Lists public verified creators who currently have published notes in the marketplace. */
export async function listMarketplaceCreators(): Promise<MarketplaceCreatorProfile[]> {
    const { rows } = await query(
        `${marketplaceCreatorQuery}
         AND EXISTS (
             SELECT 1 ${publicNoteFrom}
             WHERE n.educator_id = e.id AND ${publicNoteEligibility}
         )
         ORDER BY "publishedNoteCount" DESC, "listedFolderCount" DESC, "totalLikes" DESC, p.published_at DESC, p.public_id DESC
         LIMIT $1`,
        [NOTE_LISTING_LIMIT],
    );
    return rows.map((row) => mapMarketplaceCreator(row));
}

export async function listMarketplaceNotes(page: number, filters: MarketplaceNoteFilters = {}, viewer: string | null = null): Promise<MarketplaceNotesPage> {
    const terms = (filters.q ?? "").toLowerCase().split(/\s+/u).filter(Boolean).slice(0, 10);
    const priceOrder = filters.sort === "price-asc" ? "n.price_paise ASC,"
        : filters.sort === "price-desc" ? "n.price_paise DESC," : "";
    const [result, facets] = await Promise.all([
        query(
        `SELECT ${baseNoteFields}, ${educatorDisplayName} AS "creatorName", n.folder_id AS "folderId",
            s.page_count AS "pageCount", n.first_published_at AS "publishedAt",
            CASE WHEN $3::uuid IS NOT NULL THEN EXISTS (
                SELECT 1 FROM public.educator_note_likes l WHERE l.note_id = n.id AND l.user_id = $3
            ) END AS liked
         ${publicNoteFrom}
         LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
         LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
         WHERE ${publicNoteEligibility}
         AND NOT EXISTS (
             SELECT 1 FROM unnest($4::text[]) AS search(term)
             WHERE strpos(lower(concat_ws(' ', n.title, n.subject, n.course, n.description, f.name,
                 ${educatorDisplayName}, e.username)), search.term) = 0
         )
         AND ($5::text = '' OR n.subject = $5)
         AND ($6::text = '' OR n.course = $6)
         AND ($7::text = '' OR s.format = $7)
         AND ($8::integer IS NULL OR n.price_paise >= $8)
         AND ($9::integer IS NULL OR n.price_paise <= $9)
         ORDER BY ${priceOrder} n.first_published_at DESC NULLS LAST, n.id DESC LIMIT $1 OFFSET $2`,
        [pageSize + 1, (page - 1) * pageSize, viewer, terms, filters.subject ?? "", filters.course ?? "",
            filters.format ?? "", filters.minPrice ?? null, filters.maxPrice ?? null],
        ),
        filters.facets ? query(
            `SELECT field, label FROM (
                SELECT fields.field, fields.label, row_number() OVER (PARTITION BY fields.field ORDER BY count(*) DESC, fields.label) AS rank
                ${publicNoteFrom}
                CROSS JOIN LATERAL (VALUES ('subject', n.subject), ('course', n.course)) AS fields(field, label)
                WHERE ${publicNoteEligibility} AND fields.label <> ''
                GROUP BY fields.field, fields.label
             ) ranked WHERE rank <= 100 ORDER BY field, rank`,
        ) : undefined,
    ]);
    return {
        notes: result.rows.slice(0, pageSize), hasMore: result.rows.length > pageSize,
        ...(facets && {
            subjects: facets.rows.filter(row => row.field === "subject").map(row => String(row.label)),
            courses: facets.rows.filter(row => row.field === "course").map(row => String(row.label)),
        }),
    };
}

export async function publicCreatorCatalogue(publicId: string, viewer: string | null = null): Promise<PublicCreatorCatalogue> {
    const { rows: [catalogue] } = await query(`SELECT
        coalesce((SELECT jsonb_agg(to_jsonb(listing) - 'publishedAt' ORDER BY listing."publishedAt" DESC, listing.id DESC) FROM (
            SELECT ${baseNoteFields}, ${educatorDisplayName} AS "creatorName", n.folder_id AS "folderId", s.page_count AS "pageCount",
                n.first_published_at AS "publishedAt"
            ${publicNoteFrom}
            LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
            LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
            WHERE n.educator_id = p.educator_id AND ${publicNoteEligibility}
            ORDER BY n.first_published_at DESC, n.id DESC LIMIT $2
        ) listing), '[]'::jsonb) AS notes,
        coalesce((SELECT jsonb_agg(to_jsonb(folder) - 'latestNote' ORDER BY folder."pricePaise" IS NULL, folder."latestNote" DESC, folder.id) FROM (
            SELECT f.id, f.name, f.description, ${educatorDisplayName} AS "creatorName", count(*)::int AS "noteCount",
                CASE WHEN f.status = 'published' AND f.verified THEN f.price_paise END AS "pricePaise",
                max(n.first_published_at) AS "latestNote"
            ${publicNoteFrom}
            LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
            LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
            WHERE n.educator_id = p.educator_id AND ${publicNoteEligibility}
            GROUP BY f.id, ${educatorDisplayName} ORDER BY max(n.first_published_at) DESC, f.id LIMIT $2
        ) folder), '[]'::jsonb) AS folders,
        jsonb_build_object(
            'publishedNotes', (SELECT count(*)::int ${publicNoteFrom} WHERE n.educator_id = p.educator_id AND ${publicNoteEligibility}),
            'listedFolders', (SELECT count(*)::int FROM (
                SELECT f.id ${publicNoteFrom} WHERE n.educator_id = p.educator_id AND ${publicNoteEligibility} GROUP BY f.id
            ) listed_folders),
            'totalLikes', (
                (SELECT count(*)::int ${publicNoteFrom}
                    JOIN public.educator_note_likes nl ON nl.note_id = n.id
                    WHERE n.educator_id = p.educator_id AND ${publicNoteEligibility})
                + (SELECT count(*)::int FROM public.educator_note_folder_likes fl
                    JOIN public.educator_note_folders f ON f.id = fl.folder_id
                    WHERE f.educator_id = p.educator_id AND f.deleted_at IS NULL AND f.is_listed IS TRUE AND f.status = 'published' AND f.verified IS TRUE)
            )
        ) AS stats
        FROM public.educator_public_profiles p JOIN public.educator_accounts e ON e.id = p.educator_id
        WHERE p.public_id = $1 AND ${PUBLIC_EDUCATOR_ELIGIBILITY}`, [publicId, NOTE_LISTING_LIMIT]);
    if (!catalogue) throw new EducatorError(404, "PROFILE_UNAVAILABLE", "This educator profile is unavailable.");
    if (!viewer) return catalogue;
    const noteIds = ((catalogue.notes ?? []) as PublicNoteListing[]).map(item => item.id);
    const folderIds = ((catalogue.folders ?? []) as PublicCreatorCatalogue["folders"]).map(item => item.id);
    const [{ rows: ownedNotes }, { rows: ownedFolders }] = await Promise.all([
        noteIds.length > 0 ? query(
            `SELECT DISTINCT id FROM (
                SELECT p.note_id AS id FROM public.educator_note_purchases p
                WHERE p.buyer_id = $1 AND p.note_id = ANY($2::uuid[]) AND p.captured_at IS NOT NULL AND p.refunded_at IS NULL
                UNION
                SELECT fpi.note_id AS id FROM public.educator_note_folder_purchases fp
                JOIN public.educator_note_folder_purchase_items fpi ON fpi.folder_purchase_id = fp.id
                WHERE fp.buyer_id = $1 AND fpi.note_id = ANY($2::uuid[]) AND fp.captured_at IS NOT NULL AND fp.refunded_at IS NULL
            ) owned`,
            [viewer, noteIds],
        ) : Promise.resolve({ rows: [] as Array<{ id: unknown }> }),
        folderIds.length > 0 ? query(
            `SELECT DISTINCT fp.folder_id AS id FROM public.educator_note_folder_purchases fp
             WHERE fp.buyer_id = $1 AND fp.folder_id = ANY($2::uuid[]) AND fp.captured_at IS NOT NULL AND fp.refunded_at IS NULL`,
            [viewer, folderIds],
        ) : Promise.resolve({ rows: [] as Array<{ id: unknown }> }),
    ]);
    return {
        ...catalogue,
        ownedNoteIds: ownedNotes.map(row => String(row.id)),
        ownedFolderIds: ownedFolders.map(row => String(row.id)),
    };
}

/** Loads a creator profile together with their full published folder and note catalogue for the marketplace. */
export async function marketplaceCreatorStorefront(publicId: string, viewer: string | null = null): Promise<MarketplaceCreatorStorefront> {
    if (!EDUCATOR_PUBLIC_ID.test(publicId)) {
        throw new EducatorError(404, "PROFILE_UNAVAILABLE", "This educator profile is unavailable.");
    }
    const [{ rows: [creatorRow] }, catalogue] = await Promise.all([
        query(`${marketplaceCreatorQuery} AND p.public_id = $1::uuid`, [publicId]),
        publicCreatorCatalogue(publicId, viewer),
    ]);
    if (!creatorRow) {
        throw new EducatorError(404, "PROFILE_UNAVAILABLE", "This educator profile is unavailable.");
    }
    return {
        creator: mapMarketplaceCreator(creatorRow),
        ...catalogue,
    };
}

export async function marketplaceNote(id: string, viewer: string | null, client?: PoolClient): Promise<PublicNote> {
    const run = client ? client.query.bind(client) : query;
    const { rows: [note] } = await run(`SELECT ${baseNoteFields}, ${educatorDisplayName} AS "creatorName",
        n.description, n.sample, n.updated_at AS "updatedAt", n.folder_id AS "folderId", s.page_count AS "pageCount",
        p.public_id AS "creatorPublicId", nullif(p.subscriber_count, 0)::double precision AS "creatorSubscriberCount",
        CASE WHEN p.public_id IS NOT NULL AND f.status = 'published' AND f.verified AND f.price_paise IS NOT NULL
            THEN f.name END AS "collectionName",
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
