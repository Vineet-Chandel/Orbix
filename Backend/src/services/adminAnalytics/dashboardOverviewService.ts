import {
    computePeriodDelta,
    formatMetricValue,
    type AnalyticsQueryWindow,
    type AttentionItemDTO,
    type HealthState,
    type KpiCardDTO,
    type MetricUnit,
} from "../../../../shared/adminAnalytics/contracts.js";
import { buildDateSeriesKeys, safeQuery } from "./analyticsQueryUtils.js";
import { runLiveDependencyProbes } from "./dependencyHealthService.js";
import { getLiveSummary } from "./liveStreamService.js";
import { getLiveTrafficSummary, getRuntimeInfrastructureSnapshot } from "./telemetryCollector.js";

function makeKpiCard(params: {
    id: string;
    metricId: string;
    label: string;
    current: number | null;
    previous: number | null;
    unit: MetricUnit;
    status?: KpiCardDTO["status"];
    footnote?: string;
    higherIsBetter?: boolean;
}): KpiCardDTO {
    return {
        id: params.id,
        metricId: params.metricId,
        label: params.label,
        value: params.current,
        formattedValue: formatMetricValue(params.current, params.unit),
        unit: params.unit,
        status: params.status ?? "implemented_and_verified",
        delta: computePeriodDelta(params.current, params.previous),
        ...(params.footnote ? { footnote: params.footnote } : {}),
        ...(params.higherIsBetter !== undefined ? { higherIsBetter: params.higherIsBetter } : {}),
    };
}

