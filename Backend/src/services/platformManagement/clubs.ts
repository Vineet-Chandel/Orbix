import type { PoolClient } from 'pg';
import { DEFAULT_SCORING_CONFIG } from '../../scoring/clubCredibilityEngine.js';
import { ClubCredibilityService } from '../club/clubCredibilityService.js';
import { checksComplete, ClubApplicationReviewError, reviewClubApplication, type ApplicationStatus } from '../club/clubApplicationReviewService.js';
import { distribution, reportingRange, timeSeries, verifiedMembership } from './clubEventMetrics.js';
import { ManagementError, type ActionInput, type Cell, type Detail, type Domain, type Filters } from './types.js';

const directory = `
    SELECT c.id::text AS id, c.name AS title,
           CASE WHEN c.is_active THEN 'active' ELSE 'inactive' END AS status,
           c.college_name AS "group", c.created_at AS created,
           jsonb_build_object(
               'Category', c.category, 'Profile publication', c.publication_status,
               'Active members', (SELECT count(*)::int FROM public.club_memberships m WHERE m.club_id = c.id AND ${verifiedMembership}),
               'Events', (SELECT count(*)::int FROM public.club_events e WHERE e.club_id = c.id),
               'Credibility', cs.current_score, 'Score calculated', cs.last_calculated_at
           ) AS fields
    FROM public.verified_clubs c
    LEFT JOIN public.club_credibility_snapshots cs ON cs.club_id = c.id
`;

const verificationDirectory = `
    SELECT ('verification:' || id::text) AS id, club_name AS title, status, college_name AS "group", submitted_at AS created,
           jsonb_build_object('Category', club_category, 'Institution contact', college_contact_status,
               'Club existence confirmed', club_existence_confirmed, 'Institution authorization confirmed', college_authorization_confirmed,
               'Representative authority confirmed', representative_authority_confirmed, 'Updated', updated_at,
               'Pending days', CASE WHEN status IN ('pending','under_review','needs_information','ready_for_promotion')
                   THEN greatest(0, floor(extract(epoch FROM (now() - submitted_at)) / 86400)::int) END
           ) AS fields
    FROM public.club_verification_requests
`;

const disputeDirectory = `
    SELECT ('dispute:' || a.id::text) AS id, c.name AS title, a.appeal_status AS status,
           c.college_name AS "group", a.created_at AS created,
           jsonb_build_object('Ledger reference', a.ledger_id, 'Reviewed', a.reviewed_at) AS fields
    FROM public.club_credibility_appeals a
    JOIN public.verified_clubs c ON c.id = a.club_id
`;

type CountRow = { label: string; count: number };
type SafeRow = Record<string, Cell>;

const verificationActions: Partial<Record<ApplicationStatus, Detail['actions']>> = {
    pending: [{ id: 'begin-verification-review', label: 'Begin review', impact: 'Moves this application into institutional verification review.' }],
    needs_information: [{ id: 'begin-verification-review', label: 'Resume review', impact: 'Returns this application to institutional verification review.' }],
    under_review: [
        { id: 'request-verification-information', label: 'Request information', impact: 'Marks the review as needing more information and queues an applicant notification.' },
        { id: 'reject-verification', label: 'Reject application', impact: 'Closes this review and queues an applicant notification.' },
    ],
    ready_for_promotion: [{ id: 'begin-verification-review', label: 'Reopen review', impact: 'Returns the application to institutional review so the existing verification checks can be reassessed.' }],
};

const promotionAction = {
    id: 'approve-verification', label: 'Approve and activate club',
    impact: 'Activates one verified club for this applicant and queues a confirmation. Existing club affiliations, events and certificates are preserved.',
};

