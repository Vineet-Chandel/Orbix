import type { LiveActivityCategory } from "./contracts.js";

export interface EventTaxonomyEntry {
    eventName: string;
    category: LiveActivityCategory;
    source: "server" | "worker" | "client_rum" | "health_probe";
    defaultSeverity: "info" | "warning" | "error" | "critical";
    titleTemplate: string;
    allowedMetadataKeys: readonly string[];
    description: string;
}

export const ANALYTICS_EVENT_TAXONOMY: readonly EventTaxonomyEntry[] = [
    // Authentication & Sessions
    {
        eventName: "auth.user.signup",
        category: "auth",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "User account registered",
        allowedMetadataKeys: ["accountType", "authProvider", "utmSource", "utmMedium", "utmCampaign"],
        description: "Personal or Club account created in public.users.",
    },
    {
        eventName: "auth.user.signin",
        category: "auth",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "User signed in",
        allowedMetadataKeys: ["accountType", "loginMethod", "deviceType", "browser", "os", "countryCode", "isNewDevice", "riskLevel"],
        description: "Successful login creating a user_sessions entry.",
    },
    {
        eventName: "auth.user.signin_failed",
        category: "security",
        source: "server",
        defaultSeverity: "warning",
        titleTemplate: "User sign-in rejected",
        allowedMetadataKeys: ["accountType", "reason", "loginMethod"],
        description: "Rejected credential or challenge login attempt.",
    },
    {
        eventName: "auth.user.signout",
        category: "auth",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "User signed out",
        allowedMetadataKeys: ["accountType"],
        description: "Explicit session signout or refresh revocation.",
    },
    {
        eventName: "security.refresh_mismatch",
        category: "security",
        source: "server",
        defaultSeverity: "error",
        titleTemplate: "Suspicious refresh token rejected",
        allowedMetadataKeys: ["reason", "accountType"],
        description: "Refresh claim/session owner mismatch blocked by SEC-01.",
    },
    {
        eventName: "security.rate_limit_triggered",
        category: "security",
        source: "server",
        defaultSeverity: "warning",
        titleTemplate: "Rate limit triggered",
        allowedMetadataKeys: ["limiter", "namespace", "routeTemplate", "windowSeconds"],
        description: "Request throttled by Express/Redis rate limiter.",
    },
    {
        eventName: "security.unauthorized_request",
        category: "security",
        source: "server",
        defaultSeverity: "warning",
        titleTemplate: "Unauthorized admin/protected access rejected",
        allowedMetadataKeys: ["namespace", "routeTemplate", "statusCode", "reason"],
        description: "401/403 blocked access attempt.",
    },

    // Administration (Phase 1 audit bridge)
    {
        eventName: "admin.auth.signin",
        category: "admin",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Administrator session created",
        allowedMetadataKeys: ["outcome", "adminAuditEvent"],
        description: "Isolated administrator MFA verified and session minted.",
    },
    {
        eventName: "admin.auth.audit",
        category: "admin",
        source: "server",
        defaultSeverity: "warning",
        titleTemplate: "Administrator security audit event",
        allowedMetadataKeys: ["outcome", "adminAuditEvent"],
        description: "Security-relevant admin auth, password, MFA, or revocation event.",
    },

    // Users & Profiles
    {
        eventName: "users.onboarding.completed",
        category: "users",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Account onboarding completed",
        allowedMetadataKeys: ["accountType", "collegeVerified"],
        description: "Initial profile setup completed.",
    },
    {
        eventName: "college.verification.submitted",
        category: "users",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "College verification started",
        allowedMetadataKeys: ["provider", "institutionType"],
        description: "Student enrollment verification initiated.",
    },
    {
        eventName: "college.verification.completed",
        category: "users",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "College verification updated",
        allowedMetadataKeys: ["provider", "status", "institutionId"],
        description: "College verification approved, rejected, or invalidated.",
    },

    // Developer Platforms & Orbix Score
    {
        eventName: "developer.platform.connected",
        category: "developer",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Developer platform connected",
        allowedMetadataKeys: ["portal", "verified"],
        description: "Coding profile handle connected in user_links.",
    },
    {
        eventName: "developer.platform.synced",
        category: "developer",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Developer platform synchronized",
        allowedMetadataKeys: ["portal", "syncStatus", "durationMs"],
        description: "Platform adapter sync finished.",
    },
    {
        eventName: "orbix_score.recalculated",
        category: "orbix_score",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Orbix Score recalculated",
        allowedMetadataKeys: ["scoreVersion", "newScore", "previousScore", "rankChanged"],
        description: "Orbix Score v2.0.0 recomputed for a personal user.",
    },

    // Clubs, Events, Certificates
    {
        eventName: "club.verification.submitted",
        category: "clubs",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Club verification submitted",
        allowedMetadataKeys: ["clubCategory", "collegeState"],
        description: "New club application submitted for review.",
    },
    {
        eventName: "club.announcement.published",
        category: "clubs",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Club announcement published",
        allowedMetadataKeys: ["clubId", "scope"],
        description: "Verified club published announcement.",
    },
    {
        eventName: "event.published",
        category: "events",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Event published",
        allowedMetadataKeys: ["scope", "locationType", "isTeamEvent"],
        description: "Club event moved to published state.",
    },
    {
        eventName: "event.registration.created",
        category: "events",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Event registration completed",
        allowedMetadataKeys: ["status", "scope", "isTeamEvent"],
        description: "Participant registered for a club event.",
    },
    {
        eventName: "event.checkin.recorded",
        category: "events",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Event check-in recorded",
        allowedMetadataKeys: ["scope"],
        description: "Participant marked attended at event.",
    },
    {
        eventName: "certificate.batch.completed",
        category: "certificates",
        source: "worker",
        defaultSeverity: "info",
        titleTemplate: "Certificate batch finished",
        allowedMetadataKeys: ["successfulCount", "failedCount", "durationMs"],
        description: "Club certificate batch rendering job finished.",
    },
    {
        eventName: "certificate.verified",
        category: "certificates",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Certificate verification checked",
        allowedMetadataKeys: ["status", "verified"],
        description: "Public certificate verification endpoint queried.",
    },

    // Resume Intelligence
    {
        eventName: "resume.analysis.completed",
        category: "resumes",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Resume intelligence scored",
        allowedMetadataKeys: ["analyzerVersion", "overallScore", "sourceType", "status"],
        description: "7-dimension resume scoring completed.",
    },
    {
        eventName: "resume.analysis.failed",
        category: "resumes",
        source: "server",
        defaultSeverity: "error",
        titleTemplate: "Resume intelligence job failed",
        allowedMetadataKeys: ["analyzerVersion", "sourceType", "reason"],
        description: "Resume parsing or scoring encountered an error.",
    },

    // Educators, Marketplace & Payments
    {
        eventName: "creator.note.uploaded",
        category: "marketplace",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Creator uploaded notes",
        allowedMetadataKeys: ["format", "pricePaise", "status"],
        description: "Educator note uploaded and scanned.",
    },
    {
        eventName: "creator.upload.rejected",
        category: "marketplace",
        source: "server",
        defaultSeverity: "warning",
        titleTemplate: "Creator upload rejected by scanner",
        allowedMetadataKeys: ["reason", "format"],
        description: "ClamAV / PDF validation rejected an upload.",
    },
    {
        eventName: "payment.razorpay.captured",
        category: "payments",
        source: "server",
        defaultSeverity: "info",
        titleTemplate: "Marketplace payment captured",
        allowedMetadataKeys: ["itemType", "pricePaise", "currency"],
        description: "Authoritative Razorpay capture recorded in PostgreSQL.",
    },
    {
        eventName: "payment.razorpay.refunded",
        category: "payments",
        source: "server",
        defaultSeverity: "warning",
        titleTemplate: "Marketplace payment refunded",
        allowedMetadataKeys: ["itemType", "pricePaise", "currency"],
        description: "Razorpay refund processed.",
    },

    // Infrastructure, API & Background Jobs
    {
        eventName: "api.request.error",
        category: "infrastructure",
        source: "server",
        defaultSeverity: "error",
        titleTemplate: "HTTP 5xx API error",
        allowedMetadataKeys: ["namespace", "routeTemplate", "method", "statusCode", "durationMs"],
        description: "Unhandled or 5xx API response.",
    },
    {
        eventName: "api.request.slow",
        category: "infrastructure",
        source: "server",
        defaultSeverity: "warning",
        titleTemplate: "Slow API request (>1000ms)",
        allowedMetadataKeys: ["namespace", "routeTemplate", "method", "statusCode", "durationMs", "databaseMs", "queries"],
        description: "API request crossed slow latency threshold.",
    },
    {
        eventName: "job.email.failed",
        category: "jobs",
        source: "worker",
        defaultSeverity: "warning",
        titleTemplate: "Email delivery job failed",
        allowedMetadataKeys: ["priority", "errorCategory", "attempts", "provider"],
        description: "Email worker job failure or dead-letter transition.",
    },
    {
        eventName: "job.rollup.completed",
        category: "jobs",
        source: "worker",
        defaultSeverity: "info",
        titleTemplate: "Analytics rollup watermark advanced",
        allowedMetadataKeys: ["eventsProcessed", "durationMs"],
        description: "Incremental analytics aggregation worker cycle.",
    },
    {
        eventName: "infra.dependency.degraded",
        category: "infrastructure",
        source: "health_probe",
        defaultSeverity: "error",
        titleTemplate: "Dependency health degraded or unavailable",
        allowedMetadataKeys: ["dependency", "state", "latencyMs", "reason"],
        description: "Live probe detected degraded/unavailable infrastructure dependency.",
    },

    // Privacy-Safe Client RUM & Public Acquisition Telemetry
    {
        eventName: "rum.page.viewed",
        category: "users",
        source: "client_rum",
        defaultSeverity: "info",
        titleTemplate: "Public route view recorded",
        allowedMetadataKeys: ["routePattern", "referrerDomain", "utmSource", "utmMedium", "utmCampaign", "deviceType", "osFamily", "browserFamily", "foregroundMs"],
        description: "Coarse, cookie-free public route navigation & foreground duration.",
    },
    {
        eventName: "rum.web_vitals",
        category: "infrastructure",
        source: "client_rum",
        defaultSeverity: "info",
        titleTemplate: "Core Web Vitals sample received",
        allowedMetadataKeys: ["routePattern", "lcpMs", "inpMs", "cls", "ttfbMs", "deviceType"],
        description: "Real User Monitoring LCP, INP, CLS, TTFB measurement.",
    },
    {
        eventName: "rum.client_error",
        category: "infrastructure",
        source: "client_rum",
        defaultSeverity: "warning",
        titleTemplate: "Frontend unhandled error reported",
        allowedMetadataKeys: ["routePattern", "errorKind", "browserFamily", "deviceType"],
        description: "Sanitized unhandled JS error or promise rejection.",
    },
] as const;

export const ALLOWED_EVENT_MAP: ReadonlyMap<string, EventTaxonomyEntry> = new Map(
    ANALYTICS_EVENT_TAXONOMY.map((entry) => [entry.eventName, entry]),
);

export const PROHIBITED_METADATA_KEY_REGEX =
    /(email|phone|mobile|password|passwd|secret|token|jwt|otp|totp|cookie|authorization|csrf|address|roll_?number|raw_?user_?agent|ip_?address|signature|razorpay_?secret|payload|html_?body|answers|file|document_?path|bio|description)/i;

export const ALLOWED_CLIENT_RUM_EVENTS = new Set<string>([
    "rum.page.viewed",
    "rum.web_vitals",
    "rum.client_error",
]);
