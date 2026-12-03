import { archiveChecksum } from "../../services/account/archiveChecksum.js";
import { educatorDisplayName, educatorUsername } from "../../services/educators/identity.js";
import { raw, Router } from "express";
import type { NextFunction, Request, Response } from "express";
import type { PoolClient } from "pg";
import pg from "pg";
import bcrypt from "bcrypt";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { pool, query } from "../../database/client.js";
import { createRedisClient } from "../../redis/client.js";
import { FIXED_WINDOW_LUA_SCRIPT } from "../../services/verification/verificationRateLimiter.js";
import { generateChallengeToken } from "../../services/verification/challengeCryptoService.js";
import { dispatchEmail, executeDirectProviderDispatch, generateVerificationEmailHtml } from "../../services/email/resendService.js";
import { sendEducatorWelcome } from "../../services/email/educatorWelcome.js";
import { checkOwnershipProof } from "../../services/educators/proof.js";
import { EducatorError } from "../../services/educators/errors.js";
import { digestSession, emailAddress, emailCodeHash, educatorPassword, generateOtp, sameCodeHash, uuidPattern, type EducatorEmailCodePurpose, type EducatorSecurityCodePurpose } from "../../services/educators/credentials.js";
import { maskIpAddress, parseUserAgentAndDevice } from "../../services/session/deviceParser.js";
import { resolveApproximateLocation } from "../../services/session/geolocationService.js";
import { facebookAuthorize, facebookConfig, facebookManagedPages, facebookPageMetadata, isVerificationProvider, normalizeReference, parsePlatform, platformCapabilities } from "../../services/educators/platforms.js";
import { fetchEducatorProfile, previewProfile } from "../../services/educators/providerCache.js";
import { ValidationError } from "../../validators/SignupValidator.js";
import type { EducatorPlatform, EducatorPlatformPreview, FacebookSignupPage, RegistrationPlatform, VerificationProvider } from "../../../../shared/educatorPlatforms.js";
import { EDUCATOR_PLATFORM_LIMIT, registrationPlatforms } from "../../../../shared/educatorPlatforms.js";

import { authenticate, optionalAuthenticate, requirePersonalAccount } from "../../middlewares/auth.middleware.js";
import { EDUCATOR_PUBLIC_ID } from "../../../../shared/educatorWorkspace.js";
import { findPublicEducator, listPublicEducators, PUBLIC_EDUCATOR_ELIGIBILITY, visibilityInput } from "../../services/educators/publicProfiles.js";
import { educatorSubscription, setEducatorSubscription, subscriptionProfileId } from "../../services/educators/subscriptions.js";
import { deleteProfileBanner, readBannerForm, serveProfileBanner, uploadProfileBanner } from "../../services/educators/profileBanner.js";
import { analyticsRange, buildAnalytics } from "../../services/educators/workspaceAnalytics.js";
import { educatorSessionCookie as sessionCookie, educatorSessionHash as tokenHash, revokeEducatorSessions } from "../../services/educators/session.js";

import { NOTE_UPLOAD_MAX_BYTES, NOTE_UPLOAD_MAX_PAGES, OTHER_NOTE_SUBJECT } from "../../../../shared/educatorNotes.js";
import { changeNoteStatus, checkSourceUpload, createNote, listNotes, lockNoteOwner, noteId, noteRevision, readNote, readNoteCatalogue, readNoteDetails, readNoteSource, restoreMissingNotePreview, saveNoteCatalogue, storeNoteSource, updateNote } from "../../services/educators/notes.js";
import { noteFormat, noteUploadSizeMessage, scanNoteSource, validateNoteSource } from "../../services/educators/noteUpload.js";
import { prepareNoteUpload, readNotePageCount, renderNotePreview, renderPurchasedNotePage } from "../../services/educators/notePreview.js";
import { listMarketplaceCreators, listMarketplaceNotes, marketplaceCreatorStorefront, marketplaceNote, notePreviewPage, publicCreatorCatalogue, setNoteLike } from "../../services/educators/noteMarketplace.js";

import { razorpayConfig } from "../../services/educators/notePaymentProvider.js";
import { applyNotePaymentWebhook, confirmNotePayment, noteCheckoutStatus, purchasedNoteSource, startNoteCheckout } from "../../services/educators/notePayments.js";
import { confirmFolderPayment, folderCheckoutStatus, listBuyerNotesLibrary, startFolderCheckout } from "../../services/educators/noteFolderPayments.js";

import { changeNoteFolder, changeNoteFolderStatus, createNoteFolder, deleteNoteFolder, ensureNoteFolder, listMarketplaceFolders, listNoteFolders, publicNoteFolder, readFolderDetails, recordNoteFolderShare, setNoteFolderLike, updateNoteFolderDetails } from "../../services/educators/noteFolders.js";

export const educatorRouter = Router();
const rateRedis = createRedisClient(undefined, "ratelimit");
const signupCookie = process.env.NODE_ENV === "production" ? "__Host-orbixEducatorSignup" : "orbixEducatorSignup";
const signupMs = 30 * 60_000;
const inactiveSignup = () => new EducatorError(409, "SIGNUP_INACTIVE", "This verification session expired or was replaced. Start verification again.");
const emailProofRequired = () => new EducatorError(409, "EMAIL_PROOF_REQUIRED", "Verify your email before continuing.");
const platformProofRequired = () => new EducatorError(409, "PLATFORM_PROOF_REQUIRED", "Verify ownership of your primary account to continue.");

function signupToken(req: Request, required = true) {
    const token = req.cookies?.[signupCookie];
    if (typeof token === "string" && /^[\w-]{43}$/.test(token)) return digestSession(token);
    if (required) throw inactiveSignup();
    return null;
}

function registrationPlatform(value: unknown): RegistrationPlatform {
    if (registrationPlatforms.includes(value as RegistrationPlatform)) return value as RegistrationPlatform;
    throw new EducatorError(400, "PLATFORM_REQUIRED", "Choose YouTube, Instagram, Facebook Page, or Twitch.");
}

const signupProofFields = `external_id = NULL, lookup_reference = NULL, code_hash = NULL,
    attempts = 0, verified_url = NULL, verified_profile = NULL, facebook_pages = NULL`;
const resetSignupProof = `platform = NULL, reference = NULL, challenge_id = NULL,
    proof_expires_at = NULL, oauth_state_hash = NULL, ${signupProofFields}`;

const sessionMs = 7 * 24 * 60 * 60 * 1000;
const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const, path: "/" });
const dummyPassword = "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6Ttx.Ke1vpq2ABVbjbJxL9G.efGlm";
const signInRequired = () => new EducatorError(401, "EDUCATOR_SESSION_REQUIRED", "Sign in to your educator account to continue.");

educatorRouter.use((req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    // The global CORS allowlist checks Origin. A custom header forces a browser
    // preflight and blocks cross-site form posts, including login/logout CSRF.
    if (req.method === "POST" && req.path === "/marketplace/razorpay/webhook") {
        next();
        return;
    }
    const sourceUpload = req.method === "POST" && /^\/workspace\/notes\/[0-9a-f-]{36}\/source$/i.test(req.path);
    const contentType = sourceUpload ? "application/octet-stream" : "application/json";
    const bannerForm = /^\/visibility\/?$/i.test(req.path) && req.is("multipart/form-data");
    if (req.method !== "GET" && (req.get("X-Orbix-Educator") !== "1" || (!req.is(contentType) && !bannerForm))) {
        res.status(403).json({ code: "REQUEST_REJECTED", message: "Open Orbix and try again." });
        return;
    }
    next();
});

function endpoint(method: "get" | "post", path: string, handler: (req: Request, res: Response) => Promise<void>) {
    educatorRouter[method](path, async (req, res, next) => {
        try { await handler(req, res); }
        catch (error) {
            if (error instanceof EducatorError) {
                if (error.status >= 500) {
                    res.locals.educatorErrorCode = error.code;
                    res.locals.educatorProviderStatus = error.providerStatus;
                    res.locals.educatorProviderCode = error.providerCode;
                    res.locals.educatorProviderSubcode = error.providerSubcode;
                }
                res.status(error.status).json({ code: error.code, message: error.message });
            } else if (error instanceof ValidationError) {
                res.status(400).json({ code: "INVALID_INPUT", message: error.message });
            } else {
                if (error instanceof pg.DatabaseError) res.locals.educatorDatabaseCode = error.code;
                next(error);
            }
        }
    });
}

async function limit(res: Response, action: string, key: string, max: number, window: number) {
    let result: [number, number];
    try {
        result = await rateRedis.eval(FIXED_WINDOW_LUA_SCRIPT, 1, `educators:limit:${action}:${digestSession(key)}`, window) as [number, number];
    } catch {
        throw new EducatorError(503, "AUTH_UNAVAILABLE", "Please try again in a moment.");
    }
    if (result[0] > max) {
        res.setHeader("Retry-After", String(Math.max(result[1], 1)));
        throw new EducatorError(429, "RATE_LIMITED", "Too many attempts. Wait before trying again.");
    }
}

async function limitProvider(res: Response, platform: VerificationProvider) {
    if (!platformCapabilities()[platform]) return;
    await limit(res, "provider-minute", platform, platform === "instagram" ? 30 : 80, 60);
    if (platform === "youtube") await limit(res, "provider-day", platform, 8_000, 86_400);
}

async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function educatorId(req: Request, allowRepair = false): Promise<string> {
    const token = tokenHash(req);
    if (!token) throw signInRequired();
    const { rows } = await query(
        `SELECT e.id FROM public.educator_sessions s JOIN public.educator_accounts e ON e.id = s.educator_id
         WHERE s.token_hash = $1 AND s.expires_at > now() AND e.deactivated_at IS NULL AND (e.status = 'active' OR ($2 AND e.status = 'verification_required'))`, [token, allowRepair]);
    if (!rows[0]) throw signInRequired();
    return rows[0].id;
}

async function platformAttemptToken(req: Request) {
    const token = signupToken(req);
    const { rowCount } = await query(`SELECT 1 FROM public.educator_signup_attempts a
        WHERE a.token_hash = $1 AND a.expires_at > clock_timestamp() AND a.email_verified_at IS NOT NULL
            AND (a.replacement_session IS NULL OR EXISTS (
                SELECT 1 FROM public.educator_sessions s JOIN public.educator_accounts e ON e.id = s.educator_id
                WHERE s.token_hash = a.replacement_session AND s.token_hash = $2
                    AND s.expires_at > clock_timestamp() AND e.deactivated_at IS NULL AND e.status IN ('active', 'verification_required')
            ))`, [token, tokenHash(req)]);
    if (!rowCount) throw inactiveSignup();
    return token!;
}

async function linkedPlatformStatus(token: string, revision: string, platform: RegistrationPlatform,
    externalId: string, references: string[], client?: PoolClient) {
    const sql = `SELECT v.platform_account_id IS NOT NULL AS verified
        FROM public.educator_signup_attempts a
        JOIN public.educator_sessions s ON s.token_hash = a.replacement_session AND s.expires_at > clock_timestamp()
        JOIN public.educator_platform_accounts p ON p.educator_id = s.educator_id AND p.platform = $3
        LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = p.id
        WHERE a.token_hash = $1 AND a.challenge_id = $2 AND a.expires_at > clock_timestamp()
          AND p.id IS DISTINCT FROM a.target_platform_id
          AND (v.external_id = $4 OR (v.platform_account_id IS NULL AND p.reference = ANY($5::text[])))
        ORDER BY verified DESC LIMIT 1`;
    const values = [token, revision, platform, externalId, references];
    const { rows: [linked] } = client ? await client.query(sql, values) : await query(sql, values);
    return linked as { verified: boolean } | undefined;
}

// Recheck the cookie after taking the account lock for every ownership mutation.
// Password resets, sign-out and changes to platform identity use the same lock.
async function lockAccount(client: PoolClient, id: string, req: Request) {
    await client.query("SELECT id FROM public.educator_accounts WHERE id = $1 FOR UPDATE", [id]);
    const { rowCount } = await client.query(
        `SELECT 1 FROM public.educator_accounts e JOIN public.educator_sessions s ON s.educator_id = e.id
         WHERE e.id = $1 AND e.deactivated_at IS NULL AND e.status IN ('active','verification_required') AND s.token_hash = $2 AND s.expires_at > clock_timestamp()`, [id, tokenHash(req)]);
    if (!rowCount) throw signInRequired();
}

function notify(email: string, subject: string, message: string) {
    // All copy is constant and contains no user-provided HTML.
    void dispatchEmail({ to: email, subject, text: message, html: `<p>${message}</p>`, priority: "HIGH",
        logContext: "Educator account notification" }).catch(() => console.warn("Educator notification failed"));
}

async function cleanupExpired() {
    // Keep expired email codes and sessions from accumulating. Claims are durable.
    await query(`DELETE FROM public.educator_email_challenges WHERE id IN (
        SELECT id FROM public.educator_email_challenges WHERE expires_at < now() LIMIT 100)`);
    await query(`DELETE FROM public.educator_signup_attempts WHERE token_hash IN (
        SELECT token_hash FROM public.educator_signup_attempts WHERE expires_at < now() LIMIT 100)`);
    await query(`DELETE FROM public.educator_sessions WHERE token_hash IN (
        SELECT token_hash FROM public.educator_sessions WHERE expires_at < now() LIMIT 100)`);
}

