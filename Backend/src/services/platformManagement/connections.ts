import type { PoolClient } from "pg";
import { educatorPlatforms, registrationPlatforms } from "../../../../shared/educatorPlatforms.js";
import { getProfileFetchProviders } from "../../Routes/portals/portals.js";
import { getSupportedPlatforms } from "../verification/adapters/adapterRegistry.js";
import { ManagementError, type ActionInput, type Cell, type Detail, type Domain } from "./types.js";

const personalVerificationProviders = new Set(getSupportedPlatforms());
const creatorVerificationProviders = new Set<string>(registrationPlatforms);
const providers = [
    ...[...new Set([...getProfileFetchProviders(), ...personalVerificationProviders])].map((provider) => [
        "personal", provider, personalVerificationProviders.has(provider) ? "Ownership adapter" : "Profile fetch adapter",
    ] as const),
    ...Object.keys(educatorPlatforms).map((provider) => [
        "creator", provider, creatorVerificationProviders.has(provider) ? "Registration provider" : "Catalogue entry",
    ] as const),
];
// Registry and creator catalogue identifiers use lowercase slug characters only.
const providerRows = providers.map(([account, provider, capability]) => {
    if (!/^[a-z0-9-]+$/.test(provider)) throw new Error("Invalid provider registry slug.");
    return `('${account}','${provider}','${capability}')`;
}).join(", ");

const personalConnections = `
    SELECT l.id, l.user_id AS owner_id, 'personal'::text AS account_type,
           LOWER(TRIM(l.portal)) AS provider, LOWER(TRIM(l.portal_username)) AS match_reference,
           CASE WHEN l.is_public IS DISTINCT FROM false AND l.portal_username ~ '^@?[[:alnum:]_.:/-]{1,100}$'
                     AND l.portal_username NOT LIKE '%://%' THEN l.portal_username END AS reference,
           l.ownership_status::text AS ownership, l.last_sync_status::text AS latest_sync,
           CASE WHEN l.last_sync_status = 'valid' AND (l.sync_status = 'SYNCED' OR l.last_sync_at>l.created_at)
                THEN l.last_sync_at END AS recorded_success,
           CASE WHEN l.last_sync_status IN ('broken','error') OR l.sync_status = 'SYNCED'
                     OR l.last_sync_at>l.created_at
                THEN l.last_sync_at END AS recorded_attempt,
           l.created_at, l.updated_at
    FROM public.user_links l
`;

const creatorConnections = `
    SELECT p.id, p.educator_id AS owner_id, 'creator'::text AS account_type, p.platform AS provider,
           TRIM(p.reference) AS match_reference,
           CASE WHEN COALESCE(v.profile_metadata->>'handle',p.reference) ~ '^@?[[:alnum:]_.:/-]{1,100}$'
                     AND COALESCE(v.profile_metadata->>'handle',p.reference) NOT LIKE '%://%'
                THEN COALESCE(v.profile_metadata->>'handle',p.reference) END AS reference,
           CASE WHEN v.platform_account_id IS NOT NULL THEN 'VERIFIED'
                WHEN c.expires_at > CURRENT_TIMESTAMP THEN 'VERIFICATION_PENDING'
                ELSE 'UNVERIFIED' END AS ownership, NULL::text AS latest_sync,
           CASE WHEN v.profile_metadata->>'syncedAt' ~ '^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T[0-9:.]+Z$'
                THEN CAST(v.profile_metadata->>'syncedAt' AS timestamptz) END AS recorded_success,
           NULL::timestamptz AS recorded_attempt, p.created_at, NULL::timestamptz AS updated_at
    FROM public.educator_platform_accounts p
    LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id=p.id
    LEFT JOIN public.educator_ownership_challenges c ON c.platform_account_id=p.id
`;

const connections = `${personalConnections} UNION ALL ${creatorConnections}`;
const connectionProjection = `
    account_type || ':' || id::text AS id,
    COALESCE(reference,provider || ' profile') AS title,
    ownership AS status, provider AS "group", created_at AS created,
    jsonb_build_object('Account type',account_type,'Account ID',owner_id,
        'Latest sync',latest_sync,'Recorded successful refresh',recorded_success) AS fields
`;

const sharedReferences = `
    SELECT account_type, provider, match_reference, COUNT(DISTINCT owner_id)::int AS account_count
    FROM connections
    WHERE match_reference <> ''
    GROUP BY account_type,provider,match_reference
    HAVING COUNT(DISTINCT owner_id)>1
`;