export async function getDashboardOverview(window: AnalyticsQueryWindow) {
    const bucketTrunc = window.granularity === "hour" ? "hour" : "day";
    const bucketFormat = window.granularity === "hour" ? "YYYY-MM-DD HH24:00" : "YYYY-MM-DD";

    const [
        stockRes,
        periodComparisonRes,
        growthSeriesRes,
        activeSeriesRes,
        revenueSeriesRes,
        featureRes,
        orbixScoreRes,
        apiHistRes,
        availabilityRes,
        liveSummary,
        healthProbes,
    ] = await Promise.all([
        safeQuery(`
            SELECT
                (SELECT COUNT(*) FROM public.users WHERE account_type <> 'admin') AS total_users,
                (SELECT COUNT(*) FROM public.users WHERE account_type = 'personal') AS personal_users,
                (SELECT COUNT(*) FROM public.users WHERE account_type = 'club') AS club_users,
                (SELECT COUNT(*) FROM public.educator_accounts) AS total_creators,
                (SELECT COUNT(*) FROM public.verified_clubs WHERE is_active = true) AS total_clubs,
                (SELECT COUNT(*) FROM public.club_events WHERE status IN ('published', 'completed')) AS published_events,
                (SELECT COUNT(*) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL) AS notes_sold_total,
                (SELECT COUNT(*) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL) AS folders_sold_total,
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL) AS note_revenue_total_paise,
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL) AS folder_revenue_total_paise
        `),
        safeQuery(
            `SELECT
                -- Active unique users in current vs previous window
                (SELECT COUNT(DISTINCT user_id) FROM public.user_sessions WHERE last_active_at >= $1 AND last_active_at <= $2) AS active_cur,
                (SELECT COUNT(DISTINCT user_id) FROM public.user_sessions WHERE last_active_at >= $3 AND last_active_at < $4) AS active_prev,
                -- New signups (personal + club + creator)
                (
                    (SELECT COUNT(*) FROM public.users WHERE account_type <> 'admin' AND created_at >= $1 AND created_at <= $2) +
                    (SELECT COUNT(*) FROM public.educator_accounts WHERE created_at >= $1 AND created_at <= $2)
                ) AS signups_cur,
                (
                    (SELECT COUNT(*) FROM public.users WHERE account_type <> 'admin' AND created_at >= $3 AND created_at < $4) +
                    (SELECT COUNT(*) FROM public.educator_accounts WHERE created_at >= $3 AND created_at < $4)
                ) AS signups_prev,
                -- Cumulative stock at prev end for net growth comparisons
                (
                    (SELECT COUNT(*) FROM public.users WHERE account_type <> 'admin' AND created_at < $4) +
                    (SELECT COUNT(*) FROM public.educator_accounts WHERE created_at < $4)
                ) AS accounts_prev_stock,
                (SELECT COUNT(*) FROM public.verified_clubs WHERE is_active = true AND created_at < $4) AS clubs_prev_stock,
                (SELECT COUNT(*) FROM public.educator_accounts WHERE created_at < $4) AS creators_prev_stock,
                -- Events published in windows
                (SELECT COUNT(*) FROM public.club_events WHERE status IN ('published', 'completed') AND COALESCE(published_at, created_at) >= $1 AND COALESCE(published_at, created_at) <= $2) AS events_cur,
                (SELECT COUNT(*) FROM public.club_events WHERE status IN ('published', 'completed') AND COALESCE(published_at, created_at) >= $3 AND COALESCE(published_at, created_at) < $4) AS events_prev,
                -- Notes & folder purchases in windows
                (
                    (SELECT COUNT(*) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2) +
                    (SELECT COUNT(*) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2)
                ) AS sold_cur,
                (
                    (SELECT COUNT(*) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $3 AND captured_at < $4) +
                    (SELECT COUNT(*) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $3 AND captured_at < $4)
                ) AS sold_prev,
                -- Captured non-refunded revenue (paise) in windows
                (
                    (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2) +
                    (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2)
                ) AS rev_cur_paise,
                (
                    (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $3 AND captured_at < $4) +
                    (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $3 AND captured_at < $4)
                ) AS rev_prev_paise`,
            [window.fromIso, window.toIso, window.prevFromIso, window.prevToIso],
        ),
        safeQuery(
            `SELECT to_char(date_trunc('${bucketTrunc}', created_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                    COUNT(*) AS new_accounts
             FROM (
                SELECT created_at FROM public.users WHERE account_type <> 'admin' AND created_at >= $1 AND created_at <= $2
                UNION ALL
                SELECT created_at FROM public.educator_accounts WHERE created_at >= $1 AND created_at <= $2
             ) all_acc
             GROUP BY 1
             ORDER BY 1 ASC`,
            [window.fromIso, window.toIso, window.timezone],
        ),
        safeQuery(
            `SELECT to_char(date_trunc('${bucketTrunc}', last_active_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                    COUNT(DISTINCT user_id) AS active_users
             FROM public.user_sessions
             WHERE last_active_at >= $1 AND last_active_at <= $2
             GROUP BY 1
             ORDER BY 1 ASC`,
            [window.fromIso, window.toIso, window.timezone],
        ),
        safeQuery(
            `SELECT to_char(date_trunc('${bucketTrunc}', captured_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                    COALESCE(SUM(price_paise), 0) AS revenue_paise,
                    COUNT(*) AS purchase_count
             FROM (
                SELECT captured_at, price_paise FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2
                UNION ALL
                SELECT captured_at, price_paise FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2
             ) sales
             GROUP BY 1
             ORDER BY 1 ASC`,
            [window.fromIso, window.toIso, window.timezone],
        ),
        safeQuery(`
            SELECT
                (SELECT COUNT(DISTINCT user_id) FROM public.user_links) AS dev_profile_users,
                (SELECT COUNT(DISTINCT user_id) FROM public.leaderboard_entries WHERE orbix_score > 0 AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false) AS leaderboard_users,
                (SELECT COUNT(DISTINCT user_id) FROM public.club_event_registrations) AS event_users,
                (SELECT COUNT(DISTINCT user_id) FROM public.resume_analyses WHERE user_id IS NOT NULL) AS resume_users,
                (SELECT COUNT(DISTINCT user_id) FROM public.club_certificates) AS certificate_users,
                (SELECT COUNT(DISTINCT user_id) FROM public.user_projects) AS project_users,
                (SELECT COUNT(DISTINCT buyer_id) FROM (
                    SELECT buyer_id FROM public.educator_note_purchases WHERE captured_at IS NOT NULL
                    UNION
                    SELECT buyer_id FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL
                ) b) AS marketplace_buyers
        `),
        safeQuery(`
            SELECT
                COUNT(*) FILTER (WHERE orbix_score > 0 AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false) AS scored_users,
                COALESCE(ROUND(AVG(orbix_score) FILTER (WHERE orbix_score > 0 AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false)), 0) AS avg_score,
                COALESCE(MAX(orbix_score) FILTER (WHERE COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false), 0) AS top_score
            FROM public.leaderboard_entries
        `),
        safeQuery(
            `SELECT
                COALESCE(SUM(request_count), 0) AS total_requests,
                COALESCE(SUM(error_5xx_count), 0) AS total_5xx,
                COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY p95_ms), 0) AS p95_ms
             FROM orbix_analytics.api_latency_histograms
             WHERE bucket_minute >= $1 AND bucket_minute <= $2`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(`
            SELECT
                COUNT(*) FILTER (WHERE dependency_id = 'postgresql') AS total_probes,
                COUNT(*) FILTER (WHERE dependency_id = 'postgresql' AND state = 'operational') AS healthy_probes,
                MIN(checked_at) AS earliest_probe
            FROM orbix_analytics.dependency_health_snapshots
            WHERE checked_at >= NOW() - INTERVAL '30 days'
        `),
        getLiveSummary(),
        runLiveDependencyProbes(false),
    ]);

    const s = stockRes.rows[0] || {};
    const p = periodComparisonRes.rows[0] || {};
    const f = featureRes.rows[0] || {};
    const os = orbixScoreRes.rows[0] || {};
    const apiH = apiHistRes.rows[0] || {};
    const avail = availabilityRes.rows[0] || {};

    const totalUsers = Number(s.total_users ?? 0);
    const totalCreators = Number(s.total_creators ?? 0);
    const totalAccounts = totalUsers + totalCreators;
    const personalUsers = Number(s.personal_users ?? 0);
    const clubUsers = Number(s.club_users ?? 0);
    const totalClubs = Number(s.total_clubs ?? 0);
    const publishedEvents = Number(s.published_events ?? 0);
    const soldTotal = Number(s.notes_sold_total ?? 0) + Number(s.folders_sold_total ?? 0);
    const revTotalPaise = Number(s.note_revenue_total_paise ?? 0) + Number(s.folder_revenue_total_paise ?? 0);

    const kpis: KpiCardDTO[] = [
        makeKpiCard({
            id: "total_accounts",
            metricId: "total_accounts",
            label: "Total accounts",
            current: totalAccounts,
            previous: Number(p.accounts_prev_stock ?? totalAccounts),
            unit: "integer",
            footnote: "Personal, Club & Creator accounts combined (excludes orbix_admin)",
            higherIsBetter: true,
        }),
        makeKpiCard({
            id: "active_users",
            metricId: "active_users_30d",
            label: "Active users",
            current: Number(p.active_cur ?? 0),
            previous: Number(p.active_prev ?? 0),
            unit: "integer",
            footnote: "Distinct accounts with session activity in selected period",
            higherIsBetter: true,
        }),
        makeKpiCard({
            id: "online_now",
            metricId: "online_now",
            label: "Online now",
            current: liveSummary.onlineUsers,
            previous: null,
            unit: "integer",
            footnote: "Trailing 5-min session or 2-min foreground RUM heartbeat",
            higherIsBetter: true,
        }),
        makeKpiCard({
            id: "total_clubs",
            metricId: "total_clubs",
            label: "Verified clubs",
            current: totalClubs,
            previous: Number(p.clubs_prev_stock ?? totalClubs),
            unit: "integer",
            higherIsBetter: true,
        }),
        makeKpiCard({
            id: "total_creators",
            metricId: "total_creators",
            label: "Creators",
            current: totalCreators,
            previous: Number(p.creators_prev_stock ?? totalCreators),
            unit: "integer",
            higherIsBetter: true,
        }),
        makeKpiCard({
            id: "new_signups",
            metricId: "new_signups",
            label: "New signups",
            current: Number(p.signups_cur ?? 0),
            previous: Number(p.signups_prev ?? 0),
            unit: "integer",
            higherIsBetter: true,
        }),
        makeKpiCard({
            id: "published_events",
            metricId: "published_events",
            label: "Published events",
            current: Number(p.events_cur ?? 0),
            previous: Number(p.events_prev ?? 0),
            unit: "integer",
            footnote: `${publishedEvents.toLocaleString("en-IN")} cumulative published/completed events`,
            higherIsBetter: true,
        }),
        makeKpiCard({
            id: "notes_sold",
            metricId: "marketplace_items_sold",
            label: "Notes & folders sold",
            current: Number(p.sold_cur ?? 0),
            previous: Number(p.sold_prev ?? 0),
            unit: "integer",
            footnote: `${soldTotal.toLocaleString("en-IN")} cumulative captured sales`,
            higherIsBetter: true,
        }),
        makeKpiCard({
            id: "net_revenue",
            metricId: "net_captured_revenue",
            label: "Net captured revenue",
            current: Number(p.rev_cur_paise ?? 0),
            previous: Number(p.rev_prev_paise ?? 0),
            unit: "currency_paise",
            footnote: `${formatMetricValue(revTotalPaise, "currency_paise")} lifetime captured before payouts`,
            higherIsBetter: true,
        }),
    ];

    const seriesKeys = buildDateSeriesKeys(window);
    const growthMap = new Map(growthSeriesRes.rows.map((r: any) => [String(r.bucket), Number(r.new_accounts ?? 0)]));
    const activeMap = new Map(activeSeriesRes.rows.map((r: any) => [String(r.bucket), Number(r.active_users ?? 0)]));
    const revMap = new Map(
        revenueSeriesRes.rows.map((r: any) => [
            String(r.bucket),
            { paise: Number(r.revenue_paise ?? 0), orders: Number(r.purchase_count ?? 0) },
        ]),
    );

    const growthTimeseries = seriesKeys.map((bucket) => ({
        bucket,
        newAccounts: growthMap.get(bucket) ?? 0,
        activeUsers: activeMap.get(bucket) ?? 0,
        revenuePaise: revMap.get(bucket)?.paise ?? 0,
        orders: revMap.get(bucket)?.orders ?? 0,
    }));

    const denominatorPersonal = Math.max(1, personalUsers);
    const denominatorAll = Math.max(1, totalUsers);

    const featureEngagement = [
        {
            id: "developer_profiles",
            label: "Developer profiles",
            users: Number(f.dev_profile_users ?? 0),
            adoptionPercent: Number(((Number(f.dev_profile_users ?? 0) / denominatorPersonal) * 100).toFixed(1)),
        },
        {
            id: "leaderboards",
            label: "Orbix Score leaderboard",
            users: Number(f.leaderboard_users ?? 0),
            adoptionPercent: Number(((Number(f.leaderboard_users ?? 0) / denominatorPersonal) * 100).toFixed(1)),
        },
        {
            id: "events",
            label: "Club events & registrations",
            users: Number(f.event_users ?? 0),
            adoptionPercent: Number(((Number(f.event_users ?? 0) / denominatorAll) * 100).toFixed(1)),
        },
        {
            id: "certificates",
            label: "Certificate wallet",
            users: Number(f.certificate_users ?? 0),
            adoptionPercent: Number(((Number(f.certificate_users ?? 0) / denominatorPersonal) * 100).toFixed(1)),
        },
        {
            id: "projects",
            label: "Project showcases",
            users: Number(f.project_users ?? 0),
            adoptionPercent: Number(((Number(f.project_users ?? 0) / denominatorPersonal) * 100).toFixed(1)),
        },
        {
            id: "resumes",
            label: "Resume intelligence",
            users: Number(f.resume_users ?? 0),
            adoptionPercent: Number(((Number(f.resume_users ?? 0) / denominatorPersonal) * 100).toFixed(1)),
        },
        {
            id: "marketplace",
            label: "Marketplace buyers",
            users: Number(f.marketplace_buyers ?? 0),
            adoptionPercent: Number(((Number(f.marketplace_buyers ?? 0) / denominatorAll) * 100).toFixed(1)),
        },
    ];

    const liveTraffic = getLiveTrafficSummary();
    const runtime = getRuntimeInfrastructureSnapshot();
    const histTotalReqs = Number(apiH.total_requests ?? 0);
    const histTotal5xx = Number(apiH.total_5xx ?? 0);
    const apiP95 = histTotalReqs > 0 ? Number(Number(apiH.p95_ms ?? 0).toFixed(1)) : liveTraffic.p95Ms;
    const errorRatePct = histTotalReqs > 0
        ? Number(((histTotal5xx / histTotalReqs) * 100).toFixed(2))
        : liveTraffic.errorRatePercent;

    const totalProbes = Number(avail.total_probes ?? 0);
    const healthyProbes = Number(avail.healthy_probes ?? 0);
    const earliestProbeMs = avail.earliest_probe ? Date.parse(avail.earliest_probe) : NaN;
    const probeDays = Number.isFinite(earliestProbeMs) ? (Date.now() - earliestProbeMs) / 86_400_000 : 0;
    const uptimePercent = totalProbes > 0 ? Number(((healthyProbes / totalProbes) * 100).toFixed(2)) : null;

    const redisDep = healthProbes.dependencies.find((d) => d.id === "redis");
    const diskDep = healthProbes.dependencies.find((d) => d.id === "filesystem");

    return {
        generatedAt: new Date().toISOString(),
        window,
        overallStatus: healthProbes.overallState as HealthState,
        kpis,
        growthTimeseries,
        accountDistribution: [
            { id: "personal", label: "Personal", count: personalUsers },
            { id: "club", label: "Club", count: clubUsers },
            { id: "creator", label: "Creator", count: totalCreators },
        ],
        featureEngagement,
        orbixScoreSummary: {
            scoredUsers: Number(os.scored_users ?? 0),
            meanScore: Number(os.avg_score ?? 0),
            topScore: Number(os.top_score ?? 0),
            version: "v2.0.0",
        },
        infrastructure: {
            cpuUsagePercent: runtime.cpuUsagePercentEstimate,
            memoryUsedPercent: runtime.osMemoryUsedPercent,
            diskUsedPercent: typeof diskDep?.details?.usedPercent === "number" ? diskDep.details.usedPercent : null,
            redisHitRatePercent: typeof redisDep?.details?.hitRatePercent === "number" ? redisDep.details.hitRatePercent : null,
            apiP95Ms: apiP95,
            httpErrorRatePercent: errorRatePct,
            uptime30dPercent: uptimePercent,
            uptimeStatus: probeDays >= 29.5 ? "implemented_and_verified" : "requires_historical_data",
            uptimeHistoryDays: Number(probeDays.toFixed(1)),
        },
    };
}

export async function getDashboardHealth() {
    const probes = await runLiveDependencyProbes(true);
    const runtime = getRuntimeInfrastructureSnapshot();
    const traffic = getLiveTrafficSummary();

    const recentTransitionsRes = await safeQuery(
        `SELECT dependency_id, state, latency_ms, summary, checked_at
         FROM orbix_analytics.dependency_health_snapshots
         WHERE state <> 'operational' AND checked_at >= NOW() - INTERVAL '24 hours'
         ORDER BY checked_at DESC
         LIMIT 25`,
    );

    return {
        checkedAt: probes.checkedAt,
        overallState: probes.overallState,
        dependencies: probes.dependencies,
        runtime,
        traffic,
        recentNonOperationalSnapshots: recentTransitionsRes.rows,
    };
}

export async function getDashboardAttention(): Promise<{
    generatedAt: string;
    items: AttentionItemDTO[];
}> {
    const [probes, traffic, signalsRes] = await Promise.all([
        runLiveDependencyProbes(false),
        Promise.resolve(getLiveTrafficSummary()),
        safeQuery(`
            SELECT
                (SELECT COUNT(*) FROM public.email_dead_letters WHERE discarded = false AND recovered_at IS NULL) AS dlq_open,
                (SELECT COUNT(*) FROM public.club_verification_requests WHERE status IN ('pending', 'under_review')) AS pending_clubs,
                (SELECT COUNT(*) FROM public.college_verifications WHERE status IN ('PENDING', 'PROCESSING')) AS pending_colleges,
                (SELECT COUNT(*) FROM public.educator_notes WHERE NOT verified AND verification_requested_at IS NOT NULL AND deleted_at IS NULL) AS pending_notes_review,
                (SELECT COUNT(*) FROM public.help_tickets WHERE status IN ('open', 'in_progress')) AS open_tickets,
                (SELECT COUNT(*) FROM public.user_sessions WHERE status = 'active' AND revoked_at IS NULL AND expires_at > NOW() AND risk_level IN ('high', 'critical')) AS high_risk_sessions,
                (SELECT COUNT(*) FROM orbix_analytics.analytics_watermarks WHERE status = 'error' OR lag_seconds > 300) AS unhealthy_watermarks,
                (SELECT COUNT(*) FROM public.resume_cleanup_queue WHERE status = 'failed') AS failed_resume_cleanup
        `),
    ]);

    const items: AttentionItemDTO[] = [];
    const nowIso = new Date().toISOString();
    const s = signalsRes.rows[0] || {};

    // 1. Degraded or unavailable configured dependencies
    for (const dep of probes.dependencies) {
        if (dep.state === "unavailable" && dep.configured) {
            items.push({
                id: `dep-${dep.id}`,
                severity: dep.category === "core" ? "critical" : "warning",
                title: `${dep.name} unavailable`,
                summary: dep.summary,
                domain: "integrations",
                metricValue: "Unavailable",
                detectedAt: dep.checkedAt,
                correlatedSignals: [
                    `API p95 latency currently ${traffic.p95Ms} ms`,
                    `HTTP 5xx rate ${traffic.errorRatePercent}%`,
                ],
                actionHref: "/admin/analytics/integrations",
            });
        } else if (dep.state === "degraded") {
            items.push({
                id: `dep-${dep.id}`,
                severity: "warning",
                title: `${dep.name} degraded`,
                summary: dep.summary,
                domain: "integrations",
                metricValue: "Degraded",
                detectedAt: dep.checkedAt,
                correlatedSignals: [
                    `API 5xx rate: ${traffic.errorRatePercent}%`,
                    `DB query p95: ${traffic.dbQueryStats.p95QueryMs} ms`,
                ],
                actionHref: "/admin/analytics/integrations",
            });
        }
    }

    // 2. Elevated live API latency / errors
    if (traffic.requestsPerMin > 0 && (traffic.p95Ms > 500 || traffic.errorRatePercent > 2)) {
        items.push({
            id: "api-latency-or-error",
            severity: traffic.errorRatePercent > 5 || traffic.p95Ms > 1200 ? "critical" : "warning",
            title: "Elevated API latency or 5xx error rate",
            summary: `Live API p95 is ${traffic.p95Ms} ms with ${traffic.errorRatePercent}% 5xx rate over ${traffic.requestsPerMin} req/min.`,
            domain: "api",
            metricValue: `${traffic.p95Ms} ms · ${traffic.errorRatePercent}%`,
            detectedAt: nowIso,
            correlatedSignals: [
                `PostgreSQL p95 query timing: ${traffic.dbQueryStats.p95QueryMs} ms`,
                `Runtime load/CPU estimate: ${getRuntimeInfrastructureSnapshot().cpuUsagePercentEstimate}%`,
            ],
            actionHref: "/admin/analytics/api",
        });
    }

    // 3. Email Dead Letter Queue
    const dlqOpen = Number(s.dlq_open ?? 0);
    if (dlqOpen > 0) {
        items.push({
            id: "email-dlq-open",
            severity: dlqOpen >= 10 ? "critical" : "warning",
            title: "Email dead-letter queue has unresolved messages",
            summary: `${dlqOpen} undelivered email job(s) require inspection via email ops tooling.`,
            domain: "jobs",
            metricValue: `${dlqOpen} dead letters`,
            detectedAt: nowIso,
            correlatedSignals: ["Cross-check Resend / SMTP provider status in Integrations"],
            actionHref: "/admin/analytics/jobs",
        });
    }

    // 4. Security high-risk sessions
    const highRisk = Number(s.high_risk_sessions ?? 0);
    if (highRisk > 0) {
        items.push({
            id: "security-high-risk-sessions",
            severity: highRisk >= 5 ? "critical" : "warning",
            title: "Active high-risk user sessions detected",
            summary: `${highRisk} active session(s) currently flagged high/critical risk in user_sessions.`,
            domain: "security",
            metricValue: `${highRisk} flagged`,
            detectedAt: nowIso,
            correlatedSignals: ["Review security timeline and sign-in anomalies in Security analytics"],
            actionHref: "/admin/analytics/security",
        });
    }

    // 5. Pending human verification & moderation backlogs
    const pendingClubs = Number(s.pending_clubs ?? 0);
    const pendingColleges = Number(s.pending_colleges ?? 0);
    const pendingNotes = Number(s.pending_notes_review ?? 0);
    const openTickets = Number(s.open_tickets ?? 0);

    if (pendingClubs > 0 || pendingColleges > 0 || pendingNotes > 0) {
        items.push({
            id: "verification-queues",
            severity: "info",
            title: "Pending verification & moderation queues",
            summary: `${pendingClubs} club requests, ${pendingColleges} college verifications, and ${pendingNotes} creator notes awaiting review.`,
            domain: "clubs",
            metricValue: `${pendingClubs + pendingColleges + pendingNotes} pending`,
            detectedAt: nowIso,
            correlatedSignals: [`${openTickets} open help tickets also in backlog`],
            actionHref: "/admin/analytics/clubs",
        });
    }

    // 6. Unhealthy analytics watermarks / data quality
    const unhealthyWatermarks = Number(s.unhealthy_watermarks ?? 0);
    if (unhealthyWatermarks > 0) {
        items.push({
            id: "analytics-watermarks",
            severity: "warning",
            title: "Analytics rollup pipeline lag or error",
            summary: `${unhealthyWatermarks} telemetry/rollup pipeline watermark(s) reported error or >300s lag.`,
            domain: "data-quality",
            metricValue: `${unhealthyWatermarks} stalled`,
            detectedAt: nowIso,
            correlatedSignals: ["Inspect rollup watermarks and outbox queue under Data Quality"],
            actionHref: "/admin/analytics/data-quality",
        });
    }

    return { generatedAt: nowIso, items };
}
