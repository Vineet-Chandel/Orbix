import { educatorDisplayName } from "./identity.js";
import { Buffer } from "node:buffer";
import type { EducatorDirectoryPage, PublicEducator } from "../../../../shared/educatorWorkspace.js";
import { EDUCATOR_BIO_MAX_LENGTH, EDUCATOR_PUBLIC_ID } from "../../../../shared/educatorWorkspace.js";
import { educatorPlatforms, type EducatorPlatform, type PublicEducatorPlatform } from "../../../../shared/educatorPlatforms.js";
import { EducatorError } from "./errors.js";

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const liveQuery: Query = async (sql, params) => (await import("../../database/client.js")).query(sql, params);
export const PUBLIC_EDUCATOR_ELIGIBILITY = "p.visible IS TRUE AND e.status = 'active' AND e.deactivated_at IS NULL AND e.email_verified_at IS NOT NULL";
const publicSelect = (viewerIndex = 0, includePlatforms = false) => `
    SELECT p.public_id AS "publicId", ${educatorDisplayName} AS "creatorName", e.username, p.bio, p.published_at, p.banner_id,
           a.platform, a.reference, v.verified_at, v.canonical_url, p.subscriber_count,
           ${includePlatforms ? `(SELECT json_agg(json_build_object(
                'id', c.id, 'platform', c.platform, 'reference', c.reference, 'verifiedAt', cv.verified_at,
                'canonicalUrl', cv.canonical_url, 'isPrimary', c.id=e.primary_platform_id, 'metadata', cv.profile_metadata
            ) ORDER BY (c.id=e.primary_platform_id) DESC NULLS LAST, c.created_at, c.id)
            FROM public.educator_platform_accounts c
            JOIN public.verified_educator_platforms cv ON cv.platform_account_id=c.id
            WHERE c.educator_id=e.id AND c.platform <> 'x'
                AND (c.id=e.primary_platform_id OR c.show_on_public_profile)) AS platforms,`
                : "a.id AS primary_platform_account_id, v.profile_metadata AS primary_platform_metadata,"}
           ${viewerIndex ? `EXISTS (SELECT 1 FROM public.educator_subscriptions s
                 WHERE s.educator_id=p.educator_id AND s.subscriber_id=$${viewerIndex})` : "false"} AS subscribed
    FROM public.educator_public_profiles p
    JOIN public.educator_accounts e ON e.id = p.educator_id
    LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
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

function publicPlatform(entry: Record<string, unknown>): PublicEducatorPlatform[] {
    const platform = String(entry.platform) as EducatorPlatform;
    const canonicalUrl = typeof entry.canonicalUrl === "string" ? safeUrl(entry.canonicalUrl) : null;
    if (platform === "x" || !Object.hasOwn(educatorPlatforms, platform) || !canonicalUrl || !entry.verifiedAt) return [];
    const metadata = entry.metadata as Record<string, unknown> | null;
    const countStatus = metadata?.countStatus;
    return [{
        id: String(entry.id), platform, canonicalUrl, reference: String(entry.reference),
        verifiedAt: isoDate(entry.verifiedAt), isPrimary: entry.isPrimary === true,
        ...(metadata ? { profile: {
            name: typeof metadata.name === "string" ? metadata.name : "",
            ...(typeof metadata.handle === "string" ? { handle: metadata.handle } : {}),
            url: canonicalUrl,
            avatar: typeof metadata.avatar === "string" && metadata.avatar.startsWith("https:") ? safeUrl(metadata.avatar) : null,
            count: typeof metadata.count === "number" && Number.isSafeInteger(metadata.count) && metadata.count >= 0 ? metadata.count : null,
            metric: metadata.metric === "subscribers" ? "subscribers" : "followers",
            countStatus: countStatus === "approximate" || countStatus === "available" || countStatus === "hidden" ? countStatus : "unavailable",
        } } : {}),
    }];
}

export function publicEducator(row: Record<string, unknown>): PublicEducator {
    const name = String(row.platform || "") as EducatorPlatform;
    const reference = typeof row.reference === "string" ? row.reference : "";
    const canonical = typeof row.canonical_url === "string" && row.verified_at ? row.canonical_url : "";
    const url = name !== "x" && Object.hasOwn(educatorPlatforms, name) && reference && canonical ? safeUrl(canonical) : null;
    const platforms = Array.isArray(row.platforms) ? row.platforms.flatMap(publicPlatform)
        : url && row.primary_platform_account_id ? publicPlatform({
            id: row.primary_platform_account_id, platform: name, reference, canonicalUrl: url,
            verifiedAt: row.verified_at, isPrimary: true, metadata: row.primary_platform_metadata,
        }) : undefined;
    return {
        publicId: String(row.publicId),
        creatorName: String(row.creatorName),
        ...(typeof row.username === "string" ? { username: row.username } : {}),
        bio: String(row.bio || ""),
        ...(row.banner_id ? { bannerUrl: `/educators/public/${row.publicId}/banner/${row.banner_id}` } : {}),
        ...(platforms ? { platforms } : {}),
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

export async function listPublicEducators(value: unknown, searchValue?: unknown, query: Query = liveQuery,
    viewer?: { id: string; followingOnly: boolean }): Promise<EducatorDirectoryPage> {
    const cursor = decodeCursor(value);
    const search = typeof searchValue === "string" ? searchValue.trim() : "";
    if (search.includes("\0")) throw new EducatorError(400, "INVALID_SEARCH", "Enter a valid search term.");
    const params: string[] = cursor ? [...cursor] : [];
    const searchIndex = search ? params.push(search) : 0;
    const viewerIndex = viewer ? params.push(viewer.id) : 0;
    const { rows } = await query(`${publicSelect(viewerIndex)}
        ${cursor ? "AND (p.published_at, p.public_id) < ($1::timestamptz, $2::uuid)" : ""}
        ${searchIndex ? `AND (
            strpos(lower(${educatorDisplayName}), lower($${searchIndex})) > 0
            OR strpos(e.username, lower(NULLIF(ltrim($${searchIndex}, '@'), ''))) > 0
            OR strpos(lower(p.bio), lower($${searchIndex})) > 0
        )` : ""}
        ${viewer?.followingOnly ? `AND EXISTS (SELECT 1 FROM public.educator_subscriptions s
            WHERE s.educator_id=p.educator_id AND s.subscriber_id=$${viewerIndex})` : ""}
        ORDER BY p.published_at DESC, p.public_id DESC LIMIT ${pageSize + 1}`, params);
    const last = rows[pageSize - 1];
    return {
        educators: rows.slice(0, pageSize).map(row => ({ ...publicEducator(row),
            subscription: { subscribed: row.subscribed === true, subscriberCount: Number(row.subscriber_count ?? 0) },
        })),
        nextCursor: rows.length > pageSize && last
            ? Buffer.from(`${isoDate(last.published_at)}|${last.publicId}`).toString("base64url") : null,
    };
}

export async function findPublicEducator(id: unknown, query: Query = liveQuery) {
    if (typeof id !== "string" || !EDUCATOR_PUBLIC_ID.test(id)) return null;
    const { rows } = await query(`${publicSelect(0, true)} AND p.public_id = $1::uuid`, [id]);
    return rows[0] ? publicEducator(rows[0]) : null;
}

export function visibilityInput(value: { bio?: unknown; visible?: unknown; showPlatform?: unknown }) {
    if (typeof value.bio !== "string" || value.bio.trim().length > EDUCATOR_BIO_MAX_LENGTH || value.bio.includes("\0")
        || typeof value.visible !== "boolean" || (value.showPlatform !== undefined && typeof value.showPlatform !== "boolean")) {
        throw new EducatorError(400, "INVALID_PROFILE", `Use an About section of up to ${EDUCATOR_BIO_MAX_LENGTH} characters and choose your visibility settings.`);
    }
    return { bio: value.bio.trim(), visible: value.visible, showPlatform: value.visible && value.showPlatform === true };
}
