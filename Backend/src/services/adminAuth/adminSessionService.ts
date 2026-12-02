import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { pool, query } from "../../database/client.js";
import { recordAdminAuditEvent, ADMIN_AUDIT_EVENTS } from "./adminAuditService.js";
import { getAdminAuthConfig, type AdminAuthConfig } from "./adminConfig.js";

export type AdminChallengePurpose =
    | "password_change_required"
    | "mfa_enroll_required"
    | "mfa_verify_required"
    | "mfa_reenroll_required"
    | "recovery_ack_required";

export interface AdminChallengeRecord {
    id: string;
    adminId: string;
    purpose: AdminChallengePurpose;
    failedAttempts: number;
    expiresAt: Date;
    email: string;
    username: string;
    firstName: string;
    lastName: string;
    isActive: boolean;
    mustChangePassword: boolean;
    passwordHash: string;
    mfaEnrolled: boolean;
}

export interface ValidatedAdminSession {
    sessionId: string;
    adminId: string;
    email: string;
    username: string;
    firstName: string;
    lastName: string;
    lastLoginAt: string | null;
    sessionCreatedAt: string;
    lastActivityAt: string;
    expiresAt: string;
    idleTimeoutSeconds: number;
}

export function generateOpaqueAdminToken(): string {
    return crypto.randomBytes(32).toString("base64url"); // 256 bits entropy
}

