import { query } from "../../database/client.js";
import redis from "../../redis/client.js";
import { createReadThroughCache } from "../../redis/cache/readThroughCache.js";

const discoveryCache = createReadThroughCache(redis, 75);

const VIEWED_TTL_SECONDS = 300;
const CLUB_USED_TTL_SECONDS = 180;
const RANKINGS_TTL_SECONDS = 600;

const viewedKey = (clubId: string, userId: string) =>
    `orbix:cert:discovery:viewed:v1:${clubId}:${userId}`;
const clubUsedKey = (clubId: string) =>
    `orbix:cert:discovery:club_used:v1:${clubId}`;
const popularRankingsKey = () => "orbix:cert:discovery:popular:v1";
const trendingRankingsKey = (clubId: string) =>
    `orbix:cert:discovery:trending:v1:${clubId}`;

function rankOfficialTemplateRows(rows: Array<{ id: string; clubs: unknown; uses: unknown }>): string[] {
    return rows
        .filter((row) => Number(row.clubs) > 0)
        .sort(
            (a, b) =>
                Number(b.clubs) - Number(a.clubs) ||
                Number(b.uses) - Number(a.uses) ||
                String(a.id).localeCompare(String(b.id))
        )
        .slice(0, 20)
        .map((row) => row.id);
}

export async function invalidateClubTemplateUsedCache(clubId: string): Promise<void> {
    if (!redis || redis.status !== "ready") return;
    try {
        await redis.del(clubUsedKey(clubId));
    } catch {
        // Non-fatal cache invalidation failure
    }
}

export async function invalidateCertificateDiscoveryOnIssuance(clubId: string): Promise<void> {
    if (!redis || redis.status !== "ready") return;
    try {
        await redis.del(clubUsedKey(clubId), trendingRankingsKey(clubId), popularRankingsKey());
    } catch {
        // Non-fatal cache invalidation failure
    }
}

export async function recordOfficialTemplateView(clubId: string, userId: string, templateId: string) {
    const result = await query(
        `INSERT INTO certificate_template_view_history AS history (club_id, user_id, template_ids)
         SELECT $1, $2, ARRAY[t.id]
         FROM certificate_templates t
         WHERE t.id = $3 AND t.is_system AND t.status = 'published'
         ON CONFLICT (club_id, user_id) DO UPDATE SET template_ids =
           (EXCLUDED.template_ids || array_remove(history.template_ids, $3::uuid))[1:10]
         RETURNING template_ids;`,
        [clubId, userId, templateId],
    );
    const recentlyViewedIds = result.rows[0]?.template_ids as string[] | undefined;
    if (recentlyViewedIds && redis && redis.status === "ready") {
        void redis
            .set(viewedKey(clubId, userId), JSON.stringify(recentlyViewedIds), "EX", VIEWED_TTL_SECONDS)
            .catch(() => undefined);
    }
    return recentlyViewedIds;
}

export async function getRecentlyViewedTemplateIds(clubId: string, userId: string): Promise<string[]> {
    return discoveryCache(viewedKey(clubId, userId), VIEWED_TTL_SECONDS, async () => {
        const history = await query(
            `SELECT history.template_ids FROM certificate_template_view_history history
             WHERE history.club_id = $1 AND history.user_id = $2;`,
            [clubId, userId],
        );
        return (history.rows[0]?.template_ids || []) as string[];
    });
}

