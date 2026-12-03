import type { PoolClient } from 'pg';
import { OBSERVED_ATTENDANCE } from '../events/eventRecordMetrics.js';
import { distribution, reportingRange, timeSeries } from './clubEventMetrics.js';
import type { Cell, Detail, Domain, Filters } from './types.js';

const eventRecords = (calendar: boolean) => `
    SELECT e.id::text AS id, e.title,
           e.status, e.scope AS "group", ${calendar ? 'e.starts_at' : 'e.created_at'} AS created,
           jsonb_build_object(
               'Organizer', c.name, 'Institution', c.college_name, 'Starts', e.starts_at, 'Ends', e.ends_at,
               'Location type', e.location_type, 'Capacity', e.capacity, 'Updated', e.updated_at,
               'Registered or attended', (SELECT count(*)::int FROM public.club_event_registrations r
                    WHERE r.event_id = e.id AND r.status IN ('registered','attended')),
               'Attended', (SELECT count(*)::int FROM public.club_event_registrations r WHERE r.event_id = e.id AND ${OBSERVED_ATTENDANCE}),
               'Certificates', (SELECT count(*)::int FROM public.club_certificates s WHERE s.event_id = e.id)
           ) AS fields
    FROM public.club_events e
    JOIN public.verified_clubs c ON c.id = e.club_id
`;

type CountRow = { label: string; count: number };
type SafeRow = Record<string, Cell>;

const phases = ['draft', 'published', 'completed', 'cancelled'];
const phaseLabels = ['Draft', 'Published', 'Completed', 'Cancelled'];