export function hashOpaqueAdminToken(rawToken: string): string {
    return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export async function issueAdminChallenge(
    params: {
        adminId: string;
        purpose: AdminChallengePurpose;
        clientIp?: string | null | undefined;
        userAgent?: string | null | undefined;
        config?: AdminAuthConfig;
    },
    dbClient?: PoolClient,
): Promise<{ challengeId: string; rawToken: string; expiresAt: Date; purpose: AdminChallengePurpose }> {
    const config = params.config ?? getAdminAuthConfig();
    const rawToken = generateOpaqueAdminToken();
    const tokenHash = hashOpaqueAdminToken(rawToken);
    const expiresAt = new Date(Date.now() + config.challengeTtlSeconds * 1000);

    const exec = async (client: PoolClient) => {
        // Only one unconsumed challenge exists per admin at a time to stop parallel challenge branching
        await client.query(
            `UPDATE orbix_admin.admin_auth_challenges
             SET consumed_at = NOW()
             WHERE admin_id = $1 AND consumed_at IS NULL;`,
            [params.adminId],
        );

        const inserted = await client.query<{ id: string }>(
            `INSERT INTO orbix_admin.admin_auth_challenges
                (admin_id, challenge_token_hash, purpose, client_ip, user_agent, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id;`,
            [
                params.adminId,
                tokenHash,
                params.purpose,
                params.clientIp || null,
                params.userAgent ? params.userAgent.slice(0, 512) : null,
                expiresAt,
            ],
        );

        return {
            challengeId: inserted.rows[0]!.id,
            rawToken,
            expiresAt,
            purpose: params.purpose,
        };
    };

    if (dbClient) {
        return exec(dbClient);
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await exec(client);
        await client.query("COMMIT");
        return result;
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
    } finally {
        client.release();
    }
}

export async function loadActiveAdminChallenge(
    rawToken: string | undefined,
    expectedPurposes?: AdminChallengePurpose[],
): Promise<AdminChallengeRecord | null> {
    if (!rawToken || typeof rawToken !== "string" || rawToken.length < 32 || rawToken.length > 256) {
        return null;
    }
    const tokenHash = hashOpaqueAdminToken(rawToken);
    const res = await query(
        `SELECT c.id,
                c.admin_id,
                c.purpose,
                c.failed_attempts,
                c.expires_at,
                c.consumed_at,
                a.email,
                a.username,
                a.first_name,
                a.last_name,
                a.is_active,
                a.disabled_at,
                a.must_change_password,
                a.password_hash,
                COALESCE(m.is_enrolled, false) AS mfa_enrolled
         FROM orbix_admin.admin_auth_challenges c
         JOIN orbix_admin.admin_accounts a ON a.id = c.admin_id
         LEFT JOIN orbix_admin.admin_mfa m ON m.admin_id = a.id
         WHERE c.challenge_token_hash = $1
         LIMIT 1;`,
        [tokenHash],
    );

    const row = res.rows[0];
    if (!row) return null;
    if (row.consumed_at) return null;
    if (new Date(row.expires_at).getTime() <= Date.now()) return null;
    if (!row.is_active || row.disabled_at) return null;
    if (expectedPurposes && !expectedPurposes.includes(row.purpose)) {
        return null;
    }

    return {
        id: row.id,
        adminId: row.admin_id,
        purpose: row.purpose,
        failedAttempts: Number(row.failed_attempts || 0),
        expiresAt: new Date(row.expires_at),
        email: row.email,
        username: row.username,
        firstName: row.first_name,
        lastName: row.last_name,
        isActive: Boolean(row.is_active),
        mustChangePassword: Boolean(row.must_change_password),
        passwordHash: row.password_hash,
        mfaEnrolled: Boolean(row.mfa_enrolled),
    };
}

export async function consumeAdminChallengeAtomically(
    challengeId: string,
    expectedPurposes: AdminChallengePurpose[],
    dbClient: PoolClient,
): Promise<boolean> {
    const res = await dbClient.query(
        `UPDATE orbix_admin.admin_auth_challenges
         SET consumed_at = NOW()
         WHERE id = $1
           AND purpose = ANY($2::varchar[])
           AND consumed_at IS NULL
           AND expires_at > NOW()
         RETURNING id;`,
        [challengeId, expectedPurposes],
    );
    return (res.rowCount ?? 0) === 1;
}

export async function incrementChallengeFailure(
    challengeId: string,
    maxAttempts: number,
): Promise<{ exhausted: boolean }> {
    const res = await query(
        `UPDATE orbix_admin.admin_auth_challenges
         SET failed_attempts = failed_attempts + 1,
             consumed_at = CASE WHEN failed_attempts + 1 >= $2 THEN NOW() ELSE consumed_at END
         WHERE id = $1 AND consumed_at IS NULL
         RETURNING failed_attempts, consumed_at;`,
        [challengeId, maxAttempts],
    );
    const row = res.rows[0];
    return {
        exhausted: !row || Boolean(row.consumed_at),
    };
}

export async function createAdminSession(
    params: {
        adminId: string;
        clientIp?: string | null | undefined;
        userAgent?: string | null | undefined;
        requestId?: string | null | undefined;
        config?: AdminAuthConfig;
    },
    dbClient?: PoolClient,
): Promise<{ sessionId: string; rawToken: string; expiresAt: Date; idleTimeoutSeconds: number }> {
    const config = params.config ?? getAdminAuthConfig();
    const rawToken = generateOpaqueAdminToken();
    const tokenHash = hashOpaqueAdminToken(rawToken);
    const expiresAt = new Date(Date.now() + config.sessionAbsoluteTimeoutSeconds * 1000);

    const executor = dbClient ?? { query };
    const inserted = await executor.query(
        `INSERT INTO orbix_admin.admin_sessions
            (admin_id, token_hash, expires_at, client_ip, user_agent)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, created_at, expires_at;`,
        [
            params.adminId,
            tokenHash,
            expiresAt,
            params.clientIp || null,
            params.userAgent ? params.userAgent.slice(0, 512) : null,
        ],
    );

    const sessionId = inserted.rows[0]!.id as string;
    await recordAdminAuditEvent(
        {
            adminId: params.adminId,
            eventType: ADMIN_AUDIT_EVENTS.SESSION_CREATED,
            outcome: "success",
            requestId: params.requestId,
            clientIp: params.clientIp,
            userAgent: params.userAgent,
            metadata: { sessionId, absoluteExpiresAt: expiresAt.toISOString() },
        },
        dbClient,
    );

    return {
        sessionId,
        rawToken,
        expiresAt,
        idleTimeoutSeconds: config.sessionIdleTimeoutSeconds,
    };
}

export async function validateAdminSessionToken(
    rawToken: string | undefined,
    options: {
        touchIdle: boolean;
        requestId?: string | null | undefined;
        clientIp?: string | null | undefined;
        userAgent?: string | null | undefined;
        config?: AdminAuthConfig;
    },
): Promise<
    | { valid: true; session: ValidatedAdminSession }
    | { valid: false; reason: "missing" | "invalid" | "expired" | "revoked" | "inactive" | "onboarding_incomplete" }
> {
    const config = options.config ?? getAdminAuthConfig();
    if (!rawToken || typeof rawToken !== "string" || rawToken.length < 32 || rawToken.length > 256) {
        return { valid: false, reason: "missing" };
    }

    const tokenHash = hashOpaqueAdminToken(rawToken);
    const res = await query(
        `SELECT s.id AS session_id,
                s.admin_id,
                s.created_at AS session_created_at,
                s.last_activity_at,
                s.expires_at,
                s.revoked_at,
                a.email,
                a.username,
                a.first_name,
                a.last_name,
                a.is_active,
                a.disabled_at,
                a.must_change_password,
                a.password_changed_at,
                a.credentials_invalidated_at,
                a.last_login_at,
                COALESCE(m.is_enrolled, false) AS mfa_enrolled
         FROM orbix_admin.admin_sessions s
         JOIN orbix_admin.admin_accounts a ON a.id = s.admin_id
         LEFT JOIN orbix_admin.admin_mfa m ON m.admin_id = a.id
         WHERE s.token_hash = $1
         LIMIT 1;`,
        [tokenHash],
    );

    const row = res.rows[0];
    if (!row) {
        return { valid: false, reason: "invalid" };
    }

    if (row.revoked_at) {
        return { valid: false, reason: "revoked" };
    }

    const nowMs = Date.now();
    const expiresAtMs = new Date(row.expires_at).getTime();
    const lastActivityMs = new Date(row.last_activity_at).getTime();

    if (expiresAtMs <= nowMs) {
        await query(
            `UPDATE orbix_admin.admin_sessions
             SET revoked_at = COALESCE(revoked_at, NOW()),
                 revocation_reason = COALESCE(revocation_reason, 'absolute_timeout')
             WHERE id = $1 AND revoked_at IS NULL;`,
            [row.session_id],
        );
        await recordAdminAuditEvent({
            adminId: row.admin_id,
            eventType: ADMIN_AUDIT_EVENTS.SESSION_EXPIRED,
            outcome: "blocked",
            requestId: options.requestId,
            clientIp: options.clientIp,
            userAgent: options.userAgent,
            metadata: { sessionId: row.session_id, reason: "absolute_timeout" },
        });
        return { valid: false, reason: "expired" };
    }

    if (lastActivityMs + config.sessionIdleTimeoutSeconds * 1000 <= nowMs) {
        await query(
            `UPDATE orbix_admin.admin_sessions
             SET revoked_at = COALESCE(revoked_at, NOW()),
                 revocation_reason = COALESCE(revocation_reason, 'idle_timeout')
             WHERE id = $1 AND revoked_at IS NULL;`,
            [row.session_id],
        );
        await recordAdminAuditEvent({
            adminId: row.admin_id,
            eventType: ADMIN_AUDIT_EVENTS.SESSION_EXPIRED,
            outcome: "blocked",
            requestId: options.requestId,
            clientIp: options.clientIp,
            userAgent: options.userAgent,
            metadata: { sessionId: row.session_id, reason: "idle_timeout" },
        });
        return { valid: false, reason: "expired" };
    }

    if (!row.is_active || row.disabled_at) {
        return { valid: false, reason: "inactive" };
    }

    if (row.must_change_password || !row.mfa_enrolled) {
        return { valid: false, reason: "onboarding_incomplete" };
    }

    const sessionCreatedMs = new Date(row.session_created_at).getTime();
    const invalidatedMs = new Date(row.credentials_invalidated_at).getTime();
    const pwdChangedMs = new Date(row.password_changed_at).getTime();
    if (sessionCreatedMs < invalidatedMs || sessionCreatedMs < pwdChangedMs) {
        await query(
            `UPDATE orbix_admin.admin_sessions
             SET revoked_at = COALESCE(revoked_at, NOW()),
                 revocation_reason = COALESCE(revocation_reason, 'credentials_invalidated')
             WHERE id = $1 AND revoked_at IS NULL;`,
            [row.session_id],
        );
        return { valid: false, reason: "revoked" };
    }

    let finalLastActivityIso = new Date(row.last_activity_at).toISOString();
    if (options.touchIdle) {
        const updated = await query(
            `UPDATE orbix_admin.admin_sessions
             SET last_activity_at = LEAST(expires_at, NOW())
             WHERE id = $1 AND revoked_at IS NULL
             RETURNING last_activity_at;`,
            [row.session_id],
        );
        if (updated.rows[0]?.last_activity_at) {
            finalLastActivityIso = new Date(updated.rows[0].last_activity_at).toISOString();
        }
    }

    return {
        valid: true,
        session: {
            sessionId: row.session_id,
            adminId: row.admin_id,
            email: row.email,
            username: row.username,
            firstName: row.first_name,
            lastName: row.last_name,
            lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
            sessionCreatedAt: new Date(row.session_created_at).toISOString(),
            lastActivityAt: finalLastActivityIso,
            expiresAt: new Date(row.expires_at).toISOString(),
            idleTimeoutSeconds: config.sessionIdleTimeoutSeconds,
        },
    };
}

export async function revokeAdminSessionByToken(
    rawToken: string,
    reason: string,
    auditContext?: { requestId?: string | null; clientIp?: string | null; userAgent?: string | null },
): Promise<{ adminId: string; sessionId: string } | null> {
    if (!rawToken || typeof rawToken !== "string") return null;
    const tokenHash = hashOpaqueAdminToken(rawToken);
    const res = await query(
        `UPDATE orbix_admin.admin_sessions
         SET revoked_at = NOW(), revocation_reason = $2
         WHERE token_hash = $1 AND revoked_at IS NULL
         RETURNING id, admin_id;`,
        [tokenHash, reason],
    );
    const row = res.rows[0];
    if (!row) return null;

    await recordAdminAuditEvent({
        adminId: row.admin_id,
        eventType: reason === "manual_signout" ? ADMIN_AUDIT_EVENTS.SIGNOUT : ADMIN_AUDIT_EVENTS.SESSION_REVOKED,
        outcome: "success",
        requestId: auditContext?.requestId,
        clientIp: auditContext?.clientIp,
        userAgent: auditContext?.userAgent,
        metadata: { sessionId: row.id, reason },
    });

    return { adminId: row.admin_id, sessionId: row.id };
}

export async function revokeAllAdminSessionsAndChallenges(
    adminId: string,
    reason: string,
    dbClient?: PoolClient,
): Promise<number> {
    const executor = dbClient ?? { query };
    const revokedSessions = await executor.query(
        `UPDATE orbix_admin.admin_sessions
         SET revoked_at = NOW(), revocation_reason = $2
         WHERE admin_id = $1 AND revoked_at IS NULL;`,
        [adminId, reason],
    );
    await executor.query(
        `UPDATE orbix_admin.admin_auth_challenges
         SET consumed_at = NOW()
         WHERE admin_id = $1 AND consumed_at IS NULL;`,
        [adminId],
    );
    return revokedSessions.rowCount ?? 0;
}

export async function cleanupExpiredAdminAuthRecords(): Promise<{
    deletedSessions: number;
    deletedChallenges: number;
}> {
    const sessionRes = await query(
        `DELETE FROM orbix_admin.admin_sessions
         WHERE expires_at < NOW() - INTERVAL '1 day'
            OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '1 day');`,
    );
    const challengeRes = await query(
        `DELETE FROM orbix_admin.admin_auth_challenges
         WHERE expires_at < NOW() - INTERVAL '1 hour'
            OR (consumed_at IS NOT NULL AND consumed_at < NOW() - INTERVAL '1 hour');`,
    );
    return {
        deletedSessions: sessionRes.rowCount ?? 0,
        deletedChallenges: challengeRes.rowCount ?? 0,
    };
}
