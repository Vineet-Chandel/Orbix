import { Buffer } from "node:buffer";
import type { EducatorDirectoryPage, PublicEducator } from "../../../../shared/educatorWorkspace.js";
import { EDUCATOR_BIO_MAX_LENGTH, EDUCATOR_PUBLIC_ID } from "../../../../shared/educatorWorkspace.js";
import { educatorPlatforms, type EducatorPlatform } from "../../../../shared/educatorPlatforms.js";
import { EducatorError } from "./errors.js";

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const liveQuery: Query = async (sql, params) => (await import("../../database/client.js")).query(sql, params);
export const PUBLIC_EDUCATOR_ELIGIBILITY = "p.visible IS TRUE AND e.status = 'active' AND e.deactivated_at IS NULL AND e.email_verified_at IS NOT NULL AND trim(e.creator_name) <> ''";
const publicSelect = `
    SELECT p.public_id AS "publicId", e.creator_name AS "creatorName", e.category, p.bio, p.published_at, p.banner_id,
           a.platform, a.reference, v.verified_at, v.canonical_url
    FROM public.educator_public_profiles p
    JOIN public.educator_accounts e ON e.id = p.educator_id
    LEFT JOIN public.educator_platform_accounts a ON a.id = p.public_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
    LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
    WHERE ${PUBLIC_EDUCATOR_ELIGIBILITY}`;
const pageSize = 10;

function isoDate(value: unknown) {
    return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function safeUrl(value: string) {
    try {
        const url = new URL(value);
        if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
    } catch { /* Non-URL values are not published. */ }
    return null;
}

export function publicEducator(row: Record<string, unknown>): PublicEducator {
    const name = String(row.platform || "") as EducatorPlatform;
    const reference = typeof row.reference === "string" ? row.reference : "";
    const canonical = typeof row.canonical_url === "string" && row.verified_at ? row.canonical_url : "";
    const url = name !== "x" && Object.hasOwn(educatorPlatforms, name) && reference && canonical ? safeUrl(canonical) : null;
    return {
        publicId: String(row.publicId),
        creatorName: String(row.creatorName),
        category: String(row.category || ""),
        bio: String(row.bio || ""),
        ...(row.banner_id ? { bannerUrl: `/educators/public/${row.publicId}/banner/${row.banner_id}` } : {}),
        platform: url ? { name, url, verifiedAt: canonical ? isoDate(row.verified_at) : null } : null,
    };
}

function decodeCursor(value: unknown): [string, string] | null {
    if (value === undefined) return null;
    if (typeof value === "string" && /^[A-Za-z0-9_-]{1,110}$/.test(value)) {
        const [date, id, extra] = Buffer.from(value, "base64url").toString("utf8").split("|");
        if (extra === undefined && date && id && EDUCATOR_PUBLIC_ID.test(id) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(date)
            && Number.isFinite(Date.parse(date)) && new Date(date).toISOString() === date && date >= "2000-01-01") return [date, id];
    }
    throw new EducatorError(400, "INVALID_CURSOR", "Refresh the educator list and try again.");
}

export async function listPublicEducators(value: unknown, searchValue?: unknown, query: Query = liveQuery): Promise<EducatorDirectoryPage> {
    const cursor = decodeCursor(value);
    const search = typeof searchValue === "string" ? searchValue.trim() : "";
    if (search.includes("\0")) throw new EducatorError(400, "INVALID_SEARCH", "Enter a valid search term.");
    const params: string[] = cursor ? [...cursor] : [];
    const searchIndex = search ? params.push(search) : 0;
    const { rows } = await query(`${publicSelect}
        ${cursor ? "AND (p.published_at, p.public_id) < ($1::timestamptz, $2::uuid)" : ""}
        ${searchIndex ? `AND (
            strpos(lower(e.creator_name), lower($${searchIndex})) > 0
            OR strpos(lower(e.category), lower($${searchIndex})) > 0
            OR strpos(lower(p.bio), lower($${searchIndex})) > 0
        )` : ""}
        ORDER BY p.published_at DESC, p.public_id DESC LIMIT ${pageSize + 1}`, params);
    const last = rows[pageSize - 1];
    return {
        educators: rows.slice(0, pageSize).map(publicEducator),
        nextCursor: rows.length > pageSize && last
            ? Buffer.from(`${isoDate(last.published_at)}|${last.publicId}`).toString("base64url") : null,
    };
}

export async function findPublicEducator(id: unknown, query: Query = liveQuery) {
    if (typeof id !== "string" || !EDUCATOR_PUBLIC_ID.test(id)) return null;
    const { rows } = await query(`${publicSelect} AND p.public_id = $1::uuid`, [id]);
    return rows[0] ? publicEducator(rows[0]) : null;
}

export function visibilityInput(value: { bio?: unknown; visible?: unknown; showPlatform?: unknown }) {
    if (typeof value.bio !== "string" || value.bio.trim().length > EDUCATOR_BIO_MAX_LENGTH || value.bio.includes("\0")
        || typeof value.visible !== "boolean" || typeof value.showPlatform !== "boolean") {
        throw new EducatorError(400, "INVALID_PROFILE", `Use an About section of up to ${EDUCATOR_BIO_MAX_LENGTH} characters and choose your visibility settings.`);
    }
    return { bio: value.bio.trim(), visible: value.visible, showPlatform: value.visible && value.showPlatform };
}
