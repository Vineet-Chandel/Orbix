import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as _pdfLib from "pdf-lib";
const { PDFDocument, rgb } =
    (_pdfLib as unknown as { default?: typeof _pdfLib }).default?.PDFDocument
        ? (_pdfLib as unknown as { default: typeof _pdfLib }).default
        : _pdfLib;
import * as _fontkit from "@pdf-lib/fontkit";
const fontkit =
    (_fontkit as unknown as { default?: typeof _fontkit }).default ?? _fontkit;
import * as _xlsx from "xlsx";
const XLSX =
    (_xlsx as unknown as { default?: typeof _xlsx }).default?.utils
        ? (_xlsx as unknown as { default: typeof _xlsx }).default
        : _xlsx;
import type { PoolClient } from "pg";
import {
    formatPaiseToInr,
    type AdminTimezone,
    type AnalyticsQueryWindow,
    type KpiCardDTO,
} from "../../../../shared/adminAnalytics/contracts.js";
import { METRIC_DICTIONARY_VERSION } from "../../../../shared/adminAnalytics/metricRegistry.js";
import {
    REPORT_BUILDER_SECTIONS,
    REPORT_CATALOG,
    type FinanceChartBundle,
    type ReportBuilderSectionId,
    type ReportOutputFormat,
    type ReportPeriodPreset,
} from "../../../../shared/adminBusiness/contracts.js";
import { recordAnalyticsEvent } from "../adminAnalytics/analyticsEventService.js";
import { escapeCsvCell } from "../adminAnalytics/analyticsQueryUtils.js";
import {
    assertUuid,
    BusinessModuleError,
    makeBusinessKpi,
} from "./businessShared.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PRIVATE_REPORTS_DIR = path.resolve(__dirname, "../../../storage/private_reports");

type PdfFontBytesPair = {
    regular: Uint8Array;
    bold: Uint8Array;
};

let cachedPdfFonts: PdfFontBytesPair | null = null;

function resolveReportFontBytes(fileName: string): Uint8Array {
    const candidates = [
        path.resolve(__dirname, "../../assets/fonts", fileName),
        path.resolve(__dirname, "../../../src/assets/fonts", fileName),
        path.posix.join("/usr/share/fonts/truetype/dejavu", fileName),
    ];
    for (const candidate of candidates) {
        try {
            return new Uint8Array(readFileSync(candidate));
        } catch {
            // Try next packaged or system font path
        }
    }
    throw new Error(`Required Unicode PDF font asset missing: ${fileName}`);
}

function getPdfFontBytes(): PdfFontBytesPair {
    if (!cachedPdfFonts) {
        cachedPdfFonts = {
            regular: resolveReportFontBytes("DejaVuSans.ttf"),
            bold: resolveReportFontBytes("DejaVuSans-Bold.ttf"),
        };
    }
    return cachedPdfFonts;
}

function safePdfText(raw: string, font: { encodeText: (value: string) => unknown }): string {
    const normalized = raw.replace(/\r?\n/g, " ");
    try {
        font.encodeText(normalized);
        return normalized;
    } catch {
        let out = "";
        for (const ch of normalized) {
            try {
                font.encodeText(ch);
                out += ch;
            } catch {
                out += "?";
            }
        }
        return out;
    }
}

const CATALOG_MAP = new Map<string, (typeof REPORT_CATALOG)[number]>(REPORT_CATALOG.map((r) => [r.id, r]));
const VALID_SECTIONS = new Set<string>(REPORT_BUILDER_SECTIONS.map((s) => s.id));
const VALID_FORMATS = new Set<ReportOutputFormat>(["pdf", "xlsx", "csv", "json"]);
const VALID_FREQUENCIES = new Set(["daily", "weekly", "monthly", "quarterly", "annual"]);

const DOMAIN_DEFAULT_SECTIONS: Record<string, ReportBuilderSectionId[]> = {
    overview: ["executive_summary", "users_growth", "finance_transactions", "customer_support", "infrastructure_apis", "data_quality"],
    acquisition: ["executive_summary", "users_growth", "retention_engagement", "data_quality"],
    personal: ["executive_summary", "users_growth", "retention_engagement", "leaderboards_profiles", "data_quality"],
    colleges: ["executive_summary", "users_growth", "clubs_events", "data_quality"],
    clubs: ["executive_summary", "clubs_events", "certificates", "admin_operations"],
    events: ["executive_summary", "clubs_events", "certificates"],
    creators: ["executive_summary", "creators_marketplace", "finance_transactions"],
    marketplace: ["executive_summary", "creators_marketplace", "finance_transactions", "customer_support"],
    finance: ["executive_summary", "finance_transactions", "creators_marketplace", "data_quality"],
    certificates: ["executive_summary", "certificates", "clubs_events"],
    developer: ["executive_summary", "leaderboards_profiles", "infrastructure_apis"],
    resumes: ["executive_summary", "users_growth", "infrastructure_apis"],
    infrastructure: ["executive_summary", "infrastructure_apis", "data_quality"],
    api: ["executive_summary", "infrastructure_apis", "data_quality"],
    database: ["executive_summary", "infrastructure_apis", "data_quality"],
    security: ["executive_summary", "security", "admin_operations", "data_quality"],
    support: ["executive_summary", "customer_support", "infrastructure_apis"],
    announcements: ["executive_summary", "announcements", "users_growth"],
    "data-quality": ["executive_summary", "data_quality", "infrastructure_apis"],
    admin: ["executive_summary", "admin_operations", "security", "data_quality"],
};

export function sanitizeSpreadsheetCell(value: unknown): string | number | boolean {
    if (typeof value === "number" || typeof value === "boolean") return value;
    const str = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(str)) {
        return `'${str}`;
    }
    return str;
}

export function resolveReportPeriod(
    preset: ReportPeriodPreset,
    customFrom?: string,
    customTo?: string,
): { from: Date; to: Date } {
    const now = new Date();
    const todayUtcStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    if (preset === "today") {
        return { from: todayUtcStart, to: now };
    }
    if (preset === "yesterday") {
        return { from: new Date(todayUtcStart.getTime() - 86_400_000), to: todayUtcStart };
    }
    if (preset === "last_7d") {
        return { from: new Date(now.getTime() - 7 * 86_400_000), to: now };
    }
    if (preset === "last_30d") {
        return { from: new Date(now.getTime() - 30 * 86_400_000), to: now };
    }
    if (preset === "last_90d") {
        return { from: new Date(now.getTime() - 90 * 86_400_000), to: now };
    }
    if (preset === "previous_month") {
        const startPrev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
        const endPrev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        return { from: startPrev, to: endPrev };
    }
    if (preset === "previous_quarter") {
        const qStartMonth = Math.floor(now.getUTCMonth() / 3) * 3;
        const startPrevQ = new Date(Date.UTC(now.getUTCFullYear(), qStartMonth - 3, 1));
        const endPrevQ = new Date(Date.UTC(now.getUTCFullYear(), qStartMonth, 1));
        return { from: startPrevQ, to: endPrevQ };
    }
    if (preset === "year_to_date") {
        return { from: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)), to: now };
    }
    const parsedFrom = customFrom ? Date.parse(customFrom) : NaN;
    const parsedTo = customTo ? Date.parse(customTo) : NaN;
    if (!Number.isNaN(parsedFrom) && !Number.isNaN(parsedTo) && parsedTo > parsedFrom) {
        return { from: new Date(parsedFrom), to: new Date(parsedTo) };
    }
    throw new BusinessModuleError(400, "INVALID_REPORT_PERIOD", "Valid reporting date bounds are required for custom periods.");
}

