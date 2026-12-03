import crypto from "node:crypto";
import type { PoolClient } from "pg";
import {
    computePeriodDelta,
    formatMetricValue,
    formatPaiseToInr,
    type AnalyticsQueryWindow,
    type KpiCardDTO,
} from "../../../../shared/adminAnalytics/contracts.js";
import type {
    ExpenseCategory,
    ExpenseSourceType,
    FinanceChartBundle,
    FinanceOverviewDTO,
} from "../../../../shared/adminBusiness/contracts.js";
import { EXPENSE_CATEGORY_LABELS } from "../../../../shared/adminBusiness/contracts.js";
import { computeMonetarySnapshot } from "../../../../shared/adminBusiness/pricing.js";
import {
    razorpayCapabilities,
    razorpayConfig,
    razorpayOrderId,
    razorpayPaymentId,
    razorpayRequest,
    type RazorpayPayment,
} from "../educators/notePaymentProvider.js";
import { recordAnalyticsEvent } from "../adminAnalytics/analyticsEventService.js";
import { escapeCsvCell } from "../adminAnalytics/analyticsQueryUtils.js";
import {
    currentAccountingPeriod,
    getActivePricingPolicy,
    postBalancedJournalEntry,
    syncMarketplaceOrderToFinance,
} from "./financeLedgerService.js";

export class BusinessModuleError extends Error {
    constructor(
        public readonly status: number,
        public readonly code: string,
        message: string,
    ) {
        super(message);
    }
}

function makeKpi(params: {
    id: string;
    metricId: string;
    label: string;
    current: number | null;
    previous?: number | null;
    unit: KpiCardDTO["unit"];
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
        delta: computePeriodDelta(params.current, params.previous ?? null),
        ...(params.footnote ? { footnote: params.footnote } : {}),
        ...(params.higherIsBetter !== undefined ? { higherIsBetter: params.higherIsBetter } : {}),
    };
}

function buildDateBuckets(window: AnalyticsQueryWindow): string[] {
    const start = new Date(window.fromIso);
    const end = new Date(window.toIso);
    const stepMs = window.granularity === "hour" ? 3_600_000 : 86_400_000;
    const keys: string[] = [];
    const cur = new Date(start);
    let safety = 0;
    while (cur <= end && safety < 400) {
        safety++;
        if (window.granularity === "hour") {
            keys.push(cur.toISOString().slice(0, 13).replace("T", " ") + ":00");
        } else {
            keys.push(cur.toISOString().slice(0, 10));
        }
        cur.setTime(cur.getTime() + stepMs);
    }
    return keys;
}

