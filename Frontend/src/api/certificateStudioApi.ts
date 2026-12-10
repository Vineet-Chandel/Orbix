/**
 * Certificate Studio Frontend API Client
 */
import type {
    CertificateDesign,
    CertificateTemplateRecord,
    CertificateBatchRecord,
    BatchProgressInfo,
    CsvReconciliationResult,
    ReconciledCsvRow,
} from "../types/certificateStudio";

export type {
    CertificateDesign,
    CertificateTemplateRecord,
    CertificateBatchRecord,
    BatchProgressInfo,
    CsvReconciliationResult,
    ReconciledCsvRow,
};

export interface TemplateListResponse {
    success: boolean;
    systemTemplates: CertificateTemplateRecord[];
    clubTemplates: CertificateTemplateRecord[];
}

export interface CertificateTemplateActivity {
    recentlyViewedIds: string[];
    recentlyUsedIds: string[];
    usedOfficialIds: string[];
}

export interface CertificateTemplateRankings {
    trendingIds: string[];
    popularIds: string[];
}

export interface CertificateTemplateDiscovery
    extends CertificateTemplateActivity,
        CertificateTemplateRankings {}

async function fetchTemplateActivity<T>(path: string, clubId: string, method = "GET", signal?: AbortSignal): Promise<T> {
    const query = new URLSearchParams({ clubId });
    const response = await fetch(`/api/club/certificates/templates/${path}?${query}`, {
        method, credentials: "include", ...(signal ? { signal } : {}),
    });
    if (!response.ok) throw new Error("Could not load certificate template activity.");
    return response.json();
}

export function fetchCertificateTemplateActivity(clubId: string, signal?: AbortSignal) {
    return fetchTemplateActivity<CertificateTemplateActivity>("discovery/activity", clubId, "GET", signal);
}

export function fetchCertificateTemplateRankings(clubId: string, signal?: AbortSignal) {
    return fetchTemplateActivity<CertificateTemplateRankings>("discovery/trending", clubId, "GET", signal);
}

export function fetchCertificateTemplateDiscovery(clubId: string, signal?: AbortSignal) {
    return fetchTemplateActivity<CertificateTemplateDiscovery>("discovery", clubId, "GET", signal);
}

export function recordCertificateTemplateView(templateId: string, clubId: string) {
    return fetchTemplateActivity<{ recentlyViewedIds: string[] }>(`${encodeURIComponent(templateId)}/view`, clubId, "POST");
}

function certificateClubQuery(clubId?: string) {
    return clubId ? `?${new URLSearchParams({ clubId })}` : "";
}

export interface UploadBackgroundResponse {
    success: boolean;
    assetUrl: string;
    format: string;
    width?: number;
    height?: number;
    bytes: number;
    aspectRatio?: string;
    message: string;
}

export interface BatchIssuancePayload {
    templateId?: string | null;
    customDesign?: CertificateDesign | null;
    title: string;
    certificateType:
        | "participation"
        | "attendance"
        | "completion"
        | "winner"
        | "first_runner_up"
        | "second_runner_up"
        | "finalist"
        | "best_innovation"
        | "best_project"
        | "best_performer"
        | "speaker"
        | "mentor"
        | "judge"
        | "volunteer"
        | "organizer"
        | "excellence"
        | "merit"
        | "contributor"
        | "appreciation"
        | string;
    issuanceSource: "event" | "team" | "manual" | "csv";
    eventId?: string | null;
    teamId?: string | null;
    awardPosition?: string;
    description?: string;
    signerName?: string;
    signerRole?: string;
    issueDate?: string;
    metadata?: Record<string, any>;
    teamIssuanceMode?: "individual_only" | "team_only" | "both";
    teamSnapshots?: Array<{
        teamId: string;
        teamName: string;
        teamSlug?: string;
        members: Array<{
            userId?: string | null;
            isExternal?: boolean;
            name: string;
            username?: string;
            email?: string;
            role?: string;
            customPosition?: string;
        }>;
    }>;
    recipients: Array<{
        userId?: string;
        isExternal?: boolean;
        email?: string;
        name?: string;
        customName?: string;
        customRole?: string;
        customPosition?: string;
    }>;
    allowManualOverride?: boolean;
    overrideReason?: string;
    asyncMode?: boolean;
    idempotencyKey?: string;
}

