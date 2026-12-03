import type { PoolClient } from "pg";
import type { AnalyticsQueryWindow } from "../../../../shared/adminAnalytics/contracts.js";
import { ORBIX_ANALYTICS_COVERAGE_MATRIX } from "../../../../shared/adminAnalytics/coverageMatrix.js";
import { buildDateSeriesKeys, safeQuery } from "./analyticsQueryUtils.js";
import { OBSERVED_ATTENDANCE } from "../events/eventRecordMetrics.js";
import { buildKpi, type DomainAnalyticsPayload } from "./analyticsDomainTypes.js";

function metaFor(slug: DomainAnalyticsPayload["section"]) {
    return ORBIX_ANALYTICS_COVERAGE_MATRIX.find((m) => m.domain === slug)!;
}

export async function getPersonalSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("personal");
    const [summaryRes, bucketsRes, pillarsRes] = await Promise.all([
        safeQuery(`
            SELECT
                COUNT(*) FILTER (WHERE COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false) AS total_entries,
                COUNT(*) FILTER (WHERE orbix_score > 0 AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false) AS scored_entries,
                COUNT(*) FILTER (WHERE is_verified = true AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false) AS verified_coders,
                COUNT(*) FILTER (WHERE is_public = true AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false) AS public_entries,
                COALESCE(ROUND(AVG(orbix_score) FILTER (WHERE orbix_score > 0 AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false)), 0) AS mean_score,
                COALESCE(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY orbix_score) FILTER (WHERE orbix_score > 0 AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false), 0) AS p50_score,
                COALESCE(MAX(orbix_score) FILTER (WHERE COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false), 0) AS max_score
            FROM public.leaderboard_entries
        `),
        safeQuery(`
            SELECT
                COUNT(*) FILTER (WHERE orbix_score BETWEEN 1 AND 1999) AS b_0_2k,
                COUNT(*) FILTER (WHERE orbix_score BETWEEN 2000 AND 3999) AS b_2k_4k,
                COUNT(*) FILTER (WHERE orbix_score BETWEEN 4000 AND 5999) AS b_4k_6k,
                COUNT(*) FILTER (WHERE orbix_score BETWEEN 6000 AND 7999) AS b_6k_8k,
                COUNT(*) FILTER (WHERE orbix_score >= 8000) AS b_8k_10k
            FROM public.leaderboard_entries
            WHERE orbix_score > 0 AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false
        `),
        safeQuery(`
            SELECT
                COALESCE(ROUND(AVG((score_breakdown->'pillars'->>'problemSolving')::numeric), 1), 0) AS ps,
                COALESCE(ROUND(AVG((score_breakdown->'pillars'->>'contestPerformance')::numeric), 1), 0) AS cp,
                COALESCE(ROUND(AVG((score_breakdown->'pillars'->>'openSource')::numeric), 1), 0) AS os,
                COALESCE(ROUND(AVG((score_breakdown->'pillars'->>'projectQuality')::numeric), 1), 0) AS pq,
                COALESCE(ROUND(AVG((score_breakdown->'pillars'->>'consistency')::numeric), 1), 0) AS co,
                COALESCE(ROUND(AVG((score_breakdown->'pillars'->>'technicalWriting')::numeric), 1), 0) AS tw
            FROM public.leaderboard_entries
            WHERE orbix_score > 0 AND COALESCE((score_breakdown->>'demoFixture')::boolean, false) = false
        `),
    ]);

    const s = summaryRes.rows[0] || {};
    const b = bucketsRes.rows[0] || {};
    const p = pillarsRes.rows[0] || {};

    return {
        section: "personal",
        title: meta.title,
        summary: "Orbix Score v2.0.0 (0–10,000 pts across 6 weighted engineering pillars), leaderboard participation, and privacy posture.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "per-scored", metricId: "orbix_score_mean", label: "Scored coders", current: Number(s.scored_entries ?? 0), unit: "integer" }),
            buildKpi({ id: "per-mean", metricId: "orbix_score_mean", label: "Mean Orbix Score", current: Number(s.mean_score ?? 0), unit: "score" }),
            buildKpi({ id: "per-median", metricId: "orbix_score_mean", label: "Median Orbix Score", current: Number(s.p50_score ?? 0), unit: "score" }),
            buildKpi({ id: "per-max", metricId: "orbix_score_mean", label: "Top Orbix Score", current: Number(s.max_score ?? 0), unit: "score" }),
            buildKpi({ id: "per-verified", metricId: "orbix_score_mean", label: "Verified coders", current: Number(s.verified_coders ?? 0), unit: "integer" }),
            buildKpi({ id: "per-public", metricId: "orbix_score_mean", label: "Public leaderboard profiles", current: Number(s.public_entries ?? 0), unit: "integer" }),
        ],
        charts: [
            {
                id: "per-score-buckets",
                title: "Orbix Score Distribution (0–10,000 pts)",
                kind: "bar",
                unit: "integer",
                xAxis: ["1–1,999", "2,000–3,999", "4,000–5,999", "6,000–7,999", "8,000–10,000"],
                series: [{
                    name: "Coders",
                    color: "#a78bfa",
                    data: [Number(b.b_0_2k ?? 0), Number(b.b_2k_4k ?? 0), Number(b.b_4k_6k ?? 0), Number(b.b_6k_8k ?? 0), Number(b.b_8k_10k ?? 0)],
                }],
            },
            {
                id: "per-pillar-radar",
                title: "6-Pillar Mean Scores (Orbix Score v2.0.0)",
                kind: "radar",
                radarIndicators: [
                    { name: "Problem Solving (3500)", max: 3500 },
                    { name: "Contests (2000)", max: 2000 },
                    { name: "Open Source (2000)", max: 2000 },
                    { name: "Repo Quality (1000)", max: 1000 },
                    { name: "Consistency (1000)", max: 1000 },
                    { name: "Writing (500)", max: 500 },
                ],
                series: [{
                    name: "Mean pillar points",
                    data: [Number(p.ps ?? 0), Number(p.cp ?? 0), Number(p.os ?? 0), Number(p.pq ?? 0), Number(p.co ?? 0), Number(p.tw ?? 0)],
                }],
            },
        ],
        tables: [],
        gapsAndCaveats: [
            "Synthetic demo fixtures (score_breakdown->>'demoFixture' = true) are strictly excluded from all production totals.",
        ],
    };
}

