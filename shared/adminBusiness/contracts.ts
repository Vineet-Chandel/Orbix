import type { AdminTimezone, AnalyticsQueryWindow, KpiCardDTO } from "../adminAnalytics/contracts.js";

export type PublicAccountType = "personal" | "club" | "educator";

export const BUSINESS_WORKSPACES = [
    {
        id: "finance",
        label: "Finance & Transactions",
        route: "/admin/finance",
        description: "Orders, payments, creator liabilities, reconciliation, refunds, operating costs and ledger.",
    },
    {
        id: "support",
        label: "Customer Support",
        route: "/admin/support",
        description: "Unified helpdesk across Personal, Club and Creator accounts with SLA and incident correlation.",
    },
    {
        id: "announcements",
        label: "Announcements",
        route: "/admin/announcements",
        description: "Official Orbix platform communications, targeted broadcasts, schedules and delivery diagnostics.",
    },
    {
        id: "reports",
        label: "Reports",
        route: "/admin/reports",
        description: "Reproducible business intelligence snapshots, downloadable exports and scheduled summaries.",
    },
] as const;

export type BusinessWorkspaceId = (typeof BUSINESS_WORKSPACES)[number]["id"];

/* ============================================================================
 * MODULE 1 — FINANCE & TRANSACTIONS
 * ========================================================================== */

export type FinanceSectionView =
    | "overview"
    | "transactions"
    | "payments"
    | "orders"
    | "creator-earnings"
    | "settlements"
    | "refunds"
    | "disputes"
    | "reconciliation"
    | "expenses"
    | "ledger";

export type ReconciliationStatus =
    | "reconciled"
    | "unreconciled"
    | "requires_investigation"
    | "pending_provider_confirmation"
    | "resolution_in_progress"
    | "resolved";

export type RefundCaseStatus =
    | "requested"
    | "under_review"
    | "approved"
    | "rejected"
    | "submitted"
    | "processing"
    | "succeeded"
    | "failed"
    | "requires_reconciliation";

export type ExpenseSourceType = "provider_invoice" | "approved_manual" | "estimate";

export type ExpenseCategory =
    | "aws_ec2"
    | "database"
    | "redis"
    | "cloudinary"
    | "external_api"
    | "email_notifications"
    | "ai_services"
    | "domain_monitoring"
    | "operations_other";

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
    aws_ec2: "AWS EC2 & Compute",
    database: "Database Infrastructure",
    redis: "Redis & Queues",
    cloudinary: "Cloudinary Media",
    external_api: "External APIs (SheerID / Twilio / OAuth)",
    email_notifications: "Email & Notifications",
    ai_services: "AI Services (Gemini)",
    domain_monitoring: "Domains & Monitoring",
    operations_other: "Other Approved Expenses",
};

export interface FinanceChartBundle {
    id: string;
    title: string;
    subtitle?: string | undefined;
    kind:
        | "area"
        | "line"
        | "bar"
        | "horizontal_bar"
        | "donut"
        | "funnel"
        | "gauge"
        | "waterfall"
        | "treemap"
        | "boxplot"
        | "scatter"
        | "heatmap"
        | "sankey";
    unit?: "currency_paise" | "integer" | "percent" | "ms" | undefined;
    stacked?: boolean | undefined;
    xAxis?: string[] | undefined;
    yAxis?: string[] | undefined;
    series?: Array<{ name: string; data: Array<number | null>; color?: string | undefined; area?: boolean | undefined }> | undefined;
    items?: Array<{ name: string; value: number }> | undefined;
    waterfallSteps?: Array<{ label: string; value: number; kind: "increase" | "decrease" | "total" | "unavailable" }> | undefined;
    boxplotItems?: Array<{ label: string; stats: [number, number, number, number, number] }> | undefined;
    scatterSeries?: Array<{ name: string; points: number[][] }> | undefined;
    heatmapCells?: Array<[number, number, number | null]> | undefined;
    sankeyNodes?: Array<{ name: string }> | undefined;
    sankeyLinks?: Array<{ source: string; target: string; value: number }> | undefined;
    emptyReason?: string | undefined;
    drilldownHref?: string | undefined;
}