async function clubSummary(db: PoolClient, filters: Filters) {
    const range = reportingRange(filters);
    const timezone = filters.timezone ?? 'UTC';
    const timezoneLabel = timezone === 'Asia/Kolkata' ? 'IST' : 'UTC';
    const stats = await db.query(`
        SELECT
            (SELECT count(*)::int FROM public.verified_clubs) AS verified,
            (SELECT count(*)::int FROM public.verified_clubs WHERE is_active) AS active,
            (SELECT count(*)::int FROM public.verified_clubs WHERE created_at >= $1 AND created_at < $2) AS new_clubs,
            (SELECT count(*)::int FROM public.verified_clubs WHERE created_at >= $3 AND created_at < $1) AS previous_new_clubs,
            (SELECT count(*)::int FROM public.verified_clubs WHERE publication_status = 'published') AS published,
            (SELECT count(DISTINCT college_id)::int FROM public.verified_clubs) AS institutions,
            (SELECT count(*)::int FROM public.club_verification_requests
                WHERE status IN ('pending','under_review','needs_information','ready_for_promotion')) AS backlog,
            (SELECT round(avg(current_score), 1)::float FROM public.club_credibility_snapshots) AS credibility,
            (SELECT count(*)::int FROM public.club_credibility_appeals WHERE appeal_status IN ('pending','under_review')) AS disputes
    `, range);
    const statuses = await db.query<CountRow>(`
        SELECT status AS label, count(*)::int AS count FROM public.club_verification_requests GROUP BY status ORDER BY status
    `);
    const institutions = await db.query<CountRow>(`
        SELECT coalesce(nullif(trim(college_name), ''), 'Unspecified') AS label, count(*)::int AS count
        FROM public.verified_clubs GROUP BY 1 ORDER BY count DESC, label LIMIT 15
    `);
    const credibility = await db.query<CountRow>(`
        SELECT span.label, count(s.club_id)::int AS count
        FROM (VALUES (0,20,'0–<20'),(20,40,'20–<40'),(40,60,'40–<60'),(60,80,'60–<80'),(80,101,'80–100')) span(lo,hi,label)
        LEFT JOIN public.club_credibility_snapshots s ON s.current_score >= span.lo AND s.current_score < span.hi
        GROUP BY span.lo, span.label ORDER BY span.lo
    `);
    const quartiles = await db.query<{ count: number; values: number[] }>(`
        SELECT count(*)::int AS count,
               percentile_cont(ARRAY[0, 0.25, 0.5, 0.75, 1]) WITHIN GROUP (ORDER BY current_score::float) AS values
        FROM public.club_credibility_snapshots
    `);
    const backlog = await db.query<{ label: string; status: string; count: number }>(`
        SELECT band.label, state.status, count(v.id)::int AS count
        FROM (VALUES (0,7,'0–6 days'),(7,14,'7–13 days'),(14,30,'14–29 days'),(30,NULL,'30+ days')) band(lo,hi,label)
        CROSS JOIN (VALUES ('pending'),('under_review'),('needs_information'),('ready_for_promotion')) state(status)
        LEFT JOIN public.club_verification_requests v
          ON v.status = state.status AND v.submitted_at <= now() - make_interval(days => band.lo)
          AND (band.hi IS NULL OR v.submitted_at > now() - make_interval(days => band.hi))
        GROUP BY band.lo, band.label, state.status ORDER BY band.lo, state.status
    `);
    const activity = await db.query<{ label: string; count: number; members: number }>(`
        WITH event_counts AS (
            SELECT club_id, count(*)::int AS events FROM public.club_events
            WHERE created_at >= $1 AND created_at < $2 GROUP BY club_id
        ), membership_counts AS (
            SELECT club_id, count(*)::int AS members FROM public.club_memberships
            WHERE ${verifiedMembership} GROUP BY club_id
        )
        SELECT c.name AS label, coalesce(e.events, 0) AS count, coalesce(m.members, 0) AS members
        FROM public.verified_clubs c LEFT JOIN event_counts e ON e.club_id = c.id
        LEFT JOIN membership_counts m ON m.club_id = c.id
        ORDER BY coalesce(e.events, 0) DESC, c.id LIMIT 100
    `, range.slice(0, 2));
    const growth = await timeSeries(db, range, `SELECT created_at AS occurred, 0 AS series FROM public.verified_clubs`,
        `Verified clubs created (${timezoneLabel})`, ['Clubs'], timezone, 'area');
    const membership = await timeSeries(db, range, `SELECT joined_at AS occurred, 0 AS series FROM public.club_memberships`,
        `Recorded membership joins (${timezoneLabel})`, ['Memberships'], timezone);
    const values = stats.rows[0];
    const quartile = quartiles.rows[0];
    const backlogStates = { pending: 'Pending', under_review: 'Under review', needs_information: 'Needs information', ready_for_promotion: 'Ready for promotion' };
    const charts = [
        growth,
        distribution('Largest institutional groups', 'treemap', 'Verified clubs', institutions.rows),
        distribution('Verification applications by current status', 'bar', 'Applications', statuses.rows),
        distribution('Credibility score distribution', 'histogram', 'Snapshots', credibility.rows),
        {
            title: 'Open verification backlog age', type: 'stacked_bar' as const,
            labels: [...new Set(backlog.rows.map(row => row.label))],
            series: Object.entries(backlogStates).map(([status, name]) => ({
                name, values: backlog.rows.filter(row => row.status === status).map(row => row.count),
            })),
        },
        membership,
        distribution('Most events created during selected period', 'horizontal_bar', 'Events', activity.rows.slice(0, 12)),
        {
            title: 'Active members versus events created (top 100 clubs by events)', type: 'scatter' as const,
            labels: ['Active members', 'Events'], series: [{ name: 'Clubs', values: activity.rows.map(row => [row.members, row.count]) }],
        },
    ];
    if (quartile?.count) charts.push({
        title: 'Credibility score quartiles', type: 'boxplot', labels: ['Credibility'],
        series: [{ name: 'Club scores', values: [quartile.values] }],
    });
    return {
        kpis: [
            { label: 'Verified clubs', value: values.verified },
            { label: 'Active verified clubs', value: values.active },
            { label: 'New verified clubs', value: values.new_clubs, previous: values.previous_new_clubs },
            { label: 'Published club profiles', value: values.published },
            { label: 'Institutions represented', value: values.institutions },
            { label: 'Open verification cases', value: values.backlog },
            { label: 'Mean recorded credibility', value: values.credibility },
            { label: 'Open credibility disputes', value: values.disputes },
        ],
        charts,
        unavailable: [
            'Verification statuses represent current applications. Historical conversion requires dated status transitions.',
            'Club retention and past membership totals require historical membership snapshots.',
        ],
    };
}