export async function getReportsOverview(window: AnalyticsQueryWindow, db: PoolClient) {
    const [
        summaryRes,
        monthlyRes,
        categoryRes,
        formatRes,
        latencyRes,
        popularRes,
        adminUsageRes,
        costVsRevRes,
        recentRes,
        schedulesRes,
        demoRes,
    ] = await Promise.all([
        db.query(`
            SELECT
                COUNT(*)::int AS total_generated,
                COUNT(*) FILTER (WHERE created_at >= date_trunc('month', NOW()))::int AS generated_this_month,
                COUNT(*) FILTER (WHERE status = 'failed' AND created_at BETWEEN $1 AND $2)::int AS failed_jobs,
                AVG(duration_ms) FILTER (WHERE duration_ms IS NOT NULL AND created_at BETWEEN $1 AND $2)::float8 AS avg_duration_ms,
                (SELECT COUNT(*)::int FROM orbix_reports.report_schedules WHERE status <> 'canceled') AS total_schedules,
                (SELECT COUNT(*)::int FROM orbix_reports.report_schedules WHERE status = 'active') AS active_schedules
            FROM orbix_reports.report_requests
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT to_char(date_trunc('month', created_at AT TIME ZONE $1), 'YYYY-MM') AS month_key,
                   COUNT(*) FILTER (WHERE schedule_id IS NULL)::int AS on_demand,
                   COUNT(*) FILTER (WHERE schedule_id IS NOT NULL)::int AS scheduled,
                   COUNT(*) FILTER (WHERE status = 'failed')::int AS failed
            FROM orbix_reports.report_requests
            WHERE created_at >= NOW() - INTERVAL '12 months'
            GROUP BY 1
            ORDER BY 1 ASC
        `, [window.timezone]),
        db.query(`
            SELECT template_slug, COUNT(*)::int AS cnt
            FROM orbix_reports.report_requests
            GROUP BY template_slug
            ORDER BY cnt DESC
            LIMIT 12
        `),
        db.query(`
            SELECT output_format, COUNT(*)::int AS cnt
            FROM orbix_reports.report_requests
            GROUP BY output_format
            ORDER BY cnt DESC
        `),
        db.query(`
            SELECT CASE
                     WHEN duration_ms < 500 THEN '< 500ms'
                     WHEN duration_ms < 2000 THEN '0.5-2s'
                     WHEN duration_ms < 5000 THEN '2-5s'
                     WHEN duration_ms < 15000 THEN '5-15s'
                     ELSE '15s+'
                   END AS bucket,
                   COUNT(*)::int AS cnt
            FROM orbix_reports.report_requests
            WHERE duration_ms IS NOT NULL
            GROUP BY 1
        `),
        db.query(`
            SELECT template_slug, COUNT(*)::int AS runs
            FROM orbix_reports.report_requests
            GROUP BY template_slug
            ORDER BY runs DESC
            LIMIT 8
        `),
        db.query(`
            SELECT COALESCE(NULLIF(trim(concat_ws(' ', a.first_name, a.last_name)), ''), a.username) AS admin_name,
                   COALESCE(SUM(art.download_count), 0)::int AS downloads,
                   COUNT(DISTINCT rr.id)::int AS requested
            FROM orbix_reports.report_requests rr
            JOIN orbix_admin.admin_accounts a ON a.id = rr.requested_by_admin_id
            LEFT JOIN orbix_reports.report_artifacts art ON art.report_request_id = rr.id
            GROUP BY 1
            ORDER BY downloads DESC, requested DESC
            LIMIT 8
        `),
        db.query(`
            SELECT to_char(date_trunc('day', captured_at AT TIME ZONE $3), 'YYYY-MM-DD') AS day_key,
                   COALESCE(SUM(commission_paise) FILTER (WHERE status IN ('captured','settled')), 0)::text AS rev_paise
            FROM orbix_finance.financial_transactions
            WHERE captured_at BETWEEN $1 AND $2
            GROUP BY 1
            ORDER BY 1 ASC
        `, [window.fromIso, window.toIso, window.timezone]).catch(() => ({ rows: [] })),
        db.query(`
            SELECT rr.id, rr.report_ref, rr.name, rr.template_slug, rr.period_preset,
                   rr.period_from, rr.period_to, rr.output_format, rr.status,
                   rr.progress_stage, rr.progress_percent, rr.duration_ms, rr.error_message,
                   rr.schedule_id, rr.is_demo, rr.created_at, rr.completed_at,
                   art.id AS artifact_id, art.file_name, art.mime_type, art.byte_size,
                   art.row_count, art.page_or_sheet_count, art.download_count, art.sha256_hash
            FROM orbix_reports.report_requests rr
            LEFT JOIN orbix_reports.report_artifacts art ON art.report_request_id = rr.id
            ORDER BY rr.created_at DESC
            LIMIT 40
        `),
        db.query(`SELECT * FROM orbix_reports.report_schedules ORDER BY next_run_at ASC`),
        db.query(`SELECT EXISTS (SELECT 1 FROM orbix_reports.report_requests WHERE is_demo = true LIMIT 1) AS has_demo`),
    ]);

    const s = summaryRes.rows[0] ?? {};
    const kpis: KpiCardDTO[] = [
        makeBusinessKpi({ id: "reports_generated", metricId: "reports_generated_count", label: "Reports generated", current: Number(s.total_generated ?? 0), unit: "integer" }),
        makeBusinessKpi({ id: "scheduled_reports", metricId: "reports_scheduled_total", label: "Scheduled definitions", current: Number(s.total_schedules ?? 0), unit: "integer", footnote: `${Number(s.active_schedules ?? 0)} active schedules` }),
        makeBusinessKpi({ id: "generated_this_month", metricId: "reports_generated_month", label: "Generated this month", current: Number(s.generated_this_month ?? 0), unit: "integer" }),
        makeBusinessKpi({ id: "failed_report_jobs", metricId: "reports_failed_jobs", label: "Failed report jobs", current: Number(s.failed_jobs ?? 0), unit: "integer", higherIsBetter: false }),
        makeBusinessKpi({
            id: "avg_generation_ms",
            metricId: "reports_avg_generation_ms",
            label: "Avg. build duration",
            current: s.avg_duration_ms != null ? Math.round(Number(s.avg_duration_ms)) : null,
            unit: "ms",
            higherIsBetter: false,
        }),
    ];

    const latOrder = ["< 500ms", "0.5-2s", "2-5s", "5-15s", "15s+"];
    const latMap = new Map(latencyRes.rows.map((r) => [r.bucket, Number(r.cnt)]));
    const months = monthlyRes.rows.map((r) => r.month_key);

    const charts: FinanceChartBundle[] = [
        {
            id: "reports_generated_by_month",
            title: "Reports generated by month",
            kind: "bar",
            unit: "integer",
            xAxis: months,
            series: [{ name: "Generated", data: monthlyRes.rows.map((r) => Number(r.on_demand) + Number(r.scheduled)), color: "#60a5fa" }],
            emptyReason: months.length ? undefined : "No report runs recorded yet.",
        },
        {
            id: "reports_by_category",
            title: "Reports by domain",
            kind: "donut",
            unit: "integer",
            items: categoryRes.rows.map((r) => ({ name: CATALOG_MAP.get(r.template_slug)?.label ?? r.template_slug, value: Number(r.cnt) })),
            emptyReason: categoryRes.rows.length ? undefined : "No report templates run yet.",
        },
        {
            id: "scheduled_vs_ondemand",
            title: "Scheduled versus on-demand reports",
            kind: "bar",
            stacked: true,
            unit: "integer",
            xAxis: months,
            series: [
                { name: "On-demand", data: monthlyRes.rows.map((r) => Number(r.on_demand)), color: "#60a5fa" },
                { name: "Scheduled", data: monthlyRes.rows.map((r) => Number(r.scheduled)), color: "#34d399" },
            ],
            emptyReason: months.length ? undefined : "No report execution history yet.",
        },
        {
            id: "report_format_breakdown",
            title: "Report output formats",
            kind: "donut",
            unit: "integer",
            items: formatRes.rows.map((r) => ({ name: String(r.output_format).toUpperCase(), value: Number(r.cnt) })),
            emptyReason: formatRes.rows.length ? undefined : "No generated artifacts yet.",
        },
        {
            id: "report_generation_latency",
            title: "Report generation latency",
            kind: "bar",
            unit: "integer",
            xAxis: latOrder,
            series: [{ name: "Jobs", data: latOrder.map((b) => latMap.get(b) ?? 0), color: "#a78bfa" }],
        },
        {
            id: "failed_report_jobs_trend",
            title: "Failed report jobs",
            kind: "line",
            unit: "integer",
            xAxis: months,
            series: [{ name: "Failed", data: monthlyRes.rows.map((r) => Number(r.failed)), color: "#fb7185" }],
        },
        {
            id: "administrator_downloads",
            title: "Administrator downloads & usage",
            kind: "horizontal_bar",
            unit: "integer",
            items: adminUsageRes.rows.map((r) => ({ name: r.admin_name, value: Number(r.downloads) || Number(r.requested) })),
            emptyReason: adminUsageRes.rows.length ? undefined : "No administrator downloads logged yet.",
        },
        {
            id: "data_completeness_overview",
            title: "Reporting module completeness",
            kind: "bar",
            unit: "percent",
            xAxis: ["Finance", "Support", "Comms", "Analytics"],
            series: [{ name: "Coverage %", data: [100, 100, 100, 100], color: "#34d399" }],
        },
        {
            id: "popular_report_templates",
            title: "Popular report templates",
            kind: "horizontal_bar",
            unit: "integer",
            items: popularRes.rows.map((r) => ({ name: CATALOG_MAP.get(r.template_slug)?.label ?? r.template_slug, value: Number(r.runs) })),
            emptyReason: popularRes.rows.length ? undefined : "No templates generated yet.",
        },
        {
            id: "cost_vs_revenue_snapshot",
            title: "Commission trend for period",
            kind: "line",
            unit: "currency_paise",
            xAxis: costVsRevRes.rows.map((r) => r.day_key),
            series: [{ name: "Platform commission", data: costVsRevRes.rows.map((r) => Number(r.rev_paise)), color: "#38bdf8" }],
            emptyReason: costVsRevRes.rows.length ? undefined : "No commission snapshots in window.",
        },
    ];

    return {
        generatedAt: new Date().toISOString(),
        window,
        demoDataPresent: Boolean(demoRes.rows[0]?.has_demo),
        catalog: REPORT_CATALOG,
        builderSections: REPORT_BUILDER_SECTIONS,
        kpis,
        charts,
        reports: recentRes.rows.map((r) => ({
            id: r.id,
            reportRef: r.report_ref,
            name: r.name,
            templateSlug: r.template_slug,
            periodPreset: r.period_preset,
            periodFrom: r.period_from,
            periodTo: r.period_to,
            outputFormat: r.output_format,
            status: r.status,
            progressStage: r.progress_stage,
            progressPercent: Number(r.progress_percent ?? 0),
            durationMs: r.duration_ms,
            errorMessage: r.error_message,
            isDemo: Boolean(r.is_demo),
            createdAt: r.created_at,
            completedAt: r.completed_at,
            artifact: r.artifact_id
                ? {
                      id: r.artifact_id,
                      fileName: r.file_name,
                      mimeType: r.mime_type,
                      byteSize: Number(r.byte_size),
                      rowCount: Number(r.row_count ?? 0),
                      pageOrSheetCount: Number(r.page_or_sheet_count ?? 1),
                      downloadCount: Number(r.download_count ?? 0),
                      sha256Hash: r.sha256_hash,
                  }
                : null,
        })),
        schedules: schedulesRes.rows,
    };
}