async function issueEmailCode(req: Request, res: Response, purpose: "signup" | "reset") {
    const email = emailAddress(req.body?.email);
    await limit(res, "email-ip", req.ip || "", 20, 3600);
    await limit(res, "email-recipient", email, 4, 900);
    if (purpose === "signup") {
        if ((await query("SELECT 1 FROM public.educator_accounts WHERE email=$1", [email])).rowCount) {
            throw new EducatorError(409, "EDUCATOR_EXISTS", "An educator account already uses this email. Sign in or reset your password.");
        }
        await limit(res, "signup-email-cooldown", email, 1, 45);
    }
    const id = randomUUID();
    const code = generateOtp();
    const codeHash = emailCodeHash(id, purpose, email, code);
    if (purpose === "reset") {
        const { rowCount } = await query(
            `INSERT INTO public.educator_email_challenges (id, email, purpose, code_hash, expires_at)
             SELECT $1, email, 'reset', $3, now() + interval '10 minutes'
             FROM public.educator_accounts WHERE email = $2 AND status IN ('active','verification_required')`, [id, email, codeHash]);
        if (!rowCount) { res.json({ challengeId: id }); return; }
    } else {
        await query(`INSERT INTO public.educator_email_challenges (id, email, purpose, code_hash, expires_at)
            VALUES ($1, $2, 'signup', $3, now() + interval '10 minutes')`, [id, email, codeHash]);
    }
    void cleanupExpired().catch(() => {});
    const subject = purpose === "reset" ? "Reset your Orbix educator password" : "Verify your Orbix educator email";
    const text = `Your one-time code is ${code}. It expires in 10 minutes. If you did not request this code, ignore this message.`;
    const delivery = () => executeDirectProviderDispatch({ to: email, subject, text, html: purpose === "signup"
            ? generateVerificationEmailHtml({ email, name: "Creator", otp: code, hostedLogo: true }) : `<p>${text}</p>`,
        logContext: "Educator email code" });
    if (purpose === "reset") {
        // Same response for all addresses and provider outcomes.
        void delivery().catch(() => console.warn("Educator recovery delivery failed"));
    } else {
        const result = await delivery().catch(() => null);
        if (!result?.success || result.simulated || result.sandboxRestricted) {
            await query("DELETE FROM public.educator_email_challenges WHERE id = $1", [id]);
            throw new EducatorError(503, "EMAIL_UNAVAILABLE", "We could not send your code. Try again shortly.");
        }
        const token = randomBytes(32).toString("base64url");
        await transaction(async client => {
            const previous = signupToken(req, false);
            if (previous) {
                await client.query(`DELETE FROM public.educator_email_challenges WHERE id IN (
                    SELECT otp_id FROM public.educator_signup_attempts WHERE token_hash = $1 FOR UPDATE)`, [previous]);
                await client.query("DELETE FROM public.educator_signup_attempts WHERE token_hash = $1", [previous]);
            }
            await client.query(`INSERT INTO public.educator_signup_attempts (token_hash, email, otp_id, expires_at)
                VALUES ($1, $2, $3, now() + interval '30 minutes')`, [digestSession(token), email, id]);
        });
        res.cookie(signupCookie, token, { ...cookieOptions(), maxAge: signupMs });
        res.json({ success: true });
        return;
    }
    res.json({ challengeId: id });
}

async function checkEmailCode(client: PoolClient, body: any, purpose: EducatorEmailCodePurpose, email: string, sessionHash: string | null = null) {
    const { challengeId, code } = body;
    if (typeof challengeId !== "string" || !uuidPattern.test(challengeId) || typeof code !== "string" || !/^\d{6}$/.test(code)) return false;
    const { rows } = await client.query(
        `UPDATE public.educator_email_challenges SET attempts = attempts + 1
         WHERE id = $1 AND email = $2 AND purpose = $3 AND session_hash IS NOT DISTINCT FROM $4::char(64)
           AND attempts < 5 AND expires_at > clock_timestamp()
         RETURNING code_hash`, [challengeId, email, purpose, sessionHash]);
    if (!rows[0] || !sameCodeHash(rows[0].code_hash, emailCodeHash(challengeId, purpose, email, code))) return false;
    await client.query("DELETE FROM public.educator_email_challenges WHERE id = $1", [challengeId]);
    return true;
}

const invalidCode = () => new EducatorError(400, "INVALID_CODE", "The code is incorrect, expired, or used. Check it or request a new code.");

function nameField(value: unknown, label: string, max: number) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max || /[\u0000-\u001F\u007F]/.test(value)) {
        throw new EducatorError(400, "INVALID_NAME", `Enter a ${label} of up to ${max} characters.`);
    }
    return value.trim();
}

endpoint("get", "/capabilities", async (_req, res) => { res.json(platformCapabilities()); });
endpoint("get", "/signup/capabilities", async (_req, res) => {
    res.json(platformCapabilities());
});
endpoint("post", "/signup/code", (req, res) => issueEmailCode(req, res, "signup"));
endpoint("post", "/recovery/code", (req, res) => issueEmailCode(req, res, "reset"));

endpoint("post", "/signup/email", async (req, res) => {
    const token = signupToken(req);
    await limit(res, "signup-email-check", token!, 10, 900);
    const verified = await transaction(async client => {
        const attempt = (await client.query(`SELECT email, otp_id, email_verified_at FROM public.educator_signup_attempts
            WHERE token_hash = $1 AND expires_at > clock_timestamp() FOR UPDATE`, [token])).rows[0];
        if (!attempt) throw inactiveSignup();
        if (attempt.email_verified_at) throw invalidCode();
        if (!await checkEmailCode(client, { code: req.body?.code, challengeId: attempt.otp_id }, "signup", attempt.email)) return false;
        await client.query("UPDATE public.educator_signup_attempts SET email_verified_at = now() WHERE token_hash = $1", [token]);
        return true;
    });
    if (!verified) throw invalidCode();
    res.json({ success: true });
});

endpoint("post", "/signup/cancel", async (req, res) => {
    const token = signupToken(req, false);
    if (token) await query(`WITH removed AS (
        DELETE FROM public.educator_signup_attempts WHERE token_hash = $1
            AND (replacement_session IS NULL OR replacement_session = $2) RETURNING otp_id
    ) DELETE FROM public.educator_email_challenges WHERE id IN (SELECT otp_id FROM removed)`, [token, tokenHash(req)]);
    res.clearCookie(signupCookie, cookieOptions());
    res.json({ success: true });
});

endpoint("post", "/signup/platform/reset", async (req, res) => {
    const token = await platformAttemptToken(req);
    await limit(res, "signup-proof-change", token!, 35, 900);
    const result = await query(`UPDATE public.educator_signup_attempts SET ${resetSignupProof}
        WHERE token_hash = $1 AND email_verified_at IS NOT NULL AND expires_at > clock_timestamp()`, [token]);
    if (!result.rowCount) throw inactiveSignup();
    res.json({ success: true });
});

endpoint("post", "/signup/platform/challenge", async (req, res) => {
    const token = await platformAttemptToken(req);
    const platform = registrationPlatform(req.body?.platform);
    if (!isVerificationProvider(platform)) throw platformProofRequired();
    const reference = normalizeReference(platform, req.body?.reference);
    res.locals.educatorVerificationPlatform = platform;
    res.locals.educatorVerificationStage = "challenge_rate_limit";
    await limit(res, "signup-proof-issue", token!, 6, 900);
    await limit(res, "signup-proof-ip", req.ip || "", 35, 900);
    const challengeId = randomUUID();
    // Reserve a revision before the provider call so a slow response cannot restore invalidated proof.
    res.locals.educatorVerificationStage = "challenge_reservation";
    const reserved = await query(`UPDATE public.educator_signup_attempts SET platform = $2, reference = $3,
        challenge_id = $4, proof_expires_at = NULL, oauth_state_hash = NULL, ${signupProofFields}
        WHERE token_hash = $1 AND email_verified_at IS NOT NULL AND expires_at > clock_timestamp()`, [token, platform, reference, challengeId])
        .catch(error => {
            if (platform === "twitch" && error?.code === "23514" && error.constraint === "educator_signup_attempts_platform_check") {
                res.locals.educatorDatabaseCode = error.code;
                throw new EducatorError(503, "PROVIDER_UNAVAILABLE", "Twitch verification is temporarily unavailable. Try again later or choose another platform.");
            }
            throw error;
        });
    if (!reserved.rowCount) throw emailProofRequired();
    res.locals.educatorVerificationStage = "provider_rate_limit";
    await limitProvider(res, platform);
    res.locals.educatorVerificationStage = "provider_lookup";
    const profile = await fetchEducatorProfile(platform, reference);
    const linked = await linkedPlatformStatus(token, challengeId, platform, profile.id, [reference, profile.lookupReference, profile.preview.url]);
    if (linked?.verified) {
        res.json({ alreadyLinked: true, profile: profile.preview });
        return;
    }
    res.locals.educatorVerificationStage = "identity_rate_limit";
    await limit(res, "signup-proof-identity", `${platform}:${profile.id}`, 15, 900);
    const { plaintextToken, tokenHash } = generateChallengeToken();
    const result = await query(`UPDATE public.educator_signup_attempts SET external_id = $3, lookup_reference = $4,
        code_hash = $5, proof_expires_at = LEAST(expires_at, now() + interval '15 minutes')
        WHERE token_hash = $1 AND challenge_id = $2 AND expires_at > clock_timestamp()
        RETURNING proof_expires_at AS "expiresAt"`, [token, challengeId, profile.id, profile.lookupReference, tokenHash]);
    if (!result.rowCount) throw inactiveSignup();
    res.json({ challengeId, code: plaintextToken, expiresAt: result.rows[0].expiresAt, profile: profile.preview,
        ...(linked ? { alreadyAttached: true } : {}) });
});

endpoint("post", "/signup/platform/verify", async (req, res) => {
    const token = await platformAttemptToken(req);
    const challengeId = req.body?.challengeId;
    if (typeof challengeId !== "string" || !uuidPattern.test(challengeId)) throw invalidChallenge();
    await limit(res, "signup-proof-check", token!, 15, 900);
    const { rows: [challenge] } = await query(`UPDATE public.educator_signup_attempts SET attempts = attempts + 1
        WHERE token_hash = $1 AND challenge_id = $2 AND code_hash IS NOT NULL AND attempts < 5
            AND expires_at > clock_timestamp() AND proof_expires_at > clock_timestamp()
        RETURNING platform, external_id, lookup_reference, code_hash AS token_hash`, [token, challengeId]);
    if (!challenge || !isVerificationProvider(challenge.platform)) throw invalidChallenge();
    await limitProvider(res, challenge.platform);
    const profile = await fetchEducatorProfile(challenge.platform, challenge.lookup_reference);
    checkOwnershipProof(profile, challenge);
    const result = await query(`UPDATE public.educator_signup_attempts SET code_hash = NULL, verified_url = $3, verified_profile = $4
        WHERE token_hash = $1 AND challenge_id = $2 AND code_hash IS NOT NULL AND proof_expires_at > clock_timestamp()
            AND expires_at > clock_timestamp()`, [token, challengeId, profile.preview.url, JSON.stringify(profile.preview)]);
    if (!result.rowCount) throw invalidChallenge();
    res.json({ profile: profile.preview });
});

endpoint("post", "/signup/facebook/start", async (req, res) => {
    const token = await platformAttemptToken(req);
    const config = facebookConfig();
    if (!config) throw new EducatorError(503, "PROVIDER_NOT_CONFIGURED", "Orbix hasn’t enabled Facebook Page connection yet. Choose another primary platform.");
    await limit(res, "signup-facebook", token!, 6, 900);
    await limit(res, "signup-facebook-ip", req.ip || "", 30, 900);
    const state = randomBytes(32).toString("base64url");
    const revision = randomUUID();
    const result = await query(`UPDATE public.educator_signup_attempts SET
        platform = 'facebook', reference = NULL, challenge_id = $3, oauth_state_hash = $2,
        proof_expires_at = LEAST(expires_at, now() + interval '10 minutes'), ${signupProofFields}
        WHERE token_hash = $1 AND email_verified_at IS NOT NULL AND expires_at > clock_timestamp()`, [token, digestSession(state), revision]);
    if (!result.rowCount) throw emailProofRequired();
    res.json({ url: facebookAuthorize(config, state) });
});

endpoint("get", "/signup/facebook/callback", async (req, res) => {
    res.setHeader("Referrer-Policy", "no-referrer");
    const config = facebookConfig();
    const { state, code } = req.query;
    const failed = "Facebook connection did not complete. Return to Orbix and start the connection again.";
    if (!config || typeof state !== "string" || !/^[\w-]{43}$/.test(state)) {
        res.status(400).type("text").send(failed); return;
    }
    let token: string;
    try {
        token = await platformAttemptToken(req);
    } catch (error) {
        if (!(error instanceof EducatorError)) throw error;
        res.status(400).type("text").send(failed); return;
    }
    const { rows: [attempt] } = await query(`UPDATE public.educator_signup_attempts SET oauth_state_hash = NULL
        WHERE token_hash = $1 AND oauth_state_hash = $2 AND platform = 'facebook' AND proof_expires_at > clock_timestamp()
            AND expires_at > clock_timestamp() RETURNING challenge_id`, [token, digestSession(state)]);
    if (!attempt || typeof code !== "string" || !code || code.length > 4096) {
        res.status(400).type("text").send(failed); return;
    }
    try {
        const pages = await facebookManagedPages(config, code);
        const saved = await query(`UPDATE public.educator_signup_attempts SET facebook_pages = $3
            WHERE token_hash = $1 AND challenge_id = $2 AND proof_expires_at > clock_timestamp() AND expires_at > clock_timestamp()`,
            [token, attempt.challenge_id, JSON.stringify(pages)]);
        if (!saved.rowCount) { res.status(409).type("text").send(failed); return; }
        res.type("text").send("Facebook authorization complete. Close this tab and return to Orbix to select your Page.");
    } catch {
        res.status(502).type("text").send(failed);
    }
});

endpoint("get", "/signup/facebook/pages", async (req, res) => {
    const token = await platformAttemptToken(req);
    const { rows: [attempt] } = await query(`SELECT facebook_pages AS pages FROM public.educator_signup_attempts
        WHERE token_hash = $1 AND platform = 'facebook' AND proof_expires_at > clock_timestamp()
            AND expires_at > clock_timestamp() AND email_verified_at IS NOT NULL`, [token]);
    if (!attempt) throw inactiveSignup();
    res.json({ pages: attempt.pages });
});

