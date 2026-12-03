import type { AnalyticsQueryWindow, KpiCardDTO } from "../../../shared/adminAnalytics/contracts";
import type {
    ExpenseCategory,
    ExpenseSourceType,
    FinanceChartBundle,
    FinanceOverviewDTO,
    OfficialAnnouncementChannel,
    OfficialAnnouncementSeverity,
    OfficialAnnouncementType,
    ReportOutputFormat,
    ReportPeriodPreset,
    SupportPriority,
    SupportStatus,
} from "../../../shared/adminBusiness/contracts";
import { AdminApiRequestError, clearInMemoryAdminCsrf, ensureAdminCsrfToken } from "./adminAuthApi";
import type { AnalyticsFilterQuery } from "./adminPhase2Api";

const API = (import.meta.env?.VITE_API_BASE_URL || "/api").replace(/\/$/, "");

function buildQuery(params?: Record<string, string | number | boolean | null | undefined>): string {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params ?? {})) {
        if (v !== undefined && v !== null && v !== "") {
            q.set(k, String(v));
        }
    }
    return q.size ? `?${q}` : "";
}

async function bizRequest(
    path: string,
    opts: { method?: "GET" | "POST" | "PUT"; body?: unknown; signal?: AbortSignal } = {},
): Promise<Response> {
    const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
    const headers = new Headers({ Accept: "application/json" });
    if (method !== "GET") {
        headers.set("x-admin-csrf-token", await ensureAdminCsrfToken(false));
        if (opts.body !== undefined) {
            headers.set("Content-Type", "application/json");
        }
    }
    const timeout = AbortSignal.timeout(25_000);
    const res = await fetch(`${API}${path}`, {
        method,
        credentials: "include",
        cache: "no-store",
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    });
    if (!res.ok) {
        if (res.status === 401) clearInMemoryAdminCsrf();
        const err = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
        throw new AdminApiRequestError(err?.message ?? "Administrative business request failed.", res.status, err?.code);
    }
    return res;
}