async function verificationDetail(db: PoolClient, id: string): Promise<Detail | null> {
    const { rows: [app] } = await db.query(`
        SELECT v.club_name, v.college_name, v.college_id, v.club_category, v.status, v.submitted_at,
               v.reviewed_at, v.updated_at, v.updated_at::text AS version, v.verified_club_id, v.auth_user_id,
               v.college_city, v.college_state, v.college_contact_status, v.club_existence_confirmed,
               v.college_authorization_confirmed, v.representative_authority_confirmed,
               v.terms_version, v.privacy_policy_version, v.consent_recorded_at,
               v.college_website_url IS NOT NULL AS has_institution_link,
               v.club_website_url IS NOT NULL OR v.club_social_url IS NOT NULL AS has_club_reference,
               EXISTS (SELECT 1 FROM public.verified_clubs c WHERE c.auth_user_id = v.auth_user_id) AS existing_club
        FROM public.club_verification_requests v WHERE v.id = $1
    `, [id]);
    if (!app) return null;
    const choices = [...(verificationActions[app.status as ApplicationStatus] ?? [])];
    const checklistComplete = checksComplete(app);
    if (app.status === 'under_review' && checklistComplete) choices.push({
        id: 'mark-ready-for-promotion', label: 'Mark ready for promotion',
        impact: 'Confirms the application is ready for a separate promotion decision. The four institutional checks must already be complete.',
    });
    if (app.status === 'ready_for_promotion' && checklistComplete && !app.existing_club) choices.push(promotionAction);
    return {
        title: app.club_name,
        status: app.status,
        version: app.version,
        actions: choices,
        links: [
            { label: 'Club account', path: `/admin/users/club/${app.auth_user_id}` },
            ...(app.verified_club_id ? [{ label: 'Verified club', path: `/admin/clubs/${app.verified_club_id}` }] : []),
        ],
        tabs: [
            { title: 'Overview', rows: [{ 'Institution': app.college_name, 'Institution ID': app.college_id,
                'City': app.college_city, 'State': app.college_state, 'Category': app.club_category,
                'Submitted': app.submitted_at, 'Last reviewed': app.reviewed_at }] },
            { title: 'Verification evidence', rows: [{
                'College contact': app.college_contact_status, 'Club existence confirmed': app.club_existence_confirmed,
                'College authorization confirmed': app.college_authorization_confirmed,
                'Representative authority confirmed': app.representative_authority_confirmed,
                'Institution link submitted': app.has_institution_link, 'Club reference submitted': app.has_club_reference,
                'Consent recorded': app.consent_recorded_at, 'Terms version': app.terms_version,
                'Privacy policy version': app.privacy_policy_version,
            }] },
        ],
    };
}

