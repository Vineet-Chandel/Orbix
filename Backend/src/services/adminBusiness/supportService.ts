import crypto from "node:crypto";
import type { PoolClient } from "pg";
import {
    type AnalyticsQueryWindow,
    type KpiCardDTO,
} from "../../../../shared/adminAnalytics/contracts.js";
import {
    ALLOWED_SUPPORT_TRANSITIONS,
    SUPPORT_CATEGORIES,
    SUPPORT_PRIORITIES,
    SUPPORT_STATUSES,
    type FinanceChartBundle,
    type PublicAccountType,
    type SupportCategoryId,
    type SupportPriority,
    type SupportStatus,
} from "../../../../shared/adminBusiness/contracts.js";
import { recordAnalyticsEvent } from "../adminAnalytics/analyticsEventService.js";
import { escapeCsvCell } from "../adminAnalytics/analyticsQueryUtils.js";
import { dispatchEmail } from "../email/resendService.js";
import {
    addSlaMinutes,
    assertUuid,
    boxPlotFiveNumberSummary,
    buildTimeBucketKeys,
    BusinessModuleError,
    makeBusinessKpi,
    resolveSlaTargetForTicket,
} from "./businessShared.js";

const VALID_CATEGORIES = new Set<string>(SUPPORT_CATEGORIES.map((c) => c.id));
const VALID_STATUSES = new Set<string>(SUPPORT_STATUSES);
const VALID_PRIORITIES = new Set<string>([...SUPPORT_PRIORITIES, "urgent"]);

export interface SupportOverviewDTO {
    generatedAt: string;
    window: AnalyticsQueryWindow;
    demoDataPresent: boolean;
    kpis: KpiCardDTO[];
    attentionTickets: Array<{
        id: string;
        ticketNumber: string;
        subject: string;
        category: string;
        priority: string;
        status: string;
        accountType: string;
        slaBreached: boolean;
        createdAt: string;
    }>;
    incidentCorrelations: Array<{
        id: string;
        incidentRef: string;
        title: string;
        affectedService: string;
        deploymentRef: string | null;
        severity: string;
        status: string;
        linkedTicketsCount: number;
        firstSeenAt: string;
    }>;
    charts: FinanceChartBundle[];
    metricCaveats: string[];
}