export interface EventEligibilityReport {
    eventId: string;
    eventTitle: string;
    eventStartsAt: string | null;
    category: string;
    summary: {
        totalRegistrations: number;
        eligibleCount: number;
        verifiedAttendeesCount: number;
        ineligibleCount: number;
        manualReviewCount: number;
        missingInfoCount: number;
        teamEligibilityCount: number;
        alreadyIssuedCount: number;
    };
    eligibleRecipients: Array<{
        userId: string;
        registrationId: string;
        name: string;
        email: string;
        username: string;
        collegeName: string;
        status: string;
        checkedInAt: string | null;
        ticketCode: string;
        department?: string;
        yearOfStudy?: string;
        teamId?: string;
        teamName?: string;
        quizScore?: number;
        awardPosition?: string;
        alreadyHasCert: boolean;
    }>;
    ineligibleRecipients: Array<{
        userId: string;
        registrationId: string;
        name: string;
        email: string;
        username: string;
        status: string;
        checkedInAt: string | null;
        exclusionReason: string;
    }>;
    manualReviewCases: Array<{
        userId: string;
        name: string;
        email: string;
        issue: string;
        suggestedAction: string;
    }>;
}

export interface BatchIssuanceResult {
    success: boolean;
    batchId: string;
    totalRequested: number;
    successfulCount: number;
    skippedCount: number;
    failedCount: number;
    deduplicatedCount?: number;
    teamCertificatesCount?: number;
    individualCertificatesCount?: number;
    isAsync?: boolean;
    status?: string;
    issuedCertificates: Array<{
        id: string;
        isTeam?: boolean;
        teamId?: string;
        teamName?: string;
        recipientId: string | null;
        recipientName: string;
        credentialCode: string;
        sha256Hash?: string;
        claimToken?: string;
    }>;
    message: string;
}

export interface PublicVerificationResult {
    success: boolean;
    verified: boolean;
    status?: "valid" | "revoked" | "superseded" | "not_found";
    message?: string;
    certificate?: {
        id?: string;
        credentialCode: string;
        title: string;
        certificateType: string;
        recipientName: string;
        achievement?: string;
        issueDate: string;
        status?: "valid" | "revoked" | "superseded";
        version?: number;
        signerName?: string;
        signerRole?: string;
        description?: string;
        sha256Hash?: string;
        isRevoked: boolean;
        revokedAt?: string;
        revocationReason?: string;
        verificationCount: number;
        lastVerifiedAt?: string;
        signingMetadata?: {
            algorithm: string;
            infrastructure: string;
            isAsymmetricKms: boolean;
            kmsKeyId?: string;
        };
        supersededBy?: {
            credentialCode: string;
            issueDate: string;
            version: number;
        } | null;
        reissuedFrom?: {
            credentialCode: string;
            issueDate: string;
            version: number;
        } | null;
        clubName?: string;
        clubSlug?: string;
        collegeName?: string;
        clubLogoUrl?: string;
        eventTitle?: string;
        teamName?: string;
        isTeam?: boolean;
        teamMembers?: Array<{ name: string; role?: string; customPosition?: string; isCaptain?: boolean }>;
        memberCount?: number;
    };
}

export interface UserWalletItem {
    id: string;
    credentialCode: string;
    title: string;
    certificateType: string;
    recipientName: string;
    description: string;
    issueDate: string;
    status: "valid" | "revoked" | "superseded";
    version: number;
    sha256Hash: string;
    pdfUrl: string | null;
    previewUrl: string | null;
    isTeam: boolean;
    teamId: string | null;
    teamName?: string | null;
    teamSnapshot?: any;
    clubId: string;
    clubName: string;
    clubSlug: string;
    clubLogoUrl: string;
    collegeName: string;
    eventId: string | null;
    eventTitle?: string | null;
    signerName: string;
    signerRole: string;
    verificationUrl: string;
    isRevealed?: boolean;
    isSpoiler?: boolean;
    supersededBy?: {
        id: string;
        credentialCode: string;
    } | null;
    revocationReason?: string | null;
    revokedAt?: string | null;
}

export interface UserWalletResponse {
    success: boolean;
    certificates: UserWalletItem[];
    stats: {
        total: number;
        valid: number;
        teamAwards: number;
        uniqueClubs: number;
    };
}

function buildTemplateListQuery(category?: string, clubId?: string): string {
    const params = new URLSearchParams();
    if (category && category !== "all") params.append("category", category);
    if (clubId) params.set("clubId", clubId);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
}

/**
 * Lists templates (system templates + club-owned templates)
 */