endpoint("post", "/signup/facebook/select", async (req, res) => {
    const token = await platformAttemptToken(req);
    const id = req.body?.id;
    if (typeof id !== "string" || !/^\d{1,30}$/.test(id)) throw platformProofRequired();
    const reference = `https://www.facebook.com/${id}`;
    const result = await transaction(async client => {
        const { rows: [attempt] } = await client.query(`SELECT challenge_id, facebook_pages FROM public.educator_signup_attempts
            WHERE token_hash = $1 AND platform = 'facebook' AND proof_expires_at > clock_timestamp()
                AND expires_at > clock_timestamp() AND email_verified_at IS NOT NULL FOR UPDATE`, [token]);
        const page = (attempt?.facebook_pages as FacebookSignupPage[] | null)?.find(candidate => candidate.id === id);
        if (!page) throw platformProofRequired();
        const profile = { name: page.name, url: reference, avatar: null, count: null, metric: "followers", countStatus: "unavailable" };
        const linked = await linkedPlatformStatus(token, attempt.challenge_id, "facebook", id, [reference], client);
        if (linked?.verified) {
            await client.query(`UPDATE public.educator_signup_attempts SET ${resetSignupProof} WHERE token_hash = $1`, [token]);
            return { alreadyLinked: true, profile };
        }
        await client.query(`UPDATE public.educator_signup_attempts SET external_id = $2, reference = $3,
            lookup_reference = $3, verified_url = $3, verified_profile = $4 WHERE token_hash = $1`,
            [token, id, reference, JSON.stringify(profile)]);
        return { reference, profile };
    });
    res.json(result);
});