const providerInventory = `
    WITH registry(account_type, provider, capability) AS (VALUES ${providerRows}),
    inventory AS (
        SELECT account_type,provider, COUNT(*)::int AS connections,
               COUNT(*) FILTER (WHERE ownership='VERIFIED')::int AS verified,
               CASE WHEN account_type='personal'
                    THEN COUNT(*) FILTER (WHERE latest_sync IN ('broken','error'))::int END AS stored_errors,
               CASE WHEN account_type='personal'
                    THEN COUNT(*) FILTER (WHERE recorded_success IS NOT NULL)::int END AS stored_valid,
               MAX(recorded_success) AS last_success
        FROM (${connections}) c
        GROUP BY account_type,provider
    )
    SELECT 'provider:' || COALESCE(i.account_type,r.account_type) || ':' || COALESCE(i.provider,r.provider) AS id,
           COALESCE(i.provider,r.provider) AS title,
           COALESCE(r.capability, 'Observed provider') AS status,
           COALESCE(i.account_type,r.account_type) AS "group",
           NULL::timestamptz AS created,
           jsonb_build_object('Connections',COALESCE(i.connections,0),
               'Verified',COALESCE(i.verified,0),'Recorded error states',i.stored_errors,
               'Recorded valid states',i.stored_valid,'Latest recorded successful refresh',i.last_success) AS fields
    FROM inventory i FULL JOIN registry r USING (account_type,provider)
`;

function safeProfileUrl(value: string | null, provider: string): string | null {
    if (!value || value.length > 1024) return null;
    try {
        const url = new URL(value);
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
        // Facebook's canonical profile.php form uses an ID in the query string.
        const facebookID = provider === "facebook" && ["facebook.com", "www.facebook.com"].includes(url.hostname)
            && url.pathname === "/profile.php" ? url.searchParams.get("id") : null;
        url.search = facebookID && /^\d{1,30}$/.test(facebookID) ? `?id=${facebookID}` : "";
        url.hash = "";
        return url.href;
    } catch {
        return null;
    }
}

interface ConnectionRecord {
    id: string;
    owner_id: string;
    account_type: "personal" | "creator";
    provider: string;
    match_reference: string;
    reference: string | null;
    ownership: string;
    latest_sync: string | null;
    recorded_success: Date | null;
    recorded_attempt: Date | null;
    created_at: Date;
    profile_url: string | null;
    version: string;
    verified_at: Date | null;
    verification_method: string | null;
    external_id: string | null;
    publicly_visible: boolean;
    is_primary: boolean | null;
    provider_snapshot: boolean | null;
    audience: string | null;
    audience_metric: string | null;
    audience_status: string | null;
}

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const connectionID = new RegExp(`^(personal|creator):(${uuid})$`, "i");
const providerID = /^provider:(personal|creator):[a-z0-9-]{1,50}$/;
const reverificationAction = {
    id: "request-reverification",
    label: "Request reverification",
    impact: "Adds an in-app notification for this Personal account. The connected profile and current eligibility stay unchanged.",
};
const canRequestOwnershipProof = new Set(["CONNECTED_UNVERIFIED", "VERIFICATION_PENDING", "VERIFICATION_FAILED", "REVOKED"]);
const eligibleForReverification = (provider: string, status: string) =>
    personalVerificationProviders.has(provider) && canRequestOwnershipProof.has(status);
const timestamp = (value: Date | null) => value?.toISOString() ?? null;

