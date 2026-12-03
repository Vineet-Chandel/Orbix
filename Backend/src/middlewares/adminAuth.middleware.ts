import crypto from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ADMIN_AUDIT_EVENTS, recordAdminAuditEvent } from "../services/adminAuth/adminAuditService.js";
import {
    getAdminAuthConfig,
    getAdminClearCookieAttributes,
    getAdminCookieAttributes,
    getAdminCsrfSecret,
    type AdminAuthConfig,
} from "../services/adminAuth/adminConfig.js";
import { resolveTrustedClientIp } from "../services/adminAuth/adminRateLimitService.js";
import { validateAdminSessionToken, type ValidatedAdminSession } from "../services/adminAuth/adminSessionService.js";

declare global {
    namespace Express {
        interface Request {
            admin?: ValidatedAdminSession;
            adminSessionToken?: string;
        }
    }
}

export function extractAdminRequestId(req: Request): string {
    const headerId = req.get("x-request-id");
    if (headerId && /^[a-zA-Z0-9._-]{4,128}$/.test(headerId.trim())) {
        return headerId.trim();
    }
    return crypto.randomUUID();
}

export function issueAdminCsrfToken(env: NodeJS.ProcessEnv = process.env): string {
    const nonce = crypto.randomBytes(24).toString("hex");
    const secret = getAdminCsrfSecret(env);
    const sig = crypto.createHmac("sha256", secret).update(nonce, "utf8").digest("hex");
    return `${nonce}.${sig}`;
}

export function verifyAdminCsrfTokenPair(
    cookieToken: string | undefined,
    headerToken: string | undefined,
    env: NodeJS.ProcessEnv = process.env,
): boolean {
    if (!cookieToken || !headerToken || typeof cookieToken !== "string" || typeof headerToken !== "string") {
        return false;
    }
    const cleanCookie = cookieToken.trim();
    const cleanHeader = headerToken.trim();
    if (cleanCookie.length < 32 || cleanCookie.length > 256 || cleanCookie.length !== cleanHeader.length) {
        return false;
    }

    const cookieBuf = Buffer.from(cleanCookie, "utf8");
    const headerBuf = Buffer.from(cleanHeader, "utf8");
    if (!crypto.timingSafeEqual(cookieBuf, headerBuf)) {
        return false;
    }

    const parts = cleanCookie.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1] || !/^[0-9a-f]{48}$/.test(parts[0]) || !/^[0-9a-f]{64}$/.test(parts[1])) {
        return false;
    }

    const expectedSig = crypto.createHmac("sha256", getAdminCsrfSecret(env)).update(parts[0], "utf8").digest("hex");
    const sigBuf = Buffer.from(parts[1], "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
}

export const applyAdminSecurityHeaders: RequestHandler = (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'; default-src 'none'; base-uri 'none'");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    next();
};

export function createEnforceAdminHttpsMiddleware(configProvider: () => AdminAuthConfig = () => getAdminAuthConfig()): RequestHandler {
    return (req, res, next) => {
        const config = configProvider();
        if (config.isProduction && !req.secure) {
            void recordAdminAuditEvent({
                eventType: ADMIN_AUDIT_EVENTS.UNAUTHORIZED_ACCESS,
                outcome: "blocked",
                requestId: extractAdminRequestId(req),
                clientIp: resolveTrustedClientIp(req, config),
                userAgent: req.get("user-agent") || null,
                metadata: { reason: "insecure_transport_rejected", path: req.path },
            });
            res.status(403).json({
                success: false,
                message: "HTTPS is required for administrative authentication.",
            });
            return;
        }
        next();
    };
}

function parseOriginHeader(raw: string): string | null {
    try {
        const url = new URL(raw.trim());
        if (!["http:", "https:"].includes(url.protocol)) return null;
        return url.origin;
    } catch {
        return null;
    }
}

export function isTrustedAdminOriginRequest(
    req: Request,
    config: AdminAuthConfig,
): { allowed: boolean; reason?: string } {
    const fetchSite = req.get("sec-fetch-site")?.trim().toLowerCase();
    if (fetchSite === "cross-site") {
        return { allowed: false, reason: "sec_fetch_site_cross_site" };
    }

    const rawOrigin = req.get("origin");
    if (rawOrigin !== undefined) {
        if (rawOrigin === "null" || !rawOrigin.trim()) {
            return { allowed: false, reason: "opaque_null_origin" };
        }
        const parsedOrigin = parseOriginHeader(rawOrigin);
        if (!parsedOrigin) {
            return { allowed: false, reason: "malformed_origin" };
        }
        const sameHostOrigin = (() => {
            const host = req.get("host");
            if (!host) return null;
            const proto = config.isProduction ? "https" : req.protocol;
            return parseOriginHeader(`${proto}://${host}`);
        })();
        if (!config.allowedOrigins.has(parsedOrigin) && (config.isProduction || parsedOrigin !== sameHostOrigin)) {
            return { allowed: false, reason: "disallowed_origin" };
        }
    }

    const rawReferer = req.get("referer");
    if (!rawOrigin && rawReferer) {
        const refererOrigin = parseOriginHeader(rawReferer);
        const sameHostOrigin = (() => {
            const host = req.get("host");
            if (!host) return null;
            const proto = config.isProduction ? "https" : req.protocol;
            return parseOriginHeader(`${proto}://${host}`);
        })();
        if (!refererOrigin || (!config.allowedOrigins.has(refererOrigin) && (config.isProduction || refererOrigin !== sameHostOrigin))) {
            return { allowed: false, reason: "disallowed_referer" };
        }
    }

    return { allowed: true };
}