export async function getClubRecentlyUsedTemplates(clubId: string): Promise<{
    recentlyUsedIds: string[];
    usedOfficialIds: string[];
}> {
    return discoveryCache(clubUsedKey(clubId), CLUB_USED_TTL_SECONDS, async () => {
        const personal = await query(
            `WITH usage AS (
                SELECT issued.template_id, MAX(issued.created_at) AS used_at
                FROM club_certificates issued
                WHERE issued.club_id = $1 AND issued.is_revoked = false AND issued.template_id IS NOT NULL
                GROUP BY issued.template_id
                UNION ALL
                SELECT id, last_used_at FROM certificate_templates WHERE club_id = $1 AND last_used_at IS NOT NULL
             )
             SELECT t.id AS template_id, COALESCE(t.official_template_id, CASE WHEN t.is_system THEN t.id END) AS official_id
             FROM usage
             JOIN certificate_templates t ON t.id = usage.template_id
             WHERE t.status <> 'archived' AND (t.is_system OR t.club_id = $1)
             GROUP BY t.id
             ORDER BY MAX(usage.used_at) DESC, t.id
             LIMIT 20;`,
            [clubId],
        );
        return {
            recentlyUsedIds: personal.rows.map((row) => row.template_id as string),
            usedOfficialIds: [
                ...new Set(personal.rows.flatMap((row) => (row.official_id ? [row.official_id as string] : []))),
            ],
        };
    });
}

export async function getCertificateTemplateActivity(clubId: string, userId: string) {
    const [recentlyViewedIds, clubUsed] = await Promise.all([
        getRecentlyViewedTemplateIds(clubId, userId),
        getClubRecentlyUsedTemplates(clubId),
    ]);
    return {
        recentlyViewedIds,
        recentlyUsedIds: clubUsed.recentlyUsedIds,
        usedOfficialIds: clubUsed.usedOfficialIds,
    };
}

export async function getGlobalPopularTemplateIds(): Promise<string[]> {
    return discoveryCache(popularRankingsKey(), RANKINGS_TTL_SECONDS, async () => {
        const res = await query(
            `SELECT official.id,
                    COUNT(DISTINCT issued.club_id) AS clubs,
                    COUNT(DISTINCT COALESCE(issued.batch_id, issued.id)) AS uses
             FROM club_certificates issued
             JOIN certificate_templates source ON source.id = issued.template_id
             JOIN certificate_templates official ON official.id = COALESCE(source.official_template_id, source.id)
               AND official.is_system AND official.status = 'published'
             WHERE issued.is_revoked = false AND issued.created_at >= NOW() - INTERVAL '90 days'
               AND (source.is_system OR source.club_id = issued.club_id)
             GROUP BY official.id;`
        );
        return rankOfficialTemplateRows(res.rows);
    });
}

export async function getCampusTrendingTemplateIds(
    clubId: string,
    collegeId?: string | null
): Promise<string[]> {
    if (collegeId === null) return [];
    return discoveryCache(trendingRankingsKey(clubId), RANKINGS_TTL_SECONDS, async () => {
        const res = await query(
            `SELECT official.id,
                    COUNT(DISTINCT issued.club_id) AS clubs,
                    COUNT(DISTINCT COALESCE(issued.batch_id, issued.id)) AS uses
             FROM club_certificates issued
             JOIN certificate_templates source ON source.id = issued.template_id
             JOIN certificate_templates official ON official.id = COALESCE(source.official_template_id, source.id)
               AND official.is_system AND official.status = 'published'
             JOIN verified_clubs peer ON peer.id = issued.club_id
             JOIN verified_clubs viewer ON viewer.id = $1
             WHERE issued.is_revoked = false AND issued.created_at >= NOW() - INTERVAL '30 days'
               AND peer.college_id = viewer.college_id AND peer.id <> viewer.id
               AND (source.is_system OR source.club_id = issued.club_id)
             GROUP BY official.id;`,
            [clubId]
        );
        return rankOfficialTemplateRows(res.rows);
    });
}

export async function getCertificateTemplateRankings(clubId: string, collegeId?: string | null) {
    const [trendingIds, popularIds] = await Promise.all([
        getCampusTrendingTemplateIds(clubId, collegeId),
        getGlobalPopularTemplateIds(),
    ]);
    return { trendingIds, popularIds };
}

export async function getCertificateTemplateDiscovery(
    clubId: string,
    userId: string,
    collegeId?: string | null
) {
    const [activity, rankings] = await Promise.all([
        getCertificateTemplateActivity(clubId, userId),
        getCertificateTemplateRankings(clubId, collegeId),
    ]);
    return {
        ...activity,
        ...rankings,
    };
}