export interface FinanceOverviewDTO {
    generatedAt: string;
    window: AnalyticsQueryWindow;
    demoDataPresent: boolean;
    policySummary: {
        commissionConfigured: boolean;
        commissionBps: number;
        feePolicyNote: string;
        razorpayConfigured: boolean;
        razorpayMode: "live" | "test" | "unconfigured";
        razorpayRouteEnabled: boolean;
        razorpayRefundsEnabled: boolean;
        taxPolicyConfigured: boolean;
    };
    kpis: KpiCardDTO[];
    charts: FinanceChartBundle[];
    attentionCounts: {
        unreconciledTransactions: number;
        pendingCreatorSettlementsPaise: number;
        openRefundCases: number;
        openDisputes: number;
        gatewayState: "operational" | "degraded" | "not_configured";
    };
    metricCaveats: string[];
}

/* ============================================================================
 * MODULE 2 — CUSTOMER SUPPORT
 * ========================================================================== */

export const SUPPORT_CATEGORIES = [
    { id: "account_auth", label: "Account & Authentication", module: "users", description: "Login failure, MFA recovery, account security" },
    { id: "personal_profile", label: "Personal Profile", module: "users", description: "Incorrect information, profile visibility" },
    { id: "student_verification", label: "Student Verification", module: "users", description: "OCR failures, SheerID or college verification" },
    { id: "connected_profiles", label: "Connected Profiles", module: "connected-profiles", description: "GitHub, LeetCode or other coding profile verification failures" },
    { id: "orbix_score", label: "Orbix Score", module: "leaderboards", description: "Incorrect or outdated Orbix Score calculations" },
    { id: "leaderboards", label: "Leaderboards", module: "leaderboards", description: "Ranking and eligibility disputes" },
    { id: "clubs", label: "Clubs", module: "clubs", description: "Club verification, membership and workspace issues" },
    { id: "events", label: "Events", module: "events", description: "Event registration, attendance and stage eligibility" },
    { id: "certificates", label: "Certificates", module: "certificates", description: "Missing, delayed or incorrect certificates" },
    { id: "creator_workspace", label: "Creator Workspace", module: "creators", description: "Upload failures, preview errors, creator verification" },
    { id: "marketplace", label: "Marketplace", module: "marketplace", description: "Content quality, inaccessible purchased notes or bundles" },
    { id: "payments_refunds", label: "Payments & Refunds", module: "finance", description: "Failed payments, duplicate charges, refund requests" },
    { id: "bug_report", label: "Bug Reports", module: "technical", description: "Unexpected behavior and technical errors" },
    { id: "feature_request", label: "Feature Requests", module: "product", description: "Suggestions for improving Orbix" },
    { id: "security_privacy", label: "Security & Privacy", module: "security", description: "Compromised accounts, privacy concerns, data requests" },
    // Legacy aliases preserved for backward compatibility with existing migration 007 rows
    { id: "sync_issue", label: "Sync & Stats (Legacy)", module: "connected-profiles", description: "Portal sync latency or missing stats" },
    { id: "college_verification", label: "College & Club (Legacy)", module: "clubs", description: "Campus affiliation or club verification" },
    { id: "general_inquiry", label: "General Help", module: "general", description: "General platform questions" },
] as const;

export type SupportCategoryId = (typeof SUPPORT_CATEGORIES)[number]["id"];

export const PUBLIC_SUPPORT_CATEGORIES = SUPPORT_CATEGORIES.filter(
    (c) => !["sync_issue", "college_verification", "general_inquiry"].includes(c.id),
);

export const SUPPORT_PRIORITIES = ["low", "normal", "high", "critical"] as const;
export type SupportPriority = (typeof SUPPORT_PRIORITIES)[number];

