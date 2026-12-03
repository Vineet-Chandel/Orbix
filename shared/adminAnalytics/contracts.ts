export const ANALYTICS_SECTIONS = [
    { slug: "overview", label: "Executive Overview", group: "product_growth", summary: "Cross-platform KPI scorecard, net growth, adoption, and system health." },
    { slug: "acquisition", label: "Acquisition & Attribution", group: "product_growth", summary: "Signups, landing traffic, referrers, UTM campaigns, and device mix." },
    { slug: "users", label: "Users & Identity", group: "product_growth", summary: "Personal, Club, and Creator identity totals, verification states, and geography." },
    { slug: "engagement", label: "Engagement & Usage", group: "product_growth", summary: "DAU/WAU/MAU, foreground session telemetry, and feature adoption." },
    { slug: "retention", label: "Retention & Cohorts", group: "product_growth", summary: "Signup-to-activity cohort matrix, stickiness, and mature cohort completion." },

    { slug: "personal", label: "Orbix Score & Personal", group: "domain_modules", summary: "Orbix Score v2.0.0 distributions, 6 pillar averages, leaderboards, and privacy posture." },
    { slug: "developer", label: "Developer Platforms", group: "domain_modules", summary: "16 coding platform adapters, ownership verification, sync health, and errors." },
    { slug: "colleges", label: "Colleges & Verification", group: "domain_modules", summary: "AISHE institution directory, SheerID verification funnel, and college chapters." },
    { slug: "clubs", label: "Clubs & Credibility", group: "domain_modules", summary: "Club onboarding, Bayesian credibility snapshots, scopes, and announcements." },
    { slug: "events", label: "Events & Lifecycle", group: "domain_modules", summary: "Publishing, registrations, stage funnels, evaluations, likes, and internal/external shares." },
    { slug: "certificates", label: "Certificates & Credentials", group: "domain_modules", summary: "Batch rendering throughput, issuance, revocations, and public verifications." },
    { slug: "resumes", label: "Resume Intelligence", group: "domain_modules", summary: "7-dimension scoring engine v3.0.0, OCR/Gemini analyses, and profile sync reviews." },
    { slug: "creators", label: "Educators & Creators", group: "domain_modules", summary: "11 social platforms, creator verifications, subscribers, and profile views." },
    { slug: "marketplace", label: "Notes Marketplace", group: "domain_modules", summary: "Published notes, folders, previews, likes, shares, and ClamAV upload screening." },
    { slug: "finance", label: "Payments & Finance", group: "domain_modules", summary: "Razorpay note/folder orders, captures, refunds, AOV, and commission gaps." },

    { slug: "frontend", label: "Frontend & Web Vitals", group: "technical_ops", summary: "Real User Monitoring for LCP, INP, CLS, TTFB, route latency, and client JS errors." },
    { slug: "api", label: "API Performance", group: "technical_ops", summary: "Endpoint throughput, status codes, error rate, and p50/p95/p99 latency distributions." },
    { slug: "infrastructure", label: "Infrastructure & Runtime", group: "technical_ops", summary: "Node.js heap, event loop lag, OS CPU/memory, disk headroom, and cache hit ratio." },
    { slug: "database", label: "Database & Pool Health", group: "technical_ops", summary: "PostgreSQL pool saturation, query timing histograms, slow statements, and table growth." },
    { slug: "integrations", label: "External Integrations", group: "technical_ops", summary: "Probed dependency states across Redis, Razorpay, Resend/SMTP, SheerID, and providers." },
    { slug: "security", label: "Security & Abuse", group: "technical_ops", summary: "Auth failure spikes, rate-limit triggers, admin session audit logs, and risk flags." },
    { slug: "notifications", label: "Notifications & Messaging", group: "technical_ops", summary: "In-app notifications, read rates, club/workspace messaging, and help tickets." },
    { slug: "jobs", label: "Queues & Background Jobs", group: "technical_ops", summary: "BullMQ queues, outbox campaigns, email DLQ, and analytics rollup watermarks." },
    { slug: "data-quality", label: "Data Quality & Freshness", group: "technical_ops", summary: "Ingestion volume, schema rejections, rollup watermark lag, and telemetry completeness." },
] as const;

