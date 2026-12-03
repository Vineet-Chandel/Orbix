import type { PoolClient } from "pg";
import { query } from "../../database/client.js";
import { logServiceEvent } from "../../utils/serviceLog.js";
import { recordAnalyticsEvent } from "../adminAnalytics/analyticsEventService.js";

export const ADMIN_AUDIT_EVENTS = Object.freeze({
    PROVISIONED: "admin.provisioned",
    SIGNIN_ATTEMPTED: "admin.signin.attempted",
    PASSWORD_VERIFIED: "admin.password.verified",
    PASSWORD_FAILED: "admin.password.failed",
    RATE_LIMIT_TRIGGERED: "admin.rate_limit.triggered",
    INITIAL_PASSWORD_CHANGED: "admin.initial_password.changed",
    MFA_ENROLL_INITIATED: "admin.mfa.enroll_initiated",
    MFA_ENROLL_COMPLETED: "admin.mfa.enroll_completed",
    MFA_VERIFY_FAILED: "admin.mfa.verify_failed",
    MFA_VERIFY_SUCCEEDED: "admin.mfa.verify_succeeded",
    RECOVERY_CODE_CONSUMED: "admin.mfa.recovery_consumed",
    RECOVERY_CODES_ACKNOWLEDGED: "admin.mfa.recovery_acknowledged",
    SESSION_CREATED: "admin.session.created",
    SESSION_EXPIRED: "admin.session.expired",
    SESSION_REVOKED: "admin.session.revoked",
    SIGNOUT: "admin.signout",
    PASSWORD_RESET: "admin.password.reset",
    MFA_RESET: "admin.mfa.reset",
    DISABLED: "admin.account.disabled",
    ENABLED: "admin.account.enabled",
    UNAUTHORIZED_ACCESS: "admin.access.unauthorized",
} as const);

export type AdminAuditEventType = (typeof ADMIN_AUDIT_EVENTS)[keyof typeof ADMIN_AUDIT_EVENTS];
export type AdminAuditOutcome = "success" | "failure" | "blocked";

const SENSITIVE_KEY_PATTERN =
    /(password|passwd|hash|secret|token|otp|totp|recovery|qr|uri|manualentry|cookie|authorization|csrf)/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
    if (depth > 4) return "[TRUNCATED]";
    if (value === null || value === undefined) return undefined;
    if (typeof value === "boolean" || typeof value === "number") return value;
    if (typeof value === "string") {
        // Strip control characters and clamp length
        const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
        return cleaned.length > 240 ? `${cleaned.slice(0, 240)}...` : cleaned;
    }
    if (value instanceof Date) {
        return value.toISOString();
    }
    if (Array.isArray(value)) {
        return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
    }
    if (typeof value === "object") {
        const sanitized: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
            if (SENSITIVE_KEY_PATTERN.test(key)) {
                continue;
            }
            const cleanEntry = sanitizeValue(entry, depth + 1);
            if (cleanEntry !== undefined) {
                sanitized[key] = cleanEntry;
            }
        }
        return sanitized;
    }
    return String(value).slice(0, 120);
}

export function sanitizeAuditMetadata(metadata?: Record<string, unknown>): Record<string, unknown> {
    if (!metadata || typeof metadata !== "object") return {};
    return (sanitizeValue(metadata, 0) as Record<string, unknown>) || {};
}

export interface RecordAdminAuditParams {
    adminId?: string | null | undefined;
    eventType: AdminAuditEventType | string;
    outcome: AdminAuditOutcome;
    requestId?: string | null | undefined;
    clientIp?: string | null | undefined;
    userAgent?: string | null | undefined;
    metadata?: Record<string, unknown> | undefined;
}

function normalizeUserAgent(ua: string | null | undefined): string | null {
    if (!ua) return null;
    const cleaned = ua.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
    return cleaned ? cleaned.slice(0, 512) : null;
}

function normalizeIp(ip: string | null | undefined): string | null {
    if (!ip) return null;
    const cleaned = ip.replace(/^::ffff:/, "").replace(/[\u0000-\u001F\u007F]/g, "").trim();
    return cleaned ? cleaned.slice(0, 64) : null;
}

export async function recordAdminAuditEvent(
    params: RecordAdminAuditParams,
    dbClient?: PoolClient,
    emitTelemetry = true,
): Promise<void> {
    const cleanMeta = sanitizeAuditMetadata(params.metadata);
    const cleanIp = normalizeIp(params.clientIp);
    const cleanUa = normalizeUserAgent(params.userAgent);
    const cleanRequestId = params.requestId ? String(params.requestId).slice(0, 128) : null;

    const sql = `
        INSERT INTO orbix_admin.admin_audit_logs
            (admin_id, event_type, outcome, request_id, client_ip, user_agent, metadata)
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb);
    `;
    const values = [
        params.adminId || null,
        params.eventType,
        params.outcome,
        cleanRequestId,
        cleanIp,
        cleanUa,
        JSON.stringify(cleanMeta),
    ];

    try {
        if (dbClient) {
            await dbClient.query(sql, values);
        } else {
            await query(sql, values);
        }
    } catch (error) {
        logServiceEvent(
            "worker.start_failed",
            {
                component: "admin_audit_log",
                eventType: params.eventType,
                outcome: params.outcome,
                error: error instanceof Error ? error.message : "audit_insert_failed",
            },
            "error",
        );
        // Propagate only when inside an explicit DB transaction where audit persistence is mandatory
        if (dbClient) {
            throw error;
        }
    }

    logServiceEvent(
        "admin.audit",
        {
            eventType: params.eventType,
            outcome: params.outcome,
            ...(params.adminId ? { adminId: params.adminId } : {}),
            ...(cleanRequestId ? { requestId: cleanRequestId } : {}),
        },
        params.outcome === "blocked" ? "warn" : "info",
    );

    if (!emitTelemetry) return;

    const streamEventName =
        params.eventType === ADMIN_AUDIT_EVENTS.SESSION_CREATED ? "admin.auth.signin" : "admin.auth.audit";
    void recordAnalyticsEvent({
        eventName: streamEventName,
        subtitle: `${params.eventType} (${params.outcome})`,
        severity: params.outcome === "blocked" ? "warning" : params.outcome === "failure" ? "warning" : "info",
        actorType: "admin",
        actorRef: params.adminId ? `adm:${params.adminId.slice(0, 8)}` : null,
        correlationId: cleanRequestId,
        metadata: {
            outcome: params.outcome,
            adminAuditEvent: params.eventType,
        },
    });
}