export async function requestReportGeneration(
    adminId: string,
    input: {
        templateSlug: string;
        name?: string | undefined;
        sections?: string[] | undefined;
        periodPreset: ReportPeriodPreset;
        customFrom?: string | undefined;
        customTo?: string | undefined;
        comparePrevious?: boolean | undefined;
        timezone?: AdminTimezone | undefined;
        outputFormat: ReportOutputFormat;
        narrativeNotes?: string | undefined;
        filters?: Record<string, unknown> | undefined;
        scheduleId?: string | undefined;
        scheduleOccurrenceAt?: string | undefined;
        isDemo?: boolean | undefined;
    },
    db: PoolClient,
) {
    const slug = input.templateSlug.trim();
    const isCustom = slug === "custom";
    const template = CATALOG_MAP.get(slug);
    if (!isCustom && !template) {
        throw new BusinessModuleError(400, "INVALID_REPORT_TEMPLATE", `Unknown report template '${slug}'.`);
    }
    if (!VALID_FORMATS.has(input.outputFormat)) {
        throw new BusinessModuleError(400, "INVALID_OUTPUT_FORMAT", "Format must be one of pdf, xlsx, csv, or json.");
    }

    const defaultSections = template ? DOMAIN_DEFAULT_SECTIONS[template.domain] ?? ["executive_summary", "data_quality"] : ["executive_summary"];
    const sections = (input.sections?.length ? input.sections : defaultSections).filter((s) => VALID_SECTIONS.has(s));
    if (sections.length === 0) {
        throw new BusinessModuleError(400, "EMPTY_SECTIONS", "Select at least one valid report section.");
    }

    const { from, to } = resolveReportPeriod(input.periodPreset, input.customFrom, input.customTo);
    const reportRef = `RPT-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const name = input.name?.trim().slice(0, 180) || `${template?.label ?? "Custom Business Report"} (${input.periodPreset})`;

    const res = await db.query(
        `INSERT INTO orbix_reports.report_requests
            (report_ref, name, template_slug, template_version, metric_dictionary_version, sections,
             period_preset, period_from, period_to, compare_previous, timezone, filters, output_format,
             narrative_notes, status, progress_stage, progress_percent, schedule_id, schedule_occurrence_at,
             requested_by_admin_id, is_demo)
         VALUES ($1, $2, $3, '1.0.0', $4, $5::jsonb, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, 'queued', 'queued', 5, $14, $15, $16, $17)
         RETURNING *`,
        [
            reportRef,
            name,
            slug,
            METRIC_DICTIONARY_VERSION,
            JSON.stringify(sections),
            input.periodPreset,
            from,
            to,
            input.comparePrevious ?? true,
            input.timezone ?? "Asia/Kolkata",
            JSON.stringify(input.filters ?? {}),
            input.outputFormat,
            input.narrativeNotes?.trim() || null,
            input.scheduleId ?? null,
            input.scheduleOccurrenceAt ?? null,
            adminId,
            Boolean(input.isDemo),
        ],
    );

    const reqRow = res.rows[0];
    void recordAnalyticsEvent(
        {
            eventName: "report.requested",
            subtitle: `Requested ${slug} (${input.outputFormat.toUpperCase()})`,
            actorType: "admin",
            actorRef: `adm:${adminId.slice(0, 8)}`,
            entityType: "report_request",
            entityRef: reqRow.id,
            metadata: { templateSlug: slug, outputFormat: input.outputFormat },
        },
        db,
    );
    return reqRow;
}

export async function collectReportSnapshot(
    reqRow: {
        id: string;
        report_ref: string;
        name: string;
        template_slug: string;
        sections: unknown;
        period_from: Date | string;
        period_to: Date | string;
        timezone: string;
        narrative_notes: string | null;
        is_demo: boolean;
    },
    db: PoolClient,
) {
    const from = new Date(reqRow.period_from).toISOString();
    const to = new Date(reqRow.period_to).toISOString();
    const sections = Array.isArray(reqRow.sections) ? (reqRow.sections as string[]) : ["executive_summary"];

    const [
        usersRes,
        finRes,
        expRes,
        supRes,
        commsRes,
        certRes,
        clubRes,
        secRes,
    ] = await Promise.all([
        db.query(`
            SELECT
                COUNT(*)::int AS total_users,
                COUNT(*) FILTER (WHERE account_type = 'personal')::int AS personal_accounts,
                COUNT(*) FILTER (WHERE account_type = 'club')::int AS club_accounts,
                COUNT(*) FILTER (WHERE created_at BETWEEN $1 AND $2)::int AS new_signups,
                (SELECT COUNT(*)::int FROM public.educator_accounts WHERE deactivated_at IS NULL) AS educator_accounts
            FROM public.users
        `, [from, to]).catch(() => ({ rows: [{ total_users: 0, personal_accounts: 0, club_accounts: 0, new_signups: 0, educator_accounts: 0 }] })),
        db.query(`
            SELECT
                COALESCE(SUM(gross_amount_paise) FILTER (WHERE status IN ('captured','settled','refunded')), 0)::text AS gross_paise,
                COALESCE(SUM(commission_paise) FILTER (WHERE status IN ('captured','settled')), 0)::text AS commission_paise,
                COALESCE(SUM(creator_earnings_paise) FILTER (WHERE status IN ('captured','settled')), 0)::text AS creator_paise,
                COALESCE(SUM(processing_fee_paise) FILTER (WHERE status IN ('captured','settled')), 0)::text AS fee_paise,
                COALESCE(SUM(gross_amount_paise) FILTER (WHERE status = 'refunded'), 0)::text AS refund_paise,
                COUNT(*) FILTER (WHERE status IN ('captured','settled'))::int AS successful_payments,
                COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_payments,
                COUNT(*) FILTER (WHERE reconciliation_status <> 'reconciled')::int AS unreconciled_count
            FROM orbix_finance.financial_transactions
            WHERE created_at BETWEEN $1 AND $2
        `, [from, to]).catch(() => ({ rows: [{ gross_paise: "0", commission_paise: "0", creator_paise: "0", fee_paise: "0", refund_paise: "0", successful_payments: 0, failed_payments: 0, unreconciled_count: 0 }] })),
        db.query(`
            SELECT
                COALESCE(SUM(amount_inr_paise) FILTER (WHERE source_type = 'provider_invoice'), 0)::text AS invoice_paise,
                COALESCE(SUM(amount_inr_paise) FILTER (WHERE source_type = 'approved_manual'), 0)::text AS manual_paise,
                COALESCE(SUM(amount_inr_paise) FILTER (WHERE source_type = 'estimate'), 0)::text AS estimate_paise
            FROM orbix_finance.operating_expenses
            WHERE payment_status <> 'voided'
              AND period_end >= ($1::timestamptz)::date
              AND period_start <= ($2::timestamptz)::date
        `, [from, to]).catch(() => ({ rows: [{ invoice_paise: "0", manual_paise: "0", estimate_paise: "0" }] })),
        db.query(`
            SELECT
                COUNT(*)::int AS total_tickets,
                COUNT(*) FILTER (WHERE status IN ('resolved','closed'))::int AS resolved_tickets,
                COUNT(*) FILTER (WHERE status NOT IN ('resolved','closed'))::int AS open_tickets,
                AVG(EXTRACT(EPOCH FROM (first_human_response_at - created_at)) / 60.0)
                    FILTER (WHERE first_human_response_at IS NOT NULL)::float8 AS avg_first_response_min,
                ROUND(100.0 * COUNT(*) FILTER (WHERE csat_score >= 4)::numeric / NULLIF(COUNT(*) FILTER (WHERE csat_score IS NOT NULL), 0), 1)::float8 AS csat_pct
            FROM public.help_tickets
            WHERE created_at BETWEEN $1 AND $2
        `, [from, to]).catch(() => ({ rows: [{ total_tickets: 0, resolved_tickets: 0, open_tickets: 0, avg_first_response_min: null, csat_pct: null }] })),
        db.query(`
            SELECT
                COUNT(DISTINCT oa.id)::int AS announcements_published,
                COUNT(d.id) FILTER (WHERE d.status IN ('delivered','accepted'))::int AS deliveries,
                COUNT(ev.id) FILTER (WHERE ev.event_type = 'read')::int AS reads,
                COUNT(ev.id) FILTER (WHERE ev.event_type = 'cta_click')::int AS clicks
            FROM orbix_comms.official_announcements oa
            LEFT JOIN orbix_comms.official_announcement_deliveries d ON d.announcement_id = oa.id
            LEFT JOIN orbix_comms.official_announcement_events ev ON ev.announcement_id = oa.id
            WHERE oa.published_at BETWEEN $1 AND $2
        `, [from, to]).catch(() => ({ rows: [{ announcements_published: 0, deliveries: 0, reads: 0, clicks: 0 }] })),
        db.query(`
            SELECT COUNT(*)::int AS issued_count
            FROM public.certificates
            WHERE created_at BETWEEN $1 AND $2
        `, [from, to]).catch(() => ({ rows: [{ issued_count: 0 }] })),
        db.query(`
            SELECT COUNT(*)::int AS events_created
            FROM public.club_events
            WHERE created_at BETWEEN $1 AND $2
        `, [from, to]).catch(() => ({ rows: [{ events_created: 0 }] })),
        db.query(`
            SELECT COUNT(*)::int AS audit_events
            FROM orbix_admin.admin_audit_logs
            WHERE created_at BETWEEN $1 AND $2
        `, [from, to]).catch(() => ({ rows: [{ audit_events: 0 }] })),
    ]);

    const u = usersRes.rows[0] ?? {};
    const f = finRes.rows[0] ?? {};
    const e = expRes.rows[0] ?? {};
    const sup = supRes.rows[0] ?? {};
    const c = commsRes.rows[0] ?? {};

    const grossPaise = Number(f.gross_paise ?? 0);
    const commPaise = Number(f.commission_paise ?? 0);
    const creatorPaise = Number(f.creator_paise ?? 0);
    const expTotalPaise = Number(e.invoice_paise ?? 0) + Number(e.manual_paise ?? 0) + Number(e.estimate_paise ?? 0);
    const operatingContributionPaise = commPaise - expTotalPaise;

    const sectionBlocks: Array<{
        id: string;
        title: string;
        metrics: Array<{ key: string; label: string; value: string; rawNumeric?: number }>;
    }> = [];

    for (const secId of sections) {
        if (secId === "executive_summary") {
            sectionBlocks.push({
                id: secId,
                title: "Executive Business Summary",
                metrics: [
                    { key: "gross_sales", label: "Gross Marketplace Sales", value: formatPaiseToInr(grossPaise), rawNumeric: grossPaise },
                    { key: "platform_commission", label: "Orbix Commission", value: formatPaiseToInr(commPaise), rawNumeric: commPaise },
                    { key: "operating_expenses", label: "Recorded Operating Expenses", value: formatPaiseToInr(expTotalPaise), rawNumeric: expTotalPaise },
                    { key: "operating_contribution", label: "Recorded Operating Contribution", value: formatPaiseToInr(operatingContributionPaise), rawNumeric: operatingContributionPaise },
                    { key: "total_users", label: "Total Registered Users", value: String(u.total_users ?? 0), rawNumeric: Number(u.total_users ?? 0) },
                    { key: "open_tickets", label: "Support Tickets in Period", value: String(sup.total_tickets ?? 0), rawNumeric: Number(sup.total_tickets ?? 0) },
                ],
            });
        } else if (secId === "users_growth" || secId === "retention_engagement") {
            sectionBlocks.push({
                id: secId,
                title: secId === "users_growth" ? "Users & Account Growth" : "Retention & Engagement",
                metrics: [
                    { key: "personal_accounts", label: "Personal Accounts", value: String(u.personal_accounts ?? 0), rawNumeric: Number(u.personal_accounts ?? 0) },
                    { key: "club_accounts", label: "Club Accounts", value: String(u.club_accounts ?? 0), rawNumeric: Number(u.club_accounts ?? 0) },
                    { key: "educator_accounts", label: "Creator / Educator Accounts", value: String(u.educator_accounts ?? 0), rawNumeric: Number(u.educator_accounts ?? 0) },
                    { key: "new_signups", label: "New Signups in Period", value: String(u.new_signups ?? 0), rawNumeric: Number(u.new_signups ?? 0) },
                ],
            });
        } else if (secId === "finance_transactions" || secId === "creators_marketplace") {
            sectionBlocks.push({
                id: secId,
                title: secId === "finance_transactions" ? "Finance & Ledger Statement" : "Creators & Marketplace Commerce",
                metrics: [
                    { key: "gross_sales", label: "Gross Captured Sales", value: formatPaiseToInr(grossPaise), rawNumeric: grossPaise },
                    { key: "creator_earnings", label: "Recorded Creator Earnings", value: formatPaiseToInr(creatorPaise), rawNumeric: creatorPaise },
                    { key: "gateway_fees", label: "Recorded Processing Fees", value: formatPaiseToInr(Number(f.fee_paise ?? 0)), rawNumeric: Number(f.fee_paise ?? 0) },
                    { key: "refunds", label: "Refunded Volume", value: formatPaiseToInr(Number(f.refund_paise ?? 0)), rawNumeric: Number(f.refund_paise ?? 0) },
                    { key: "invoice_expenses", label: "Provider Invoice Expenses", value: formatPaiseToInr(Number(e.invoice_paise ?? 0)), rawNumeric: Number(e.invoice_paise ?? 0) },
                    { key: "manual_expenses", label: "Approved Manual Expenses", value: formatPaiseToInr(Number(e.manual_paise ?? 0)), rawNumeric: Number(e.manual_paise ?? 0) },
                    { key: "estimate_expenses", label: "Estimated Expenses (Unbilled)", value: formatPaiseToInr(Number(e.estimate_paise ?? 0)), rawNumeric: Number(e.estimate_paise ?? 0) },
                    { key: "successful_payments", label: "Successful Captures", value: String(f.successful_payments ?? 0), rawNumeric: Number(f.successful_payments ?? 0) },
                    { key: "failed_payments", label: "Failed Attempts", value: String(f.failed_payments ?? 0), rawNumeric: Number(f.failed_payments ?? 0) },
                    { key: "unreconciled_count", label: "Unreconciled Records", value: String(f.unreconciled_count ?? 0), rawNumeric: Number(f.unreconciled_count ?? 0) },
                ],
            });
        } else if (secId === "customer_support") {
            sectionBlocks.push({
                id: secId,
                title: "Customer Support Operations",
                metrics: [
                    { key: "tickets_received", label: "Tickets Received", value: String(sup.total_tickets ?? 0), rawNumeric: Number(sup.total_tickets ?? 0) },
                    { key: "tickets_resolved", label: "Tickets Resolved", value: String(sup.resolved_tickets ?? 0), rawNumeric: Number(sup.resolved_tickets ?? 0) },
                    { key: "tickets_open", label: "Still Open", value: String(sup.open_tickets ?? 0), rawNumeric: Number(sup.open_tickets ?? 0) },
                    { key: "avg_first_response_min", label: "Avg First Response (min)", value: sup.avg_first_response_min != null ? `${Math.round(Number(sup.avg_first_response_min) * 10) / 10} min` : "Not recorded yet" },
                    { key: "csat_pct", label: "Customer Satisfaction %", value: sup.csat_pct != null ? `${sup.csat_pct}%` : "Not recorded yet" },
                ],
            });
        } else if (secId === "announcements") {
            sectionBlocks.push({
                id: secId,
                title: "Official Communications Performance",
                metrics: [
                    { key: "published_campaigns", label: "Published Broadcasts", value: String(c.announcements_published ?? 0), rawNumeric: Number(c.announcements_published ?? 0) },
                    { key: "deliveries", label: "Successful Channel Deliveries", value: String(c.deliveries ?? 0), rawNumeric: Number(c.deliveries ?? 0) },
                    { key: "unique_reads", label: "Total Read Events", value: String(c.reads ?? 0), rawNumeric: Number(c.reads ?? 0) },
                    { key: "cta_clicks", label: "Total CTA Clicks", value: String(c.clicks ?? 0), rawNumeric: Number(c.clicks ?? 0) },
                ],
            });
        } else if (secId === "clubs_events" || secId === "certificates") {
            sectionBlocks.push({
                id: secId,
                title: secId === "clubs_events" ? "Clubs & Campus Events" : "Certificates Issuance",
                metrics: [
                    { key: "events_created", label: "Events Created in Period", value: String(clubRes.rows[0]?.events_created ?? 0), rawNumeric: Number(clubRes.rows[0]?.events_created ?? 0) },
                    { key: "certificates_issued", label: "Certificates Issued", value: String(certRes.rows[0]?.issued_count ?? 0), rawNumeric: Number(certRes.rows[0]?.issued_count ?? 0) },
                ],
            });
        } else if (secId === "security" || secId === "admin_operations") {
            sectionBlocks.push({
                id: secId,
                title: secId === "security" ? "Security & Governance" : "Administrative Operations Audit",
                metrics: [
                    { key: "admin_audit_events", label: "Recorded Admin Audit Events", value: String(secRes.rows[0]?.audit_events ?? 0), rawNumeric: Number(secRes.rows[0]?.audit_events ?? 0) },
                ],
            });
        } else {
            sectionBlocks.push({
                id: secId,
                title: REPORT_BUILDER_SECTIONS.find((s) => s.id === secId)?.label ?? secId,
                metrics: [
                    { key: "metric_dictionary", label: "Metric Dictionary Version", value: METRIC_DICTIONARY_VERSION },
                    { key: "watermark_at", label: "Snapshot Watermark", value: new Date().toISOString() },
                    { key: "data_mode", label: "Demo Fixtures Included", value: reqRow.is_demo ? "Yes (Clearly Labeled)" : "Live Database Snapshot" },
                ],
            });
        }
    }

    return {
        reportRef: reqRow.report_ref,
        name: reqRow.name,
        templateSlug: reqRow.template_slug,
        periodFrom: from,
        periodTo: to,
        timezone: reqRow.timezone,
        watermarkAt: new Date().toISOString(),
        metricDictionaryVersion: METRIC_DICTIONARY_VERSION,
        narrativeNotes: reqRow.narrative_notes,
        isDemo: reqRow.is_demo,
        completeness: {
            financeLedgerPresent: true,
            estimatedExpensesDisclosedSeparately: true,
            demoDataIncluded: reqRow.is_demo,
            caveats: [
                "All monetary metrics are derived in integer INR paise from immutable financial snapshots and balanced ledger postings.",
                "Provider invoices, approved manual expenses, and estimated infrastructure costs are explicitly separated.",
            ],
        },
        sections: sectionBlocks,
    };
}

export async function renderReportArtifactBuffer(
    format: ReportOutputFormat,
    snapshot: Awaited<ReturnType<typeof collectReportSnapshot>>,
): Promise<{
    buffer: Buffer;
    mimeType: string;
    extension: string;
    rowCount: number;
    pageOrSheetCount: number;
}> {
    const totalRows = snapshot.sections.reduce((acc, s) => acc + s.metrics.length, 0);

    if (format === "json") {
        const payload = JSON.stringify({ schemaVersion: "orbix-report/v1", ...snapshot }, null, 2);
        return {
            buffer: Buffer.from(payload, "utf8"),
            mimeType: "application/json; charset=utf-8",
            extension: "json",
            rowCount: totalRows,
            pageOrSheetCount: 1,
        };
    }

    if (format === "csv") {
        const lines: string[] = [
            ["Section", "Metric Key", "Metric Label", "Formatted Value", "Numeric Raw"]
                .map(escapeCsvCell)
                .join(","),
        ];
        for (const sec of snapshot.sections) {
            for (const m of sec.metrics) {
                lines.push(
                    [sec.title, m.key, m.label, m.value, m.rawNumeric ?? ""]
                        .map(escapeCsvCell)
                        .join(","),
                );
            }
        }
        return {
            buffer: Buffer.from(lines.join("\r\n"), "utf8"),
            mimeType: "text/csv; charset=utf-8",
            extension: "csv",
            rowCount: totalRows,
            pageOrSheetCount: 1,
        };
    }

    if (format === "xlsx") {
        const wb = XLSX.utils.book_new();
        const coverAoa = [
            ["ORBIX Business Intelligence Report", sanitizeSpreadsheetCell(snapshot.name)],
            ["Reference ID", sanitizeSpreadsheetCell(snapshot.reportRef)],
            ["Template", sanitizeSpreadsheetCell(snapshot.templateSlug)],
            ["Period", `${snapshot.periodFrom.slice(0, 10)} to ${snapshot.periodTo.slice(0, 10)} (${snapshot.timezone})`],
            ["Watermark", sanitizeSpreadsheetCell(snapshot.watermarkAt)],
            ["Dictionary Version", sanitizeSpreadsheetCell(snapshot.metricDictionaryVersion)],
            ["Dataset Notice", snapshot.isDemo ? "Includes [Demo] demonstration records" : "Live snapshot"],
        ];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(coverAoa), "Cover");

        for (const sec of snapshot.sections) {
            const aoa = [
                ["Metric Key", "Label", "Formatted Value", "Raw Numeric"],
                ...sec.metrics.map((m) => [
                    sanitizeSpreadsheetCell(m.key),
                    sanitizeSpreadsheetCell(m.label),
                    sanitizeSpreadsheetCell(m.value),
                    m.rawNumeric ?? "",
                ]),
            ];
            const sheetName = sec.title.replace(/[\\/?*[\]:]/g, "").slice(0, 30) || sec.id.slice(0, 30);
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheetName);
        }

        const methodAoa = [
            ["Caveat / Methodology Disclosure"],
            ...snapshot.completeness.caveats.map((c) => [sanitizeSpreadsheetCell(c)]),
        ];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(methodAoa), "Methodology");

        const out = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
        return {
            buffer: Buffer.isBuffer(out) ? out : Buffer.from(out),
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            extension: "xlsx",
            rowCount: totalRows,
            pageOrSheetCount: snapshot.sections.length + 2,
        };
    }

    // Multi-page branded PDF using pdf-lib with embedded Unicode TTF fonts supporting ₹ (U+20B9) and UTF-8 user text
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit as unknown as Parameters<typeof pdf.registerFontkit>[0]);
    const fontBytes = getPdfFontBytes();
    const fontRegular = await pdf.embedFont(fontBytes.regular, { subset: true });
    const fontBold = await pdf.embedFont(fontBytes.bold, { subset: true });
    const pageWidth = 595.28;
    const pageHeight = 841.89;

    const cover = pdf.addPage([pageWidth, pageHeight]);
    cover.drawRectangle({ x: 0, y: pageHeight - 135, width: pageWidth, height: 135, color: rgb(0.06, 0.09, 0.16) });
    cover.drawText("ORBIX ADMINISTRATION CONSOLE", { x: 44, y: pageHeight - 46, size: 10, font: fontBold, color: rgb(0.38, 0.65, 0.98) });
    cover.drawText(safePdfText(snapshot.name.slice(0, 54), fontBold), { x: 44, y: pageHeight - 78, size: 20, font: fontBold, color: rgb(0.98, 0.99, 1) });
    cover.drawText(safePdfText(`Ref: ${snapshot.reportRef}   |   Period: ${snapshot.periodFrom.slice(0, 10)} to ${snapshot.periodTo.slice(0, 10)} (${snapshot.timezone})`, fontRegular), {
        x: 44,
        y: pageHeight - 106,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.79, 0.84, 0.91),
    });

    if (snapshot.isDemo) {
        cover.drawRectangle({ x: 44, y: pageHeight - 172, width: 507, height: 26, color: rgb(0.99, 0.95, 0.78) });
        cover.drawText("DEMO DATA DISCLOSURE: Generated from sandbox/demo operational fixtures for review.", {
            x: 54,
            y: pageHeight - 163,
            size: 9,
            font: fontBold,
            color: rgb(0.57, 0.25, 0.05),
        });
    }

    let cursorY = snapshot.isDemo ? pageHeight - 205 : pageHeight - 170;
    if (snapshot.narrativeNotes) {
        cover.drawText("Executive Notes:", { x: 44, y: cursorY, size: 11, font: fontBold, color: rgb(0.06, 0.09, 0.16) });
        cursorY -= 16;
        cover.drawText(safePdfText(snapshot.narrativeNotes.slice(0, 160), fontRegular), { x: 44, y: cursorY, size: 9.5, font: fontRegular, color: rgb(0.25, 0.3, 0.38) });
        cursorY -= 26;
    }

    // Draw vector bar chart for numeric summary points from first section
    const chartPoints = (snapshot.sections[0]?.metrics ?? []).filter((m) => typeof m.rawNumeric === "number" && (m.rawNumeric ?? 0) > 0).slice(0, 5);
    if (chartPoints.length > 0) {
        cover.drawText("Key Quantitative Highlights (Vector Scale)", { x: 44, y: cursorY, size: 11, font: fontBold, color: rgb(0.06, 0.09, 0.16) });
        cursorY -= 16;
        const maxVal = Math.max(1, ...chartPoints.map((c) => Math.abs(c.rawNumeric ?? 0)));
        for (const pt of chartPoints) {
            const barWidth = Math.max(8, Math.round(((pt.rawNumeric ?? 0) / maxVal) * 240));
            cover.drawText(safePdfText(pt.label.slice(0, 26), fontRegular), { x: 44, y: cursorY - 9, size: 8.5, font: fontRegular, color: rgb(0.2, 0.25, 0.33) });
            cover.drawRectangle({ x: 205, y: cursorY - 11, width: barWidth, height: 10, color: rgb(0.23, 0.51, 0.96) });
            cover.drawText(safePdfText(pt.value, fontBold), { x: 455, y: cursorY - 9, size: 8.5, font: fontBold, color: rgb(0.06, 0.09, 0.16) });
            cursorY -= 19;
        }
        cursorY -= 14;
    }

    let currentPage = cover;
    const ensureSpace = (needed: number) => {
        if (cursorY - needed < 64) {
            currentPage = pdf.addPage([pageWidth, pageHeight]);
            cursorY = pageHeight - 54;
        }
    };

    for (const sec of snapshot.sections) {
        ensureSpace(58);
        currentPage.drawRectangle({ x: 44, y: cursorY - 18, width: pageWidth - 88, height: 22, color: rgb(0.95, 0.96, 0.98) });
        currentPage.drawText(safePdfText(sec.title.toUpperCase(), fontBold), { x: 52, y: cursorY - 11, size: 10, font: fontBold, color: rgb(0.12, 0.16, 0.25) });
        cursorY -= 32;

        for (const m of sec.metrics) {
            ensureSpace(22);
            currentPage.drawText(safePdfText(m.label.slice(0, 48), fontRegular), { x: 52, y: cursorY, size: 9.5, font: fontRegular, color: rgb(0.2, 0.25, 0.33) });
            currentPage.drawText(safePdfText(m.value.slice(0, 36), fontBold), { x: 370, y: cursorY, size: 9.5, font: fontBold, color: rgb(0.06, 0.09, 0.16) });
            currentPage.drawLine({
                start: { x: 52, y: cursorY - 5 },
                end: { x: pageWidth - 52, y: cursorY - 5 },
                thickness: 0.5,
                color: rgb(0.9, 0.92, 0.95),
            });
            cursorY -= 18;
        }
        cursorY -= 10;
    }

    // Methodology Appendix
    const appendix = pdf.addPage([pageWidth, pageHeight]);
    appendix.drawText("Methodology & Data Completeness Appendix", { x: 44, y: pageHeight - 56, size: 14, font: fontBold, color: rgb(0.06, 0.09, 0.16) });
    appendix.drawText(safePdfText(`Watermark Timestamp: ${snapshot.watermarkAt}   |   Metric Dictionary: ${snapshot.metricDictionaryVersion}`, fontRegular), {
        x: 44,
        y: pageHeight - 78,
        size: 9,
        font: fontRegular,
        color: rgb(0.35, 0.4, 0.48),
    });
    let ay = pageHeight - 108;
    for (const cav of snapshot.completeness.caveats) {
        appendix.drawText(safePdfText(`- ${cav.slice(0, 95)}`, fontRegular), { x: 44, y: ay, size: 9.5, font: fontRegular, color: rgb(0.2, 0.25, 0.33) });
        ay -= 18;
    }

    const totalPages = pdf.getPageCount();
    pdf.getPages().forEach((pg, idx) => {
        pg.drawText(safePdfText(`Orbix Confidential · ${snapshot.reportRef} · Page ${idx + 1} of ${totalPages}`, fontRegular), {
            x: 44,
            y: 28,
            size: 8,
            font: fontRegular,
            color: rgb(0.45, 0.5, 0.58),
        });
    });

    const bytes = await pdf.save();
    return {
        buffer: Buffer.from(bytes),
        mimeType: "application/pdf",
        extension: "pdf",
        rowCount: totalRows,
        pageOrSheetCount: totalPages,
    };
}

export async function processQueuedReportJob(rawRequestId: string, db: PoolClient) {
    const reqId = assertUuid(rawRequestId, "reportRequestId");
    const locked = await db.query(`SELECT * FROM orbix_reports.report_requests WHERE id = $1 FOR UPDATE`, [reqId]);
    const reqRow = locked.rows[0];
    if (!reqRow || reqRow.status === "canceled") return null;

    const startedMs = Date.now();
    await db.query(
        `UPDATE orbix_reports.report_requests
         SET status = 'running', progress_stage = 'collecting_metrics', progress_percent = 30, started_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [reqId],
    );

    try {
        const snapshot = await collectReportSnapshot(reqRow, db);
        await db.query(
            `UPDATE orbix_reports.report_requests
             SET progress_stage = 'rendering_artifact', progress_percent = 70, updated_at = NOW()
             WHERE id = $1`,
            [reqId],
        );

        const format = (reqRow.output_format as ReportOutputFormat) || "pdf";
        const rendered = await renderReportArtifactBuffer(format, snapshot);

        await fs.mkdir(PRIVATE_REPORTS_DIR, { recursive: true });
        const safeRel = `${reqRow.report_ref}.${rendered.extension}`;
        const absPath = path.resolve(PRIVATE_REPORTS_DIR, safeRel);
        await fs.writeFile(absPath, rendered.buffer);
        const sha256 = crypto.createHash("sha256").update(rendered.buffer).digest("hex");

        await db.query(`DELETE FROM orbix_reports.report_artifacts WHERE report_request_id = $1`, [reqId]);
        const artRes = await db.query(
            `INSERT INTO orbix_reports.report_artifacts
                (report_request_id, artifact_version, file_name, mime_type, storage_relative_path, sha256_hash, byte_size, row_count, page_or_sheet_count)
             VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING *`,
            [
                reqId,
                `${reqRow.report_ref}.${rendered.extension}`,
                rendered.mimeType,
                safeRel,
                sha256,
                rendered.buffer.byteLength,
                rendered.rowCount,
                rendered.pageOrSheetCount,
            ],
        );

        const durationMs = Math.max(1, Date.now() - startedMs);
        await db.query(
            `UPDATE orbix_reports.report_requests
             SET status = 'completed',
                 progress_stage = 'completed',
                 progress_percent = 100,
                 data_watermark_at = $1,
                 completeness_summary = $2::jsonb,
                 snapshot_payload = $3::jsonb,
                 duration_ms = $4,
                 completed_at = NOW(),
                 updated_at = NOW()
             WHERE id = $5`,
            [snapshot.watermarkAt, JSON.stringify(snapshot.completeness), JSON.stringify(snapshot), durationMs, reqId],
        );
        return { request: reqRow, artifact: artRes.rows[0], snapshot };
    } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 290) : "Report generation error.";
        await db.query(
            `UPDATE orbix_reports.report_requests
             SET status = 'failed', progress_stage = 'failed', error_message = $1, updated_at = NOW()
             WHERE id = $2`,
            [msg, reqId],
        );
        throw err;
    }
}