endpoint("post", "/signup", async (req, res) => {
    const attemptToken = signupToken(req);
    const body = req.body || {};
    const email = emailAddress(body.email);
    await limit(res, "signup-ip", req.ip || "", 20, 900);
    const firstName = nameField(body.firstName, "first name", 50);
    const lastName = nameField(body.lastName, "last name", 50);
    const username = educatorUsername(body.username);
    const platform = registrationPlatform(body.platform);
    const reference = normalizeReference(platform, body.reference);
    if (body.termsAccepted !== true || body.privacyPolicyAccepted !== true || body.isAgeConfirmed !== true) {
        throw new EducatorError(400, "CONSENT_REQUIRED", "Accept the terms and privacy policy and confirm your age and eligibility.");
    }
    const password = educatorPassword(body.password, body.passwordConfirm);
    const id = randomUUID();
    const token = randomBytes(32).toString("base64url");
    const proofSql = `SELECT email, email_verified_at, platform, reference, verified_url, external_id, lookup_reference, verified_profile,
        proof_expires_at > clock_timestamp() AS proof_current
        FROM public.educator_signup_attempts WHERE token_hash = $1 AND replacement_session IS NULL AND expires_at > clock_timestamp()`;
    const assertProof = (attempt: any) => {
        if (!attempt) throw inactiveSignup();
        if (!attempt.email_verified_at || attempt.email !== email) throw emailProofRequired();
        if (attempt.platform !== platform || attempt.reference !== reference || !attempt.verified_url
            || !attempt.external_id || !attempt.lookup_reference || !attempt.proof_current) throw platformProofRequired();
    };
    assertProof((await query(proofSql, [attemptToken])).rows[0]);
    const [hash, device] = await Promise.all([bcrypt.hash(password, 12), sessionDeviceDetails(req)]);
    await transaction(async client => {
        const attempt = (await client.query(`${proofSql} FOR UPDATE`, [attemptToken])).rows[0];
        assertProof(attempt);
        const platformId = randomUUID();
        const account = await client.query(
            `INSERT INTO public.educator_accounts (id, email, password_hash, first_name, last_name, username, email_verified_at, consent_version, primary_platform_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'v1.0', $8) ON CONFLICT DO NOTHING`,
            [id, email, hash, firstName, lastName, username, attempt.email_verified_at, platformId]);
        if (!account.rowCount) throw new EducatorError(409, "EDUCATOR_EXISTS", "That email or username is already registered.");
        await client.query(`INSERT INTO public.educator_platform_accounts (id, educator_id, platform, reference) VALUES ($1, $2, $3, $4)`,
            [platformId, id, platform, reference]);
        const claim = await client.query(`INSERT INTO public.verified_educator_platforms
            (platform_account_id, platform, external_id, canonical_url, lookup_reference, profile_metadata)
            VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
            [platformId, platform, attempt.external_id, attempt.verified_url, attempt.lookup_reference, attempt.verified_profile]);
        if (!claim.rowCount) throw claimConflict();
        await client.query("DELETE FROM public.educator_signup_attempts WHERE token_hash = $1", [attemptToken]);
        await client.query(`INSERT INTO public.educator_public_profiles (educator_id, public_id, visible, published_at)
            VALUES ($1, $2, true, now())`, [id, randomUUID()]);
        await ensureNoteFolder(client, id, OTHER_NOTE_SUBJECT);
        await createSession(client, req, id, token, device);
    });
    void sendEducatorWelcome(email, firstName).catch(() => console.warn("Educator welcome email failed"));
    res.cookie(sessionCookie, token, { ...cookieOptions(), maxAge: sessionMs });
    res.clearCookie(signupCookie, cookieOptions());
    res.status(201).json({ success: true });
});

async function sessionDeviceDetails(req: Request) {
    const { deviceName, deviceType, browser, operatingSystem } = parseUserAgentAndDevice(req);
    const candidate = req.ip?.replace(/^::ffff:/, "") ?? "";
    const ip = isIP(candidate) ? candidate : "";
    const location = await resolveApproximateLocation(ip);
    return { deviceName: deviceName.slice(0, 120), deviceType, browser, operatingSystem,
        ipAddressMasked: ip ? maskIpAddress(ip) : "Masked", locationSummary: location.locationSummary.slice(0, 180) };
}

async function createSession(client: PoolClient, req: Request, id: string, token: string, device: Awaited<ReturnType<typeof sessionDeviceDetails>>) {
    const previous = tokenHash(req);
    if (previous) await client.query("DELETE FROM public.educator_sessions WHERE token_hash = $1", [previous]);
    await client.query(`INSERT INTO public.educator_sessions (token_hash, educator_id, expires_at, device_details)
        VALUES ($1, $2, now() + interval '7 days', $3)`, [digestSession(token), id, device]);
}

async function securityCode(res: Response, email: string, purpose: EducatorSecurityCodePurpose, sessionHash: string | null = null) {
    await limit(res, "security-code", email, 5, 900);
    const id = randomUUID();
    const code = generateOtp();
    const inserted = await query(`INSERT INTO public.educator_email_challenges(id,email,purpose,code_hash,expires_at,session_hash)
        SELECT $1,$2,$3,$4,now()+interval '10 minutes',$5::char(64)
        WHERE $5 IS NULL OR EXISTS (
            SELECT 1 FROM public.educator_sessions WHERE token_hash=$5 AND expires_at>clock_timestamp()
        )`, [id,email,purpose,emailCodeHash(id,purpose,email,code),sessionHash]);
    if (!inserted.rowCount) throw signInRequired();
    const text = `Your Orbix educator security code is ${code}. It expires in 10 minutes.`;
    const sent = await executeDirectProviderDispatch({to:email,subject:"Orbix educator security code",text,html:`<p>${text}</p>`,logContext:"Educator security code"});
    if (!sent.success || sent.simulated || sent.sandboxRestricted) {
        await query("DELETE FROM public.educator_email_challenges WHERE id=$1", [id]);
        throw new EducatorError(503,"EMAIL_DELIVERY_FAILED","Request a new code in a moment.");
    }
    if (sessionHash) {
        // A delivered replacement retires older codes for this action on this device.
        await query(`DELETE FROM public.educator_email_challenges AS previous
            USING public.educator_email_challenges AS delivered
            WHERE delivered.id=$1 AND previous.email=delivered.email
                AND previous.purpose=delivered.purpose AND previous.session_hash=delivered.session_hash
                AND previous.id<>delivered.id AND previous.expires_at<=delivered.expires_at`, [id]);
    }
    return id;
}

endpoint("post", "/signin", async (req, res) => {
    const raw = req.body?.identifier ?? req.body?.email;
    if (typeof raw !== "string" || raw.length > 254 || raw.includes("\0")) throw invalidLogin();
    const byEmail = raw.trim().includes("@");
    const identifier = raw.trim().toLowerCase();
    if (!identifier) throw invalidLogin();
    await limit(res, "signin-ip", req.ip || "", 35, 900);
    const password = req.body?.password;
    if (typeof password !== "string" || Buffer.byteLength(password) > 72 || password.includes("\0")) throw invalidLogin();
    const { rows } = await query(`SELECT id, email, username, password_hash, status, login_otp
        FROM public.educator_accounts WHERE ${byEmail ? "email" : "username"} = $1`, [identifier]);
    await limit(res, "signin-email", rows[0]?.email ?? identifier, 10, 900);
    const account = rows[0];
    const matches = await bcrypt.compare(password, account?.password_hash || dummyPassword);
    if (!matches || !["active", "verification_required"].includes(account?.status)) throw invalidLogin();
    const email = account.email;
    if (account.login_otp && !req.body?.challengeId) {
        res.json({challengeId: await securityCode(res,email,"signin")});
        return;
    }
    const token = randomBytes(32).toString("base64url");
    const device = await sessionDeviceDetails(req);
    const authenticated = await transaction(async client => {
        const current = (await client.query("SELECT password_hash, status, email, username, login_otp FROM public.educator_accounts WHERE id = $1 FOR UPDATE", [account.id])).rows[0];
        if (!current || !["active", "verification_required"].includes(current.status) || current.email !== email || (!byEmail && current.username !== identifier) || current.password_hash !== account.password_hash) throw invalidLogin();
        if (current.login_otp && !await checkEmailCode(client,req.body,"signin",email)) return false;
        await client.query("UPDATE public.educator_accounts SET deactivated_at = NULL WHERE id = $1 AND deactivated_at IS NOT NULL", [account.id]);
        await createSession(client, req, account.id, token, device);
        return true;
    });
    if (!authenticated) throw invalidCode();
    res.cookie(sessionCookie, token, { ...cookieOptions(), maxAge: sessionMs });
    res.json({ success: true });
});

function invalidLogin() {
    return new EducatorError(401, "INVALID_LOGIN", "Check your Creator email or username and password.");
}

endpoint("post", "/recovery/reset", async (req, res) => {
    const body = req.body || {};
    const email = emailAddress(body.email);
    await limit(res, "reset-ip", req.ip || "", 25, 900);
    const password = educatorPassword(body.password, body.passwordConfirm);
    const changed = await transaction(async client => {
        // Serialize resets before touching code rows to keep lock order stable.
        const account = (await client.query("SELECT id FROM public.educator_accounts WHERE email = $1 AND status IN ('active','verification_required') FOR UPDATE", [email])).rows[0];
        if (!account || !await checkEmailCode(client, body, "reset", email)) return false;
        const hash = await bcrypt.hash(password, 12);
        await client.query("UPDATE public.educator_accounts SET password_hash = $1 WHERE id = $2", [hash, account.id]);
        await revokeEducatorSessions(client, account.id);
        await client.query("DELETE FROM public.educator_email_challenges WHERE email = $1 AND purpose <> 'signup'", [email]);
        return true;
    });
    if (!changed) throw invalidCode();
    notify(email, "Orbix educator password changed", "Your educator password was changed and all educator sessions were signed out. Contact Orbix support if you did not make this change.");
    res.json({ success: true });
});

endpoint("post", "/signout", async (req, res) => {
    const token = tokenHash(req);
    if (token) {
        await transaction(async client => {
            await client.query(`SELECT e.id FROM public.educator_accounts e
                JOIN public.educator_sessions s ON e.id = s.educator_id WHERE s.token_hash = $1 FOR UPDATE OF e`, [token]);
            await client.query("DELETE FROM public.educator_sessions WHERE token_hash = $1", [token]);
        });
    }
    res.clearCookie(sessionCookie, cookieOptions());
    res.json({ success: true });
});

endpoint("get", "/status", async (req, res) => {
    const id = await educatorId(req, true);
    const { rows } = await query(`
        SELECT e.id, e.first_name AS "firstName", e.last_name AS "lastName", e.email, e.username, ${educatorDisplayName} AS "creatorName",
               v.profile_metadata->>'avatar' AS "avatarUrl", e.status, e.login_otp AS "loginOtp", e.email_verified_at AS "emailVerifiedAt",
               CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object('id', p.id, 'platform', p.platform, 'reference', p.reference,
                    'verifiedAt', v.verified_at, 'canonicalUrl', v.canonical_url) END AS platform
        FROM public.educator_accounts e LEFT JOIN LATERAL (
            SELECT p.* FROM public.educator_platform_accounts p WHERE p.educator_id=e.id
                AND (p.id=e.primary_platform_id OR e.primary_platform_id IS NULL)
            ORDER BY p.created_at DESC LIMIT 1
        ) p ON true
        LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = p.id WHERE e.id = $1`, [id]);
    if (!rows[0]) throw signInRequired();
    res.json({ ...rows[0], capabilities: platformCapabilities() });
});

endpoint("post", "/preview", async (req, res) => {
    const platform = parsePlatform(req.body?.platform);
    const reference = normalizeReference(platform, req.body?.reference);
    res.locals.educatorVerificationPlatform = platform;
    res.locals.educatorVerificationStage = "preview_rate_limit";
    await limit(res, "preview-ip", req.ip || "", 45, 60);
    if (isVerificationProvider(platform)) await limitProvider(res, platform);
    res.locals.educatorVerificationStage = "provider_lookup";
    res.json({ profile: await previewProfile(platform, reference) });
});

endpoint("get", "/platforms", async (req, res) => {
    const id = await educatorId(req, true);
    const { rows } = await query(`SELECT p.id, p.platform, p.reference, v.verified_at AS "verifiedAt",
        v.canonical_url AS "canonicalUrl", COALESCE(e.primary_platform_id=p.id,false) AS "isPrimary",
        p.show_on_public_profile AS "showOnPublicProfile"
        FROM public.educator_accounts e JOIN public.educator_platform_accounts p ON p.educator_id=e.id
        JOIN public.verified_educator_platforms v ON v.platform_account_id=p.id
        WHERE e.id=$1 AND p.platform <> 'x'
        ORDER BY "isPrimary" DESC,p.created_at,p.id`, [id]);
    res.json({ platforms: rows });
});

endpoint("post", "/settings/platform/visibility", async (req, res) => {
    const id = await educatorId(req);
    const { platformId, show } = req.body ?? {};
    if (typeof platformId !== "string" || !uuidPattern.test(platformId) || typeof show !== "boolean") {
        throw new EducatorError(400, "INVALID_PLATFORM", "Choose a connected platform and its public visibility.");
    }
    await limit(res, "platform-visibility", id, 40, 60);
    await transaction(async client => {
        await lockAccount(client, id, req);
        const { rowCount } = await client.query(`UPDATE public.educator_platform_accounts p
            SET show_on_public_profile=$3
            FROM public.educator_accounts e, public.verified_educator_platforms v
            WHERE e.id=$1 AND p.educator_id=e.id AND p.id=$2 AND v.platform_account_id=p.id
                AND p.platform <> 'x' AND p.id IS DISTINCT FROM e.primary_platform_id`, [id, platformId, show]);
        if (!rowCount) throw new EducatorError(409, "PLATFORM_CHANGED", "Choose a verified secondary platform.");
    });
    res.json({ showOnPublicProfile: show });
});

type SavedPlatformSnapshot = EducatorPlatformPreview & { syncedAt?: string };

async function savedPlatformPreview(req: Request, res: Response) {
    const id = await educatorId(req);
    const manual = req.method === "POST";
    const expected = manual ? req.body?.platformId : req.query.platformId;
    if ((manual || expected !== undefined) && (typeof expected !== "string" || !uuidPattern.test(expected))) {
        throw new EducatorError(400, "INVALID_PLATFORM", "Open your educator profile again.");
    }
    const { rows } = await query(`
        SELECT v.platform_account_id, v.platform, v.external_id, v.lookup_reference, v.profile_metadata,
               COALESCE((v.profile_metadata->>'syncedAt')::timestamptz > now() - interval '2 minutes', false) AS recent
        FROM public.educator_accounts e
        JOIN public.educator_platform_accounts p ON p.educator_id = e.id AND p.id=COALESCE($2::uuid,e.primary_platform_id)
        JOIN public.verified_educator_platforms v ON v.platform_account_id=p.id
        WHERE e.id = $1 AND p.platform <> 'x'`, [id, expected ?? null]);
    const claim = rows[0] as {
        platform_account_id: string;
        platform: EducatorPlatform;
        external_id: string;
        lookup_reference: string;
        profile_metadata: SavedPlatformSnapshot | null;
        recent: boolean;
    } | undefined;
    if (!claim) {
        if (manual) throw new EducatorError(409, "PRIMARY_CHANGED", "Your primary platform changed. Reopen Profile.");
        res.json({ profile: null });
        return;
    }

    const snapshot = claim.profile_metadata;
    if (!manual && claim.recent) {
        res.json({ profile: snapshot });
        return;
    }

    // Long deadlines were written by the older cache. Active refresh leases last a minute.
    const { rowCount } = await query(`UPDATE public.verified_educator_platforms
        SET metadata_refresh_after = now() + interval '1 minute' WHERE platform_account_id = $1
        AND profile_metadata IS NOT DISTINCT FROM $2::jsonb
        AND (metadata_refresh_after IS NULL OR metadata_refresh_after <= now()
            OR metadata_refresh_after > now() + interval '1 minute')`,
        [claim.platform_account_id, snapshot ? JSON.stringify(snapshot) : null]);
    if (!rowCount) {
        if (manual) throw new EducatorError(429, "REFRESH_COOLDOWN", "A refresh was just attempted. Try again in about a minute.");
        // Another request may have written a newer snapshot while we tried to claim the lease.
        const updated = await query("SELECT profile_metadata FROM public.verified_educator_platforms WHERE platform_account_id = $1", [claim.platform_account_id]);
        res.json({ profile: updated.rows[0]?.profile_metadata ?? null });
        return;
    }

    try {
        let fresh: EducatorPlatformPreview | null = null;
        if (isVerificationProvider(claim.platform) && platformCapabilities()[claim.platform]) {
            await limitProvider(res, claim.platform);
            const result = await fetchEducatorProfile(claim.platform, claim.lookup_reference);
            if (result.id === claim.external_id) fresh = result.preview;
        } else if (claim.platform === "facebook" && process.env.EDUCATOR_FACEBOOK_PAGE_READ_TOKEN) {
            await limit(res, "facebook-metadata", "global", 30, 60);
            fresh = await facebookPageMetadata(claim.external_id);
        } else {
            throw new EducatorError(503, "PROVIDER_NOT_CONFIGURED", "Live updates for this platform need provider access from Orbix.");
        }
        if (!fresh) {
            throw new EducatorError(409, "PROFILE_MISMATCH", "The platform could not confirm the linked account. Your saved details are unchanged.");
        }
        const profile = { ...fresh, syncedAt: new Date().toISOString() };
        const saved = await query(`UPDATE public.verified_educator_platforms
            SET profile_metadata = $2, canonical_url = $3
            WHERE platform_account_id = $1 AND external_id = $4 AND lookup_reference = $5
                AND profile_metadata IS NOT DISTINCT FROM $6::jsonb`,
            [claim.platform_account_id, JSON.stringify(profile), fresh.url, claim.external_id, claim.lookup_reference, snapshot]);
        if (!saved.rowCount) throw new EducatorError(409, "PRIMARY_CHANGED", "Your primary platform changed. Reopen Profile.");
        res.json({ profile });
    } catch (error) {
        if (manual || !(error instanceof EducatorError)) throw error;
        res.json({ profile: snapshot, refreshFailed: true });
    }
}

endpoint("get", "/platform/preview", savedPlatformPreview);
endpoint("post", "/platform/refresh", savedPlatformPreview);

const invalidChallenge = () => new EducatorError(409, "CHALLENGE_INACTIVE", "This code expired or was replaced. Generate a new code.");
function claimConflict() {
    return new EducatorError(409, "PLATFORM_CLAIMED", "This profile already has an ownership claim. Contact Orbix support if the claim should be transferred.");
}

endpoint("post", "/platform", async (req) => {
    await educatorId(req, true);
    throw platformProofRequired();
});

async function confirmPassword(req: Request, res: Response, id: string, current = req.body?.currentPassword) {
    await limit(res, "confirm-password", id, 10, 900);
    const { rows: [account] } = await query("SELECT email, password_hash FROM public.educator_accounts WHERE id = $1", [id]);
    if (!account || typeof current !== "string" || Buffer.byteLength(current) > 72 || current.includes("\0")
        || !await bcrypt.compare(current, account.password_hash)) {
        throw new EducatorError(403, "PASSWORD_INCORRECT", "Check your current password.");
    }
    return account;
}

endpoint("post", "/signup/username", async (req, res) => {
    await limit(res, "username-check", req.ip || "", 40, 60);
    const username = educatorUsername(req.body?.username);
    const { rowCount } = await query("SELECT 1 FROM public.educator_accounts WHERE username=$1", [username]);
    res.json({ available: !rowCount });
});

endpoint("get", "/settings/username", async (req, res) => {
    const id = await educatorId(req);
    const { rows: [result] } = await query(`SELECT username, username_updated_at AS "updatedAt",
        2-cardinality(ARRAY(SELECT changed FROM unnest(username_changes) changed
            WHERE changed >= now()-interval '30 days')) AS remaining
        FROM public.educator_accounts WHERE id=$1`, [id]);
    res.json(result);
});

endpoint("post", "/settings/username", async (req, res) => {
    const id = await educatorId(req);
    await limit(res, "change-username", id, 10, 900);
    const username = educatorUsername(req.body?.username);
    const confirmed = await confirmPassword(req, res, id);
    try {
        const result = await transaction(async client => {
            await lockAccount(client, id, req);
            const { rows: [current] } = await client.query("SELECT password_hash FROM public.educator_accounts WHERE id=$1", [id]);
            if (current?.password_hash !== confirmed.password_hash) throw invalidLogin();
            const { rows: [result] } = await client.query(`UPDATE public.educator_accounts SET username=$2,
                username_updated_at=now(), username_changes=array_append(
                    ARRAY(SELECT changed FROM unnest(username_changes) changed WHERE changed >= now()-interval '30 days'), now())
                WHERE id=$1 AND username <> $2
                    AND cardinality(ARRAY(SELECT changed FROM unnest(username_changes) changed
                        WHERE changed >= now()-interval '30 days')) < 2
                RETURNING username, username_updated_at AS "updatedAt", 2-cardinality(username_changes) AS remaining`, [id, username]);
            if (!result) throw new EducatorError(409, "USERNAME_UNCHANGED", "Choose a different username. You can make two changes every 30 days.");
            return result;
        });
        res.json(result);
    } catch (error) {
        if (error instanceof pg.DatabaseError && error.constraint === "educator_accounts_username_key") {
            throw new EducatorError(409, "USERNAME_TAKEN", "That Creator username is already taken.");
        }
        throw error;
    }
});

endpoint("post", "/settings/profile", async (req, res) => {
    const id = await educatorId(req);
    await limit(res, "edit-profile", id, 20, 60);
    const first = nameField(req.body?.firstName, "first name", 50);
    const last = nameField(req.body?.lastName, "last name", 50);
    await transaction(async client => {
        await lockAccount(client, id, req);
        await client.query("UPDATE public.educator_accounts SET first_name=$2,last_name=$3 WHERE id=$1", [id, first, last]);
    });
    res.json({ success: true });
});

endpoint("get", "/settings/privacy-preferences", async (req, res) => {
    const id = await educatorId(req);
    const { rows: [preferences] } = await query(
        'SELECT anonymous_telemetry AS "anonymousTelemetry" FROM public.educator_accounts WHERE id = $1', [id]
    );
    res.json({ preferences });
});

endpoint("post", "/settings/privacy-preferences", async (req, res) => {
    const id = await educatorId(req);
    const { anonymousTelemetry } = req.body ?? {};
    if (typeof anonymousTelemetry !== "boolean") throw new EducatorError(400, "INVALID_INPUT", "Choose a telemetry preference.");
    await transaction(async client => {
        await lockAccount(client, id, req);
        await client.query("UPDATE public.educator_accounts SET anonymous_telemetry = $2 WHERE id = $1", [id, anonymousTelemetry]);
    });
    res.json({ preferences: { anonymousTelemetry } });
});

endpoint("post", "/settings/deactivate", async (req, res) => {
    const id = await educatorId(req);
    const account = await confirmPassword(req, res, id);
    await transaction(async client => {
        await lockAccount(client, id, req);
        await client.query("UPDATE public.educator_accounts SET deactivated_at = now() WHERE id = $1", [id]);
        await client.query("DELETE FROM public.educator_sessions WHERE educator_id = $1", [id]);
    });
    res.clearCookie(sessionCookie, cookieOptions());
    notify(account.email, "Orbix educator account deactivated", "Your public educator profile has been hidden. Sign in to reactivate your account.");
    res.json({ success: true });
});

endpoint("post", "/settings/email/start", async (req, res) => {
    const id = await educatorId(req);
    const nextEmail = emailAddress(req.body?.email);
    const account = await confirmPassword(req, res, id);
    if (account.email === nextEmail) throw new EducatorError(400, "EMAIL_UNCHANGED", "Enter your new email address.");
    await limit(res, "email-change", id, 4, 900);
    await limit(res, "email-change-target", nextEmail, 4, 900);
    const revision = randomUUID();
    const oldCode = generateOtp();
    const newCode = generateOtp();
    await transaction(async client => {
        await lockAccount(client, id, req);
        await client.query(`INSERT INTO public.educator_email_changes(session_hash,id,old_email,new_email,old_hash,new_hash,expires_at)
            VALUES ($1,$2,$3,$4,$5,$6,now()+interval '10 minutes')
            ON CONFLICT(session_hash) DO UPDATE SET id=excluded.id, old_email=excluded.old_email,new_email=excluded.new_email,
                old_hash=excluded.old_hash,new_hash=excluded.new_hash,expires_at=excluded.expires_at,attempts=0`,
            [tokenHash(req),revision,account.email,nextEmail,emailCodeHash(revision,"change-old",account.email,oldCode),emailCodeHash(revision,"change-new",nextEmail,newCode)]);
    });
    const deliveries = await Promise.all([[account.email,oldCode],[nextEmail,newCode]].map(async ([to,code]) => {
        const text = `Your Orbix educator email change code is ${code}. It expires in 10 minutes.`;
        return executeDirectProviderDispatch({to:to!,subject:"Confirm educator email change",text,html:`<p>${text}</p>`,logContext:"Educator email change"});
    }));
    if (deliveries.some(result => !result.success || result.simulated || result.sandboxRestricted)) {
        throw new EducatorError(503,"EMAIL_DELIVERY_FAILED","Could not deliver both codes. Request new codes.");
    }
    res.json({id:revision});
});

endpoint("post", "/settings/email/confirm", async (req, res) => {
    const id = await educatorId(req);
    const { id: revision, oldCode, newCode } = req.body || {};
    if (typeof revision !== "string" || !uuidPattern.test(revision) || ![oldCode,newCode].every(value => typeof value === "string" && /^\d{6}$/.test(value))) throw invalidCode();
    await limit(res,"email-change-confirm",id,15,900);
    const token = randomBytes(32).toString("base64url");
    const device = await sessionDeviceDetails(req);
    const result = await transaction(async client => {
        await lockAccount(client,id,req);
        const {rows:[change]} = await client.query(`UPDATE public.educator_email_changes SET attempts=attempts+1
            WHERE session_hash=$1 AND id=$2 AND attempts<5 AND expires_at>clock_timestamp() RETURNING *`,[tokenHash(req),revision]);
        if (!change || !sameCodeHash(change.old_hash,emailCodeHash(revision,"change-old",change.old_email,oldCode))
            || !sameCodeHash(change.new_hash,emailCodeHash(revision,"change-new",change.new_email,newCode))) return null;
        try {
            const updated = await client.query("UPDATE public.educator_accounts SET email=$2,email_verified_at=now() WHERE id=$1 AND email=$3",[id,change.new_email,change.old_email]);
            if (!updated.rowCount) throw invalidCode();
        } catch (error) {
            if ((error as {code?:string}).code === "23505") throw new EducatorError(409,"EMAIL_IN_USE","This address cannot be used for this change.");
            throw error;
        }
        await client.query("DELETE FROM public.educator_email_challenges WHERE email IN ($1,$2) AND purpose<>'signup'",[change.old_email,change.new_email]);
        await client.query("DELETE FROM public.educator_sessions WHERE educator_id=$1",[id]);
        await createSession(client,req,id,token,device);
        return change.old_email;
    });
    if (!result) throw invalidCode();
    res.cookie(sessionCookie,token,{...cookieOptions(),maxAge:sessionMs});
    notify(result,"Orbix educator email changed","Your educator sign-in email was changed. Contact Orbix support if you did not request this.");
    res.json({success:true});
});

endpoint("post", "/settings/login-otp", async (req, res) => {
    const id = await educatorId(req);
    const enabled = req.body?.enabled;
    if (typeof enabled !== "boolean") throw new EducatorError(400,"INVALID_INPUT","Choose a sign-in verification setting.");
    const account = await confirmPassword(req,res,id);
    const purpose = enabled ? "enable-otp" : "disable-otp";
    if (!req.body.challengeId) {
        res.json({challengeId:await securityCode(res,account.email,purpose)});
        return;
    }
    const changed = await transaction(async client => {
        await lockAccount(client,id,req);
        if (!await checkEmailCode(client,req.body,purpose,account.email)) return false;
        await updateLoginOtp(client, req, id, account.email, enabled);
        return true;
    });
    if (!changed) throw invalidCode();
    notify(account.email,"Orbix educator sign-in verification changed",enabled ? "Email verification for educator sign-in was enabled." : "Email verification for educator sign-in was disabled.");
    res.json({success:true});
});

endpoint("post", "/settings/password", async (req, res) => {
    const id = await educatorId(req);
    const password = educatorPassword(req.body?.password, req.body?.passwordConfirm);
    const account = await confirmPassword(req, res, id);
    if (password === req.body.currentPassword) throw new EducatorError(400, "PASSWORD_UNCHANGED", "Choose a different password.");
    const [hash, device] = await Promise.all([bcrypt.hash(password, 12), sessionDeviceDetails(req)]);
    const token = randomBytes(32).toString("base64url");
    await transaction(async client => {
        await lockAccount(client, id, req);
        await rotateEducatorPassword(client, req, id, account.email, hash, token, device);
    });
    passwordChanged(res, token, account.email);
});

async function rotateEducatorPassword(client: PoolClient, req: Request, id: string, email: string, hash: string, token: string,
    device: Awaited<ReturnType<typeof sessionDeviceDetails>>) {
    await client.query("UPDATE public.educator_accounts SET password_hash=$2 WHERE id=$1", [id, hash]);
    await client.query("DELETE FROM public.educator_sessions WHERE educator_id=$1", [id]);
    await client.query("DELETE FROM public.educator_email_challenges WHERE email=$1 AND purpose<>'signup'", [email]);
    await createSession(client, req, id, token, device);
}

function passwordChanged(res: Response, token: string, email: string) {
    res.cookie(sessionCookie, token, { ...cookieOptions(), maxAge: sessionMs });
    notify(email, "Orbix educator password changed", "Your educator password changed. Other sessions have been signed out.");
    res.json({ success: true });
}

async function sendSessionSecurityCode(req: Request, res: Response, purpose: "settings-reset" | "settings-enable-otp") {
    const id = await educatorId(req);
    const sessionHash = tokenHash(req);
    if (!sessionHash) throw signInRequired();
    const { rows: [account] } = await query("SELECT email FROM public.educator_accounts WHERE id=$1 AND email_verified_at IS NOT NULL", [id]);
    if (!account) throw signInRequired();
    await limit(res, purpose, id, 1, 60);
    const challengeId = await securityCode(res, account.email, purpose, sessionHash);
    res.json({ success: true, challengeId, cooldownSeconds: 60 });
}

endpoint("post", "/settings/password/reset/send", (req, res) => sendSessionSecurityCode(req, res, "settings-reset"));
endpoint("post", "/settings/password/reset/verify", async (req, res) => {
    const id = await educatorId(req);
    const sessionHash = tokenHash(req);
    if (!sessionHash) throw signInRequired();
    await limit(res, "settings-reset-verify", id, 20, 900);
    const proof = randomBytes(32).toString("base64url");
    const verified = await transaction(async client => {
        await lockAccount(client, id, req);
        const { rows: [account] } = await client.query("SELECT email FROM public.educator_accounts WHERE id=$1", [id]);
        if (!await checkEmailCode(client, req.body ?? {}, "settings-reset", account.email, sessionHash)) return false;
        await client.query(`INSERT INTO public.educator_email_challenges (id,email,purpose,code_hash,expires_at,session_hash)
            VALUES ($1,$2,'settings-reset-proof',$3,now()+interval '5 minutes',$4)`, [randomUUID(), account.email, digestSession(proof), sessionHash]);
        return true;
    });
    if (!verified) throw invalidCode();
    res.json({ success: true, resetProofToken: proof });
});

endpoint("post", "/settings/password/reset/complete", async (req, res) => {
    const id = await educatorId(req);
    const proof = req.body?.resetProofToken;
    if (typeof proof !== "string" || !/^[\w-]{43}$/.test(proof)) throw invalidCode();
    await limit(res, "settings-reset-complete", id, 10, 900);
    const password = educatorPassword(req.body?.newPassword, req.body?.confirmPassword);
    const token = randomBytes(32).toString("base64url");
    const device = await sessionDeviceDetails(req);
    const email = await transaction(async client => {
        await lockAccount(client, id, req);
        const { rows: [account] } = await client.query("SELECT email,password_hash FROM public.educator_accounts WHERE id=$1", [id]);
        const claimed = await client.query(`DELETE FROM public.educator_email_challenges WHERE purpose='settings-reset-proof'
            AND email=$1 AND session_hash=$2 AND code_hash=$3 AND expires_at>clock_timestamp()`, [account.email, tokenHash(req), digestSession(proof)]);
        if (!claimed.rowCount) return null;
        if (await bcrypt.compare(password, account.password_hash)) throw new EducatorError(400, "PASSWORD_UNCHANGED", "Choose a different password.");
        await rotateEducatorPassword(client, req, id, account.email, await bcrypt.hash(password, 12), token, device);
        return account.email;
    });
    if (!email) throw invalidCode();
    passwordChanged(res, token, email);
});

endpoint("post", "/settings/login-otp/setup/send", (req, res) => sendSessionSecurityCode(req, res, "settings-enable-otp"));
endpoint("post", "/settings/login-otp/setup/verify", async (req, res) => {
    const id = await educatorId(req);
    const sessionHash = tokenHash(req);
    if (!sessionHash) throw signInRequired();
    await limit(res, "settings-enable-otp-verify", id, 20, 900);
    const email = await transaction(async client => {
        await lockAccount(client, id, req);
        const { rows: [account] } = await client.query("SELECT email FROM public.educator_accounts WHERE id=$1", [id]);
        if (!await checkEmailCode(client, req.body ?? {}, "settings-enable-otp", account.email, sessionHash)) return null;
        await updateLoginOtp(client, req, id, account.email, true);
        return account.email;
    });
    if (!email) throw invalidCode();
    notify(email, "Orbix educator sign-in verification changed", "Email verification for educator sign-in was enabled.");
    res.json({ success: true });
});

endpoint("post", "/settings/login-otp/disable", async (req, res) => {
    const id = await educatorId(req);
    const { email } = await confirmPassword(req, res, id);
    await transaction(async client => {
        await lockAccount(client, id, req);
        await updateLoginOtp(client, req, id, email, false);
    });
    notify(email, "Orbix educator sign-in verification changed", "Email verification for educator sign-in was disabled.");
    res.json({ success: true });
});

async function updateLoginOtp(client: PoolClient, req: Request, id: string, email: string, enabled: boolean) {
    await client.query("UPDATE public.educator_accounts SET login_otp=$2 WHERE id=$1", [id, enabled]);
    await client.query(`DELETE FROM public.educator_email_challenges WHERE email=$1
        AND purpose IN ('signin','enable-otp','disable-otp','settings-enable-otp')`, [email]);
    await client.query("DELETE FROM public.educator_sessions WHERE educator_id=$1 AND token_hash<>$2", [id, tokenHash(req)]);
}

endpoint("get", "/settings/sessions", async (req, res) => {
    const id = await educatorId(req);
    const { rows } = await query(`SELECT session_id AS "sessionId", device_details AS device,
        created_at AS "createdAt", expires_at AS "expiresAt", token_hash=$2 AS current
        FROM public.educator_sessions WHERE educator_id=$1 AND expires_at>now() ORDER BY (token_hash=$2) DESC, created_at DESC`, [id, tokenHash(req)]);
    const sessions = rows.map(({ device, current, ...session }) => ({
        deviceName: device.deviceName ?? "Unknown device",
        deviceType: device.deviceType ?? "desktop",
        browser: device.browser ?? "Unknown browser",
        operatingSystem: device.operatingSystem ?? "unknown OS",
        ipAddressMasked: device.ipAddressMasked ?? "Masked",
        locationSummary: device.locationSummary ?? "Location unavailable",
        ...session,
        current,
        isCurrentSession: current,
    }));
    res.json({ sessions, overview: { currentSession: sessions.find(session => session.current) ?? null, activeSessions: sessions } });
});

endpoint("post", "/settings/sessions/revoke", async (req, res) => {
    const id = await educatorId(req);
    const sessionId = req.body?.sessionId;
    if (typeof sessionId !== "string" || !uuidPattern.test(sessionId)) throw new EducatorError(400, "INVALID_SESSION", "Choose a valid device session.");
    const revoked = await transaction(async client => {
        await lockAccount(client, id, req);
        return client.query(`DELETE FROM public.educator_sessions
            WHERE educator_id=$1 AND token_hash<>$2 AND session_id=$3 AND expires_at>clock_timestamp()`, [id, tokenHash(req), sessionId]);
    });
    if (!revoked.rowCount) throw new EducatorError(404, "SESSION_UNAVAILABLE", "This device session is unavailable. Refresh your sessions and try again.");
    res.json({ success: true });
});

endpoint("post", "/settings/sessions/revoke-others", async (req, res) => {
    const id = await educatorId(req);
    const revoked = await transaction(async client => {
        await lockAccount(client, id, req);
        return client.query("DELETE FROM public.educator_sessions WHERE educator_id=$1 AND token_hash<>$2 AND expires_at>clock_timestamp()", [id, tokenHash(req)]);
    });
    res.json({ success: true, revokedCount: revoked.rowCount ?? 0 });
});

const creatorArchiveQueries = {
    identity: `SELECT e.id, e.first_name, e.last_name, e.username, e.email, e.created_at, e.consent_version,
        e.consent_at, e.anonymous_telemetry, p.bio, p.visible, p.public_id,
        (p.banner_id IS NOT NULL) AS has_banner
        FROM public.educator_accounts e LEFT JOIN public.educator_public_profiles p ON p.educator_id=e.id
        WHERE e.id=$1`,
    platforms: `SELECT p.platform, p.reference, v.canonical_url, v.verified_at,
        p.id=e.primary_platform_id AS is_primary, (p.id=e.primary_platform_id OR p.show_on_public_profile) AS public_visible
        FROM public.educator_platform_accounts p JOIN public.educator_accounts e ON e.id=p.educator_id
        LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id=p.id
        WHERE p.educator_id=$1 ORDER BY is_primary DESC, p.created_at, p.id`,
    security: `SELECT email_verified_at, username_updated_at, username_changes, login_otp
        FROM public.educator_accounts WHERE id=$1`,
    analytics: `SELECT visit_day,visits FROM public.educator_profile_daily_visits WHERE educator_id=$1 ORDER BY visit_day`,
    support: `SELECT t.id, t.ticket_number, t.category, t.subject, t.description,
            t.status, t.priority, t.contact_email, t.created_at, t.updated_at,
            (SELECT json_agg(json_build_object('sender_type', m.sender_type, 'message', m.message, 'created_at', m.created_at)
                ORDER BY m.created_at) FROM public.help_ticket_messages m WHERE m.ticket_id = t.id) AS messages
            FROM public.help_tickets t
            WHERE t.source_account_type = 'educator' AND t.source_account_id = $1 ORDER BY t.created_at DESC`,
};
type CreatorArchiveCategory = keyof typeof creatorArchiveQueries;
const creatorArchiveCategories = Object.keys(creatorArchiveQueries) as CreatorArchiveCategory[];
const creatorExportLimit = 5;
const creatorExportCooldown = 60;

async function creatorArchiveHistory(db: { query: (sql: string, params: string[]) => Promise<{ rows: Record<string, unknown>[] }> }, id: string) {
    const { rows } = await db.query(`SELECT export_id AS "exportId", requested_categories AS categories,
        sha256_checksum AS "sha256Checksum", file_size_bytes AS "fileSizeBytes",
        created_at AS "createdAt", expires_at AS "expiresAt",
        count(*) OVER ()::int AS used,
        greatest(0, ceil(extract(epoch FROM (created_at + interval '60 seconds' - now()))))::int AS cooldown
        FROM public.educator_data_exports WHERE user_id=$1 AND created_at > now()-interval '24 hours'
        ORDER BY created_at DESC, export_id DESC LIMIT 5`, [id]);
    return {
        used: Number(rows[0]?.used ?? 0), cooldown: Number(rows[0]?.cooldown ?? 0),
        recent: rows.map(({ used: _used, cooldown: _cooldown, ...item }) => item),
    };
}

endpoint("get", "/settings/export/info", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const id = await educatorId(req);
    const { rows: [account] } = await query("SELECT email FROM public.educator_accounts WHERE id=$1", [id]);
    if (!account) throw signInRequired();
    const { used, cooldown, recent } = await creatorArchiveHistory({ query }, id);
    res.json({
        success: true, availableCategories: [], primaryEmail: account.email, hasPasswordAuth: true,
        dailyLimit: creatorExportLimit, dailyExportsUsed: used, dailyExportsRemaining: Math.max(0, creatorExportLimit-used),
        cooldownRemainingSeconds: cooldown, canExport: used < creatorExportLimit, recentExports: recent,
    });
});

endpoint("post", "/settings/export/request-code", async (req, res) => {
    const id = await educatorId(req);
    await limit(res, "archive-code-resend", id, 1, 60);
    const { rows: [account] } = await query("SELECT email FROM public.educator_accounts WHERE id=$1", [id]);
    if (!account) throw signInRequired();
    const challengeId = await securityCode(res, account.email, "archive-export");
    res.json({ success: true, challengeId, cooldownSeconds: 60, message: "Archive authorization code sent to your verified email." });
});

endpoint("post", "/settings/export", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const id = await educatorId(req);
    await limit(res, "account-export", id, 12, 60);
    const { categories = "all", stepUpOtp, stepUpPassword, currentPassword, challengeId } = req.body ?? {};
    if (categories !== "all" && (!Array.isArray(categories) || categories.length === 0
        || categories.length > creatorArchiveCategories.length || categories.some(key => typeof key !== "string" || !Object.hasOwn(creatorArchiveQueries, key)))) {
        throw new EducatorError(400, "INVALID_CATEGORIES", "Choose at least one valid archive category.");
    }
    const selected: CreatorArchiveCategory[] = categories === "all" ? creatorArchiveCategories : [...new Set(categories as CreatorArchiveCategory[])];
    const requestPassword = stepUpPassword ?? currentPassword;
    const confirmed = stepUpOtp === undefined ? await confirmPassword(req, res, id, requestPassword) : null;
    const result = await transaction(async client => {
        await lockAccount(client, id, req);
        const { used, cooldown } = await creatorArchiveHistory(client, id);
        if (used >= creatorExportLimit || cooldown > 0) {
            throw new EducatorError(429, "EXPORT_LIMIT", used >= creatorExportLimit
                ? "You’ve reached the five-export limit for the last 24 hours." : `Wait ${cooldown} seconds before generating another archive.`);
        }
        const { rows: [account] } = await client.query("SELECT email, username, password_hash FROM public.educator_accounts WHERE id=$1", [id]);
        if (!account || (confirmed && account.password_hash !== confirmed.password_hash)) throw signInRequired();
        if (!confirmed && !await checkEmailCode(client, { challengeId, code: stepUpOtp }, "archive-export", account.email)) return null;
        const data: Record<string, unknown> = {};
        const recordCounts: Record<string, number> = {};
        for (const key of selected) {
            const { rows } = await client.query(creatorArchiveQueries[key], [id]);
            data[key] = rows;
            recordCounts[key] = rows.length;
        }
        const exportId = randomUUID();
        const exportTimestamp = new Date().toISOString();
        const executiveSummary = { overview: "Orbix Creator Data Archive", includedCategories: selected, recordCountsSummary: recordCounts };
        const { sha256Checksum, fileSizeBytes } = archiveChecksum(executiveSummary, data);
        const archivePayload = { archiveManifest: { exportId, exportTimestamp, schemaVersion: "2.1.0",
            issuer: "Orbix Data Privacy & Security Engine", subject: { userId: id, username: account.username },
            sha256Checksum, fileSizeBytes, recordCounts,
            integrityVerification: "SHA-256 of the JSON object containing executiveSummary and data, formatted with two-space indentation.",
        }, executiveSummary, data };
        const filename = `orbix-creator-data-archive-${account.username}-${exportTimestamp.slice(0, 10)}.json`;
        await client.query(`INSERT INTO public.educator_data_exports
            (user_id, export_id, requested_categories, sha256_checksum, file_size_bytes, record_counts, expires_at)
            VALUES ($1,$2,$3,$4,$5,$6,now()+interval '24 hours')`,
            [id, exportId, selected, sha256Checksum, fileSizeBytes, JSON.stringify(recordCounts)]);
        await rateRedis.set(`educator:archive:payload:${exportId}`, JSON.stringify({ filename, archivePayload }), "EX", 86400);
        return { success: true, exportId, filename, sha256Checksum, fileSizeBytes, recordCounts, archivePayload };
    });
    if (!result) throw invalidCode();
    res.json(result);
});

endpoint("get", "/settings/export/download/:exportId", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const id = await educatorId(req);
    const exportId = req.params.exportId;
    const unavailable = () => new EducatorError(404, "EXPORT_NOT_FOUND", "This archive is unavailable or has expired.");
    if (typeof exportId !== "string" || !uuidPattern.test(exportId)) throw unavailable();
    if (!(await query("SELECT 1 FROM public.educator_data_exports WHERE user_id=$1 AND export_id=$2 AND expires_at>now()", [id, exportId])).rowCount) throw unavailable();
    const payload = await rateRedis.get(`educator:archive:payload:${exportId}`);
    if (!payload) throw unavailable();
    const { filename, archivePayload } = JSON.parse(payload);
    res.attachment(filename).type("application/json").send(JSON.stringify(archivePayload, null, 2));
});

endpoint("post", "/settings/platform/primary", async (req, res) => {
    const id = await educatorId(req);
    const platformId = req.body?.platformId;
    if (typeof platformId !== "string" || !uuidPattern.test(platformId)) {
        throw new EducatorError(400, "INVALID_PLATFORM", "Choose a linked platform to make primary.");
    }
    const account = await confirmPassword(req, res, id);
    const changed = await transaction(async client => {
        await lockAccount(client, id, req);
        if (!(await client.query(`SELECT 1 FROM public.educator_platform_accounts p
            JOIN public.verified_educator_platforms v ON v.platform_account_id=p.id
            WHERE p.educator_id=$1 AND p.id=$2 AND p.platform <> 'x'`, [id, platformId])).rowCount) {
            throw new EducatorError(404, "PLATFORM_NOT_FOUND", "This linked platform is no longer available.");
        }
        const update = await client.query(`UPDATE public.educator_accounts SET primary_platform_id=$2
            WHERE id=$1 AND primary_platform_id IS DISTINCT FROM $2`, [id, platformId]);
        return Boolean(update.rowCount);
    });
    if (changed) notify(account.email, "Orbix educator primary platform updated", "Your verified primary platform has been updated. Review your educator account if you did not make this change.");
    res.json({ success: true });
});

endpoint("post", "/settings/platform/start", async (req, res) => {
    const id = await educatorId(req, true);
    const intent = req.body?.intent ?? "replace";
    if (intent !== "replace" && intent !== "add" && intent !== "edit") {
        throw new EducatorError(400, "INVALID_INTENT", "Choose how to link your platform.");
    }
    const target = intent === "edit" ? req.body?.platformId : null;
    if (intent === "edit" && (typeof target !== "string" || !uuidPattern.test(target))) {
        throw new EducatorError(400, "INVALID_PLATFORM", "Choose a linked platform to edit.");
    }
    const account = await confirmPassword(req, res, id);
    const token = randomBytes(32).toString("base64url");
    await transaction(async client => {
        await lockAccount(client, id, req);
        if (target && !(await client.query(`SELECT 1 FROM public.educator_platform_accounts p
            JOIN public.verified_educator_platforms v ON v.platform_account_id = p.id
            WHERE p.educator_id = $1 AND p.id = $2 AND p.platform <> 'x'`, [id, target])).rowCount) {
            throw new EducatorError(404, "PLATFORM_NOT_FOUND", "This linked platform is no longer available.");
        }
        if (intent === "add" && !(await client.query(`SELECT 1 FROM public.educator_accounts
            WHERE id = $1 AND primary_platform_id IS NOT NULL`, [id])).rowCount) throw platformProofRequired();
        await client.query("DELETE FROM public.educator_signup_attempts WHERE replacement_session=$1", [tokenHash(req)]);
        await client.query(`INSERT INTO public.educator_signup_attempts
            (token_hash,email,otp_id,email_verified_at,expires_at,replacement_session,platform_intent,target_platform_id)
            VALUES ($1,$2,$3,now(),now()+interval '30 minutes',$4,$5,$6)`,
            [digestSession(token), account.email, randomUUID(), tokenHash(req), intent === "add" ? "add" : "replace", target]);
    });
    res.cookie(signupCookie, token, { ...cookieOptions(), maxAge: signupMs });
    res.json({ success: true });
});

endpoint("post", "/settings/platform/confirm", async (req, res) => {
    const id = await educatorId(req, true);
    const token = signupToken(req);
    const platform = registrationPlatform(req.body?.platform);
    const reference = normalizeReference(platform, req.body?.reference);
    const result = await transaction(async client => {
        await lockAccount(client, id, req);
        const { rows: [proof] } = await client.query(`SELECT * FROM public.educator_signup_attempts WHERE token_hash=$1
            AND replacement_session=$2 AND platform=$3 AND reference=$4 AND verified_url IS NOT NULL AND external_id IS NOT NULL
            AND proof_expires_at>clock_timestamp() AND expires_at>clock_timestamp() FOR UPDATE`, [token, tokenHash(req), platform, reference]);
        if (!proof || proof.target_platform_id !== (req.body?.platformId ?? null)) throw platformProofRequired();
        const { rows: [account] } = await client.query("SELECT primary_platform_id FROM public.educator_accounts WHERE id=$1", [id]);
        const adding = proof.platform_intent === "add";
        const target: string | null = proof.target_platform_id;
        if (adding && !account.primary_platform_id) throw platformProofRequired();
        const { rows: [linked] } = await client.query(`SELECT p.id FROM public.educator_platform_accounts p
            JOIN public.verified_educator_platforms v ON v.platform_account_id=p.id
            WHERE p.educator_id=$1 AND v.platform=$2 AND v.external_id=$3`, [id, platform, proof.external_id]);
        if (linked && (adding || (target && linked.id !== target))) {
            throw new EducatorError(409, "PLATFORM_ALREADY_LINKED", "This verified platform account is already linked.");
        }
        if (adding && Number((await client.query("SELECT count(*) FROM public.educator_platform_accounts WHERE educator_id=$1 AND platform <> 'x'", [id])).rows[0].count) >= EDUCATOR_PLATFORM_LIMIT) {
            throw new EducatorError(409, "PLATFORM_LIMIT", `You can link up to ${EDUCATOR_PLATFORM_LIMIT} platform accounts.`);
        }
        const platformId = linked?.id ?? randomUUID();
        if (linked) {
            await client.query("UPDATE public.educator_platform_accounts SET reference=$2 WHERE id=$1", [platformId,reference]);
            await client.query(`UPDATE public.verified_educator_platforms SET canonical_url=$2,lookup_reference=$3,
                profile_metadata=$4,metadata_refresh_after=NULL WHERE platform_account_id=$1`, [platformId,proof.verified_url,proof.lookup_reference,proof.verified_profile]);
        } else {
            await client.query(`INSERT INTO public.educator_platform_accounts(id,educator_id,platform,reference,show_on_public_profile)
                VALUES ($1,$2,$3,$4, COALESCE((SELECT show_on_public_profile FROM public.educator_platform_accounts
                    WHERE id=$5 AND educator_id=$2),true))`, [platformId,id,platform,reference,target]);
            const claim = await client.query(`INSERT INTO public.verified_educator_platforms(platform_account_id,platform,external_id,canonical_url,lookup_reference,profile_metadata)
                VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [platformId,platform,proof.external_id,proof.verified_url,proof.lookup_reference,proof.verified_profile]);
            if (!claim.rowCount) throw claimConflict();
        }
        if (!adding && (!target || target === account.primary_platform_id)) {
            await client.query("UPDATE public.educator_accounts SET primary_platform_id=$2,status='active' WHERE id=$1", [id,platformId]);
        }
        if (target && target !== platformId) {
            await client.query("DELETE FROM public.educator_platform_accounts WHERE educator_id=$1 AND id=$2", [id, target]);
        } else if (!adding && !target && account.primary_platform_id !== platformId) {
            await client.query(`DELETE FROM public.educator_platform_accounts p WHERE educator_id=$1 AND p.platform <> 'x'
                AND (id=$2 OR NOT EXISTS (SELECT 1 FROM public.verified_educator_platforms WHERE platform_account_id=p.id))`,
                [id, account.primary_platform_id]);
        }
        await client.query("DELETE FROM public.educator_signup_attempts WHERE replacement_session IN (SELECT token_hash FROM public.educator_sessions WHERE educator_id=$1)", [id]);
        return { email: proof.email, adding, primary: !target || target === account.primary_platform_id };
    });
    res.clearCookie(signupCookie, cookieOptions());
    if (result.adding) notify(result.email, "Orbix educator platform linked", "A verified platform was added to your educator account.");
    else if (result.primary) notify(result.email, "Orbix educator primary platform updated", "Your verified primary platform has been updated. Review your educator account if you did not make this change.");
    else notify(result.email, "Orbix educator platform updated", "A verified platform on your educator account has been updated.");
    res.json({ success: true });
});