export type AnalyticsSectionSlug = (typeof ANALYTICS_SECTIONS)[number]["slug"];
export type AnalyticsSectionGroup = (typeof ANALYTICS_SECTIONS)[number]["group"];

export const ANALYTICS_SECTION_SLUGS = ANALYTICS_SECTIONS.map((s) => s.slug) as readonly AnalyticsSectionSlug[];

export type MetricStatus =
    | "implemented_and_verified"
    | "implemented_not_verified"
    | "requires_historical_data"
    | "requires_external_integration"
    | "not_applicable"
    | "blocked";

export type HealthState = "operational" | "degraded" | "unavailable" | "unknown" | "not_configured";

export type LiveActivityCategory =
    | "auth"
    | "users"
    | "clubs"
    | "events"
    | "certificates"
    | "developer"
    | "orbix_score"
    | "resumes"
    | "marketplace"
    | "payments"
    | "infrastructure"
    | "security"
    | "admin"
    | "jobs";

export const LIVE_ACTIVITY_CATEGORIES: readonly { id: LiveActivityCategory; label: string }[] = [
    { id: "auth", label: "Authentication" },
    { id: "users", label: "Users" },
    { id: "clubs", label: "Clubs" },
    { id: "events", label: "Events" },
    { id: "certificates", label: "Certificates" },
    { id: "developer", label: "Developer Profiles" },
    { id: "orbix_score", label: "Orbix Score" },
    { id: "resumes", label: "Resume Intelligence" },
    { id: "marketplace", label: "Marketplace" },
    { id: "payments", label: "Payments" },
    { id: "infrastructure", label: "Infrastructure" },
    { id: "security", label: "Security" },
    { id: "admin", label: "Administration" },
    { id: "jobs", label: "Background Jobs" },
];

export type DateRangePreset = "24h" | "7d" | "30d" | "90d" | "custom";
export type AdminTimezone = "Asia/Kolkata" | "UTC";
export type MetricUnit = "integer" | "percent" | "currency_paise" | "ms" | "ratio" | "score" | "bytes" | "rate_per_min";

export interface PeriodDelta {
    current: number | null;
    previous: number | null;
    absoluteDelta: number | null;
    percentDelta: number | null;
    percentDisplay: string;
    zeroBaseline: boolean;
    trend: "up" | "down" | "flat" | "unavailable";
}

export interface KpiCardDTO {
    id: string;
    metricId: string;
    label: string;
    value: number | null;
    formattedValue: string;
    unit: MetricUnit;
    status: MetricStatus;
    delta: PeriodDelta;
    footnote?: string;
    higherIsBetter?: boolean;
}

export interface DependencyHealthDTO {
    id: string;
    name: string;
    category: "core" | "queue" | "payment" | "email" | "verification" | "storage" | "developer" | "security";
    state: HealthState;
    configured: boolean;
    latencyMs: number | null;
    checkedAt: string;
    summary: string;
    details?: Record<string, string | number | boolean | null>;
}

export interface AttentionItemDTO {
    id: string;
    severity: "critical" | "warning" | "info";
    title: string;
    summary: string;
    domain: AnalyticsSectionSlug;
    metricValue: string;
    detectedAt: string;
    correlatedSignals: string[];
    actionHref: string;
}