async function connectionDetail(db: PoolClient, id: string): Promise<Detail | null> {
    const parsed = connectionID.exec(id);
    if (!parsed || !["personal","creator"].includes(parsed[1] ?? "")) return null;
    const isPersonal = parsed[1] === "personal";
    const linkID = parsed[2];
    const selected = isPersonal ? `
        SELECT c.*, CASE WHEN l.is_public IS DISTINCT FROM false THEN l.link END AS profile_url,
               l.updated_at::text AS version, l.verified_at, l.verification_method, NULL::text AS external_id,
               l.is_public IS DISTINCT FROM false AS publicly_visible, NULL::boolean AS is_primary,
               COALESCE((l.leaderboard_snapshot->>'handle')=l.portal_username
                   AND (l.leaderboard_snapshot->>'portal')=LOWER(TRIM(l.portal))
                   AND l.leaderboard_snapshot#>>'{profile,success}'='true',false) AS provider_snapshot,
               NULL::text AS audience, NULL::text AS audience_metric, NULL::text AS audience_status
        FROM (${personalConnections}) c JOIN public.user_links l ON l.id=c.id
        WHERE c.id=$1::uuid
    ` : `
        SELECT c.*, CASE WHEN p.show_on_public_profile OR a.primary_platform_id=p.id
                          THEN v.canonical_url END AS profile_url,
               COALESCE(v.verified_at,p.created_at)::text AS version, v.verified_at,
               NULL::text AS verification_method, v.external_id,
               COALESCE(p.show_on_public_profile OR a.primary_platform_id=p.id,false) AS publicly_visible,
               a.primary_platform_id=p.id AS is_primary, NULL::boolean AS provider_snapshot,
               CASE WHEN jsonb_typeof(v.profile_metadata->'count')='number'
                    THEN v.profile_metadata->>'count' END AS audience,
               CASE WHEN v.profile_metadata->>'metric' IN ('subscribers','followers')
                    THEN v.profile_metadata->>'metric' END AS audience_metric,
               CASE WHEN v.profile_metadata->>'countStatus' IN ('approximate','available','hidden','unavailable')
                    THEN v.profile_metadata->>'countStatus' END AS audience_status
        FROM (${creatorConnections}) c JOIN public.educator_platform_accounts p ON p.id=c.id
        JOIN public.educator_accounts a ON a.id=p.educator_id
        LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id=p.id
        WHERE c.id=$1::uuid
    `;
    const { rows: [record] } = await db.query<ConnectionRecord>(selected, [linkID]);
    if (!record) return null;

    const profileRows: Record<string, Cell>[] = [{
        "Connection ID": record.id,
        "Account ID": record.owner_id,
        "Account type": record.account_type,
        Provider: record.provider,
        Reference: record.reference,
        "Public profile URL": safeProfileUrl(record.profile_url, record.provider),
        "Linked at": timestamp(record.created_at),
        ...(isPersonal ? {} : { "Primary platform": record.is_primary }),
    }];
    const ownershipRows: Record<string, Cell>[] = [{
        "Ownership state": record.ownership,
        "Verified at": timestamp(record.verified_at),
        "Verification method": record.verification_method,
        ...(isPersonal ? {} : { "Provider account ID": record.external_id }),
    }];
    const attempts = isPersonal ? await db.query<{
        status: string; attempts: number; created_at: Date; last_attempt_at: Date | null;
    }>(`
        SELECT status, attempts, created_at, last_attempt_at
        FROM public.platform_verification_challenges
        WHERE user_id=$1 AND link_id=$2 ORDER BY created_at DESC,id DESC LIMIT 25
    `, [record.owner_id, record.id]) : { rows: [] };
    const related = await db.query<{
        id: string; owner_id: string; status: string; candidate_count: string; created_at: Date;
    }>(`
        SELECT id::text,owner_id::text,ownership AS status,COUNT(*) OVER () AS candidate_count,created_at
        FROM (${isPersonal ? personalConnections : creatorConnections}) c
        WHERE c.provider=$1 AND c.match_reference=$2 AND c.owner_id<>$3::uuid AND c.match_reference<>''
        ORDER BY c.created_at DESC,c.id LIMIT 25
    `, [record.provider, record.match_reference, record.owner_id]);
    const syncHistory = isPersonal ? await db.query<{
        occurred_at: Date; status: string | null; duration_ms: number | null;
    }>(`
        SELECT occurred_at, metadata->>'syncStatus' AS status, duration_ms
        FROM orbix_analytics.analytics_events
        WHERE event_name='developer.platform.synced' AND entity_type='connected_profile'
          AND entity_ref=$1 AND actor_type='personal' AND actor_ref=$2
          AND occurred_at>=now()-interval '90 days'
        ORDER BY occurred_at DESC,sequence_id DESC LIMIT 25
    `, [record.id, record.owner_id]) : { rows: [] };
    const tabs: Detail["tabs"] = [
        { title: "Overview", rows: profileRows },
        { title: "Ownership Verification", rows: ownershipRows },
        { title: "Synchronization", rows: [{
            "Latest stored sync state": record.latest_sync,
            "Latest recorded success": timestamp(record.recorded_success),
            "Latest recorded attempt": timestamp(record.recorded_attempt),
        }] },
        { title: "Shared Reference Signals", rows: related.rows.map((other) => ({
            "Related connection": other.id, "Account ID": other.owner_id, "Recorded ownership": other.status,
            "Linked at": timestamp(other.created_at), "Other connection records": Number(other.candidate_count),
        })) },
    ];
    if (isPersonal) {
        tabs.push(
            { title: "Verification Attempts", rows: attempts.rows.map((attempt) => ({
                Status: attempt.status, Attempts: attempt.attempts, "Created at": timestamp(attempt.created_at),
                "Last attempted at": timestamp(attempt.last_attempt_at),
            })) },
            { title: "Recorded Sync Attempts", rows: syncHistory.rows.map((attempt) => ({
                "Recorded at": timestamp(attempt.occurred_at), Status: attempt.status,
                "Duration (ms)": attempt.duration_ms,
            })) },
            { title: "Score Contribution", rows: [{
                "Ownership and visibility eligible": record.ownership === "VERIFIED" && record.publicly_visible,
                "Matching provider snapshot present": record.provider_snapshot,
                "Individual score attribution": null,
            }] },
        );
    } else {
        tabs.push({ title: "Platform Metrics", rows: [{
            "Latest recorded count": record.audience === null ? null : Number(record.audience),
            Metric: record.audience_metric, "Count status": record.audience_status,
        }] });
    }
    const links: Detail["links"] = [
        {
            label: "Orbix account",
            path: isPersonal ? `/admin/users/personal/${record.owner_id}` : `/admin/creators/${record.owner_id}`,
        },
        { label: "Provider information", path: `/admin/connected-profiles/records/${encodeURIComponent(`provider:${record.account_type}:${record.provider}`)}` },
        ...related.rows.map((other) => ({
            label: `Shared reference · ${other.id}`,
            path: `/admin/connected-profiles/records/${encodeURIComponent(`${record.account_type}:${other.id}`)}`,
        })),
    ];
    if (isPersonal) links.splice(1, 0, {
        label: "Developer score", path: `/admin/leaderboards/developers/${record.owner_id}`,
    });
    return {
        title: record.reference ?? `${record.provider} profile`,
        status: record.ownership,
        version: record.version,
        tabs,
        links,
        actions: isPersonal && eligibleForReverification(record.provider,record.ownership) ? [reverificationAction] : [],
    };
}