async function disputeDetail(db: PoolClient, id: string): Promise<Detail | null> {
    const { rows: [row] } = await db.query(`
        SELECT c.name, a.club_id, a.appeal_status, a.created_at, a.reviewed_at, a.review_decision, coalesce(a.reviewed_at, a.created_at)::text AS version,
               a.ledger_id, l.source_action, l.status AS ledger_status, l.score_delta::float,
               jsonb_array_length(CASE WHEN jsonb_typeof(a.evidence_attachments) = 'array'
                   THEN a.evidence_attachments ELSE '[]'::jsonb END) AS attachments
        FROM public.club_credibility_appeals a
        JOIN public.verified_clubs c ON c.id = a.club_id
        JOIN public.club_credibility_ledger l ON l.id = a.ledger_id WHERE a.id = $1
    `, [id]);
    if (!row) return null;
    return {
        title: `${row.name} credibility appeal`, status: row.appeal_status, version: row.version, actions: [],
        links: [{ label: 'Club', path: `/admin/clubs/${row.club_id}` }],
        tabs: [{ title: 'Overview', rows: [{
            'Opened': row.created_at, 'Reviewed': row.reviewed_at, 'Decision': row.review_decision,
            'Evidence items': row.attachments, 'Ledger ID': row.ledger_id, 'Source': row.source_action,
            'Ledger status': row.ledger_status, 'Score change': row.score_delta,
        }] }],
    };
}