export const SUPPORT_STATUSES = [
    "open",
    "acknowledged",
    "in_progress",
    "investigating",
    "waiting_on_user",
    "waiting_internal",
    "escalated",
    "resolved",
    "closed",
    "reopened",
] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const ALLOWED_SUPPORT_TRANSITIONS: Record<SupportStatus, readonly SupportStatus[]> = {
    open: ["acknowledged", "in_progress", "investigating", "waiting_on_user", "waiting_internal", "escalated", "resolved", "closed"],
    acknowledged: ["in_progress", "investigating", "waiting_on_user", "waiting_internal", "escalated", "resolved", "closed"],
    in_progress: ["investigating", "waiting_on_user", "waiting_internal", "escalated", "resolved", "closed"],
    investigating: ["in_progress", "waiting_on_user", "waiting_internal", "escalated", "resolved", "closed"],
    waiting_on_user: ["in_progress", "investigating", "waiting_internal", "escalated", "resolved", "closed"],
    waiting_internal: ["in_progress", "investigating", "waiting_on_user", "escalated", "resolved", "closed"],
    escalated: ["in_progress", "investigating", "waiting_on_user", "waiting_internal", "resolved", "closed"],
    resolved: ["reopened", "closed"],
    closed: ["reopened"],
    reopened: ["in_progress", "investigating", "waiting_on_user", "waiting_internal", "escalated", "resolved", "closed"],
};

export interface SlaTargetSnapshot {
    policyVersion: string;
    priority: string;
    category: string;
    firstResponseMinutes: number;
    resolutionMinutes: number;
    clockMode: "elapsed" | "business_hours";
    timezone: AdminTimezone;
    disclaimer: string;
}

/* ============================================================================
 * MODULE 3 — OFFICIAL ANNOUNCEMENTS
 * ========================================================================== */

export const OFFICIAL_ANNOUNCEMENT_TYPES = [
    { id: "platform_update", label: "Platform updates", defaultSeverity: "info", communicationClass: "product" },
    { id: "maintenance", label: "Maintenance", defaultSeverity: "warning", communicationClass: "essential" },
    { id: "incident", label: "Incident communication", defaultSeverity: "critical", communicationClass: "essential" },
    { id: "security_alert", label: "Security alerts", defaultSeverity: "critical", communicationClass: "essential" },
    { id: "marketplace_update", label: "Marketplace updates", defaultSeverity: "info", communicationClass: "marketing" },
    { id: "creator_announcement", label: "Creator announcements", defaultSeverity: "info", communicationClass: "product" },
    { id: "club_announcement", label: "Club announcements from Orbix", defaultSeverity: "info", communicationClass: "product" },
    { id: "educational_update", label: "Educational updates", defaultSeverity: "info", communicationClass: "marketing" },
    { id: "event_promotion", label: "Event promotion", defaultSeverity: "info", communicationClass: "marketing" },
    { id: "policy_update", label: "Policy updates", defaultSeverity: "warning", communicationClass: "essential" },
    { id: "general", label: "General communication", defaultSeverity: "info", communicationClass: "product" },
] as const;

export type OfficialAnnouncementType = (typeof OFFICIAL_ANNOUNCEMENT_TYPES)[number]["id"];
export type OfficialAnnouncementSeverity = "info" | "warning" | "critical";
export type OfficialAnnouncementStatus =
    | "draft"
    | "scheduled"
    | "publishing"
    | "published"
    | "partially_delivered"
    | "failed"
    | "expired"
    | "archived"
    | "canceled";

export type OfficialAnnouncementChannel =
    | "in_app_notification"
    | "official_feed"
    | "platform_banner"
    | "announcement_modal"
    | "email"
    | "push";

export interface AnnouncementAudienceRules {
    accountTypes: PublicAccountType[];
    verifiedOnly?: boolean;
    institutionIds?: string[];
    activeWithinDays?: number | null;
    marketplaceBuyersOnly?: boolean;
    excludeUserIds?: string[];
}

/* ============================================================================
 * MODULE 4 — REPORTS & BUSINESS INTELLIGENCE
 * ========================================================================== */

