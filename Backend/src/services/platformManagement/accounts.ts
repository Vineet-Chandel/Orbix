import { creatorsDomain, maskedEmail, revokeCreatorSessions } from './creators.js';
import { ManagementError, type Domain } from './types.js';

const accountTypes = ['personal', 'club', 'creator'] as const;
const publicAccountProjection = `
    SELECT (u.account_type || ':' || u.id)::text AS id,
        COALESCE(NULLIF(trim(concat_ws(' ', u.firstname, u.lastname)), ''), u.username) AS title,
        COALESCE(s.standing, 'good_standing') AS status,
        u.account_type AS "group",
        u.created_at AS created,
        jsonb_build_object(
            'Username', u.username, 'Email', ${maskedEmail('u.email')},
            'Email verified', u.is_email_verified, 'Phone verified', u.is_phone_verified,
            'Student verified', u.is_college_verified, 'Institution', i.official_name
        ) AS fields,
        u.id AS account_id
    FROM public.users u
    LEFT JOIN public.account_statuses s ON s.user_id = u.id
    LEFT JOIN public.institutions i ON i.id = u.college_id
    WHERE u.account_type IN ('personal', 'club')
`;

const safeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function parseAccountId(key: string) {
    const [type, id, ...extras] = key.split(':');
    if (!type || !id || extras.length || !safeId.test(id) || !accountTypes.some(value => value === type)) {
        throw new ManagementError(400, 'Invalid account reference.');
    }
    return { type, id };
}

const accountInventory = `
    SELECT id, account_type::text AS account_type, created_at, college_id,
        COALESCE(is_email_verified, false) AS email_verified
    FROM public.users WHERE account_type IN ('personal', 'club')
    UNION ALL
    SELECT id, 'creator', created_at, NULL::uuid, email_verified_at IS NOT NULL
    FROM public.educator_accounts
`;