endpoint("get", "/visibility", async (req, res) => {
    const id = await educatorId(req);
    const { rows } = await query(`SELECT p.public_id AS "publicId", p.bio, p.visible, p.banner_id,
            v.platform_account_id AS "platformId", (v.platform_account_id IS NOT NULL) AS "showPlatform"
        FROM public.educator_public_profiles p LEFT JOIN public.educator_platform_accounts a
          ON a.id=p.public_platform_id AND a.educator_id=p.educator_id AND a.platform <> 'x'
        LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id=a.id WHERE p.educator_id = $1`, [id]);
    res.json(rows[0] ? ownerProfile(rows[0]) : { publicId: null, bio: "", visible: false, showPlatform: false, platformId: null });
});

function ownerProfile({ banner_id, ...profile }: Record<string, unknown>) {
    return { ...profile, ...(banner_id ? { bannerUrl: `/educators/visibility/banner/${banner_id}` } : {}) };
}

const bannerUnavailable = () => new EducatorError(404, "BANNER_UNAVAILABLE", "This profile banner is unavailable.");

endpoint("get", "/visibility/banner/:bannerId", async (req, res) => {
    const id = await educatorId(req);
    const { bannerId } = req.params;
    if (typeof bannerId !== "string" || !EDUCATOR_PUBLIC_ID.test(bannerId)) throw bannerUnavailable();
    const { rowCount } = await query("SELECT 1 FROM public.educator_public_profiles WHERE educator_id = $1 AND banner_id = $2", [id, bannerId]);
    if (!rowCount) throw bannerUnavailable();
    await serveProfileBanner(bannerId, res);
});

