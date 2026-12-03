import { ORBIX_SCORE_VERSION } from "../../scoring/orbixScore.js";
import { LEADERBOARD_RANK_ORDER, leaderboardParticipants } from "../verification/leaderboardRankingPolicy.js";
import type { Domain, Detail } from "./types.js";

const eligible = `le.is_public = true AND le.user_id IN (${leaderboardParticipants(false)})`;
const withoutFixtures = `NOT COALESCE(le.score_breakdown @> '{"demoFixture": true}'::jsonb, false)`;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const ranked = `
    SELECT le.user_id,
           DENSE_RANK() OVER (ORDER BY ${LEADERBOARD_RANK_ORDER})::int AS rank,
           CASE WHEN le.college_id IS NOT NULL THEN
               DENSE_RANK() OVER (PARTITION BY le.college_id ORDER BY ${LEADERBOARD_RANK_ORDER})::int
           END AS college_rank
    FROM public.leaderboard_entries le
    WHERE ${eligible}
`;
const verifiedInputs = `
    SELECT l.user_id, COUNT(*)::int AS verified,
           COUNT(*) FILTER (WHERE l.leaderboard_snapshot->>'handle' = l.portal_username
                AND l.leaderboard_snapshot->>'portal' = LOWER(TRIM(l.portal))
                AND l.leaderboard_snapshot #>> '{profile,success}' = 'true')::int AS usable
    FROM public.user_links l
    WHERE l.is_public IS NOT FALSE AND l.ownership_status = 'VERIFIED'
    GROUP BY l.user_id
`;
const directory = (where = "ranking.rank IS NOT NULL") => `
    WITH ranking AS (${ranked}), inputs AS (${verifiedInputs})
    SELECT le.user_id::text AS id, COALESCE(NULLIF(le.display_name, ''), le.username) AS title,
           CASE WHEN ranking.rank IS NULL THEN 'Excluded' ELSE 'Ranked' END AS status,
           COALESCE(i.official_name, NULLIF(le.college, ''), 'No institution') AS "group",
           le.updated_at AS created,
           jsonb_build_object('Username', le.username, 'Global rank', ranking.rank,
               'Institution rank', ranking.college_rank, 'Orbix Score', le.score,
               'Verified public links', COALESCE(inputs.verified, 0),
               'Usable provider snapshots', COALESCE(inputs.usable, 0)) AS fields
    FROM public.leaderboard_entries le
    JOIN public.users u ON u.id = le.user_id
    LEFT JOIN ranking ON ranking.user_id = le.user_id
    LEFT JOIN inputs ON inputs.user_id = le.user_id
    LEFT JOIN public.institutions i ON i.id = le.college_id
    WHERE ${withoutFixtures} AND (${where})
`;

const pillars = [
    ["problems", "Problem solving"], ["contests", "Rated contests"],
    ["openSource", "Open source"], ["repositories", "Repository quality"],
    ["consistency", "Consistency"], ["writing", "Technical writing"],
] as const;