async function providerDetail(db: PoolClient, id: string): Promise<Detail | null> {
    const { rows: [row] } = await db.query<{ title: string; status: string; group: string; fields: Record<string, Cell> }>(
        `SELECT title,status,"group",fields FROM (${providerInventory}) p WHERE id=$1`, [id],
    );
    if (!row) return null;

    const result = row.group === "personal" ? await syncTelemetry(db, null, null, row.title) : null;
    const recordedSamples = result?.totals.sample_count ?? null;
    const rows: Record<string, Cell>[] = [{
        ...row.fields,
        "Account type": row.group,
        "Telemetry samples in latest 30 days": recordedSamples,
        "Last successful recorded telemetry": timestamp(result?.totals.last_success ?? null),
        "API quota": null,
    }];
    return {
        title: row.title,
        status: row.status,
        version: id,
        tabs: [
            { title: "Provider Overview", rows },
            { title: "Synchronization Telemetry", rows: (result?.daily ?? []).map((day) => ({
                Date: day.day, Successful: day.success, Failed: day.failed, Unknown: day.unknown,
            })) },
        ],
        links: [],
        actions: [],
    };
}

interface SyncDay { day: string; success: number; failed: number; unknown: number }
interface SyncTotals {
    sample_count: number;
    last_success: Date | null;
    latency: number[] | null;
}
async function syncTelemetry(db: PoolClient, from: string | null, to: string | null, provider: string | null = null) {
    const { rows } = await db.query<SyncDay & SyncTotals>(`
        WITH samples AS (
            SELECT occurred_at,
                CASE WHEN metadata->>'syncStatus' IN ('valid','SYNCED') THEN 'success'
                     WHEN metadata->>'syncStatus' IN ('error','broken','SYNC_FAILED','PROFILE_UNAVAILABLE')
                     THEN 'failed' ELSE 'unknown' END AS outcome,
                duration_ms
            FROM orbix_analytics.analytics_events
            WHERE event_name='developer.platform.synced'
              AND occurred_at >= COALESCE($1::timestamptz,now() - interval '30 days')
              AND occurred_at < COALESCE($2::timestamptz,now())
              AND ($3::text IS NULL OR metadata->>'portal'=$3)
        ), daily AS (
            SELECT to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
                   COUNT(*) FILTER (WHERE outcome='success')::int AS success,
                   COUNT(*) FILTER (WHERE outcome='failed')::int AS failed,
                   COUNT(*) FILTER (WHERE outcome='unknown')::int AS unknown
            FROM samples GROUP BY 1
        ), totals AS (
            SELECT count(*)::int AS sample_count, MAX(occurred_at) FILTER (WHERE outcome='success') AS last_success,
                   percentile_disc(ARRAY[0,0.25,0.5,0.75,1]::double precision[])
                     WITHIN GROUP (ORDER BY duration_ms) AS latency
            FROM samples
        )
        SELECT day,success,failed,unknown,sample_count,last_success,latency
        FROM totals LEFT JOIN daily ON true ORDER BY day
    `, [from, to, provider]);
    return {
        daily: rows.flatMap((row) => row.day ? [row] : []),
        totals: rows[0] ?? { sample_count: 0, last_success: null, latency: null },
    };
}