export interface LiveActivityEventDTO {
    streamId: string;
    sequenceId: number;
    eventId: string;
    eventName: string;
    category: LiveActivityCategory;
    severity: "info" | "warning" | "error" | "critical";
    title: string;
    subtitle: string;
    actorType: "personal" | "club" | "educator" | "admin" | "anonymous" | "system";
    actorRef: string | null;
    entityType: string | null;
    entityRef: string | null;
    route: string | null;
    statusCode: number | null;
    durationMs: number | null;
    correlationId: string | null;
    source: "server" | "worker" | "client_rum" | "health_probe";
    occurredAt: string;
    metadata: Record<string, string | number | boolean | null>;
}

export interface LiveSummaryDTO {
    onlineUsers: number;
    onlineUsersDefinition: string;
    activeUserSessions: number;
    activeEducatorSessions: number;
    activeAdminSessions: number;
    requestsPerMin: number;
    eventsPerMin: number;
    errorsPerMin: number;
    jobsRunning: number;
    dlqOpenCount: number;
    sampledAt: string;
}

export interface AnalyticsQueryWindow {
    preset: DateRangePreset;
    fromIso: string;
    toIso: string;
    prevFromIso: string;
    prevToIso: string;
    granularity: "hour" | "day";
    timezone: AdminTimezone;
    compare: boolean;
}

export function computePeriodDelta(
    current: number | null,
    previous: number | null,
    precision = 1,
): PeriodDelta {
    if (current === null || !Number.isFinite(current)) {
        return {
            current: null,
            previous: previous !== null && Number.isFinite(previous) ? previous : null,
            absoluteDelta: null,
            percentDelta: null,
            percentDisplay: "—",
            zeroBaseline: false,
            trend: "unavailable",
        };
    }

    if (previous === null || !Number.isFinite(previous)) {
        return {
            current,
            previous: null,
            absoluteDelta: null,
            percentDelta: null,
            percentDisplay: "No baseline",
            zeroBaseline: false,
            trend: "flat",
        };
    }

    const absoluteDelta = current - previous;
    if (previous === 0) {
        if (current === 0) {
            return {
                current,
                previous,
                absoluteDelta: 0,
                percentDelta: 0,
                percentDisplay: "0.0%",
                zeroBaseline: true,
                trend: "flat",
            };
        }
        return {
            current,
            previous,
            absoluteDelta,
            percentDelta: null,
            percentDisplay: "New from 0",
            zeroBaseline: true,
            trend: current > 0 ? "up" : "down",
        };
    }

    const rawPct = ((current - previous) / Math.abs(previous)) * 100;
    const rounded = Number(rawPct.toFixed(precision));
    const sign = rounded > 0 ? "+" : "";
    return {
        current,
        previous,
        absoluteDelta,
        percentDelta: rounded,
        percentDisplay: `${sign}${rounded.toFixed(precision)}%`,
        zeroBaseline: false,
        trend: rounded > 0 ? "up" : rounded < 0 ? "down" : "flat",
    };
}

export function formatPaiseToInr(paise: number | null): string {
    if (paise === null || !Number.isFinite(paise)) return "—";
    const inr = paise / 100;
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
    }).format(inr);
}

export function formatMetricValue(value: number | null, unit: MetricUnit): string {
    if (value === null || !Number.isFinite(value)) return "—";
    switch (unit) {
        case "currency_paise":
            return formatPaiseToInr(value);
        case "percent":
            return `${value.toFixed(2)}%`;
        case "ms":
            return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
        case "score":
            return value.toLocaleString("en-IN", { maximumFractionDigits: 1 });
        case "ratio":
            return `${(value * 100).toFixed(1)}%`;
        case "bytes": {
            if (value < 1024) return `${Math.round(value)} B`;
            if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
            if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
            return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
        }
        case "rate_per_min":
            return `${value.toLocaleString("en-IN", { maximumFractionDigits: 1 })}/min`;
        case "integer":
        default:
            return Math.round(value).toLocaleString("en-IN");
    }
}

export function isValidAnalyticsSection(slug: string | undefined): slug is AnalyticsSectionSlug {
    return typeof slug === "string" && (ANALYTICS_SECTION_SLUGS as readonly string[]).includes(slug);
}