async function bizJson<T>(
    path: string,
    opts: { method?: "GET" | "POST" | "PUT"; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
    const res = await bizRequest(path, opts);
    const parsed = (await res.json()) as { success: boolean; data: T; message?: string };
    if (!parsed.success) {
        throw new Error(parsed.message ?? "Administrative request failed.");
    }
    return parsed.data;
}

export async function downloadAdminFile(
    path: string,
    fallbackFilename: string,
    opts: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<void> {
    const res = await bizRequest(path, { method: opts.method ?? "GET", body: opts.body });
    const blob = await res.blob();
    const disp = res.headers.get("Content-Disposition") ?? "";
    const match = disp.match(/filename="([^"]+)"/i);
    const fileName = match?.[1] ?? fallbackFilename;
    const url = URL.createObjectURL(blob);
    try {
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        a.rel = "noopener noreferrer";
        document.body.appendChild(a);
        a.click();
        a.remove();
    } finally {
        URL.revokeObjectURL(url);
    }
}

function windowParams(filters: Partial<AnalyticsFilterQuery>) {
    return buildQuery({
        range: filters.range,
        from: filters.from,
        to: filters.to,
        timezone: filters.timezone,
        compare: filters.compare,
    });
}

/* ============================================================================
 * 1. FINANCE API
 * ========================================================================== */
export function fetchFinanceOverview(filters: Partial<AnalyticsFilterQuery>, signal?: AbortSignal) {
    return bizJson<FinanceOverviewDTO>(`/admin/finance/overview${windowParams(filters)}`, { signal });
}

export function fetchFinanceTransactions(
    params: {
        search?: string;
        status?: string;
        reconciliationStatus?: string;
        type?: string;
        paymentMethod?: string;
        page?: number;
        limit?: number;
    },
    signal?: AbortSignal,
) {
    return bizJson<{
        rows: Array<{
            id: string;
            transactionRef: string;
            transactionType: string;
            orderRef: string | null;
            providerOrderMasked: string | null;
            providerPaymentMasked: string | null;
            buyerRef: string | null;
            creatorRef: string | null;
            productTitle: string | null;
            subject: string | null;
            amountPaise: number;
            commissionPaise: number;
            processingFeePaise: number;
            creatorEarningsPaise: number;
            paymentMethod: string;
            status: string;
            reconciliationStatus: string;
            entitlementState: string;
            isDemo: boolean;
            createdAt: string;
        }>;
        hasMore: boolean;
    }>(`/admin/finance/transactions${buildQuery(params)}`, { signal });
}

export function fetchFinanceTransactionDetail(idOrRef: string, signal?: AbortSignal) {
    return bizJson<Record<string, any>>(`/admin/finance/transactions/${encodeURIComponent(idOrRef)}`, { signal });
}

export function exportFinanceTransactionsCsvFile(params: Record<string, string | undefined>) {
    return downloadAdminFile("/admin/finance/transactions/export", "orbix-finance-transactions.csv", {
        method: "POST",
        body: params,
    });
}

export function fetchFinanceCreators(signal?: AbortSignal) {
    return bizJson<Record<string, any>>("/admin/finance/creators", { signal });
}

export function fetchFinanceSettlements(signal?: AbortSignal) {
    return bizJson<{ settlements: any[]; disputes: any[]; razorpayCapabilities: Record<string, unknown> }>(
        "/admin/finance/settlements",
        { signal },
    );
}

export function fetchFinanceReconciliation(status?: string, signal?: AbortSignal) {
    return bizJson<Record<string, any>>(`/admin/finance/reconciliation${buildQuery({ status })}`, { signal });
}

export function runFinanceReconciliationJob(checkRazorpayApi = false) {
    return bizJson<Record<string, any>>("/admin/finance/reconciliation/run", {
        method: "POST",
        body: { checkRazorpayApi },
    });
}

export function fetchFinanceRefunds(status?: string, signal?: AbortSignal) {
    return bizJson<{ cases: any[]; razorpayRefundsEnabled: boolean }>(`/admin/finance/refunds${buildQuery({ status })}`, {
        signal,
    });
}

export function createFinanceRefundCase(payload: {
    transactionId: string;
    requestedAmountPaise: number;
    reasonCategory: string;
    reasonDetail: string;
    relatedTicketId?: string | null;
    revokeEntitlement?: boolean;
}) {
    return bizJson<{ id: string; refundRef: string; status: string }>("/admin/finance/refunds", {
        method: "POST",
        body: payload,
    });
}

export async function reauthenticateRefundAction(refundId: string, action: "decide_refund" | "submit_refund", password: string, code: string) {
    const res = await bizRequest(`/admin/finance/refunds/${encodeURIComponent(refundId)}/reauthenticate`, {
        method: "POST",
        body: { action, password, code },
    });
    const parsed = (await res.json()) as { success: boolean; proof: string };
    return parsed.proof;
}

export function decideFinanceRefundCase(
    refundId: string,
    payload: { decision: "approve" | "reject"; decisionNote: string; proof?: string },
) {
    return bizJson<Record<string, any>>(`/admin/finance/refunds/${encodeURIComponent(refundId)}/decide`, {
        method: "POST",
        body: payload,
    });
}

export function submitFinanceRefundProvider(refundId: string, proof: string) {
    return bizJson<Record<string, any>>(`/admin/finance/refunds/${encodeURIComponent(refundId)}/submit`, {
        method: "POST",
        body: { proof },
    });
}

export function fetchFinanceExpenses(signal?: AbortSignal) {
    return bizJson<{ expenses: any[]; exchangeRates: any[] }>("/admin/finance/expenses", { signal });
}

export function createOperatingExpenseRecord(payload: {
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
}) {
    return bizJson<{ id: string; expenseRef: string }>("/admin/finance/expenses", { method: "POST", body: payload });
}

export function adjustOperatingExpenseRecord(expenseId: string, deltaInrPaise: number, reason: string) {
    return bizJson<Record<string, any>>(`/admin/finance/expenses/${encodeURIComponent(expenseId)}/adjust`, {
        method: "POST",
        body: { deltaInrPaise, reason },
    });
}

export function fetchFinanceLedger(page = 1, signal?: AbortSignal) {
    return bizJson<{ accounts: any[]; entries: any[] }>(`/admin/finance/ledger?page=${page}`, { signal });
}

/* ============================================================================
 * 2. CUSTOMER SUPPORT API
 * ========================================================================== */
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

export function fetchSupportOverview(filters: Partial<AnalyticsFilterQuery>, signal?: AbortSignal) {
    return bizJson<SupportOverviewDTO>(`/admin/support/overview${windowParams(filters)}`, { signal });
}

export function fetchSupportTicketsList(
    params: {
        queue?: string;
        category?: string;
        priority?: string;
        status?: string;
        accountType?: string;
        slaState?: string;
        search?: string;
        limit?: number;
        offset?: number;
    },
    signal?: AbortSignal,
) {
    return bizJson<{ total: number; queueCounts: Record<string, number>; admins: any[]; tickets: any[] }>(
        `/admin/support/tickets${buildQuery(params)}`,
        { signal },
    );
}

export function fetchSupportTicketDetail(ticketId: string, signal?: AbortSignal) {
    return bizJson<Record<string, any>>(`/admin/support/tickets/${encodeURIComponent(ticketId)}`, { signal });
}

export function claimSupportTicketAction(ticketId: string, expectedVersion?: number) {
    return bizJson<Record<string, any>>(`/admin/support/tickets/${encodeURIComponent(ticketId)}/claim`, {
        method: "POST",
        body: { expectedVersion },
    });
}

export function assignSupportTicketAction(ticketId: string, targetAdminId: string | null, expectedVersion?: number) {
    return bizJson<Record<string, any>>(`/admin/support/tickets/${encodeURIComponent(ticketId)}/assign`, {
        method: "POST",
        body: { targetAdminId, expectedVersion },
    });
}

export function transitionSupportTicketAction(
    ticketId: string,
    payload: {
        nextStatus?: SupportStatus;
        priority?: SupportPriority;
        reason?: string;
        incidentId?: string | null;
        resolutionNote?: string;
        expectedVersion?: number;
    },
) {
    return bizJson<Record<string, any>>(`/admin/support/tickets/${encodeURIComponent(ticketId)}/transition`, {
        method: "POST",
        body: payload,
    });
}

export function postSupportReplyAction(
    ticketId: string,
    payload: { message: string; nextStatus?: SupportStatus; notifyEmail?: boolean; expectedVersion?: number },
) {
    return bizJson<Record<string, any>>(`/admin/support/tickets/${encodeURIComponent(ticketId)}/reply`, {
        method: "POST",
        body: { ...payload, idempotencyKey: crypto.randomUUID() },
    });
}

export function addSupportInternalNoteAction(ticketId: string, note: string) {
    return bizJson<Record<string, any>>(`/admin/support/tickets/${encodeURIComponent(ticketId)}/notes`, {
        method: "POST",
        body: { note },
    });
}

export function exportSupportTicketsCsvFile() {
    return downloadAdminFile("/admin/support/tickets/export", "orbix-support-tickets.csv", { method: "POST" });
}

export function fetchSupportIntelligence(filters: Partial<AnalyticsFilterQuery>, signal?: AbortSignal) {
    return bizJson<Record<string, any>>(`/admin/support/intelligence${windowParams(filters)}`, { signal });
}

export function saveSupportIncident(payload: {
    id?: string;
    title: string;
    summary?: string;
    affectedService: string;
    deploymentRef?: string;
    severity?: "low" | "medium" | "high" | "critical";
    status?: "investigating" | "identified" | "monitoring" | "resolved";
    ticketIds?: string[];
}) {
    return bizJson<Record<string, any>>("/admin/support/incidents", { method: "POST", body: payload });
}

export function fetchSupportSettings(signal?: AbortSignal) {
    return bizJson<{ slaPolicies: any[]; cannedResponses: any[]; kbArticles: any[] }>("/admin/support/settings", {
        signal,
    });
}

export function saveSlaPolicySetting(payload: {
    priority: "low" | "normal" | "high" | "critical";
    category?: string;
    firstResponseMinutes: number;
    resolutionMinutes: number;
    clockMode: "elapsed" | "business_hours";
}) {
    return bizJson<Record<string, any>>("/admin/support/settings/sla", { method: "POST", body: payload });
}

export function saveCannedResponseSetting(payload: {
    slug: string;
    title: string;
    category: string;
    bodyTemplate: string;
    isActive?: boolean;
}) {
    return bizJson<Record<string, any>>("/admin/support/settings/canned-responses", { method: "POST", body: payload });
}

export function saveKbArticleSetting(payload: {
    slug: string;
    category: string;
    question: string;
    answer: string;
    isPublished?: boolean;
}) {
    return bizJson<Record<string, any>>("/admin/support/settings/kb", { method: "POST", body: payload });
}

/* ============================================================================
 * 3. OFFICIAL ANNOUNCEMENTS API
 * ========================================================================== */
export function fetchAnnouncementsOverview(filters: Partial<AnalyticsFilterQuery>, signal?: AbortSignal) {
    return bizJson<{
        generatedAt: string;
        window: AnalyticsQueryWindow;
        demoDataPresent: boolean;
        kpis: KpiCardDTO[];
        charts: FinanceChartBundle[];
        campaignPerformanceTable: any[];
        announcements: any[];
        templates: any[];
        metricCaveats: string[];
    }>(`/admin/announcements/overview${windowParams(filters)}`, { signal });
}

export function estimateAnnouncementAudienceApi(audienceRules: unknown, announcementType: OfficialAnnouncementType) {
    return bizJson<{
        eligibleCount: number;
        suppressedCount: number;
        byAccountType: Record<"personal" | "club" | "educator", number>;
    }>("/admin/announcements/estimate-audience", {
        method: "POST",
        body: { audienceRules, announcementType },
    });
}

export function saveAnnouncementDraftApi(
    id: string | undefined,
    payload: {
        internalName?: string;
        title: string;
        bodyMarkdown: string;
        announcementType: OfficialAnnouncementType;
        severity?: OfficialAnnouncementSeverity;
        audienceRules: unknown;
        channels: OfficialAnnouncementChannel[];
        ctaLabel?: string | null;
        ctaUrl?: string | null;
        dismissible?: boolean;
        priority?: number;
        expiresAt?: string | null;
        timezone?: "Asia/Kolkata" | "UTC";
    },
) {
    if (id) {
        return bizJson<{ announcement: any; totalEligible: number; suppressedCount: number }>(
            `/admin/announcements/${encodeURIComponent(id)}`,
            { method: "PUT", body: payload },
        );
    }
    return bizJson<{ announcement: any; totalEligible: number; suppressedCount: number }>("/admin/announcements", {
        method: "POST",
        body: payload,
    });
}

export function fetchAnnouncementDetailApi(id: string, signal?: AbortSignal) {
    return bizJson<{ announcement: any; revisions: any[]; deliveryBreakdown: any[]; sampleDeliveries: any[] }>(
        `/admin/announcements/${encodeURIComponent(id)}`,
        { signal },
    );
}

export async function reauthenticateAnnouncementPublish(id: string, password: string, code: string) {
    const res = await bizRequest(`/admin/announcements/${encodeURIComponent(id)}/reauthenticate`, {
        method: "POST",
        body: { password, code },
    });
    const parsed = (await res.json()) as { success: boolean; proof: string };
    return parsed.proof;
}

export function approveAnnouncementBroadcastApi(id: string) {
    return bizJson<any>(`/admin/announcements/${encodeURIComponent(id)}/approve`, { method: "POST", body: {} });
}

export function publishOrScheduleAnnouncementApi(
    id: string,
    payload: { mode: "publish_now" | "schedule"; scheduledFor?: string; proof?: string },
) {
    return bizJson<any>(`/admin/announcements/${encodeURIComponent(id)}/publish`, { method: "POST", body: payload });
}

export function sendAnnouncementTestPreviewApi(id: string) {
    return bizJson<{ sent: boolean; htmlPreview: string; note?: string }>(
        `/admin/announcements/${encodeURIComponent(id)}/test-preview`,
        { method: "POST", body: {} },
    );
}

export function transitionAnnouncementApi(id: string, action: "cancel" | "archive" | "retry") {
    return bizJson<Record<string, any>>(`/admin/announcements/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
        body: {},
    });
}

export function exportAnnouncementsCsvFile() {
    return downloadAdminFile("/admin/announcements/export", "orbix-official-announcements.csv", { method: "POST" });
}

/* ============================================================================
 * 4. REPORTS & BI API
 * ========================================================================== */
export function fetchReportsOverview(filters: Partial<AnalyticsFilterQuery>, signal?: AbortSignal) {
    return bizJson<{
        generatedAt: string;
        window: AnalyticsQueryWindow;
        demoDataPresent: boolean;
        catalog: any[];
        builderSections: any[];
        kpis: KpiCardDTO[];
        charts: FinanceChartBundle[];
        reports: any[];
        schedules: any[];
    }>(`/admin/reports/overview${windowParams(filters)}`, { signal });
}

export function requestReportJobApi(payload: {
    templateSlug: string;
    name?: string;
    sections?: string[];
    periodPreset: ReportPeriodPreset;
    customFrom?: string;
    customTo?: string;
    comparePrevious?: boolean;
    timezone?: "Asia/Kolkata" | "UTC";
    outputFormat: ReportOutputFormat;
    narrativeNotes?: string;
    runImmediately?: boolean;
}) {
    return bizJson<{ request: any; completed: any }>("/admin/reports/jobs", { method: "POST", body: payload });
}

export function runReportJobNowApi(reportId: string) {
    return bizJson<any>(`/admin/reports/jobs/${encodeURIComponent(reportId)}/run`, { method: "POST", body: {} });
}

export function cancelReportJobApi(reportId: string) {
    return bizJson<any>(`/admin/reports/jobs/${encodeURIComponent(reportId)}/cancel`, { method: "POST", body: {} });
}

export function downloadReportArtifactFile(reportId: string, fallbackName: string) {
    return downloadAdminFile(`/admin/reports/jobs/${encodeURIComponent(reportId)}/download`, fallbackName, { method: "GET" });
}

export function saveReportScheduleApi(payload: {
    id?: string;
    name: string;
    templateSlug: string;
    frequency: "daily" | "weekly" | "monthly" | "quarterly" | "annual";
    outputFormat: ReportOutputFormat;
    timezone?: "Asia/Kolkata" | "UTC";
    status?: "active" | "paused" | "canceled";
    deliveryMode?: "admin_link" | "in_console_only";
    emailDeliveryEnabled?: boolean;
}) {
    return bizJson<any>("/admin/reports/schedules", { method: "POST", body: payload });
}