export async function getDeveloperSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("developer");
    const [totalsRes, portalsRes, githubRes] = await Promise.all([
        safeQuery(`
            SELECT
                COUNT(*) AS total_links,
                COUNT(*) FILTER (WHERE verified = true) AS verified_links,
                COUNT(*) FILTER (WHERE last_sync_status = 'valid') AS valid_sync,
                COUNT(*) FILTER (WHERE last_sync_status <> 'valid') AS failing_sync,
                COUNT(*) FILTER (WHERE is_public = false) AS private_links,
                COUNT(DISTINCT user_id) AS unique_developers
            FROM public.user_links
        `),
        safeQuery(`
            SELECT portal,
                   COUNT(*) AS connected,
                   COUNT(*) FILTER (WHERE verified = true) AS verified,
                   COUNT(*) FILTER (WHERE last_sync_status = 'valid') AS synced_ok,
                   COUNT(*) FILTER (WHERE last_sync_status <> 'valid') AS sync_errors
            FROM public.user_links
            GROUP BY portal
            ORDER BY connected DESC
        `),
        safeQuery(`
            SELECT COUNT(*) AS installations FROM public.user_github_installations
        `),
    ]);

    const t = totalsRes.rows[0] || {};
    const totalLinks = Number(t.total_links ?? 0);
    const validSync = Number(t.valid_sync ?? 0);
    const syncRate = totalLinks > 0 ? Number(((validSync / totalLinks) * 100).toFixed(2)) : 0;

    return {
        section: "developer",
        title: meta.title,
        summary: "Connected handles, ownership verification states, and synchronization health across 16 developer platform adapters.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "dev-links", metricId: "dev_sync_success_rate", label: "Connected handles", current: totalLinks, unit: "integer" }),
            buildKpi({ id: "dev-users", metricId: "dev_sync_success_rate", label: "Connected developers", current: Number(t.unique_developers ?? 0), unit: "integer" }),
            buildKpi({ id: "dev-verified", metricId: "dev_sync_success_rate", label: "Ownership verified", current: Number(t.verified_links ?? 0), unit: "integer" }),
            buildKpi({ id: "dev-sync-rate", metricId: "dev_sync_success_rate", label: "Sync success rate", current: syncRate, unit: "percent" }),
            buildKpi({ id: "dev-failing", metricId: "dev_sync_success_rate", label: "Sync errors", current: Number(t.failing_sync ?? 0), unit: "integer", higherIsBetter: false }),
            buildKpi({ id: "dev-gh-apps", metricId: "dev_sync_success_rate", label: "GitHub App installs", current: Number(githubRes.rows[0]?.installations ?? 0), unit: "integer" }),
        ],
        charts: [
            {
                id: "dev-portals-bar",
                title: "Connections by Developer Platform",
                kind: "horizontal_bar",
                unit: "integer",
                items: portalsRes.rows.map((r: any) => ({ name: String(r.portal), value: Number(r.connected ?? 0) })),
                emptyReason: portalsRes.rows.length === 0 ? "No external developer platforms linked yet." : undefined,
            },
        ],
        tables: [
            {
                id: "dev-portals-table",
                title: "Adapter Synchronization Breakdown",
                columns: [
                    { key: "portal", label: "Platform" },
                    { key: "connected", label: "Connected", align: "right" },
                    { key: "verified", label: "Verified", align: "right" },
                    { key: "syncedOk", label: "Synced Valid", align: "right" },
                    { key: "syncErrors", label: "Sync Errors", align: "right" },
                ],
                rows: portalsRes.rows.map((r: any) => ({
                    portal: String(r.portal),
                    connected: Number(r.connected ?? 0),
                    verified: Number(r.verified ?? 0),
                    syncedOk: Number(r.synced_ok ?? 0),
                    syncErrors: Number(r.sync_errors ?? 0),
                })),
            },
        ],
        gapsAndCaveats: [],
    };
}

