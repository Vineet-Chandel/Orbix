import type { AnalyticsQueryWindow, AnalyticsSectionSlug } from "../../../../shared/adminAnalytics/contracts.js";
import { ANALYTICS_SECTIONS } from "../../../../shared/adminAnalytics/contracts.js";
import { ORBIX_ANALYTICS_COVERAGE_MATRIX } from "../../../../shared/adminAnalytics/coverageMatrix.js";
import { ANALYTICS_EVENT_TAXONOMY } from "../../../../shared/adminAnalytics/eventTaxonomy.js";
import { METRIC_DICTIONARY, METRIC_DICTIONARY_VERSION } from "../../../../shared/adminAnalytics/metricRegistry.js";
import { escapeCsvCell, safeQuery } from "./analyticsQueryUtils.js";
import type { DomainAnalyticsPayload } from "./analyticsDomainTypes.js";
import {
    getCertificatesSection,
    getClubsSection,
    getCollegesSection,
    getCreatorsSection,
    getDeveloperSection,
    getEventsSection,
    getFinanceSection,
    getMarketplaceSection,
    getPersonalSection,
    getResumesSection,
} from "./domainModulesAnalyticsService.js";
import {
    getAcquisitionSection,
    getEngagementSection,
    getOverviewSection,
    getRetentionSection,
    getUsersSection,
} from "./growthAnalyticsService.js";
import {
    getApiSection,
    getDatabaseSection,
    getDataQualitySection,
    getFrontendSection,
    getInfrastructureSection,
    getIntegrationsSection,
    getJobsSection,
    getNotificationsSection,
    getSecuritySection,
} from "./technicalOpsAnalyticsService.js";

export async function getDomainAnalyticsSection(
    section: AnalyticsSectionSlug,
    window: AnalyticsQueryWindow,
): Promise<DomainAnalyticsPayload> {
    switch (section) {
        case "overview": return getOverviewSection(window);
        case "acquisition": return getAcquisitionSection(window);
        case "users": return getUsersSection(window);
        case "engagement": return getEngagementSection(window);
        case "retention": return getRetentionSection(window);
        case "personal": return getPersonalSection(window);
        case "developer": return getDeveloperSection(window);
        case "colleges": return getCollegesSection(window);
        case "clubs": return getClubsSection(window);
        case "events": return getEventsSection(window);
        case "certificates": return getCertificatesSection(window);
        case "resumes": return getResumesSection(window);
        case "creators": return getCreatorsSection(window);
        case "marketplace": return getMarketplaceSection(window);
        case "finance": return getFinanceSection(window);
        case "frontend": return getFrontendSection(window);
        case "api": return getApiSection(window);
        case "infrastructure": return getInfrastructureSection(window);
        case "database": return getDatabaseSection(window);
        case "integrations": return getIntegrationsSection(window);
        case "security": return getSecuritySection(window);
        case "notifications": return getNotificationsSection(window);
        case "jobs": return getJobsSection(window);
        case "data-quality": return getDataQualitySection(window);
    }
}