async function requestReverification(db: PoolClient, id: string, action: string, input: ActionInput): Promise<string> {
    const parsed = connectionID.exec(id);
    if (parsed?.[1] !== "personal" || action !== reverificationAction.id) throw new ManagementError(404, "Unknown connection operation.");
    const { rows: [link] } = await db.query<{
        id: string; user_id: string; portal: string; ownership_status: string; version: string;
    }>(`
        SELECT id,user_id,LOWER(TRIM(portal)) AS portal,ownership_status,updated_at::text AS version
        FROM public.user_links WHERE id=$1::uuid FOR UPDATE
    `, [parsed[2]]);
    if (!link) throw new ManagementError(404, "Connection unavailable.");
    if (link.version !== input.version || !eligibleForReverification(link.portal,link.ownership_status)) {
        throw new ManagementError(409, "The connection changed. Refresh its details and try again.");
    }

    // The notification reader supports legacy username lookup. For UUID-addressed
    // notices use a reference containing a colon, which cannot be a public username.
    const { rowCount } = await db.query(`
        INSERT INTO public.user_notifications
            (user_id,recipient_id,username,title,body,type,notification_type,idempotency_key)
        SELECT $1::uuid,$1::uuid,'orbix-notice:' || ($1::uuid)::text,$2,$3,
               'platform_reverification','platform_reverification','connected-profile:reverify:' || $4::text
                 || ':' || to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM-DD')
        WHERE NOT EXISTS (
            SELECT 1 FROM public.user_notifications
            WHERE user_id=$1::uuid AND notification_type='platform_reverification'
              AND idempotency_key LIKE 'connected-profile:reverify:' || $4::text || ':%'
              AND created_at >= clock_timestamp() - interval '24 hours'
        )
        ON CONFLICT (idempotency_key) DO NOTHING
    `, [
        link.user_id, "Connection reverification requested",
        `Orbix has asked you to review and verify your ${link.portal} connection in Connected Profiles.`, link.id,
    ]);
    return rowCount ? "Reverification request added to account notifications." : "A recent reverification request already exists.";
}