export const usersDomain: Domain = {
    directory: `
        SELECT id, title, status, "group", created, fields FROM (${publicAccountProjection}) public_accounts
        UNION ALL
        SELECT 'creator:' || id, title, status, 'creator', created, fields FROM (${creatorsDomain.directory}) creators
    `,
    views: {
        'student-verification': `
            SELECT a.id, a.title, v.status, a."group", v.created_at AS created,
                a.fields || jsonb_build_object('Review reference', v.id, 'Evidence type', v.document_type) AS fields
            FROM (${publicAccountProjection}) a
            JOIN public.college_verifications v ON v.user_id = a.account_id
            WHERE v.status IN ('PENDING', 'PROCESSING')
        `,
    },
    async summary(db, f) {
        const range = [f.from, f.to];
        const { rows: totals } = await db.query<{
            account_type: string; total: number; verified: number; recent: number; previous: number;
        }>(`
            SELECT account_type, COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE email_verified)::int AS verified,
                COUNT(*) FILTER (WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz)::int AS recent,
                COUNT(*) FILTER (
                    WHERE created_at >= $1::timestamptz - ($2::timestamptz - $1::timestamptz)
                        AND created_at < $1::timestamptz
                )::int AS previous
            FROM (${accountInventory}) accounts GROUP BY account_type
        `, range);
        const sum = (key: 'total' | 'verified' | 'recent' | 'previous') => totals.reduce((total, row) => total + row[key], 0);
        const { rows: [operations] } = await db.query<{ suspended: number; deactivated: number; awaiting: number; active_sessions: number }>(`
            SELECT
                (SELECT COUNT(*) FROM public.account_statuses s JOIN public.users u ON u.id = s.user_id
                    WHERE u.account_type IN ('personal', 'club') AND s.standing = 'suspended')::int
                + (SELECT COUNT(*) FROM public.educator_accounts WHERE status = 'suspended' AND deactivated_at IS NULL)::int AS suspended,
                (SELECT COUNT(*) FROM public.account_statuses s JOIN public.users u ON u.id = s.user_id
                    WHERE u.account_type IN ('personal', 'club') AND s.standing = 'deactivated')::int
                + (SELECT COUNT(*) FROM public.educator_accounts WHERE deactivated_at IS NOT NULL)::int AS deactivated,
                (SELECT COUNT(*)::int FROM public.college_verifications v JOIN public.users u ON u.id = v.user_id
                    WHERE v.status IN ('PENDING', 'PROCESSING') AND u.account_type IN ('personal', 'club')) AS awaiting,
                (SELECT COUNT(*) FROM public.user_sessions s JOIN public.users u ON u.id = s.user_id
                    WHERE u.account_type IN ('personal', 'club') AND s.status = 'active' AND s.expires_at > now())::int
                + (SELECT COUNT(*) FROM public.educator_sessions s JOIN public.educator_accounts e ON e.id = s.educator_id
                    WHERE s.expires_at > now() AND e.deactivated_at IS NULL
                        AND e.status IN ('active', 'verification_required'))::int AS active_sessions
        `);
        if (!operations) throw new Error('Missing account operations aggregate.');
        const { rows: registration } = await db.query<{
            bucket: string; personal: number; club: number; creator: number;
        }>(`
            WITH days AS (
                SELECT generate_series(($1::timestamptz AT TIME ZONE 'UTC')::date, ($2::timestamptz AT TIME ZONE 'UTC')::date, interval '1 day')::date AS day
            ), cohorts AS (
                SELECT (created_at AT TIME ZONE 'UTC')::date AS day,
                    COUNT(*) FILTER (WHERE account_type = 'personal')::int AS personal,
                    COUNT(*) FILTER (WHERE account_type = 'club')::int AS club,
                    COUNT(*) FILTER (WHERE account_type = 'creator')::int AS creator
                FROM (${accountInventory}) accounts
                WHERE created_at BETWEEN $1::timestamptz AND $2::timestamptz GROUP BY 1
            )
            SELECT days.day::text AS bucket, COALESCE(personal, 0) AS personal, COALESCE(club, 0) AS club, COALESCE(creator, 0) AS creator
            FROM days LEFT JOIN cohorts USING (day) ORDER BY days.day
        `, range);
        const { rows: institutions } = await db.query<{ label: string; total: number }>(`
            SELECT i.official_name AS label, COUNT(*)::int AS total
            FROM public.users u JOIN public.institutions i ON i.id = u.college_id
            WHERE u.account_type IN ('personal', 'club')
            GROUP BY i.id, i.official_name ORDER BY total DESC, i.id LIMIT 12
        `);
        const { rows: ages } = await db.query<{ label: string; total: number }>(`
            WITH ages AS (
                SELECT CASE WHEN created_at > now() - interval '30 days' THEN 1
                    WHEN created_at > now() - interval '90 days' THEN 2
                    WHEN created_at > now() - interval '365 days' THEN 3 ELSE 4 END AS bucket
                FROM (${accountInventory}) accounts
            )
            SELECT buckets.label, COUNT(ages.bucket)::int AS total
            FROM (VALUES (1, 'Under 30 days'), (2, '30–89 days'), (3, '90–364 days'), (4, '365+ days')) AS buckets(id, label)
            LEFT JOIN ages ON ages.bucket = buckets.id GROUP BY buckets.id, buckets.label ORDER BY buckets.id
        `);
        const { rows: signIns } = await db.query<{ hour: number; day: number; total: number }>(`
            SELECT extract(hour from s.created_at AT TIME ZONE 'UTC')::int AS hour,
                extract(isodow from s.created_at AT TIME ZONE 'UTC')::int - 1 AS day,
                COUNT(*)::int AS total
            FROM public.user_sessions s JOIN public.users u ON u.id = s.user_id
            WHERE u.account_type IN ('personal', 'club')
                AND s.created_at BETWEEN $1::timestamptz AND $2::timestamptz
            GROUP BY 1, 2 ORDER BY 2, 1
        `, range);
        const { rows: statusHistory } = await db.query<{ day: string; suspended: number; restored: number }>(`
            SELECT (h.created_at AT TIME ZONE 'UTC')::date::text AS day,
                COUNT(*) FILTER (WHERE h.new_status = 'suspended' AND h.previous_status IS DISTINCT FROM 'suspended')::int AS suspended,
                COUNT(*) FILTER (WHERE h.previous_status = 'suspended' AND h.new_status = 'good_standing')::int AS restored
            FROM public.account_status_history h JOIN public.users u ON u.id = h.user_id
            WHERE u.account_type IN ('personal', 'club') AND h.action = 'status_change'
                AND h.created_at BETWEEN $1::timestamptz AND $2::timestamptz
                AND (h.new_status = 'suspended' OR h.previous_status = 'suspended')
            GROUP BY 1 ORDER BY 1
        `, range);
        const standing = new Map(statusHistory.map(row => [row.day, row]));
        const verifiedCount = sum('verified');
        return {
            kpis: [
                { label: 'Public account records', value: sum('total') },
                { label: 'Registered in period', value: sum('recent'), previous: sum('previous') },
                { label: 'Email verified', value: verifiedCount },
                { label: 'Marked suspended', value: operations.suspended },
                { label: 'Marked deactivated', value: operations.deactivated },
                { label: 'Open student verification', value: operations.awaiting },
                { label: 'Active sessions', value: operations.active_sessions },
            ],
            charts: [
                {
                    title: 'Account registration trends (UTC)',
                    type: 'line',
                    labels: registration.map(row => row.bucket),
                    series: accountTypes.map(type => ({ name: type, values: registration.map(row => row[type]) })),
                },
                {
                    title: 'Account type distribution',
                    type: 'pie',
                    labels: [...accountTypes],
                    series: [{ name: 'Accounts', values: accountTypes.map(type => totals.find(row => row.account_type === type)?.total ?? 0) }],
                },
                {
                    title: 'Account records to currently email verified',
                    type: 'funnel',
                    labels: ['Account records', 'Currently email verified'],
                    series: [{ name: 'Accounts', values: [sum('total'), verifiedCount] }],
                },
                {
                    title: 'Accounts by institution (top 12)',
                    type: 'horizontal_bar',
                    labels: institutions.map(row => row.label),
                    series: [{ name: 'Accounts', values: institutions.map(row => row.total) }],
                },
                {
                    title: 'Current account age',
                    type: 'histogram',
                    labels: ages.map(row => row.label),
                    series: [{ name: 'Accounts', values: ages.map(row => row.total) }],
                },
                {
                    title: 'Recorded Personal and Club sign-ins by hour (UTC)',
                    type: 'heatmap',
                    labels: Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`),
                    rowLabels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
                    series: [{ name: 'Recorded sign-ins', values: signIns.map(row => [row.hour, row.day, row.total]) }],
                },
                {
                    title: 'Personal and Club governance standing changes (UTC)',
                    type: 'line',
                    labels: registration.map(row => row.bucket),
                    series: [
                        { name: 'Marked suspended', values: registration.map(row => standing.get(row.bucket)?.suspended ?? 0) },
                        { name: 'Restored to good standing', values: registration.map(row => standing.get(row.bucket)?.restored ?? 0) },
                    ],
                },
            ],
            unavailable: [
                'Current account standing and session counts do not measure recent product activity.',
                'End-to-end verification, historical activity and registration failure comparisons lack a common record across all three account types.',
            ],
        };
    },
    async detail(db, key) {
        const { type, id } = parseAccountId(key);
        if (type === 'creator') {
            const detail = await creatorsDomain.detail(db, id);
            return detail && {
                ...detail,
                links: [{ label: 'Creator workspace', path: `/admin/creators/${id}` }],
            };
        }

        const { rows: [account] } = await db.query<{
            title: string; status: string; fields: Record<string, string | boolean | null>; created: Date;
        }>(`SELECT title, status, fields, created FROM (${publicAccountProjection}) accounts
             WHERE account_id = $1 AND "group" = $2`, [id, type]);
        if (!account) return null;
        const { rows: sessions } = await db.query(`
            SELECT device_type AS "Device type", browser AS "Browser", status AS "State",
                created_at AS "Started", last_active_at AS "Last session activity", expires_at AS "Expires"
            FROM public.user_sessions WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT 25
        `, [id]);
        const { rows: verification } = await db.query(`
            SELECT status AS "State", document_type AS "Evidence type", created_at AS "Submitted",
                reviewed_at AS "Reviewed", expires_at AS "Expires" FROM public.college_verifications
            WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT 25
        `, [id]);
        const { rows: connections } = await db.query(`
            SELECT portal AS "Provider", portal_username AS "Profile", ownership_status AS "Ownership",
                last_sync_at AS "Last sync" FROM public.user_links
            WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT 30
        `, [id]);
        const { rows: registrations } = await db.query(`
            SELECT e.title AS "Event", r.status AS "State", r.registered_at AS "Registered",
                r.checked_in_at AS "Attended" FROM public.club_event_registrations r
            JOIN public.club_events e ON e.id = r.event_id
            WHERE r.user_id = $1 ORDER BY r.registered_at DESC, r.id LIMIT 25
        `, [id]);
        const { rows: certificates } = await db.query(`
            SELECT title AS "Certificate", certificate_type AS "Type", issue_date AS "Issued"
            FROM public.club_certificates WHERE user_id = $1 ORDER BY issue_date DESC, id LIMIT 25
        `, [id]);
        const { rows: restrictions } = await db.query(`
            SELECT restriction_type AS "Restriction", status AS "State", starts_at AS "Starts", expires_at AS "Expires"
            FROM public.account_restrictions WHERE user_id = $1 ORDER BY starts_at DESC, id LIMIT 25
        `, [id]);
        const { rows: history } = await db.query(`
            SELECT previous_status AS "Previous", new_status AS "Result", action AS "Action", created_at AS "Time"
            FROM public.account_status_history WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT 25
        `, [id]);
        const { rows: activity } = await db.query(`
            SELECT happened AS "Time", kind AS "Event", source AS "Source", result AS "Result"
            FROM (
                (SELECT created_at AS happened, id, 'Sign-in' AS kind, 'Session' AS source, login_method::text AS result
                 FROM public.user_sessions WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT 30)
                UNION ALL
                (SELECT registered_at, id, 'Event registration', 'Event', status::text
                 FROM public.club_event_registrations WHERE user_id = $1 ORDER BY registered_at DESC, id LIMIT 30)
                UNION ALL
                (SELECT created_at, id, 'Student verification submitted', 'Verification', status::text
                 FROM public.college_verifications WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT 30)
            ) events ORDER BY happened DESC, source, id LIMIT 30
        `, [id]);
        const { rows: marketplace } = await db.query(`
            SELECT purchase_type AS "Purchase type", (COUNT(*) FILTER (WHERE captured_at IS NOT NULL AND refunded_at IS NULL))::int AS "Captured and unrefunded",
                COUNT(*) FILTER (WHERE refunded_at IS NOT NULL)::int AS "Refunded"
            FROM (
                SELECT 'Direct notes' AS purchase_type, captured_at, refunded_at FROM public.educator_note_purchases WHERE buyer_id = $1
                UNION ALL
                SELECT 'Bundles', captured_at, refunded_at FROM public.educator_note_folder_purchases WHERE buyer_id = $1
            ) purchases GROUP BY purchase_type ORDER BY purchase_type
        `, [id]);
        const { rows: security } = await db.query(`
            SELECT event_type AS "Security event", severity AS "Severity", created_at AS "Time"
            FROM public.account_security_events WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT 25
        `, [id]);
        const links: { label: string; path: string }[] = [];
        if (type === 'club') {
            const { rows: [club] } = await db.query<{ id: string }>('SELECT id FROM public.verified_clubs WHERE auth_user_id = $1', [id]);
            if (club) links.push({ label: 'Club workspace', path: `/admin/clubs/${club.id}` });
        }
        return {
            title: account.title, status: account.status, version: 'inspection',
            tabs: [
                { title: 'Overview', rows: [{ ID: id, Type: type, Registered: account.created.toISOString(), ...account.fields }] },
                { title: 'Activity', rows: activity },
                { title: 'Verification', rows: verification },
                { title: 'Connected Profiles', rows: connections },
                { title: 'Events', rows: registrations },
                { title: 'Certificates', rows: certificates },
                { title: 'Marketplace', rows: marketplace },
                { title: 'Sessions', rows: sessions },
                { title: 'Security', rows: security },
                { title: 'Restrictions', rows: restrictions },
                { title: 'History', rows: history },
            ],
            links,
            actions: [],
        };
    },
    act(db, key, action, input) {
        const { type, id } = parseAccountId(key);
        if (type !== 'creator') throw new ManagementError(409, 'This action is unavailable for this account type.');
        return revokeCreatorSessions(db, id, action, input.version);
    },
};
