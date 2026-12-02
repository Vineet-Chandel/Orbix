import type { PoolClient } from "pg";
import { pool, query } from "../../database/client.js";
import { logServiceEvent } from "../../utils/serviceLog.js";
import { ADMIN_AUDIT_EVENTS, recordAdminAuditEvent } from "./adminAuditService.js";
import { getAdminAuthConfig, type AdminAuthConfig } from "./adminConfig.js";
import {
    buildTotpEnrollmentDisplayFromEncrypted,
    decryptMfaSecret,
    encryptMfaSecret,
    generateRecoveryCodeBatch,
    generateTotpEnrollmentData,
    verifyRecoveryCodeHash,
    verifyTotpCode,
} from "./adminMfaService.js";
import {
    hashAdminPassword,
    normalizeAdminEmail,
    normalizeAdminUsername,
    validateAdminEmail,
    validateAdminHumanName,
    validateAdminPasswordPolicy,
    validateAdminUsername,
    verifyAdminPassword,
    verifyDummyAdminPassword,
} from "./adminPasswordService.js";
import {
    AdminAuthRateLimitError,
    AdminRateLimitService,
    AdminSecurityDependencyUnavailableError,
} from "./adminRateLimitService.js";
import {
    consumeAdminChallengeAtomically,
    createAdminSession,
    incrementChallengeFailure,
    issueAdminChallenge,
    loadActiveAdminChallenge,
    revokeAllAdminSessionsAndChallenges,
    type AdminChallengePurpose,
} from "./adminSessionService.js";

export type AdminOnboardingStep =
    | "change_initial_password"
    | "mfa_setup_required"
    | "mfa_verify_required"
    | "acknowledge_recovery_codes";

export class AdminAuthError extends Error {
    public readonly statusCode: number;
    public readonly code: string;

    constructor(message: string, statusCode = 400, code = "ADMIN_AUTH_ERROR") {
        super(message);
        this.name = "AdminAuthError";
        this.statusCode = statusCode;
        this.code = code;
    }
}

export interface AdminRequestContext {
    requestId?: string | null | undefined;
    clientIp?: string | null | undefined;
    userAgent?: string | null | undefined;
    config?: AdminAuthConfig | undefined;
}

export interface ProvisionedAdminSummary {
    id: string;
    email: string;
    username: string;
    firstName: string;
    lastName: string;
    isActive: boolean;
    mustChangePassword: boolean;
    createdAt: string;
}

export function mapChallengePurposeToStep(purpose: AdminChallengePurpose): AdminOnboardingStep {
    switch (purpose) {
        case "password_change_required":
            return "change_initial_password";
        case "mfa_enroll_required":
        case "mfa_reenroll_required":
            return "mfa_setup_required";
        case "recovery_ack_required":
            return "acknowledge_recovery_codes";
        case "mfa_verify_required":
        default:
            return "mfa_verify_required";
    }
}

async function resolveAdminByIdentifier(
    identifier: string,
    dbClient?: PoolClient,
): Promise<{
    id: string;
    email: string;
    normalizedEmail: string;
    username: string;
    normalizedUsername: string;
    firstName: string;
    lastName: string;
    isActive: boolean;
    disabledAt: Date | null;
    mustChangePassword: boolean;
    passwordHash: string;
} | null> {
    const trimmed = identifier.trim();
    if (!trimmed) return null;
    const normalized = trimmed.includes("@") ? normalizeAdminEmail(trimmed) : normalizeAdminUsername(trimmed);
    const executor = dbClient ?? { query };
    const res = await executor.query(
        `SELECT id, email, normalized_email, username, normalized_username, first_name, last_name,
                is_active, disabled_at, must_change_password, password_hash
         FROM orbix_admin.admin_accounts
         WHERE normalized_email = $1 OR normalized_username = $1
         LIMIT 1;`,
        [normalized],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
        id: row.id,
        email: row.email,
        normalizedEmail: row.normalized_email,
        username: row.username,
        normalizedUsername: row.normalized_username,
        firstName: row.first_name,
        lastName: row.last_name,
        isActive: Boolean(row.is_active),
        disabledAt: row.disabled_at ? new Date(row.disabled_at) : null,
        mustChangePassword: Boolean(row.must_change_password),
        passwordHash: row.password_hash,
    };
}

export class AdminAuthService {
    static async provisionAdmin(params: {
        email: string;
        username: string;
        firstName: string;
        lastName: string;
        password: string;
        confirmPassword: string;
        operatorIdentifier?: string;
    }): Promise<ProvisionedAdminSummary> {
        const emailCheck = validateAdminEmail(params.email);
        if (!emailCheck.ok) throw new AdminAuthError(emailCheck.message, 400, "INVALID_EMAIL");

        const usernameCheck = validateAdminUsername(params.username);
        if (!usernameCheck.ok) throw new AdminAuthError(usernameCheck.message, 400, "INVALID_USERNAME");

        const firstNameCheck = validateAdminHumanName(params.firstName, "First name");
        if (!firstNameCheck.ok) throw new AdminAuthError(firstNameCheck.message, 400, "INVALID_NAME");

        const lastNameCheck = validateAdminHumanName(params.lastName, "Last name");
        if (!lastNameCheck.ok) throw new AdminAuthError(lastNameCheck.message, 400, "INVALID_NAME");

        if (params.password !== params.confirmPassword) {
            throw new AdminAuthError("Password and confirmation do not match.", 400, "PASSWORD_MISMATCH");
        }

        const pwdPolicy = validateAdminPasswordPolicy(params.password, {
            email: emailCheck.email,
            username: usernameCheck.username,
            firstName: firstNameCheck.value,
            lastName: lastNameCheck.value,
        });
        if (!pwdPolicy.ok) throw new AdminAuthError(pwdPolicy.message, 400, "WEAK_PASSWORD");

        const passwordHash = await hashAdminPassword(params.password);
        const client = await pool.connect();

        try {
            await client.query("BEGIN");
            const inserted = await client.query(
                `INSERT INTO orbix_admin.admin_accounts
                    (email, normalized_email, username, normalized_username, first_name, last_name,
                     password_hash, is_active, must_change_password)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, true, true)
                 RETURNING id, email, username, first_name, last_name, is_active, must_change_password, created_at;`,
                [
                    emailCheck.email,
                    emailCheck.normalizedEmail,
                    usernameCheck.username,
                    usernameCheck.normalizedUsername,
                    firstNameCheck.value,
                    lastNameCheck.value,
                    passwordHash,
                ],
            );

            const account = inserted.rows[0]!;
            await client.query(
                `INSERT INTO orbix_admin.admin_mfa (admin_id, is_enrolled)
                 VALUES ($1, false)
                 ON CONFLICT (admin_id) DO NOTHING;`,
                [account.id],
            );

            await recordAdminAuditEvent(
                {
                    adminId: account.id,
                    eventType: ADMIN_AUDIT_EVENTS.PROVISIONED,
                    outcome: "success",
                    metadata: {
                        source: "cli",
                        operator: params.operatorIdentifier || "cli-operator",
                        mustChangePassword: true,
                    },
                },
                client,
            );

            await client.query("COMMIT");

            return {
                id: account.id,
                email: account.email,
                username: account.username,
                firstName: account.first_name,
                lastName: account.last_name,
                isActive: Boolean(account.is_active),
                mustChangePassword: Boolean(account.must_change_password),
                createdAt: new Date(account.created_at).toISOString(),
            };
        } catch (error: any) {
            await client.query("ROLLBACK").catch(() => {});
            if (error?.code === "23505") {
                throw new AdminAuthError(
                    "An administrator account with this email or username already exists.",
                    409,
                    "DUPLICATE_ADMIN",
                );
            }
            throw error;
        } finally {
            client.release();
        }
    }