export function createRequireAdminOriginAndCsrf(
    configProvider: () => AdminAuthConfig = () => getAdminAuthConfig(),
): RequestHandler {
    return (req, res, next) => {
        const config = configProvider();
        const originCheck = isTrustedAdminOriginRequest(req, config);
        if (!originCheck.allowed) {
            void recordAdminAuditEvent({
                eventType: ADMIN_AUDIT_EVENTS.UNAUTHORIZED_ACCESS,
                outcome: "blocked",
                requestId: extractAdminRequestId(req),
                clientIp: resolveTrustedClientIp(req, config),
                userAgent: req.get("user-agent") || null,
                metadata: { reason: originCheck.reason || "origin_rejected", path: req.path },
            });
            res.status(403).json({
                success: false,
                message: "Cross-origin administrative request rejected.",
            });
            return;
        }

        // Enforce JSON Content-Type for state-changing requests to neutralize simple HTML form CSRF attacks
        if (!req.is("application/json")) {
            res.status(415).json({
                success: false,
                message: "Content-Type application/json is required.",
            });
            return;
        }

        const cookieToken = req.cookies?.[config.cookieNames.csrf];
        const headerToken = req.get("x-admin-csrf-token");
        if (!verifyAdminCsrfTokenPair(cookieToken, headerToken)) {
            void recordAdminAuditEvent({
                eventType: ADMIN_AUDIT_EVENTS.UNAUTHORIZED_ACCESS,
                outcome: "blocked",
                requestId: extractAdminRequestId(req),
                clientIp: resolveTrustedClientIp(req, config),
                userAgent: req.get("user-agent") || null,
                metadata: { reason: "csrf_validation_failed", path: req.path },
            });
            res.status(403).json({
                success: false,
                code: "CSRF_INVALID",
                message: "Invalid or missing security token. Refresh and try again.",
            });
            return;
        }

        next();
    };
}

export interface RequireAdminAuthOptions {
    touchIdle?: boolean;
}

/**
 * Isolated Administrator Authentication Middleware.
 * Completely independent from public Personal/Club/Educator JWTs and cookies.
 * Denies by default unless an active, verified, onboarded, MFA-completed admin session exists.
 */
export function requireAdminAuthentication(options: RequireAdminAuthOptions = {}): RequestHandler {
    const touchIdle = options.touchIdle ?? true;

    return async (req: Request, res: Response, next: NextFunction) => {
        const config = getAdminAuthConfig();
        const requestId = extractAdminRequestId(req);
        const clientIp = resolveTrustedClientIp(req, config);
        const userAgent = req.get("user-agent") || null;

        // Strictly read ONLY the dedicated admin session cookie. Public bearer/cookie tokens are ignored.
        const rawSessionToken = req.cookies?.[config.cookieNames.session];
        const validation = await validateAdminSessionToken(rawSessionToken, {
            touchIdle,
            requestId,
            clientIp,
            userAgent,
            config,
        });

        if (!validation.valid) {
            if (rawSessionToken) {
                res.clearCookie(config.cookieNames.session, getAdminClearCookieAttributes());
            }

            // Record unauthorized access attempts unless it was a normal silent probe on missing token
            await recordAdminAuditEvent({
                eventType: ADMIN_AUDIT_EVENTS.UNAUTHORIZED_ACCESS,
                outcome: "blocked",
                requestId,
                clientIp,
                userAgent,
                metadata: {
                    reason: validation.reason,
                    path: req.path,
                    method: req.method,
                },
            });

            res.status(401).json({
                success: false,
                code: "ADMIN_AUTHENTICATION_REQUIRED",
                message: "Administrator authentication required.",
            });
            return;
        }

        req.admin = validation.session;
        req.adminSessionToken = rawSessionToken;
        next();
    };
}

export function setAdminCsrfCookie(res: Response, csrfToken: string, env: NodeJS.ProcessEnv = process.env): void {
    const cfg = getAdminAuthConfig(env);
    res.cookie(cfg.cookieNames.csrf, csrfToken, getAdminCookieAttributes(cfg.sessionAbsoluteTimeoutSeconds * 1000, env));
}

export function setAdminChallengeCookie(
    res: Response,
    challengeToken: string,
    env: NodeJS.ProcessEnv = process.env,
): void {
    const cfg = getAdminAuthConfig(env);
    res.cookie(cfg.cookieNames.challenge, challengeToken, getAdminCookieAttributes(cfg.challengeTtlSeconds * 1000, env));
}

export function clearAdminChallengeCookie(res: Response, env: NodeJS.ProcessEnv = process.env): void {
    const cfg = getAdminAuthConfig(env);
    res.clearCookie(cfg.cookieNames.challenge, getAdminClearCookieAttributes(env));
}

export function setAdminSessionCookie(
    res: Response,
    sessionToken: string,
    env: NodeJS.ProcessEnv = process.env,
): void {
    const cfg = getAdminAuthConfig(env);
    res.cookie(cfg.cookieNames.session, sessionToken, getAdminCookieAttributes(cfg.sessionAbsoluteTimeoutSeconds * 1000, env));
}

export function clearAdminSessionCookie(res: Response, env: NodeJS.ProcessEnv = process.env): void {
    const cfg = getAdminAuthConfig(env);
    res.clearCookie(cfg.cookieNames.session, getAdminClearCookieAttributes(env));
}