endpoint("get", "/public/:publicId/banner/:bannerId", async (req, res) => {
    const { publicId, bannerId } = req.params;
    if (typeof publicId !== "string" || !EDUCATOR_PUBLIC_ID.test(publicId)
        || typeof bannerId !== "string" || !EDUCATOR_PUBLIC_ID.test(bannerId)) throw bannerUnavailable();
    const { rowCount } = await query(`SELECT 1 FROM public.educator_public_profiles p
        JOIN public.educator_accounts e ON e.id = p.educator_id
        WHERE p.public_id = $1 AND p.banner_id = $2 AND ${PUBLIC_EDUCATOR_ELIGIBILITY}`, [publicId, bannerId]);
    if (!rowCount) throw bannerUnavailable();
    await serveProfileBanner(bannerId, res);
});

endpoint("post", "/visibility", async (req, res) => {
    const id = await educatorId(req);
    await limit(res, "profile-update", id, 25, 60);
    if (req.is("multipart/form-data")) {
        await new Promise<void>((resolve, reject) => {
            readBannerForm(req, res, error => error ? reject(error) : resolve());
        });
        try {
            req.body = JSON.parse(req.body.profile);
        } catch {
            throw new EducatorError(400, "INVALID_PROFILE", "Check your profile details and try again.");
        }
        if (!req.file) throw new EducatorError(400, "INVALID_BANNER", "Choose a banner to upload.");
    }
    const { visible, bio, showPlatform } = visibilityInput(req.body || {});
    const names = req.body?.names;
    const firstName = names === undefined ? undefined : nameField(names?.firstName, "first name", 50);
    const lastName = names === undefined ? undefined : nameField(names?.lastName, "last name", 50);
    const removeBanner = req.body.removeBanner;
    if ((removeBanner !== undefined && typeof removeBanner !== "boolean") || (removeBanner && req.file)) {
        throw new EducatorError(400, "INVALID_BANNER", "Choose whether to replace or remove your banner.");
    }
    const bannerId = req.file ? randomUUID() : null;
    const changeBanner = Boolean(bannerId || removeBanner);
    if (req.file && bannerId) {
        try {
            await uploadProfileBanner(bannerId, req.file);
        } catch (error) {
            if (error instanceof EducatorError && error.status >= 500) void deleteProfileBanner(bannerId);
            throw error;
        }
    }
    const result = await transaction(async client => {
        await lockAccount(client, id, req);
        // Older clients omit the link when hiding a profile. An explicit link can be saved in a private draft.
        const retainLink = showPlatform || (req.body.showPlatform === true && req.body.platformId != null);
        const platformId = retainLink ? req.body.platformId : null;
        if (retainLink) {
            if (typeof platformId !== "string" || !EDUCATOR_PUBLIC_ID.test(platformId)
                || !(await client.query(`SELECT 1 FROM public.educator_platform_accounts p
                    JOIN public.verified_educator_platforms v ON v.platform_account_id=p.id
                    WHERE p.educator_id=$1 AND p.id=$2 AND p.platform <> 'x'`, [id, platformId])).rowCount) {
                throw new EducatorError(409, "PLATFORM_CHANGED", "Choose a currently verified platform from your profile.");
            }
        }
        if (firstName !== undefined && lastName !== undefined) {
            await client.query("UPDATE public.educator_accounts SET first_name=$2,last_name=$3 WHERE id=$1", [id, firstName, lastName]);
        }
        const previousBanner = changeBanner
            ? (await client.query("SELECT banner_id FROM public.educator_public_profiles WHERE educator_id = $1", [id])).rows[0]?.banner_id
            : null;
        const { rows } = await client.query(`
            INSERT INTO public.educator_public_profiles (educator_id, public_id, bio, visible, published_at, public_platform_id, banner_id)
            VALUES ($1, $2, $3, $4, CASE WHEN $4 THEN now() END, $5, $6)
            ON CONFLICT (educator_id) DO UPDATE SET bio = excluded.bio, visible = excluded.visible,
                published_at = COALESCE(educator_public_profiles.published_at, excluded.published_at),
                public_platform_id = excluded.public_platform_id,
                banner_id = CASE WHEN $7 THEN excluded.banner_id ELSE educator_public_profiles.banner_id END
            RETURNING public_id AS "publicId", bio, visible, banner_id, public_platform_id AS "platformId", (public_platform_id IS NOT NULL) AS "showPlatform"`,
            [id, randomUUID(), bio, visible, platformId, bannerId, changeBanner]);
        return { profile: ownerProfile(rows[0]), previousBanner };
    }).catch(async error => {
        if (bannerId) {
            // A connection failure during COMMIT can leave a saved banner behind.
            const linked = await query("SELECT 1 FROM public.educator_public_profiles WHERE educator_id = $1 AND banner_id = $2", [id, bannerId])
                .catch(() => null);
            if (linked && !linked.rowCount) void deleteProfileBanner(bannerId);
        }
        throw error;
    });
    if (result.previousBanner) void deleteProfileBanner(result.previousBanner);
    res.json(result.profile);
});