export const connectionsDomain: Domain = {
    directory: `SELECT ${connectionProjection} FROM (${connections}) c`,
    views: {
        providers: providerInventory,
        conflicts: `
            WITH connections AS (${connections}), shared AS (${sharedReferences})
            SELECT ${connectionProjection} FROM connections c
            JOIN shared s USING (account_type,provider,match_reference)
        `,
    },
    async summary(db, filters) {
        const result = await db.query<{
            account_type: string; provider: string; ownership: string; count: number;
            current_links: number; previous_links: number; sync_errors: number; known_sync: number;
            last_week: number; last_month: number; old_success: number;
        }>(`
            WITH bounds AS (
                SELECT COALESCE($1::timestamptz,now()-interval '30 days') AS start_at,
                       COALESCE($2::timestamptz,now()) AS end_at
            )
            SELECT account_type,provider,ownership,COUNT(*)::int AS count,
                   COUNT(*) FILTER (WHERE created_at>=start_at AND created_at<end_at)::int AS current_links,
                   COUNT(*) FILTER (WHERE created_at>=start_at-(end_at-start_at) AND created_at<start_at)::int AS previous_links,
                   COUNT(*) FILTER (WHERE latest_sync IN ('broken','error'))::int AS sync_errors,
                   COUNT(*) FILTER (WHERE recorded_attempt IS NOT NULL AND account_type='personal')::int AS known_sync,
                   COUNT(*) FILTER (WHERE recorded_success>=now()-interval '7 days')::int AS last_week,
                   COUNT(*) FILTER (WHERE recorded_success>=now()-interval '30 days'
                                    AND recorded_success<now()-interval '7 days')::int AS last_month,
                   COUNT(*) FILTER (WHERE recorded_success<now()-interval '30 days')::int AS old_success
            FROM (${connections}) c CROSS JOIN bounds
            GROUP BY account_type,provider,ownership
            ORDER BY account_type,provider,ownership
        `, [filters.from, filters.to]);
        const { rows: [{ count: sharedCount } = { count: 0 }] } = await db.query<{ count: number }>(`
            WITH connections AS (${connections})
            SELECT count(*)::int FROM (${sharedReferences}) shared
        `);
        const telemetry = await syncTelemetry(db, filters.from, filters.to);
        const providerCounts = new Map<string, { total: number; verified: number }>();
        const ownershipCounts = new Map<string, number>();
        let total = 0;
        let verified = 0;
        let current = 0;
        let previous = 0;
        let syncErrors = 0;
        let knownSync = 0;
        let lastWeek = 0;
        let lastMonth = 0;
        let oldSuccess = 0;
        for (const row of result.rows) {
            const key = `${row.provider} · ${row.account_type}`;
            const counts = providerCounts.get(key) ?? { total: 0, verified: 0 };
            counts.total += row.count;
            total += row.count;
            current += row.current_links;
            previous += row.previous_links;
            syncErrors += row.sync_errors;
            knownSync += row.known_sync;
            lastWeek += row.last_week;
            lastMonth += row.last_month;
            oldSuccess += row.old_success;
            if (row.ownership === "VERIFIED") {
                verified += row.count;
                counts.verified += row.count;
            }
            providerCounts.set(key, counts);
            ownershipCounts.set(row.ownership, (ownershipCounts.get(row.ownership) ?? 0) + row.count);
        }
        const adoption = [...providerCounts].sort((a, b) => b[1].total-a[1].total || a[0].localeCompare(b[0])).slice(0,20);
        const charts: Awaited<ReturnType<Domain["summary"]>>["charts"] = [
            {
                title: "Platform adoption and verified ownership", type: "horizontal_bar", labels: adoption.map(([name]) => name),
                series: [
                    { name: "Connected", values: adoption.map(([, counts]) => counts.total) },
                    { name: "Verified", values: adoption.map(([, counts]) => counts.verified) },
                ],
            },
            {
                title: "Recorded ownership states", type: "pie", labels: [...ownershipCounts.keys()],
                series: [{ name: "Connections", values: [...ownershipCounts.values()] }],
            },
            {
                title: "Ownership verification coverage", type: "funnel",
                labels: ["Connected profiles", "Verified ownership"],
                series: [{ name: "Connections", values: [total, verified] }],
            },
        ];
        if (lastWeek + lastMonth + oldSuccess > 0) charts.push({
            title: "Age of known successful refreshes", type: "histogram",
            labels: ["Under 7 days","7–29 days","30 days and older"],
            series: [{ name: "Connections", values: [lastWeek,lastMonth,oldSuccess] }],
        });
        if (telemetry.daily.length) charts.push({
            title: "Recorded developer sync attempts by UTC date", type: "line",
            labels: telemetry.daily.map((day) => day.day),
            series: [
                { name: "Successful", values: telemetry.daily.map((day) => day.success) },
                { name: "Failed", values: telemetry.daily.map((day) => day.failed) },
                { name: "Unknown", values: telemetry.daily.map((day) => day.unknown) },
            ],
        });
        if (telemetry.totals.latency) charts.push({
            title: "Recorded developer sync duration in milliseconds", type: "boxplot", labels: ["Recorded attempts"],
            series: [{ name: "Duration", values: [telemetry.totals.latency] }],
        });

        return {
            kpis: [
                { label: "Connected profiles", value: total },
                { label: "Verified ownership", value: verified },
                { label: "Pending verification", value: ownershipCounts.get("VERIFICATION_PENDING") ?? 0 },
                { label: "New links in reporting range", value: current, previous },
                { label: "Shared reference groups", value: sharedCount },
                { label: "Stored developer sync errors", value: knownSync ? syncErrors : null },
                { label: "Recorded last-success timestamps older than 30 days", value: oldSuccess },
            ],
            charts,
            unavailable: [
                "Provider API quota and historical ownership conflicts are unavailable.",
                "An independent per-profile point contribution is unavailable for the combined Orbix Score algorithm.",
                ...(telemetry.totals.sample_count ? [] : ["No Phase 2 sync telemetry was recorded in the selected range."]),
            ],
        };
    },
    detail(db, id) {
        return providerID.test(id) ? providerDetail(db,id) : connectionDetail(db,id);
    },
    act: requestReverification,
};
