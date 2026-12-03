import type { AnalyticsQueryWindow } from "../../../../shared/adminAnalytics/contracts.js";
import { ORBIX_ANALYTICS_COVERAGE_MATRIX } from "../../../../shared/adminAnalytics/coverageMatrix.js";
import { buildDateSeriesKeys, safeQuery } from "./analyticsQueryUtils.js";
import { buildKpi, type DomainAnalyticsPayload } from "./analyticsDomainTypes.js";
import { getDashboardOverview } from "./dashboardOverviewService.js";

function metaFor(slug: DomainAnalyticsPayload["section"]) {
    return ORBIX_ANALYTICS_COVERAGE_MATRIX.find((m) => m.domain === slug)!;
}

export async function getOverviewSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const overview = await getDashboardOverview(window);
    const meta = metaFor("overview");
    return {
        section: "overview",
        title: meta.title,
        summary: "Cross-platform KPI scorecard uniting growth, feature adoption, marketplace revenue, and system health.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: overview.generatedAt,
        window,
        kpis: overview.kpis,
        charts: [
            {
                id: "overview-growth",
                title: "Registered Signups vs Active Users",
                subtitle: `Granularity: ${window.granularity} (${window.timezone})`,
                kind: "line",
                unit: "integer",
                xAxis: overview.growthTimeseries.map((p) => p.bucket),
                series: [
                    { name: "New accounts", data: overview.growthTimeseries.map((p) => p.newAccounts), area: true, color: "#60a5fa" },
                    { name: "Active users", data: overview.growthTimeseries.map((p) => p.activeUsers), area: false, color: "#34d399" },
                ],
            },
            {
                id: "overview-account-dist",
                title: "Account Type Distribution",
                kind: "donut",
                unit: "integer",
                items: overview.accountDistribution.map((d) => ({ name: d.label, value: d.count })),
            },
            {
                id: "overview-feature-adoption",
                title: "Feature Adoption (% of eligible users)",
                kind: "horizontal_bar",
                unit: "percent",
                items: overview.featureEngagement.map((f) => ({ name: f.label, value: f.adoptionPercent })),
            },
        ],
        tables: [
            {
                id: "overview-feature-table",
                title: "Module Adoption Breakdown",
                columns: [
                    { key: "module", label: "Module" },
                    { key: "users", label: "Unique Users", align: "right" },
                    { key: "adoption", label: "Adoption %", align: "right" },
                ],
                rows: overview.featureEngagement.map((f) => ({
                    module: f.label,
                    users: f.users,
                    adoption: `${f.adoptionPercent}%`,
                })),
            },
        ],
        gapsAndCaveats: [
            overview.infrastructure.uptime30dPercent === null
                ? "30-day empirical availability requires dependency health snapshots accumulated over time."
                : `Availability computed over ${overview.infrastructure.uptimeHistoryDays} days of snapshots.`,
        ],
    };
}

