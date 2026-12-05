import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import * as OTPAuth from "otpauth";
import jwt from "jsonwebtoken";
import { pool } from "../../database/client.js";
import { responsePrivacy } from "../../middlewares/responsePrivacy.middleware.js";
import { requireAdminAuthentication } from "../../middlewares/adminAuth.middleware.js";
import { createAdminAuthRouter } from "./adminAuthRoutes.js";
import {
    AdminAuthError,
    AdminAuthService,
} from "../../services/adminAuth/adminAuthService.js";
import {
    createDevMemoryRateLimitStore,
    setAdminRateLimitStoreForTests,
} from "../../services/adminAuth/adminRateLimitService.js";
import {
    ADMIN_AUDIT_EVENTS,
} from "../../services/adminAuth/adminAuditService.js";

const TEST_ADMIN_KEY = crypto.randomBytes(32).toString("hex");
const TEST_JWT_SECRET = process.env.JWT_SECRET || "orbix_test_jwt_signing_key_32_characters_long_v1";

interface MockAdminAccount {
    id: string;
    email: string;
    normalized_email: string;
    username: string;
    normalized_username: string;
    first_name: string;
    last_name: string;
    password_hash: string;
    is_active: boolean;
    must_change_password: boolean;
    password_changed_at: Date;
    credentials_invalidated_at: Date;
    last_login_at: Date | null;
    disabled_at: Date | null;
    created_at: Date;
    updated_at: Date;
}

interface MockAdminMfa {
    admin_id: string;
    encrypted_secret: string | null;
    pending_encrypted_secret: string | null;
    pending_expires_at: Date | null;
    is_enrolled: boolean;
    enrolled_at: Date | null;
    last_accepted_step: number | null;
    key_version: number;
    pending_key_version: number | null;
    updated_at: Date;
}

interface MockAdminSession {
    id: string;
    admin_id: string;
    token_hash: string;
    created_at: Date;
    last_activity_at: Date;
    expires_at: Date;
    revoked_at: Date | null;
    revocation_reason: string | null;
    client_ip: string | null;
    user_agent: string | null;
}

interface MockAdminChallenge {
    id: string;
    admin_id: string;
    challenge_token_hash: string;
    purpose: string;
    client_ip: string | null;
    user_agent: string | null;
    failed_attempts: number;
    expires_at: Date;
    consumed_at: Date | null;
    created_at: Date;
}

interface MockRecoveryCode {
    id: string;
    admin_id: string;
    code_hash: string;
    batch_id: string;
    used_at: Date | null;
    created_at: Date;
}

interface MockAuditLog {
    id: string;
    admin_id: string | null;
    event_type: string;
    outcome: string;
    request_id: string | null;
    client_ip: string | null;
    user_agent: string | null;
    metadata: Record<string, unknown>;
    created_at: Date;
}