educatorRouter.get("/public", optionalAuthenticate);
endpoint("get", "/public", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const viewer = req.user?.accountType === "personal" ? req.user.id : undefined;
    const followingOnly = req.query.following === "true";
    if (followingOnly && !viewer) throw new EducatorError(401, "PERSONAL_ACCOUNT_REQUIRED", "Sign in with a Personal account to view subscriptions.");
    res.json(await listPublicEducators(req.query.cursor, req.query.search, undefined, viewer ? { id: viewer, followingOnly } : undefined));
});

educatorRouter.get("/public/:publicId/subscription", optionalAuthenticate);
endpoint("get", "/public/:publicId/subscription", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const viewer = req.user?.accountType === "personal" ? req.user.id : null;
    res.json(await educatorSubscription(subscriptionProfileId(req.params.publicId), viewer));
});

educatorRouter.post("/public/:publicId/subscription", authenticate, requirePersonalAccount);
endpoint("post", "/public/:publicId/subscription", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const id = subscriptionProfileId(req.params.publicId);
    const viewer = req.user!.id;
    const subscribed: unknown = req.body?.subscribed;
    if (typeof subscribed !== "boolean") throw new EducatorError(400, "INVALID_SUBSCRIPTION", "Choose whether to subscribe to this educator.");
    await limit(res, "educator-subscription", viewer, 60, 60);
    res.json(await transaction(client => setEducatorSubscription(client, id, viewer, subscribed)));
});

endpoint("get", "/public/:publicId", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const profile = await findPublicEducator(req.params.publicId);
    if (!profile) throw new EducatorError(404, "PROFILE_UNAVAILABLE", "This educator profile is unavailable.");
    res.json(profile);
});

educatorRouter.get("/public/:publicId/resources", optionalAuthenticate);
endpoint("get", "/public/:publicId/resources", async (req, res) => {
    const id = req.params.publicId;
    if (typeof id !== "string" || !EDUCATOR_PUBLIC_ID.test(id)) {
        throw new EducatorError(404, "PROFILE_UNAVAILABLE", "This educator profile is unavailable.");
    }
    res.setHeader("Cache-Control", "no-store");
    const viewer = req.user?.accountType === "personal" ? req.user.id : null;
    res.json(await publicCreatorCatalogue(id, viewer));
});

educatorRouter.post("/public/:publicId/visit", optionalAuthenticate);
endpoint("post", "/public/:publicId/visit", async (req, res) => {
    const id = req.params.publicId;
    const viewer = req.user;
    const secret = process.env.JWT_SECRET;
    if (typeof id !== "string" || !EDUCATOR_PUBLIC_ID.test(id) || !viewer?.id || viewer.accountType !== "personal" || !secret) {
        res.json({ accepted: false });
        return;
    }
    await limit(res, "profile-visit", viewer.id, 60, 3600);
    const date = new Date().toISOString().slice(0, 10);
    const signature = createHmac("sha256", secret).update(`educator-visit:${id}:${viewer.id}:${date}`).digest("hex");
    if (await rateRedis.set(`educators:visit:${signature}`, "1", "EX", 86_400, "NX") === "OK") {
        await query(`
            INSERT INTO public.educator_profile_daily_visits (educator_id, visit_day, visits)
            SELECT e.id, $2::date, 1 FROM public.educator_public_profiles p
            JOIN public.educator_accounts e ON e.id = p.educator_id
            WHERE p.public_id = $1 AND ${PUBLIC_EDUCATOR_ELIGIBILITY}
            ON CONFLICT (educator_id, visit_day) DO UPDATE SET visits = educator_profile_daily_visits.visits + 1`, [id, date]);
    }
    res.json({ accepted: true });
});

endpoint("get", "/analytics", async (req, res) => {
    const id = await educatorId(req);
    const days = analyticsRange(req.query.days);
    const today = new Date().toISOString().slice(0, 10);
    const { rows } = await query(`SELECT to_char(visit_day, 'YYYY-MM-DD') AS date, visits
        FROM public.educator_profile_daily_visits WHERE educator_id = $1
            AND visit_day BETWEEN ($2::date - $3::integer + 1) AND $2::date`, [id, today, days]);
    res.json(buildAnalytics(days, today, rows));
});

const noteBody = raw({ type: "application/octet-stream", limit: NOTE_UPLOAD_MAX_BYTES, inflate: false });
const noteUploads = new Set<string>();

function reserveNoteProcessing(res: Response, owner: string) {
    if (noteUploads.size >= 4 || noteUploads.has(owner)) {
        res.setHeader("Retry-After", "5");
        throw new EducatorError(429, "NOTE_UPLOAD_BUSY", "Document processing is busy. Try again in a moment.");
    }
    noteUploads.add(owner);
}

async function requireMarketplaceViewer(req: Request, res: Response, next: NextFunction) {
    await new Promise<void>((resolve) => {
        void optionalAuthenticate(req, res, () => resolve());
    });
    const authUser = req.user as { id?: string; accountType?: string; account_type?: string } | undefined;
    const accountType = authUser?.accountType || authUser?.account_type || "personal";
    if (authUser?.id && accountType !== "club") {
        next();
        return;
    }
    try {
        await educatorId(req);
        next();
        return;
    } catch {
        // Reject unauthenticated callers and club-only sessions below.
    }
    if (authUser?.id && accountType === "club") {
        res.status(403).json({
            code: "PERSONAL_ACCOUNT_REQUIRED",
            message: "Notes Marketplace is available to Personal and Creator accounts.",
        });
        return;
    }
    res.status(401).json({
        code: "AUTHENTICATION_REQUIRED",
        message: "Sign in with a Personal or Creator account to access the Notes Marketplace.",
    });
}

educatorRouter.get("/marketplace/creators", requireMarketplaceViewer);
endpoint("get", "/marketplace/creators", async (_req, res) => {
    res.json({ creators: await listMarketplaceCreators() });
});

educatorRouter.get("/marketplace/creators/:publicId", requireMarketplaceViewer);
endpoint("get", "/marketplace/creators/:publicId", async (req, res) => {
    const viewer = req.user?.accountType === "personal" ? req.user.id : null;
    res.json(await marketplaceCreatorStorefront(String(req.params.publicId ?? ""), viewer));
});

function marketplaceFilters(req: Request) {
    const param = (key: string, max = 120) => {
        const value = req.query[key];
        return typeof value === "string" ? value.trim().replaceAll("\0", "").slice(0, max) : "";
    };
    const price = (key: string) => /^\d{1,8}$/.test(param(key)) ? Number(param(key)) : undefined;
    const minPrice = price("minPrice");
    const maxPrice = price("maxPrice");
    return {
        q: param("q"), subject: param("subject"), course: param("course"), format: param("format", 4),
        sort: param("sort", 16), facets: param("facets") === "1",
        ...(minPrice !== undefined && { minPrice }),
        ...(maxPrice !== undefined && { maxPrice }),
    };
}

educatorRouter.get("/marketplace/notes", requireMarketplaceViewer);
endpoint("get", "/marketplace/notes", async (req, res) => {
    const page = typeof req.query.page === "string" && /^\d{1,4}$/.test(req.query.page) ? Number(req.query.page) : 1;
    const viewer = req.user?.accountType === "personal" ? req.user.id : null;
    res.setHeader("Cache-Control", "private, no-store");
    res.json(await listMarketplaceNotes(Math.min(1000, Math.max(1, page)), marketplaceFilters(req), viewer));
});

educatorRouter.get("/marketplace/notes/:id", requireMarketplaceViewer);
endpoint("get", "/marketplace/notes/:id", async (req, res) => {
    const viewer = req.user?.accountType === "personal" ? req.user.id : null;
    res.json(await marketplaceNote(noteId(req.params.id), viewer));
});

educatorRouter.get("/marketplace/notes/:id/preview/:page", requireMarketplaceViewer);
endpoint("get", "/marketplace/notes/:id/preview/:page", async (req, res) => {
    const image = await notePreviewPage(noteId(req.params.id), req.params.page);
    res.setHeader("Cache-Control", "private, no-cache");
    res.type("jpeg").send(image);
});

educatorRouter.post("/marketplace/notes/:id/like", authenticate, requirePersonalAccount);
endpoint("post", "/marketplace/notes/:id/like", async (req, res) => {
    const viewer = req.user!.id;
    const id = noteId(req.params.id);
    const liked: unknown = req.body?.liked;
    if (typeof liked !== "boolean") throw new EducatorError(400, "NOTE_LIKE_INVALID", "Choose whether to like this note.");
    await limit(res, "notes-like", viewer, 40, 60);
    res.json(await transaction(client => setNoteLike(client, id, viewer, liked)));
});

endpoint("post", "/marketplace/razorpay/webhook", async (req, res) => {
    await applyNotePaymentWebhook(req.body, req.get("X-Razorpay-Signature"), req.get("X-Razorpay-Event-Id"));
    res.json({ accepted: true });
});

educatorRouter.get("/marketplace/notes/:id/checkout", optionalAuthenticate);
endpoint("get", "/marketplace/notes/:id/checkout", async (req, res) => {
    const buyer = req.user?.accountType === "personal" ? req.user.id : null;
    res.json({
        ...await noteCheckoutStatus(noteId(req.params.id), buyer),
        account: buyer ? "personal" : req.user ? "other" : "guest",
    });
});