export async function getCollegesSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("colleges");
    const [instRes, verifRes, stateRes, reqRes] = await Promise.all([
        safeQuery(`
            SELECT
                COUNT(*) AS total_institutions,
                COUNT(*) FILTER (WHERE verification_status = 'verified') AS verified_institutions,
                COUNT(*) FILTER (WHERE sheerid_organization_id IS NOT NULL) AS sheerid_mapped
            FROM public.institutions
        `),
        safeQuery(`
            SELECT status, COALESCE(provider, 'legacy_ocr') AS provider, COUNT(*) AS cnt,
                   ROUND(AVG(ocr_confidence), 1) AS avg_ocr
            FROM public.college_verifications
            GROUP BY 1, 2 ORDER BY cnt DESC
        `),
        safeQuery(`
            SELECT COALESCE(NULLIF(TRIM(state), ''), 'Unspecified') AS state_name, COUNT(*) AS institutions
            FROM public.institutions
            GROUP BY 1 ORDER BY institutions DESC LIMIT 12
        `),
        safeQuery(`
            SELECT status, COUNT(*) AS cnt
            FROM public.institution_verification_requests
            GROUP BY 1 ORDER BY cnt DESC
        `),
    ]);

    const i = instRes.rows[0] || {};
    let approved = 0;
    let pending = 0;
    let rejectedOrInvalid = 0;
    for (const row of verifRes.rows) {
        const cnt = Number(row.cnt ?? 0);
        if (row.status === "APPROVED") approved += cnt;
        else if (row.status === "PENDING" || row.status === "PROCESSING") pending += cnt;
        else if (row.status === "REJECTED" || row.status === "INVALIDATED") rejectedOrInvalid += cnt;
    }

    return {
        section: "colleges",
        title: meta.title,
        summary: "AISHE institution directory, SheerID/student verification pipeline outcomes, and state coverage.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "col-inst", metricId: "total_accounts", label: "Directory institutions", current: Number(i.total_institutions ?? 0), unit: "integer" }),
            buildKpi({ id: "col-sheerid-org", metricId: "total_accounts", label: "SheerID-mapped colleges", current: Number(i.sheerid_mapped ?? 0), unit: "integer" }),
            buildKpi({ id: "col-approved", metricId: "total_accounts", label: "Approved student verifications", current: approved, unit: "integer" }),
            buildKpi({ id: "col-pending", metricId: "total_accounts", label: "Pending / processing", current: pending, unit: "integer", higherIsBetter: false }),
            buildKpi({ id: "col-rejected", metricId: "total_accounts", label: "Rejected / invalidated", current: rejectedOrInvalid, unit: "integer", higherIsBetter: false }),
        ],
        charts: [
            {
                id: "col-states-bar",
                title: "Top States by Registered Institutions",
                kind: "horizontal_bar",
                unit: "integer",
                items: stateRes.rows.map((r: any) => ({ name: String(r.state_name), value: Number(r.institutions ?? 0) })),
            },
        ],
        tables: [
            {
                id: "col-verif-table",
                title: "Verification Statuses by Provider",
                columns: [
                    { key: "status", label: "Status" },
                    { key: "provider", label: "Provider" },
                    { key: "count", label: "Verifications", align: "right" },
                    { key: "avgOcr", label: "Avg OCR Conf %", align: "right" },
                ],
                rows: verifRes.rows.map((r: any) => ({
                    status: String(r.status),
                    provider: String(r.provider),
                    count: Number(r.cnt ?? 0),
                    avgOcr: r.avg_ocr !== null ? Number(r.avg_ocr) : null,
                })),
            },
            {
                id: "col-inst-requests",
                title: "Unlisted Institution Requests",
                columns: [
                    { key: "status", label: "Request Status" },
                    { key: "count", label: "Count", align: "right" },
                ],
                rows: reqRes.rows.map((r: any) => ({ status: String(r.status), count: Number(r.cnt ?? 0) })),
            },
        ],
        gapsAndCaveats: [],
    };
}