export async function getAcquisitionSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("acquisition");
    const bucketTrunc = window.granularity === "hour" ? "hour" : "day";
    const bucketFormat = window.granularity === "hour" ? "YYYY-MM-DD HH24:00" : "YYYY-MM-DD";
    const keys = buildDateSeriesKeys(window);

    const [signupSummaryRes, authProvidersRes, seriesRes, rumUtmRes, landingRoutesRes, deviceMixRes] = await Promise.all([
        safeQuery(
            `SELECT
                (SELECT COUNT(*) FROM public.users WHERE account_type = 'personal' AND created_at >= $1 AND created_at <= $2) AS personal_cur,
                (SELECT COUNT(*) FROM public.users WHERE account_type = 'personal' AND created_at >= $3 AND created_at < $4) AS personal_prev,
                (SELECT COUNT(*) FROM public.users WHERE account_type = 'club' AND created_at >= $1 AND created_at <= $2) AS club_cur,
                (SELECT COUNT(*) FROM public.users WHERE account_type = 'club' AND created_at >= $3 AND created_at < $4) AS club_prev,
                (SELECT COUNT(*) FROM public.educator_accounts WHERE created_at >= $1 AND created_at <= $2) AS creator_cur,
                (SELECT COUNT(*) FROM public.educator_accounts WHERE created_at >= $3 AND created_at < $4) AS creator_prev,
                (SELECT COUNT(*) FROM orbix_analytics.analytics_events WHERE event_name = 'rum.page.viewed' AND occurred_at >= $1 AND occurred_at <= $2) AS rum_views_cur,
                (SELECT COUNT(*) FROM orbix_analytics.analytics_events WHERE event_name = 'rum.page.viewed' AND occurred_at >= $3 AND occurred_at < $4) AS rum_views_prev`,
            [window.fromIso, window.toIso, window.prevFromIso, window.prevToIso],
        ),
        safeQuery(
            `SELECT COALESCE(NULLIF(TRIM(auth_provider), ''), 'local') AS provider, COUNT(*) AS cnt
             FROM public.users
             WHERE account_type <> 'admin' AND created_at >= $1 AND created_at <= $2
             GROUP BY 1 ORDER BY cnt DESC`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT to_char(date_trunc('${bucketTrunc}', created_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                    COUNT(*) AS cnt
             FROM (
                SELECT created_at FROM public.users WHERE account_type <> 'admin' AND created_at >= $1 AND created_at <= $2
                UNION ALL
                SELECT created_at FROM public.educator_accounts WHERE created_at >= $1 AND created_at <= $2
             ) t GROUP BY 1 ORDER BY 1 ASC`,
            [window.fromIso, window.toIso, window.timezone],
        ),
        safeQuery(
            `SELECT COALESCE(NULLIF(metadata->>'utmSource', ''), 'direct') AS source,
                    COALESCE(NULLIF(metadata->>'referrerDomain', ''), 'direct') AS referrer,
                    COUNT(*) AS views
             FROM orbix_analytics.analytics_events
             WHERE event_name = 'rum.page.viewed' AND occurred_at >= $1 AND occurred_at <= $2
             GROUP BY 1, 2
             ORDER BY views DESC
             LIMIT 12`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT COALESCE(route, '/') AS route, COUNT(*) AS views,
                    ROUND(AVG(COALESCE(duration_ms, 0))) AS avg_foreground_ms
             FROM orbix_analytics.analytics_events
             WHERE event_name = 'rum.page.viewed' AND occurred_at >= $1 AND occurred_at <= $2
             GROUP BY 1
             ORDER BY views DESC
             LIMIT 10`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT COALESCE(metadata->>'deviceType', 'unknown') AS device,
                    COUNT(*) AS cnt
             FROM orbix_analytics.analytics_events
             WHERE event_name = 'rum.page.viewed' AND occurred_at >= $1 AND occurred_at <= $2
             GROUP BY 1 ORDER BY cnt DESC`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const s = signupSummaryRes.rows[0] || {};
    const totalCur = Number(s.personal_cur ?? 0) + Number(s.club_cur ?? 0) + Number(s.creator_cur ?? 0);
    const totalPrev = Number(s.personal_prev ?? 0) + Number(s.club_prev ?? 0) + Number(s.creator_prev ?? 0);
    const seriesMap = new Map(seriesRes.rows.map((r: any) => [String(r.bucket), Number(r.cnt ?? 0)]));

    return {
        section: "acquisition",
        title: meta.title,
        summary: meta.notes,
        status: Number(s.rum_views_cur ?? 0) > 0 ? "implemented_and_verified" : "requires_historical_data",
        statusNote: Number(s.rum_views_cur ?? 0) > 0
            ? "Authoritative signup metrics combined with first-party public RUM attribution."
            : "Signup & OAuth provider metrics are live from PostgreSQL; UTM/referrer attribution populates as public page telemetry arrives.",
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "acq-total", metricId: "new_signups", label: "Total new signups", current: totalCur, previous: totalPrev, unit: "integer", higherIsBetter: true }),
            buildKpi({ id: "acq-personal", metricId: "new_signups", label: "Personal signups", current: Number(s.personal_cur ?? 0), previous: Number(s.personal_prev ?? 0), unit: "integer", higherIsBetter: true }),
            buildKpi({ id: "acq-club", metricId: "new_signups", label: "Club signups", current: Number(s.club_cur ?? 0), previous: Number(s.club_prev ?? 0), unit: "integer", higherIsBetter: true }),
            buildKpi({ id: "acq-creator", metricId: "new_signups", label: "Creator signups", current: Number(s.creator_cur ?? 0), previous: Number(s.creator_prev ?? 0), unit: "integer", higherIsBetter: true }),
            buildKpi({
                id: "acq-rum-views",
                metricId: "new_signups",
                label: "Tracked public pageviews",
                current: Number(s.rum_views_cur ?? 0),
                previous: Number(s.rum_views_prev ?? 0),
                unit: "integer",
                status: Number(s.rum_views_cur ?? 0) > 0 ? "implemented_and_verified" : "requires_historical_data",
            }),
        ],
        charts: [
            {
                id: "acq-signups-trend",
                title: "Signup Velocity",
                kind: "line",
                unit: "integer",
                xAxis: keys,
                series: [{ name: "Signups", data: keys.map((k) => seriesMap.get(k) ?? 0), area: true, color: "#818cf8" }],
            },
            {
                id: "acq-auth-providers",
                title: "Signup Auth Provider Split",
                kind: "horizontal_bar",
                unit: "integer",
                items: authProvidersRes.rows.map((r: any) => ({ name: String(r.provider), value: Number(r.cnt ?? 0) })),
                emptyReason: authProvidersRes.rows.length === 0 ? "No user registrations recorded in this period." : undefined,
            },
            {
                id: "acq-device-mix",
                title: "Public Visitor Device Mix (RUM)",
                kind: "donut",
                unit: "integer",
                items: deviceMixRes.rows.map((r: any) => ({ name: String(r.device), value: Number(r.cnt ?? 0) })),
                emptyReason: deviceMixRes.rows.length === 0 ? "Awaiting public frontend RUM samples (/api/telemetry/events)." : undefined,
            },
        ],
        tables: [
            {
                id: "acq-utm-referrers",
                title: "Attribution Sources & Referrers",
                columns: [
                    { key: "source", label: "UTM Source" },
                    { key: "referrer", label: "Referrer Domain" },
                    { key: "views", label: "Pageviews", align: "right" },
                ],
                rows: rumUtmRes.rows.map((r: any) => ({
                    source: String(r.source),
                    referrer: String(r.referrer),
                    views: Number(r.views ?? 0),
                })),
                emptyMessage: "No public UTM/referrer pageview beacons recorded in this window yet.",
            },
            {
                id: "acq-landing-pages",
                title: "Top Public Landing Routes",
                columns: [
                    { key: "route", label: "Route Pattern" },
                    { key: "views", label: "Views", align: "right" },
                    { key: "avgForegroundMs", label: "Avg Foreground (ms)", align: "right" },
                ],
                rows: landingRoutesRes.rows.map((r: any) => ({
                    route: String(r.route),
                    views: Number(r.views ?? 0),
                    avgForegroundMs: Number(r.avg_foreground_ms ?? 0),
                })),
                emptyMessage: "No public landing page samples received yet.",
            },
        ],
        gapsAndCaveats: [
            "Legacy registrations prior to Phase 2 rollout do not have UTM tags attached in public.users; attribution begins when public RUM beacons fire.",
        ],
    };
}

export async function getUsersSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("users");
    const [summaryRes, countryRes, deviceSessionRes, privacyRes] = await Promise.all([
        safeQuery(
            `SELECT
                COUNT(*) FILTER (WHERE account_type = 'personal') AS personal_total,
                COUNT(*) FILTER (WHERE account_type = 'club') AS club_total,
                COUNT(*) FILTER (WHERE account_type <> 'admin' AND is_email_verified = true) AS email_verified,
                COUNT(*) FILTER (WHERE account_type <> 'admin' AND is_phone_verified = true) AS phone_verified,
                COUNT(*) FILTER (WHERE account_type <> 'admin' AND is_two_factor_enabled = true) AS mfa_enabled,
                COUNT(*) FILTER (WHERE account_type <> 'admin' AND is_college_verified = true) AS college_verified,
                COUNT(*) FILTER (WHERE account_type <> 'admin' AND is_open_to_work = true) AS open_to_work,
                (SELECT COUNT(*) FROM public.educator_accounts WHERE status = 'active') AS active_creators
             FROM public.users`,
        ),
        safeQuery(
            `SELECT COALESCE(NULLIF(TRIM(country), ''), 'Unspecified') AS country, COUNT(DISTINCT user_id) AS users
             FROM public.user_sessions
             WHERE created_at >= $1 AND created_at <= $2
             GROUP BY 1 ORDER BY users DESC LIMIT 10`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT COALESCE(device_type, 'unknown') AS device, COALESCE(browser, 'unknown') AS browser, COUNT(*) AS sessions
             FROM public.user_sessions
             WHERE created_at >= $1 AND created_at <= $2
             GROUP BY 1, 2 ORDER BY sessions DESC LIMIT 12`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT
                COUNT(*) FILTER (WHERE public_profile_visibility = 'public') AS public_profiles,
                COUNT(*) FILTER (WHERE public_profile_visibility = 'private') AS private_profiles,
                COUNT(*) FILTER (WHERE anonymous_telemetry_enabled = true) AS telemetry_opt_in,
                COUNT(*) FILTER (WHERE recruiter_contact_allowed = true) AS recruiter_allowed
             FROM public.user_privacy_preferences`,
        ),
    ]);

    const s = summaryRes.rows[0] || {};
    const pr = privacyRes.rows[0] || {};
    const totalNonAdmin = Number(s.personal_total ?? 0) + Number(s.club_total ?? 0);
    const verifiedRate = totalNonAdmin > 0 ? Number(((Number(s.email_verified ?? 0) / totalNonAdmin) * 100).toFixed(2)) : 0;

    return {
        section: "users",
        title: meta.title,
        summary: "Authoritative Personal, Club & Creator identity posture, verification adoption, sessions, and privacy settings.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "usr-personal", metricId: "total_accounts", label: "Personal accounts", current: Number(s.personal_total ?? 0), unit: "integer" }),
            buildKpi({ id: "usr-club", metricId: "total_accounts", label: "Club accounts", current: Number(s.club_total ?? 0), unit: "integer" }),
            buildKpi({ id: "usr-creator", metricId: "total_creators", label: "Creator accounts", current: Number(s.active_creators ?? 0), unit: "integer" }),
            buildKpi({ id: "usr-email-ver", metricId: "total_accounts", label: "Email verification rate", current: verifiedRate, unit: "percent" }),
            buildKpi({ id: "usr-college-ver", metricId: "total_accounts", label: "College verified students", current: Number(s.college_verified ?? 0), unit: "integer" }),
            buildKpi({ id: "usr-mfa", metricId: "total_accounts", label: "2FA-enabled accounts", current: Number(s.mfa_enabled ?? 0), unit: "integer" }),
        ],
        charts: [
            {
                id: "usr-country-dist",
                title: "Session Geography (Coarse Country)",
                kind: "horizontal_bar",
                unit: "integer",
                items: countryRes.rows.map((r: any) => ({ name: String(r.country), value: Number(r.users ?? 0) })),
                emptyReason: countryRes.rows.length === 0 ? "No sessions recorded in this date window." : undefined,
            },
            {
                id: "usr-privacy-posture",
                title: "Profile & Privacy Posture",
                kind: "bar",
                unit: "integer",
                xAxis: ["Public profiles", "Private profiles", "Recruiter contact OK", "Telemetry opt-in", "Open to work"],
                series: [{
                    name: "Accounts",
                    color: "#38bdf8",
                    data: [
                        Number(pr.public_profiles ?? 0),
                        Number(pr.private_profiles ?? 0),
                        Number(pr.recruiter_allowed ?? 0),
                        Number(pr.telemetry_opt_in ?? 0),
                        Number(s.open_to_work ?? 0),
                    ],
                }],
            },
        ],
        tables: [
            {
                id: "usr-device-browser",
                title: "Session Device & Browser Breakdown",
                columns: [
                    { key: "device", label: "Device" },
                    { key: "browser", label: "Browser" },
                    { key: "sessions", label: "Sessions", align: "right" },
                ],
                rows: deviceSessionRes.rows.map((r: any) => ({
                    device: String(r.device),
                    browser: String(r.browser),
                    sessions: Number(r.sessions ?? 0),
                })),
            },
        ],
        gapsAndCaveats: [
            "Admin identities live exclusively in isolated schema orbix_admin and are never counted here.",
        ],
    };
}

export async function getEngagementSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("engagement");
    const keys = buildDateSeriesKeys(window);

    const [dauWauMauRes, dauSeriesRes, rumForegroundRes] = await Promise.all([
        safeQuery(`
            SELECT
                (SELECT COUNT(DISTINCT user_id) FROM public.user_sessions WHERE last_active_at >= NOW() - INTERVAL '24 hours') AS dau,
                (SELECT COUNT(DISTINCT user_id) FROM public.user_sessions WHERE last_active_at >= NOW() - INTERVAL '7 days') AS wau,
                (SELECT COUNT(DISTINCT user_id) FROM public.user_sessions WHERE last_active_at >= NOW() - INTERVAL '30 days') AS mau,
                (SELECT COUNT(*) FROM public.user_sessions WHERE status = 'active' AND revoked_at IS NULL AND expires_at > NOW()) AS active_sessions,
                (SELECT COUNT(*) FROM public.user_projects) AS projects_total,
                (SELECT COUNT(*) FROM public.user_relationships WHERE status = 'accepted') AS connections_total
        `),
        safeQuery(
            `SELECT to_char(date_trunc('${window.granularity === "hour" ? "hour" : "day"}', last_active_at AT TIME ZONE $3), '${window.granularity === "hour" ? "YYYY-MM-DD HH24:00" : "YYYY-MM-DD"}') AS bucket,
                    COUNT(DISTINCT user_id) AS active_users,
                    COUNT(*) AS sessions
             FROM public.user_sessions
             WHERE last_active_at >= $1 AND last_active_at <= $2
             GROUP BY 1 ORDER BY 1 ASC`,
            [window.fromIso, window.toIso, window.timezone],
        ),
        safeQuery(
            `SELECT COALESCE(route_pattern, '/') AS route,
                    COUNT(*) AS samples,
                    ROUND(AVG(COALESCE(foreground_ms, 0))) AS avg_ms
             FROM orbix_analytics.rum_vitals
             WHERE foreground_ms IS NOT NULL AND occurred_at >= $1 AND occurred_at <= $2
             GROUP BY 1 ORDER BY samples DESC LIMIT 10`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const d = dauWauMauRes.rows[0] || {};
    const dau = Number(d.dau ?? 0);
    const mau = Number(d.mau ?? 0);
    const stickiness = mau > 0 ? Number(((dau / mau) * 100).toFixed(2)) : 0;
    const dauMap = new Map(dauSeriesRes.rows.map((r: any) => [String(r.bucket), Number(r.active_users ?? 0)]));

    return {
        section: "engagement",
        title: meta.title,
        summary: "DAU/WAU/MAU stickiness, session frequency, and foreground visibility dwell time.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "eng-dau", metricId: "active_users_30d", label: "DAU (24h)", current: dau, unit: "integer" }),
            buildKpi({ id: "eng-wau", metricId: "active_users_30d", label: "WAU (7d)", current: Number(d.wau ?? 0), unit: "integer" }),
            buildKpi({ id: "eng-mau", metricId: "active_users_30d", label: "MAU (30d)", current: mau, unit: "integer" }),
            buildKpi({ id: "eng-stickiness", metricId: "active_users_30d", label: "DAU / MAU stickiness", current: stickiness, unit: "percent" }),
            buildKpi({ id: "eng-projects", metricId: "total_accounts", label: "Portfolio projects", current: Number(d.projects_total ?? 0), unit: "integer" }),
            buildKpi({ id: "eng-connections", metricId: "total_accounts", label: "Peer connections", current: Number(d.connections_total ?? 0), unit: "integer" }),
        ],
        charts: [
            {
                id: "eng-active-trend",
                title: "Active Users Over Time",
                kind: "line",
                unit: "integer",
                xAxis: keys,
                series: [{ name: "Distinct active users", data: keys.map((k) => dauMap.get(k) ?? 0), area: true, color: "#10b981" }],
            },
        ],
        tables: [
            {
                id: "eng-foreground-routes",
                title: "Foreground Time by Public Route (VisibilityStateEntry)",
                columns: [
                    { key: "route", label: "Route Pattern" },
                    { key: "samples", label: "Samples", align: "right" },
                    { key: "avgSeconds", label: "Avg Foreground (s)", align: "right" },
                ],
                rows: rumForegroundRes.rows.map((r: any) => ({
                    route: String(r.route),
                    samples: Number(r.samples ?? 0),
                    avgSeconds: Number((Number(r.avg_ms ?? 0) / 1000).toFixed(1)),
                })),
                emptyMessage: "Foreground dwell telemetry populates after public sessions emit visibility duration.",
            },
        ],
        gapsAndCaveats: [
            "Sessions with zero token refresh or foreground interaction within a period remain inactive until re-authenticated.",
        ],
    };
}

export async function getRetentionSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("retention");

    // Weekly signup cohorts for last 8 weeks crossed with user_sessions activity
    const cohortRes = await safeQuery(`
        WITH cohorts AS (
            SELECT
                date_trunc('week', u.created_at)::date AS cohort_week,
                u.id AS user_id
            FROM public.users u
            WHERE u.account_type <> 'admin'
              AND u.created_at >= NOW() - INTERVAL '8 weeks'
        ),
        activity AS (
            SELECT
                c.cohort_week,
                c.user_id,
                FLOOR(EXTRACT(EPOCH FROM (s.last_active_at - c.cohort_week::timestamptz)) / (7 * 86400))::int AS week_offset
            FROM cohorts c
            LEFT JOIN public.user_sessions s ON s.user_id = c.user_id
                AND s.last_active_at >= c.cohort_week::timestamptz
        )
        SELECT
            cohort_week::text AS cohort_week,
            COUNT(DISTINCT user_id) AS cohort_size,
            COUNT(DISTINCT user_id) FILTER (WHERE week_offset = 0) AS w0,
            COUNT(DISTINCT user_id) FILTER (WHERE week_offset = 1) AS w1,
            COUNT(DISTINCT user_id) FILTER (WHERE week_offset = 2) AS w2,
            COUNT(DISTINCT user_id) FILTER (WHERE week_offset = 3) AS w3,
            COUNT(DISTINCT user_id) FILTER (WHERE week_offset = 4) AS w4,
            COUNT(DISTINCT user_id) FILTER (WHERE week_offset = 5) AS w5,
            COUNT(DISTINCT user_id) FILTER (WHERE week_offset = 6) AS w6,
            COUNT(DISTINCT user_id) FILTER (WHERE week_offset = 7) AS w7
        FROM activity
        GROUP BY cohort_week
        ORDER BY cohort_week ASC
    `);

    const nowMs = Date.now();
    const weekLabels = ["W0", "W1", "W2", "W3", "W4", "W5", "W6", "W7"];
    const cohortLabels: string[] = [];
    const heatmapCells: Array<[number, number, number | null]> = [];
    const tableRows: Array<Record<string, string | number | boolean | null>> = [];

    let w1Sum = 0;
    let w1Eligible = 0;

    cohortRes.rows.forEach((row: any, rowIdx: number) => {
        const weekLabel = String(row.cohort_week);
        const cohortMs = Date.parse(`${weekLabel}T00:00:00Z`);
        const size = Number(row.cohort_size ?? 0);
        cohortLabels.push(`${weekLabel} (n=${size})`);

        const tableRow: Record<string, string | number | boolean | null> = {
            cohort: weekLabel,
            size,
        };

        weekLabels.forEach((wLabel, colIdx) => {
            const targetMaturityMs = cohortMs + (colIdx + 1) * 7 * 86_400_000;
            // Immature cohort window: exclude cleanly as null rather than reporting misleading 0%
            if (colIdx > 0 && targetMaturityMs > nowMs) {
                heatmapCells.push([colIdx, rowIdx, null]);
                tableRow[wLabel] = null;
                return;
            }
            const activeCount = Number(row[`w${colIdx}`] ?? 0);
            const pct = size > 0 ? Number(((activeCount / size) * 100).toFixed(1)) : null;
            heatmapCells.push([colIdx, rowIdx, pct]);
            tableRow[wLabel] = pct !== null ? `${pct}%` : null;
            if (colIdx === 1 && pct !== null) {
                w1Sum += pct;
                w1Eligible += 1;
            }
        });

        tableRows.push(tableRow);
    });

    const avgW1Retention = w1Eligible > 0 ? Number((w1Sum / w1Eligible).toFixed(1)) : null;

    return {
        section: "retention",
        title: meta.title,
        summary: "Signup-to-session weekly retention cohorts with strict maturity censoring for incomplete weeks.",
        status: avgW1Retention !== null ? "implemented_and_verified" : "requires_historical_data",
        statusNote: "Immature weeks not yet elapsed since cohort start are omitted (null) instead of falsely showing 0%.",
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "ret-cohorts", metricId: "active_users_30d", label: "Active cohorts (8w)", current: cohortRes.rows.length, unit: "integer" }),
            buildKpi({
                id: "ret-w1",
                metricId: "active_users_30d",
                label: "Mean mature W1 retention",
                current: avgW1Retention,
                unit: "percent",
                status: avgW1Retention !== null ? "implemented_and_verified" : "requires_historical_data",
                footnote: `${w1Eligible} cohort(s) have completed full 14-day maturity`,
            }),
        ],
        charts: [
            {
                id: "ret-cohort-heatmap",
                title: "Weekly Signup Cohort Retention (%)",
                subtitle: "Blank cells indicate cohorts whose retention week has not yet elapsed.",
                kind: "heatmap",
                unit: "percent",
                xAxis: weekLabels,
                yAxis: cohortLabels,
                heatmapCells,
                emptyReason: cohortRes.rows.length === 0 ? "No signups found in the trailing 8 weeks to build cohorts." : undefined,
            },
        ],
        tables: [
            {
                id: "ret-cohort-table",
                title: "Cohort Retention Percentages",
                columns: [
                    { key: "cohort", label: "Cohort Week" },
                    { key: "size", label: "Users", align: "right" },
                    ...weekLabels.map((w) => ({ key: w, label: w, align: "right" as const })),
                ],
                rows: tableRows,
                emptyMessage: "Insufficient signup cohort history.",
            },
        ],
        gapsAndCaveats: [
            "Retention uses user_sessions.last_active_at; users who never logged back in after week 0 drop off unless session tokens refresh.",
        ],
    };
}