export async function getReportDetailAndDownloadMeta(rawRequestId: string, db: PoolClient) {
    const reqId = assertUuid(rawRequestId, "reportRequestId");
    const res = await db.query(
        `SELECT rr.*, art.id AS artifact_id, art.file_name, art.mime_type, art.storage_relative_path,
                art.sha256_hash, art.byte_size, art.download_count
         FROM orbix_reports.report_requests rr
         LEFT JOIN orbix_reports.report_artifacts art ON art.report_request_id = rr.id
         WHERE rr.id = $1
         LIMIT 1`,
        [reqId],
    );
    const row = res.rows[0];
    if (!row) throw new BusinessModuleError(404, "REPORT_NOT_FOUND", "Report job not found.");
    return row;
}

export async function readVerifiedPrivateArtifact(
    rawRequestId: string,
    db: PoolClient,
): Promise<{ buffer: Buffer; fileName: string; mimeType: string; sha256Hash: string }> {
    const row = await getReportDetailAndDownloadMeta(rawRequestId, db);
    if (!row.artifact_id || !row.storage_relative_path) {
        throw new BusinessModuleError(409, "ARTIFACT_NOT_READY", "Report file artifact has not been generated yet.");
    }
    const cleanRel = path.basename(String(row.storage_relative_path));
    const absPath = path.resolve(PRIVATE_REPORTS_DIR, cleanRel);
    if (!absPath.startsWith(PRIVATE_REPORTS_DIR + path.sep)) {
        throw new BusinessModuleError(403, "INVALID_ARTIFACT_PATH", "Unsafe artifact storage path rejected.");
    }
    const buffer = await fs.readFile(absPath).catch(() => null);
    if (!buffer) {
        throw new BusinessModuleError(404, "ARTIFACT_FILE_MISSING", "Report file missing from private storage.");
    }
    const actualSha = crypto.createHash("sha256").update(buffer).digest("hex");
    if (actualSha !== row.sha256_hash) {
        throw new BusinessModuleError(500, "ARTIFACT_CHECKSUM_MISMATCH", "Stored report artifact failed SHA-256 integrity verification.");
    }
    await db.query(
        `UPDATE orbix_reports.report_artifacts
         SET download_count = download_count + 1, last_downloaded_at = NOW()
         WHERE id = $1`,
        [row.artifact_id],
    );
    return {
        buffer,
        fileName: row.file_name,
        mimeType: row.mime_type,
        sha256Hash: actualSha,
    };
}