export async function getClubsSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("clubs");
    const [clubRes, reqRes, credRes, annRes] = await Promise.all([
        safeQuery(`
            SELECT
                COUNT(*) AS total_clubs,
                COUNT(*) FILTER (WHERE is_active = true) AS active_clubs,
                COUNT(*) FILTER (WHERE publication_status = 'published') AS published_clubs,
                COUNT(*) FILTER (WHERE recruitment_status = 'open') AS recruiting_clubs
            FROM public.verified_clubs
        `),
        safeQuery(`SELECT status, COUNT(*) AS cnt FROM public.club_verification_requests GROUP BY 1 ORDER BY cnt DESC`),
        safeQuery(`
            SELECT
                COALESCE(ROUND(AVG(current_score), 1), 0) AS mean_score,
                COALESCE(ROUND(AVG((dimensional_scores->>'eventDelivery')::numeric), 1), 50) AS d_delivery,
                COALESCE(ROUND(AVG((dimensional_scores->>'scheduleReliability')::numeric), 1), 50) AS d_schedule,
                COALESCE(ROUND(AVG((dimensional_scores->>'communication')::numeric), 1), 50) AS d_comm,
                COALESCE(ROUND(AVG((dimensional_scores->>'participantExperience')::numeric), 1), 50) AS d_exp,
                COALESCE(ROUND(AVG((dimensional_scores->>'cancellationReliability')::numeric), 1), 50) AS d_cancel,
                COALESCE(ROUND(AVG((dimensional_scores->>'certificateIntegrity')::numeric), 1), 50) AS d_cert,
                COUNT(*) FILTER (WHERE score_level = 'critical') AS lvl_critical,
                COUNT(*) FILTER (WHERE score_level = 'developing') AS lvl_developing,
                COUNT(*) FILTER (WHERE score_level = 'reliable') AS lvl_reliable,
                COUNT(*) FILTER (WHERE score_level = 'trusted') AS lvl_trusted,
                COUNT(*) FILTER (WHERE score_level = 'exceptional') AS lvl_exceptional
            FROM public.club_credibility_snapshots
        `),
        safeQuery(
            `SELECT COUNT(*) AS cnt FROM public.club_announcements WHERE created_at >= $1 AND created_at <= $2`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const cl = clubRes.rows[0] || {};
    const cr = credRes.rows[0] || {};

    return {
        section: "clubs",
        title: meta.title,
        summary: "Verified campus clubs, onboarding review queues, recruitment status, and 6-dimension Bayesian credibility.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "club-active", metricId: "total_clubs", label: "Active verified clubs", current: Number(cl.active_clubs ?? 0), unit: "integer" }),
            buildKpi({ id: "club-pub", metricId: "total_clubs", label: "Published profiles", current: Number(cl.published_clubs ?? 0), unit: "integer" }),
            buildKpi({ id: "club-rec", metricId: "total_clubs", label: "Recruitment open", current: Number(cl.recruiting_clubs ?? 0), unit: "integer" }),
            buildKpi({ id: "club-cred", metricId: "club_credibility_mean", label: "Mean credibility score", current: Number(cr.mean_score ?? 50), unit: "score" }),
            buildKpi({ id: "club-ann", metricId: "total_clubs", label: "Announcements (window)", current: Number(annRes.rows[0]?.cnt ?? 0), unit: "integer" }),
        ],
        charts: [
            {
                id: "club-cred-levels",
                title: "Credibility Tier Distribution",
                kind: "donut",
                unit: "integer",
                items: [
                    { name: "Exceptional", value: Number(cr.lvl_exceptional ?? 0) },
                    { name: "Trusted", value: Number(cr.lvl_trusted ?? 0) },
                    { name: "Reliable", value: Number(cr.lvl_reliable ?? 0) },
                    { name: "Developing", value: Number(cr.lvl_developing ?? 0) },
                    { name: "Critical", value: Number(cr.lvl_critical ?? 0) },
                ],
            },
            {
                id: "club-cred-radar",
                title: "6 Credibility Dimensions (0–100)",
                kind: "radar",
                radarIndicators: [
                    { name: "Event Delivery", max: 100 },
                    { name: "Schedule Reliability", max: 100 },
                    { name: "Communication", max: 100 },
                    { name: "Participant Exp", max: 100 },
                    { name: "Cancellation Rel.", max: 100 },
                    { name: "Certificate Int.", max: 100 },
                ],
                series: [{
                    name: "Mean dimension score",
                    data: [
                        Number(cr.d_delivery ?? 50),
                        Number(cr.d_schedule ?? 50),
                        Number(cr.d_comm ?? 50),
                        Number(cr.d_exp ?? 50),
                        Number(cr.d_cancel ?? 50),
                        Number(cr.d_cert ?? 50),
                    ],
                }],
            },
        ],
        tables: [
            {
                id: "club-verification-queue",
                title: "Club Verification Pipeline",
                columns: [
                    { key: "status", label: "Review Status" },
                    { key: "count", label: "Requests", align: "right" },
                ],
                rows: reqRes.rows.map((r: any) => ({ status: String(r.status), count: Number(r.cnt ?? 0) })),
            },
        ],
        gapsAndCaveats: [],
    };
}

export async function getEventsSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("events");
    const [eventsRes, regsRes, lifecycleRes, sharesRes] = await Promise.all([
        safeQuery(`
            SELECT status, scope, COUNT(*) AS cnt, COALESCE(SUM(registered_count), 0) AS total_reg
            FROM public.club_events
            GROUP BY 1, 2 ORDER BY cnt DESC
        `),
        safeQuery(
            `SELECT
                COUNT(*) AS total_regs,
                COUNT(*) FILTER (WHERE status = 'registered') AS registered_cnt,
                COUNT(*) FILTER (WHERE ${OBSERVED_ATTENDANCE}) AS attended_cnt,
                COUNT(*) FILTER (WHERE team_id IS NOT NULL) AS team_regs
             FROM public.club_event_registrations
             WHERE created_at >= $1 AND created_at <= $2`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(`
            SELECT
                (SELECT COUNT(*) FROM public.club_event_stages) AS total_stages,
                (SELECT COUNT(*) FROM public.club_event_stage_submissions) AS total_submissions,
                (SELECT COUNT(*) FROM public.club_event_evaluations) AS total_evaluations,
                (SELECT COUNT(*) FROM public.club_event_likes) AS total_likes
        `),
        safeQuery(
            `SELECT share_type, COUNT(*) AS cnt
             FROM public.club_event_shares
             WHERE created_at >= $1 AND created_at <= $2
             GROUP BY 1`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const reg = regsRes.rows[0] || {};
    const lf = lifecycleRes.rows[0] || {};
    const regTotal = Number(reg.total_regs ?? 0);
    const attended = Number(reg.attended_cnt ?? 0);
    const attendanceRate = regTotal > 0 ? Number(((attended / regTotal) * 100).toFixed(1)) : 0;
    const internalShares = Number(sharesRes.rows.find((r: any) => r.share_type === "internal")?.cnt ?? 0);
    const externalShares = Number(sharesRes.rows.find((r: any) => r.share_type === "external")?.cnt ?? 0);
    const copyLinks = Number(sharesRes.rows.find((r: any) => r.share_type === "copy_link")?.cnt ?? 0);

    return {
        section: "events",
        title: meta.title,
        summary: "Event publishing, registration-to-attendance funnels, multi-stage submissions, judge evaluations, likes, and internal vs external sharing.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "evt-regs", metricId: "published_events", label: "Registrations (window)", current: regTotal, unit: "integer" }),
            buildKpi({ id: "evt-att", metricId: "published_events", label: "Check-in / attendance rate", current: attendanceRate, unit: "percent" }),
            buildKpi({ id: "evt-subs", metricId: "published_events", label: "Stage submissions", current: Number(lf.total_submissions ?? 0), unit: "integer" }),
            buildKpi({ id: "evt-evals", metricId: "published_events", label: "Judge evaluations", current: Number(lf.total_evaluations ?? 0), unit: "integer" }),
            buildKpi({ id: "evt-shares", metricId: "published_events", label: "Event shares (window)", current: internalShares + externalShares + copyLinks, unit: "integer", footnote: `${internalShares} internal · ${externalShares} external · ${copyLinks} copy link` }),
            buildKpi({ id: "evt-likes", metricId: "published_events", label: "Total event likes", current: Number(lf.total_likes ?? 0), unit: "integer" }),
        ],
        charts: [
            {
                id: "evt-funnel",
                title: "Event Participation Funnel",
                kind: "funnel",
                unit: "integer",
                items: [
                    { name: "Registrations", value: regTotal },
                    { name: "Stage Submissions", value: Number(lf.total_submissions ?? 0) },
                    { name: "Judge Evaluations", value: Number(lf.total_evaluations ?? 0) },
                    { name: "Checked-in Attended", value: attended },
                ],
            },
            {
                id: "evt-shares-donut",
                title: "Event Share Channels (Window)",
                kind: "donut",
                unit: "integer",
                items: [
                    { name: "Internal Orbix Share", value: internalShares },
                    { name: "External Share", value: externalShares },
                    { name: "Copy Link", value: copyLinks },
                ],
            },
        ],
        tables: [
            {
                id: "evt-status-scope",
                title: "Events by Status & Scope",
                columns: [
                    { key: "status", label: "Status" },
                    { key: "scope", label: "Scope" },
                    { key: "count", label: "Events", align: "right" },
                    { key: "totalReg", label: "Registered Count", align: "right" },
                ],
                rows: eventsRes.rows.map((r: any) => ({
                    status: String(r.status),
                    scope: String(r.scope),
                    count: Number(r.cnt ?? 0),
                    totalReg: Number(r.total_reg ?? 0),
                })),
            },
        ],
        gapsAndCaveats: [],
    };
}

export async function getCertificatesSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("certificates");
    const [certRes, batchRes, tmplRes] = await Promise.all([
        safeQuery(`
            SELECT
                COUNT(*) AS total_issued,
                COUNT(*) FILTER (WHERE is_revoked = true) AS revoked_count,
                COUNT(*) FILTER (WHERE created_at >= $1 AND created_at <= $2) AS issued_window,
                COALESCE(SUM(verification_count), 0) AS total_verifications
            FROM public.club_certificates
        `, [window.fromIso, window.toIso]),
        safeQuery(`
            SELECT status, COUNT(*) AS batches, COALESCE(SUM(total_recipients), 0) AS recipients
            FROM public.certificate_batches
            GROUP BY 1 ORDER BY batches DESC
        `),
        safeQuery(`
            SELECT COUNT(*) AS template_count,
                   (SELECT COUNT(*) FROM public.certificate_template_view_history) AS template_views
            FROM public.certificate_templates
        `),
    ]);

    const c = certRes.rows[0] || {};
    const t = tmplRes.rows[0] || {};

    return {
        section: "certificates",
        title: meta.title,
        summary: "Digital credential issuance, batch generation statuses, revocations, and public verification lookups.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "cert-total", metricId: "total_clubs", label: "Certificates issued", current: Number(c.total_issued ?? 0), unit: "integer" }),
            buildKpi({ id: "cert-win", metricId: "total_clubs", label: "Issued (window)", current: Number(c.issued_window ?? 0), unit: "integer" }),
            buildKpi({ id: "cert-rev", metricId: "total_clubs", label: "Revoked certificates", current: Number(c.revoked_count ?? 0), unit: "integer", higherIsBetter: false }),
            buildKpi({ id: "cert-ver", metricId: "total_clubs", label: "Public verification checks", current: Number(c.total_verifications ?? 0), unit: "integer" }),
            buildKpi({ id: "cert-tmpl-views", metricId: "total_clubs", label: "Template gallery views", current: Number(t.template_views ?? 0), unit: "integer" }),
        ],
        charts: [
            {
                id: "cert-batches-bar",
                title: "Certificate Batch Pipeline Statuses",
                kind: "bar",
                unit: "integer",
                xAxis: batchRes.rows.map((r: any) => String(r.status)),
                series: [{ name: "Batches", color: "#34d399", data: batchRes.rows.map((r: any) => Number(r.batches ?? 0)) }],
                emptyReason: batchRes.rows.length === 0 ? "No certificate batches executed yet." : undefined,
            },
        ],
        tables: [
            {
                id: "cert-batch-table",
                title: "Batch Job Recipient Volume",
                columns: [
                    { key: "status", label: "Batch Status" },
                    { key: "batches", label: "Batches", align: "right" },
                    { key: "recipients", label: "Recipients", align: "right" },
                ],
                rows: batchRes.rows.map((r: any) => ({
                    status: String(r.status),
                    batches: Number(r.batches ?? 0),
                    recipients: Number(r.recipients ?? 0),
                })),
            },
        ],
        gapsAndCaveats: [],
    };
}

export async function getResumesSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("resumes");
    const [summaryRes, versionsRes, syncRes] = await Promise.all([
        safeQuery(`
            SELECT
                COUNT(*) AS total_analyses,
                COUNT(*) FILTER (WHERE analysis_status = 'completed') AS completed_analyses,
                COUNT(*) FILTER (WHERE analysis_status <> 'completed') AS non_completed,
                COALESCE(ROUND(AVG(overall_score) FILTER (WHERE overall_score > 0), 1), 0) AS mean_score,
                COALESCE(ROUND(AVG(extraction_confidence_score), 1), 0) AS mean_confidence,
                COALESCE(ROUND(AVG((score_breakdown->'dimensions'->'impactAndMetrics'->>'score')::numeric), 1), 0) AS d_impact,
                COALESCE(ROUND(AVG((score_breakdown->'dimensions'->'technicalDepth'->>'score')::numeric), 1), 0) AS d_tech,
                COALESCE(ROUND(AVG((score_breakdown->'dimensions'->'targetRoleAlignment'->>'score')::numeric), 1), 0) AS d_role,
                COALESCE(ROUND(AVG((score_breakdown->'dimensions'->'atsStructure'->>'score')::numeric), 1), 0) AS d_ats,
                COALESCE(ROUND(AVG((score_breakdown->'dimensions'->'clarityAndActionWriting'->>'score')::numeric), 1), 0) AS d_clarity,
                COALESCE(ROUND(AVG((score_breakdown->'dimensions'->'verifiedProfiles'->>'score')::numeric), 1), 0) AS d_verified,
                COALESCE(ROUND(AVG((score_breakdown->'dimensions'->'contactAndCompleteness'->>'score')::numeric), 1), 0) AS d_contact
            FROM public.resume_analyses
        `),
        safeQuery(`SELECT analyzer_version, source_type, COUNT(*) AS cnt, ROUND(AVG(overall_score), 1) AS avg_score FROM public.resume_analyses GROUP BY 1, 2 ORDER BY cnt DESC`),
        safeQuery(`SELECT review_status, COUNT(*) AS cnt FROM public.resume_profile_sync_reviews GROUP BY 1`),
    ]);

    const s = summaryRes.rows[0] || {};
    return {
        section: "resumes",
        title: meta.title,
        summary: "Resume Scoring Engine v3.0.0 7-dimension quality benchmarks, OCR extraction confidence, and profile sync acceptances.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "res-total", metricId: "resume_mean_score", label: "Total analyses", current: Number(s.total_analyses ?? 0), unit: "integer" }),
            buildKpi({ id: "res-completed", metricId: "resume_mean_score", label: "Completed analyses", current: Number(s.completed_analyses ?? 0), unit: "integer" }),
            buildKpi({ id: "res-mean", metricId: "resume_mean_score", label: "Mean overall score", current: Number(s.mean_score ?? 0), unit: "score" }),
            buildKpi({ id: "res-conf", metricId: "resume_mean_score", label: "Extraction confidence %", current: Number(s.mean_confidence ?? 0), unit: "percent" }),
            buildKpi({ id: "res-fail", metricId: "resume_mean_score", label: "Failed / incomplete", current: Number(s.non_completed ?? 0), unit: "integer", higherIsBetter: false }),
        ],
        charts: [
            {
                id: "res-7dim-radar",
                title: "7-Dimension Resume Intelligence Benchmark",
                kind: "radar",
                radarIndicators: [
                    { name: "Impact & Metrics", max: 100 },
                    { name: "Technical Depth", max: 100 },
                    { name: "Role Alignment", max: 100 },
                    { name: "ATS Structure", max: 100 },
                    { name: "Action Writing", max: 100 },
                    { name: "Verified Profiles", max: 100 },
                    { name: "Completeness", max: 100 },
                ],
                series: [{
                    name: "Mean dimension score",
                    data: [
                        Number(s.d_impact ?? 0), Number(s.d_tech ?? 0), Number(s.d_role ?? 0),
                        Number(s.d_ats ?? 0), Number(s.d_clarity ?? 0), Number(s.d_verified ?? 0), Number(s.d_contact ?? 0),
                    ],
                }],
            },
        ],
        tables: [
            {
                id: "res-versions-table",
                title: "Analyzer Versions & Input Sources",
                columns: [
                    { key: "version", label: "Analyzer Version" },
                    { key: "sourceType", label: "Source Type" },
                    { key: "count", label: "Analyses", align: "right" },
                    { key: "avgScore", label: "Mean Score", align: "right" },
                ],
                rows: versionsRes.rows.map((r: any) => ({
                    version: String(r.analyzer_version),
                    sourceType: String(r.source_type || "structured"),
                    count: Number(r.cnt ?? 0),
                    avgScore: Number(r.avg_score ?? 0),
                })),
            },
            {
                id: "res-sync-table",
                title: "Profile Sync Review Outcomes",
                columns: [
                    { key: "status", label: "Review Status" },
                    { key: "count", label: "Reviews", align: "right" },
                ],
                rows: syncRes.rows.map((r: any) => ({ status: String(r.review_status), count: Number(r.cnt ?? 0) })),
            },
        ],
        gapsAndCaveats: [],
    };
}

