import type { PoolClient } from 'pg';
import { revokeEducatorSessions } from '../educators/session.js';
import { ManagementError, type Detail, type Domain } from './types.js';

export const maskedEmail = (column: string) =>
    `CASE WHEN position('@' in ${column}) > 1 THEN left(${column}, 1) || '•••@' || split_part(${column}, '@', 2) END`;

function validateCreatorId(id: string): void {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        throw new ManagementError(400, 'Invalid creator reference.');
    }
}

const creatorProjection = `
    SELECT e.id::text AS id,
        COALESCE(NULLIF(trim(concat_ws(' ', e.first_name, e.last_name)), ''), e.username) AS title,
        CASE WHEN e.deactivated_at IS NOT NULL THEN 'deactivated' ELSE e.status END AS status,
        COALESCE(a.platform, 'No primary') AS "group",
        e.created_at AS created,
        jsonb_build_object('Username', e.username, 'Email', ${maskedEmail('e.email')},
            'Email verified', e.email_verified_at IS NOT NULL, 'Public profile setting', COALESCE(p.visible, false),
            'Primary platform', a.platform, 'Primary ownership verified', v.platform_account_id IS NOT NULL) AS fields,
        e.id AS creator_id
    FROM public.educator_accounts e
    LEFT JOIN public.educator_public_profiles p ON p.educator_id = e.id
    LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id
    LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
`;

async function sessionSet(db: PoolClient, id: string) {
    const { rows } = await db.query<{ sessions: number; version: string }>(
        `SELECT COUNT(*)::int AS sessions, md5(COALESCE(string_agg(session_id::text, ',' ORDER BY session_id), '')) AS version
         FROM public.educator_sessions WHERE educator_id = $1`, [id]);
    const [result] = rows;
    if (!result) throw new Error('Missing creator session aggregate.');
    return result;
}

export async function revokeCreatorSessions(db: PoolClient, id: string, action: string, version: string) {
    validateCreatorId(id);
    if (action !== 'revoke-sessions') throw new ManagementError(404, 'Unknown creator action.');
    const locked = await db.query('SELECT id FROM public.educator_accounts WHERE id = $1 FOR UPDATE', [id]);
    if (!locked.rowCount) throw new ManagementError(404, 'Creator account unavailable.');
    const sessions = await sessionSet(db, id);
    if (sessions.version !== version || !sessions.sessions) {
        throw new ManagementError(409, 'The creator session list changed. Refresh before reviewing this action again.');
    }
    const count = await revokeEducatorSessions(db, id);
    if (count !== sessions.sessions) throw new ManagementError(409, 'The creator session list changed.');
    return `Revoked ${count} creator session${count === 1 ? '' : 's'}.`;
}