export const REPORT_CATALOG = [
    { id: "executive_business", label: "Executive Business Summary", domain: "overview", description: "Overall platform growth, revenue, engagement and operational risks." },
    { id: "daily_operations", label: "Daily Operations Report", domain: "overview", description: "Daily registrations, incidents, verification queues and pending support work." },
    { id: "user_growth", label: "User Growth Report", domain: "acquisition", description: "Acquisition, activation, account growth and retention cohorts." },
    { id: "personal_accounts", label: "Personal Account Report", domain: "personal", description: "Profile activity, Orbix Score distribution and feature adoption." },
    { id: "colleges_institutions", label: "College & Institution Report", domain: "colleges", description: "AISHE institution adoption, SheerID verifications and chapters." },
    { id: "clubs_report", label: "Clubs Report", domain: "clubs", description: "Club growth, credibility snapshots, activity and verification." },
    { id: "events_report", label: "Events Report", domain: "events", description: "Events, registrations, attendance and evaluation engagement." },
    { id: "creator_report", label: "Creator Report", domain: "creators", description: "Publishing activity, creator growth and recorded earnings." },
    { id: "marketplace_report", label: "Marketplace Report", domain: "marketplace", description: "Listings, reviews, sales, bundle mix and conversions." },
    { id: "financial_statement", label: "Financial Statement", domain: "finance", description: "Gross sales, refunds, liabilities, recorded expenses and contribution." },
    { id: "transaction_reconciliation", label: "Transaction & Reconciliation Report", domain: "finance", description: "Payments, settlements, refunds and reconciliation discrepancies." },
    { id: "certificates_report", label: "Certificates Report", domain: "certificates", description: "Issuance volume, verification checks, revocations and batch failures." },
    { id: "orbix_score_report", label: "Orbix Score Report", domain: "personal", description: "Score distribution, 6 pillars and ranking anomalies." },
    { id: "leaderboard_integrity", label: "Leaderboard Integrity Report", domain: "personal", description: "Ranking accuracy, eligibility and exclusion signals." },
    { id: "connected_profiles", label: "Connected Profiles Report", domain: "developer", description: "Ownership verification, sync freshness and 16 adapter health." },
    { id: "resume_intelligence", label: "Resume Intelligence Report", domain: "resumes", description: "7-dimension scoring adoption, latencies and failures." },
    { id: "infrastructure_report", label: "Infrastructure Report", domain: "infrastructure", description: "Runtime CPU, heap, disk, event loop lag and Redis health." },
    { id: "api_performance", label: "API Performance Report", domain: "api", description: "Latency p50/p95/p99, throughput, 4xx/5xx error rates." },
    { id: "database_report", label: "Database & Cache Report", domain: "database", description: "PostgreSQL pool saturation, query latencies and table growth." },
    { id: "security_report", label: "Security & Audit Report", domain: "security", description: "Authentication signals, rate limits, restrictions and admin audit activity." },
    { id: "customer_support", label: "Customer Support Report", domain: "support", description: "Ticket inflow, resolution times, SLA attainment and CSAT." },
    { id: "announcements_report", label: "Announcements Report", domain: "announcements", description: "Official broadcast delivery, unique reach, read rates and CTR." },
    { id: "data_quality", label: "Data Quality Report", domain: "data-quality", description: "Missing, stale and rejected analytics telemetry." },
    { id: "admin_operations", label: "Administrative Operations Report", domain: "admin", description: "Verification decisions, moderation and sensitive operations audit." },
] as const;

export type ReportTemplateId = (typeof REPORT_CATALOG)[number]["id"];
export type ReportOutputFormat = "pdf" | "xlsx" | "csv" | "json";
export type ReportJobStatus = "queued" | "running" | "completed" | "failed" | "canceled" | "expired";
export type ReportPeriodPreset =
    | "today"
    | "yesterday"
    | "last_7d"
    | "last_30d"
    | "last_90d"
    | "previous_month"
    | "previous_quarter"
    | "year_to_date"
    | "custom";

export const REPORT_BUILDER_SECTIONS = [
    { id: "executive_summary", label: "Executive summary" },
    { id: "users_growth", label: "Users & growth" },
    { id: "retention_engagement", label: "Retention & engagement" },
    { id: "clubs_events", label: "Clubs & events" },
    { id: "creators_marketplace", label: "Creators & marketplace" },
    { id: "finance_transactions", label: "Finance & transactions" },
    { id: "certificates", label: "Certificates" },
    { id: "leaderboards_profiles", label: "Leaderboards & connected profiles" },
    { id: "infrastructure_apis", label: "Infrastructure & APIs" },
    { id: "security", label: "Security" },
    { id: "customer_support", label: "Customer support" },
    { id: "announcements", label: "Announcements" },
    { id: "admin_operations", label: "Administrative operations" },
    { id: "data_quality", label: "Data quality" },
] as const;

export type ReportBuilderSectionId = (typeof REPORT_BUILDER_SECTIONS)[number]["id"];