export async function getFunnelsAnalysis(window: AnalyticsQueryWindow) {
    const [onboardingRes, eventRes, mktRes] = await Promise.all([
        safeQuery(
            `SELECT
                COUNT(*) AS signed_up,
                COUNT(*) FILTER (WHERE is_email_verified = true) AS email_verified,
                COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.user_links ul WHERE ul.user_id = u.id)) AS dev_linked,
                COUNT(*) FILTER (WHERE is_college_verified = true) AS college_verified,
                COUNT(*) FILTER (WHERE orbix_score > 0) AS orbix_scored
             FROM public.users u
             WHERE u.account_type <> 'admin' AND u.created_at >= $1 AND u.created_at <= $2`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT
                COUNT(*) AS registered,
                COUNT(*) FILTER (WHERE status = 'attended' OR checked_in_at IS NOT NULL) AS attended,
                COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.club_event_stage_submissions s WHERE s.registration_id = r.id)) AS stage_submitted,
                COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.club_certificates c WHERE c.event_id = r.event_id AND c.user_id = r.user_id)) AS certified
             FROM public.club_event_registrations r
             WHERE r.registered_at >= $1 AND r.registered_at <= $2`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT
                (SELECT COUNT(*) FROM public.educator_notes WHERE deleted_at IS NULL AND status = 'published') AS published_notes,
                (SELECT COUNT(*) FROM public.educator_note_purchases WHERE created_at >= $1 AND created_at <= $2) AS orders_created,
                (SELECT COUNT(*) FROM public.educator_note_purchases WHERE captured_at IS NOT NULL AND refunded_at IS NULL AND captured_at >= $1 AND captured_at <= $2) AS orders_captured`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const o = onboardingRes.rows[0] || {};
    const e = eventRes.rows[0] || {};
    const m = mktRes.rows[0] || {};

    return {
        window,
        funnels: [
            {
                id: "onboarding",
                title: "User Activation Funnel (Signed Up in Window)",
                steps: [
                    { label: "Registered", count: Number(o.signed_up ?? 0) },
                    { label: "Email Verified", count: Number(o.email_verified ?? 0) },
                    { label: "Dev Platform Connected", count: Number(o.dev_linked ?? 0) },
                    { label: "College Verified", count: Number(o.college_verified ?? 0) },
                    { label: "Orbix Score Computed", count: Number(o.orbix_scored ?? 0) },
                ],
            },
            {
                id: "events",
                title: "Event Lifecycle Conversion",
                steps: [
                    { label: "Registrations", count: Number(e.registered ?? 0) },
                    { label: "Attended / Checked In", count: Number(e.attended ?? 0) },
                    { label: "Stage Submission", count: Number(e.stage_submitted ?? 0) },
                    { label: "Certificate Earned", count: Number(e.certified ?? 0) },
                ],
            },
            {
                id: "marketplace",
                title: "Notes Marketplace Conversion",
                steps: [
                    { label: "Published Notes (Supply)", count: Number(m.published_notes ?? 0) },
                    { label: "Razorpay Orders Created", count: Number(m.orders_created ?? 0) },
                    { label: "Payments Captured", count: Number(m.orders_captured ?? 0) },
                ],
            },
        ],
    };
}

export async function getPathsAnalysis(window: AnalyticsQueryWindow) {
    const res = await safeQuery(
        `SELECT
            COALESCE(NULLIF(metadata->>'referrerDomain', ''), 'direct') AS referrer_domain,
            COALESCE(NULLIF(metadata->>'deviceType', ''), 'unknown') AS device_type,
            COALESCE(route, '/') AS route_pattern,
            COUNT(*) AS hits
         FROM orbix_analytics.analytics_events
         WHERE event_name = 'rum.page.viewed' AND occurred_at >= $1 AND occurred_at <= $2
         GROUP BY 1, 2, 3
         ORDER BY hits DESC
         LIMIT 35`,
        [window.fromIso, window.toIso],
    );

    const nodes = new Set<string>();
    const edgeTotals = new Map<string, number>();

    for (const r of res.rows) {
        const refNode = `Ref: ${String(r.referrer_domain)}`;
        const devNode = `Device: ${String(r.device_type)}`;
        const routeNode = `Page: ${String(r.route_pattern)}`;
        const hits = Number(r.hits ?? 0);
        if (hits <= 0) continue;

        nodes.add(refNode);
        nodes.add(devNode);
        nodes.add(routeNode);

        edgeTotals.set(`${refNode}|${devNode}`, (edgeTotals.get(`${refNode}|${devNode}`) ?? 0) + hits);
        edgeTotals.set(`${devNode}|${routeNode}`, (edgeTotals.get(`${devNode}|${routeNode}`) ?? 0) + hits);
    }

    const links = [...edgeTotals.entries()].map(([k, value]) => {
        const [source, target] = k.split("|");
        return { source: source || "", target: target || "", value };
    });

    return {
        window,
        status: links.length > 0 ? "implemented_and_verified" : "requires_historical_data",
        nodes: [...nodes].map((name) => ({ name })),
        links,
    };
}