    static async signinWithPassword(
        params: {
            identifier: string;
            password: string;
        },
        ctx: AdminRequestContext = {},
    ): Promise<{
        nextStep: AdminOnboardingStep;
        challengeToken: string;
        expiresAt: string;
    }> {
        const config = ctx.config ?? getAdminAuthConfig();
        const rawIdentifier = typeof params.identifier === "string" ? params.identifier.trim() : "";
        const rawPassword = typeof params.password === "string" ? params.password : "";

        if (
            !rawIdentifier ||
            rawIdentifier.length > 254 ||
            /[\u0000-\u001F\u007F]/.test(rawIdentifier) ||
            !rawPassword ||
            rawPassword.length > 256
        ) {
            throw new AdminAuthError("Invalid administrator credentials.", 401, "INVALID_CREDENTIALS");
        }

        const normalizedIdentifier = rawIdentifier.includes("@")
            ? normalizeAdminEmail(rawIdentifier)
            : normalizeAdminUsername(rawIdentifier);
        const clientIp = ctx.clientIp || "unknown";

        try {
            await AdminRateLimitService.checkAndConsumePreAuthLimits({
                ip: clientIp,
                normalizedIdentifier,
                config,
            });
        } catch (err) {
            if (err instanceof AdminAuthRateLimitError) {
                await recordAdminAuditEvent({
                    eventType: ADMIN_AUDIT_EVENTS.RATE_LIMIT_TRIGGERED,
                    outcome: "blocked",
                    requestId: ctx.requestId,
                    clientIp,
                    userAgent: ctx.userAgent,
                    metadata: { dimension: err.dimension, phase: "signin" },
                });
            }
            throw err;
        }

        await recordAdminAuditEvent({
            eventType: ADMIN_AUDIT_EVENTS.SIGNIN_ATTEMPTED,
            outcome: "success",
            requestId: ctx.requestId,
            clientIp,
            userAgent: ctx.userAgent,
            metadata: { identifierKind: rawIdentifier.includes("@") ? "email" : "username" },
        });

        const res = await query(
            `SELECT a.id,
                    a.password_hash,
                    a.is_active,
                    a.disabled_at,
                    a.must_change_password,
                    COALESCE(m.is_enrolled, false) AS mfa_enrolled
             FROM orbix_admin.admin_accounts a
             LEFT JOIN orbix_admin.admin_mfa m ON m.admin_id = a.id
             WHERE a.normalized_email = $1 OR a.normalized_username = $1
             LIMIT 1;`,
            [normalizedIdentifier],
        );

        const account = res.rows[0];
        if (!account) {
            await verifyDummyAdminPassword(rawPassword);
            await AdminRateLimitService.recordSigninFailure({
                ip: clientIp,
                normalizedIdentifier,
                config,
            });
            await recordAdminAuditEvent({
                eventType: ADMIN_AUDIT_EVENTS.PASSWORD_FAILED,
                outcome: "failure",
                requestId: ctx.requestId,
                clientIp,
                userAgent: ctx.userAgent,
                metadata: { reason: "unknown_identity" },
            });
            throw new AdminAuthError("Invalid administrator credentials.", 401, "INVALID_CREDENTIALS");
        }

        if (!account.is_active || account.disabled_at) {
            await verifyDummyAdminPassword(rawPassword);
            await AdminRateLimitService.recordSigninFailure({
                ip: clientIp,
                normalizedIdentifier,
                adminId: account.id,
                config,
            });
            await recordAdminAuditEvent({
                adminId: account.id,
                eventType: ADMIN_AUDIT_EVENTS.PASSWORD_FAILED,
                outcome: "blocked",
                requestId: ctx.requestId,
                clientIp,
                userAgent: ctx.userAgent,
                metadata: { reason: "account_disabled" },
            });
            throw new AdminAuthError("Invalid administrator credentials.", 401, "INVALID_CREDENTIALS");
        }

        const verification = await verifyAdminPassword(account.password_hash, rawPassword);
        if (!verification.verified) {
            await AdminRateLimitService.recordSigninFailure({
                ip: clientIp,
                normalizedIdentifier,
                adminId: account.id,
                config,
            });
            await recordAdminAuditEvent({
                adminId: account.id,
                eventType: ADMIN_AUDIT_EVENTS.PASSWORD_FAILED,
                outcome: "failure",
                requestId: ctx.requestId,
                clientIp,
                userAgent: ctx.userAgent,
                metadata: { reason: "invalid_password" },
            });
            throw new AdminAuthError("Invalid administrator credentials.", 401, "INVALID_CREDENTIALS");
        }

        if (verification.needsRehash) {
            const upgradedHash = await hashAdminPassword(rawPassword);
            await query(
                `UPDATE orbix_admin.admin_accounts
                 SET password_hash = $2, updated_at = NOW()
                 WHERE id = $1;`,
                [account.id, upgradedHash],
            );
        }

        await AdminRateLimitService.clearIdentifierFailureCooldown(normalizedIdentifier, config);

        let purpose: AdminChallengePurpose = "mfa_verify_required";
        if (account.must_change_password) {
            purpose = "password_change_required";
        } else if (!account.mfa_enrolled) {
            purpose = "mfa_enroll_required";
        }

        const challenge = await issueAdminChallenge({
            adminId: account.id,
            purpose,
            clientIp,
            userAgent: ctx.userAgent,
            config,
        });

        await recordAdminAuditEvent({
            adminId: account.id,
            eventType: ADMIN_AUDIT_EVENTS.PASSWORD_VERIFIED,
            outcome: "success",
            requestId: ctx.requestId,
            clientIp,
            userAgent: ctx.userAgent,
            metadata: { nextPurpose: purpose },
        });

        return {
            nextStep: mapChallengePurposeToStep(purpose),
            challengeToken: challenge.rawToken,
            expiresAt: challenge.expiresAt.toISOString(),
        };
    }