export async function fetchCertificateTemplates(category?: string, clubId?: string, signal?: AbortSignal): Promise<TemplateListResponse> {
    const res = await fetch(`/api/club/certificates/templates${buildTemplateListQuery(category, clubId)}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        ...(signal ? { signal } : {}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load certificate templates.");
    return data;
}

/**
 * Lists official Orbix system templates (distributed slice for Templates for you)
 */
export async function fetchSystemCertificateTemplates(
    category?: string,
    clubId?: string,
    signal?: AbortSignal
): Promise<CertificateTemplateRecord[]> {
    const res = await fetch(`/api/club/certificates/templates/system${buildTemplateListQuery(category, clubId)}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        ...(signal ? { signal } : {}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load system templates.");
    return Array.isArray(data?.systemTemplates) ? data.systemTemplates : [];
}

/**
 * Lists club-owned templates (distributed slice for Continue designing)
 */
export async function fetchClubCertificateTemplates(
    category?: string,
    clubId?: string,
    signal?: AbortSignal
): Promise<CertificateTemplateRecord[]> {
    const res = await fetch(`/api/club/certificates/templates/club${buildTemplateListQuery(category, clubId)}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        ...(signal ? { signal } : {}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load club templates.");
    return Array.isArray(data?.clubTemplates) ? data.clubTemplates : [];
}

/**
 * Gets a single template by ID
 */
export async function fetchCertificateTemplate(templateId: string): Promise<CertificateTemplateRecord> {
    const res = await fetch(`/api/club/certificates/templates/${encodeURIComponent(templateId)}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load template.");
    return data.template;
}

/**
 * Creates a new club template
 */
export async function createCertificateTemplate(payload: {
    name: string;
    category?: string;
    design: CertificateDesign;
    backgroundAssetUrl?: string | null;
    backgroundFit?: "cover" | "contain" | "stretch";
    orientation?: "landscape" | "portrait";
    pageWidth?: number;
    pageHeight?: number;
    creationKey?: string;
}, clubId?: string, options?: { keepalive?: boolean }): Promise<CertificateTemplateRecord> {
    const body = JSON.stringify(payload);
    const res = await fetch(`/api/club/certificates/templates${certificateClubQuery(clubId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        keepalive: Boolean(options?.keepalive) && body.length < 60000,
        body,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to save certificate template.");
    return data.template;
}

/**
 * Updates a club-owned template
 */
export async function updateCertificateTemplate(
    templateId: string,
    payload: {
        name?: string;
        category?: string;
        design?: CertificateDesign;
        backgroundAssetUrl?: string | null;
        backgroundFit?: "cover" | "contain" | "stretch";
        status?: "draft" | "published" | "archived";
    },
    clubId?: string,
    options?: { keepalive?: boolean },
): Promise<CertificateTemplateRecord> {
    const body = JSON.stringify(payload);
    const res = await fetch(`/api/club/certificates/templates/${encodeURIComponent(templateId)}${certificateClubQuery(clubId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        keepalive: Boolean(options?.keepalive) && body.length < 60000,
        body,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
        const err = new Error(data?.message || "Failed to update template.") as Error & { status?: number };
        err.status = res.status;
        throw err;
    }
    return data.template;
}

/**
 * Duplicates any template into a club-owned copy
 */
export async function duplicateCertificateTemplate(
    templateId: string,
    customName?: string,
    options?: { clubId: string; reuseOfficial?: boolean },
): Promise<CertificateTemplateRecord> {
    const res = await fetch(`/api/club/certificates/templates/${encodeURIComponent(templateId)}/duplicate${certificateClubQuery(options?.clubId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ customName, reuseOfficial: options?.reuseOfficial }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to duplicate template.");
    return data.template;
}

/**
 * Renames a club template
 */
export async function renameCertificateTemplate(
    templateId: string,
    name: string,
    clubId?: string,
): Promise<CertificateTemplateRecord> {
    const res = await fetch(`/api/club/certificates/templates/${encodeURIComponent(templateId)}/rename${certificateClubQuery(clubId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to rename template.");
    return data.template;
}

/**
 * Archives a club template
 */
export async function archiveCertificateTemplate(templateId: string, clubId?: string): Promise<void> {
    const res = await fetch(`/api/club/certificates/templates/${encodeURIComponent(templateId)}${certificateClubQuery(clubId)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to delete template.");
}

/**
 * Uploads a background asset with strict sanitization
 */
export async function uploadCertificateBackground(file: File): Promise<UploadBackgroundResponse> {
    const formData = new FormData();
    formData.append("background", file);

    const res = await fetch("/api/club/certificates/upload-background", {
        method: "POST",
        credentials: "include",
        body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to upload background.");
    return data;
}

/**
 * Evaluates comprehensive participant eligibility for an event (Phase 10)
 */
export async function fetchEventEligibilityReport(
    eventId: string,
    category: string = "participation",
    teamId?: string
): Promise<EventEligibilityReport> {
    const params = new URLSearchParams();
    if (category) params.append("category", category);
    if (teamId) params.append("teamId", teamId);

    const res = await fetch(`/api/club/certificates/events/${encodeURIComponent(eventId)}/eligibility?${params.toString()}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load event eligibility report.");
    return data.report;
}

/**
 * Retrieves authoritative team membership roster for coordinator review before issuance (Phase 12)
 */
export async function fetchTeamRosterForReview(teamId: string, eventId?: string): Promise<{
    teamId: string;
    teamName: string;
    teamSlug: string;
    memberCount: number;
    members: Array<{
        id: string;
        userId?: string | null;
        isExternal: boolean;
        name: string;
        username?: string;
        email?: string;
        role: string;
        customPosition?: string;
    }>;
}> {
    const params = new URLSearchParams();
    if (eventId) params.append("eventId", eventId);
    const res = await fetch(`/api/club/certificates/teams/${encodeURIComponent(teamId)}/roster?${params.toString()}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to fetch team roster.");
    return data.team;
}

/**
 * Issues certificates in batch
 */
export async function issueCertificateBatch(payload: BatchIssuancePayload): Promise<BatchIssuanceResult> {
    const res = await fetch("/api/club/certificates/issue-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to issue certificate batch.");
    return data;
}

/**
 * Fetches batch history
 */
export async function fetchCertificateBatches(): Promise<CertificateBatchRecord[]> {
    const res = await fetch("/api/club/certificates/batches", {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load batches.");
    return data.batches || [];
}

/**
 * Fetches real-time async generation progress for a batch (Phase 13)
 */
export async function fetchBatchProgress(batchId: string, signal?: AbortSignal): Promise<BatchProgressInfo> {
    const res = await fetch(`/api/club/certificates/batches/${batchId}/progress`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        cache: "no-store",
        signal,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load batch progress.");
    return data.progress;
}

/**
 * Partial batch recovery: retries failed recipients in a batch (Phase 13)
 */
export async function retryFailedBatch(batchId: string): Promise<{ success: boolean; retriedCount: number; message?: string }> {
    const res = await fetch(`/api/club/certificates/batches/${batchId}/retry-failed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to retry batch.");
    return data;
}

/**
 * Aborts an active or queued batch, preventing unprocessed recipients from issuing (Phase 14)
 */
export async function cancelBatch(batchId: string): Promise<{ success: boolean; message: string; cancelledUnprocessedCount: number }> {
    const res = await fetch(`/api/club/certificates/batches/${batchId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to cancel batch.");
    return data;
}

/**
 * Fetches item-level error details for a batch (Phase 14)
 */
export async function fetchBatchErrors(batchId: string): Promise<{
    batchId: string;
    title: string;
    status: string;
    totalRecipients: number;
    successfulCount: number;
    failedCount: number;
    errors: Array<{ recipientName?: string; email?: string; error: string; timestamp: string }>;
}> {
    const res = await fetch(`/api/club/certificates/batches/${batchId}/errors`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to fetch batch errors.");
    return data;
}

/**
 * Downloads comprehensive generation audit report as CSV (Phase 14)
 */
export async function downloadBatchReportCsv(batchId: string): Promise<void> {
    const res = await fetch(`/api/club/certificates/batches/${batchId}/report?format=csv`, {
        credentials: "include",
    });
    if (!res.ok) throw new Error("Failed to download batch report.");
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `batch-${batchId}-audit-report.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
}

/**
 * Resumes an interrupted batch after worker failure (Phase 14)
 */
export async function resumeBatch(batchId: string): Promise<{ success: boolean; message: string; retriedCount: number }> {
    const res = await fetch(`/api/club/certificates/batches/${batchId}/resume`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to resume batch.");
    return data;
}

/**
 * Reconciles CSV recipient roster with campus directory and event registrations (Phase 14)
 */
export async function reconcileCsvRoster(params: {
    file?: File;
    csvText?: string;
    eventId?: string;
    customColumnMapping?: Record<string, string>;
}): Promise<CsvReconciliationResult> {
    let body: any;
    const headers: Record<string, string> = {};

    if (params.file) {
        const formData = new FormData();
        formData.append("file", params.file);
        if (params.eventId) formData.append("eventId", params.eventId);
        if (params.customColumnMapping) {
            formData.append("customColumnMapping", JSON.stringify(params.customColumnMapping));
        }
        body = formData;
    } else {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({
            csvText: params.csvText,
            eventId: params.eventId,
            customColumnMapping: params.customColumnMapping,
        });
    }

    const res = await fetch("/api/club/certificates/csv/reconcile", {
        method: "POST",
        headers,
        credentials: "include",
        body,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to reconcile CSV recipients.");
    return data.reconciliation;
}

/**
 * Downloads the official sanitized recipient CSV or XLSX template (Phase 13 & 14)
 */
export async function downloadSampleCsvTemplate(format: "csv" | "xlsx" = "csv"): Promise<Blob> {
    const res = await fetch(`/api/club/certificates/csv/sample-template?format=${format}`, {
        credentials: "include",
    });
    if (!res.ok) throw new Error(`Failed to download ${format.toUpperCase()} template.`);
    return await res.blob();
}

/**
 * Generates test PDF blob from design + sample data
 */
export async function previewSampleCertificate(
    design: CertificateDesign,
    sampleData?: any
): Promise<Blob> {
    const res = await fetch("/api/club/certificates/preview-sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ design, sampleData }),
    });
    if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.message || "Failed to render sample preview PDF.");
    }
    return res.blob();
}

/**
 * Public certificate verification
 */
export async function verifyCertificatePublic(credentialCode: string): Promise<PublicVerificationResult> {
    const res = await fetch(`/api/club/certificates/verify/${encodeURIComponent(credentialCode)}`, {
        headers: { "Content-Type": "application/json" },
    });
    const data = await res.json();
    return data;
}

/**
 * Revokes a certificate with reason
 */
export async function revokeCertificate(certificateId: string, reason: string): Promise<void> {
    const res = await fetch(`/api/club/certificates/${encodeURIComponent(certificateId)}/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to revoke certificate.");
}

/**
 * Marks student certificate notification as revealed
 */
export async function revealCertificateNotification(certificateId: string): Promise<void> {
    const res = await fetch(`/api/club/certificates/user/${encodeURIComponent(certificateId)}/reveal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to reveal certificate.");
}

export interface CertificateDashboardStats {
    totalCertificatesIssued: number;
    eventCertificates: number;
    manualCertificates: number;
    individualCertificates: number;
    teamCertificates: number;
    pendingIssuance: number;
    failedGenerations: number;
    revokedCertificates: number;
}

export async function fetchCertificateStats(): Promise<CertificateDashboardStats> {
    const res = await fetch("/api/club/certificates/stats", {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load dashboard metrics.");
    return data.stats;
}

export interface CertificateHistoryItem {
    id: string;
    recipientName: string;
    recipientEmail?: string;
    title: string;
    certificateType: string;
    credentialCode: string;
    signerName?: string;
    signerRole?: string;
    issueDate: string;
    isRevoked: boolean;
    revokedAt?: string;
    revocationReason?: string;
    verificationCount: number;
    sha256Hash?: string;
    pdfUrl?: string;
    createdAt: string;
    eventTitle?: string;
}

export interface CertificateHistoryResponse {
    success: boolean;
    certificates: CertificateHistoryItem[];
    pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
    };
}

export async function fetchCertificateHistory(params: {
    page?: number;
    limit?: number;
    search?: string;
    filter?: string;
    sortBy?: string;
}): Promise<CertificateHistoryResponse> {
    const qs = new URLSearchParams();
    if (params.page) qs.append("page", String(params.page));
    if (params.limit) qs.append("limit", String(params.limit));
    if (params.search) qs.append("search", params.search);
    if (params.filter) qs.append("filter", params.filter);
    if (params.sortBy) qs.append("sortBy", params.sortBy);

    const res = await fetch(`/api/club/certificates/history?${qs.toString()}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load issuance history.");
    return data;
}

export interface CertificateClubSettings {
    defaultSignerName: string;
    defaultSignerRole: string;
    defaultTitle: string;
    requireAttendance: boolean;
    verificationPublic: boolean;
    signatureAssetUrl?: string | null;
}

export async function fetchCertificateSettings(): Promise<CertificateClubSettings> {
    const res = await fetch("/api/club/certificates/settings", {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load settings.");
    return data.settings;
}

export async function updateCertificateSettings(
    settings: Partial<CertificateClubSettings>
): Promise<void> {
    const res = await fetch("/api/club/certificates/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(settings),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to update settings.");
}

// =========================================================================
// RECIPIENT DIRECTORY & CLAIM WORKFLOW (PHASE 11)
// =========================================================================

export interface RecipientDirectoryItem {
    id: string;
    name: string;
    username: string;
    email?: string;
    isEmailMasked?: boolean;
    avatarUrl?: string | null;
    collegeName?: string | null;
    roleBadge?: string;
    sourceCategory: "club_member" | "event_participant" | "team_member" | "orbix_user";
}

export interface ClubTeamDirectoryItem {
    teamId: string;
    teamName: string;
    teamSlug?: string;
    description?: string;
    memberCount: number;
    members: Array<{
        userId: string;
        name: string;
        username: string;
        email?: string;
        role: string;
    }>;
}

export interface RecipientDirectoryResponse {
    success: boolean;
    recipients: RecipientDirectoryItem[];
    teams?: ClubTeamDirectoryItem[];
}

export async function fetchRecipientDirectory(
    source: "all" | "orbix_user" | "username" | "club_members" | "event_participants" | "team_members" | "teams" = "all",
    query = ""
): Promise<RecipientDirectoryResponse> {
    const qs = new URLSearchParams();
    if (source) qs.append("source", source);
    if (query) qs.append("query", query);

    const res = await fetch(`/api/club/certificates/recipient-directory?${qs.toString()}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to search recipient directory.");
    return data;
}

export interface CertificateClaimDetails {
    id: string;
    title: string;
    certificateType: string;
    recipientName: string;
    recipientEmailMasked: string;
    description?: string;
    credentialCode: string;
    issueDate: string;
    claimStatus: "pending_claim" | "claimed" | "expired";
    claimExpiresAt: string;
    clubName: string;
    clubSlug: string;
    collegeName?: string;
    clubLogoUrl?: string;
    eventTitle?: string;
}

export async function fetchCertificateClaim(claimToken: string): Promise<CertificateClaimDetails> {
    const res = await fetch(`/api/club/certificates/claim/${encodeURIComponent(claimToken)}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to retrieve claim details.");
    return data.claim;
}

export async function claimCertificate(claimToken: string): Promise<{
    success: boolean;
    id: string;
    credentialCode: string;
    recipientName: string;
    title: string;
    message: string;
}> {
    const res = await fetch(`/api/club/certificates/claim/${encodeURIComponent(claimToken)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to claim certificate.");
    return data;
}

/**
 * Phase 16: User Certificate Wallet Fetcher
 */
export async function fetchUserCertificateWallet(params?: {
    clubId?: string;
    eventId?: string;
    status?: string;
    category?: string;
    query?: string;
    isTeam?: boolean;
}): Promise<UserWalletResponse> {
    const sp = new URLSearchParams();
    if (params?.clubId) sp.append("clubId", params.clubId);
    if (params?.eventId) sp.append("eventId", params.eventId);
    if (params?.status && params.status !== "all") sp.append("status", params.status);
    if (params?.category && params.category !== "all") sp.append("category", params.category);
    if (params?.query) sp.append("query", params.query);
    if (params?.isTeam !== undefined) sp.append("isTeam", String(params.isTeam));

    const res = await fetch(`/api/club/certificates/user/wallet?${sp.toString()}`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load certificate wallet.");
    return data;
}

/**
 * Phase 16: Administrative Certificate Reissue (creates version N+1)
 */
export async function reissueCertificate(
    certificateId: string,
    updates: {
        recipientName?: string;
        awardPosition?: string;
        description?: string;
        signerName?: string;
        signerRole?: string;
        reissueReason?: string;
    }
): Promise<{
    success: boolean;
    previousCertificateId: string;
    newCertificateId: string;
    newCredentialCode: string;
    newVersion: number;
    message: string;
}> {
    const res = await fetch(`/api/club/certificates/${encodeURIComponent(certificateId)}/reissue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(updates),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to reissue certificate.");
    return data;
}

/**
 * Phase 16: Certificate Audit History Trail
 */
export async function fetchCertificateAuditHistory(certificateId: string): Promise<any[]> {
    const res = await fetch(`/api/club/certificates/${encodeURIComponent(certificateId)}/audit-history`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || "Failed to load audit history.");
    return data.auditHistory || [];
}