export async function getCreatorsSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("creators");
    const keys = buildDateSeriesKeys(window);
    const [summaryRes, platformsRes, visitsSeriesRes] = await Promise.all([
        safeQuery(`
            SELECT
                (SELECT COUNT(*) FROM public.educator_accounts WHERE status = 'active') AS active_creators,
                (SELECT COUNT(*) FROM public.educator_accounts WHERE status = 'suspended') AS suspended_creators,
                (SELECT COUNT(*) FROM public.educator_public_profiles WHERE visible = true) AS visible_profiles,
                (SELECT COALESCE(SUM(subscriber_count), 0) FROM public.educator_public_profiles) AS total_subscriptions,
                (SELECT COUNT(*) FROM public.verified_educator_platforms) AS verified_social_links,
                (SELECT COALESCE(SUM(visits), 0) FROM public.educator_profile_daily_visits WHERE visit_day >= $1::date AND visit_day <= $2::date) AS visits_window
        `, [window.fromIso, window.toIso]),
        safeQuery(`
            SELECT epa.platform,
                   COUNT(*) AS linked,
                   COUNT(vep.platform_account_id) AS verified
            FROM public.educator_platform_accounts epa
            LEFT JOIN public.verified_educator_platforms vep ON vep.platform_account_id = epa.id
            GROUP BY 1 ORDER BY linked DESC
        `),
        safeQuery(
            `SELECT visit_day::text AS bucket, SUM(visits) AS visits
             FROM public.educator_profile_daily_visits
             WHERE visit_day >= $1::date AND visit_day <= $2::date
             GROUP BY 1 ORDER BY 1 ASC`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const s = summaryRes.rows[0] || {};
    const visitMap = new Map(visitsSeriesRes.rows.map((r: any) => [String(r.bucket), Number(r.visits ?? 0)]));

    return {
        section: "creators",
        title: meta.title,
        summary: "Educator & creator onboarding, ownership verification across 11 platforms, subscriber counts, and profile visits.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "cre-active", metricId: "total_creators", label: "Active creators", current: Number(s.active_creators ?? 0), unit: "integer" }),
            buildKpi({ id: "cre-visible", metricId: "total_creators", label: "Visible public pages", current: Number(s.visible_profiles ?? 0), unit: "integer" }),
            buildKpi({ id: "cre-verified-plat", metricId: "total_creators", label: "Verified platforms", current: Number(s.verified_social_links ?? 0), unit: "integer" }),
            buildKpi({ id: "cre-subs", metricId: "total_creators", label: "Creator subscriptions", current: Number(s.total_subscriptions ?? 0), unit: "integer" }),
            buildKpi({ id: "cre-visits", metricId: "total_creators", label: "Profile visits (window)", current: Number(s.visits_window ?? 0), unit: "integer" }),
        ],
        charts: [
            {
                id: "cre-platforms-bar",
                title: "Creator Connected Platforms (11 supported)",
                kind: "horizontal_bar",
                unit: "integer",
                items: platformsRes.rows.map((r: any) => ({ name: String(r.platform), value: Number(r.linked ?? 0) })),
            },
            {
                id: "cre-visits-line",
                title: "Daily Creator Profile Visits",
                kind: "line",
                unit: "integer",
                xAxis: keys,
                series: [{ name: "Profile visits", data: keys.map((k) => visitMap.get(k.slice(0, 10)) ?? 0), area: true, color: "#fb923c" }],
            },
        ],
        tables: [
            {
                id: "cre-plat-table",
                title: "Platform Verification Conversion",
                columns: [
                    { key: "platform", label: "Platform" },
                    { key: "linked", label: "Linked", align: "right" },
                    { key: "verified", label: "Verified", align: "right" },
                ],
                rows: platformsRes.rows.map((r: any) => ({
                    platform: String(r.platform),
                    linked: Number(r.linked ?? 0),
                    verified: Number(r.verified ?? 0),
                })),
            },
        ],
        gapsAndCaveats: [],
    };
}

export async function getMarketplaceSection(window: AnalyticsQueryWindow): Promise<DomainAnalyticsPayload> {
    const meta = metaFor("marketplace");
    const [notesRes, foldersRes, topNotesRes] = await Promise.all([
        safeQuery(`
            SELECT
                COUNT(*) FILTER (WHERE deleted_at IS NULL) AS total_notes,
                COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'published') AS published_notes,
                COUNT(*) FILTER (WHERE deleted_at IS NULL AND NOT verified AND verification_requested_at IS NOT NULL) AS review_queue,
                COUNT(*) FILTER (WHERE deleted_at IS NULL AND verification_rejected_at IS NOT NULL) AS rejected_notes,
                (SELECT COUNT(*) FROM public.educator_note_likes) AS note_likes,
                (SELECT COALESCE(AVG(price_paise), 0) FROM public.educator_notes WHERE deleted_at IS NULL AND status = 'published') AS avg_note_price_paise
            FROM public.educator_notes
        `),
        safeQuery(`
            SELECT
                COUNT(*) FILTER (WHERE deleted_at IS NULL) AS total_folders,
                COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'published') AS published_folders,
                COALESCE(SUM(share_count), 0) AS folder_shares,
                (SELECT COUNT(*) FROM public.educator_note_folder_likes) AS folder_likes
            FROM public.educator_note_folders
        `),
        safeQuery(`
            SELECT n.subject, COUNT(*) AS notes_count,
                   COUNT(*) FILTER (WHERE n.status = 'published') AS published_count,
                   COALESCE(ROUND(AVG(n.price_paise)), 0) AS avg_price_paise
            FROM public.educator_notes n
            WHERE n.deleted_at IS NULL
            GROUP BY 1 ORDER BY notes_count DESC LIMIT 10
        `),
    ]);

    const n = notesRes.rows[0] || {};
    const f = foldersRes.rows[0] || {};

    return {
        section: "marketplace",
        title: meta.title,
        summary: "Marketplace inventory across individual notes and bundle folders, moderation queues, pricing, likes, and shares.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "mkt-pub-notes", metricId: "marketplace_items_sold", label: "Published notes", current: Number(n.published_notes ?? 0), unit: "integer", footnote: `${Number(n.total_notes ?? 0)} total active notes` }),
            buildKpi({ id: "mkt-pub-folders", metricId: "marketplace_items_sold", label: "Published folders", current: Number(f.published_folders ?? 0), unit: "integer", footnote: `${Number(f.total_folders ?? 0)} total folders` }),
            buildKpi({ id: "mkt-queue", metricId: "marketplace_items_sold", label: "Verification backlog", current: Number(n.review_queue ?? 0), unit: "integer", higherIsBetter: false }),
            buildKpi({ id: "mkt-avg-price", metricId: "gross_marketplace_revenue", label: "Avg published note price", current: Number(n.avg_note_price_paise ?? 0), unit: "currency_paise" }),
            buildKpi({ id: "mkt-engagement", metricId: "marketplace_items_sold", label: "Total likes & folder shares", current: Number(n.note_likes ?? 0) + Number(f.folder_likes ?? 0) + Number(f.folder_shares ?? 0), unit: "integer" }),
        ],
        charts: [
            {
                id: "mkt-subjects-bar",
                title: "Marketplace Supply by Subject",
                kind: "horizontal_bar",
                unit: "integer",
                items: topNotesRes.rows.map((r: any) => ({ name: String(r.subject), value: Number(r.notes_count ?? 0) })),
                emptyReason: topNotesRes.rows.length === 0 ? "No notes uploaded to marketplace yet." : undefined,
            },
        ],
        tables: [
            {
                id: "mkt-subject-table",
                title: "Subject Inventory & Average Pricing",
                columns: [
                    { key: "subject", label: "Subject" },
                    { key: "total", label: "Notes", align: "right" },
                    { key: "published", label: "Published", align: "right" },
                    { key: "avgPricePaise", label: "Avg Price (paise)", align: "right" },
                ],
                rows: topNotesRes.rows.map((r: any) => ({
                    subject: String(r.subject),
                    total: Number(r.notes_count ?? 0),
                    published: Number(r.published_count ?? 0),
                    avgPricePaise: Number(r.avg_price_paise ?? 0),
                })),
            },
        ],
        gapsAndCaveats: [],
    };
}