    static async changeInitialPassword(
        params: {
            challengeToken: string | undefined;
            newPassword: string;
            confirmPassword: string;
        },
        ctx: AdminRequestContext = {},
    ): Promise<{
        nextStep: AdminOnboardingStep;
        challengeToken: string;
        expiresAt: string;
    }> {
        const config = ctx.config ?? getAdminAuthConfig();
        const challenge = await loadActiveAdminChallenge(params.challengeToken, ["password_change_required"]);
        if (!challenge || !challenge.mustChangePassword) {
            throw new AdminAuthError(
                "Password rotation challenge is missing, invalid, or expired.",
                401,
                "CHALLENGE_REQUIRED",
            );
        }

        await AdminRateLimitService.checkAndConsumeChallengeAttempt({
            ip: ctx.clientIp || "unknown",
            challengeId: challenge.id,
            adminId: challenge.adminId,
            scope: "password_change",
            config,
        });

        if (params.newPassword !== params.confirmPassword) {
            throw new AdminAuthError("New password and confirmation do not match.", 400, "PASSWORD_MISMATCH");
        }

        const policy = validateAdminPasswordPolicy(params.newPassword, {
            email: challenge.email,
            username: challenge.username,
            firstName: challenge.firstName,
            lastName: challenge.lastName,
        });
        if (!policy.ok) {
            throw new AdminAuthError(policy.message, 400, "WEAK_PASSWORD");
        }

        const sameAsInitial = await verifyAdminPassword(challenge.passwordHash, params.newPassword);
        if (sameAsInitial.verified) {
            throw new AdminAuthError(
                "Replacement password must differ from your temporary initial password.",
                400,
                "PASSWORD_REUSED",
            );
        }

        const newHash = await hashAdminPassword(params.newPassword);
        const client = await pool.connect();

        try {
            await client.query("BEGIN");
            const consumed = await consumeAdminChallengeAtomically(
                challenge.id,
                ["password_change_required"],
                client,
            );
            if (!consumed) {
                throw new AdminAuthError("Challenge has already been consumed or expired.", 401, "CHALLENGE_EXPIRED");
            }

            await client.query(
                `UPDATE orbix_admin.admin_accounts
                 SET password_hash = $2,
                     must_change_password = false,
                     password_changed_at = NOW(),
                     credentials_invalidated_at = NOW(),
                     updated_at = NOW()
                 WHERE id = $1 AND is_active = true AND must_change_password = true;`,
                [challenge.adminId, newHash],
            );

            await revokeAllAdminSessionsAndChallenges(challenge.adminId, "initial_password_changed", client);

            const mfaRow = await client.query<{ is_enrolled: boolean }>(
                `SELECT is_enrolled FROM orbix_admin.admin_mfa WHERE admin_id = $1 LIMIT 1;`,
                [challenge.adminId],
            );
            const nextPurpose: AdminChallengePurpose = mfaRow.rows[0]?.is_enrolled
                ? "mfa_verify_required"
                : "mfa_enroll_required";

            const nextChallenge = await issueAdminChallenge(
                {
                    adminId: challenge.adminId,
                    purpose: nextPurpose,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    config,
                },
                client,
            );

            await recordAdminAuditEvent(
                {
                    adminId: challenge.adminId,
                    eventType: ADMIN_AUDIT_EVENTS.INITIAL_PASSWORD_CHANGED,
                    outcome: "success",
                    requestId: ctx.requestId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    metadata: { nextPurpose },
                },
                client,
            );

            await client.query("COMMIT");

            return {
                nextStep: mapChallengePurposeToStep(nextPurpose),
                challengeToken: nextChallenge.rawToken,
                expiresAt: nextChallenge.expiresAt.toISOString(),
            };
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }

    static async initiateMfaSetup(
        params: { challengeToken: string | undefined; regenerate?: boolean | undefined },
        ctx: AdminRequestContext = {},
    ): Promise<{
        otpauthUri: string;
        manualEntryKey: string;
        qrCodeDataUrl: string;
        issuer: string;
        accountLabel: string;
        challengeExpiresAt: string;
    }> {
        const config = ctx.config ?? getAdminAuthConfig();
        const challenge = await loadActiveAdminChallenge(params.challengeToken, [
            "mfa_enroll_required",
            "mfa_reenroll_required",
        ]);
        if (!challenge || challenge.mustChangePassword || challenge.mfaEnrolled) {
            throw new AdminAuthError(
                "MFA enrollment challenge is missing, invalid, or no longer eligible.",
                401,
                "CHALLENGE_REQUIRED",
            );
        }

        await AdminRateLimitService.checkAndConsumeChallengeAttempt({
            ip: ctx.clientIp || "unknown",
            challengeId: challenge.id,
            adminId: challenge.adminId,
            scope: "setup",
            config,
        });

        const accountLabel = challenge.email;
        const existingRes = await query(
            `SELECT pending_encrypted_secret, pending_expires_at, pending_key_version, is_enrolled
             FROM orbix_admin.admin_mfa
             WHERE admin_id = $1
             LIMIT 1;`,
            [challenge.adminId],
        );

        const existing = existingRes.rows[0];
        if (existing?.is_enrolled) {
            throw new AdminAuthError("MFA is already enrolled for this administrator.", 409, "MFA_ALREADY_ENROLLED");
        }

        const hasValidPending =
            !params.regenerate &&
            existing?.pending_encrypted_secret &&
            existing.pending_expires_at &&
            new Date(existing.pending_expires_at).getTime() > Date.now() + 15_000;

        if (hasValidPending) {
            try {
                const display = await buildTotpEnrollmentDisplayFromEncrypted(
                    challenge.adminId,
                    existing.pending_encrypted_secret,
                    Number(existing.pending_key_version || 1),
                    accountLabel,
                );
                return {
                    ...display,
                    challengeExpiresAt: challenge.expiresAt.toISOString(),
                };
            } catch {
                // Pending secret could not be decrypted under active key; regenerate cleanly below.
            }
        }

        const generated = await generateTotpEnrollmentData(challenge.adminId, accountLabel);
        const pendingExpiresAt = new Date(Date.now() + Math.max(config.challengeTtlSeconds, 300) * 1000);

        await query(
            `INSERT INTO orbix_admin.admin_mfa
                (admin_id, pending_encrypted_secret, pending_expires_at, pending_key_version, is_enrolled)
             VALUES ($1, $2, $3, $4, false)
             ON CONFLICT (admin_id) DO UPDATE
             SET pending_encrypted_secret = EXCLUDED.pending_encrypted_secret,
                 pending_expires_at = EXCLUDED.pending_expires_at,
                 pending_key_version = EXCLUDED.pending_key_version,
                 updated_at = NOW()
             WHERE orbix_admin.admin_mfa.is_enrolled = false;`,
            [challenge.adminId, generated.encryptedSecret, pendingExpiresAt, generated.keyVersion],
        );

        await recordAdminAuditEvent({
            adminId: challenge.adminId,
            eventType: ADMIN_AUDIT_EVENTS.MFA_ENROLL_INITIATED,
            outcome: "success",
            requestId: ctx.requestId,
            clientIp: ctx.clientIp,
            userAgent: ctx.userAgent,
            metadata: { mode: challenge.purpose },
        });

        return {
            otpauthUri: generated.otpauthUri,
            manualEntryKey: generated.manualEntryKey,
            qrCodeDataUrl: generated.qrCodeDataUrl,
            issuer: generated.issuer,
            accountLabel: generated.accountLabel,
            challengeExpiresAt: challenge.expiresAt.toISOString(),
        };
    }

    static async confirmMfaEnrollment(
        params: { challengeToken: string | undefined; code: string },
        ctx: AdminRequestContext = {},
    ): Promise<{
        nextStep: "acknowledge_recovery_codes";
        recoveryCodes: string[];
        challengeToken: string;
        expiresAt: string;
    }> {
        const config = ctx.config ?? getAdminAuthConfig();
        const challenge = await loadActiveAdminChallenge(params.challengeToken, [
            "mfa_enroll_required",
            "mfa_reenroll_required",
        ]);
        if (!challenge || challenge.mustChangePassword || challenge.mfaEnrolled) {
            throw new AdminAuthError(
                "MFA confirmation challenge is missing, invalid, or expired.",
                401,
                "CHALLENGE_REQUIRED",
            );
        }

        await AdminRateLimitService.checkAndConsumeChallengeAttempt({
            ip: ctx.clientIp || "unknown",
            challengeId: challenge.id,
            adminId: challenge.adminId,
            scope: "mfa",
            config,
        });

        const code = typeof params.code === "string" ? params.code.trim() : "";
        const mfaRes = await query(
            `SELECT pending_encrypted_secret, pending_expires_at, pending_key_version, is_enrolled
             FROM orbix_admin.admin_mfa
             WHERE admin_id = $1
             LIMIT 1;`,
            [challenge.adminId],
        );
        const mfaRow = mfaRes.rows[0];
        if (!mfaRow || mfaRow.is_enrolled || !mfaRow.pending_encrypted_secret || !mfaRow.pending_expires_at) {
            throw new AdminAuthError("MFA setup has not been initiated. Start setup again.", 400, "MFA_SETUP_REQUIRED");
        }
        if (new Date(mfaRow.pending_expires_at).getTime() <= Date.now()) {
            throw new AdminAuthError("MFA setup secret expired. Generate a new setup QR code.", 401, "MFA_SETUP_EXPIRED");
        }

        let secret: string;
        try {
            ({ secret } = decryptMfaSecret(
                mfaRow.pending_encrypted_secret,
                challenge.adminId,
                Number(mfaRow.pending_key_version || 1),
            ));
        } catch {
            throw new AdminAuthError(
                "MFA setup secret could not be verified with the active encryption key. Regenerate the QR code and try again.",
                400,
                "MFA_SETUP_EXPIRED",
            );
        }
        const totpResult = verifyTotpCode(secret, code);
        if (!totpResult.valid) {
            const { exhausted } = await incrementChallengeFailure(challenge.id, config.maxMfaAttempts);
            await recordAdminAuditEvent({
                adminId: challenge.adminId,
                eventType: ADMIN_AUDIT_EVENTS.MFA_VERIFY_FAILED,
                outcome: "failure",
                requestId: ctx.requestId,
                clientIp: ctx.clientIp,
                userAgent: ctx.userAgent,
                metadata: { stage: "enrollment", exhausted },
            });
            throw new AdminAuthError(
                exhausted
                    ? "Too many invalid authenticator codes. Please sign in again."
                    : "Invalid 6-digit authenticator code.",
                401,
                "INVALID_MFA_CODE",
            );
        }

        const freshSecretPayload = encryptMfaSecret(secret, challenge.adminId);
        const recoveryBatch = await generateRecoveryCodeBatch();
        const client = await pool.connect();

        try {
            await client.query("BEGIN");
            const consumed = await consumeAdminChallengeAtomically(
                challenge.id,
                ["mfa_enroll_required", "mfa_reenroll_required"],
                client,
            );
            if (!consumed) {
                throw new AdminAuthError("MFA enrollment challenge has already been consumed.", 401, "CHALLENGE_EXPIRED");
            }

            const activated = await client.query(
                `UPDATE orbix_admin.admin_mfa
                 SET encrypted_secret = $2,
                     key_version = $3,
                     pending_encrypted_secret = NULL,
                     pending_expires_at = NULL,
                     pending_key_version = NULL,
                     is_enrolled = true,
                     enrolled_at = NOW(),
                     last_accepted_step = $4,
                     updated_at = NOW()
                 WHERE admin_id = $1 AND is_enrolled = false
                 RETURNING admin_id;`,
                [
                    challenge.adminId,
                    freshSecretPayload.encryptedSecret,
                    freshSecretPayload.keyVersion,
                    totpResult.acceptedStep,
                ],
            );
            if ((activated.rowCount ?? 0) !== 1) {
                throw new AdminAuthError("MFA enrollment state conflict.", 409, "MFA_CONFLICT");
            }

            // Retire any prior unconsumed recovery codes cleanly before storing the fresh batch
            await client.query(
                `DELETE FROM orbix_admin.admin_mfa_recovery_codes
                 WHERE admin_id = $1 AND used_at IS NULL;`,
                [challenge.adminId],
            );

            for (const hashedCode of recoveryBatch.hashedCodes) {
                await client.query(
                    `INSERT INTO orbix_admin.admin_mfa_recovery_codes (admin_id, code_hash, batch_id)
                     VALUES ($1, $2, $3);`,
                    [challenge.adminId, hashedCode, recoveryBatch.batchId],
                );
            }

            const ackChallenge = await issueAdminChallenge(
                {
                    adminId: challenge.adminId,
                    purpose: "recovery_ack_required",
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    config,
                },
                client,
            );

            await recordAdminAuditEvent(
                {
                    adminId: challenge.adminId,
                    eventType: ADMIN_AUDIT_EVENTS.MFA_ENROLL_COMPLETED,
                    outcome: "success",
                    requestId: ctx.requestId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    metadata: { recoveryCodeCount: recoveryBatch.plaintextCodes.length },
                },
                client,
            );

            await client.query("COMMIT");

            return {
                nextStep: "acknowledge_recovery_codes",
                recoveryCodes: recoveryBatch.plaintextCodes,
                challengeToken: ackChallenge.rawToken,
                expiresAt: ackChallenge.expiresAt.toISOString(),
            };
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }

    static async acknowledgeRecoveryCodesAndCreateSession(
        params: { challengeToken: string | undefined; acknowledged: boolean },
        ctx: AdminRequestContext = {},
    ): Promise<{
        sessionToken: string;
        sessionId: string;
        expiresAt: string;
        idleTimeoutSeconds: number;
        admin: {
            id: string;
            email: string;
            username: string;
            firstName: string;
            lastName: string;
        };
    }> {
        const config = ctx.config ?? getAdminAuthConfig();
        if (!params.acknowledged) {
            throw new AdminAuthError(
                "You must confirm that your recovery codes have been saved before continuing.",
                400,
                "RECOVERY_ACK_REQUIRED",
            );
        }

        const challenge = await loadActiveAdminChallenge(params.challengeToken, ["recovery_ack_required"]);
        if (!challenge || challenge.mustChangePassword || !challenge.mfaEnrolled) {
            throw new AdminAuthError(
                "Recovery acknowledgement challenge is missing, invalid, or expired.",
                401,
                "CHALLENGE_REQUIRED",
            );
        }

        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            const consumed = await consumeAdminChallengeAtomically(
                challenge.id,
                ["recovery_ack_required"],
                client,
            );
            if (!consumed) {
                throw new AdminAuthError("Challenge has already been consumed or expired.", 401, "CHALLENGE_EXPIRED");
            }

            await client.query(
                `UPDATE orbix_admin.admin_accounts
                 SET last_login_at = NOW(), updated_at = NOW()
                 WHERE id = $1;`,
                [challenge.adminId],
            );

            await recordAdminAuditEvent(
                {
                    adminId: challenge.adminId,
                    eventType: ADMIN_AUDIT_EVENTS.RECOVERY_CODES_ACKNOWLEDGED,
                    outcome: "success",
                    requestId: ctx.requestId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                },
                client,
            );

            const session = await createAdminSession(
                {
                    adminId: challenge.adminId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    requestId: ctx.requestId,
                    config,
                },
                client,
            );

            await client.query("COMMIT");

            return {
                sessionToken: session.rawToken,
                sessionId: session.sessionId,
                expiresAt: session.expiresAt.toISOString(),
                idleTimeoutSeconds: session.idleTimeoutSeconds,
                admin: {
                    id: challenge.adminId,
                    email: challenge.email,
                    username: challenge.username,
                    firstName: challenge.firstName,
                    lastName: challenge.lastName,
                },
            };
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }

    static async verifyMfaAndCreateSession(
        params: { challengeToken: string | undefined; code: string },
        ctx: AdminRequestContext = {},
    ): Promise<{
        sessionToken: string;
        sessionId: string;
        expiresAt: string;
        idleTimeoutSeconds: number;
        admin: {
            id: string;
            email: string;
            username: string;
            firstName: string;
            lastName: string;
        };
    }> {
        const config = ctx.config ?? getAdminAuthConfig();
        const challenge = await loadActiveAdminChallenge(params.challengeToken, ["mfa_verify_required"]);
        if (!challenge || challenge.mustChangePassword || !challenge.mfaEnrolled) {
            throw new AdminAuthError(
                "MFA verification challenge is missing, invalid, or expired.",
                401,
                "CHALLENGE_REQUIRED",
            );
        }

        try {
            await AdminRateLimitService.checkAndConsumeChallengeAttempt({
                ip: ctx.clientIp || "unknown",
                challengeId: challenge.id,
                adminId: challenge.adminId,
                scope: "mfa",
                config,
            });
        } catch (err) {
            if (err instanceof AdminAuthRateLimitError) {
                await recordAdminAuditEvent({
                    adminId: challenge.adminId,
                    eventType: ADMIN_AUDIT_EVENTS.RATE_LIMIT_TRIGGERED,
                    outcome: "blocked",
                    requestId: ctx.requestId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    metadata: { dimension: err.dimension, phase: "mfa_verify" },
                });
            }
            throw err;
        }

        const code = typeof params.code === "string" ? params.code.trim() : "";
        const mfaRes = await query(
            `SELECT encrypted_secret, key_version, is_enrolled
             FROM orbix_admin.admin_mfa
             WHERE admin_id = $1
             LIMIT 1;`,
            [challenge.adminId],
        );
        const mfaRow = mfaRes.rows[0];
        if (!mfaRow || !mfaRow.is_enrolled || !mfaRow.encrypted_secret) {
            throw new AdminAuthError("MFA verification is not configured.", 401, "MFA_NOT_ENROLLED");
        }

        let decrypted: ReturnType<typeof decryptMfaSecret>;
        try {
            decrypted = decryptMfaSecret(
                mfaRow.encrypted_secret,
                challenge.adminId,
                Number(mfaRow.key_version || 1),
            );
        } catch (error) {
            logServiceEvent(
                "admin.mfa.decrypt_failed",
                {
                    adminId: challenge.adminId,
                    keyVersion: Number(mfaRow.key_version || 1),
                    error: error instanceof Error ? error.message : "decrypt_failed",
                },
                "error",
            );
            throw new AdminAuthError(
                "Stored authenticator secret cannot be decrypted with the active encryption key. Use a one-time recovery code or ask an operator to reset MFA.",
                409,
                "MFA_KEY_MISMATCH",
            );
        }

        const totpResult = verifyTotpCode(decrypted.secret, code);
        if (!totpResult.valid) {
            const { exhausted } = await incrementChallengeFailure(challenge.id, config.maxMfaAttempts);
            await recordAdminAuditEvent({
                adminId: challenge.adminId,
                eventType: ADMIN_AUDIT_EVENTS.MFA_VERIFY_FAILED,
                outcome: "failure",
                requestId: ctx.requestId,
                clientIp: ctx.clientIp,
                userAgent: ctx.userAgent,
                metadata: { stage: "signin", exhausted },
            });
            throw new AdminAuthError(
                exhausted
                    ? "Too many invalid verification codes. Please sign in again."
                    : "Invalid 6-digit verification code.",
                401,
                "INVALID_MFA_CODE",
            );
        }

        const rotatedPayload = decrypted.needsRotation
            ? encryptMfaSecret(decrypted.secret, challenge.adminId)
            : null;

        const client = await pool.connect();
        try {
            await client.query("BEGIN");

            // Atomic monotonic step guard stops sequential and concurrent TOTP replay
            const stepGuard = await client.query(
                `UPDATE orbix_admin.admin_mfa
                 SET last_accepted_step = $2,
                     encrypted_secret = COALESCE($3, encrypted_secret),
                     key_version = COALESCE($4, key_version),
                     updated_at = NOW()
                 WHERE admin_id = $1
                   AND is_enrolled = true
                   AND ($2::bigint > COALESCE(last_accepted_step, -1))
                 RETURNING admin_id;`,
                [
                    challenge.adminId,
                    totpResult.acceptedStep,
                    rotatedPayload?.encryptedSecret ?? null,
                    rotatedPayload?.keyVersion ?? null,
                ],
            );

            if ((stepGuard.rowCount ?? 0) !== 1) {
                throw new AdminAuthError(
                    "This verification code has already been used. Wait for the next authenticator code.",
                    401,
                    "TOTP_REPLAY",
                );
            }

            const consumed = await consumeAdminChallengeAtomically(
                challenge.id,
                ["mfa_verify_required"],
                client,
            );
            if (!consumed) {
                throw new AdminAuthError("Challenge has already been consumed or expired.", 401, "CHALLENGE_EXPIRED");
            }

            await client.query(
                `UPDATE orbix_admin.admin_accounts
                 SET last_login_at = NOW(), updated_at = NOW()
                 WHERE id = $1;`,
                [challenge.adminId],
            );

            await recordAdminAuditEvent(
                {
                    adminId: challenge.adminId,
                    eventType: ADMIN_AUDIT_EVENTS.MFA_VERIFY_SUCCEEDED,
                    outcome: "success",
                    requestId: ctx.requestId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                },
                client,
            );

            const session = await createAdminSession(
                {
                    adminId: challenge.adminId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    requestId: ctx.requestId,
                    config,
                },
                client,
            );

            await client.query("COMMIT");

            return {
                sessionToken: session.rawToken,
                sessionId: session.sessionId,
                expiresAt: session.expiresAt.toISOString(),
                idleTimeoutSeconds: session.idleTimeoutSeconds,
                admin: {
                    id: challenge.adminId,
                    email: challenge.email,
                    username: challenge.username,
                    firstName: challenge.firstName,
                    lastName: challenge.lastName,
                },
            };
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            if (error instanceof AdminAuthError && error.code === "TOTP_REPLAY") {
                await recordAdminAuditEvent({
                    adminId: challenge.adminId,
                    eventType: ADMIN_AUDIT_EVENTS.MFA_VERIFY_FAILED,
                    outcome: "blocked",
                    requestId: ctx.requestId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    metadata: { reason: "totp_replay" },
                });
            }
            throw error;
        } finally {
            client.release();
        }
    }

    static async verifyRecoveryCodeAndForceReenroll(
        params: { challengeToken: string | undefined; recoveryCode: string },
        ctx: AdminRequestContext = {},
    ): Promise<{
        nextStep: "mfa_setup_required";
        challengeToken: string;
        expiresAt: string;
    }> {
        const config = ctx.config ?? getAdminAuthConfig();
        const challenge = await loadActiveAdminChallenge(params.challengeToken, ["mfa_verify_required"]);
        if (!challenge || challenge.mustChangePassword) {
            throw new AdminAuthError(
                "MFA verification challenge is missing, invalid, or expired.",
                401,
                "CHALLENGE_REQUIRED",
            );
        }

        await AdminRateLimitService.checkAndConsumeChallengeAttempt({
            ip: ctx.clientIp || "unknown",
            challengeId: challenge.id,
            adminId: challenge.adminId,
            scope: "recovery",
            config,
        });

        const candidateCode = typeof params.recoveryCode === "string" ? params.recoveryCode.trim() : "";
        if (!candidateCode || candidateCode.length > 64) {
            throw new AdminAuthError("Invalid recovery code.", 401, "INVALID_RECOVERY_CODE");
        }

        const client = await pool.connect();
        let rolledBack = false;
        try {
            await client.query("BEGIN");

            const unusedRes = await client.query<{ id: string; code_hash: string }>(
                `SELECT id, code_hash
                 FROM orbix_admin.admin_mfa_recovery_codes
                 WHERE admin_id = $1 AND used_at IS NULL
                 ORDER BY created_at DESC
                 FOR UPDATE;`,
                [challenge.adminId],
            );

            let matchedId: string | null = null;
            for (const row of unusedRes.rows) {
                if (await verifyRecoveryCodeHash(row.code_hash, candidateCode)) {
                    matchedId = row.id;
                    break;
                }
            }

            if (!matchedId) {
                await client.query("ROLLBACK");
                rolledBack = true;
                const { exhausted } = await incrementChallengeFailure(challenge.id, config.maxMfaAttempts);
                await recordAdminAuditEvent({
                    adminId: challenge.adminId,
                    eventType: ADMIN_AUDIT_EVENTS.MFA_VERIFY_FAILED,
                    outcome: "failure",
                    requestId: ctx.requestId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    metadata: { stage: "recovery", exhausted },
                });
                throw new AdminAuthError(
                    exhausted
                        ? "Too many invalid recovery attempts. Please sign in again."
                        : "Invalid or already consumed recovery code.",
                    401,
                    "INVALID_RECOVERY_CODE",
                );
            }

            const markUsed = await client.query(
                `UPDATE orbix_admin.admin_mfa_recovery_codes
                 SET used_at = NOW()
                 WHERE id = $1 AND used_at IS NULL
                 RETURNING id;`,
                [matchedId],
            );
            if ((markUsed.rowCount ?? 0) !== 1) {
                throw new AdminAuthError("Recovery code has already been consumed.", 401, "INVALID_RECOVERY_CODE");
            }

            const consumed = await consumeAdminChallengeAtomically(
                challenge.id,
                ["mfa_verify_required"],
                client,
            );
            if (!consumed) {
                throw new AdminAuthError("Challenge has already been consumed or expired.", 401, "CHALLENGE_EXPIRED");
            }

            // Require secure MFA re-enrollment before normal administrative access resumes
            await client.query(
                `UPDATE orbix_admin.admin_mfa
                 SET encrypted_secret = NULL,
                     pending_encrypted_secret = NULL,
                     pending_expires_at = NULL,
                     pending_key_version = NULL,
                     is_enrolled = false,
                     enrolled_at = NULL,
                     last_accepted_step = NULL,
                     updated_at = NOW()
                 WHERE admin_id = $1;`,
                [challenge.adminId],
            );

            await client.query(
                `UPDATE orbix_admin.admin_accounts
                 SET credentials_invalidated_at = NOW(), updated_at = NOW()
                 WHERE id = $1;`,
                [challenge.adminId],
            );

            await revokeAllAdminSessionsAndChallenges(challenge.adminId, "recovery_code_used", client);

            const reenrollChallenge = await issueAdminChallenge(
                {
                    adminId: challenge.adminId,
                    purpose: "mfa_reenroll_required",
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    config,
                },
                client,
            );

            await recordAdminAuditEvent(
                {
                    adminId: challenge.adminId,
                    eventType: ADMIN_AUDIT_EVENTS.RECOVERY_CODE_CONSUMED,
                    outcome: "success",
                    requestId: ctx.requestId,
                    clientIp: ctx.clientIp,
                    userAgent: ctx.userAgent,
                    metadata: { requiresMfaReenrollment: true },
                },
                client,
            );

            await client.query("COMMIT");

            return {
                nextStep: "mfa_setup_required",
                challengeToken: reenrollChallenge.rawToken,
                expiresAt: reenrollChallenge.expiresAt.toISOString(),
            };
        } catch (error) {
            if (!rolledBack) {
                await client.query("ROLLBACK").catch(() => {});
            }
            throw error;
        } finally {
            client.release();
        }
    }

    static async listAdmins(): Promise<
        Array<{
            id: string;
            email: string;
            username: string;
            firstName: string;
            lastName: string;
            isActive: boolean;
            mustChangePassword: boolean;
            mfaEnrolled: boolean;
            lastLoginAt: string | null;
            createdAt: string;
            disabledAt: string | null;
        }>
    > {
        const res = await query(
            `SELECT a.id, a.email, a.username, a.first_name, a.last_name,
                    a.is_active, a.must_change_password, a.last_login_at, a.created_at, a.disabled_at,
                    COALESCE(m.is_enrolled, false) AS mfa_enrolled
             FROM orbix_admin.admin_accounts a
             LEFT JOIN orbix_admin.admin_mfa m ON m.admin_id = a.id
             ORDER BY a.created_at ASC;`,
        );

        return res.rows.map((row) => ({
            id: row.id,
            email: row.email,
            username: row.username,
            firstName: row.first_name,
            lastName: row.last_name,
            isActive: Boolean(row.is_active),
            mustChangePassword: Boolean(row.must_change_password),
            mfaEnrolled: Boolean(row.mfa_enrolled),
            lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
            createdAt: new Date(row.created_at).toISOString(),
            disabledAt: row.disabled_at ? new Date(row.disabled_at).toISOString() : null,
        }));
    }

    static async resetAdminPasswordByOperator(params: {
        identifier: string;
        newPassword: string;
        confirmPassword: string;
        operatorIdentifier?: string;
    }): Promise<{ adminId: string; email: string; username: string; revokedSessions: number }> {
        const admin = await resolveAdminByIdentifier(params.identifier);
        if (!admin) {
            throw new AdminAuthError("Administrator account not found.", 404, "ADMIN_NOT_FOUND");
        }
        if (params.newPassword !== params.confirmPassword) {
            throw new AdminAuthError("Password and confirmation do not match.", 400, "PASSWORD_MISMATCH");
        }

        const policy = validateAdminPasswordPolicy(params.newPassword, {
            email: admin.email,
            username: admin.username,
            firstName: admin.firstName,
            lastName: admin.lastName,
        });
        if (!policy.ok) {
            throw new AdminAuthError(policy.message, 400, "WEAK_PASSWORD");
        }

        const newHash = await hashAdminPassword(params.newPassword);
        const client = await pool.connect();

        try {
            await client.query("BEGIN");
            await client.query(
                `UPDATE orbix_admin.admin_accounts
                 SET password_hash = $2,
                     must_change_password = true,
                     password_changed_at = NOW(),
                     credentials_invalidated_at = NOW(),
                     updated_at = NOW()
                 WHERE id = $1;`,
                [admin.id, newHash],
            );

            const revokedSessions = await revokeAllAdminSessionsAndChallenges(admin.id, "password_reset", client);

            await recordAdminAuditEvent(
                {
                    adminId: admin.id,
                    eventType: ADMIN_AUDIT_EVENTS.PASSWORD_RESET,
                    outcome: "success",
                    metadata: {
                        source: "cli",
                        operator: params.operatorIdentifier || "cli-operator",
                        revokedSessions,
                    },
                },
                client,
            );

            await client.query("COMMIT");
            return {
                adminId: admin.id,
                email: admin.email,
                username: admin.username,
                revokedSessions,
            };
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }

    static async resetAdminMfaByOperator(params: {
        identifier: string;
        operatorConfirmed: boolean;
        operatorIdentifier?: string;
    }): Promise<{ adminId: string; email: string; username: string; revokedSessions: number }> {
        if (!params.operatorConfirmed) {
            throw new AdminAuthError("Explicit operator confirmation is required to reset MFA.", 400, "CONFIRMATION_REQUIRED");
        }
        const admin = await resolveAdminByIdentifier(params.identifier);
        if (!admin) {
            throw new AdminAuthError("Administrator account not found.", 404, "ADMIN_NOT_FOUND");
        }

        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            await client.query(
                `INSERT INTO orbix_admin.admin_mfa (admin_id, is_enrolled)
                 VALUES ($1, false)
                 ON CONFLICT (admin_id) DO UPDATE
                 SET encrypted_secret = NULL,
                     pending_encrypted_secret = NULL,
                     pending_expires_at = NULL,
                     pending_key_version = NULL,
                     is_enrolled = false,
                     enrolled_at = NULL,
                     last_accepted_step = NULL,
                     updated_at = NOW();`,
                [admin.id],
            );

            await client.query(
                `DELETE FROM orbix_admin.admin_mfa_recovery_codes
                 WHERE admin_id = $1 AND used_at IS NULL;`,
                [admin.id],
            );

            await client.query(
                `UPDATE orbix_admin.admin_accounts
                 SET credentials_invalidated_at = NOW(), updated_at = NOW()
                 WHERE id = $1;`,
                [admin.id],
            );

            const revokedSessions = await revokeAllAdminSessionsAndChallenges(admin.id, "mfa_reset", client);

            await recordAdminAuditEvent(
                {
                    adminId: admin.id,
                    eventType: ADMIN_AUDIT_EVENTS.MFA_RESET,
                    outcome: "success",
                    metadata: {
                        source: "cli",
                        operator: params.operatorIdentifier || "cli-operator",
                        revokedSessions,
                        requiresReenrollment: true,
                    },
                },
                client,
            );

            await client.query("COMMIT");
            return {
                adminId: admin.id,
                email: admin.email,
                username: admin.username,
                revokedSessions,
            };
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }

    static async setAdminActiveStatusByOperator(params: {
        identifier: string;
        active: boolean;
        operatorIdentifier?: string;
    }): Promise<{ adminId: string; email: string; username: string; isActive: boolean; revokedSessions: number }> {
        const admin = await resolveAdminByIdentifier(params.identifier);
        if (!admin) {
            throw new AdminAuthError("Administrator account not found.", 404, "ADMIN_NOT_FOUND");
        }

        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            if (params.active) {
                await client.query(
                    `UPDATE orbix_admin.admin_accounts
                     SET is_active = true, disabled_at = NULL, updated_at = NOW()
                     WHERE id = $1;`,
                    [admin.id],
                );
            } else {
                await client.query(
                    `UPDATE orbix_admin.admin_accounts
                     SET is_active = false, disabled_at = NOW(), credentials_invalidated_at = NOW(), updated_at = NOW()
                     WHERE id = $1;`,
                    [admin.id],
                );
            }

            const revokedSessions = params.active
                ? 0
                : await revokeAllAdminSessionsAndChallenges(admin.id, "account_disabled", client);

            await recordAdminAuditEvent(
                {
                    adminId: admin.id,
                    eventType: params.active ? ADMIN_AUDIT_EVENTS.ENABLED : ADMIN_AUDIT_EVENTS.DISABLED,
                    outcome: "success",
                    metadata: {
                        source: "cli",
                        operator: params.operatorIdentifier || "cli-operator",
                        revokedSessions,
                    },
                },
                client,
            );

            await client.query("COMMIT");
            return {
                adminId: admin.id,
                email: admin.email,
                username: admin.username,
                isActive: params.active,
                revokedSessions,
            };
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }

    static async revokeSessionsByOperator(params: {
        identifier?: string | undefined;
        revokeAll?: boolean | undefined;
        operatorIdentifier?: string;
    }): Promise<{ revokedSessions: number; scope: "single" | "all"; email?: string }> {
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            if (params.revokeAll) {
                const res = await client.query(
                    `UPDATE orbix_admin.admin_sessions
                     SET revoked_at = NOW(), revocation_reason = 'operator_revoked_all'
                     WHERE revoked_at IS NULL;`,
                );
                await client.query(
                    `UPDATE orbix_admin.admin_auth_challenges
                     SET consumed_at = NOW()
                     WHERE consumed_at IS NULL;`,
                );
                await recordAdminAuditEvent(
                    {
                        eventType: ADMIN_AUDIT_EVENTS.SESSION_REVOKED,
                        outcome: "success",
                        metadata: {
                            source: "cli",
                            scope: "all",
                            operator: params.operatorIdentifier || "cli-operator",
                            revokedSessions: res.rowCount ?? 0,
                        },
                    },
                    client,
                );
                await client.query("COMMIT");
                return { revokedSessions: res.rowCount ?? 0, scope: "all" };
            }

            if (!params.identifier) {
                throw new AdminAuthError("Specify an administrator email/username or pass --all.", 400, "TARGET_REQUIRED");
            }
            const admin = await resolveAdminByIdentifier(params.identifier, client);
            if (!admin) {
                throw new AdminAuthError("Administrator account not found.", 404, "ADMIN_NOT_FOUND");
            }

            const revokedSessions = await revokeAllAdminSessionsAndChallenges(admin.id, "operator_revoked", client);
            await recordAdminAuditEvent(
                {
                    adminId: admin.id,
                    eventType: ADMIN_AUDIT_EVENTS.SESSION_REVOKED,
                    outcome: "success",
                    metadata: {
                        source: "cli",
                        scope: "single",
                        operator: params.operatorIdentifier || "cli-operator",
                        revokedSessions,
                    },
                },
                client,
            );

            await client.query("COMMIT");
            return {
                revokedSessions,
                scope: "single",
                email: admin.email,
            };
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }
}

export { AdminAuthRateLimitError, AdminSecurityDependencyUnavailableError };

export function logSafeAdminAuthWarning(event: string, meta: Record<string, unknown>) {
    logServiceEvent(event, meta, "warn");
}