export async function getAnomaliesAnalysis(window: AnalyticsQueryWindow) {
    const [dailyStatsRes, recentErrorsRes] = await Promise.all([
        safeQuery(
            `SELECT bucket_minute::date::text AS day,
                    SUM(request_count) AS requests,
                    SUM(error_5xx_count) AS err5xx,
                    ROUND(AVG(p95_ms), 1) AS avg_p95_ms
             FROM orbix_analytics.api_latency_histograms
             WHERE bucket_minute >= $1 AND bucket_minute <= $2
             GROUP BY 1 ORDER BY 1 ASC`,
            [window.fromIso, window.toIso],
        ),
        safeQuery(
            `SELECT occurred_at, category, severity, title, subtitle, route, status_code
             FROM orbix_analytics.analytics_events
             WHERE severity IN ('warning', 'error', 'critical')
               AND occurred_at >= $1 AND occurred_at <= $2
             ORDER BY occurred_at DESC
             LIMIT 25`,
            [window.fromIso, window.toIso],
        ),
    ]);

    const p95Vals = dailyStatsRes.rows.map((r: any) => Number(r.avg_p95_ms ?? 0)).filter((v) => v > 0);
    const meanP95 = p95Vals.length > 0 ? p95Vals.reduce((a, b) => a + b, 0) / p95Vals.length : 0;
    const variance = p95Vals.length > 1
        ? p95Vals.reduce((acc, v) => acc + Math.pow(v - meanP95, 2), 0) / p95Vals.length
        : 0;
    const stdDev = Math.sqrt(variance);

    const detectedAnomalies = dailyStatsRes.rows
        .map((r: any) => {
            const val = Number(r.avg_p95_ms ?? 0);
            const zScore = stdDev > 0 ? Number(((val - meanP95) / stdDev).toFixed(2)) : 0;
            return {
                day: String(r.day),
                requests: Number(r.requests ?? 0),
                err5xx: Number(r.err5xx ?? 0),
                p95Ms: val,
                zScore,
                isAnomaly: stdDev > 0 && Math.abs(zScore) >= 2.0,
            };
        });

    return {
        window,
        baseline: {
            sampleDays: p95Vals.length,
            meanP95Ms: Number(meanP95.toFixed(1)),
            stdDevP95Ms: Number(stdDev.toFixed(1)),
            rule: "Flagged when daily mean p95 deviates >= 2.0 standard deviations from trailing baseline.",
        },
        series: detectedAnomalies,
        recentAlerts: recentErrorsRes.rows,
    };
}

export function getAnalyticsCatalog() {
    return {
        dictionaryVersion: METRIC_DICTIONARY_VERSION,
        sections: ANALYTICS_SECTIONS,
        metrics: METRIC_DICTIONARY,
        coverageMatrix: ORBIX_ANALYTICS_COVERAGE_MATRIX,
        eventTaxonomy: ANALYTICS_EVENT_TAXONOMY,
    };
}

export async function exportAnalyticsSection(
    section: AnalyticsSectionSlug,
    window: AnalyticsQueryWindow,
    format: "csv" | "json",
): Promise<{ filename: string; contentType: string; body: string }> {
    const payload = await getDomainAnalyticsSection(section, window);
    const stamp = new Date().toISOString().slice(0, 10);

    if (format === "json") {
        return {
            filename: `orbix-analytics-${section}-${stamp}.json`,
            contentType: "application/json; charset=utf-8",
            body: JSON.stringify(payload, null, 2),
        };
    }

    const lines: string[] = [
        ["Type", "Section", "Identifier", "Label", "Value", "FormattedValue", "PreviousPeriod", "DeltaPercent", "Status"]
            .map(escapeCsvCell)
            .join(","),
    ];

    for (const k of payload.kpis) {
        lines.push([
            "KPI",
            section,
            k.id,
            k.label,
            k.value ?? "",
            k.formattedValue,
            k.delta.previous ?? "",
            k.delta.percentDisplay,
            k.status,
        ].map(escapeCsvCell).join(","));
    }

    for (const t of payload.tables) {
        lines.push("");
        lines.push(["TABLE", t.title, ...t.columns.map((c) => c.label)].map(escapeCsvCell).join(","));
        for (const r of t.rows) {
            lines.push(["ROW", t.id, ...t.columns.map((c) => r[c.key] ?? "")].map(escapeCsvCell).join(","));
        }
    }

    return {
        filename: `orbix-analytics-${section}-${stamp}.csv`,
        contentType: "text/csv; charset=utf-8",
        body: lines.join("\n"),
    };
}