export async function getFinanceOverview(window: AnalyticsQueryWindow, db: PoolClient): Promise<FinanceOverviewDTO> {
    const caps = razorpayCapabilities();
    const policy = await getActivePricingPolicy(db);
    const bucketTrunc = window.granularity === "hour" ? "hour" : "day";
    const bucketFormat = window.granularity === "hour" ? "YYYY-MM-DD HH24:00" : "YYYY-MM-DD";
    const keys = buildDateBuckets(window);

    // Query authoritative snapshot ledger + legacy direct/folder purchase fallback so zero real sales are missed
    const [
        summaryRes,
        expenseRes,
        trendRes,
        expTrendRes,
        methodRes,
        creatorRes,
        subjectRes,
        valueHistRes,
        agingRes,
        heatmapRes,
        reconRes,
        settleRes,
        refundRes,
        disputeRes,
        activeUsersRes,
        demoCheckRes,
    ] = await Promise.all([
        db.query(`
            WITH tx AS (
                SELECT * FROM orbix_finance.financial_transactions
                WHERE transaction_type IN ('note_purchase', 'folder_purchase')
            )
            SELECT
                COALESCE(SUM(gross_amount_paise) FILTER (WHERE status IN ('captured','refunded','partially_refunded','settled') AND captured_at BETWEEN $1 AND $2), 0)::text AS gross_cur,
                COALESCE(SUM(gross_amount_paise) FILTER (WHERE status IN ('captured','refunded','partially_refunded','settled') AND captured_at BETWEEN $3 AND $4), 0)::text AS gross_prev,
                COALESCE(SUM(commission_paise) FILTER (WHERE status IN ('captured','settled') AND captured_at BETWEEN $1 AND $2), 0)::text AS comm_cur,
                COALESCE(SUM(commission_paise) FILTER (WHERE status IN ('captured','settled') AND captured_at BETWEEN $3 AND $4), 0)::text AS comm_prev,
                COALESCE(SUM(creator_earnings_paise) FILTER (WHERE status IN ('captured','settled') AND captured_at BETWEEN $1 AND $2), 0)::text AS creator_cur,
                COALESCE(SUM(processing_fee_paise) FILTER (WHERE status IN ('captured','settled') AND captured_at BETWEEN $1 AND $2), 0)::text AS fees_cur,
                COALESCE(SUM(tax_paise) FILTER (WHERE status IN ('captured','settled') AND captured_at BETWEEN $1 AND $2), 0)::text AS tax_cur,
                COALESCE(SUM(discount_paise) FILTER (WHERE status IN ('captured','settled') AND captured_at BETWEEN $1 AND $2), 0)::text AS discount_cur,
                COALESCE(SUM(gross_amount_paise) FILTER (WHERE status = 'refunded' AND refunded_at BETWEEN $1 AND $2), 0)::text AS refund_cur,
                COUNT(*) FILTER (WHERE status IN ('captured','settled') AND captured_at BETWEEN $1 AND $2)::int AS captured_count,
                COUNT(*) FILTER (WHERE status IN ('captured','settled') AND captured_at BETWEEN $3 AND $4)::int AS captured_prev,
                COUNT(*) FILTER (WHERE status = 'failed' AND created_at BETWEEN $1 AND $2)::int AS failed_count,
                COUNT(*) FILTER (WHERE status IN ('created','authorized') AND created_at BETWEEN $1 AND $2)::int AS pending_count,
                COUNT(*) FILTER (WHERE status = 'refunded' AND refunded_at BETWEEN $1 AND $2)::int AS refunded_count,
                COUNT(DISTINCT buyer_id) FILTER (WHERE status IN ('captured','settled') AND captured_at BETWEEN $1 AND $2)::int AS buyers_cur
            FROM tx
        `, [window.fromIso, window.toIso, window.prevFromIso, window.prevToIso]),
        db.query(`
            SELECT
                e.category,
                e.source_type,
                COALESCE(SUM(e.amount_inr_paise + COALESCE(adj.adj_paise, 0)), 0)::text AS total_paise,
                COUNT(*)::int AS row_count,
                COUNT(*) FILTER (WHERE e.amount_inr_paise IS NULL)::int AS unconverted_fx
            FROM orbix_finance.operating_expenses e
            LEFT JOIN (
                SELECT expense_id, SUM(delta_inr_paise)::bigint AS adj_paise
                FROM orbix_finance.expense_adjustments
                GROUP BY expense_id
            ) adj ON adj.expense_id = e.id
            WHERE e.payment_status <> 'voided'
              AND e.period_end >= ($1::timestamptz)::date
              AND e.period_start <= ($2::timestamptz)::date
            GROUP BY e.category, e.source_type
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT to_char(date_trunc('${bucketTrunc}', captured_at AT TIME ZONE $3), '${bucketFormat}') AS bucket,
                   COALESCE(SUM(gross_amount_paise) FILTER (WHERE status IN ('captured','settled','refunded')), 0)::text AS gross_paise,
                   COALESCE(SUM(commission_paise) FILTER (WHERE status IN ('captured','settled')), 0)::text AS comm_paise,
                   COALESCE(SUM(gross_amount_paise) FILTER (WHERE status = 'refunded'), 0)::text AS refund_paise,
                   COUNT(*) FILTER (WHERE status IN ('captured','settled'))::int AS ok_count,
                   COUNT(*) FILTER (WHERE status = 'failed')::int AS fail_count,
                   COUNT(*) FILTER (WHERE status IN ('created','authorized'))::int AS pending_count
            FROM orbix_finance.financial_transactions
            WHERE COALESCE(captured_at, created_at) BETWEEN $1 AND $2
              AND transaction_type IN ('note_purchase', 'folder_purchase')
            GROUP BY 1 ORDER BY 1 ASC
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT to_char(date_trunc('day', period_start::timestamptz AT TIME ZONE $3), 'YYYY-MM-DD') AS bucket,
                   category,
                   COALESCE(SUM(amount_inr_paise), 0)::text AS paise
            FROM orbix_finance.operating_expenses
            WHERE payment_status <> 'voided'
              AND amount_inr_paise IS NOT NULL
              AND period_end >= ($1::timestamptz)::date
              AND period_start <= ($2::timestamptz)::date
            GROUP BY 1, 2 ORDER BY 1 ASC
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT payment_method, COUNT(*)::int AS cnt, COALESCE(SUM(gross_amount_paise), 0)::text AS paise
            FROM orbix_finance.financial_transactions
            WHERE captured_at BETWEEN $1 AND $2 AND status IN ('captured','settled','refunded')
            GROUP BY payment_method ORDER BY cnt DESC
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT COALESCE(NULLIF(trim(concat_ws(' ', e.first_name, e.last_name)), ''), e.username, LEFT(t.creator_id::text, 8)) AS creator_name,
                   COALESCE(SUM(t.gross_amount_paise), 0)::text AS gross_paise,
                   COALESCE(SUM(t.creator_earnings_paise), 0)::text AS creator_paise,
                   COUNT(*)::int AS orders
            FROM orbix_finance.financial_transactions t
            LEFT JOIN public.educator_accounts e ON e.id = t.creator_id
            WHERE t.captured_at BETWEEN $1 AND $2 AND t.status IN ('captured','settled')
            GROUP BY 1 ORDER BY SUM(t.gross_amount_paise) DESC LIMIT 12
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT COALESCE(NULLIF(subject, ''), 'Uncategorized') AS subject,
                   COALESCE(SUM(gross_amount_paise), 0)::text AS gross_paise
            FROM orbix_finance.financial_transactions
            WHERE captured_at BETWEEN $1 AND $2 AND status IN ('captured','settled')
            GROUP BY 1 ORDER BY SUM(gross_amount_paise) DESC LIMIT 12
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT CASE
                WHEN gross_amount_paise < 10000 THEN '₹1–₹99'
                WHEN gross_amount_paise < 25000 THEN '₹100–₹249'
                WHEN gross_amount_paise < 50000 THEN '₹250–₹499'
                WHEN gross_amount_paise < 100000 THEN '₹500–₹999'
                ELSE '₹1,000+'
            END AS band,
            MIN(gross_amount_paise) AS sort_k,
            COUNT(*)::int AS cnt
            FROM orbix_finance.financial_transactions
            WHERE captured_at BETWEEN $1 AND $2 AND status IN ('captured','settled')
            GROUP BY 1 ORDER BY sort_k ASC
        `, [window.fromIso, window.toIso]),
        db.query(`
            SELECT
                CASE
                    WHEN age_days < 7 THEN '0–6d'
                    WHEN age_days < 15 THEN '7–14d'
                    WHEN age_days < 30 THEN '15–29d'
                    ELSE '30d+'
                END AS bucket,
                COALESCE(SUM(balance_paise), 0)::text AS paise
            FROM (
                SELECT GREATEST(0, EXTRACT(EPOCH FROM (NOW() - COALESCE(captured_at, created_at))) / 86400) AS age_days,
                       creator_earnings_paise AS balance_paise
                FROM orbix_finance.financial_transactions
                WHERE status = 'captured' AND creator_earnings_paise > 0
            ) open_liab
            GROUP BY 1
        `),
        db.query(`
            SELECT EXTRACT(DOW FROM captured_at AT TIME ZONE $3)::int AS dow,
                   EXTRACT(HOUR FROM captured_at AT TIME ZONE $3)::int AS hr,
                   COUNT(*)::int AS cnt
            FROM orbix_finance.financial_transactions
            WHERE captured_at BETWEEN $1 AND $2 AND status IN ('captured','settled')
            GROUP BY 1, 2
        `, [window.fromIso, window.toIso, window.timezone]),
        db.query(`
            SELECT COUNT(*) FILTER (WHERE status IN ('unreconciled','requires_investigation','pending_provider_confirmation','resolution_in_progress'))::int AS open_cnt,
                   discrepancy_type,
                   COUNT(*)::int AS type_cnt
            FROM orbix_finance.reconciliation_cases
            GROUP BY discrepancy_type
        `),
        db.query(`
            SELECT COALESCE(SUM(net_settled_paise) FILTER (WHERE status = 'settled'), 0)::text AS settled_paise,
                   COALESCE(SUM(net_settled_paise) FILTER (WHERE status IN ('pending','processing','on_hold')), 0)::text AS pending_paise
            FROM orbix_finance.settlement_records
        `),
        db.query(`
            SELECT COUNT(*) FILTER (WHERE status IN ('requested','under_review','approved','submitted','processing','requires_reconciliation'))::int AS open_refunds
            FROM orbix_finance.refund_cases
        `),
        db.query(`
            SELECT COUNT(*) FILTER (WHERE status IN ('open','under_review'))::int AS open_disputes
            FROM orbix_finance.dispute_records
        `),
        db.query(`
            SELECT (
                (SELECT COUNT(DISTINCT user_id) FROM public.user_sessions WHERE last_active_at BETWEEN $1 AND $2) +
                (SELECT COUNT(DISTINCT educator_id) FROM public.educator_sessions WHERE created_at BETWEEN $1 AND $2)
            )::int AS active_users
        `, [window.fromIso, window.toIso]),
        db.query(`SELECT EXISTS (SELECT 1 FROM orbix_finance.financial_transactions WHERE is_demo = true LIMIT 1) AS has_demo`),
    ]);

    const s = summaryRes.rows[0] || {};
    const grossCur = Number(s.gross_cur ?? 0);
    const grossPrev = Number(s.gross_prev ?? 0);
    const commCur = Number(s.comm_cur ?? 0);
    const commPrev = Number(s.comm_prev ?? 0);
    const creatorCur = Number(s.creator_cur ?? 0);
    const feesCur = Number(s.fees_cur ?? 0);
    const taxCur = Number(s.tax_cur ?? 0);
    const discountCur = Number(s.discount_cur ?? 0);
    const refundCur = Number(s.refund_cur ?? 0);
    const capturedCount = Number(s.captured_count ?? 0);
    const failedCount = Number(s.failed_count ?? 0);
    const pendingCount = Number(s.pending_count ?? 0);
    const refundedCount = Number(s.refunded_count ?? 0);
    const totalAttempts = capturedCount + failedCount + pendingCount;
    const successRate = totalAttempts > 0 ? Number(((capturedCount / totalAttempts) * 100).toFixed(1)) : null;
    const aovPaise = capturedCount > 0 ? Math.round(grossCur / capturedCount) : null;

    let expensesInrCur = 0;
    let infraInrCur = 0;
    let unconvertedFxCount = 0;
    const expByCat = new Map<string, number>();
    const expBySource = new Map<string, number>();
    for (const row of expenseRes.rows) {
        const amt = Number(row.total_paise ?? 0);
        expensesInrCur += amt;
        unconvertedFxCount += Number(row.unconverted_fx ?? 0);
        if (["aws_ec2", "database", "redis", "cloudinary", "domain_monitoring"].includes(row.category)) {
            infraInrCur += amt;
        }
        expByCat.set(row.category, (expByCat.get(row.category) ?? 0) + amt);
        expBySource.set(row.source_type, (expBySource.get(row.source_type) ?? 0) + amt);
    }

    const activeUsers = Number(activeUsersRes.rows[0]?.active_users ?? 0);
    const buyersCur = Number(s.buyers_cur ?? 0);
    const openRecon = reconRes.rows.reduce((sum, r) => sum + Number(r.open_cnt ?? 0), 0);
    const settledPaise = Number(settleRes.rows[0]?.settled_paise ?? 0);
    const pendingSettlePaise = Number(settleRes.rows[0]?.pending_paise ?? 0);
    const openRefunds = Number(refundRes.rows[0]?.open_refunds ?? 0);
    const openDisputes = Number(disputeRes.rows[0]?.open_disputes ?? 0);

    // Operating contribution ONLY computed if both commission revenue policy & expenses exist; otherwise marked honestly!
    const hasContributionBasis = policy.configured && expensesInrCur > 0;
    const operatingContribution = hasContributionBasis ? commCur - expensesInrCur : null;
    const costPerActiveUser = activeUsers > 0 && expensesInrCur > 0 ? Math.round(expensesInrCur / activeUsers) : null;
    const costPerTxn = capturedCount > 0 && expensesInrCur > 0 ? Math.round(expensesInrCur / capturedCount) : null;
    const revPerActiveUser = activeUsers > 0 && policy.configured ? Math.round(commCur / activeUsers) : null;

    const trendMap = new Map(
        trendRes.rows.map((r: any) => [
            String(r.bucket),
            {
                gross: Number(r.gross_paise ?? 0),
                comm: Number(r.comm_paise ?? 0),
                refund: Number(r.refund_paise ?? 0),
                ok: Number(r.ok_count ?? 0),
                fail: Number(r.fail_count ?? 0),
                pending: Number(r.pending_count ?? 0),
            },
        ]),
    );
    const expDayMap = new Map<string, number>();
    for (const r of expTrendRes.rows) {
        expDayMap.set(String(r.bucket), (expDayMap.get(String(r.bucket)) ?? 0) + Number(r.paise ?? 0));
    }

    const creatorValues = creatorRes.rows.map((r: any) => Number(r.creator_paise ?? 0)).sort((a, b) => a - b);
    const quantile = (arr: number[], q: number) => {
        if (arr.length === 0) return 0;
        const pos = (arr.length - 1) * q;
        const base = Math.floor(pos);
        const rest = pos - base;
        return arr[base + 1] !== undefined ? Math.round(arr[base]! + rest * (arr[base + 1]! - arr[base]!)) : arr[base]!;
    };

    const totalCreatorGross = creatorRes.rows.reduce((sum: number, r: any) => sum + Number(r.gross_paise ?? 0), 0);
    let runningPareto = 0;
    const paretoLabels = creatorRes.rows.map((r: any) => String(r.creator_name));
    const paretoValues = creatorRes.rows.map((r: any) => Number(r.gross_paise ?? 0));
    const paretoCumPct = paretoValues.map((v: number) => {
        runningPareto += v;
        return totalCreatorGross > 0 ? Number(((runningPareto / totalCreatorGross) * 100).toFixed(1)) : 0;
    });

    const agingMap = new Map(agingRes.rows.map((r: any) => [String(r.bucket), Number(r.paise ?? 0)]));
    const agingBuckets = ["0–6d", "7–14d", "15–29d", "30d+"];

    const charts: FinanceChartBundle[] = [
        {
            id: "fin-gross-area",
            title: "Gross Marketplace Sales (INR)",
            kind: "area",
            unit: "currency_paise",
            xAxis: keys,
            series: [{ name: "Gross Sales (paise)", data: keys.map((k) => trendMap.get(k)?.gross ?? 0), color: "#60a5fa", area: true }],
        },
        {
            id: "fin-platform-rev",
            title: "Platform Commission Revenue",
            kind: "line",
            unit: "currency_paise",
            xAxis: keys,
            series: [{ name: "Platform Commission", data: keys.map((k) => trendMap.get(k)?.comm ?? 0), color: "#34d399" }],
            ...(!policy.configured && commCur === 0 ? { emptyReason: "Platform commission split policy is unconfigured; no commission revenue recognized." } : {}),
        },
        {
            id: "fin-rev-vs-exp",
            title: "Platform Revenue vs Operating Expenses",
            kind: "line",
            unit: "currency_paise",
            xAxis: keys,
            series: [
                { name: "Platform Commission", data: keys.map((k) => trendMap.get(k)?.comm ?? 0), color: "#60a5fa" },
                { name: "Recorded Expenses", data: keys.map((k) => expDayMap.get(k.slice(0, 10)) ?? 0), color: "#10b981" },
            ],
        },
        {
            id: "fin-waterfall",
            title: "Money Allocation & Operating Contribution",
            kind: "waterfall",
            unit: "currency_paise",
            waterfallSteps: [
                { label: "Gross Sales", value: grossCur, kind: "increase" },
                { label: "Refunds", value: -refundCur, kind: "decrease" },
                { label: "Creator Proceeds", value: -creatorCur, kind: "decrease" },
                { label: "Processing Fees", value: -feesCur, kind: "decrease" },
                { label: "Op Expenses", value: -expensesInrCur, kind: "decrease" },
                { label: "Contribution", value: commCur - expensesInrCur, kind: "total" },
            ],
        },
        {
            id: "fin-method-donut",
            title: "Payment Method Distribution",
            kind: "donut",
            unit: "integer",
            items: methodRes.rows.map((r: any) => ({ name: String(r.payment_method).toUpperCase(), value: Number(r.cnt) })),
            ...(methodRes.rows.length === 0 ? { emptyReason: "No captured transactions in this window." } : {}),
        },
        {
            id: "fin-status-stacked",
            title: "Payment Success & Failure Volume",
            kind: "bar",
            stacked: true,
            unit: "integer",
            xAxis: keys,
            series: [
                { name: "Captured", data: keys.map((k) => trendMap.get(k)?.ok ?? 0), color: "#10b981" },
                { name: "Pending", data: keys.map((k) => trendMap.get(k)?.pending ?? 0), color: "#f59e0b" },
                { name: "Failed", data: keys.map((k) => trendMap.get(k)?.fail ?? 0), color: "#ef4444" },
            ],
        },
        {
            id: "fin-creator-bar",
            title: "Gross Sales per Creator (Top 12)",
            kind: "horizontal_bar",
            unit: "currency_paise",
            items: creatorRes.rows.map((r: any) => ({ name: String(r.creator_name), value: Number(r.gross_paise) })),
            ...(creatorRes.rows.length === 0 ? { emptyReason: "No creator sales recorded in window." } : {}),
        },
        {
            id: "fin-subject-treemap",
            title: "Sales by Subject",
            kind: "treemap",
            unit: "currency_paise",
            items: subjectRes.rows.map((r: any) => ({ name: String(r.subject), value: Number(r.gross_paise) })),
            ...(subjectRes.rows.length === 0 ? { emptyReason: "No subject sales recorded in window." } : {}),
        },
        {
            id: "fin-value-histogram",
            title: "Transaction Value Distribution",
            kind: "bar",
            unit: "integer",
            xAxis: valueHistRes.rows.map((r: any) => String(r.band)),
            series: [{ name: "Transactions", data: valueHistRes.rows.map((r: any) => Number(r.cnt)), color: "#a78bfa" }],
            ...(valueHistRes.rows.length === 0 ? { emptyReason: "No captured orders in window." } : {}),
        },
        {
            id: "fin-refund-trend",
            title: "Refund & Dispute Trend (INR paise)",
            kind: "line",
            unit: "currency_paise",
            xAxis: keys,
            series: [{ name: "Refunded (paise)", data: keys.map((k) => trendMap.get(k)?.refund ?? 0), color: "#f43f5e" }],
        },
        {
            id: "fin-creator-boxplot",
            title: "Creator Earnings Distribution (paise)",
            kind: "boxplot",
            unit: "currency_paise",
            boxplotItems: creatorValues.length > 0
                ? [{
                    label: "Creators",
                    stats: [
                        creatorValues[0]!,
                        quantile(creatorValues, 0.25),
                        quantile(creatorValues, 0.5),
                        quantile(creatorValues, 0.75),
                        creatorValues[creatorValues.length - 1]!,
                    ],
                }]
                : [],
            ...(creatorValues.length === 0 ? { emptyReason: "Insufficient creator earnings rows for distribution." } : {}),
        },
        {
            id: "fin-liability-aging",
            title: "Unsettled Creator Liabilities Aging",
            kind: "bar",
            unit: "currency_paise",
            xAxis: agingBuckets,
            series: [{ name: "Open Payable (paise)", data: agingBuckets.map((b) => agingMap.get(b) ?? 0), color: "#f59e0b" }],
        },
        {
            id: "fin-infra-expenses",
            title: "Operating Expenses by Category (paise)",
            kind: "bar",
            stacked: true,
            unit: "currency_paise",
            xAxis: Array.from(expByCat.keys()).map((k) => EXPENSE_CATEGORY_LABELS[k as ExpenseCategory] ?? k),
            series: [{ name: "Recorded INR Paise", data: Array.from(expByCat.values()), color: "#38bdf8" }],
            ...(expByCat.size === 0 ? { emptyReason: "No operating expenses recorded for this period." } : {}),
        },
        {
            id: "fin-clv-cohort",
            title: "Buyer Conversion & Cohort Readiness",
            kind: "bar",
            unit: "integer",
            xAxis: ["Active Buyers", "Captured Orders", "Refunded Orders"],
            series: [{ name: "Count", data: [buyersCur, capturedCount, refundedCount], color: "#34d399" }],
        },
        {
            id: "fin-pareto",
            title: "Creator Revenue Concentration (Pareto %)",
            kind: "line",
            unit: "percent",
            xAxis: paretoLabels,
            series: [{ name: "Cumulative Share (%)", data: paretoCumPct, color: "#60a5fa", area: true }],
            ...(paretoLabels.length === 0 ? { emptyReason: "No creator sales data for Pareto concentration." } : {}),
        },
        {
            id: "fin-anomalies-scatter",
            title: "Reconciliation Signals by Category",
            kind: "horizontal_bar",
            unit: "integer",
            items: reconRes.rows.map((r: any) => ({ name: String(r.discrepancy_type), value: Number(r.type_cnt) })),
            ...(reconRes.rows.length === 0 ? { emptyReason: "Zero financial reconciliation discrepancies flagged." } : {}),
        },
        {
            id: "fin-activity-heatmap",
            title: "Purchase Activity Heatmap (Day × Hour)",
            kind: "heatmap",
            unit: "integer",
            xAxis: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`),
            yAxis: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
            heatmapCells: heatmapRes.rows.map((r: any) => [Number(r.hr), Number(r.dow), Number(r.cnt)]),
            ...(heatmapRes.rows.length === 0 ? { emptyReason: "No hourly transaction heatmap samples in window." } : {}),
        },
        {
            id: "fin-sankey",
            title: "Marketplace Cash Allocation Flow",
            kind: "sankey",
            unit: "currency_paise",
            sankeyNodes: [
                { name: "Buyer Payments" },
                { name: "Creator Payable" },
                { name: "Orbix Commission" },
                { name: "Processing Fees" },
                { name: "Refunds" },
            ],
            sankeyLinks: [
                ...(creatorCur > 0 ? [{ source: "Buyer Payments", target: "Creator Payable", value: creatorCur }] : []),
                ...(commCur > 0 ? [{ source: "Buyer Payments", target: "Orbix Commission", value: commCur }] : []),
                ...(feesCur > 0 ? [{ source: "Buyer Payments", target: "Processing Fees", value: feesCur }] : []),
                ...(refundCur > 0 ? [{ source: "Buyer Payments", target: "Refunds", value: refundCur }] : []),
            ],
            ...(grossCur === 0 ? { emptyReason: "No settled money flows in selected window." } : {}),
        },
    ];

    const caveats: string[] = [];
    if (!policy.configured) {
        caveats.push("Platform commission split is unconfigured (0 bps). Captured sales are tracked as creator proceeds pending an approved commission policy.");
    }
    if (!caps.routeEnabled) {
        caveats.push("Razorpay Route / RazorpayX automated creator payouts are not enabled on this account; creator settlement transfers remain unavailable.");
    }
    if (unconvertedFxCount > 0) {
        caveats.push(`${unconvertedFxCount} foreign-currency expense record(s) lack an explicit INR exchange rate and are excluded from INR totals.`);
    }

    return {
        generatedAt: new Date().toISOString(),
        window,
        demoDataPresent: Boolean(demoCheckRes.rows[0]?.has_demo),
        policySummary: {
            commissionConfigured: policy.configured,
            commissionBps: policy.platformCommissionBps,
            feePolicyNote: policy.name,
            razorpayConfigured: caps.configured,
            razorpayMode: caps.mode,
            razorpayRouteEnabled: caps.routeEnabled,
            razorpayRefundsEnabled: caps.refundsEnabled,
            taxPolicyConfigured: policy.taxOnCommissionBps > 0,
        },
        kpis: [
            makeKpi({ id: "fin-gross-sales", metricId: "gross_marketplace_revenue", label: "Gross marketplace sales", current: grossCur, previous: grossPrev, unit: "currency_paise", footnote: `${capturedCount} captured txns` }),
            makeKpi({ id: "fin-orbix-comm", metricId: "platform_commission_take_rate", label: "Orbix commission", current: policy.configured ? commCur : null, previous: policy.configured ? commPrev : null, unit: "currency_paise", status: policy.configured ? "implemented_and_verified" : "not_applicable", footnote: policy.configured ? `${policy.platformCommissionBps / 100}% rate` : "Policy unconfigured" }),
            makeKpi({ id: "fin-creator-earn", metricId: "net_captured_revenue", label: "Creator earnings accrued", current: creatorCur, unit: "currency_paise", footnote: `${formatPaiseToInr(pendingSettlePaise)} pending settlement` }),
            makeKpi({ id: "fin-proc-fees", metricId: "net_captured_revenue", label: "Processing fees", current: feesCur, unit: "currency_paise", footnote: "Recorded gateway fees" }),
            makeKpi({ id: "fin-op-exp", metricId: "recorded_operating_expenses", label: "Operating expenses", current: expensesInrCur, unit: "currency_paise", higherIsBetter: false, footnote: `${formatPaiseToInr(infraInrCur)} infrastructure` }),
            makeKpi({ id: "fin-contribution", metricId: "recorded_operating_expenses", label: "Operating contribution", current: operatingContribution, unit: "currency_paise", status: hasContributionBasis ? "implemented_and_verified" : "not_applicable", footnote: hasContributionBasis ? "Before taxes" : "Requires commission + expenses" }),
            makeKpi({ id: "fin-succ-rate", metricId: "net_captured_revenue", label: "Payment success rate", current: successRate, unit: "percent", status: successRate !== null ? "implemented_and_verified" : "requires_historical_data", footnote: `${failedCount} failed · ${pendingCount} pending` }),
            makeKpi({ id: "fin-aov", metricId: "net_captured_revenue", label: "Average order value", current: aovPaise, unit: "currency_paise", status: aovPaise !== null ? "implemented_and_verified" : "requires_historical_data", footnote: `${buyersCur} unique buyers` }),
            makeKpi({ id: "fin-refunds", metricId: "net_captured_revenue", label: "Refunded amount", current: refundCur, unit: "currency_paise", higherIsBetter: false, footnote: `${refundedCount} refunded · ${openRefunds} open cases` }),
            makeKpi({ id: "fin-discounts-tax", metricId: "net_captured_revenue", label: "Discounts & recorded tax", current: discountCur + taxCur, unit: "currency_paise", footnote: `Settled bank: ${formatPaiseToInr(settledPaise)}` }),
            makeKpi({ id: "fin-unit-econ", metricId: "recorded_operating_expenses", label: "Cost per active user", current: costPerActiveUser, unit: "currency_paise", status: costPerActiveUser !== null ? "implemented_and_verified" : "requires_historical_data", higherIsBetter: false, footnote: costPerTxn ? `Cost/txn ${formatPaiseToInr(costPerTxn)}` : revPerActiveUser ? `Rev/user ${formatPaiseToInr(revPerActiveUser)}` : "Awaiting expense data" }),
            makeKpi({ id: "fin-recon-open", metricId: "reconciliation_open_issues", label: "Reconciliation issues", current: openRecon, unit: "integer", higherIsBetter: false, footnote: `${openDisputes} open dispute(s)` }),
        ],
        charts,
        attentionCounts: {
            unreconciledTransactions: openRecon,
            pendingCreatorSettlementsPaise: pendingSettlePaise,
            openRefundCases: openRefunds,
            openDisputes,
            gatewayState: caps.configured ? "operational" : "not_configured",
        },
        metricCaveats: caveats,
    };
}

export interface TransactionFilterInput {
    search?: string;
    status?: string;
    type?: string;
    method?: string;
    reconciliation?: string;
    from?: string | null;
    to?: string | null;
    minPaise?: number | null;
    maxPaise?: number | null;
    page: number;
    limit: number;
}

export async function listFinanceTransactions(db: PoolClient, f: TransactionFilterInput) {
    const search = (f.search || "").trim().replace(/[\\%_]/g, "\\$&");
    const offset = (f.page - 1) * f.limit;
    const { rows } = await db.query(
        `SELECT t.id::text AS id,
                t.transaction_ref AS "transactionRef",
                t.transaction_type AS "transactionType",
                t.order_ref AS "orderRef",
                t.provider,
                CASE WHEN t.provider_order_id IS NOT NULL THEN 'ord_•••' || RIGHT(t.provider_order_id, 6) ELSE NULL END AS "providerOrderMasked",
                CASE WHEN t.provider_payment_id IS NOT NULL THEN 'pay_•••' || RIGHT(t.provider_payment_id, 6) ELSE NULL END AS "providerPaymentMasked",
                CASE WHEN t.buyer_id IS NOT NULL THEN 'USR-' || UPPER(LEFT(t.buyer_id::text, 6)) ELSE NULL END AS "buyerRef",
                CASE WHEN t.creator_id IS NOT NULL THEN 'CRT-' || UPPER(LEFT(t.creator_id::text, 6)) ELSE NULL END AS "creatorRef",
                t.creator_id::text AS "creatorId",
                t.product_type AS "productType",
                t.product_title AS "productTitle",
                t.subject,
                t.gross_amount_paise::bigint AS "amountPaise",
                t.commission_paise::bigint AS "commissionPaise",
                t.processing_fee_paise::bigint AS "processingFeePaise",
                t.creator_earnings_paise::bigint AS "creatorEarningsPaise",
                t.currency,
                t.payment_method AS "paymentMethod",
                t.status,
                t.reconciliation_status AS "reconciliationStatus",
                t.entitlement_state AS "entitlementState",
                t.is_demo AS "isDemo",
                t.created_at AS "createdAt",
                t.completed_at AS "completedAt",
                t.updated_at AS "updatedAt"
         FROM orbix_finance.financial_transactions t
         WHERE ($1 = '' OR t.transaction_ref ILIKE '%' || $2 || '%' OR t.order_ref ILIKE '%' || $2 || '%'
                OR t.provider_order_id ILIKE '%' || $2 || '%' OR t.provider_payment_id ILIKE '%' || $2 || '%'
                OR t.product_title ILIKE '%' || $2 || '%')
           AND ($3 = '' OR t.status = $3)
           AND ($4 = '' OR t.transaction_type = $4)
           AND ($5 = '' OR t.payment_method = $5)
           AND ($6 = '' OR t.reconciliation_status = $6)
           AND ($7::timestamptz IS NULL OR t.created_at >= $7)
           AND ($8::timestamptz IS NULL OR t.created_at <= $8)
           AND ($9::bigint IS NULL OR t.gross_amount_paise >= $9)
           AND ($10::bigint IS NULL OR t.gross_amount_paise <= $10)
         ORDER BY t.created_at DESC, t.id DESC
         LIMIT $11 OFFSET $12`,
        [
            f.search?.trim() || "",
            search,
            f.status || "",
            f.type || "",
            f.method || "",
            f.reconciliation || "",
            f.from ?? null,
            f.to ?? null,
            f.minPaise ?? null,
            f.maxPaise ?? null,
            f.limit + 1,
            offset,
        ],
    );
    return {
        rows: rows.slice(0, f.limit).map((r: any) => ({
            ...r,
            amountPaise: Number(r.amountPaise),
            commissionPaise: Number(r.commissionPaise),
            processingFeePaise: Number(r.processingFeePaise),
            creatorEarningsPaise: Number(r.creatorEarningsPaise),
        })),
        hasMore: rows.length > f.limit,
    };
}

export async function getFinanceTransactionDetail(db: PoolClient, idOrRef: string) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrRef);
    const { rows: [txn] } = await db.query(
        `SELECT t.*,
                e.username AS creator_username,
                u.username AS buyer_username
         FROM orbix_finance.financial_transactions t
         LEFT JOIN public.educator_accounts e ON e.id = t.creator_id
         LEFT JOIN public.users u ON u.id = t.buyer_id
         WHERE ${isUuid ? "t.id = $1::uuid" : "t.transaction_ref = $1"}
         LIMIT 1`,
        [idOrRef],
    );
    if (!txn) return null;

    const [attemptsRes, webhooksRes, refundsRes, reconRes, ticketsRes, auditRes, ledgerRes] = await Promise.all([
        db.query(
            `SELECT id, attempt_number AS "attemptNumber", payment_method AS "paymentMethod", status,
                    sanitized_error_code AS "errorCode", sanitized_error_reason AS "errorReason",
                    duration_ms AS "durationMs", occurred_at AS "occurredAt"
             FROM orbix_finance.payment_attempt_logs
             WHERE transaction_id = $1 OR ($2::text IS NOT NULL AND provider_order_id = $2)
             ORDER BY occurred_at ASC`,
            [txn.id, txn.provider_order_id],
        ),
        db.query(
            `SELECT id, provider_event_id AS "eventId", event_type AS "eventType", signature_verified AS "signatureVerified",
                    processing_status AS "processingStatus", sanitized_summary AS summary,
                    error_message AS "errorMessage", received_at AS "receivedAt", processed_at AS "processedAt"
             FROM orbix_finance.payment_webhook_events
             WHERE ($1::text IS NOT NULL AND razorpay_order_id = $1)
                OR ($2::text IS NOT NULL AND razorpay_payment_id = $2)
             ORDER BY received_at ASC`,
            [txn.provider_order_id, txn.provider_payment_id],
        ),
        db.query(
            `SELECT id, refund_ref AS "refundRef", refund_type AS "refundType", status,
                    requested_amount_paise::bigint AS "requestedAmountPaise", reason_category AS "reasonCategory",
                    reason_detail AS "reasonDetail", revoke_entitlement AS "revokeEntitlement",
                    requested_at AS "requestedAt", approved_at AS "approvedAt", completed_at AS "completedAt"
             FROM orbix_finance.refund_cases
             WHERE transaction_id = $1 ORDER BY requested_at DESC`,
            [txn.id],
        ),
        db.query(
            `SELECT id, case_ref AS "caseRef", discrepancy_type AS "discrepancyType", severity, status,
                    expected_amount_paise::bigint AS "expectedPaise", actual_amount_paise::bigint AS "actualPaise",
                    difference_paise::bigint AS "differencePaise", recommended_steps AS "recommendedSteps",
                    last_checked_at AS "lastCheckedAt", resolved_at AS "resolvedAt"
             FROM orbix_finance.reconciliation_cases
             WHERE transaction_id = $1 ORDER BY created_at DESC`,
            [txn.id],
        ),
        db.query(
            `SELECT id, ticket_number AS "ticketNumber", subject, status, priority, created_at AS "createdAt"
             FROM public.help_tickets
             WHERE related_entity_type IN ('financial_transaction', 'marketplace_order')
               AND related_entity_id IN ($1::text, $2)
             ORDER BY created_at DESC LIMIT 20`,
            [txn.id, txn.transaction_ref],
        ),
        db.query(
            `SELECT id::text, created_at AS "createdAt", admin_id::text AS "adminId",
                    event_type AS "eventType", outcome, metadata
             FROM orbix_admin.admin_audit_logs
             WHERE metadata->>'targetId' IN ($1, $2)
             ORDER BY created_at DESC LIMIT 30`,
            [txn.id, txn.transaction_ref],
        ),
        db.query(
            `SELECT e.entry_number AS "entryNumber", e.event_type AS "eventType", e.accounting_period AS period,
                    e.posted_at AS "postedAt", p.account_code AS "accountCode", p.direction,
                    p.amount_minor::bigint AS "amountPaise", p.memo
             FROM orbix_finance.ledger_journal_entries e
             JOIN orbix_finance.ledger_postings p ON p.journal_entry_id = e.id
             WHERE e.transaction_id = $1
             ORDER BY e.posted_at ASC, p.direction DESC`,
            [txn.id],
        ),
    ]);

    const refundedApprovedOrDone = refundsRes.rows
        .filter((r: any) => ["approved", "submitted", "processing", "succeeded"].includes(r.status))
        .reduce((sum: number, r: any) => sum + Number(r.requestedAmountPaise), 0);
    const maxRefundablePaise =
        txn.status === "captured" || txn.status === "partially_refunded"
            ? Math.max(0, Number(txn.gross_amount_paise) - refundedApprovedOrDone)
            : 0;

    return {
        transaction: {
            id: txn.id,
            transactionRef: txn.transaction_ref,
            transactionType: txn.transaction_type,
            orderRef: txn.order_ref,
            provider: txn.provider,
            providerOrderMasked: txn.provider_order_id ? `ord_•••${String(txn.provider_order_id).slice(-6)}` : null,
            providerPaymentMasked: txn.provider_payment_id ? `pay_•••${String(txn.provider_payment_id).slice(-6)}` : null,
            buyerRef: txn.buyer_id ? `USR-${String(txn.buyer_id).slice(0, 6).toUpperCase()}` : null,
            buyerUsernameMasked: txn.buyer_username ? `${String(txn.buyer_username).slice(0, 2)}•••` : null,
            creatorRef: txn.creator_id ? `CRT-${String(txn.creator_id).slice(0, 6).toUpperCase()}` : null,
            creatorId: txn.creator_id,
            creatorUsername: txn.creator_username,
            productType: txn.product_type,
            productId: txn.product_id,
            productTitle: txn.product_title,
            subject: txn.subject,
            paymentMethod: txn.payment_method,
            status: txn.status,
            reconciliationStatus: txn.reconciliation_status,
            entitlementState: txn.entitlement_state,
            currency: txn.currency,
            originalPricePaise: Number(txn.original_price_paise),
            listingPricePaise: Number(txn.listing_price_paise),
            discountPaise: Number(txn.discount_paise),
            grossAmountPaise: Number(txn.gross_amount_paise),
            commissionBps: Number(txn.commission_bps),
            commissionPaise: Number(txn.commission_paise),
            processingFeePaise: Number(txn.processing_fee_paise),
            taxPaise: Number(txn.tax_paise),
            creatorEarningsPaise: Number(txn.creator_earnings_paise),
            policyVersion: txn.policy_version,
            maxRefundablePaise,
            isDemo: Boolean(txn.is_demo),
            authorizedAt: txn.authorized_at,
            capturedAt: txn.captured_at,
            refundedAt: txn.refunded_at,
            completedAt: txn.completed_at,
            lastReconciledAt: txn.last_reconciled_at,
            createdAt: txn.created_at,
            updatedAt: txn.updated_at,
        },
        attempts: attemptsRes.rows,
        webhooks: webhooksRes.rows,
        refunds: refundsRes.rows.map((r: any) => ({ ...r, requestedAmountPaise: Number(r.requestedAmountPaise) })),
        reconciliationCases: reconRes.rows.map((r: any) => ({
            ...r,
            expectedPaise: Number(r.expectedPaise),
            actualPaise: Number(r.actualPaise),
            differencePaise: Number(r.differencePaise),
        })),
        relatedTickets: ticketsRes.rows,
        auditHistory: auditRes.rows,
        ledgerPostings: ledgerRes.rows.map((r: any) => ({ ...r, amountPaise: Number(r.amountPaise) })),
        links: [
            ...(txn.creator_id ? [{ label: "Creator workspace record", path: `/admin/creators/${txn.creator_id}` }] : []),
            ...(txn.buyer_id ? [{ label: "Buyer account record", path: `/admin/users/personal/${txn.buyer_id}` }] : []),
            ...(txn.product_id && txn.product_type ? [{ label: "Marketplace listing", path: `/admin/marketplace/listings/${encodeURIComponent(`${txn.product_type}:${txn.product_id}`)}` }] : []),
        ],
    };
}

export async function runFinancialReconciliation(
    db: PoolClient,
    adminId: string,
    requestId: string,
    options: { checkRazorpayApi?: boolean } = {},
) {
    // 1. Backfill / sync all marketplace note & folder orders into financial_transactions + ledger idempotently
    const noteOrders = await db.query<{
        note_id: string;
        buyer_id: string;
        razorpay_order_id: string;
        razorpay_payment_id: string | null;
        price_paise: number;
        captured_at: Date | null;
        refunded_at: Date | null;
        educator_id: string;
        title: string;
        subject: string;
        has_source: boolean;
    }>(`
        SELECT p.note_id, p.buyer_id, p.razorpay_order_id, p.razorpay_payment_id, p.price_paise,
               p.captured_at, p.refunded_at, n.educator_id, n.title, n.subject,
               (EXISTS (SELECT 1 FROM public.educator_note_sources s WHERE s.note_id = n.id)
                OR EXISTS (SELECT 1 FROM public.educator_note_approved_sources a WHERE a.note_id = n.id)) AS has_source
        FROM public.educator_note_purchases p
        JOIN public.educator_notes n ON n.id = p.note_id
        ORDER BY p.created_at DESC
        LIMIT 250
    `);

    for (const row of noteOrders.rows) {
        await syncMarketplaceOrderToFinance(db, {
            kind: "note",
            sourceId: `${row.buyer_id}:${row.note_id}`,
            orderId: row.razorpay_order_id,
            paymentId: row.razorpay_payment_id,
            buyerId: row.buyer_id,
            creatorId: row.educator_id,
            productId: row.note_id,
            productTitle: row.title,
            subject: row.subject,
            pricePaise: Number(row.price_paise),
            capturedAt: row.captured_at,
            refundedAt: row.refunded_at,
            entitlementGranted: Boolean(row.has_source && row.captured_at && !row.refunded_at),
        });
    }

    const folderOrders = await db.query<{
        id: string;
        folder_id: string;
        buyer_id: string;
        razorpay_order_id: string;
        razorpay_payment_id: string | null;
        price_paise: number;
        captured_at: Date | null;
        refunded_at: Date | null;
        educator_id: string;
        folder_name_snapshot: string;
        item_count: number;
        source_count: number;
    }>(`
        SELECT fp.id, fp.folder_id, fp.buyer_id, fp.razorpay_order_id, fp.razorpay_payment_id,
               fp.price_paise, fp.captured_at, fp.refunded_at, f.educator_id, fp.folder_name_snapshot,
               COALESCE(items.item_count, 0)::int AS item_count,
               COALESCE(items.source_count, 0)::int AS source_count
        FROM public.educator_note_folder_purchases fp
        JOIN public.educator_note_folders f ON f.id = fp.folder_id
        LEFT JOIN LATERAL (
            SELECT count(*)::int AS item_count,
                   count(*) FILTER (WHERE s.note_id IS NOT NULL OR a.note_id IS NOT NULL)::int AS source_count
            FROM public.educator_note_folder_purchase_items fpi
            LEFT JOIN public.educator_note_sources s ON s.note_id = fpi.note_id
            LEFT JOIN public.educator_note_approved_sources a ON a.note_id = fpi.note_id
            WHERE fpi.folder_purchase_id = fp.id
        ) items ON true
        ORDER BY fp.created_at DESC
        LIMIT 250
    `);

    for (const row of folderOrders.rows) {
        await syncMarketplaceOrderToFinance(db, {
            kind: "folder",
            sourceId: row.id,
            orderId: row.razorpay_order_id,
            paymentId: row.razorpay_payment_id,
            buyerId: row.buyer_id,
            creatorId: row.educator_id,
            productId: row.folder_id,
            productTitle: row.folder_name_snapshot,
            subject: "Bundle",
            pricePaise: Number(row.price_paise),
            capturedAt: row.captured_at,
            refundedAt: row.refunded_at,
            entitlementGranted: Boolean(row.captured_at && !row.refunded_at && row.item_count > 0 && row.item_count === row.source_count),
        });
    }

    // 2. Bounded read-only provider verification against Razorpay when enabled & requested
    let providerChecked = 0;
    let discrepanciesFound = 0;
    const config = options.checkRazorpayApi ? razorpayConfig() : null;
    if (config) {
        const candidates = await db.query<{
            id: string;
            provider_order_id: string;
            provider_payment_id: string | null;
            gross_amount_paise: string;
            status: string;
        }>(`
            SELECT id, provider_order_id, provider_payment_id, gross_amount_paise::text, status
            FROM orbix_finance.financial_transactions
            WHERE is_demo = false AND provider = 'razorpay' AND provider_order_id IS NOT NULL
              AND reconciliation_status IN ('unreconciled', 'pending_provider_confirmation')
            ORDER BY created_at DESC LIMIT 15
        `);
        for (const c of candidates.rows) {
            if (!razorpayOrderId(c.provider_order_id)) continue;
            providerChecked++;
            try {
                const body = await razorpayRequest<{ items?: RazorpayPayment[] }>(`/orders/${c.provider_order_id}/payments`, config);
                const payments = body.items ?? [];
                const captured = payments.find((p) => p.status === "captured");
                const expectedPaise = Number(c.gross_amount_paise);

                if (captured && Number(captured.amount) !== expectedPaise) {
                    discrepanciesFound++;
                    await db.query(
                        `INSERT INTO orbix_finance.reconciliation_cases (
                            case_ref, transaction_id, provider_order_id, provider_payment_id,
                            discrepancy_type, severity, status, expected_amount_paise, actual_amount_paise,
                            difference_paise, provider_evidence, recommended_steps
                        ) VALUES ($1, $2, $3, $4, 'amount_mismatch', 'critical', 'requires_investigation', $5, $6, $7, $8::jsonb,
                            'Captured amount in Razorpay differs from order price snapshot. Escalate before altering entitlement.')
                        ON CONFLICT (case_ref) DO UPDATE SET last_checked_at = NOW()`,
                        [
                            `REC-AMT-${c.provider_order_id.slice(-8).toUpperCase()}`,
                            c.id,
                            c.provider_order_id,
                            typeof captured.id === "string" ? captured.id : null,
                            expectedPaise,
                            Number(captured.amount ?? 0),
                            Number(captured.amount ?? 0) - expectedPaise,
                            JSON.stringify({ status: captured.status, currency: captured.currency, method: captured.method ?? null }),
                        ],
                    );
                } else if (captured && c.status === "created") {
                    discrepanciesFound++;
                    await db.query(
                        `INSERT INTO orbix_finance.reconciliation_cases (
                            case_ref, transaction_id, provider_order_id, provider_payment_id,
                            discrepancy_type, severity, status, expected_amount_paise, actual_amount_paise,
                            difference_paise, provider_evidence, recommended_steps
                        ) VALUES ($1, $2, $3, $4, 'captured_without_order', 'critical', 'requires_investigation', $5, $6, 0, $7::jsonb,
                            'Razorpay shows payment captured while internal order remains uncaptured. Reconcile webhook queue or confirm payment.')
                        ON CONFLICT (case_ref) DO UPDATE SET last_checked_at = NOW()`,
                        [
                            `REC-CAP-${c.provider_order_id.slice(-8).toUpperCase()}`,
                            c.id,
                            c.provider_order_id,
                            typeof captured.id === "string" ? captured.id : null,
                            expectedPaise,
                            Number(captured.amount ?? 0),
                            JSON.stringify({ status: captured.status, method: captured.method ?? null }),
                        ],
                    );
                } else {
                    await db.query(
                        `UPDATE orbix_finance.financial_transactions SET last_reconciled_at = NOW() WHERE id = $1`,
                        [c.id],
                    );
                }
            } catch {
                // Keep provider timeouts isolated per record
            }
        }
    }

    return {
        syncedNoteOrders: noteOrders.rows.length,
        syncedFolderOrders: folderOrders.rows.length,
        providerOrdersChecked: providerChecked,
        discrepanciesDetected: discrepanciesFound,
        providerConfigured: Boolean(razorpayConfig()),
        checkedAt: new Date().toISOString(),
        correlationId: requestId,
        triggeredByAdminId: adminId,
    };
}

export async function listCreatorFinancialStatements(db: PoolClient, limit = 50, page = 1) {
    const offset = (page - 1) * limit;
    const { rows } = await db.query(
        `SELECT e.id::text AS "creatorId",
                COALESCE(NULLIF(trim(concat_ws(' ', e.first_name, e.last_name)), ''), e.username) AS "creatorName",
                e.username,
                e.status AS "accountStatus",
                COUNT(t.id) FILTER (WHERE t.status IN ('captured','settled'))::int AS "capturedOrders",
                COUNT(t.id) FILTER (WHERE t.status = 'refunded')::int AS "refundedOrders",
                COALESCE(SUM(t.gross_amount_paise) FILTER (WHERE t.status IN ('captured','settled')), 0)::text AS "grossSalesPaise",
                COALESCE(SUM(t.commission_paise) FILTER (WHERE t.status IN ('captured','settled')), 0)::text AS "commissionPaise",
                COALESCE(SUM(t.processing_fee_paise) FILTER (WHERE t.status IN ('captured','settled')), 0)::text AS "processingFeePaise",
                COALESCE(SUM(t.tax_paise) FILTER (WHERE t.status IN ('captured','settled')), 0)::text AS "taxPaise",
                COALESCE(SUM(t.creator_earnings_paise) FILTER (WHERE t.status IN ('captured','settled')), 0)::text AS "accruedEarningsPaise",
                COALESCE(SUM(t.gross_amount_paise) FILTER (WHERE t.status = 'refunded'), 0)::text AS "refundedPaise",
                COALESCE(SUM(s.net_settled_paise) FILTER (WHERE s.status = 'settled'), 0)::text AS "settledPayoutPaise"
         FROM public.educator_accounts e
         LEFT JOIN orbix_finance.financial_transactions t ON t.creator_id = e.id
         LEFT JOIN orbix_finance.settlement_records s ON s.creator_id = e.id AND s.kind = 'creator_payout'
         GROUP BY e.id
         HAVING COUNT(t.id) > 0
         ORDER BY COALESCE(SUM(t.gross_amount_paise) FILTER (WHERE t.status IN ('captured','settled')), 0) DESC, e.created_at DESC
         LIMIT $1 OFFSET $2`,
        [limit + 1, offset],
    );
    return {
        rows: rows.slice(0, limit).map((r: any) => {
            const accrued = Number(r.accruedEarningsPaise);
            const settled = Number(r.settledPayoutPaise);
            return {
                creatorId: r.creatorId,
                creatorName: r.creatorName,
                username: r.username,
                accountStatus: r.accountStatus,
                capturedOrders: r.capturedOrders,
                refundedOrders: r.refundedOrders,
                grossSalesPaise: Number(r.grossSalesPaise),
                commissionPaise: Number(r.commissionPaise),
                processingFeePaise: Number(r.processingFeePaise),
                taxPaise: Number(r.taxPaise),
                accruedEarningsPaise: accrued,
                refundedPaise: Number(r.refundedPaise),
                settledPayoutPaise: settled,
                outstandingPayablePaise: Math.max(0, accrued - settled),
            };
        }),
        hasMore: rows.length > limit,
    };
}

export async function listSettlementsAndDisputes(db: PoolClient) {
    const [settlements, disputes] = await Promise.all([
        db.query(`SELECT id, settlement_ref AS "settlementRef", kind, provider, provider_settlement_id AS "providerSettlementId",
                         creator_id AS "creatorId", destination_masked AS "destinationMasked", currency,
                         gross_amount_paise::bigint AS "grossPaise", fee_paise::bigint AS "feePaise",
                         tax_paise::bigint AS "taxPaise", net_settled_paise::bigint AS "netSettledPaise",
                         status, reconciliation_status AS "reconciliationStatus", failure_reason AS "failureReason",
                         is_demo AS "isDemo", expected_at AS "expectedAt", settled_at AS "settledAt", created_at AS "createdAt"
                  FROM orbix_finance.settlement_records ORDER BY created_at DESC LIMIT 100`),
        db.query(`SELECT id, dispute_ref AS "disputeRef", provider_dispute_id AS "providerDisputeId",
                         transaction_id AS "transactionId", provider_payment_id AS "providerPaymentId",
                         currency, disputed_amount_paise::bigint AS "disputedPaise", status,
                         reason_summary AS "reasonSummary", evidence_due_at AS "evidenceDueAt",
                         related_ticket_id AS "relatedTicketId", internal_notes AS "internalNotes",
                         is_demo AS "isDemo", opened_at AS "openedAt", resolved_at AS "resolvedAt"
                  FROM orbix_finance.dispute_records ORDER BY evidence_due_at ASC NULLS LAST, opened_at DESC LIMIT 100`),
    ]);
    return {
        routeCapabilities: razorpayCapabilities(),
        settlements: settlements.rows.map((r: any) => ({
            ...r,
            grossPaise: Number(r.grossPaise),
            feePaise: Number(r.feePaise),
            taxPaise: Number(r.taxPaise),
            netSettledPaise: Number(r.netSettledPaise),
        })),
        disputes: disputes.rows.map((r: any) => ({ ...r, disputedPaise: Number(r.disputedPaise) })),
    };
}

export async function listReconciliationCases(db: PoolClient, status?: string) {
    const { rows } = await db.query(
        `SELECT r.id, r.case_ref AS "caseRef", r.transaction_id AS "transactionId",
                t.transaction_ref AS "transactionRef", r.provider_order_id AS "providerOrderId",
                r.discrepancy_type AS "discrepancyType", r.severity, r.status, r.currency,
                r.expected_amount_paise::bigint AS "expectedPaise", r.actual_amount_paise::bigint AS "actualPaise",
                r.difference_paise::bigint AS "differencePaise", r.provider_evidence AS "providerEvidence",
                r.recommended_steps AS "recommendedSteps", r.resolution_note AS "resolutionNote",
                r.is_demo AS "isDemo", r.last_checked_at AS "lastCheckedAt", r.resolved_at AS "resolvedAt", r.created_at AS "createdAt"
         FROM orbix_finance.reconciliation_cases r
         LEFT JOIN orbix_finance.financial_transactions t ON t.id = r.transaction_id
         WHERE ($1 = '' OR r.status = $1)
         ORDER BY CASE r.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, r.created_at DESC
         LIMIT 100`,
        [status || ""],
    );
    return rows.map((r: any) => ({
        ...r,
        expectedPaise: Number(r.expectedPaise),
        actualPaise: Number(r.actualPaise),
        differencePaise: Number(r.differencePaise),
    }));
}

export async function listRefundCases(db: PoolClient, status?: string) {
    const { rows } = await db.query(
        `SELECT rc.id, rc.refund_ref AS "refundRef", rc.transaction_id AS "transactionId",
                t.transaction_ref AS "transactionRef", rc.refund_type AS "refundType", rc.status,
                rc.currency, rc.original_captured_paise::bigint AS "originalCapturedPaise",
                rc.requested_amount_paise::bigint AS "requestedAmountPaise",
                rc.reason_category AS "reasonCategory", rc.reason_detail AS "reasonDetail",
                rc.related_ticket_id AS "relatedTicketId", rc.revoke_entitlement AS "revokeEntitlement",
                rc.creator_impact_paise::bigint AS "creatorImpactPaise", rc.fee_treatment AS "feeTreatment",
                rc.requested_by_admin_id::text AS "requestedByAdminId",
                rc.approved_by_admin_id::text AS "approvedByAdminId",
                rc.decision_note AS "decisionNote", rc.provider_status_detail AS "providerStatusDetail",
                rc.is_demo AS "isDemo", rc.requested_at AS "requestedAt", rc.approved_at AS "approvedAt",
                rc.completed_at AS "completedAt"
         FROM orbix_finance.refund_cases rc
         JOIN orbix_finance.financial_transactions t ON t.id = rc.transaction_id
         WHERE ($1 = '' OR rc.status = $1)
         ORDER BY rc.requested_at DESC LIMIT 100`,
        [status || ""],
    );
    return rows.map((r: any) => ({
        ...r,
        originalCapturedPaise: Number(r.originalCapturedPaise),
        requestedAmountPaise: Number(r.requestedAmountPaise),
        creatorImpactPaise: Number(r.creatorImpactPaise),
    }));
}

export async function createRefundCase(
    db: PoolClient,
    adminId: string,
    input: {
        transactionId: string;
        requestedAmountPaise: number;
        reasonCategory: string;
        reasonDetail: string;
        relatedTicketId?: string | null;
        revokeEntitlement?: boolean;
        idempotencyKey?: string;
    },
) {
    if (!Number.isSafeInteger(input.requestedAmountPaise) || input.requestedAmountPaise <= 0) {
        throw new BusinessModuleError(400, "INVALID_REFUND_AMOUNT", "Refund amount must be a positive integer in paise.");
    }
    const { rows: [txn] } = await db.query<{
        id: string;
        gross_amount_paise: string;
        status: string;
        provider_payment_id: string | null;
        commission_paise: string;
    }>(
        `SELECT id, gross_amount_paise::text, status, provider_payment_id, commission_paise::text
         FROM orbix_finance.financial_transactions WHERE id = $1::uuid FOR UPDATE`,
        [input.transactionId],
    );
    if (!txn) throw new BusinessModuleError(404, "TRANSACTION_NOT_FOUND", "Financial transaction not found.");
    if (!["captured", "partially_refunded"].includes(txn.status)) {
        throw new BusinessModuleError(409, "REFUND_INELIGIBLE", "Only captured or partially refunded transactions are eligible for refund review.");
    }
    const capturedPaise = Number(txn.gross_amount_paise);

    // Transactional reservation check against concurrent partial refunds
    const { rows: [reserved] } = await db.query<{ total: string }>(
        `SELECT COALESCE(SUM(requested_amount_paise), 0)::text AS total
         FROM orbix_finance.refund_cases
         WHERE transaction_id = $1::uuid AND status NOT IN ('rejected', 'failed')`,
        [txn.id],
    );
    const remainingPaise = capturedPaise - Number(reserved?.total ?? 0);
    if (input.requestedAmountPaise > remainingPaise) {
        throw new BusinessModuleError(
            409,
            "REFUND_EXCEEDS_REMAINING",
            `Requested refund (${formatPaiseToInr(input.requestedAmountPaise)}) exceeds remaining refundable amount (${formatPaiseToInr(remainingPaise)}).`,
        );
    }

    const idempotencyKey = input.idempotencyKey?.trim() || crypto.randomUUID();
    const refundType = input.requestedAmountPaise === capturedPaise ? "full" : "partial";
    const refundRef = `RFD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const creatorImpactPaise = Math.max(
        0,
        input.requestedAmountPaise - Math.round((Number(txn.commission_paise) * input.requestedAmountPaise) / capturedPaise),
    );

    const { rows: [created] } = await db.query(
        `INSERT INTO orbix_finance.refund_cases (
            refund_ref, transaction_id, provider_payment_id, idempotency_key,
            refund_type, status, original_captured_paise, requested_amount_paise,
            reason_category, reason_detail, related_ticket_id, revoke_entitlement,
            creator_impact_paise, requested_by_admin_id
        ) VALUES ($1, $2, $3, $4, $5, 'requested', $6, $7, $8, $9, $10, $11, $12, $13)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id, refund_ref AS "refundRef", status`,
        [
            refundRef,
            txn.id,
            txn.provider_payment_id,
            idempotencyKey,
            refundType,
            capturedPaise,
            input.requestedAmountPaise,
            input.reasonCategory.trim().slice(0, 48),
            input.reasonDetail.trim().slice(0, 1000),
            input.relatedTicketId || null,
            input.revokeEntitlement ?? true,
            creatorImpactPaise,
            adminId,
        ],
    );
    if (!created) {
        const { rows: [existing] } = await db.query(
            `SELECT id, refund_ref AS "refundRef", status FROM orbix_finance.refund_cases WHERE idempotency_key = $1`,
            [idempotencyKey],
        );
        return existing;
    }

    void recordAnalyticsEvent({
        eventName: "finance.refund.requested",
        subtitle: `Refund case ${refundRef} (${formatPaiseToInr(input.requestedAmountPaise)})`,
        severity: "info",
        actorType: "admin",
        actorRef: `adm:${adminId.slice(0, 8)}`,
        entityType: "refund_case",
        entityRef: refundRef,
        metadata: { amountPaise: input.requestedAmountPaise, currency: "INR", reasonCategory: input.reasonCategory },
    });

    return created;
}

export async function decideRefundCase(
    db: PoolClient,
    refundCaseId: string,
    adminId: string,
    decision: "approve" | "reject",
    decisionNote: string,
) {
    const { rows: [rc] } = await db.query<{
        id: string;
        refund_ref: string;
        status: string;
        requested_by_admin_id: string;
        requested_amount_paise: string;
    }>(
        `SELECT id, refund_ref, status, requested_by_admin_id, requested_amount_paise::text
         FROM orbix_finance.refund_cases WHERE id = $1::uuid FOR UPDATE`,
        [refundCaseId],
    );
    if (!rc) throw new BusinessModuleError(404, "REFUND_NOT_FOUND", "Refund case not found.");
    if (!["requested", "under_review"].includes(rc.status)) {
        throw new BusinessModuleError(409, "INVALID_STATE", `Refund case is already ${rc.status}.`);
    }
    if (decision === "approve" && rc.requested_by_admin_id === adminId) {
        throw new BusinessModuleError(
            403,
            "SELF_APPROVAL_FORBIDDEN",
            "Four-eyes control: an administrator cannot approve their own refund request. Another administrator must verify and approve.",
        );
    }

    const nextStatus = decision === "approve" ? "approved" : "rejected";
    await db.query(
        `UPDATE orbix_finance.refund_cases
         SET status = $2,
             approved_by_admin_id = CASE WHEN $2 = 'approved' THEN $3::uuid ELSE NULL END,
             rejected_by_admin_id = CASE WHEN $2 = 'rejected' THEN $3::uuid ELSE NULL END,
             decision_note = $4,
             approved_at = CASE WHEN $2 = 'approved' THEN NOW() ELSE NULL END,
             updated_at = NOW()
         WHERE id = $1::uuid`,
        [rc.id, nextStatus, adminId, decisionNote.trim().slice(0, 600)],
    );

    if (decision === "approve") {
        void recordAnalyticsEvent({
            eventName: "finance.refund.approved",
            subtitle: `Refund case ${rc.refund_ref} approved`,
            severity: "warning",
            actorType: "admin",
            actorRef: `adm:${adminId.slice(0, 8)}`,
            entityType: "refund_case",
            entityRef: rc.refund_ref,
            metadata: { amountPaise: Number(rc.requested_amount_paise), currency: "INR" },
        });
    }
    return { id: rc.id, refundRef: rc.refund_ref, status: nextStatus };
}

export async function submitApprovedRefundToProvider(db: PoolClient, refundCaseId: string) {
    const caps = razorpayCapabilities();
    if (!caps.configured || !caps.refundsEnabled) {
        throw new BusinessModuleError(
            409,
            "REFUND_EXECUTION_DISABLED",
            "Live Razorpay refund submission requires RAZORPAY_REFUNDS_ENABLED=true and verified provider configuration. Keep case approved for manual/dashboard execution.",
        );
    }

    const { rows: [rc] } = await db.query<{
        id: string;
        status: string;
        provider_payment_id: string | null;
        requested_amount_paise: string;
        idempotency_key: string;
    }>(
        `SELECT id, status, provider_payment_id, requested_amount_paise::text, idempotency_key
         FROM orbix_finance.refund_cases WHERE id = $1::uuid FOR UPDATE`,
        [refundCaseId],
    );
    if (!rc) throw new BusinessModuleError(404, "REFUND_NOT_FOUND", "Refund case not found.");
    if (rc.status !== "approved") {
        throw new BusinessModuleError(409, "APPROVAL_REQUIRED", "Refund case must receive four-eyes administrative approval before submission.");
    }
    if (!rc.provider_payment_id || !razorpayPaymentId(rc.provider_payment_id)) {
        throw new BusinessModuleError(409, "PROVIDER_PAYMENT_MISSING", "No verified Razorpay payment ID is attached to this transaction.");
    }

    const config = razorpayConfig()!;
    try {
        const providerRefund = await razorpayRequest<{ id?: string; status?: string }>(
            `/payments/${rc.provider_payment_id}/refund`,
            config,
            {
                amount: Number(rc.requested_amount_paise),
                notes: { idempotency_key: rc.idempotency_key },
            },
        );
        const status = providerRefund.status === "processed" ? "succeeded" : "processing";
        await db.query(
            `UPDATE orbix_finance.refund_cases
             SET status = $2, provider_refund_id = $3, provider_status_detail = $4, submitted_at = NOW(), updated_at = NOW()
             WHERE id = $1::uuid`,
            [rc.id, status, providerRefund.id ?? null, `Provider status: ${providerRefund.status ?? "submitted"}`],
        );
        return { id: rc.id, status, providerRefundId: providerRefund.id ?? null };
    } catch {
        await db.query(
            `UPDATE orbix_finance.refund_cases
             SET status = 'requires_reconciliation', provider_status_detail = 'Provider timeout or unknown outcome; reconcile before retrying.', updated_at = NOW()
             WHERE id = $1::uuid`,
            [rc.id],
        );
        throw new BusinessModuleError(502, "REFUND_OUTCOME_UNKNOWN", "Provider refund outcome is unknown; case moved to requires_reconciliation.");
    }
}

export async function listOperatingExpenses(db: PoolClient) {
    const [expenses, rates] = await Promise.all([
        db.query(`
            SELECT e.id, e.expense_ref AS "expenseRef", e.category, e.vendor, e.invoice_ref AS "invoiceRef",
                   e.source_type AS "sourceType", e.original_currency AS "originalCurrency",
                   e.original_amount_minor::bigint AS "originalAmountMinor",
                   e.amount_inr_paise::bigint AS "amountInrPaise",
                   COALESCE(adj.adj_paise, 0)::bigint AS "adjustmentsInrPaise",
                   e.period_start::text AS "periodStart", e.period_end::text AS "periodEnd",
                   e.recurrence, e.payment_status AS "paymentStatus", e.notes,
                   e.is_demo AS "isDemo", e.created_at AS "createdAt"
            FROM orbix_finance.operating_expenses e
            LEFT JOIN (
                SELECT expense_id, SUM(delta_inr_paise)::bigint AS adj_paise
                FROM orbix_finance.expense_adjustments GROUP BY expense_id
            ) adj ON adj.expense_id = e.id
            ORDER BY e.period_start DESC, e.created_at DESC LIMIT 200
        `),
        db.query(`
            SELECT id, from_currency AS "fromCurrency", to_currency AS "toCurrency",
                   rate_micros::bigint AS "rateMicros", rate_date::text AS "rateDate", source
            FROM orbix_finance.exchange_rates ORDER BY rate_date DESC LIMIT 50
        `),
    ]);

    return {
        expenses: expenses.rows.map((r: any) => ({
            ...r,
            originalAmountMinor: Number(r.originalAmountMinor),
            amountInrPaise: r.amountInrPaise !== null ? Number(r.amountInrPaise) : null,
            adjustmentsInrPaise: Number(r.adjustmentsInrPaise),
        })),
        exchangeRates: rates.rows.map((r: any) => ({ ...r, rateMicros: Number(r.rateMicros) })),
    };
}

export async function recordOperatingExpense(
    db: PoolClient,
    adminId: string,
    input: {
        category: ExpenseCategory;
        vendor: string;
        invoiceRef: string;
        sourceType: ExpenseSourceType;
        originalCurrency: string;
        originalAmountMinor: number;
        periodStart: string;
        periodEnd: string;
        recurrence: "one_time" | "monthly" | "quarterly" | "annual";
        notes?: string;
        exchangeRateId?: string | null;
    },
) {
    if (!Number.isSafeInteger(input.originalAmountMinor) || input.originalAmountMinor <= 0) {
        throw new BusinessModuleError(400, "INVALID_AMOUNT", "Expense amount must be a positive integer in minor units.");
    }
    const currency = input.originalCurrency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
        throw new BusinessModuleError(400, "INVALID_CURRENCY", "Use a 3-letter ISO currency code.");
    }

    let amountInrPaise: number | null = currency === "INR" ? input.originalAmountMinor : null;
    let rateId: string | null = null;
    if (currency !== "INR" && input.exchangeRateId) {
        const { rows: [rate] } = await db.query<{ id: string; from_currency: string; rate_micros: string }>(
            `SELECT id, from_currency, rate_micros::text FROM orbix_finance.exchange_rates WHERE id = $1::uuid`,
            [input.exchangeRateId],
        );
        if (!rate || rate.from_currency !== currency) {
            throw new BusinessModuleError(400, "INVALID_EXCHANGE_RATE", "Exchange rate record does not match the expense currency.");
        }
        rateId = rate.id;
        amountInrPaise = Number((BigInt(input.originalAmountMinor) * BigInt(rate.rate_micros)) / 1_000_000n);
    }

    const expenseRef = `EXP-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const inserted = await db.query<{ id: string; expenseRef: string }>(
        `INSERT INTO orbix_finance.operating_expenses (
            expense_ref, category, vendor, invoice_ref, source_type,
            original_currency, original_amount_minor, exchange_rate_id, amount_inr_paise,
            period_start, period_end, recurrence, payment_status, notes, recorded_by_admin_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11::date, $12, 'recorded', $13, $14)
        ON CONFLICT (vendor, invoice_ref) DO NOTHING
        RETURNING id, expense_ref AS "expenseRef"`,
        [
            expenseRef,
            input.category,
            input.vendor.trim().slice(0, 120),
            input.invoiceRef.trim().slice(0, 120),
            input.sourceType,
            currency,
            input.originalAmountMinor,
            rateId,
            amountInrPaise,
            input.periodStart,
            input.periodEnd,
            input.recurrence,
            input.notes ? input.notes.trim().slice(0, 500) : null,
            adminId,
        ],
    );
    if (!inserted.rows[0]) {
        throw new BusinessModuleError(409, "DUPLICATE_INVOICE", "An expense with this vendor and invoice reference is already recorded.");
    }

    if (amountInrPaise !== null && amountInrPaise > 0 && input.sourceType !== "estimate") {
        await postBalancedJournalEntry(db, {
            idempotencyKey: `expense:${inserted.rows[0].id}`,
            eventType: "expense.posted",
            sourceTable: "orbix_finance.operating_expenses",
            sourceId: inserted.rows[0].id,
            accountingPeriod: currentAccountingPeriod(new Date(input.periodStart)),
            actorType: "admin",
            actorRef: `adm:${adminId.slice(0, 8)}`,
            description: `${input.vendor.trim()} (${input.invoiceRef.trim()})`,
            lines: [
                { accountCode: "5020_OPERATING_EXPENSES", direction: "debit", amountMinor: amountInrPaise, memo: input.category },
                { accountCode: "1020_BANK_SETTLEMENT", direction: "credit", amountMinor: amountInrPaise, memo: `Expense recorded ${expenseRef}` },
            ],
        });
    }

    void recordAnalyticsEvent({
        eventName: "finance.expense.posted",
        subtitle: `${input.vendor} · ${currency} ${(input.originalAmountMinor / 100).toFixed(2)}`,
        actorType: "admin",
        actorRef: `adm:${adminId.slice(0, 8)}`,
        entityType: "operating_expense",
        entityRef: expenseRef,
        metadata: { category: input.category, sourceType: input.sourceType, amountMinor: input.originalAmountMinor, currency },
    });

    return inserted.rows[0];
}

export async function adjustOperatingExpense(
    db: PoolClient,
    expenseId: string,
    adminId: string,
    deltaInrPaise: number,
    reason: string,
) {
    if (!Number.isSafeInteger(deltaInrPaise) || deltaInrPaise === 0) {
        throw new BusinessModuleError(400, "INVALID_ADJUSTMENT", "Adjustment delta must be a non-zero integer in paise.");
    }
    const { rows: [exp] } = await db.query<{ id: string; expense_ref: string; amount_inr_paise: string | null }>(
        `SELECT id, expense_ref, amount_inr_paise::text FROM orbix_finance.operating_expenses WHERE id = $1::uuid`,
        [expenseId],
    );
    if (!exp) throw new BusinessModuleError(404, "EXPENSE_NOT_FOUND", "Operating expense record not found.");
    const { rows: [adj] } = await db.query(
        `INSERT INTO orbix_finance.expense_adjustments (expense_id, delta_inr_paise, reason, adjusted_by_admin_id)
         VALUES ($1, $2, $3, $4) RETURNING id, created_at AS "createdAt"`,
        [exp.id, deltaInrPaise, reason.trim().slice(0, 300), adminId],
    );
    return adj;
}

export async function listLedgerEntries(db: PoolClient, page = 1, limit = 50) {
    const offset = (page - 1) * limit;
    const [accounts, entries] = await Promise.all([
        db.query(`
            SELECT a.code, a.name, a.account_type AS "accountType", a.normal_side AS "normalSide", a.currency,
                   COALESCE(SUM(CASE WHEN p.direction = 'debit' THEN p.amount_minor ELSE 0 END), 0)::text AS "debitsPaise",
                   COALESCE(SUM(CASE WHEN p.direction = 'credit' THEN p.amount_minor ELSE 0 END), 0)::text AS "creditsPaise"
            FROM orbix_finance.ledger_accounts a
            LEFT JOIN orbix_finance.ledger_postings p ON p.account_code = a.code
            GROUP BY a.code
            ORDER BY a.code ASC
        `),
        db.query(
            `SELECT e.id, e.entry_number AS "entryNumber", e.event_type AS "eventType", e.source_table AS "sourceTable",
                    e.accounting_period AS "accountingPeriod", e.policy_version AS "policyVersion",
                    e.actor_type AS "actorType", e.description, e.reverses_entry_id AS "reversesEntryId",
                    e.is_demo AS "isDemo", e.posted_at AS "postedAt",
                    COALESCE(json_agg(json_build_object(
                        'accountCode', p.account_code, 'direction', p.direction,
                        'amountPaise', p.amount_minor::bigint, 'memo', p.memo
                    ) ORDER BY p.direction DESC), '[]'::json) AS postings
             FROM orbix_finance.ledger_journal_entries e
             LEFT JOIN orbix_finance.ledger_postings p ON p.journal_entry_id = e.id
             GROUP BY e.id
             ORDER BY e.entry_number DESC
             LIMIT $1 OFFSET $2`,
            [limit + 1, offset],
        ),
    ]);
    return {
        accounts: accounts.rows.map((a: any) => {
            const debits = Number(a.debitsPaise);
            const credits = Number(a.creditsPaise);
            return {
                ...a,
                debitsPaise: debits,
                creditsPaise: credits,
                netBalancePaise: a.normalSide === "debit" ? debits - credits : credits - debits,
            };
        }),
        entries: entries.rows.slice(0, limit),
        hasMore: entries.rows.length > limit,
    };
}

export async function exportFinanceTransactionsCsv(db: PoolClient, f: TransactionFilterInput): Promise<string> {
    const result = await listFinanceTransactions(db, { ...f, page: 1, limit: 1000 });
    const headers = [
        "Transaction Ref", "Type", "Order Ref", "Product", "Subject", "Amount (Paise)",
        "Commission (Paise)", "Processing Fee (Paise)", "Creator Earnings (Paise)",
        "Currency", "Method", "Status", "Reconciliation", "Entitlement", "Created At",
    ];
    const rows = result.rows.map((r) => [
        r.transactionRef, r.transactionType, r.orderRef ?? "", r.productTitle ?? "", r.subject ?? "",
        r.amountPaise, r.commissionPaise, r.processingFeePaise, r.creatorEarningsPaise,
        r.currency, r.paymentMethod, r.status, r.reconciliationStatus, r.entitlementState, r.createdAt,
    ]);
    return [headers, ...rows].map((line) => line.map((cell) => escapeCsvCell(cell)).join(",")).join("\r\n");
}