export const leaderboardsDomain: Domain = {
    directory: directory(),
    rankSort: true,
    views: {
        institutions: directory("ranking.college_rank IS NOT NULL"),
        integrity: directory(`(le.score > 0 AND COALESCE(inputs.verified, 0) = 0)
            OR inputs.usable < inputs.verified OR u.orbix_score IS DISTINCT FROM le.score`),
        excluded: directory("ranking.rank IS NULL"),
    },
    async summary(db, filters) {
        const result = (await db.query(`
            WITH scores AS MATERIALIZED (
                SELECT le.score, le.college_id, le.is_verified, (${eligible}) AS eligible
                FROM public.leaderboard_entries le WHERE ${withoutFixtures}
            )
            SELECT COUNT(*) FILTER (WHERE eligible)::int AS ranked,
                COUNT(*) FILTER (WHERE eligible AND is_verified)::int AS email_verified,
                COUNT(*) FILTER (WHERE eligible IS NOT TRUE)::int AS excluded,
                COUNT(DISTINCT college_id) FILTER (WHERE eligible)::int AS institutions,
                PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY score) FILTER (WHERE eligible) AS median,
                MIN(score) FILTER (WHERE eligible) AS min_score,
                PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY score) FILTER (WHERE eligible) AS q1,
                PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY score) FILTER (WHERE eligible) AS q3,
                MAX(score) FILTER (WHERE eligible) AS max_score,
                COUNT(*) FILTER (WHERE eligible AND score >= 0 AND score < 2000)::int AS bucket_1,
                COUNT(*) FILTER (WHERE eligible AND score >= 2000 AND score < 4000)::int AS bucket_2,
                COUNT(*) FILTER (WHERE eligible AND score >= 4000 AND score < 6000)::int AS bucket_3,
                COUNT(*) FILTER (WHERE eligible AND score >= 6000 AND score < 8000)::int AS bucket_4,
                COUNT(*) FILTER (WHERE eligible AND score >= 8000 AND score <= 10000)::int AS bucket_5,
                COUNT(*) FILTER (WHERE eligible AND (score < 0 OR score > 10000))::int AS outside_v2_scale
            FROM scores
        `)).rows[0];

        const institutions = (await db.query(`
            SELECT i.official_name AS name, COUNT(*)::int AS count
            FROM public.leaderboard_entries le
            JOIN public.institutions i ON i.id = le.college_id
            WHERE ${eligible}
            GROUP BY i.id, i.official_name ORDER BY count DESC, name, i.id LIMIT 15
        `)).rows;
        const versions = (await db.query(`
            SELECT COALESCE(NULLIF(u.orbix_score_version, ''), 'Unknown') AS version, COUNT(*)::int AS count
            FROM public.leaderboard_entries le
            JOIN public.users u ON u.id = le.user_id
            WHERE ${eligible}
            GROUP BY 1 ORDER BY count DESC, version LIMIT 15
        `)).rows;
        const recalculations = (await db.query(`
            SELECT (occurred_at AT TIME ZONE 'UTC')::date::text AS day, COUNT(*)::int AS count
            FROM orbix_analytics.analytics_events
            WHERE event_name = 'orbix_score.recalculated'
              AND occurred_at >= COALESCE($1::timestamptz, NOW() - INTERVAL '30 days')
              AND occurred_at < COALESCE($2::timestamptz, NOW())
            GROUP BY 1 ORDER BY 1
        `, [filters.from, filters.to])).rows;

        return {
            kpis: [
                { label: "Public ranked developers", value: result.ranked },
                { label: "Ranked with verified email", value: result.email_verified },
                { label: "Excluded score records", value: result.excluded },
                { label: "Institutions represented", value: result.institutions },
                { label: "Median ranked Orbix Score", value: result.median },
                { label: "Scores outside v2 scale", value: result.outside_v2_scale },
                { label: "Recorded recalculations", value: recalculations.reduce((total, r) => total + r.count, 0) },
            ],
            charts: [
                { title: "Current Orbix Score distribution", type: "histogram", labels: ["0–1,999", "2,000–3,999", "4,000–5,999", "6,000–7,999", "8,000–10,000"],
                    series: [{ name: "Developers", values: [result.bucket_1, result.bucket_2, result.bucket_3, result.bucket_4, result.bucket_5] }] },
                { title: "Current score percentiles", type: "boxplot", labels: result.min_score !== null ? ["Global"] : [],
                    series: [{ name: "Orbix Score", values: result.min_score !== null ? [[result.min_score, result.q1, result.median, result.q3, result.max_score]] : [] }] },
                { title: "Ranked developers by institution (top 15)", type: "horizontal_bar", labels: institutions.map((r) => r.name),
                    series: [{ name: "Developers", values: institutions.map((r) => r.count) }] },
                { title: "Recorded algorithm versions", type: "bar", labels: versions.map((r) => r.version),
                    series: [{ name: "Developers", values: versions.map((r) => r.count) }] },
                { title: "Recorded score recalculations (UTC)", type: "line", labels: recalculations.map((r) => r.day),
                    series: [{ name: "Recalculations", values: recalculations.map((r) => r.count) }] },
            ],
            unavailable: [
                "Historical rank movement and growth anomalies require persisted ranking snapshots.",
                "Recalculation latency and errors require telemetry from the calculation path.",
                "Institution counts include canonical institution references only.",
                "Per-provider point attribution is unavailable for cross-platform score pillars.",
            ],
        };
    },
    async detail(db, id) {
        if (!uuid.test(id)) return null;
        const profile = (await db.query(`
            WITH ranking AS (${ranked})
            SELECT le.user_id, COALESCE(NULLIF(le.display_name, ''), le.username) AS title,
                   le.username, le.score, le.total_solved, le.total_contests, le.updated_at::text,
                   le.college, le.is_verified, le.is_public AS public_projection, u.is_public AS public_owner,
                   u.orbix_score AS user_score, u.orbix_score_updated_at::text,
                   u.orbix_score_version, ranking.rank, ranking.college_rank,
                   ${pillars.map(([key]) => `le.score_breakdown->'${key}' AS ${key.toLowerCase()}`).join(", ")}
            FROM public.leaderboard_entries le
            JOIN public.users u ON u.id = le.user_id
            LEFT JOIN ranking ON ranking.user_id = le.user_id
            WHERE le.user_id = $1::uuid AND ${withoutFixtures}
        `, [id])).rows[0];
        if (!profile) return null;

        const connections = (await db.query(`
            SELECT l.id, l.portal AS "Provider", l.ownership_status AS "Ownership",
                   COALESCE(l.is_public, true) AS "Public",
                   l.last_sync_at::text AS "Last synchronization",
                   l.sync_status AS "Synchronization state",
                   COALESCE(l.leaderboard_snapshot->>'handle' = l.portal_username
                       AND l.leaderboard_snapshot->>'portal' = LOWER(TRIM(l.portal))
                       AND l.leaderboard_snapshot #>> '{profile,success}' = 'true', false) AS "Matching snapshot"
            FROM public.user_links l
            WHERE l.user_id = $1::uuid
            ORDER BY l.last_sync_at DESC NULLS LAST, l.id LIMIT 100
        `, [id])).rows;
        const links: Detail["links"] = [{ label: "Personal account", path: `/admin/users/personal/${id}` }];
        for (const connection of connections) {
            links.push({ label: `${connection.Provider} connection`, path: `/admin/connected-profiles/records/personal:${connection.id}` });
        }
        const contributions = pillars.flatMap(([key, title]) => {
            const stored = profile[key.toLowerCase()];
            if (typeof stored?.points !== "number") return [];
            return [{ Pillar: title, Points: stored.points, "Maximum points": typeof stored.maxPoints === "number" ? stored.maxPoints : null }];
        });

        const canChart = profile.orbix_score_version === ORBIX_SCORE_VERSION && contributions.length === pillars.length &&
            contributions.every((pillar) => (pillar["Maximum points"] ?? 0) > 0);
        return {
            title: profile.title, version: profile.updated_at, status: profile.rank ? "Ranked" : "Excluded",
            links, actions: [],
            charts: canChart ? [{
                title: "Recorded score contributions", type: "radar", labels: contributions.map((row) => row.Pillar),
                radarMaxima: contributions.map((row) => row["Maximum points"]!),
                series: [{ name: "Pillar points", values: contributions.map((row) => row.Points) }],
            }] : [],
            tabs: [
                { title: "Overview", rows: [{
                    Username: profile.username, "Orbix Score": profile.score, "Global rank": profile.rank,
                    "Institution rank": profile.college_rank, Institution: profile.college,
                    "Problems solved": profile.total_solved, "Rated contests": profile.total_contests,
                    "Calculation time": profile.orbix_score_updated_at, "Stored algorithm": profile.orbix_score_version,
                    "Current algorithm": ORBIX_SCORE_VERSION,
                }] },
                { title: "Score contributions", rows: contributions },
                { title: "Verified input evidence", rows: connections.map(({ id: _id, ...row }) => row) },
                { title: "Eligibility and integrity", rows: [{
                    "Public projected entry": profile.public_projection,
                    "Public profile": profile.public_owner,
                    "Verified account email": profile.is_verified,
                    "Projection matches account score": profile.user_score === profile.score,
                    "Last projection update": profile.updated_at,
                }] },
            ],
        };
    },
};
