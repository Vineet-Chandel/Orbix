import express, { Router, type NextFunction, type Request, type Response } from "express";
import {
    applyAdminSecurityHeaders,
    clearAdminChallengeCookie,
    clearAdminSessionCookie,
    createEnforceAdminHttpsMiddleware,
    createRequireAdminOriginAndCsrf,
    extractAdminRequestId,
    issueAdminCsrfToken,
    requireAdminAuthentication,
    setAdminChallengeCookie,
    setAdminCsrfCookie,
    setAdminSessionCookie,
} from "../../middlewares/adminAuth.middleware.js";
import {
    AdminAuthError,
    AdminAuthRateLimitError,
    AdminAuthService,
    AdminSecurityDependencyUnavailableError,
    mapChallengePurposeToStep,
} from "../../services/adminAuth/adminAuthService.js";
import { getAdminAuthConfig } from "../../services/adminAuth/adminConfig.js";
import { resolveTrustedClientIp } from "../../services/adminAuth/adminRateLimitService.js";
import {
    loadActiveAdminChallenge,
    revokeAdminSessionByToken,
    validateAdminSessionToken,
} from "../../services/adminAuth/adminSessionService.js";
import { logServiceEvent } from "../../utils/serviceLog.js";

function rejectExcessivePayloadLength(req: Request): void {
    const rawLength = Number(req.headers["content-length"] || 0);
    if (Number.isFinite(rawLength) && rawLength > 16 * 1024) {
        throw new AdminAuthError("Request payload exceeds maximum allowed size.", 413, "PAYLOAD_TOO_LARGE");
    }
}

function buildContext(req: Request) {
    const config = getAdminAuthConfig();
    return {
        requestId: extractAdminRequestId(req),
        clientIp: resolveTrustedClientIp(req, config),
        userAgent: req.get("user-agent") || null,
        config,
    };
}

function sendSafeAdminAuthError(err: unknown, res: Response): void {
    if (err instanceof AdminAuthRateLimitError) {
        res.setHeader("Retry-After", String(err.retryAfterSeconds));
        res.status(err.statusCode).json({
            success: false,
            code: "RATE_LIMITED",
            retryAfterSeconds: err.retryAfterSeconds,
            message: err.message,
        });
        return;
    }

    if (err instanceof AdminSecurityDependencyUnavailableError) {
        res.status(503).json({
            success: false,
            code: "SECURITY_DEPENDENCY_UNAVAILABLE",
            message: "Administrative authentication is temporarily unavailable.",
        });
        return;
    }

    if (err instanceof AdminAuthError) {
        res.status(err.statusCode).json({
            success: false,
            code: err.code,
            message: err.message,
        });
        return;
    }

    const anyErr = err as any;
    if (anyErr?.type === "entity.too.large" || anyErr?.status === 413) {
        res.status(413).json({
            success: false,
            code: "PAYLOAD_TOO_LARGE",
            message: "Request payload exceeds maximum allowed size.",
        });
        return;
    }

    if (anyErr?.type === "entity.parse.failed" || anyErr?.status === 400) {
        res.status(400).json({
            success: false,
            code: "INVALID_REQUEST",
            message: "Invalid request payload.",
        });
        return;
    }

    logServiceEvent(
        "admin.auth.internal_error",
        { error: err instanceof Error ? err.message : String(err) },
        "error",
    );

    res.status(500).json({
        success: false,
        code: "INTERNAL_ERROR",
        message: "Unable to complete administrative authentication request.",
    });
}