export const creatorsDomain: Domain = {
    directory: `SELECT id, title, status, "group", created, fields FROM (${creatorProjection}) creators`,
    views: {
        verification: `SELECT id, title, status, "group", created, fields FROM (${creatorProjection}) creators
                       WHERE status = 'verification_required'`,
    },
    async summary(db, f) {
        const range = [f.from, f.to];
        const { rows: [counts] } = await db.query<{
            total: number; active: number; pending: number; verified: number; publishing: number; published: number;
        }>(`
            SELECT
                (SELECT COUNT(*)::int FROM public.educator_accounts) AS total,
                (SELECT COUNT(*)::int FROM public.educator_accounts WHERE status = 'active') AS active,
                (SELECT COUNT(*)::int FROM public.educator_accounts WHERE status = 'verification_required' AND deactivated_at IS NULL) AS pending,
                (SELECT COUNT(*)::int FROM public.educator_accounts e JOIN public.verified_educator_platforms v ON v.platform_account_id = e.primary_platform_id) AS verified,
                (COUNT(DISTINCT educator_id) FILTER (WHERE first_published_at >= $1::timestamptz AND first_published_at <= $2::timestamptz))::int AS publishing,
                COUNT(*) FILTER (WHERE status = 'published')::int AS published
            FROM public.educator_notes WHERE deleted_at IS NULL
        `, range);
        if (!counts) throw new Error('Missing creator inventory aggregate.');
        const { rows: growth } = await db.query<{ bucket: string; created: number; verified: number; published: number }>(`
            WITH buckets AS (
                SELECT generate_series(($1::timestamptz AT TIME ZONE 'UTC')::date, ($2::timestamptz AT TIME ZONE 'UTC')::date, interval '1 day')::date AS day
            ), cohorts AS (
                SELECT (e.created_at AT TIME ZONE 'UTC')::date AS day, COUNT(*)::int AS created,
                       COUNT(v.platform_account_id)::int AS verified
                FROM public.educator_accounts e
                LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = e.primary_platform_id
                WHERE e.created_at BETWEEN $1::timestamptz AND $2::timestamptz GROUP BY 1
            ), publication AS (
                SELECT (first_published_at AT TIME ZONE 'UTC')::date AS day, COUNT(*)::int AS published
                FROM public.educator_notes WHERE first_published_at BETWEEN $1::timestamptz AND $2::timestamptz
                GROUP BY 1
            )
            SELECT buckets.day::text AS bucket, COALESCE(created, 0) AS created,
                COALESCE(verified, 0) AS verified, COALESCE(published, 0) AS published
            FROM buckets LEFT JOIN cohorts USING (day) LEFT JOIN publication USING (day) ORDER BY buckets.day
        `, range);
        return {
            kpis: [
                { label: 'Creator accounts', value: counts.total },
                { label: 'Active account state', value: counts.active },
                { label: 'Verified primary platforms', value: counts.verified },
                { label: 'Ownership repair required', value: counts.pending },
                { label: 'Note publishers in period', value: counts.publishing },
                { label: 'Published notes', value: counts.published },
            ],
            charts: [
                {
                    title: 'Daily creator registrations (UTC)',
                    type: 'line',
                    labels: growth.map(row => row.bucket),
                    series: [
                        { name: 'Registered', values: growth.map(row => row.created) },
                        { name: 'Currently verified primary', values: growth.map(row => row.verified) },
                    ],
                },
                {
                    title: 'Registration cohort to currently verified primary platform',
                    type: 'funnel',
                    labels: ['Registered in period', 'Currently verified primary'],
                    series: [{ name: 'Creator accounts', values: [
                        growth.reduce((total, row) => total + row.created, 0),
                        growth.reduce((total, row) => total + row.verified, 0),
                    ] }],
                },
                {
                    title: 'Daily first note publications (UTC)',
                    type: 'area',
                    labels: growth.map(row => row.bucket),
                    series: [{ name: 'Notes', values: growth.map(row => row.published) }],
                },
            ],
            unavailable: [
                'Creator earnings, payouts and net revenue require a settled creator ledger.',
                'Historical verification turnaround, onboarding transitions and retention cohorts are not available from current ownership state.',
            ],
        };
    },
    async detail(db, id) {
        validateCreatorId(id);
        const { rows: [creator] } = await db.query<{
            title: string; status: string; group: string; fields: Record<string, string | boolean | null>; created: Date;
        }>(`SELECT title, status, "group", fields, created FROM (${creatorProjection}) creators WHERE creator_id = $1`, [id]);
        if (!creator) return null;
        const sessions = await sessionSet(db, id);
        const { rows: platforms } = await db.query(`
            SELECT a.platform AS "Provider", a.id::text AS "Connection",
                (a.id = e.primary_platform_id) AS "Primary", v.verified_at AS "Ownership verified at"
            FROM public.educator_platform_accounts a JOIN public.educator_accounts e ON e.id = a.educator_id
            LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
            WHERE a.educator_id = $1 ORDER BY a.created_at DESC, a.id LIMIT 30
        `, [id]);
        const { rows: content } = await db.query(`
            SELECT title AS "Note", subject AS "Subject", status AS "Publication", verified AS "Verified",
                updated_at AS "Last changed" FROM public.educator_notes
            WHERE educator_id = $1 AND deleted_at IS NULL ORDER BY updated_at DESC, id LIMIT 25
        `, [id]);
        const { rows: sales } = await db.query(`
            WITH ledger AS (
                SELECT 'Direct note purchases' AS kind, p.price_paise, p.captured_at, p.refunded_at
                FROM public.educator_note_purchases p JOIN public.educator_notes n ON n.id = p.note_id WHERE n.educator_id = $1
                UNION ALL
                SELECT 'Bundle purchases', p.price_paise, p.captured_at, p.refunded_at
                FROM public.educator_note_folder_purchases p JOIN public.educator_note_folders f ON f.id = p.folder_id
                WHERE f.educator_id = $1
            )
            SELECT kind AS "Purchase type", (COUNT(*) FILTER (WHERE captured_at IS NOT NULL))::int AS "Captured",
                (COUNT(*) FILTER (WHERE refunded_at IS NOT NULL))::int AS "Refunded",
                COALESCE(SUM(price_paise) FILTER (WHERE captured_at IS NOT NULL), 0)::text AS "Gross captured (paise)"
            FROM ledger GROUP BY kind ORDER BY kind
        `, [id]);
        const { rows: activity } = await db.query(`
            SELECT happened AS "Time", kind AS "Event", source AS "Source", result AS "Result"
            FROM (
                (SELECT created_at AS happened, session_id AS id, 'Sign-in' AS kind, 'Session' AS source, 'Recorded' AS result
                 FROM public.educator_sessions WHERE educator_id = $1 ORDER BY created_at DESC, session_id LIMIT 30)
                UNION ALL
                (SELECT first_published_at, id, 'First note publication', 'Content', 'Published'
                 FROM public.educator_notes WHERE educator_id = $1 AND first_published_at IS NOT NULL
                 ORDER BY first_published_at DESC, id LIMIT 30)
                UNION ALL
                (SELECT v.verified_at, a.id, 'Platform ownership verified', 'Verification', a.platform
                 FROM public.educator_platform_accounts a JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
                 WHERE a.educator_id = $1 ORDER BY v.verified_at DESC, a.id LIMIT 30)
            ) events ORDER BY happened DESC, source, id LIMIT 30
        `, [id]);
        const actions: Detail['actions'] = sessions.sessions > 0 ? [{
            id: 'revoke-sessions',
            label: 'Revoke creator sessions',
            impact: `Revoke ${sessions.sessions} recorded creator session${sessions.sessions === 1 ? '' : 's'}. The creator must sign in again to access the workspace. Session-bound security challenges expire with these sessions.`,
        }] : [];
        return {
            title: creator.title,
            status: creator.status,
            version: sessions.version,
            tabs: [
                { title: 'Overview', rows: [{ ID: id, 'Primary provider': creator.group, Registered: creator.created.toISOString(), ...creator.fields }] },
                { title: 'Verification', rows: [{
                    'Email verified': creator.fields['Email verified'],
                    'Primary platform': creator.fields['Primary platform'],
                    'Ownership verified': creator.fields['Primary ownership verified'],
                    'Account lifecycle': creator.status,
                }] },
                { title: 'Connected Platforms', rows: platforms },
                { title: 'Published Content', rows: content },
                { title: 'Sales & Earnings', rows: sales },
                { title: 'Activity', rows: activity },
                { title: 'Security', rows: [{ 'Recorded sessions': sessions.sessions }] },
            ],
            links: [{ label: 'Account directory record', path: `/admin/users/creator/${id}` }],
            actions,
        };
    },
    act(db, id, action, input) {
        return revokeCreatorSessions(db, id, action, input.version);
    },
};