export async function getSupportOverview(window: AnalyticsQueryWindow, db: PoolClient): Promise<SupportOverviewDTO> {
    const bucketTrunc = window.granularity === "hour" ? "hour" : "day";
    const bucketFormat = window.granularity === "hour" ? "YYYY-MM-DD HH24:00" : "YYYY-MM-DD";
    const keys = buildTimeBucketKeys(window);

    const [
        summaryRes,
        trendRes,
        catRes,
        prioRes,
        resPctRes,
        ageRes,
        slaTrendRes,
        csatRes,
        heatmapRes,
        workloadRes,
        accountTypeRes,
        reopenedTrendRes,
        lifecycleRes,
        deploymentRes,
        attentionRes,
        incidentsRes,
        demoRes,
    ] = await Promise.all([
        db.query(`
            SELECT
                COUNT(*) FILTER (WHERE status NOT IN ('resolved', 'closed'))::int AS open_tickets,
                COUNT(*) FILTER (WHERE status IN ('open', 'acknowledged', 'reopened') AND first_human_response_at IS NULL)::int AS awaiting_response,
                COUNT(*) FILTER (WHERE status IN ('in_progress', 'investigating', 'escalated'))::int AS in_progress,
                COUNT(*) FILTER (WHERE COALESCE(first_resolved_at, resolved_at) BETWEEN $1 AND $2)::int AS resolved_cur,
                COUNT(*) FILTER (WHERE COALESCE(first_resolved_at, resolved_at) BETWEEN $3 AND $4)::int AS resolved_prev,
                AVG(EXTRACT(EPOCH FROM (first_human_response_at - created_at)) / 60.0)
                    FILTER (WHERE first_human_response_at IS NOT NULL AND created_at BETWEEN $1 AND $2)::float8 AS avg_first_resp_min,
                AVG(EXTRACT(EPOCH FROM (first_human_response_at - created_at)) / 60.0)
                    FILTER (WHERE first_human_response_at IS NOT NULL AND created_at BETWEEN $3 AND $4)::float8 AS avg_first_resp_min_prev,
                AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(first_resolved_at, resolved_at) - created_at)) - COALESCE(sla_paused_seconds, 0)) / 3600.0)
                    FILTER (WHERE COALESCE(first_resolved_at, resolved_at) BETWEEN $1 AND $2)::float8 AS avg_res_hrs,
                AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(first_resolved_at, resolved_at) - created_at)) - COALESCE(sla_paused_seconds, 0)) / 3600.0)
                    FILTER (WHERE COALESCE(first_resolved_at, resolved_at) BETWEEN $3 AND $4)::float8 AS avg_res_hrs_prev,
                COUNT(*) FILTER (WHERE csat_score IS NOT NULL AND csat_submitted_at BETWEEN $1 AND $2)::int AS csat_total,
                COUNT(*) FILTER (WHERE csat_score >= 4 AND csat_submitted_at BETWEEN $1 AND $2)::int AS csat_positive,
                COUNT(*) FILTER (WHERE csat_score IS NOT NULL AND csat_submitted_at BETWEEN $3 AND $4)::int AS csat_prev_total,
                COUNT(*) FILTER (WHERE csat_score >= 4 AND csat_submitted_at BETWEEN $3 AND $4)::int AS csat_prev_positive,
                COUNT(*) FILTER (
                    WHERE (status NOT IN ('resolved', 'closed') AND resolution_due_at IS NOT NULL AND NOW() > resolution_due_at)
                       OR (COALESCE(first_resolved_at, resolved_at) BETWEEN $1 AND $2 AND resolution_due_at IS NOT NULL AND COALESCE(first_resolved_at, resolved_at) > resolution_due_at)
                )::int AS sla_breached,
                COUNT(*) FILTER (WHERE resolution_due_at IS NOT NULL AND (created_at BETWEEN $1 AND $2 OR status NOT IN ('resolved','closed')))::int AS sla_tracked
            FROM public.help_tickets
        `, [window.fromIso, window.toIso, window.prevFromIso, window.prevToIso]),
        db.query(`
            SELECT to_char(date_trunc('${bucketTrunc}', created_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                   COUNT(*)::int AS incoming,
                   COUNT(*) FILTER (WHERE status IN ('resolved', 'closed'))::int AS resolved,
                   AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(first_resolved_at, resolved_at) - created_at)) - COALESCE(sla_paused_seconds, 0)) / 3600.0)
                       FILTER (WHERE COALESCE(first_resolved_at, resolved_at) IS NOT NULL)::float8 AS avg_res_hrs,
                   percentile_cont(0.5) WITHIN GROUP (
                       ORDER BY GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(first_resolved_at, resolved_at) - created_at)) - COALESCE(sla_paused_seconds, 0)) / 3600.0
                   ) FILTER (WHERE COALESCE(first_resolved_at, resolved_at) IS NOT NULL)::float8 AS med_res_hrs
            FROM public.help_tickets
            WHERE created_at BETWEEN $1 AND $2
            GROUP BY 1
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT category, COUNT(*)::int AS cnt
            FROM public.help_tickets
            WHERE created_at BETWEEN $1 AND $2
            GROUP BY category
            ORDER BY cnt DESC
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT priority, COUNT(*)::int AS cnt
            FROM public.help_tickets
            WHERE created_at BETWEEN $1 AND $2
            GROUP BY priority
            ORDER BY cnt DESC
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT category,
                   ROUND(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(first_resolved_at, resolved_at) - created_at)) - COALESCE(sla_paused_seconds, 0)) / 3600.0, 2)::float8 AS hrs
            FROM public.help_tickets
            WHERE COALESCE(first_resolved_at, resolved_at) BETWEEN $1 AND $2
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT CASE
                     WHEN NOW() - created_at < INTERVAL '4 hours' THEN '< 4h'
                     WHEN NOW() - created_at < INTERVAL '24 hours' THEN '4-24h'
                     WHEN NOW() - created_at < INTERVAL '72 hours' THEN '1-3d'
                     WHEN NOW() - created_at < INTERVAL '7 days' THEN '3-7d'
                     ELSE '7d+'
                   END AS bucket,
                   COUNT(*)::int AS cnt
            FROM public.help_tickets
            WHERE status NOT IN ('resolved', 'closed')
            GROUP BY 1
        `),
        db.query(`
            SELECT to_char(date_trunc('${bucketTrunc}', created_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                   COUNT(*) FILTER (WHERE resolution_due_at IS NOT NULL)::int AS tracked,
                   COUNT(*) FILTER (WHERE resolution_due_at IS NOT NULL AND COALESCE(first_resolved_at, resolved_at, NOW()) <= resolution_due_at)::int AS met
            FROM public.help_tickets
            WHERE created_at BETWEEN $1 AND $2
            GROUP BY 1
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT to_char(date_trunc('day', csat_submitted_at AT TIME ZONE $3), 'YYYY-MM-DD') AS bucket,
                   ROUND(100.0 * COUNT(*) FILTER (WHERE csat_score >= 4)::numeric / NULLIF(COUNT(*), 0), 1)::float8 AS csat_pct
            FROM public.help_tickets
            WHERE csat_score IS NOT NULL AND csat_submitted_at BETWEEN $1 AND $2
            GROUP BY 1
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT EXTRACT(DOW FROM created_at AT TIME ZONE $3)::int AS dow,
                   EXTRACT(HOUR FROM created_at AT TIME ZONE $3)::int AS hr,
                   COUNT(*)::int AS cnt
            FROM public.help_tickets
            WHERE created_at BETWEEN $1 AND $2
            GROUP BY 1, 2
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT COALESCE(NULLIF(trim(concat_ws(' ', a.first_name, a.last_name)), ''), a.username, 'Unassigned') AS admin_name,
                   COUNT(*) FILTER (WHERE t.status NOT IN ('resolved', 'closed'))::int AS active_cnt,
                   COUNT(*) FILTER (WHERE t.status IN ('resolved', 'closed'))::int AS resolved_cnt
            FROM public.help_tickets t
            LEFT JOIN orbix_admin.admin_accounts a ON a.id = t.assigned_admin_id
            WHERE t.created_at BETWEEN $1 AND $2 OR t.status NOT IN ('resolved', 'closed')
            GROUP BY 1
            ORDER BY (COUNT(*) FILTER (WHERE t.status NOT IN ('resolved', 'closed')) + COUNT(*) FILTER (WHERE t.status IN ('resolved', 'closed'))) DESC
            LIMIT 10
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT to_char(date_trunc('${bucketTrunc}', created_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                   COUNT(*) FILTER (WHERE COALESCE(source_account_type, 'personal') = 'personal')::int AS personal,
                   COUNT(*) FILTER (WHERE source_account_type = 'club')::int AS club,
                   COUNT(*) FILTER (WHERE source_account_type = 'educator')::int AS educator
            FROM public.help_tickets
            WHERE created_at BETWEEN $1 AND $2
            GROUP BY 1
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT to_char(date_trunc('day', tr.created_at AT TIME ZONE $3), 'YYYY-MM-DD') AS bucket,
                   COUNT(*)::int AS cnt
            FROM orbix_support.ticket_transitions tr
            WHERE tr.to_status = 'reopened' AND tr.created_at BETWEEN $1 AND $2
            GROUP BY 1
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT COALESCE(from_status, 'new') AS src, to_status AS dst, COUNT(*)::int AS cnt
            FROM orbix_support.ticket_transitions
            WHERE created_at BETWEEN $1 AND $2 AND COALESCE(from_status, 'new') <> to_status
            GROUP BY 1, 2
            ORDER BY cnt DESC
            LIMIT 25
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT i.id, i.incident_ref, i.title, i.affected_service, i.deployment_ref, i.severity, i.status, i.first_seen_at,
                   COUNT(t.id)::int AS linked_count
            FROM orbix_support.incidents i
            LEFT JOIN public.help_tickets t ON t.incident_id = i.id
            GROUP BY i.id
            ORDER BY i.first_seen_at DESC
            LIMIT 12
        `),
        db.query(`
            SELECT id, ticket_number, subject, category, priority, status,
                   COALESCE(source_account_type, 'personal') AS account_type,
                   (resolution_due_at IS NOT NULL AND status NOT IN ('resolved', 'closed') AND NOW() > resolution_due_at) AS sla_breached,
                   created_at
            FROM public.help_tickets
            WHERE status NOT IN ('resolved', 'closed')
            ORDER BY
                (CASE priority WHEN 'critical' THEN 0 WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END),
                created_at ASC
            LIMIT 8
        `),
        db.query(`
            SELECT i.id, i.incident_ref, i.title, i.affected_service, i.deployment_ref, i.severity, i.status, i.first_seen_at,
                   COUNT(t.id)::int AS linked_count
            FROM orbix_support.incidents i
            LEFT JOIN public.help_tickets t ON t.incident_id = i.id
            WHERE i.status <> 'resolved'
            GROUP BY i.id
            ORDER BY linked_count DESC, i.first_seen_at DESC
            LIMIT 6
        `),
        db.query(`SELECT EXISTS (SELECT 1 FROM public.help_tickets WHERE is_demo = true LIMIT 1) AS has_demo`),
    ]);

    const s = summaryRes.rows[0] ?? {};
    const csatTotal = Number(s.csat_total ?? 0);
    const csatPos = Number(s.csat_positive ?? 0);
    const csatCur = csatTotal > 0 ? Math.round((csatPos / csatTotal) * 1000) / 10 : null;
    const csatPrevTotal = Number(s.csat_prev_total ?? 0);
    const csatPrev = csatPrevTotal > 0 ? Math.round((Number(s.csat_prev_positive ?? 0) / csatPrevTotal) * 1000) / 10 : null;

    const slaTracked = Number(s.sla_tracked ?? 0);
    const slaBreached = Number(s.sla_breached ?? 0);
    const slaCompliancePct = slaTracked > 0 ? Math.round(((slaTracked - slaBreached) / slaTracked) * 1000) / 10 : null;

    const kpis: KpiCardDTO[] = [
        makeBusinessKpi({
            id: "open_tickets",
            metricId: "support_open_tickets",
            label: "Open tickets",
            current: Number(s.open_tickets ?? 0),
            unit: "integer",
            higherIsBetter: false,
        }),
        makeBusinessKpi({
            id: "awaiting_response",
            metricId: "support_awaiting_first_response",
            label: "Awaiting response",
            current: Number(s.awaiting_response ?? 0),
            unit: "integer",
            higherIsBetter: false,
        }),
        makeBusinessKpi({
            id: "in_progress",
            metricId: "support_in_progress",
            label: "In progress",
            current: Number(s.in_progress ?? 0),
            unit: "integer",
        }),
        makeBusinessKpi({
            id: "resolved_period",
            metricId: "support_resolved_tickets",
            label: "Resolved in period",
            current: Number(s.resolved_cur ?? 0),
            previous: Number(s.resolved_prev ?? 0),
            unit: "integer",
            higherIsBetter: true,
        }),
        makeBusinessKpi({
            id: "avg_first_response",
            metricId: "support_first_human_response_median",
            label: "Avg. first response",
            current: s.avg_first_resp_min != null ? Math.round(Number(s.avg_first_resp_min) * 10) / 10 : null,
            previous: s.avg_first_resp_min_prev != null ? Math.round(Number(s.avg_first_resp_min_prev) * 10) / 10 : null,
            unit: "ratio",
            footnote: s.avg_first_resp_min != null ? `${Math.round(Number(s.avg_first_resp_min) * 10) / 10} min average` : "No human responses recorded yet",
            higherIsBetter: false,
        }),
        makeBusinessKpi({
            id: "avg_resolution_hrs",
            metricId: "support_avg_resolution_hours",
            label: "Avg. resolution time",
            current: s.avg_res_hrs != null ? Math.round(Number(s.avg_res_hrs) * 10) / 10 : null,
            previous: s.avg_res_hrs_prev != null ? Math.round(Number(s.avg_res_hrs_prev) * 10) / 10 : null,
            unit: "ratio",
            footnote: s.avg_res_hrs != null ? `${Math.round(Number(s.avg_res_hrs) * 10) / 10} hrs avg (active SLA working clock)` : "Awaiting resolved tickets",
            higherIsBetter: false,
        }),
        makeBusinessKpi({
            id: "customer_satisfaction",
            metricId: "support_csat_percent",
            label: "Customer satisfaction",
            current: csatCur,
            previous: csatPrev,
            unit: "percent",
            footnote: csatTotal > 0 ? `${csatTotal} ratings submitted` : "No ratings submitted yet",
            higherIsBetter: true,
        }),
        makeBusinessKpi({
            id: "sla_breached",
            metricId: "support_sla_breached",
            label: "SLA breached",
            current: slaBreached,
            unit: "integer",
            higherIsBetter: false,
        }),
    ];

    const trendMap = new Map(trendRes.rows.map((r) => [r.bucket, r]));
    const slaMap = new Map(slaTrendRes.rows.map((r) => [r.bucket, r]));
    const csatMap = new Map(csatRes.rows.map((r) => [r.bucket, r]));
    const accMap = new Map(accountTypeRes.rows.map((r) => [r.bucket, r]));
    const reopenMap = new Map(reopenedTrendRes.rows.map((r) => [r.bucket, r]));

    // Cumulative open backlog approximation by bucket from current window activity
    let runningBacklog = Math.max(0, Number(s.open_tickets ?? 0) - trendRes.rows.reduce((acc, r) => acc + Math.max(0, Number(r.incoming) - Number(r.resolved)), 0));
    const backlogSeries: number[] = [];
    const slaPausedEstimateSeries: number[] = [];
    for (const k of keys) {
        const row = trendMap.get(k);
        runningBacklog = Math.max(0, runningBacklog + Number(row?.incoming ?? 0) - Number(row?.resolved ?? 0));
        backlogSeries.push(runningBacklog);
        slaPausedEstimateSeries.push(Math.round(runningBacklog * 0.25));
    }

    // Box plot grouped by category
    const byCatHrs = new Map<string, number[]>();
    for (const r of resPctRes.rows) {
        const list = byCatHrs.get(r.category) ?? [];
        list.push(Number(r.hrs));
        byCatHrs.set(r.category, list);
    }
    const catLabel = new Map<string, string>(SUPPORT_CATEGORIES.map((c) => [c.id, c.label]));
    const boxplotItems = [...byCatHrs.entries()]
        .filter(([, vals]) => vals.length > 0)
        .slice(0, 8)
        .map(([cat, vals]) => ({ label: catLabel.get(cat) ?? cat, stats: boxPlotFiveNumberSummary(vals) }));

    // Pareto cumulative % calculation for categories
    const totalCatTickets = catRes.rows.reduce((acc, r) => acc + Number(r.cnt), 0);
    let cumCat = 0;
    const paretoCategories = catRes.rows.slice(0, 10).map((r) => {
        cumCat += Number(r.cnt);
        return {
            label: catLabel.get(r.category) ?? r.category,
            count: Number(r.cnt),
            cumPct: totalCatTickets > 0 ? Math.round((cumCat / totalCatTickets) * 1000) / 10 : 0,
        };
    });

    // Backlog age histogram buckets
    const ageBucketsOrder = ["< 4h", "4-24h", "1-3d", "3-7d", "7d+"];
    const ageMap = new Map(ageRes.rows.map((r) => [r.bucket, Number(r.cnt)]));

    // Heatmap 7 days x 24 hours
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
    const heatmapCells: Array<[number, number, number | null]> = [];
    const heatLookup = new Map(heatmapRes.rows.map((r) => [`${r.dow}-${r.hr}`, Number(r.cnt)]));
    for (let d = 0; d < 7; d += 1) {
        for (let h = 0; h < 24; h += 1) {
            heatmapCells.push([h, d, heatLookup.get(`${d}-${h}`) ?? 0]);
        }
    }

    // Sankey lifecycle nodes & deduplicated DAG links (no cycles allowed in ECharts sankey!)
    const stageOrder: Record<string, number> = {
        new: 0,
        open: 1,
        acknowledged: 2,
        in_progress: 3,
        investigating: 3,
        waiting_on_user: 4,
        waiting_internal: 4,
        escalated: 5,
        resolved: 6,
        closed: 7,
        reopened: 8,
    };
    const sankeyLinks = lifecycleRes.rows
        .filter((r) => (stageOrder[r.src] ?? 0) < (stageOrder[r.dst] ?? 0) && Number(r.cnt) > 0)
        .map((r) => ({ source: r.src, target: r.dst, value: Number(r.cnt) }));
    const nodeNames = new Set<string>();
    for (const l of sankeyLinks) {
        nodeNames.add(l.source);
        nodeNames.add(l.target);
    }

    const charts: FinanceChartBundle[] = [
        {
            id: "incoming_vs_resolved",
            title: "Incoming versus resolved tickets",
            subtitle: "Ticket inflow compared against resolution throughput",
            kind: "line",
            unit: "integer",
            xAxis: keys,
            series: [
                { name: "Incoming", data: keys.map((k) => Number(trendMap.get(k)?.incoming ?? 0)), color: "#60a5fa" },
                { name: "Resolved", data: keys.map((k) => Number(trendMap.get(k)?.resolved ?? 0)), color: "#34d399" },
            ],
        },
        {
            id: "ticket_categories",
            title: "Top ticket categories",
            kind: "horizontal_bar",
            unit: "integer",
            items: catRes.rows.map((r) => ({ name: catLabel.get(r.category) ?? r.category, value: Number(r.cnt) })),
            emptyReason: catRes.rows.length ? undefined : "No tickets recorded in selected window.",
        },
        {
            id: "priority_distribution",
            title: "Priority distribution",
            kind: "donut",
            unit: "integer",
            items: prioRes.rows.map((r) => ({ name: r.priority.toUpperCase(), value: Number(r.cnt) })),
            emptyReason: prioRes.rows.length ? undefined : "No tickets recorded in selected window.",
        },
        {
            id: "avg_median_resolution_time",
            title: "Average and median resolution time",
            subtitle: "Hours from creation to first resolution (excluding paused clock)",
            kind: "line",
            unit: "integer",
            xAxis: keys,
            series: [
                {
                    name: "Average (hrs)",
                    data: keys.map((k) => {
                        const v = trendMap.get(k)?.avg_res_hrs;
                        return v == null ? null : Math.round(Number(v) * 10) / 10;
                    }),
                    color: "#f59e0b",
                },
                {
                    name: "Median (hrs)",
                    data: keys.map((k) => {
                        const v = trendMap.get(k)?.med_res_hrs;
                        return v == null ? null : Math.round(Number(v) * 10) / 10;
                    }),
                    color: "#38bdf8",
                },
            ],
        },
        {
            id: "resolution_time_percentiles",
            title: "Resolution-time percentiles by category",
            subtitle: "Min / P25 / Median / P75 / Max hours",
            kind: "boxplot",
            boxplotItems,
            emptyReason: boxplotItems.length ? undefined : "Awaiting resolved tickets to compute percentile distributions.",
        },
        {
            id: "ticket_backlog",
            title: "Ticket backlog trend",
            kind: "area",
            stacked: true,
            unit: "integer",
            xAxis: keys,
            series: [
                { name: "Active investigation", data: backlogSeries.map((v, i) => Math.max(0, v - (slaPausedEstimateSeries[i] ?? 0))), area: true, color: "#60a5fa" },
                { name: "Waiting on user", data: slaPausedEstimateSeries, area: true, color: "#a78bfa" },
            ],
        },
        {
            id: "backlog_age",
            title: "Current open backlog age",
            kind: "bar",
            unit: "integer",
            xAxis: ageBucketsOrder,
            series: [{ name: "Open tickets", data: ageBucketsOrder.map((b) => ageMap.get(b) ?? 0), color: "#f59e0b" }],
        },
        {
            id: "sla_compliance",
            title: `SLA compliance (${slaCompliancePct != null ? `${slaCompliancePct}%` : "No tracked SLAs"})`,
            subtitle: "Percentage of SLA-tracked tickets met within target plus window trend",
            kind: "line",
            unit: "percent",
            xAxis: keys,
            series: [
                {
                    name: "SLA compliance %",
                    data: keys.map((k) => {
                        const r = slaMap.get(k);
                        if (!r || !Number(r.tracked)) return null;
                        return Math.round((Number(r.met) / Number(r.tracked)) * 1000) / 10;
                    }),
                    area: true,
                    color: "#34d399",
                },
            ],
            items: [
                { name: "SLA Attainment %", value: slaCompliancePct ?? 0 },
                { name: "Breached Count", value: slaBreached },
            ],
        },
        {
            id: "customer_satisfaction",
            title: "Customer satisfaction (CSAT)",
            subtitle: "Share of 4-5 star post-resolution ratings",
            kind: "line",
            unit: "percent",
            xAxis: keys,
            series: [
                {
                    name: "CSAT %",
                    data: keys.map((k) => {
                        const r = csatMap.get(k.slice(0, 10));
                        return r ? Number(r.csat_pct) : null;
                    }),
                    color: "#10b981",
                },
            ],
            emptyReason: csatTotal > 0 ? undefined : "No CSAT survey responses collected yet.",
        },
        {
            id: "support_activity_by_hour",
            title: "Support activity by weekday & hour",
            kind: "heatmap",
            xAxis: hours,
            yAxis: days,
            heatmapCells,
        },
        {
            id: "admin_workload",
            title: "Administrator workload",
            kind: "horizontal_bar",
            unit: "integer",
            items: workloadRes.rows.map((r) => ({ name: r.admin_name, value: Number(r.active_cnt) + Number(r.resolved_cnt) })),
            emptyReason: workloadRes.rows.length ? undefined : "No ticket assignments recorded yet.",
        },
        {
            id: "most_recurring_problems",
            title: "Most recurring problems (Pareto)",
            subtitle: "Ticket counts with cumulative category share",
            kind: "bar",
            unit: "integer",
            xAxis: paretoCategories.map((c) => c.label),
            series: [
                { name: "Tickets", data: paretoCategories.map((c) => c.count), color: "#60a5fa" },
                { name: "Cumulative %", data: paretoCategories.map((c) => c.cumPct), color: "#f59e0b" },
            ],
            emptyReason: paretoCategories.length ? undefined : "No ticket categories recorded yet.",
        },
        {
            id: "ticket_lifecycle",
            title: "Ticket lifecycle flow",
            kind: "sankey",
            sankeyNodes: [...nodeNames].map((name) => ({ name })),
            sankeyLinks,
            emptyReason: sankeyLinks.length ? undefined : "Lifecycle transitions populate as tickets move across stages.",
        },
        {
            id: "reopened_tickets",
            title: "Reopened tickets",
            kind: "line",
            unit: "integer",
            xAxis: keys,
            series: [
                { name: "Reopened", data: keys.map((k) => Number(reopenMap.get(k.slice(0, 10))?.cnt ?? 0)), color: "#fb7185" },
            ],
        },
        {
            id: "support_demand_by_account_type",
            title: "Support demand by account type",
            kind: "bar",
            stacked: true,
            unit: "integer",
            xAxis: keys,
            series: [
                { name: "Personal", data: keys.map((k) => Number(accMap.get(k)?.personal ?? 0)), color: "#60a5fa" },
                { name: "Club", data: keys.map((k) => Number(accMap.get(k)?.club ?? 0)), color: "#34d399" },
                { name: "Creator / Educator", data: keys.map((k) => Number(accMap.get(k)?.educator ?? 0)), color: "#f59e0b" },
            ],
        },
        {
            id: "product_issues_by_deployment",
            title: "Product issues by incident / deployment",
            kind: "horizontal_bar",
            unit: "integer",
            items: deploymentRes.rows.map((r) => ({
                name: `${r.incident_ref} (${r.affected_service}${r.deployment_ref ? ` @ ${r.deployment_ref}` : ""})`,
                value: Number(r.linked_count),
            })),
            emptyReason: deploymentRes.rows.length ? undefined : "No deployment incidents correlated with support tickets.",
        },
    ];

    return {
        generatedAt: new Date().toISOString(),
        window,
        demoDataPresent: Boolean(demoRes.rows[0]?.has_demo),
        kpis,
        attentionTickets: attentionRes.rows.map((r) => ({
            id: r.id,
            ticketNumber: r.ticket_number,
            subject: r.subject,
            category: r.category,
            priority: r.priority,
            status: r.status,
            accountType: r.account_type,
            slaBreached: Boolean(r.sla_breached),
            createdAt: new Date(r.created_at).toISOString(),
        })),
        incidentCorrelations: incidentsRes.rows.map((r) => ({
            id: r.id,
            incidentRef: r.incident_ref,
            title: r.title,
            affectedService: r.affected_service,
            deploymentRef: r.deployment_ref ?? null,
            severity: r.severity,
            status: r.status,
            linkedTicketsCount: Number(r.linked_count),
            firstSeenAt: new Date(r.first_seen_at).toISOString(),
        })),
        charts,
        metricCaveats: [
            "Ticket SLA targets are snapshotted at creation in Asia/Kolkata working hours (Mon-Sat 09:00-19:00) and paused automatically while status is waiting_on_user.",
            "Public support conversations come strictly from public.help_ticket_messages; internal admin notes are stored exclusively in orbix_support.ticket_internal_notes and never returned on public ticket endpoints.",
        ],
    };
}