export function createAdminAuthRouter(): Router {
    const router = Router();
    const enforceHttps = createEnforceAdminHttpsMiddleware();
    const requireOriginAndCsrf = createRequireAdminOriginAndCsrf();

    router.use(applyAdminSecurityHeaders);
    router.use(enforceHttps);
    router.use(express.json({ limit: "16kb" }));

    // Dedicated CSRF token bootstrap for sign-in, onboarding, and logout
    router.get("/csrf", (_req: Request, res: Response) => {
        const csrfToken = issueAdminCsrfToken();
        setAdminCsrfCookie(res, csrfToken);
        res.json({
            success: true,
            csrfToken,
        });
    });

    // Current session / pending challenge inspection (read-only: never extends idle timeout)
    router.get("/session", async (req: Request, res: Response) => {
        try {
            const config = getAdminAuthConfig();
            const requestId = extractAdminRequestId(req);
            const clientIp = resolveTrustedClientIp(req, config);
            const userAgent = req.get("user-agent") || null;

            const rawSessionToken = req.cookies?.[config.cookieNames.session];
            if (rawSessionToken) {
                const sessionResult = await validateAdminSessionToken(rawSessionToken, {
                    touchIdle: false,
                    requestId,
                    clientIp,
                    userAgent,
                    config,
                });
                if (sessionResult.valid) {
                    res.json({
                        success: true,
                        authenticated: true,
                        pendingStep: null,
                        admin: {
                            id: sessionResult.session.adminId,
                            email: sessionResult.session.email,
                            username: sessionResult.session.username,
                            firstName: sessionResult.session.firstName,
                            lastName: sessionResult.session.lastName,
                            lastLoginAt: sessionResult.session.lastLoginAt,
                        },
                        session: {
                            sessionId: sessionResult.session.sessionId,
                            createdAt: sessionResult.session.sessionCreatedAt,
                            lastActivityAt: sessionResult.session.lastActivityAt,
                            expiresAt: sessionResult.session.expiresAt,
                            idleTimeoutSeconds: sessionResult.session.idleTimeoutSeconds,
                        },
                    });
                    return;
                }
                clearAdminSessionCookie(res);
            }

            const rawChallengeToken = req.cookies?.[config.cookieNames.challenge];
            if (rawChallengeToken) {
                const challenge = await loadActiveAdminChallenge(rawChallengeToken);
                if (challenge) {
                    res.json({
                        success: true,
                        authenticated: false,
                        pendingStep: mapChallengePurposeToStep(challenge.purpose),
                        challengeExpiresAt: challenge.expiresAt.toISOString(),
                        admin: null,
                        session: null,
                    });
                    return;
                }
                clearAdminChallengeCookie(res);
            }

            res.json({
                success: true,
                authenticated: false,
                pendingStep: null,
                admin: null,
                session: null,
            });
        } catch (err) {
            sendSafeAdminAuthError(err, res);
        }
    });

    // Step 1: Credential verification -> issues restricted onboarding or MFA challenge (never a session)
    router.post("/signin", requireOriginAndCsrf, async (req: Request, res: Response) => {
        try {
            rejectExcessivePayloadLength(req);
            const identifier = typeof req.body?.identifier === "string" ? req.body.identifier : "";
            const password = typeof req.body?.password === "string" ? req.body.password : "";

            // Clear any stale cookies prior to issuing a fresh challenge (session fixation mitigation)
            clearAdminSessionCookie(res);
            clearAdminChallengeCookie(res);

            const result = await AdminAuthService.signinWithPassword(
                { identifier, password },
                buildContext(req),
            );

            setAdminChallengeCookie(res, result.challengeToken);
            const rotatedCsrf = issueAdminCsrfToken();
            setAdminCsrfCookie(res, rotatedCsrf);

            res.json({
                success: true,
                authenticated: false,
                nextStep: result.nextStep,
                challengeExpiresAt: result.expiresAt,
                csrfToken: rotatedCsrf,
            });
        } catch (err) {
            sendSafeAdminAuthError(err, res);
        }
    });

    // Step 2 (first login only): Forced rotation of initial temporary password
    router.post("/change-initial-password", requireOriginAndCsrf, async (req: Request, res: Response) => {
        try {
            rejectExcessivePayloadLength(req);
            const config = getAdminAuthConfig();
            const challengeToken = req.cookies?.[config.cookieNames.challenge];
            const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
            const confirmPassword = typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : "";

            const result = await AdminAuthService.changeInitialPassword(
                { challengeToken, newPassword, confirmPassword },
                buildContext(req),
            );

            setAdminChallengeCookie(res, result.challengeToken);
            res.json({
                success: true,
                authenticated: false,
                nextStep: result.nextStep,
                challengeExpiresAt: result.expiresAt,
            });
        } catch (err) {
            sendSafeAdminAuthError(err, res);
        }
    });

    // Step 3a: Generate / display TOTP QR & manual secret during mandatory enrollment
    router.post("/mfa/setup", requireOriginAndCsrf, async (req: Request, res: Response) => {
        try {
            rejectExcessivePayloadLength(req);
            const config = getAdminAuthConfig();
            const challengeToken = req.cookies?.[config.cookieNames.challenge];
            const regenerate = req.body?.regenerate === true;

            const setupData = await AdminAuthService.initiateMfaSetup(
                { challengeToken, regenerate },
                buildContext(req),
            );

            res.json({
                success: true,
                issuer: setupData.issuer,
                accountLabel: setupData.accountLabel,
                otpauthUri: setupData.otpauthUri,
                manualEntryKey: setupData.manualEntryKey,
                qrCodeDataUrl: setupData.qrCodeDataUrl,
                challengeExpiresAt: setupData.challengeExpiresAt,
            });
        } catch (err) {
            sendSafeAdminAuthError(err, res);
        }
    });

    // Step 3b: Verify first authenticator code -> returns one-time recovery codes + requires explicit ack
    router.post("/mfa/confirm", requireOriginAndCsrf, async (req: Request, res: Response) => {
        try {
            rejectExcessivePayloadLength(req);
            const config = getAdminAuthConfig();
            const challengeToken = req.cookies?.[config.cookieNames.challenge];
            const code = typeof req.body?.code === "string" ? req.body.code : "";

            const confirmed = await AdminAuthService.confirmMfaEnrollment(
                { challengeToken, code },
                buildContext(req),
            );

            setAdminChallengeCookie(res, confirmed.challengeToken);
            res.json({
                success: true,
                authenticated: false,
                nextStep: confirmed.nextStep,
                recoveryCodes: confirmed.recoveryCodes,
                challengeExpiresAt: confirmed.expiresAt,
            });
        } catch (err) {
            sendSafeAdminAuthError(err, res);
        }
    });

    // Step 3c: Require explicit confirmation that recovery codes were saved before granting full session
    router.post("/mfa/acknowledge-recovery", requireOriginAndCsrf, async (req: Request, res: Response) => {
        try {
            rejectExcessivePayloadLength(req);
            const config = getAdminAuthConfig();
            const challengeToken = req.cookies?.[config.cookieNames.challenge];
            const acknowledged = req.body?.acknowledged === true;

            const completed = await AdminAuthService.acknowledgeRecoveryCodesAndCreateSession(
                { challengeToken, acknowledged },
                buildContext(req),
            );

            clearAdminChallengeCookie(res);
            setAdminSessionCookie(res, completed.sessionToken);
            const rotatedCsrf = issueAdminCsrfToken();
            setAdminCsrfCookie(res, rotatedCsrf);

            res.json({
                success: true,
                authenticated: true,
                admin: completed.admin,
                session: {
                    sessionId: completed.sessionId,
                    expiresAt: completed.expiresAt,
                    idleTimeoutSeconds: completed.idleTimeoutSeconds,
                },
                csrfToken: rotatedCsrf,
            });
        } catch (err) {
            sendSafeAdminAuthError(err, res);
        }
    });

    // Normal sign-in Step 2: Verify TOTP code -> rotate into full independent admin session
    router.post("/mfa/verify", requireOriginAndCsrf, async (req: Request, res: Response) => {
        try {
            rejectExcessivePayloadLength(req);
            const config = getAdminAuthConfig();
            const challengeToken = req.cookies?.[config.cookieNames.challenge];
            const code = typeof req.body?.code === "string" ? req.body.code : "";

            const verified = await AdminAuthService.verifyMfaAndCreateSession(
                { challengeToken, code },
                buildContext(req),
            );

            clearAdminChallengeCookie(res);
            setAdminSessionCookie(res, verified.sessionToken);
            const rotatedCsrf = issueAdminCsrfToken();
            setAdminCsrfCookie(res, rotatedCsrf);

            res.json({
                success: true,
                authenticated: true,
                admin: verified.admin,
                session: {
                    sessionId: verified.sessionId,
                    expiresAt: verified.expiresAt,
                    idleTimeoutSeconds: verified.idleTimeoutSeconds,
                },
                csrfToken: rotatedCsrf,
            });
        } catch (err) {
            sendSafeAdminAuthError(err, res);
        }
    });

    // Controlled MFA recovery fallback: single-use recovery code -> mandatory MFA re-enrollment
    router.post("/mfa/recovery", requireOriginAndCsrf, async (req: Request, res: Response) => {
        try {
            rejectExcessivePayloadLength(req);
            const config = getAdminAuthConfig();
            const challengeToken = req.cookies?.[config.cookieNames.challenge];
            const recoveryCode = typeof req.body?.recoveryCode === "string" ? req.body.recoveryCode : "";

            const recovered = await AdminAuthService.verifyRecoveryCodeAndForceReenroll(
                { challengeToken, recoveryCode },
                buildContext(req),
            );

            clearAdminSessionCookie(res);
            setAdminChallengeCookie(res, recovered.challengeToken);

            res.json({
                success: true,
                authenticated: false,
                nextStep: recovered.nextStep,
                challengeExpiresAt: recovered.expiresAt,
                message: "Recovery code accepted. Complete mandatory authenticator re-enrollment to continue.",
            });
        } catch (err) {
            sendSafeAdminAuthError(err, res);
        }
    });

    // Protected Logout: strictly POST + requireAdminAuthentication + CSRF/Origin
    router.post(
        "/signout",
        requireOriginAndCsrf,
        requireAdminAuthentication({ touchIdle: false }),
        async (req: Request, res: Response) => {
            try {
                const config = getAdminAuthConfig();
                if (req.adminSessionToken) {
                    await revokeAdminSessionByToken(req.adminSessionToken, "manual_signout", {
                        requestId: extractAdminRequestId(req),
                        clientIp: resolveTrustedClientIp(req, config),
                        userAgent: req.get("user-agent") || null,
                    });
                }

                // Clear only administrative cookies with matching attributes; never touch public sessions
                clearAdminSessionCookie(res);
                clearAdminChallengeCookie(res);
                const freshCsrf = issueAdminCsrfToken();
                setAdminCsrfCookie(res, freshCsrf);

                res.json({
                    success: true,
                    authenticated: false,
                    csrfToken: freshCsrf,
                    message: "Signed out of Orbix Administration Console.",
                });
            } catch (err) {
                sendSafeAdminAuthError(err, res);
            }
        },
    );

    // Deny-by-default for any undeclared endpoints under /api/admin/auth/*
    router.use(requireAdminAuthentication(), (_req: Request, res: Response) => {
        res.status(404).json({
            success: false,
            message: "Administrative endpoint not found.",
        });
    });

    // Sanitized error handler (no stack traces, SQL errors, or internal paths)
    router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
        sendSafeAdminAuthError(err, res);
    });

    return router;
}

export const adminAuthRouter = createAdminAuthRouter();