async function clubDetail(db: PoolClient, id: string): Promise<Detail | null> {
    if (!/^(?:(?:verification|dispute):)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return null;
    if (id.startsWith('verification:')) return verificationDetail(db, id.slice('verification:'.length));
    if (id.startsWith('dispute:')) return disputeDetail(db, id.slice('dispute:'.length));
    const { rows: [club] } = await db.query(`
        SELECT c.id, c.name, c.college_id, c.college_name, c.category, c.slug, c.auth_user_id,
               c.is_active, c.operating_status, c.publication_status, c.profile_visibility, c.recruitment_status,
               c.verified_at, c.created_at, c.updated_at, c.updated_at::text AS version,
               s.club_id AS snapshot_id, s.updated_at::text AS score_version,
               s.current_score::float, s.lifetime_score::float, s.recent_score::float,
               s.scoring_version, s.score_level, s.confidence_level, s.is_provisional, s.last_calculated_at,
               s.total_evidence_weight::float, s.dimensional_scores
        FROM public.verified_clubs c LEFT JOIN public.club_credibility_snapshots s ON s.club_id = c.id
        WHERE c.id = $1
    `, [id]);
    if (!club) return null;
    const { rows: verification } = await db.query<SafeRow>(`
        SELECT id AS "Application", status AS "Status", submitted_at AS "Submitted", reviewed_at AS "Reviewed"
        FROM public.club_verification_requests
        WHERE verified_club_id = $1 OR auth_user_id = $2 ORDER BY submitted_at DESC, id DESC LIMIT 20
    `, [id, club.auth_user_id]);
    const { rows: members } = await db.query<SafeRow>(`
        SELECT status AS "Status", access_role AS "Role", count(*)::int AS "Members"
        FROM public.club_memberships WHERE club_id = $1 GROUP BY 1,2 ORDER BY 1,2
    `, [id]);
    const { rows: events } = await db.query<SafeRow>(`
        SELECT id, title AS "Event", scope AS "Scope", status AS "Status", starts_at AS "Starts"
        FROM public.club_events WHERE club_id = $1 ORDER BY starts_at DESC, id DESC LIMIT 25
    `, [id]);
    const { rows: announcements } = await db.query<SafeRow>(`
        SELECT a.id AS "Announcement ID", a.status AS "Status", a.created_at AS "Created", a.updated_at AS "Updated",
            (SELECT count(*)::int FROM public.club_announcement_likes l WHERE l.announcement_id = a.id) AS "Likes"
        FROM public.club_announcements a WHERE a.club_id = $1 AND a.deleted_at IS NULL
        ORDER BY a.created_at DESC, a.id DESC LIMIT 25
    `, [id]);
    const { rows: certificates } = await db.query<SafeRow>(`
        SELECT certificate_type AS "Award category", count(*)::int AS "Issued",
               count(*) FILTER (WHERE is_revoked)::int AS "Revoked"
        FROM public.club_certificates WHERE club_id = $1 GROUP BY 1 ORDER BY 1
    `, [id]);
    const { rows: evidence } = await db.query<SafeRow>(`
        SELECT source_action AS "Source", outcome_quality::float AS "Quality", evidence_weight::float AS "Weight",
               score_before::float AS "Before", score_after::float AS "After", status AS "Status",
               scoring_version AS "Version", created_at AS "Recorded"
        FROM public.club_credibility_ledger WHERE club_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50
    `, [id]);
    const { rows: disputes } = await db.query<SafeRow>(`
        SELECT id, appeal_status AS "Status", ledger_id AS "Ledger reference", created_at AS "Opened", reviewed_at AS "Reviewed"
        FROM public.club_credibility_appeals WHERE club_id = $1 ORDER BY created_at DESC, id DESC LIMIT 25
    `, [id]);
    const dimensions = [
        ['Event delivery', 'eventDelivery'], ['Schedule reliability', 'scheduleReliability'],
        ['Communication', 'communication'], ['Participant experience', 'participantExperience'],
        ['Cancellation reliability', 'cancellationReliability'], ['Certificate integrity', 'certificateIntegrity'],
    ].map(([label, key]) => ({ Dimension: label!, Score: Number.isFinite(club.dimensional_scores?.[key!]) ? club.dimensional_scores[key!] : null }));
    return {
        title: club.name, status: club.is_active ? 'active' : 'inactive', version: club.score_version ?? club.version,
        links: [
            { label: 'Club account', path: `/admin/users/club/${club.auth_user_id}` },
            ...verification.map(row => ({ label: 'Verification application', path: `/admin/clubs/verification:${row.Application}` })),
            ...events.map(row => ({ label: String(row.Event), path: `/admin/events/${row.id}` })),
            ...disputes.map(row => ({ label: 'Credibility appeal', path: `/admin/clubs/dispute:${row.id}` })),
        ],
        actions: club.snapshot_id ? [{
            id: 'recalculate-credibility', label: 'Recalculate credibility',
            impact: 'Recomputes the recorded club score from confirmed evidence. The club’s score, tier and event creation eligibility can change.',
        }] : [],
        tabs: [
            { title: 'Overview', rows: [{
                'Institution': club.college_name, 'Category': club.category, 'Operating status': club.operating_status,
                'Publication': club.publication_status, 'Visibility': club.profile_visibility, 'Recruitment': club.recruitment_status,
                'Verified': club.verified_at, 'Created': club.created_at, 'Updated': club.updated_at,
            }] },
            { title: 'Verification', rows: verification },
            { title: 'Members', rows: members },
            { title: 'College chapter', rows: [{ 'Institution ID': club.college_id, 'Institution': club.college_name }] },
            { title: 'Events', rows: events },
            { title: 'Announcements', rows: announcements },
            { title: 'Certificates', rows: certificates },
            { title: 'Credibility', rows: club.snapshot_id ? [{
                'Score': club.current_score, 'Lifetime': club.lifetime_score, 'Recent': club.recent_score,
                'Tier': club.score_level, 'Confidence': club.confidence_level, 'Provisional': club.is_provisional,
                'Version': club.scoring_version, 'Calculated': club.last_calculated_at, 'Evidence weight': club.total_evidence_weight,
                'Lifetime blend %': DEFAULT_SCORING_CONFIG.lifetimeBlend * 100, 'Recent blend %': DEFAULT_SCORING_CONFIG.recentBlend * 100,
                'Recent window days': DEFAULT_SCORING_CONFIG.recencyWindowDays,
            }, ...dimensions] : [] },
            { title: 'Credibility history', rows: evidence },
            { title: 'Disputes', rows: disputes },
        ],
    };
}

async function clubAction(db: PoolClient, id: string, action: string, input: ActionInput) {
    if (id.startsWith('verification:')) {
        try {
            return await reviewClubApplication(db, id.slice('verification:'.length), action, input.version);
        } catch (error) {
            if (error instanceof ClubApplicationReviewError) throw new ManagementError(error.status, error.message);
            throw error;
        }
    }
    if (action !== 'recalculate-credibility' || id.includes(':')) throw new ManagementError(409, 'This operation is unavailable for the selected record.');
    const { rows: [snapshot] } = await db.query<{ version: string }>(`
        SELECT updated_at::text AS version FROM public.club_credibility_snapshots
        WHERE club_id = $1 FOR UPDATE
    `, [id]);
    if (!snapshot || snapshot.version !== input.version) throw new ManagementError(409, 'The credibility snapshot changed. Refresh before recalculating.');
    await ClubCredibilityService.recalculateSnapshot(id, db);
    return 'Credibility recalculated from confirmed evidence.';
}

export const clubsDomain: Domain = {
    directory, views: { verifications: verificationDirectory, disputes: disputeDirectory },
    summary: clubSummary, detail: clubDetail, act: clubAction,
};