export async function getFinanceSection(window: AnalyticsQueryWindow, client?: PoolClient): Promise<DomainAnalyticsPayload> {
    // Operational callers use a bounded transaction and surface database errors.
    const read = client
        ? (sql: string, values: unknown[]) => client.query(sql, values)
        : safeQuery;
    const meta = metaFor("finance");
    const keys = buildDateSeriesKeys(window);
    const bucketTrunc = window.granularity === "hour" ? "hour" : "day";
    const bucketFormat = window.granularity === "hour" ? "YYYY-MM-DD HH24:00" : "YYYY-MM-DD";

    const [totalsRes, trendRes] = await Promise.all([
        read(`
            SELECT
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND captured_at >= $1 AND captured_at <= $2) AS note_gross_cur,
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND captured_at >= $3 AND captured_at < $4) AS note_gross_prev,
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2) AS note_net_cur,
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_purchases WHERE refunded_at IS NOT NULL AND refunded_at >= $1 AND refunded_at <= $2) AS note_refund_cur,
                (SELECT COUNT(*) FROM public.educator_note_purchases WHERE captured_at IS NULL AND created_at >= $1 AND created_at <= $2) AS note_pending_cur,
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND captured_at >= $1 AND captured_at <= $2) AS folder_gross_cur,
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND captured_at >= $3 AND captured_at < $4) AS folder_gross_prev,
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2) AS folder_net_cur,
                (SELECT COALESCE(SUM(price_paise), 0) FROM public.educator_note_folder_purchases WHERE refunded_at IS NOT NULL AND refunded_at >= $1 AND refunded_at <= $2) AS folder_refund_cur,
                (SELECT COUNT(*) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2) +
                (SELECT COUNT(*) FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2) AS net_orders_cur,
                (SELECT COUNT(*) FROM public.educator_note_purchases WHERE refunded_at IS NOT NULL AND refunded_at >= $1 AND refunded_at <= $2) +
                (SELECT COUNT(*) FROM public.educator_note_folder_purchases WHERE refunded_at IS NOT NULL AND refunded_at >= $1 AND refunded_at <= $2) AS refund_count_cur
        `, [window.fromIso, window.toIso, window.prevFromIso, window.prevToIso]),
        read(
            `SELECT to_char(date_trunc('${bucketTrunc}', captured_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                    COALESCE(SUM(CASE WHEN item_type = 'note' THEN price_paise ELSE 0 END), 0) AS notes_paise,
                    COALESCE(SUM(CASE WHEN item_type = 'folder' THEN price_paise ELSE 0 END), 0) AS folders_paise
             FROM (
                SELECT 'note' AS item_type, captured_at, price_paise FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2
                UNION ALL
                SELECT 'folder' AS item_type, captured_at, price_paise FROM public.educator_note_folder_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2
             ) t GROUP BY 1 ORDER BY 1 ASC`,
            [window.fromIso, window.toIso, window.timezone],
        ),
    ]);

    const t = totalsRes.rows[0] || {};
    const grossCur = Number(t.note_gross_cur ?? 0) + Number(t.folder_gross_cur ?? 0);
    const grossPrev = Number(t.note_gross_prev ?? 0) + Number(t.folder_gross_prev ?? 0);
    const refundCur = Number(t.note_refund_cur ?? 0) + Number(t.folder_refund_cur ?? 0);
    const netCur = Number(t.note_net_cur ?? 0) + Number(t.folder_net_cur ?? 0);
    const netOrders = Number(t.net_orders_cur ?? 0);
    const aovPaise = netOrders > 0 ? Math.round(netCur / netOrders) : 0;

    const trendMap = new Map(trendRes.rows.map((r: any) => [
        String(r.bucket),
        { notes: Number(r.notes_paise ?? 0), folders: Number(r.folders_paise ?? 0) },
    ]));

    return {
        section: "finance",
        title: meta.title,
        summary: "Integer paise ledger from Razorpay note and folder purchases, refunds, pending orders, and honest commission reporting.",
        status: meta.status,
        statusNote: meta.notes,
        authoritativeSources: meta.authoritativeSources,
        generatedAt: new Date().toISOString(),
        window,
        kpis: [
            buildKpi({ id: "fin-gross", metricId: "gross_marketplace_revenue", label: "Gross captured (INR)", current: grossCur, previous: grossPrev, unit: "currency_paise" }),
            buildKpi({ id: "fin-refunded", metricId: "gross_marketplace_revenue", label: "Refunded amount", current: refundCur, unit: "currency_paise", higherIsBetter: false, footnote: `${Number(t.refund_count_cur ?? 0)} refunded order(s)` }),
            buildKpi({ id: "fin-net", metricId: "net_captured_revenue", label: "Captured after refunds", current: netCur, unit: "currency_paise" }),
            buildKpi({ id: "fin-aov", metricId: "net_captured_revenue", label: "Average order value", current: aovPaise, unit: "currency_paise" }),
            buildKpi({ id: "fin-pending", metricId: "gross_marketplace_revenue", label: "Abandoned / uncaptured orders", current: Number(t.note_pending_cur ?? 0), unit: "integer", higherIsBetter: false }),
            buildKpi({
                id: "fin-comm",
                metricId: "platform_commission_take_rate",
                label: "Platform commission split",
                current: null,
                unit: "percent",
                status: "not_applicable",
                footnote: "Commission % is not modeled in educator_note_purchases / folder tables yet.",
            }),
        ],
        charts: [
            {
                id: "fin-rev-waterfall",
                title: "Captured Revenue Bridge (Window, paise -> INR)",
                kind: "waterfall",
                unit: "currency_paise",
                waterfallSteps: [
                    { label: "Notes Gross", value: Number(t.note_gross_cur ?? 0), kind: "increase" },
                    { label: "Folders Gross", value: Number(t.folder_gross_cur ?? 0), kind: "increase" },
                    { label: "Refunds", value: -refundCur, kind: "decrease" },
                    { label: "Net Captured", value: netCur, kind: "total" },
                ],
            },
            {
                id: "fin-rev-trend",
                title: "Daily Revenue Split (Notes vs Folders)",
                kind: "bar",
                unit: "currency_paise",
                xAxis: keys,
                series: [
                    { name: "Individual Notes (paise)", color: "#60a5fa", data: keys.map((k) => trendMap.get(k)?.notes ?? 0) },
                    { name: "Note Folders (paise)", color: "#34d399", data: keys.map((k) => trendMap.get(k)?.folders ?? 0) },
                ],
            },
        ],
        tables: [],
        gapsAndCaveats: [
            "No hardcoded commission split, Razorpay fee deduction, GST calculation, or creator payout schedule is synthesized because those ledger columns do not exist yet.",
        ],
    };
}