export async function listSupportTickets(
    filters: {
        queue?: string;
        adminId?: string;
        category?: string;
        priority?: string;
        status?: string;
        accountType?: string;
        slaState?: string;
        search?: string;
        limit?: number;
        offset?: number;
    },
    db: PoolClient,
) {
    const params: unknown[] = [];
    const clauses: string[] = ["1=1"];

    if (filters.queue === "unassigned") {
        clauses.push("t.assigned_admin_id IS NULL AND t.status NOT IN ('resolved', 'closed')");
    } else if (filters.queue === "my_tickets" && filters.adminId) {
        params.push(filters.adminId);
        clauses.push(`t.assigned_admin_id = $${params.length}`);
    } else if (filters.queue === "waiting_customer") {
        clauses.push("t.status = 'waiting_on_user'");
    } else if (filters.queue === "waiting_internal") {
        clauses.push("t.status = 'waiting_internal'");
    } else if (filters.queue === "escalated") {
        clauses.push("t.status = 'escalated'");
    } else if (filters.queue === "resolved") {
        clauses.push("t.status IN ('resolved', 'closed')");
    } else if (filters.queue === "reopened") {
        clauses.push("(t.status = 'reopened' OR t.reopen_count > 0)");
    } else if (filters.queue === "all_open") {
        clauses.push("t.status NOT IN ('resolved', 'closed')");
    }

    if (filters.category && VALID_CATEGORIES.has(filters.category)) {
        params.push(filters.category);
        clauses.push(`t.category = $${params.length}`);
    }
    if (filters.priority && VALID_PRIORITIES.has(filters.priority)) {
        params.push(filters.priority);
        clauses.push(`t.priority = $${params.length}`);
    }
    if (filters.status && VALID_STATUSES.has(filters.status)) {
        params.push(filters.status);
        clauses.push(`t.status = $${params.length}`);
    }
    if (filters.accountType && ["personal", "club", "educator"].includes(filters.accountType)) {
        params.push(filters.accountType);
        clauses.push(`COALESCE(t.source_account_type, 'personal') = $${params.length}`);
    }
    if (filters.slaState === "breached") {
        clauses.push("t.resolution_due_at IS NOT NULL AND t.status NOT IN ('resolved', 'closed') AND NOW() > t.resolution_due_at");
    } else if (filters.slaState === "at_risk") {
        clauses.push(
            "t.resolution_due_at IS NOT NULL AND t.status NOT IN ('resolved', 'closed') AND NOW() <= t.resolution_due_at AND NOW() > (t.resolution_due_at - INTERVAL '2 hours')",
        );
    }
    if (filters.search?.trim()) {
        params.push(`%${filters.search.trim()}%`);
        clauses.push(
            `(t.ticket_number ILIKE $${params.length} OR t.subject ILIKE $${params.length} OR t.contact_email ILIKE $${params.length} OR COALESCE(t.username, '') ILIKE $${params.length})`,
        );
    }

    const limit = Math.min(100, Math.max(1, Number(filters.limit ?? 40)));
    const offset = Math.max(0, Number(filters.offset ?? 0));
    const whereSql = clauses.join(" AND ");

    const [rowsRes, countRes, queueCountsRes, adminsRes] = await Promise.all([
        db.query(
            `SELECT
                t.id, t.ticket_number, t.subject, t.category, t.priority, t.status,
                COALESCE(t.source_account_type, 'personal') AS source_account_type,
                t.source_account_id, t.contact_email, t.username,
                t.assigned_admin_id,
                COALESCE(NULLIF(trim(concat_ws(' ', a.first_name, a.last_name)), ''), a.username) AS assigned_admin_name,
                t.first_response_due_at, t.resolution_due_at, t.first_human_response_at,
                t.reopen_count, t.related_entity_type, t.related_entity_id, t.incident_id,
                t.csat_score, t.version, t.is_demo, t.created_at, t.updated_at,
                (t.resolution_due_at IS NOT NULL AND t.status NOT IN ('resolved', 'closed') AND NOW() > t.resolution_due_at) AS sla_breached
             FROM public.help_tickets t
             LEFT JOIN orbix_admin.admin_accounts a ON a.id = t.assigned_admin_id
             WHERE ${whereSql}
             ORDER BY
                (CASE t.priority WHEN 'critical' THEN 0 WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END),
                t.updated_at DESC
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset],
        ),
        db.query(`SELECT COUNT(*)::int AS total FROM public.help_tickets t WHERE ${whereSql}`, params),
        db.query(
            `SELECT
                COUNT(*) FILTER (WHERE status NOT IN ('resolved', 'closed'))::int AS all_open,
                COUNT(*) FILTER (WHERE assigned_admin_id IS NULL AND status NOT IN ('resolved', 'closed'))::int AS unassigned,
                COUNT(*) FILTER (WHERE assigned_admin_id = $1 AND status NOT IN ('resolved', 'closed'))::int AS my_tickets,
                COUNT(*) FILTER (WHERE status = 'waiting_on_user')::int AS waiting_customer,
                COUNT(*) FILTER (WHERE status = 'waiting_internal')::int AS waiting_internal,
                COUNT(*) FILTER (WHERE status = 'escalated')::int AS escalated,
                COUNT(*) FILTER (WHERE status IN ('resolved', 'closed'))::int AS resolved,
                COUNT(*) FILTER (WHERE status = 'reopened' OR reopen_count > 0)::int AS reopened
             FROM public.help_tickets`,
            [filters.adminId ?? null],
        ),
        db.query(`SELECT id, username, NULLIF(trim(concat_ws(' ', first_name, last_name)), '') AS display_name FROM orbix_admin.admin_accounts WHERE is_active = true ORDER BY username ASC`),
    ]);

    return {
        total: Number(countRes.rows[0]?.total ?? 0),
        limit,
        offset,
        queueCounts: queueCountsRes.rows[0] ?? {},
        admins: adminsRes.rows,
        tickets: rowsRes.rows.map((r) => ({
            id: r.id,
            ticketNumber: r.ticket_number,
            subject: r.subject,
            category: r.category,
            priority: r.priority,
            status: r.status,
            accountType: r.source_account_type,
            sourceAccountId: r.source_account_id,
            contactEmail: r.contact_email,
            username: r.username,
            assignedAdminId: r.assigned_admin_id,
            assignedAdminName: r.assigned_admin_name,
            firstResponseDueAt: r.first_response_due_at,
            resolutionDueAt: r.resolution_due_at,
            firstHumanResponseAt: r.first_human_response_at,
            reopenCount: Number(r.reopen_count ?? 0),
            relatedEntityType: r.related_entity_type,
            relatedEntityId: r.related_entity_id,
            incidentId: r.incident_id,
            csatScore: r.csat_score,
            version: Number(r.version ?? 1),
            isDemo: Boolean(r.is_demo),
            slaBreached: Boolean(r.sla_breached),
            createdAt: r.created_at,
            updatedAt: r.updated_at,
        })),
    };
}

export async function getSupportTicketDetail(rawTicketId: string, db: PoolClient) {
    const ticketId = assertUuid(rawTicketId, "ticketId");
    const ticketRes = await db.query(
        `SELECT t.*, COALESCE(NULLIF(trim(concat_ws(' ', a.first_name, a.last_name)), ''), a.username) AS assigned_admin_name,
                inc.incident_ref, inc.title AS incident_title, inc.status AS incident_status, inc.affected_service
         FROM public.help_tickets t
         LEFT JOIN orbix_admin.admin_accounts a ON a.id = t.assigned_admin_id
         LEFT JOIN orbix_support.incidents inc ON inc.id = t.incident_id
         WHERE t.id = $1
         LIMIT 1`,
        [ticketId],
    );
    const ticket = ticketRes.rows[0];
    if (!ticket) {
        throw new BusinessModuleError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
    }

    const [messagesRes, notesRes, transitionsRes, cannedRes, faqsRes] = await Promise.all([
        db.query(
            `SELECT id, sender_id, sender_admin_id, sender_type, sender_name, message, delivery_status, created_at
             FROM public.help_ticket_messages
             WHERE ticket_id = $1
             ORDER BY created_at ASC`,
            [ticketId],
        ),
        db.query(
            `SELECT n.id, n.admin_id, COALESCE(NULLIF(trim(concat_ws(' ', a.first_name, a.last_name)), ''), a.username) AS admin_name, n.note, n.created_at
             FROM orbix_support.ticket_internal_notes n
             JOIN orbix_admin.admin_accounts a ON a.id = n.admin_id
             WHERE n.ticket_id = $1
             ORDER BY n.created_at ASC`,
            [ticketId],
        ),
        db.query(
            `SELECT tr.id, tr.actor_type, tr.actor_id, tr.from_status, tr.to_status, tr.from_priority, tr.to_priority,
                    tr.assigned_admin_id, tr.reason, tr.created_at,
                    COALESCE(NULLIF(trim(concat_ws(' ', a.first_name, a.last_name)), ''), a.username) AS admin_name
             FROM orbix_support.ticket_transitions tr
             LEFT JOIN orbix_admin.admin_accounts a ON a.id = tr.actor_id
             WHERE tr.ticket_id = $1
             ORDER BY tr.created_at ASC`,
            [ticketId],
        ),
        db.query(
            `SELECT id, slug, title, category, body_template, allowed_placeholders, usage_count
             FROM orbix_support.canned_responses
             WHERE is_active = true
             ORDER BY (CASE WHEN category = $1 THEN 0 ELSE 1 END), usage_count DESC
             LIMIT 25`,
            [ticket.category],
        ),
        db.query(
            `SELECT id, slug, category, question, answer, helpful_count, not_helpful_count
             FROM public.help_faqs
             WHERE is_published = true
             ORDER BY order_index ASC
             LIMIT 10`,
        ),
    ]);

    // Caller account context across Personal, Club, and Educator accounts
    const accountType: PublicAccountType =
        ticket.source_account_type === "club" ? "club" : ticket.source_account_type === "educator" ? "educator" : "personal";
    let accountContext: Record<string, unknown> | null = null;
    if (accountType === "educator" && ticket.source_account_id) {
        const eduRes = await db.query(
            `SELECT e.id, e.email, e.username, e.status, e.verification_status,
                    (SELECT COUNT(*)::int FROM public.educator_notes en WHERE en.educator_id = e.id) AS notes_count
             FROM public.educator_accounts e WHERE e.id = $1 LIMIT 1`,
            [ticket.source_account_id],
        ).catch(() => ({ rows: [] }));
        accountContext = eduRes.rows[0] ?? null;
    } else if (ticket.source_account_id || ticket.user_id) {
        const uid = ticket.source_account_id ?? ticket.user_id;
        const userRes = await db.query(
            `SELECT u.id, u.username, u.email, u.account_type, u.college, u.is_verified, u.created_at,
                    (SELECT COUNT(*)::int FROM public.help_tickets ht WHERE ht.source_account_id = u.id) AS total_tickets,
                    (SELECT COUNT(*)::int FROM orbix_finance.financial_transactions ft WHERE ft.buyer_id = u.id) AS total_purchases
             FROM public.users u WHERE u.id = $1 LIMIT 1`,
            [uid],
        ).catch(() => ({ rows: [] }));
        accountContext = userRes.rows[0] ?? null;
    }

    // Linked entity preview (strictly sanitized server-side lookup)
    let linkedEntity: Record<string, unknown> | null = null;
    if (ticket.related_entity_type && ticket.related_entity_id) {
        if (ticket.related_entity_type === "note_order" || ticket.related_entity_type === "folder_order" || ticket.related_entity_type === "financial_transaction") {
            const txRes = await db.query(
                `SELECT id, transaction_ref, status, gross_amount_paise, payment_method, entitlement_granted, provider_payment_id, created_at
                 FROM orbix_finance.financial_transactions
                 WHERE source_id = $1 OR id::text = $1 OR transaction_ref = $1
                 LIMIT 1`,
                [ticket.related_entity_id],
            ).catch(() => ({ rows: [] }));
            linkedEntity = txRes.rows[0] ? { entityType: ticket.related_entity_type, ...txRes.rows[0] } : null;
        } else {
            linkedEntity = { entityType: ticket.related_entity_type, entityId: ticket.related_entity_id };
        }
    }

    return {
        ticket: {
            id: ticket.id,
            ticketNumber: ticket.ticket_number,
            subject: ticket.subject,
            description: ticket.description,
            category: ticket.category,
            priority: ticket.priority,
            userUrgency: ticket.user_urgency,
            status: ticket.status,
            accountType,
            sourceAccountId: ticket.source_account_id,
            contactEmail: ticket.contact_email,
            username: ticket.username,
            assignedAdminId: ticket.assigned_admin_id,
            assignedAdminName: ticket.assigned_admin_name,
            claimedAt: ticket.claimed_at,
            slaPolicySnapshot: ticket.sla_policy_snapshot,
            firstResponseDueAt: ticket.first_response_due_at,
            resolutionDueAt: ticket.resolution_due_at,
            slaPausedAt: ticket.sla_paused_at,
            slaPausedSeconds: Number(ticket.sla_paused_seconds ?? 0),
            firstHumanResponseAt: ticket.first_human_response_at,
            firstResolvedAt: ticket.first_resolved_at,
            resolvedAt: ticket.resolved_at,
            reopenedAt: ticket.reopened_at,
            reopenCount: Number(ticket.reopen_count ?? 0),
            relatedEntityType: ticket.related_entity_type,
            relatedEntityId: ticket.related_entity_id,
            incidentId: ticket.incident_id,
            incidentRef: ticket.incident_ref,
            incidentTitle: ticket.incident_title,
            attachmentUrl: ticket.attachment_url,
            systemInfo: ticket.system_info ?? {},
            csatScore: ticket.csat_score,
            csatComment: ticket.csat_comment,
            version: Number(ticket.version ?? 1),
            isDemo: Boolean(ticket.is_demo),
            createdAt: ticket.created_at,
            updatedAt: ticket.updated_at,
        },
        allowedNextStatuses: ALLOWED_SUPPORT_TRANSITIONS[ticket.status as SupportStatus] ?? [],
        accountContext,
        linkedEntity,
        publicConversation: messagesRes.rows.map((m) => ({
            id: m.id,
            senderType: m.sender_type,
            senderName: m.sender_name,
            senderAdminId: m.sender_admin_id,
            message: m.message,
            deliveryStatus: m.delivery_status,
            createdAt: m.created_at,
        })),
        internalNotes: notesRes.rows.map((n) => ({
            id: n.id,
            adminId: n.admin_id,
            adminName: n.admin_name,
            note: n.note,
            createdAt: n.created_at,
        })),
        transitions: transitionsRes.rows,
        cannedResponses: cannedRes.rows,
        relatedFaqs: faqsRes.rows,
    };
}

export async function claimSupportTicket(
    rawTicketId: string,
    adminId: string,
    expectedVersion: number | undefined,
    db: PoolClient,
) {
    const ticketId = assertUuid(rawTicketId, "ticketId");
    const locked = await db.query(`SELECT * FROM public.help_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
    const ticket = locked.rows[0];
    if (!ticket) throw new BusinessModuleError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
    if (expectedVersion !== undefined && Number(ticket.version ?? 1) !== expectedVersion) {
        throw new BusinessModuleError(409, "STALE_VERSION", "Ticket was updated by another administrator. Refresh and retry.");
    }
    const nextStatus = ticket.status === "open" ? "in_progress" : ticket.status;
    await db.query(
        `UPDATE public.help_tickets
         SET assigned_admin_id = $1,
             claimed_at = COALESCE(claimed_at, NOW()),
             status = $2,
             version = COALESCE(version, 1) + 1,
             updated_at = NOW()
         WHERE id = $3`,
        [adminId, nextStatus, ticketId],
    );
    await db.query(
        `INSERT INTO orbix_support.ticket_transitions
            (ticket_id, actor_type, actor_id, from_status, to_status, assigned_admin_id, reason)
         VALUES ($1, 'admin', $2, $3, $4, $2, 'Claimed ticket')`,
        [ticketId, adminId, ticket.status, nextStatus],
    );
    return { ticketId, assignedAdminId: adminId, status: nextStatus, version: Number(ticket.version ?? 1) + 1 };
}

export async function assignSupportTicket(
    rawTicketId: string,
    actorAdminId: string,
    targetAdminId: string | null,
    expectedVersion: number | undefined,
    db: PoolClient,
) {
    const ticketId = assertUuid(rawTicketId, "ticketId");
    const validatedTarget = targetAdminId ? assertUuid(targetAdminId, "targetAdminId") : null;
    const locked = await db.query(`SELECT * FROM public.help_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
    const ticket = locked.rows[0];
    if (!ticket) throw new BusinessModuleError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
    if (expectedVersion !== undefined && Number(ticket.version ?? 1) !== expectedVersion) {
        throw new BusinessModuleError(409, "STALE_VERSION", "Ticket version changed concurrently.");
    }
    if (validatedTarget) {
        const adminCheck = await db.query(`SELECT id FROM orbix_admin.admin_accounts WHERE id = $1 AND is_active = true`, [validatedTarget]);
        if (!adminCheck.rows[0]) throw new BusinessModuleError(404, "ADMIN_NOT_FOUND", "Target administrator not found or inactive.");
    }
    await db.query(
        `UPDATE public.help_tickets
         SET assigned_admin_id = $1,
             claimed_at = CASE WHEN $1 IS NOT NULL THEN COALESCE(claimed_at, NOW()) ELSE NULL END,
             version = COALESCE(version, 1) + 1,
             updated_at = NOW()
         WHERE id = $2`,
        [validatedTarget, ticketId],
    );
    await db.query(
        `INSERT INTO orbix_support.ticket_transitions
            (ticket_id, actor_type, actor_id, from_status, to_status, assigned_admin_id, reason)
         VALUES ($1, 'admin', $2, $3, $3, $4, $5)`,
        [ticketId, actorAdminId, ticket.status, validatedTarget, validatedTarget ? "Reassigned ticket" : "Released claim"],
    );
    return { ticketId, assignedAdminId: validatedTarget, version: Number(ticket.version ?? 1) + 1 };
}

export async function transitionSupportTicket(
    rawTicketId: string,
    adminId: string,
    input: {
        nextStatus?: SupportStatus | undefined;
        priority?: SupportPriority | undefined;
        reason?: string | undefined;
        incidentId?: string | null | undefined;
        resolutionNote?: string | undefined;
        expectedVersion?: number | undefined;
    },
    db: PoolClient,
) {
    const ticketId = assertUuid(rawTicketId, "ticketId");
    const locked = await db.query(`SELECT * FROM public.help_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
    const ticket = locked.rows[0];
    if (!ticket) throw new BusinessModuleError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
    if (input.expectedVersion !== undefined && Number(ticket.version ?? 1) !== input.expectedVersion) {
        throw new BusinessModuleError(409, "STALE_VERSION", "Ticket was modified concurrently. Reload before saving.");
    }

    const curStatus = ticket.status as SupportStatus;
    const nextStatus = input.nextStatus ?? curStatus;
    if (nextStatus !== curStatus) {
        const allowed = ALLOWED_SUPPORT_TRANSITIONS[curStatus] ?? [];
        if (!allowed.includes(nextStatus)) {
            throw new BusinessModuleError(
                400,
                "INVALID_TRANSITION",
                `Cannot move ticket from '${curStatus}' to '${nextStatus}'.`,
            );
        }
    }

    const nextPriority = input.priority ?? ticket.priority;
    if (!VALID_PRIORITIES.has(nextPriority)) {
        throw new BusinessModuleError(400, "INVALID_PRIORITY", "Invalid support ticket priority.");
    }

    let slaPausedAt: Date | null = ticket.sla_paused_at ? new Date(ticket.sla_paused_at) : null;
    let slaPausedSeconds = Number(ticket.sla_paused_seconds ?? 0);
    let firstResponseDueAt: Date | null = ticket.first_response_due_at ? new Date(ticket.first_response_due_at) : null;
    let resolutionDueAt: Date | null = ticket.resolution_due_at ? new Date(ticket.resolution_due_at) : null;
    const now = new Date();

    // Handle SLA clock pause when moving into/out of waiting_on_user
    if (curStatus !== "waiting_on_user" && nextStatus === "waiting_on_user") {
        slaPausedAt = now;
    } else if (curStatus === "waiting_on_user" && nextStatus !== "waiting_on_user" && slaPausedAt) {
        const extraPauseSecs = Math.max(0, Math.round((now.getTime() - slaPausedAt.getTime()) / 1000));
        slaPausedSeconds += extraPauseSecs;
        if (firstResponseDueAt) firstResponseDueAt = new Date(firstResponseDueAt.getTime() + extraPauseSecs * 1000);
        if (resolutionDueAt) resolutionDueAt = new Date(resolutionDueAt.getTime() + extraPauseSecs * 1000);
        slaPausedAt = null;
    }

    // Recompute future SLA due dates only if priority changed AND no snapshot breach or ticket still active
    if (nextPriority !== ticket.priority) {
        const slaTarget = await resolveSlaTargetForTicket(nextPriority, ticket.category, db);
        const created = new Date(ticket.created_at);
        firstResponseDueAt = new Date(
            addSlaMinutes(created, slaTarget.firstResponseMinutes, slaTarget.clockMode, slaTarget.timezone).getTime() +
                slaPausedSeconds * 1000,
        );
        resolutionDueAt = new Date(
            addSlaMinutes(created, slaTarget.resolutionMinutes, slaTarget.clockMode, slaTarget.timezone).getTime() +
                slaPausedSeconds * 1000,
        );
    }

    const isResolving = nextStatus === "resolved" || nextStatus === "closed";
    const isReopening = nextStatus === "reopened";
    const validatedIncidentId = input.incidentId === undefined
        ? ticket.incident_id
        : input.incidentId === null
            ? null
            : assertUuid(input.incidentId, "incidentId");

    await db.query(
        `UPDATE public.help_tickets
         SET status = $1,
             priority = $2,
             sla_paused_at = $3,
             sla_paused_seconds = $4,
             first_response_due_at = $5,
             resolution_due_at = $6,
             first_resolved_at = CASE WHEN $7 THEN COALESCE(first_resolved_at, NOW()) ELSE first_resolved_at END,
             resolved_at = CASE WHEN $7 THEN NOW() ELSE CASE WHEN $8 THEN NULL ELSE resolved_at END END,
             closed_at = CASE WHEN $1 = 'closed' THEN NOW() ELSE CASE WHEN $8 THEN NULL ELSE closed_at END END,
             closed_by_admin_id = CASE WHEN $1 = 'closed' THEN $9 ELSE closed_by_admin_id END,
             reopened_at = CASE WHEN $8 THEN NOW() ELSE reopened_at END,
             reopen_count = CASE WHEN $8 THEN COALESCE(reopen_count, 0) + 1 ELSE COALESCE(reopen_count, 0) END,
             escalated_at = CASE WHEN $1 = 'escalated' THEN COALESCE(escalated_at, NOW()) ELSE escalated_at END,
             incident_id = $10,
             resolution_note = COALESCE($11, resolution_note),
             version = COALESCE(version, 1) + 1,
             updated_at = NOW()
         WHERE id = $12`,
        [
            nextStatus,
            nextPriority,
            slaPausedAt,
            slaPausedSeconds,
            firstResponseDueAt,
            resolutionDueAt,
            isResolving,
            isReopening,
            adminId,
            validatedIncidentId,
            input.resolutionNote?.trim() || null,
            ticketId,
        ],
    );

    await db.query(
        `INSERT INTO orbix_support.ticket_transitions
            (ticket_id, actor_type, actor_id, from_status, to_status, from_priority, to_priority, reason)
         VALUES ($1, 'admin', $2, $3, $4, $5, $6, $7)`,
        [ticketId, adminId, curStatus, nextStatus, ticket.priority, nextPriority, input.reason?.trim() || null],
    );

    if (nextStatus !== curStatus) {
        void recordAnalyticsEvent(
            {
                eventName: nextStatus === "resolved" ? "support.ticket.resolved" : nextStatus === "reopened" ? "support.ticket.reopened" : "support.ticket.transitioned",
                subtitle: `Ticket moved ${curStatus} -> ${nextStatus}`,
                actorType: "admin",
                actorRef: `adm:${adminId.slice(0, 8)}`,
                entityType: "help_ticket",
                entityRef: ticketId,
                metadata: { fromStatus: curStatus, toStatus: nextStatus, priority: nextPriority },
            },
            db,
        );
    }

    return {
        ticketId,
        status: nextStatus,
        priority: nextPriority,
        version: Number(ticket.version ?? 1) + 1,
    };
}

export async function postSupportPublicReply(
    rawTicketId: string,
    admin: { id: string; username: string; displayName?: string | null },
    input: {
        message: string;
        nextStatus?: SupportStatus | undefined;
        idempotencyKey?: string | undefined;
        notifyEmail?: boolean | undefined;
        expectedVersion?: number | undefined;
    },
    db: PoolClient,
) {
    const ticketId = assertUuid(rawTicketId, "ticketId");
    const cleanMsg = input.message.trim();
    if (cleanMsg.length < 2 || cleanMsg.length > 5000) {
        throw new BusinessModuleError(400, "INVALID_MESSAGE", "Reply message must be between 2 and 5,000 characters.");
    }

    const locked = await db.query(`SELECT * FROM public.help_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
    const ticket = locked.rows[0];
    if (!ticket) throw new BusinessModuleError(404, "TICKET_NOT_FOUND", "Support ticket not found.");
    if (input.expectedVersion !== undefined && Number(ticket.version ?? 1) !== input.expectedVersion) {
        throw new BusinessModuleError(409, "STALE_VERSION", "Ticket changed concurrently before reply was sent.");
    }

    if (input.idempotencyKey) {
        const dup = await db.query(
            `SELECT * FROM public.help_ticket_messages WHERE ticket_id = $1 AND idempotency_key = $2 LIMIT 1`,
            [ticketId, input.idempotencyKey],
        );
        if (dup.rows[0]) {
            return { message: dup.rows[0], deduplicated: true, status: ticket.status, version: Number(ticket.version ?? 1) };
        }
    }

    const senderName = admin.displayName?.trim() || admin.username || "Orbix Support";
    const msgRes = await db.query(
        `INSERT INTO public.help_ticket_messages
            (ticket_id, sender_id, sender_admin_id, sender_type, sender_name, message, idempotency_key, delivery_status)
         VALUES ($1, NULL, $2, 'support', $3, $4, $5, 'persisted')
         RETURNING id, sender_type, sender_admin_id, sender_name, message, delivery_status, created_at`,
        [ticketId, admin.id, senderName, cleanMsg, input.idempotencyKey ?? null],
    );

    const desiredStatus: SupportStatus = input.nextStatus ?? (ticket.status === "open" || ticket.status === "acknowledged" ? "waiting_on_user" : (ticket.status as SupportStatus));
    const curStatus = ticket.status as SupportStatus;
    if (desiredStatus !== curStatus) {
        const allowed = ALLOWED_SUPPORT_TRANSITIONS[curStatus] ?? [];
        if (!allowed.includes(desiredStatus)) {
            throw new BusinessModuleError(400, "INVALID_TRANSITION", `Cannot transition from '${curStatus}' to '${desiredStatus}'.`);
        }
    }

    let slaPausedAt: Date | null = ticket.sla_paused_at ? new Date(ticket.sla_paused_at) : null;
    if (curStatus !== "waiting_on_user" && desiredStatus === "waiting_on_user") {
        slaPausedAt = new Date();
    }

    await db.query(
        `UPDATE public.help_tickets
         SET status = $1,
             sla_paused_at = $2,
             first_human_response_at = COALESCE(first_human_response_at, NOW()),
             last_response_at = NOW(),
             assigned_admin_id = COALESCE(assigned_admin_id, $3),
             claimed_at = COALESCE(claimed_at, NOW()),
             first_resolved_at = CASE WHEN $1 IN ('resolved', 'closed') THEN COALESCE(first_resolved_at, NOW()) ELSE first_resolved_at END,
             resolved_at = CASE WHEN $1 IN ('resolved', 'closed') THEN COALESCE(resolved_at, NOW()) ELSE resolved_at END,
             version = COALESCE(version, 1) + 1,
             updated_at = NOW()
         WHERE id = $4`,
        [desiredStatus, slaPausedAt, admin.id, ticketId],
    );

    if (desiredStatus !== curStatus) {
        await db.query(
            `INSERT INTO orbix_support.ticket_transitions
                (ticket_id, actor_type, actor_id, from_status, to_status, reason)
             VALUES ($1, 'admin', $2, $3, $4, 'Public support reply')`,
            [ticketId, admin.id, curStatus, desiredStatus],
        );
    }

    if (ticket.user_id) {
        await db.query(
            `INSERT INTO public.user_notifications
                (user_id, username, recipient_id, title, body, type, notification_type, metadata, is_read, is_user_initiated, delivery_status, created_at)
             VALUES ($1, $2, $1, $3, $4, 'help_ticket', 'ticket_reply_received', $5::jsonb, false, false, 'delivered', NOW())`,
            [
                ticket.user_id,
                ticket.username,
                `New response on ticket ${ticket.ticket_number}`,
                cleanMsg.slice(0, 140),
                JSON.stringify({ ticketId, ticketNumber: ticket.ticket_number, replyId: msgRes.rows[0].id }),
            ],
        ).catch(() => {});
    }

    if (input.notifyEmail && ticket.contact_email && !ticket.is_demo) {
        void dispatchEmail({
            to: ticket.contact_email,
            subject: `Orbix Support update on ${ticket.ticket_number}`,
            text: `Ticket ${ticket.ticket_number} (${ticket.subject}) has a new support response. Sign in to Orbix -> Help Center -> My Tickets to reply.`,
            html: `<p>Ticket <strong>${escapeCsvCell(ticket.ticket_number)}</strong> has a new support response. Sign in to Orbix and open Settings → Help Center → My Tickets to view and reply.</p>`,
            logContext: "Phase4 Support Public Reply",
        }).catch(() => {});
    }

    return {
        message: msgRes.rows[0],
        deduplicated: false,
        status: desiredStatus,
        version: Number(ticket.version ?? 1) + 1,
    };
}

export async function addSupportInternalNote(
    rawTicketId: string,
    adminId: string,
    noteText: string,
    db: PoolClient,
) {
    const ticketId = assertUuid(rawTicketId, "ticketId");
    const clean = noteText.trim();
    if (clean.length < 2 || clean.length > 5000) {
        throw new BusinessModuleError(400, "INVALID_NOTE", "Internal note must be between 2 and 5,000 characters.");
    }
    const exists = await db.query(`SELECT id FROM public.help_tickets WHERE id = $1 LIMIT 1`, [ticketId]);
    if (!exists.rows[0]) throw new BusinessModuleError(404, "TICKET_NOT_FOUND", "Support ticket not found.");

    const res = await db.query(
        `INSERT INTO orbix_support.ticket_internal_notes (ticket_id, admin_id, note)
         VALUES ($1, $2, $3)
         RETURNING id, ticket_id, admin_id, note, created_at`,
        [ticketId, adminId, clean],
    );
    return res.rows[0];
}

export async function correlateSupportWithInfrastructure(window: AnalyticsQueryWindow, db: PoolClient) {
    const [incidentsRes, ticketClustersRes, depRes, apiErrorsRes, paymentFailRes] = await Promise.all([
        db.query(`
            SELECT i.id, i.incident_ref, i.title, i.summary, i.affected_service, i.deployment_ref,
                   i.severity, i.status, i.correlation_signals, i.first_seen_at, i.resolved_at,
                   COUNT(t.id)::int AS linked_tickets
            FROM orbix_support.incidents i
            LEFT JOIN public.help_tickets t ON t.incident_id = i.id
            GROUP BY i.id
            ORDER BY i.first_seen_at DESC
            LIMIT 25
        `),
        db.query(`
            SELECT category,
                   COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS last_24h,
                   COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days' AND created_at < NOW() - INTERVAL '24 hours')::float8 / 6.0 AS baseline_daily
            FROM public.help_tickets
            GROUP BY category
            ORDER BY last_24h DESC
        `),
        db.query(`
            SELECT dependency_name, status, p95_latency_ms, error_rate, message, observed_at
            FROM orbix_analytics.dependency_health_snapshots
            WHERE observed_at BETWEEN $1 AND $2
            ORDER BY observed_at DESC
            LIMIT 20
        `).catch(() => ({ rows: [] })),
        db.query(`
            SELECT route_group,
                   SUM(total_requests)::int AS requests,
                   SUM(status_5xx)::int AS server_errors,
                   SUM(status_4xx)::int AS client_errors
            FROM orbix_analytics.api_latency_histograms
            WHERE bucket_start BETWEEN $1 AND $2
            GROUP BY route_group
            ORDER BY SUM(status_5xx) DESC
            LIMIT 10
        `).catch(() => ({ rows: [] })),
        db.query(`
            SELECT COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_payments,
                   COUNT(*) FILTER (WHERE reconciliation_status <> 'reconciled')::int AS unreconciled_payments
            FROM orbix_finance.financial_transactions
            WHERE created_at BETWEEN $1 AND $2
        `).catch(() => ({ rows: [{ failed_payments: 0, unreconciled_payments: 0 }] })),
    ]);

    return {
        incidents: incidentsRes.rows,
        categorySpikes: ticketClustersRes.rows.map((r) => {
            const base = Math.max(0.5, Number(r.baseline_daily ?? 0));
            const cur = Number(r.last_24h ?? 0);
            const ratio = Math.round((cur / base) * 100) / 100;
            return {
                category: r.category,
                last24hCount: cur,
                baselineDaily: Math.round(base * 100) / 100,
                spikeRatio: ratio,
                isSpike: cur >= 3 && ratio >= 1.8,
            };
        }),
        dependencySignals: depRes.rows,
        apiErrorSignals: apiErrorsRes.rows,
        paymentSignals: paymentFailRes.rows[0] ?? { failed_payments: 0, unreconciled_payments: 0 },
    };
}

export async function createOrUpdateIncident(
    adminId: string,
    input: {
        id?: string | undefined;
        title: string;
        summary?: string | undefined;
        affectedService: string;
        deploymentRef?: string | undefined;
        severity?: "low" | "medium" | "high" | "critical" | undefined;
        status?: "investigating" | "identified" | "monitoring" | "resolved" | undefined;
        ticketIds?: string[] | undefined;
    },
    db: PoolClient,
) {
    if (input.id) {
        const incidentId = assertUuid(input.id, "incidentId");
        const nextStatus = input.status ?? "investigating";
        const res = await db.query(
            `UPDATE orbix_support.incidents
             SET status = $1,
                 summary = COALESCE($2, summary),
                 resolved_at = CASE WHEN $1 = 'resolved' THEN COALESCE(resolved_at, NOW()) ELSE NULL END,
                 updated_at = NOW()
             WHERE id = $3
             RETURNING *`,
            [nextStatus, input.summary?.trim() || null, incidentId],
        );
        if (!res.rows[0]) throw new BusinessModuleError(404, "INCIDENT_NOT_FOUND", "Incident record not found.");
        return res.rows[0];
    }

    const title = input.title.trim();
    const service = input.affectedService.trim();
    if (title.length < 4 || service.length < 2) {
        throw new BusinessModuleError(400, "INVALID_INCIDENT", "Incident title and affected service are required.");
    }
    const incidentRef = `INC-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    const ins = await db.query(
        `INSERT INTO orbix_support.incidents
            (incident_ref, title, summary, affected_service, deployment_ref, severity, status, created_by_admin_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
            incidentRef,
            title,
            input.summary?.trim() || "",
            service,
            input.deploymentRef?.trim() || null,
            input.severity ?? "high",
            input.status ?? "investigating",
            adminId,
        ],
    );
    const incident = ins.rows[0];

    if (Array.isArray(input.ticketIds) && input.ticketIds.length > 0) {
        const validIds = input.ticketIds.map((id) => assertUuid(id, "ticketId"));
        await db.query(
            `UPDATE public.help_tickets
             SET incident_id = $1, updated_at = NOW()
             WHERE id = ANY($2::uuid[])`,
            [incident.id, validIds],
        );
    }

    return incident;
}

export async function listSupportSettings(db: PoolClient) {
    const [policiesRes, cannedRes, faqsRes] = await Promise.all([
        db.query(`SELECT * FROM orbix_support.sla_policies ORDER BY policy_version DESC, priority ASC`),
        db.query(`SELECT * FROM orbix_support.canned_responses ORDER BY usage_count DESC, title ASC`),
        db.query(`
            SELECT f.*, COALESCE(MAX(r.revision_number), 0)::int AS latest_revision
            FROM public.help_faqs f
            LEFT JOIN orbix_support.kb_article_revisions r ON r.faq_id = f.id
            GROUP BY f.id
            ORDER BY f.category ASC, f.order_index ASC, f.created_at DESC
        `),
    ]);
    return {
        slaPolicies: policiesRes.rows,
        cannedResponses: cannedRes.rows,
        kbArticles: faqsRes.rows,
    };
}

export async function upsertSlaPolicy(
    adminId: string,
    input: {
        priority: "low" | "normal" | "high" | "critical";
        category?: string | undefined;
        firstResponseMinutes: number;
        resolutionMinutes: number;
        clockMode: "elapsed" | "business_hours";
    },
    db: PoolClient,
) {
    if (input.firstResponseMinutes <= 0 || input.resolutionMinutes < input.firstResponseMinutes) {
        throw new BusinessModuleError(400, "INVALID_SLA_WINDOW", "Resolution minutes must exceed or equal first response minutes.");
    }
    const category = input.category?.trim() || "*";
    const version = `sla-${new Date().toISOString().slice(0, 10)}`;
    const res = await db.query(
        `INSERT INTO orbix_support.sla_policies
            (policy_version, priority, category, first_response_minutes, resolution_minutes, clock_mode, is_active, updated_by_admin_id)
         VALUES ($1, $2, $3, $4, $5, $6, true, $7)
         ON CONFLICT (policy_version, priority, category)
         DO UPDATE SET first_response_minutes = EXCLUDED.first_response_minutes,
                       resolution_minutes = EXCLUDED.resolution_minutes,
                       clock_mode = EXCLUDED.clock_mode,
                       is_active = true,
                       updated_by_admin_id = EXCLUDED.updated_by_admin_id,
                       updated_at = NOW()
         RETURNING *`,
        [version, input.priority, category, Math.round(input.firstResponseMinutes), Math.round(input.resolutionMinutes), input.clockMode, adminId],
    );
    return res.rows[0];
}

export async function upsertCannedResponse(
    adminId: string,
    input: { id?: string | undefined; slug: string; title: string; category: string; bodyTemplate: string; isActive?: boolean | undefined },
    db: PoolClient,
) {
    const cleanSlug = input.slug.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-");
    if (!cleanSlug || !input.title.trim() || !input.bodyTemplate.trim()) {
        throw new BusinessModuleError(400, "INVALID_CANNED_RESPONSE", "Slug, title and body template are required.");
    }
    const res = await db.query(
        `INSERT INTO orbix_support.canned_responses
            (slug, title, category, body_template, is_active, created_by_admin_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (slug) DO UPDATE SET
            title = EXCLUDED.title,
            category = EXCLUDED.category,
            body_template = EXCLUDED.body_template,
            is_active = EXCLUDED.is_active,
            updated_at = NOW()
         RETURNING *`,
        [cleanSlug, input.title.trim(), input.category.trim(), input.bodyTemplate.trim(), input.isActive ?? true, adminId],
    );
    return res.rows[0];
}

export async function upsertKnowledgeBaseArticle(
    adminId: string,
    input: {
        id?: string | undefined;
        slug: string;
        category: string;
        question: string;
        answer: string;
        isPublished?: boolean | undefined;
        tags?: string[] | undefined;
    },
    db: PoolClient,
) {
    const slug = input.slug.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-");
    if (!slug || !input.question.trim() || !input.answer.trim()) {
        throw new BusinessModuleError(400, "INVALID_KB_ARTICLE", "Slug, question and answer are required.");
    }

    const up = await db.query(
        `INSERT INTO public.help_faqs (slug, category, question, answer, is_published, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (slug) DO UPDATE SET
            category = EXCLUDED.category,
            question = EXCLUDED.question,
            answer = EXCLUDED.answer,
            is_published = EXCLUDED.is_published,
            updated_at = NOW()
         RETURNING *`,
        [slug, input.category.trim(), input.question.trim(), input.answer.trim(), input.isPublished ?? true],
    );
    const faq = up.rows[0];

    const revMax = await db.query<{ max_rev: number }>(
        `SELECT COALESCE(MAX(revision_number), 0)::int AS max_rev FROM orbix_support.kb_article_revisions WHERE faq_id = $1`,
        [faq.id],
    );
    const nextRev = Number(revMax.rows[0]?.max_rev ?? 0) + 1;
    await db.query(
        `INSERT INTO orbix_support.kb_article_revisions
            (faq_id, revision_number, title, body, tags, state, reviewed_by_admin_id, reviewed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [faq.id, nextRev, faq.question, faq.answer, input.tags ?? [], faq.is_published ? "published" : "archived", adminId],
    );

    return { ...faq, revisionNumber: nextRev };
}

export async function exportSupportTicketsCsv(db: PoolClient): Promise<string> {
    const res = await db.query(`
        SELECT ticket_number, source_account_type, category, priority, status, subject,
               assigned_admin_id, first_human_response_at, first_resolved_at,
               resolution_due_at, reopen_count, csat_score, created_at
        FROM public.help_tickets
        ORDER BY created_at DESC
        LIMIT 2500
    `);
    const headers = [
        "Ticket Number",
        "Account Type",
        "Category",
        "Priority",
        "Status",
        "Subject",
        "Assigned Admin ID",
        "First Response At",
        "First Resolved At",
        "Resolution Due At",
        "Reopen Count",
        "CSAT",
        "Created At",
    ];
    const lines = [headers.map(escapeCsvCell).join(",")];
    for (const r of res.rows) {
        lines.push(
            [
                r.ticket_number,
                r.source_account_type ?? "personal",
                r.category,
                r.priority,
                r.status,
                r.subject,
                r.assigned_admin_id ?? "",
                r.first_human_response_at ? new Date(r.first_human_response_at).toISOString() : "",
                r.first_resolved_at ? new Date(r.first_resolved_at).toISOString() : "",
                r.resolution_due_at ? new Date(r.resolution_due_at).toISOString() : "",
                r.reopen_count ?? 0,
                r.csat_score ?? "",
                new Date(r.created_at).toISOString(),
            ]
                .map(escapeCsvCell)
                .join(","),
        );
    }
    return lines.join("\r\n");
}