function createInMemoryAdminDb() {
    const publicUsers = new Map<string, { id: string; email: string; account_type: string; username: string; name: string }>([
        ["pub-personal", { id: "11111111-1111-4111-8111-111111111111", email: "alice@orbix.world", account_type: "personal", username: "alice_dev", name: "Alice" }],
        ["pub-club", { id: "22222222-2222-4222-8222-222222222222", email: "club@orbix.world", account_type: "club", username: "robotics_club", name: "Robotics Club" }],
        ["pub-creator", { id: "33333333-3333-4333-8333-333333333333", email: "creator@orbix.world", account_type: "educator", username: "prof_creator", name: "Creator" }],
    ]);

    const accounts = new Map<string, MockAdminAccount>();
    const mfaRecords = new Map<string, MockAdminMfa>();
    const sessions = new Map<string, MockAdminSession>();
    const challenges = new Map<string, MockAdminChallenge>();
    const recoveryCodes = new Map<string, MockRecoveryCode>();
    const auditLogs: MockAuditLog[] = [];

    const executeQuery = async (sqlRaw: string, params: any[] = []): Promise<{ rows: any[]; rowCount: number }> => {
        const sql = sqlRaw.replace(/\s+/g, " ").trim();

        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
            return { rows: [], rowCount: 0 };
        }

        // Public users query (used by public authenticate middleware only)
        if (sql.includes("FROM users") && (sql.includes("WHERE id = $1") || sql.includes("WHERE u.id = $1"))) {
            const userId = params[0];
            const found = [...publicUsers.values()].find((u) => u.id === userId);
            if (!found) return { rows: [], rowCount: 0 };
            return {
                rows: [{
                    id: found.id,
                    email: found.email,
                    username: found.username,
                    name: found.name,
                    account_type: found.account_type,
                    token_version: 1,
                    is_active: true,
                    auth_provider: "email",
                }],
                rowCount: 1,
            };
        }

        // Provision account insert
        if (sql.startsWith("INSERT INTO orbix_admin.admin_accounts")) {
            const [email, normalizedEmail, username, normalizedUsername, firstName, lastName, passwordHash] = params;
            for (const acc of accounts.values()) {
                if (acc.normalized_email === normalizedEmail || acc.normalized_username === normalizedUsername) {
                    const err: any = new Error("duplicate key value violates unique constraint");
                    err.code = "23505";
                    throw err;
                }
            }
            const id = crypto.randomUUID();
            const now = new Date();
            const row: MockAdminAccount = {
                id,
                email,
                normalized_email: normalizedEmail,
                username,
                normalized_username: normalizedUsername,
                first_name: firstName,
                last_name: lastName,
                password_hash: passwordHash,
                is_active: true,
                must_change_password: true,
                password_changed_at: now,
                credentials_invalidated_at: now,
                last_login_at: null,
                disabled_at: null,
                created_at: now,
                updated_at: now,
            };
            accounts.set(id, row);
            return { rows: [row], rowCount: 1 };
        }

        // MFA enroll reset (CLI) - check before initial provision INSERT since both start with INSERT INTO orbix_admin.admin_mfa
        if (sql.includes("ON CONFLICT (admin_id) DO UPDATE") && sql.includes("encrypted_secret = NULL")) {
            const [adminId] = params;
            mfaRecords.set(adminId, {
                admin_id: adminId,
                encrypted_secret: null,
                pending_encrypted_secret: null,
                pending_expires_at: null,
                is_enrolled: false,
                enrolled_at: null,
                last_accepted_step: null,
                key_version: 1,
                pending_key_version: null,
                updated_at: new Date(),
            });
            return { rows: [], rowCount: 1 };
        }

        if (sql.startsWith("INSERT INTO orbix_admin.admin_mfa (admin_id, is_enrolled)")) {
            const [adminId] = params;
            if (!mfaRecords.has(adminId)) {
                mfaRecords.set(adminId, {
                    admin_id: adminId,
                    encrypted_secret: null,
                    pending_encrypted_secret: null,
                    pending_expires_at: null,
                    is_enrolled: false,
                    enrolled_at: null,
                    last_accepted_step: null,
                    key_version: 1,
                    pending_key_version: null,
                    updated_at: new Date(),
                });
            }
            return { rows: [], rowCount: 1 };
        }

        if (sql.includes("INSERT INTO orbix_admin.admin_mfa") && sql.includes("pending_encrypted_secret")) {
            const [adminId, pendingEncrypted, pendingExpiresAt, pendingKeyVer] = params;
            const existing = mfaRecords.get(adminId);
            if (!existing) {
                mfaRecords.set(adminId, {
                    admin_id: adminId,
                    encrypted_secret: null,
                    pending_encrypted_secret: pendingEncrypted,
                    pending_expires_at: new Date(pendingExpiresAt),
                    is_enrolled: false,
                    enrolled_at: null,
                    last_accepted_step: null,
                    key_version: 1,
                    pending_key_version: pendingKeyVer,
                    updated_at: new Date(),
                });
            } else if (!existing.is_enrolled) {
                existing.pending_encrypted_secret = pendingEncrypted;
                existing.pending_expires_at = new Date(pendingExpiresAt);
                existing.pending_key_version = pendingKeyVer;
                existing.updated_at = new Date();
            }
            return { rows: [], rowCount: 1 };
        }

        if (sql.startsWith("INSERT INTO orbix_admin.admin_audit_logs")) {
            const [adminId, eventType, outcome, requestId, clientIp, userAgent, metadataJson] = params;
            auditLogs.push({
                id: crypto.randomUUID(),
                admin_id: adminId || null,
                event_type: eventType,
                outcome,
                request_id: requestId || null,
                client_ip: clientIp || null,
                user_agent: userAgent || null,
                metadata: JSON.parse(metadataJson || "{}"),
                created_at: new Date(),
            });
            return { rows: [], rowCount: 1 };
        }

        // Lookup by normalized_email or normalized_username (with or without table alias)
        if (sql.includes("FROM orbix_admin.admin_accounts") && sql.includes("normalized_email = $1") && sql.includes("normalized_username = $1")) {
            const normalized = params[0];
            const found = [...accounts.values()].find(
                (a) => a.normalized_email === normalized || a.normalized_username === normalized,
            );
            if (!found) return { rows: [], rowCount: 0 };
            const mfa = mfaRecords.get(found.id);
            return {
                rows: [{
                    ...found,
                    mfa_enrolled: mfa?.is_enrolled ?? false,
                }],
                rowCount: 1,
            };
        }

        if (sql.includes("FROM orbix_admin.admin_accounts a LEFT JOIN orbix_admin.admin_mfa m")) {
            const list = [...accounts.values()].map((a) => ({
                ...a,
                mfa_enrolled: mfaRecords.get(a.id)?.is_enrolled ?? false,
            }));
            return { rows: list, rowCount: list.length };
        }

        // Challenges
        if (sql.startsWith("UPDATE orbix_admin.admin_auth_challenges SET consumed_at = NOW() WHERE admin_id = $1 AND consumed_at IS NULL")) {
            const [adminId] = params;
            let count = 0;
            for (const c of challenges.values()) {
                if (c.admin_id === adminId && !c.consumed_at) {
                    c.consumed_at = new Date();
                    count++;
                }
            }
            return { rows: [], rowCount: count };
        }

        if (sql.startsWith("INSERT INTO orbix_admin.admin_auth_challenges")) {
            const [adminId, tokenHash, purpose, clientIp, userAgent, expiresAt] = params;
            const id = crypto.randomUUID();
            challenges.set(id, {
                id,
                admin_id: adminId,
                challenge_token_hash: tokenHash,
                purpose,
                client_ip: clientIp,
                user_agent: userAgent,
                failed_attempts: 0,
                expires_at: new Date(expiresAt),
                consumed_at: null,
                created_at: new Date(),
            });
            return { rows: [{ id }], rowCount: 1 };
        }

        if (sql.includes("FROM orbix_admin.admin_auth_challenges c")) {
            const [tokenHash] = params;
            const c = [...challenges.values()].find((x) => x.challenge_token_hash === tokenHash);
            if (!c) return { rows: [], rowCount: 0 };
            const a = accounts.get(c.admin_id);
            if (!a) return { rows: [], rowCount: 0 };
            const mfa = mfaRecords.get(a.id);
            return {
                rows: [{
                    id: c.id,
                    admin_id: c.admin_id,
                    purpose: c.purpose,
                    failed_attempts: c.failed_attempts,
                    expires_at: c.expires_at,
                    consumed_at: c.consumed_at,
                    email: a.email,
                    username: a.username,
                    first_name: a.first_name,
                    last_name: a.last_name,
                    is_active: a.is_active,
                    disabled_at: a.disabled_at,
                    must_change_password: a.must_change_password,
                    password_hash: a.password_hash,
                    mfa_enrolled: mfa?.is_enrolled ?? false,
                }],
                rowCount: 1,
            };
        }

        if (sql.startsWith("UPDATE orbix_admin.admin_auth_challenges SET consumed_at = NOW() WHERE id = $1")) {
            const [challengeId, expectedPurposes] = params;
            const c = challenges.get(challengeId);
            if (
                c &&
                expectedPurposes.includes(c.purpose) &&
                !c.consumed_at &&
                c.expires_at.getTime() > Date.now()
            ) {
                c.consumed_at = new Date();
                return { rows: [{ id: c.id }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.startsWith("UPDATE orbix_admin.admin_auth_challenges SET failed_attempts = failed_attempts + 1")) {
            const [challengeId, maxAttempts] = params;
            const c = challenges.get(challengeId);
            if (!c || c.consumed_at) return { rows: [], rowCount: 0 };
            c.failed_attempts += 1;
            if (c.failed_attempts >= maxAttempts) {
                c.consumed_at = new Date();
            }
            return { rows: [{ failed_attempts: c.failed_attempts, consumed_at: c.consumed_at }], rowCount: 1 };
        }

        // Initial password rotation & admin reset updates
        if (sql.includes("UPDATE orbix_admin.admin_accounts SET password_hash = $2, must_change_password = false")) {
            const [adminId, newHash] = params;
            const a = accounts.get(adminId);
            if (a && a.is_active && a.must_change_password) {
                const now = new Date();
                a.password_hash = newHash;
                a.must_change_password = false;
                a.password_changed_at = now;
                a.credentials_invalidated_at = now;
                a.updated_at = now;
                return { rows: [], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("UPDATE orbix_admin.admin_accounts SET password_hash = $2, must_change_password = true")) {
            const [adminId, newHash] = params;
            const a = accounts.get(adminId);
            if (a) {
                const now = new Date();
                a.password_hash = newHash;
                a.must_change_password = true;
                a.password_changed_at = now;
                a.credentials_invalidated_at = now;
                a.updated_at = now;
            }
            return { rows: [], rowCount: a ? 1 : 0 };
        }

        if (sql.includes("SET is_active = false, disabled_at = NOW()")) {
            const [adminId] = params;
            const a = accounts.get(adminId);
            if (a) {
                const now = new Date();
                a.is_active = false;
                a.disabled_at = now;
                a.credentials_invalidated_at = now;
                a.updated_at = now;
            }
            return { rows: [], rowCount: a ? 1 : 0 };
        }

        if (sql.includes("SET is_active = true, disabled_at = NULL")) {
            const [adminId] = params;
            const a = accounts.get(adminId);
            if (a) {
                a.is_active = true;
                a.disabled_at = null;
                a.updated_at = new Date();
            }
            return { rows: [], rowCount: a ? 1 : 0 };
        }

        if (sql.includes("SET credentials_invalidated_at = NOW()")) {
            const [adminId] = params;
            const a = accounts.get(adminId);
            if (a) {
                a.credentials_invalidated_at = new Date();
                a.updated_at = new Date();
            }
            return { rows: [], rowCount: a ? 1 : 0 };
        }

        if (sql.includes("SET last_login_at = NOW()")) {
            const [adminId] = params;
            const a = accounts.get(adminId);
            if (a) {
                a.last_login_at = new Date();
                a.updated_at = new Date();
            }
            return { rows: [], rowCount: a ? 1 : 0 };
        }

        // MFA reads and atomic mutations
        if (sql.includes("FROM orbix_admin.admin_mfa WHERE admin_id = $1")) {
            const [adminId] = params;
            const m = mfaRecords.get(adminId);
            return { rows: m ? [m] : [], rowCount: m ? 1 : 0 };
        }

        if (sql.includes("UPDATE orbix_admin.admin_mfa SET encrypted_secret = $2") && sql.includes("WHERE admin_id = $1 AND is_enrolled = false")) {
            const [adminId, encSecret, keyVer, step] = params;
            const m = mfaRecords.get(adminId);
            if (m && !m.is_enrolled) {
                m.encrypted_secret = encSecret;
                m.key_version = keyVer;
                m.pending_encrypted_secret = null;
                m.pending_expires_at = null;
                m.pending_key_version = null;
                m.is_enrolled = true;
                m.enrolled_at = new Date();
                m.last_accepted_step = step;
                m.updated_at = new Date();
                return { rows: [{ admin_id: adminId }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("UPDATE orbix_admin.admin_mfa SET last_accepted_step = $2")) {
            const [adminId, step, maybeEnc, maybeVer] = params;
            const m = mfaRecords.get(adminId);
            const currentLast = m?.last_accepted_step ?? -1;
            if (m && m.is_enrolled && step > currentLast) {
                m.last_accepted_step = step;
                if (maybeEnc) m.encrypted_secret = maybeEnc;
                if (maybeVer) m.key_version = maybeVer;
                m.updated_at = new Date();
                return { rows: [{ admin_id: adminId }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.includes("UPDATE orbix_admin.admin_mfa SET encrypted_secret = NULL") && sql.includes("is_enrolled = false")) {
            const [adminId] = params;
            const m = mfaRecords.get(adminId);
            if (m) {
                m.encrypted_secret = null;
                m.pending_encrypted_secret = null;
                m.pending_expires_at = null;
                m.pending_key_version = null;
                m.is_enrolled = false;
                m.enrolled_at = null;
                m.last_accepted_step = null;
                m.updated_at = new Date();
            }
            return { rows: [], rowCount: m ? 1 : 0 };
        }

        // Recovery codes
        if (sql.startsWith("DELETE FROM orbix_admin.admin_mfa_recovery_codes WHERE admin_id = $1 AND used_at IS NULL")) {
            const [adminId] = params;
            for (const [id, rc] of recoveryCodes.entries()) {
                if (rc.admin_id === adminId && !rc.used_at) recoveryCodes.delete(id);
            }
            return { rows: [], rowCount: 1 };
        }

        if (sql.startsWith("INSERT INTO orbix_admin.admin_mfa_recovery_codes")) {
            const [adminId, codeHash, batchId] = params;
            const id = crypto.randomUUID();
            recoveryCodes.set(id, {
                id,
                admin_id: adminId,
                code_hash: codeHash,
                batch_id: batchId,
                used_at: null,
                created_at: new Date(),
            });
            return { rows: [], rowCount: 1 };
        }

        if (sql.includes("FROM orbix_admin.admin_mfa_recovery_codes WHERE admin_id = $1 AND used_at IS NULL")) {
            const [adminId] = params;
            const rows = [...recoveryCodes.values()]
                .filter((rc) => rc.admin_id === adminId && !rc.used_at)
                .map((rc) => ({ id: rc.id, code_hash: rc.code_hash }));
            return { rows, rowCount: rows.length };
        }

        if (sql.startsWith("UPDATE orbix_admin.admin_mfa_recovery_codes SET used_at = NOW() WHERE id = $1 AND used_at IS NULL")) {
            const [id] = params;
            const rc = recoveryCodes.get(id);
            if (rc && !rc.used_at) {
                rc.used_at = new Date();
                return { rows: [{ id }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        // Sessions
        if (sql.startsWith("INSERT INTO orbix_admin.admin_sessions")) {
            const [adminId, tokenHash, expiresAt, clientIp, userAgent] = params;
            const id = crypto.randomUUID();
            const now = new Date();
            sessions.set(id, {
                id,
                admin_id: adminId,
                token_hash: tokenHash,
                created_at: now,
                last_activity_at: now,
                expires_at: new Date(expiresAt),
                revoked_at: null,
                revocation_reason: null,
                client_ip: clientIp,
                user_agent: userAgent,
            });
            return { rows: [{ id, created_at: now, expires_at: expiresAt }], rowCount: 1 };
        }

        if (sql.includes("FROM orbix_admin.admin_sessions s") && sql.includes("WHERE s.token_hash = $1")) {
            const [tokenHash] = params;
            const s = [...sessions.values()].find((x) => x.token_hash === tokenHash);
            if (!s) return { rows: [], rowCount: 0 };
            const a = accounts.get(s.admin_id);
            if (!a) return { rows: [], rowCount: 0 };
            const m = mfaRecords.get(a.id);
            return {
                rows: [{
                    session_id: s.id,
                    admin_id: s.admin_id,
                    session_created_at: s.created_at,
                    last_activity_at: s.last_activity_at,
                    expires_at: s.expires_at,
                    revoked_at: s.revoked_at,
                    email: a.email,
                    username: a.username,
                    first_name: a.first_name,
                    last_name: a.last_name,
                    is_active: a.is_active,
                    disabled_at: a.disabled_at,
                    must_change_password: a.must_change_password,
                    password_changed_at: a.password_changed_at,
                    credentials_invalidated_at: a.credentials_invalidated_at,
                    last_login_at: a.last_login_at,
                    mfa_enrolled: m?.is_enrolled ?? false,
                }],
                rowCount: 1,
            };
        }

        if (sql.startsWith("UPDATE orbix_admin.admin_sessions SET revoked_at = COALESCE(revoked_at, NOW())")) {
            const [sessionId, reason] = params;
            const s = sessions.get(sessionId);
            if (s && !s.revoked_at) {
                s.revoked_at = new Date();
                s.revocation_reason = sql.includes("'idle_timeout'")
                    ? "idle_timeout"
                    : sql.includes("'absolute_timeout'")
                    ? "absolute_timeout"
                    : sql.includes("'credentials_invalidated'")
                    ? "credentials_invalidated"
                    : reason || "revoked";
            }
            return { rows: [], rowCount: s ? 1 : 0 };
        }

        if (sql.startsWith("UPDATE orbix_admin.admin_sessions SET last_activity_at = LEAST(expires_at, NOW())")) {
            const [sessionId] = params;
            const s = sessions.get(sessionId);
            if (s && !s.revoked_at) {
                const now = Date.now();
                s.last_activity_at = new Date(Math.min(s.expires_at.getTime(), now));
                return { rows: [{ last_activity_at: s.last_activity_at }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }

        if (sql.startsWith("UPDATE orbix_admin.admin_sessions SET revoked_at = NOW(), revocation_reason = $2 WHERE token_hash = $1")) {
            const [tokenHash, reason] = params;
            const s = [...sessions.values()].find((x) => x.token_hash === tokenHash && !x.revoked_at);
            if (!s) return { rows: [], rowCount: 0 };
            s.revoked_at = new Date();
            s.revocation_reason = reason;
            return { rows: [{ id: s.id, admin_id: s.admin_id }], rowCount: 1 };
        }

        if (sql.startsWith("UPDATE orbix_admin.admin_sessions SET revoked_at = NOW(), revocation_reason = $2 WHERE admin_id = $1 AND revoked_at IS NULL")) {
            const [adminId, reason] = params;
            let count = 0;
            for (const s of sessions.values()) {
                if (s.admin_id === adminId && !s.revoked_at) {
                    s.revoked_at = new Date();
                    s.revocation_reason = reason;
                    count++;
                }
            }
            return { rows: [], rowCount: count };
        }

        if (sql.startsWith("UPDATE orbix_admin.admin_sessions SET revoked_at = NOW(), revocation_reason = 'operator_revoked_all'")) {
            let count = 0;
            for (const s of sessions.values()) {
                if (!s.revoked_at) {
                    s.revoked_at = new Date();
                    s.revocation_reason = "operator_revoked_all";
                    count++;
                }
            }
            return { rows: [], rowCount: count };
        }

        return { rows: [], rowCount: 0 };
    };

    return {
        publicUsers,
        accounts,
        mfaRecords,
        sessions,
        challenges,
        recoveryCodes,
        auditLogs,
        executeQuery,
    };
}

class CookieJar {
    private map = new Map<string, string>();

    capture(res: Response) {
        const setCookies = typeof (res.headers as any).getSetCookie === "function"
            ? ((res.headers as any).getSetCookie() as string[])
            : [];
        for (const raw of setCookies) {
            const firstPair = raw.split(";")[0] || "";
            const eqIdx = firstPair.indexOf("=");
            if (eqIdx === -1) continue;
            const name = firstPair.slice(0, eqIdx).trim();
            const val = firstPair.slice(eqIdx + 1);
            if (!val || /Max-Age=0/i.test(raw) || /Expires=Thu, 01 Jan 1970/i.test(raw)) {
                this.map.delete(name);
            } else {
                this.map.set(name, val);
            }
        }
    }

    header(): string {
        return [...this.map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    }

    get(name: string): string | undefined {
        return this.map.get(name);
    }

    set(name: string, value: string): void {
        this.map.set(name, value);
    }
}

async function withMockedAdminHarness(
    fn: (ctx: {
        baseUrl: string;
        db: ReturnType<typeof createInMemoryAdminDb>;
    }) => Promise<void>,
) {
    const db = createInMemoryAdminDb();
    const prevPoolQuery = pool.query.bind(pool);
    const prevPoolConnect = pool.connect.bind(pool);
    const prevMfaKey = process.env.ADMIN_MFA_ENCRYPTION_KEY;
    const prevAllowedOrigin = process.env.ADMIN_ALLOWED_ORIGIN;
    const prevJwtSecret = process.env.JWT_SECRET;

    process.env.ADMIN_MFA_ENCRYPTION_KEY = TEST_ADMIN_KEY;
    process.env.ADMIN_ALLOWED_ORIGIN = "http://127.0.0.1:5173";
    process.env.JWT_SECRET = TEST_JWT_SECRET;

    const { authenticate } = await import("../../middlewares/auth.middleware.js");
    setAdminRateLimitStoreForTests(createDevMemoryRateLimitStore());

    (pool as any).query = async (sql: string, params?: any[]) => db.executeQuery(sql, params);
    (pool as any).connect = async () => ({
        query: async (sql: string, params?: any[]) => db.executeQuery(sql, params),
        release: () => {},
    });

    const app = express();
    app.disable("x-powered-by");
    app.use(responsePrivacy);
    app.use(cookieParser());
    app.use("/api/admin/auth", createAdminAuthRouter());
    app.get("/api/admin/protected-probe", requireAdminAuthentication({ touchIdle: true }), (req, res) => {
        res.json({ success: true, adminId: req.admin!.adminId, username: req.admin!.username });
    });
    app.get("/api/public/profile-probe", authenticate, (req, res) => {
        res.json({ success: true, userId: (req as any).user.id });
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
        s.once("error", reject);
    });
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
        await fn({ baseUrl, db });
    } finally {
        setAdminRateLimitStoreForTests(null);
        server.closeAllConnections?.();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        (pool as any).query = prevPoolQuery;
        (pool as any).connect = prevPoolConnect;
        if (prevMfaKey === undefined) delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
        else process.env.ADMIN_MFA_ENCRYPTION_KEY = prevMfaKey;
        if (prevAllowedOrigin === undefined) delete process.env.ADMIN_ALLOWED_ORIGIN;
        else process.env.ADMIN_ALLOWED_ORIGIN = prevAllowedOrigin;
        if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = prevJwtSecret;
    }
}

async function getCsrf(baseUrl: string, jar: CookieJar): Promise<string> {
    const res = await fetch(`${baseUrl}/api/admin/auth/csrf`, {
        headers: jar.header() ? { Cookie: jar.header() } : {},
    });
    jar.capture(res);
    const data: any = await res.json();
    return data.csrfToken;
}

async function postAdmin(
    baseUrl: string,
    path: string,
    jar: CookieJar,
    csrfToken: string | null,
    body: Record<string, unknown>,
    extraHeaders: Record<string, string> = {},
) {
    const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Origin: "http://127.0.0.1:5173",
        ...(jar.header() ? { Cookie: jar.header() } : {}),
        ...(csrfToken ? { "X-Admin-CSRF-Token": csrfToken } : {}),
        ...extraHeaders,
    };
    const res = await fetch(`${baseUrl}/api/admin/auth${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
    });
    jar.capture(res);
    const json: any = await res.json().catch(() => null);
    return { res, json };
}

test("Identity isolation: same emails across Personal, Club, and Creator are allowed while case-insensitive admin duplicates and cross-auth fail", async () => {
    await withMockedAdminHarness(async ({ baseUrl }) => {
        const tempPass = "TempInitPassphrase!98765";

        // Same emails as Personal (alice@orbix.world), Club (club@orbix.world), Creator (creator@orbix.world)
        const a1 = await AdminAuthService.provisionAdmin({
            email: "alice@orbix.world",
            username: "admin.alice",
            firstName: "Alice",
            lastName: "One",
            password: tempPass,
            confirmPassword: tempPass,
        });
        assert.equal(a1.email, "alice@orbix.world");

        const a2 = await AdminAuthService.provisionAdmin({
            email: "club@orbix.world",
            username: "admin.club",
            firstName: "Club",
            lastName: "Ops",
            password: tempPass,
            confirmPassword: tempPass,
        });
        assert.equal(a2.email, "club@orbix.world");

        const a3 = await AdminAuthService.provisionAdmin({
            email: "creator@orbix.world",
            username: "admin.creator",
            firstName: "Creator",
            lastName: "Ops",
            password: tempPass,
            confirmPassword: tempPass,
        });
        assert.equal(a3.email, "creator@orbix.world");

        // Case-insensitive duplicate email & username rejected
        await assert.rejects(
            () =>
                AdminAuthService.provisionAdmin({
                    email: "ALICE@ORBIX.WORLD",
                    username: "alice.other",
                    firstName: "Dup",
                    lastName: "Email",
                    password: tempPass,
                    confirmPassword: tempPass,
                }),
            (e: Error) => e instanceof AdminAuthError && e.statusCode === 409,
        );

        await assert.rejects(
            () =>
                AdminAuthService.provisionAdmin({
                    email: "other@orbix.world",
                    username: "ADMIN.ALICE",
                    firstName: "Dup",
                    lastName: "User",
                    password: tempPass,
                    confirmPassword: tempPass,
                }),
            (e: Error) => e instanceof AdminAuthError && e.statusCode === 409,
        );

        // Concurrent provisioning race condition check
        const raceResults = await Promise.allSettled([
            AdminAuthService.provisionAdmin({
                email: "race@orbix.world",
                username: "race.admin1",
                firstName: "Race",
                lastName: "One",
                password: tempPass,
                confirmPassword: tempPass,
            }),
            AdminAuthService.provisionAdmin({
                email: "RACE@orbix.world",
                username: "race.admin2",
                firstName: "Race",
                lastName: "Two",
                password: tempPass,
                confirmPassword: tempPass,
            }),
        ]);
        assert.equal(raceResults.filter((r) => r.status === "fulfilled").length, 1);
        assert.equal(raceResults.filter((r) => r.status === "rejected").length, 1);

        // Valid public JWT cannot access protected admin endpoint
        const publicJwt = jwt.sign(
            { sub: "11111111-1111-4111-8111-111111111111", accountType: "personal", token_version: 1 },
            TEST_JWT_SECRET,
            { issuer: "orbix", audience: "orbix-users", expiresIn: "15m" },
        );
        const deniedRes = await fetch(`${baseUrl}/api/admin/protected-probe`, {
            headers: {
                Authorization: `Bearer ${publicJwt}`,
                Cookie: `token=${publicJwt}`,
            },
        });
        assert.equal(deniedRes.status, 401);

        // Public signup endpoints do not exist in admin auth namespace
        const jar = new CookieJar();
        const csrf = await getCsrf(baseUrl, jar);
        const signupAttempt = await postAdmin(baseUrl, "/signup", jar, csrf, {
            email: "attacker@evil.example",
            password: tempPass,
        });
        assert.equal(signupAttempt.res.status, 401);
    });
});

test("Full first-login onboarding, normal MFA sign-in, concurrent replay protection, recovery flow, and dual-session isolation", async () => {
    await withMockedAdminHarness(async ({ baseUrl, db }) => {
        const tempPass = "TempOnboardingPass!9988";
        const newPass = "SolarCompassCedarMountain!2026";
        await AdminAuthService.provisionAdmin({
            email: "vineet@orbix.world",
            username: "vineet.admin",
            firstName: "Vineet",
            lastName: "Chandel",
            password: tempPass,
            confirmPassword: tempPass,
        });

        // Verify generic identical 401 message for nonexistent & wrong password
        const jar = new CookieJar();
        let csrf = await getCsrf(baseUrl, jar);

        const unknownRes = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "nobody@orbix.world",
            password: tempPass,
        });
        const wrongPwdRes = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "vineet.admin",
            password: "WrongPasswordThatExceedsMin15!",
        });
        assert.equal(unknownRes.res.status, 401);
        assert.equal(wrongPwdRes.res.status, 401);
        assert.equal(unknownRes.json.message, wrongPwdRes.json.message);

        // Direct access to onboarding without challenge -> 401
        const unchallenged = await postAdmin(baseUrl, "/change-initial-password", jar, csrf, {
            newPassword: newPass,
            confirmPassword: newPass,
        });
        assert.equal(unchallenged.res.status, 401);

        // Step 1: Valid initial sign-in by username -> password_rotation challenge only (no session cookie!)
        const signin1 = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "VINEET.ADMIN",
            password: tempPass,
        });
        assert.equal(signin1.res.status, 200);
        assert.equal(signin1.json.nextStep, "change_initial_password");
        assert.equal(signin1.json.authenticated, false);
        assert.equal(jar.get("orbix_admin_session"), undefined);
        csrf = signin1.json.csrfToken || csrf;

        // Protected endpoint must reject partial onboarding challenge
        const probeBeforeMfa = await fetch(`${baseUrl}/api/admin/protected-probe`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(probeBeforeMfa.status, 401);

        // Reject reusing initial password during initial rotation
        const reuseTemp = await postAdmin(baseUrl, "/change-initial-password", jar, csrf, {
            newPassword: tempPass,
            confirmPassword: tempPass,
        });
        assert.equal(reuseTemp.res.status, 400);

        // Step 2: Rotate initial password -> transitions to mfa_setup_required
        const rotated = await postAdmin(baseUrl, "/change-initial-password", jar, csrf, {
            newPassword: newPass,
            confirmPassword: newPass,
        });
        assert.equal(rotated.res.status, 200);
        assert.equal(rotated.json.nextStep, "mfa_setup_required");

        // Old password challenge cannot be replayed
        const replayedPwdChange = await postAdmin(baseUrl, "/change-initial-password", jar, csrf, {
            newPassword: `${newPass}2`,
            confirmPassword: `${newPass}2`,
        });
        assert.equal(replayedPwdChange.res.status, 401);

        // Step 3: Initiate MFA setup & verify security headers
        const setup = await postAdmin(baseUrl, "/mfa/setup", jar, csrf, {});
        assert.equal(setup.res.status, 200);
        assert.ok(setup.json.otpauthUri.startsWith("otpauth://totp/"));
        assert.equal(setup.res.headers.get("x-frame-options"), "DENY");
        assert.match(setup.res.headers.get("cache-control") || "", /no-store/);
        assert.match(setup.res.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);

        const totp = new OTPAuth.TOTP({
            issuer: "Orbix Admin",
            algorithm: "SHA1",
            digits: 6,
            period: 30,
            secret: OTPAuth.Secret.fromBase32(setup.json.manualEntryKey),
        });

        // Step 4: Wrong TOTP fails; valid TOTP confirms -> recovery codes returned once, NO session yet!
        const badMfaConfirm = await postAdmin(baseUrl, "/mfa/confirm", jar, csrf, { code: "000000" });
        assert.equal(badMfaConfirm.res.status, 401);

        const enrollCode = totp.generate();
        const confirmed = await postAdmin(baseUrl, "/mfa/confirm", jar, csrf, { code: enrollCode });
        assert.equal(confirmed.res.status, 200);
        assert.equal(confirmed.json.nextStep, "acknowledge_recovery_codes");
        assert.equal(confirmed.json.recoveryCodes.length, 10);
        assert.equal(jar.get("orbix_admin_session"), undefined);

        // Cannot bypass recovery acknowledgement by calling protected probe
        const probeBeforeAck = await fetch(`${baseUrl}/api/admin/protected-probe`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(probeBeforeAck.status, 401);

        // Step 5: Acknowledge recovery codes -> creates fresh admin session cookie
        const acked = await postAdmin(baseUrl, "/mfa/acknowledge-recovery", jar, csrf, { acknowledged: true });
        assert.equal(acked.res.status, 200);
        assert.equal(acked.json.authenticated, true);
        assert.ok(jar.get("orbix_admin_session"));
        csrf = acked.json.csrfToken || csrf;

        // Verified admin session works while concurrent public user session ALSO works independently!
        const publicJwt = jwt.sign(
            { sub: "11111111-1111-4111-8111-111111111111", accountType: "personal", token_version: 1 },
            TEST_JWT_SECRET,
            { issuer: "orbix", audience: "orbix-users", expiresIn: "15m" },
        );
        jar.set("token", publicJwt);

        const adminProbe = await fetch(`${baseUrl}/api/admin/protected-probe`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(adminProbe.status, 200);

        const publicProbe = await fetch(`${baseUrl}/api/public/profile-probe`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(publicProbe.status, 200);

        // Admin session cookie alone CANNOT authenticate public endpoint
        const publicDeniedWithAdminCookie = await fetch(`${baseUrl}/api/public/profile-probe`, {
            headers: { Cookie: `orbix_admin_session=${jar.get("orbix_admin_session")}` },
        });
        assert.equal(publicDeniedWithAdminCookie.status, 401);

        // Logging out of admin clears ONLY admin cookies; public `token` cookie stays valid & intact!
        const signoutRes = await postAdmin(baseUrl, "/signout", jar, csrf, {});
        assert.equal(signoutRes.res.status, 200);
        assert.equal(jar.get("orbix_admin_session"), undefined);
        assert.equal(jar.get("token"), publicJwt);

        const publicStillWorks = await fetch(`${baseUrl}/api/public/profile-probe`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(publicStillWorks.status, 200);

        // Old admin cookie cannot be reused after signout
        const probeAfterSignout = await fetch(`${baseUrl}/api/admin/protected-probe`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(probeAfterSignout.status, 401);

        // Normal returning sign-in + concurrent TOTP replay attack check:
        // Wait into a distinct time-step by adjusting last_accepted_step in mock DB so current step is eligible cleanly
        const adminAccount = [...db.accounts.values()][0]!;
        db.mfaRecords.get(adminAccount.id)!.last_accepted_step = -1;

        csrf = await getCsrf(baseUrl, jar);
        const signin2 = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "vineet@orbix.world",
            password: newPass,
        });
        assert.equal(signin2.res.status, 200);
        assert.equal(signin2.json.nextStep, "mfa_verify_required");
        csrf = signin2.json.csrfToken || csrf;

        // Concurrent TOTP replay with same code in parallel -> strictly 1 succeeds, 1 rejected!
        const verifyCode = totp.generate();
        const jarClone = new CookieJar();
        jarClone.set("orbix_admin_challenge", jar.get("orbix_admin_challenge")!);
        jarClone.set("orbix_admin_csrf", jar.get("orbix_admin_csrf")!);

        const [v1, v2] = await Promise.all([
            postAdmin(baseUrl, "/mfa/verify", jar, csrf, { code: verifyCode }),
            postAdmin(baseUrl, "/mfa/verify", jarClone, csrf, { code: verifyCode }),
        ]);
        const statuses = [v1.res.status, v2.res.status].sort();
        assert.deepEqual(statuses, [200, 401]);

        const winnerJar = v1.res.status === 200 ? jar : jarClone;
        const winnerCsrf = (v1.res.status === 200 ? v1.json.csrfToken : v2.json.csrfToken) || csrf;
        await postAdmin(baseUrl, "/signout", winnerJar, winnerCsrf, {});

        // Recovery code flow + concurrent consumption check + mandatory MFA re-enrollment
        csrf = await getCsrf(baseUrl, jar);
        const signin3 = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "vineet@orbix.world",
            password: newPass,
        });
        assert.equal(signin3.json.nextStep, "mfa_verify_required");
        csrf = signin3.json.csrfToken || csrf;

        const recoveryCodeToUse = confirmed.json.recoveryCodes[0] as string;
        const recJar2 = new CookieJar();
        recJar2.set("orbix_admin_challenge", jar.get("orbix_admin_challenge")!);
        recJar2.set("orbix_admin_csrf", jar.get("orbix_admin_csrf")!);

        const [rc1, rc2] = await Promise.all([
            postAdmin(baseUrl, "/mfa/recovery", jar, csrf, { recoveryCode: recoveryCodeToUse }),
            postAdmin(baseUrl, "/mfa/recovery", recJar2, csrf, { recoveryCode: recoveryCodeToUse }),
        ]);
        assert.deepEqual([rc1.res.status, rc2.res.status].sort(), [200, 401]);
        const winnerRec = rc1.res.status === 200 ? rc1 : rc2;
        assert.equal(winnerRec.json.nextStep, "mfa_setup_required");
        assert.equal(db.mfaRecords.get(adminAccount.id)!.is_enrolled, false);

        // Verify audit logs contain key events AND never leak secrets/passwords/codes
        const serializedLogs = JSON.stringify(db.auditLogs);
        assert.ok(db.auditLogs.some((l) => l.event_type === ADMIN_AUDIT_EVENTS.PROVISIONED));
        assert.ok(db.auditLogs.some((l) => l.event_type === ADMIN_AUDIT_EVENTS.INITIAL_PASSWORD_CHANGED));
        assert.ok(db.auditLogs.some((l) => l.event_type === ADMIN_AUDIT_EVENTS.MFA_ENROLL_COMPLETED));
        assert.ok(db.auditLogs.some((l) => l.event_type === ADMIN_AUDIT_EVENTS.RECOVERY_CODE_CONSUMED));
        assert.ok(db.auditLogs.some((l) => l.event_type === ADMIN_AUDIT_EVENTS.SIGNOUT));
        assert.equal(serializedLogs.includes(tempPass), false);
        assert.equal(serializedLogs.includes(newPass), false);
        assert.equal(serializedLogs.includes(setup.json.manualEntryKey), false);
        assert.equal(serializedLogs.includes(recoveryCodeToUse), false);
    });
});

test("Session timeouts (15m idle non-extended by polling, 8h absolute), fixation, operator resets, CSRF, Origin, and SQLi defenses", async () => {
    await withMockedAdminHarness(async ({ baseUrl, db }) => {
        const pass = "NorthernLightsGlacierPath!2026";
        const account = await AdminAuthService.provisionAdmin({
            email: "ops@orbix.world",
            username: "ops.admin",
            firstName: "Ops",
            lastName: "Admin",
            password: pass,
            confirmPassword: pass,
        });

        const jar = new CookieJar();
        // Seed a bogus session cookie to prove signin wipes fixation attempts
        jar.set("orbix_admin_session", "forged-fixation-session-token-1234567890123456");

        let csrf = await getCsrf(baseUrl, jar);

        // CSRF / Origin / Content-Type enforcement
        const badOrigin = await postAdmin(
            baseUrl,
            "/signin",
            jar,
            csrf,
            { identifier: "ops.admin", password: pass },
            { Origin: "https://evil.attacker" },
        );
        assert.equal(badOrigin.res.status, 403);

        const missingCsrf = await postAdmin(baseUrl, "/signin", jar, null, {
            identifier: "ops.admin",
            password: pass,
        });
        assert.equal(missingCsrf.res.status, 403);

        const formContentTypeRes = await fetch(`${baseUrl}/api/admin/auth/signin`, {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                Origin: "http://127.0.0.1:5173",
                Cookie: jar.header(),
                "X-Admin-CSRF-Token": csrf,
            },
            body: "identifier=ops.admin&password=test",
        });
        assert.equal(formContentTypeRes.status, 415);

        // SQL injection attempt rejected cleanly as literal string without errors
        const sqli = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "' OR 1=1; --",
            password: "WrongPasswordLongEnough!",
        });
        assert.equal(sqli.res.status, 401);

        // Complete onboarding
        const s1 = await postAdmin(baseUrl, "/signin", jar, csrf, { identifier: "ops.admin", password: pass });
        assert.equal(jar.get("orbix_admin_session"), undefined); // Fixation cookie cleared
        csrf = s1.json.csrfToken || csrf;

        const rot = await postAdmin(baseUrl, "/change-initial-password", jar, csrf, {
            newPassword: `${pass}Rotated`,
            confirmPassword: `${pass}Rotated`,
        });
        assert.equal(rot.res.status, 200);

        const setup = await postAdmin(baseUrl, "/mfa/setup", jar, csrf, {});
        const totp = new OTPAuth.TOTP({
            issuer: "Orbix Admin",
            algorithm: "SHA1",
            digits: 6,
            period: 30,
            secret: OTPAuth.Secret.fromBase32(setup.json.manualEntryKey),
        });
        await postAdmin(baseUrl, "/mfa/confirm", jar, csrf, { code: totp.generate() });
        const ack = await postAdmin(baseUrl, "/mfa/acknowledge-recovery", jar, csrf, { acknowledged: true });
        csrf = ack.json.csrfToken || csrf;
        assert.ok(jar.get("orbix_admin_session"));

        // Polling GET /api/admin/auth/session does NOT extend last_activity_at
        const sessionObj = [...db.sessions.values()][0]!;
        const initialLastActivity = new Date(Date.now() - 10 * 60 * 1000);
        sessionObj.last_activity_at = initialLastActivity;

        const pollRes = await fetch(`${baseUrl}/api/admin/auth/session`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(pollRes.status, 200);
        assert.equal(sessionObj.last_activity_at.getTime(), initialLastActivity.getTime());

        // Past 15m idle timeout -> rejected & revoked
        sessionObj.last_activity_at = new Date(Date.now() - 16 * 60 * 1000);
        const idleExpiredRes = await fetch(`${baseUrl}/api/admin/auth/session`, {
            headers: { Cookie: jar.header() },
        });
        const idleJson: any = await idleExpiredRes.json();
        assert.equal(idleJson.authenticated, false);
        assert.ok(sessionObj.revoked_at);
        assert.equal(sessionObj.revocation_reason, "idle_timeout");

        // Fresh session past 8h absolute lifetime -> rejected & revoked
        db.mfaRecords.get(account.id)!.last_accepted_step = -1;
        csrf = await getCsrf(baseUrl, jar);
        const s2 = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "ops.admin",
            password: `${pass}Rotated`,
        });
        csrf = s2.json.csrfToken || csrf;
        await postAdmin(baseUrl, "/mfa/verify", jar, csrf, { code: totp.generate() });

        const latestSession = [...db.sessions.values()].find((x) => !x.revoked_at)!;
        latestSession.expires_at = new Date(Date.now() - 1000);
        const absProbe = await fetch(`${baseUrl}/api/admin/protected-probe`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(absProbe.status, 401);
        assert.equal(latestSession.revocation_reason, "absolute_timeout");

        // Operator password reset, MFA reset, and disable revoke active sessions immediately
        db.mfaRecords.get(account.id)!.last_accepted_step = -1;
        csrf = await getCsrf(baseUrl, jar);
        const s3 = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "ops.admin",
            password: `${pass}Rotated`,
        });
        csrf = s3.json.csrfToken || csrf;
        const v3 = await postAdmin(baseUrl, "/mfa/verify", jar, csrf, { code: totp.generate() });
        csrf = v3.json.csrfToken || csrf;
        const beforeDisable = await fetch(`${baseUrl}/api/admin/protected-probe`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(beforeDisable.status, 200);

        await AdminAuthService.setAdminActiveStatusByOperator({ identifier: "ops.admin", active: false });
        const afterDisable = await fetch(`${baseUrl}/api/admin/protected-probe`, {
            headers: { Cookie: jar.header() },
        });
        assert.equal(afterDisable.status, 401);

        // Disabled account returns identical 401 on sign-in
        const disabledSignin = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "ops.admin",
            password: `${pass}Rotated`,
        });
        assert.equal(disabledSignin.res.status, 401);
        assert.equal(disabledSignin.json.message, "Invalid administrator credentials.");

        await AdminAuthService.setAdminActiveStatusByOperator({ identifier: "ops.admin", active: true });
        await AdminAuthService.resetAdminMfaByOperator({
            identifier: "ops.admin",
            operatorConfirmed: true,
        });
        assert.equal(db.mfaRecords.get(account.id)!.is_enrolled, false);

        // Expired MFA challenge is rejected
        const s4 = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "ops.admin",
            password: `${pass}Rotated`,
        });
        assert.equal(s4.res.status, 200);
        csrf = s4.json.csrfToken || csrf;
        for (const c of db.challenges.values()) {
            if (!c.consumed_at) c.expires_at = new Date(Date.now() - 1000);
        }
        const expiredSetup = await postAdmin(baseUrl, "/mfa/setup", jar, csrf, {});
        assert.equal(expiredSetup.res.status, 401);

        // Operator password reset forces must_change_password = true and revokes any active session
        const tempReset = "ResetOperatorPassphrase!2026";
        await AdminAuthService.resetAdminPasswordByOperator({
            identifier: "ops.admin",
            newPassword: tempReset,
            confirmPassword: tempReset,
        });
        assert.equal(db.accounts.get(account.id)!.must_change_password, true);
    });
});

test("POST /mfa/verify returns 409 MFA_KEY_MISMATCH cleanly instead of 500 when stored MFA ciphertext key mismatches", async () => {
    await withMockedAdminHarness(async ({ baseUrl, db }) => {
        const jar = new CookieJar();
        const pass = "OrbixKeyMismatch!2026#AdminPass";
        const account = await AdminAuthService.provisionAdmin({
            email: "mismatch@orbix.world",
            username: "mismatch.admin",
            firstName: "Key",
            lastName: "Mismatch",
            password: pass,
            confirmPassword: pass,
        });

        let csrf = await getCsrf(baseUrl, jar);
        const s1 = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "mismatch@orbix.world",
            password: pass,
        });
        assert.equal(s1.res.status, 200);
        csrf = s1.json.csrfToken || csrf;

        const rotatedPass = `${pass}Rotated`;
        await postAdmin(baseUrl, "/change-initial-password", jar, csrf, {
            newPassword: rotatedPass,
            confirmPassword: rotatedPass,
        });

        const setup = await postAdmin(baseUrl, "/mfa/setup", jar, csrf, {});
        assert.equal(setup.res.status, 200);
        const totp = new OTPAuth.TOTP({
            issuer: "Orbix Admin",
            algorithm: "SHA1",
            digits: 6,
            period: 30,
            secret: OTPAuth.Secret.fromBase32(setup.json.manualEntryKey),
        });
        await postAdmin(baseUrl, "/mfa/confirm", jar, csrf, { code: totp.generate() });
        const ack = await postAdmin(baseUrl, "/mfa/acknowledge-recovery", jar, csrf, { acknowledged: true });
        assert.equal(ack.res.status, 200);
        csrf = ack.json.csrfToken || csrf;
        await postAdmin(baseUrl, "/signout", jar, csrf, {});

        // Simulate key rotation mismatch on stored ciphertext (e.g. legacy ephemeral dev key)
        const rec = db.mfaRecords.get(account.id)!;
        rec.encrypted_secret = `v1:${Buffer.alloc(12, 1).toString("base64")}:${Buffer.alloc(32, 2).toString("base64")}:${Buffer.alloc(16, 3).toString("base64")}`;

        csrf = await getCsrf(baseUrl, jar);
        const s2 = await postAdmin(baseUrl, "/signin", jar, csrf, {
            identifier: "mismatch@orbix.world",
            password: rotatedPass,
        });
        assert.equal(s2.res.status, 200);
        assert.equal(s2.json.nextStep, "mfa_verify_required");
        csrf = s2.json.csrfToken || csrf;

        const verifyRes = await postAdmin(baseUrl, "/mfa/verify", jar, csrf, { code: "123456" });
        assert.equal(verifyRes.res.status, 409);
        assert.equal(verifyRes.json.code, "MFA_KEY_MISMATCH");
    });
});