async function eventSummary(db: PoolClient, filters: Filters) {
    const range = reportingRange(filters);
    const timezone = filters.timezone ?? 'UTC';
    const timezoneLabel = timezone === 'Asia/Kolkata' ? 'IST' : 'UTC';
    const { rows: [eventCounts] } = await db.query(`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE status = 'draft')::int AS draft,
               count(*) FILTER (WHERE status = 'published' AND starts_at > now())::int AS upcoming,
               count(*) FILTER (WHERE status = 'published' AND starts_at <= now() AND ends_at > now())::int AS ongoing,
               count(*) FILTER (WHERE status = 'completed')::int AS completed,
               count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
        FROM public.club_events
    `);
    const { rows: [registrations] } = await db.query(`
        SELECT count(*) FILTER (WHERE created_at >= $1 AND created_at < $2)::int AS applications,
               count(*) FILTER (WHERE created_at >= $3 AND created_at < $1)::int AS previous,
               count(*) FILTER (WHERE created_at >= $1 AND created_at < $2 AND ${OBSERVED_ATTENDANCE})::int AS attended
        FROM public.club_event_registrations
        WHERE created_at >= $3 AND created_at < $2
    `, range);
    const participation = await db.query<{ label: string; attended: number; unchecked: number }>(`
        WITH attendees AS (
            SELECT e.scope AS label, r.status, r.checked_in_at
            FROM public.club_events e JOIN public.club_event_registrations r ON r.event_id = e.id
            WHERE e.status = 'completed' AND coalesce(e.ends_at,e.starts_at) >= $1
                  AND coalesce(e.ends_at,e.starts_at) < $2
        )
        SELECT label, count(*) FILTER (WHERE ${OBSERVED_ATTENDANCE})::int AS attended,
               count(*) FILTER (WHERE status = 'registered' AND checked_in_at IS NULL)::int AS unchecked
        FROM attendees GROUP BY label ORDER BY label
    `, range.slice(0, 2));
    const scopes = await db.query<CountRow>(`
        SELECT e.scope AS label, count(*)::int AS count
        FROM public.club_event_registrations r JOIN public.club_events e ON e.id = r.event_id
        WHERE r.created_at >= $1 AND r.created_at < $2
        GROUP BY e.scope ORDER BY e.scope
    `, range.slice(0, 2));
    const organizerPerformance = await db.query<CountRow>(`
        SELECT c.name AS label, count(*)::int AS count
        FROM public.club_event_registrations r JOIN public.verified_clubs c ON c.id = r.club_id
        WHERE r.created_at >= $1 AND r.created_at < $2
        GROUP BY c.id, c.name ORDER BY count DESC, c.id LIMIT 15
    `, range.slice(0, 2));
    const utilization = await db.query<CountRow>(`
        WITH capacity AS (
            SELECT e.id, (100.0 * greatest(e.registered_count, (SELECT count(*) FROM public.club_event_registrations r
                       WHERE r.event_id = e.id AND r.status NOT IN ('cancelled','rejected'))) / e.capacity) AS used
            FROM public.club_events e
            WHERE e.starts_at >= $1 AND e.starts_at < $2
                AND e.status IN ('published','completed') AND e.capacity > 0
        )
        SELECT bins.label, count(capacity.id)::int AS count
        FROM (VALUES (0,25,'0–<25%'),(25,50,'25–<50%'),(50,75,'50–<75%'),
                     (75,100,'75–<100%'),(100,NULL,'100% or more')) bins(lo,hi,label)
        LEFT JOIN capacity ON capacity.used >= bins.lo AND (bins.hi IS NULL OR capacity.used < bins.hi)
        GROUP BY bins.label,bins.lo ORDER BY bins.lo
    `, range.slice(0, 2));

    const lifecycle = await timeSeries(db, range, `
        SELECT created_at AS occurred, CASE status
            ${phases.map((phase, index) => `WHEN '${phase}' THEN ${index}`).join(' ')}
        END AS series FROM public.club_events
    `, `Event creation by current state (${timezoneLabel})`, phaseLabels, timezone, 'area');
    const velocity = await timeSeries(db, range, `
        SELECT created_at AS occurred, 0 AS series FROM public.club_event_registrations
        UNION ALL
        SELECT checked_in_at, 1 FROM public.club_event_registrations WHERE checked_in_at IS NOT NULL
    `, `Applications and recorded check-ins (${timezoneLabel})`, ['Applications', 'Check-ins'], timezone);
    const engagement = await timeSeries(db, range, `
        SELECT created_at AS occurred, 0 AS series FROM public.club_event_likes
        UNION ALL
        SELECT created_at, 1 FROM public.club_event_shares
    `, `Recorded likes and shares (${timezoneLabel})`, ['Likes', 'Shares'], timezone);
    const schedule = await db.query<{ hour: number; weekday: number; count: number }>(`
        SELECT extract(hour FROM starts_at AT TIME ZONE $3)::int AS hour,
               extract(isodow FROM starts_at AT TIME ZONE $3)::int - 1 AS weekday,
               count(*)::int AS count
        FROM public.club_events WHERE status IN ('published','completed') AND starts_at >= $1 AND starts_at < $2
        GROUP BY 1,2 ORDER BY 2,1
    `, [range[0], range[1], timezone]);
    return {
        kpis: [
            { label: 'Total events', value: eventCounts.total },
            { label: 'Drafts', value: eventCounts.draft },
            { label: 'Upcoming published', value: eventCounts.upcoming },
            { label: 'Ongoing with end times', value: eventCounts.ongoing },
            { label: 'Completed', value: eventCounts.completed },
            { label: 'Cancelled', value: eventCounts.cancelled },
            { label: 'Registration records', value: registrations.applications, previous: registrations.previous },
            { label: 'Attendance within registration cohort', value: registrations.applications
                ? `${(100 * registrations.attended / registrations.applications).toFixed(1)}%` : null },
        ],
        charts: [
            lifecycle, velocity, distribution('Registrations by event scope', 'treemap', 'Registrations', scopes.rows),
            {
                title: 'Completed events attendance by scope',
                type: 'stacked_bar' as const, labels: participation.rows.map(row => row.label),
                series: [
                    { name: 'Attended or checked in', values: participation.rows.map(row => row.attended) },
                    { name: 'Still registered without check-in', values: participation.rows.map(row => row.unchecked) },
                ],
            },
            {
                title: `Event scheduling by weekday and hour (${timezoneLabel})`, type: 'heatmap' as const,
                labels: Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`),
                rowLabels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
                series: [{ name: 'Scheduled events', values: schedule.rows.map(row => [row.hour, row.weekday, row.count]) }],
            },
            engagement,
            distribution('Capacity utilization for events with limits', 'bar', 'Events', utilization.rows),
            distribution('Registration records by leading organizers', 'horizontal_bar', 'Registrations', organizerPerformance.rows),
        ],
        unavailable: [
            'Views, registration starts, abandonment and attributable referrals lack a reliable per-event funnel.',
            'Event scope is recorded. An event-specific category and a report queue are unavailable.',
            'Event creation shows the current status of records created in each bucket. Historical status changes are unavailable for some events.',
        ],
    };
}

async function eventDetail(db: PoolClient, id: string): Promise<Detail | null> {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return null;
    const { rows: [event] } = await db.query(`
        SELECT e.id, e.club_id, c.name AS organizer, c.college_name, c.is_active AS organizer_active,
               e.title, e.summary, e.status, e.scope, e.slug, e.location_type, e.eligibility,
               e.capacity, e.starts_at, e.ends_at, e.timezone, e.published_at, e.created_at, e.updated_at,
               e.updated_at::text AS version,
               e.is_team_event, e.min_team_size, e.max_team_size,
               e.registered_count AS stored_registrations,
               CASE
                   WHEN e.status <> 'published' THEN e.status
                   WHEN e.starts_at > now() THEN 'upcoming'
                   WHEN e.ends_at > now() THEN 'ongoing'
                   WHEN e.ends_at <= now() THEN 'past scheduled end'
                   ELSE 'no scheduled end'
               END AS scheduling_state
        FROM public.club_events e JOIN public.verified_clubs c ON c.id = e.club_id
        WHERE e.id = $1
    `, [id]);
    if (!event) return null;
    const { rows: [counts] } = await db.query(`
        SELECT count(*)::int AS applications,
               count(*) FILTER (WHERE status IN ('registered','attended'))::int AS accepted,
               count(*) FILTER (WHERE ${OBSERVED_ATTENDANCE})::int AS attendance,
               count(*) FILTER (WHERE status = 'registered' AND checked_in_at IS NULL)::int AS unchecked,
               count(*) FILTER (WHERE form_version_id IS NULL)::int AS without_form_version,
               count(*) FILTER (WHERE is_attendee_under_18 IS TRUE AND guardian_consent_status <> 'verified'
                   AND status IN ('registered','attended'))::int AS accepted_pending_guardian
        FROM public.club_event_registrations WHERE event_id = $1
    `, [id]);
    const { rows: forms } = await db.query<SafeRow>(`
        SELECT v.version_number AS "Version", (f.published_version_id = v.id) AS "Published version",
               (f.current_draft_version_id = v.id) AS "Draft version", f.status AS "Form status",
               v.created_at AS "Version created", f.published_at AS "Form published"
        FROM public.club_event_forms f JOIN public.club_event_form_versions v ON v.form_id = f.id
        WHERE f.event_id = $1 ORDER BY v.version_number DESC, v.id DESC LIMIT 25
    `, [id]);
    const { rows: participants } = await db.query<SafeRow>(`
        SELECT id AS "Application ID", user_id AS "Account ID", status AS "Status", registered_at AS "Registered",
               checked_in_at AS "Checked in", (team_id IS NOT NULL) AS "Team entry"
        FROM public.club_event_registrations WHERE event_id = $1
        ORDER BY registered_at DESC, id DESC LIMIT 50
    `, [id]);
    const { rows: stages } = await db.query<SafeRow>(`
        SELECT name AS "Stage", status AS "Status", action_type AS "Action", starts_at AS "Starts", ends_at AS "Ends",
            (SELECT count(*)::int FROM public.club_event_stage_submissions t WHERE t.stage_id = s.id) AS "Submissions"
        FROM public.club_event_stages s WHERE s.event_id = $1
        ORDER BY stage_order, s.id LIMIT 30
    `, [id]);
    const { rows: shares } = await db.query<SafeRow>(`
        SELECT share_type AS "Share channel", count(*)::int AS "Shares" FROM public.club_event_shares
        WHERE event_id = $1 GROUP BY share_type ORDER BY share_type
    `, [id]);
    const { rows: [engagement] } = await db.query(`
        SELECT count(*)::int AS likes FROM public.club_event_likes WHERE event_id = $1
    `, [id]);
    const { rows: certificates } = await db.query<SafeRow>(`
        SELECT certificate_type AS "Award category", count(*)::int AS "Issued",
            count(*) FILTER (WHERE is_revoked)::int AS "Revoked"
        FROM public.club_certificates WHERE event_id = $1 GROUP BY certificate_type ORDER BY certificate_type
    `, [id]);
    const { rows: jobs } = await db.query<SafeRow>(`
        SELECT status AS "Status", count(*)::int AS "Batches", coalesce(sum(successful_count),0)::int AS "Generated",
               coalesce(sum(failed_count),0)::int AS "Failed"
        FROM public.certificate_batches WHERE event_id = $1 GROUP BY status ORDER BY status
    `, [id]);
    const { rows: history } = await db.query<SafeRow>(`
        SELECT action AS "Action", entity_type AS "Entity", created_at AS "Recorded"
        FROM public.club_event_audit_logs WHERE event_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50
    `, [id]);
    return {
        title: event.title, status: event.status, version: event.version, actions: [],
        links: [{ label: 'Organizer', path: `/admin/clubs/${event.club_id}` }],
        tabs: [
            { title: 'Overview', rows: [{
                'Organizer': event.organizer, 'Organizer active': event.organizer_active, 'Institution': event.college_name,
                'Scope': event.scope, 'Publication': event.status, 'Schedule': event.scheduling_state, 'Summary': event.summary,
                'Starts': event.starts_at, 'Ends': event.ends_at, 'Timezone': event.timezone, 'Location type': event.location_type,
                'Capacity': event.capacity, 'Published': event.published_at, 'Created': event.created_at, 'Updated': event.updated_at,
            }] },
            { title: 'Registration form', rows: forms },
            { title: 'Recent participants', rows: participants },
            { title: 'Attendance', rows: [{ 'Applications': counts.applications, 'Registered or attended': counts.accepted,
                'Attended or checked in': counts.attendance, 'Registered without recorded check-in': counts.unchecked }] },
            { title: 'Eligibility', rows: [{ 'Event policy': event.eligibility, 'Team event': event.is_team_event,
                'Minimum team size': event.is_team_event ? event.min_team_size : null,
                'Maximum team size': event.is_team_event ? event.max_team_size : null }, ...stages] },
            { title: 'Engagement', rows: [{ 'Likes': engagement.likes }, ...shares] },
            { title: 'Certificates', rows: [...certificates, ...jobs] },
            { title: 'Registration integrity', rows: [{
                'Application rows': counts.applications, 'Stored registered counter': event.stored_registrations,
                'Accepted application rows': counts.accepted, 'Rows without a form version': counts.without_form_version,
                'Accepted minor rows without confirmed consent': counts.accepted_pending_guardian,
            }] },
            { title: 'Activity history', rows: history },
        ],
    };
}

export const eventsDomain: Domain = {
    directory: eventRecords(false), views: { calendar: eventRecords(true) },
    summary: eventSummary, detail: eventDetail,
};