educatorRouter.post("/marketplace/notes/:id/checkout", authenticate, requirePersonalAccount);
endpoint("post", "/marketplace/notes/:id/checkout", async (req, res) => {
    const buyer = req.user!.id;
    const id = noteId(req.params.id);
    await limit(res, "notes-checkout", buyer, 10, 60);
    res.json(await transaction(client => startNoteCheckout(client, id, buyer, req.body?.expectedPricePaise)));
});

educatorRouter.post("/marketplace/notes/:id/checkout/confirm", authenticate, requirePersonalAccount);
endpoint("post", "/marketplace/notes/:id/checkout/confirm", async (req, res) => {
    const buyer = req.user!.id;
    const id = noteId(req.params.id);
    await limit(res, "notes-checkout-confirm", buyer, 20, 60);
    const proof: unknown = req.body?.proof;
    if (proof !== undefined && (!proof || typeof proof !== "object" || Array.isArray(proof))) {
        throw new EducatorError(400, "NOTE_PAYMENT_INVALID", "The payment could not be verified.");
    }
    res.json(await confirmNotePayment(id, buyer, proof as Record<string, unknown> | undefined));
});

function sendNoteDownload(res: Response, id: string, source: Awaited<ReturnType<typeof readNoteSource>>) {
    res.setHeader("Content-Disposition", `attachment; filename="note-${id}.${source.format}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.type("application/octet-stream").send(source.bytes);
}

const noteReaderJobs = new Set<string>();

async function withPurchasedReader(req: Request, res: Response, render: (source: Awaited<ReturnType<typeof purchasedNoteSource>>) => Promise<void>) {
    const buyer = req.user!.id;
    const id = noteId(req.params.id);
    await limit(res, "notes-reader", buyer, 90, 60);
    if (noteReaderJobs.size >= 4 || noteReaderJobs.has(buyer)) {
        throw new EducatorError(429, "NOTE_READER_BUSY", "The reader is busy. Try again in a moment.");
    }
    noteReaderJobs.add(buyer);
    try {
        await render(await purchasedNoteSource(id, buyer));
    } finally {
        noteReaderJobs.delete(buyer);
    }
}

educatorRouter.get("/marketplace/notes/:id/read", authenticate, requirePersonalAccount);
endpoint("get", "/marketplace/notes/:id/read", async (req, res) => {
    await withPurchasedReader(req, res, async source => {
        const pageCount = source.pageCount ?? await readNotePageCount(source.bytes, source.format);
        res.json({ title: source.title, pageCount });
    });
});

educatorRouter.get("/marketplace/notes/:id/read/:page", authenticate, requirePersonalAccount);
endpoint("get", "/marketplace/notes/:id/read/:page", async (req, res) => {
    const rawPage = req.params.page;
    if (typeof rawPage !== "string" || !/^[1-9]\d{0,2}$/.test(rawPage) || Number(rawPage) > NOTE_UPLOAD_MAX_PAGES) {
        throw new EducatorError(404, "NOTE_PAGE_NOT_FOUND", "This document page is unavailable.");
    }
    await withPurchasedReader(req, res, async source => {
        const image = await renderPurchasedNotePage(source.bytes, source.format, Number(rawPage));
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.type("jpeg").send(image);
    });
});

educatorRouter.get("/marketplace/folders", requireMarketplaceViewer);
endpoint("get", "/marketplace/folders", async (req, res) => {
    res.json({ folders: await listMarketplaceFolders(marketplaceFilters(req)) });
});

educatorRouter.get("/marketplace/library", authenticate, requirePersonalAccount);
endpoint("get", "/marketplace/library", async (req, res) => {
    res.json({ folders: await listBuyerNotesLibrary(req.user!.id) });
});

educatorRouter.get("/marketplace/folders/:id/checkout", optionalAuthenticate);
endpoint("get", "/marketplace/folders/:id/checkout", async (req, res) => {
    const buyer = req.user?.accountType === "personal" ? req.user.id : null;
    res.json({
        ...await folderCheckoutStatus(noteId(req.params.id), buyer),
        account: buyer ? "personal" : req.user ? "other" : "guest",
    });
});

educatorRouter.post("/marketplace/folders/:id/checkout", authenticate, requirePersonalAccount);
endpoint("post", "/marketplace/folders/:id/checkout", async (req, res) => {
    await limit(res, "note-checkout", req.user!.id, 20, 60);
    const result = await transaction(client => startFolderCheckout(client, noteId(req.params.id), req.user!.id,
        req.body?.expectedPricePaise, req.body?.expectedNoteIds, req.body?.expectedOwnedNoteCount));
    res.json(result);
});

educatorRouter.post("/marketplace/folders/:id/checkout/confirm", authenticate, requirePersonalAccount);
endpoint("post", "/marketplace/folders/:id/checkout/confirm", async (req, res) => {
    await limit(res, "note-checkout", req.user!.id, 20, 60);
    res.json(await confirmFolderPayment(req.user!.id, { ...(req.body ?? {}), folderId: req.params.id }));
});

educatorRouter.get("/marketplace/folders/:id", requireMarketplaceViewer);
endpoint("get", "/marketplace/folders/:id", async (req, res) => {
    const viewer = req.user?.accountType === "personal" ? req.user.id : null;
    res.json(await publicNoteFolder(noteId(req.params.id), viewer));
});

educatorRouter.post("/marketplace/folders/:id/like", authenticate, requirePersonalAccount);
endpoint("post", "/marketplace/folders/:id/like", async (req, res) => {
    const buyer = req.user!.id;
    const liked: unknown = req.body?.liked;
    if (typeof liked !== "boolean") throw new EducatorError(400, "NOTE_FOLDER_LIKE", "Choose whether to like the folder.");
    await limit(res, "note-folder-like", buyer, 40, 60);
    res.json(await transaction(client => setNoteFolderLike(client, noteId(req.params.id), buyer, liked)));
});

educatorRouter.post("/marketplace/folders/:id/share", requireMarketplaceViewer);
endpoint("post", "/marketplace/folders/:id/share", async (req, res) => {
    await limit(res, "note-folder-share", req.ip ?? "unknown", 20, 60);
    res.json(await transaction(client => recordNoteFolderShare(client, noteId(req.params.id), noteId(req.body?.requestId))));
});

async function noteCatalogueSnapshot(owner: string) {
    const [notes, catalogue, folders] = await Promise.all([listNotes(owner), readNoteCatalogue(owner), listNoteFolders(owner)]);
    return { notes, catalogue, folders, checkoutEnabled: Boolean(razorpayConfig()) };
}

endpoint("post", "/workspace/notes/folders", async (req, res) => {
    const owner = await educatorId(req);
    await limit(res, "note-folder-settings", owner, 30, 60);
    const folder = await transaction(async client => {
        await lockNoteOwner(client, owner, tokenHash(req)!);
        return createNoteFolder(client, owner, req.body ?? {});
    });
    res.status(201).json({ folder, ...(await noteCatalogueSnapshot(owner)) });
});

endpoint("get", "/workspace/notes/folders/:id", async (req, res) => {
    const owner = await educatorId(req);
    res.json({ folder: await readFolderDetails(owner, noteId(req.params.id)) });
});

endpoint("post", "/workspace/notes/folders/:id/details", async (req, res) => {
    const owner = await educatorId(req);
    const id = noteId(req.params.id);
    const revision = noteRevision(req.body?.revision);
    await limit(res, "note-folder-settings", owner, 30, 60);
    const folder = await transaction(async client => {
        await lockNoteOwner(client, owner, tokenHash(req)!);
        return updateNoteFolderDetails(client, owner, id, revision, req.body ?? {});
    });
    res.json({ folder, ...(await noteCatalogueSnapshot(owner)) });
});

endpoint("post", "/workspace/notes/folders/:id/status", async (req, res) => {
    const owner = await educatorId(req);
    const id = noteId(req.params.id);
    const revision = noteRevision(req.body?.revision);
    await limit(res, "note-folder-settings", owner, 30, 60);
    if (req.body?.action === "discard") {
        await confirmPassword(req, res, owner);
    }
    const result = await transaction(async client => {
        await lockNoteOwner(client, owner, tokenHash(req)!);
        return changeNoteFolderStatus(client, owner, id, revision, req.body?.action, req.body?.rights);
    });
    res.json({ ...result, ...(await noteCatalogueSnapshot(owner)) });
});

endpoint("post", "/workspace/notes/folders/:id", async (req, res) => {
    const owner = await educatorId(req);
    const id = noteId(req.params.id);
    await limit(res, "note-folder-settings", owner, 30, 60);
    if (req.body?.action === "delete") {
        await confirmPassword(req, res, owner);
    }
    await transaction(async client => {
        await lockNoteOwner(client, owner, tokenHash(req)!);
        if (req.body?.action === "delete") {
            return deleteNoteFolder(client, owner, id);
        }
        return changeNoteFolder(client, owner, id, req.body ?? {});
    });
    res.json(await noteCatalogueSnapshot(owner));
});

endpoint("get", "/workspace/notes/:id/preview/:page", async (req, res) => {
    const owner = await educatorId(req);
    const image = await notePreviewPage(noteId(req.params.id), req.params.page, owner);
    res.type("jpeg").send(image);
});

endpoint("post", "/workspace/notes/:id/preview", async (req, res) => {
    const owner = await educatorId(req);
    const id = noteId(req.params.id);
    await limit(res, "notes-preview", owner, 8, 60);
    const listing = await readNote(owner, id);
    if (listing.format !== "pdf") throw new EducatorError(400, "NOTE_PREVIEW_FORMAT", "Only PDFs have page previews.");
    if (listing.previewPageCount > 0) {
        res.json({ note: listing });
        return;
    }

    reserveNoteProcessing(res, owner);
    try {
        const source = await readNoteSource(owner, id);
        await checkSourceUpload(owner, id, listing.revision);
        const pages = await renderNotePreview(source.bytes);
        const note = await transaction(async client => {
            await lockNoteOwner(client, owner, tokenHash(req)!);
            return restoreMissingNotePreview(client, owner, id, listing.revision, pages);
        });
        res.json({ note });
    } finally {
        noteUploads.delete(owner);
    }
});

endpoint("get", "/workspace/notes", async (req, res) => {
    const owner = await educatorId(req);
    res.json(await noteCatalogueSnapshot(owner));
});

endpoint("get", "/workspace/notes/:id", async (req, res) => {
    const owner = await educatorId(req);
    await limit(res, "notes-read", owner, 120, 60);
    res.json({ note: await readNote(owner, noteId(req.params.id)) });
});

endpoint("post", "/workspace/notes/catalogue", async (req, res) => {
    const owner = await educatorId(req);
    await limit(res, "notes-catalogue", owner, 30, 60);
    const catalogue = await transaction(async client => {
        await lockNoteOwner(client, owner, tokenHash(req)!);
        return saveNoteCatalogue(client, owner, req.body?.sort, req.body?.folderOrder);
    });
    res.json({ catalogue });
});

endpoint("post", "/workspace/notes", async (req, res) => {
    const owner = await educatorId(req);
    await limit(res, "notes-create", owner, 20, 60);
    const id = noteId(req.body?.id);
    const details = readNoteDetails(req.body);
    const note = await transaction(async client => {
        await lockNoteOwner(client, owner, tokenHash(req)!);
        return createNote(client, owner, id, details);
    });
    res.json({ note, folders: await listNoteFolders(owner) });
});

endpoint("post", "/workspace/notes/:id/details", async (req, res) => {
    const owner = await educatorId(req);
    await limit(res, "notes-write", owner, 40, 60);
    const id = noteId(req.params.id);
    const revision = noteRevision(req.body?.revision);
    const details = readNoteDetails(req.body);
    const note = await transaction(async client => {
        await lockNoteOwner(client, owner, tokenHash(req)!);
        return updateNote(client, owner, id, revision, details);
    });
    res.json({ note, folders: await listNoteFolders(owner) });
});

endpoint("post", "/workspace/notes/:id/status", async (req, res) => {
    const owner = await educatorId(req);
    await limit(res, "notes-write", owner, 40, 60);
    const id = noteId(req.params.id);
    const revision = noteRevision(req.body?.revision);
    if (req.body?.action === "discard") {
        await confirmPassword(req, res, owner);
    }
    const note = await transaction(async client => {
        await lockNoteOwner(client, owner, tokenHash(req)!);
        return changeNoteStatus(client, owner, id, revision, req.body?.action, req.body?.rights);
    });
    res.json({ note });
});

endpoint("get", "/workspace/notes/:id/source", async (req, res) => {
    const owner = await educatorId(req);
    await limit(res, "notes-download", owner, 20, 60);
    const id = noteId(req.params.id);
    sendNoteDownload(res, id, await readNoteSource(owner, id));
});

endpoint("post", "/workspace/notes/:id/source", async (req, res) => {
    const owner = await educatorId(req);
    const id = noteId(req.params.id);
    const format = noteFormat(req.get("X-Orbix-Note-Format"));
    const revisionHeader = req.get("X-Orbix-Note-Revision") ?? "";
    const revision = noteRevision(/^\d{1,10}$/.test(revisionHeader) ? Number(revisionHeader) : null);
    await limit(res, "notes-upload", owner, 8, 60);

    // Authenticate before accepting a body, and bound buffered files per API process.
    await checkSourceUpload(owner, id, revision);
    reserveNoteProcessing(res, owner);
    try {
        const deadline = setTimeout(() => req.destroy(), 120_000);
        try {
            await new Promise<void>((resolve, reject) => noteBody(req, res, error => {
                if (!error) return resolve();
                reject(error.status === 413
                    ? new EducatorError(413, "NOTE_SIZE", noteUploadSizeMessage)
                    : new EducatorError(400, "NOTE_UPLOAD_INVALID", "The file upload could not be read. Try again."));
            }));
        } finally {
            clearTimeout(deadline);
        }
        const source = validateNoteSource(req.body, format);
        await scanNoteSource(source);
        const { pages, pageCount } = await prepareNoteUpload(source, format);
        const note = await transaction(async client => {
            await lockNoteOwner(client, owner, tokenHash(req)!);
            return storeNoteSource(client, owner, id, revision, source, format, pages, pageCount);
        });
        res.json({ note });
    } finally {
        noteUploads.delete(owner);
    }
});