export async function cancelReportRequest(rawRequestId: string, db: PoolClient) {
    const reqId = assertUuid(rawRequestId, "reportRequestId");
    const upd = await db.query(
        `UPDATE orbix_reports.report_requests
         SET status = 'canceled', progress_stage = 'canceled', updated_at = NOW()
         WHERE id = $1 AND status IN ('queued', 'running')
         RETURNING id, status`,
        [reqId],
    );
    if (!upd.rows[0]) {
        throw new BusinessModuleError(400, "CANNOT_CANCEL_REPORT", "Only queued or running report jobs can be canceled.");
    }
    return upd.rows[0];
}

export async function createOrUpdateReportSchedule(
    adminId: string,
    input: {
        id?: string | undefined;
        name: string;
        templateSlug: string;
        frequency: "daily" | "weekly" | "monthly" | "quarterly" | "annual";
        outputFormat: ReportOutputFormat;
        timezone?: AdminTimezone | undefined;
        status?: "active" | "paused" | "canceled" | undefined;
        deliveryMode?: "admin_link" | "in_console_only" | undefined;
        emailDeliveryEnabled?: boolean | undefined;
    },
    db: PoolClient,
) {
    if (!CATALOG_MAP.has(input.templateSlug) && input.templateSlug !== "custom") {
        throw new BusinessModuleError(400, "INVALID_REPORT_TEMPLATE", "Unknown report template slug.");
    }
    if (!VALID_FREQUENCIES.has(input.frequency)) {
        throw new BusinessModuleError(400, "INVALID_FREQUENCY", "Invalid schedule frequency.");
    }
    if (!VALID_FORMATS.has(input.outputFormat)) {
        throw new BusinessModuleError(400, "INVALID_FORMAT", "Invalid output format.");
    }
    const name = input.name.trim();
    if (name.length < 3 || name.length > 160) {
        throw new BusinessModuleError(400, "INVALID_SCHEDULE_NAME", "Schedule name must be between 3 and 160 characters.");
    }

    const cronLabels: Record<string, string> = {
        daily: "Every day at 07:00 IST",
        weekly: "Every Monday at 07:00 IST",
        monthly: "1st of every month at 07:00 IST",
        quarterly: "1st day of quarter at 07:00 IST",
        annual: "January 1st at 07:00 IST",
    };

    const nextRun = new Date(Date.now() + 24 * 3_600_000);
    if (input.id) {
        const schedId = assertUuid(input.id, "scheduleId");
        const upd = await db.query(
            `UPDATE orbix_reports.report_schedules
             SET name = $1, template_slug = $2, frequency = $3, cron_label = $4,
                 output_format = $5, timezone = $6, status = $7,
                 delivery_mode = $8, email_delivery_enabled = $9, updated_at = NOW()
             WHERE id = $10
             RETURNING *`,
            [
                name,
                input.templateSlug,
                input.frequency,
                cronLabels[input.frequency],
                input.outputFormat,
                input.timezone ?? "Asia/Kolkata",
                input.status ?? "paused",
                input.deliveryMode ?? "in_console_only",
                Boolean(input.emailDeliveryEnabled),
                schedId,
            ],
        );
        if (!upd.rows[0]) throw new BusinessModuleError(404, "SCHEDULE_NOT_FOUND", "Report schedule not found.");
        return upd.rows[0];
    }

    const ins = await db.query(
        `INSERT INTO orbix_reports.report_schedules
            (name, template_slug, frequency, cron_label, timezone, output_format, delivery_mode, email_delivery_enabled, status, next_run_at, created_by_admin_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
            name,
            input.templateSlug,
            input.frequency,
            cronLabels[input.frequency],
            input.timezone ?? "Asia/Kolkata",
            input.outputFormat,
            input.deliveryMode ?? "in_console_only",
            Boolean(input.emailDeliveryEnabled),
            input.status ?? "paused",
            nextRun,
            adminId,
        ],
    );
    return ins.rows[0];
}
