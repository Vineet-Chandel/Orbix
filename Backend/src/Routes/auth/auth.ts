import express, { type Request, type Response } from 'express';
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import validator from "../../utils/validation.js";
import SignupValidator, { ValidationError } from '../../validators/SignupValidator.js';
import { checkHandleAvailabilityAcrossPlatform } from '../../validators/usernamePolicy.js';
import { query } from "../../database/client.js"
import SigninValidator from '../../validators/SigninValidator.js';
import { failsOccursSignin, failsOccursSignup, resetSigninFailures, getFailures } from '../../redis/rate-limiters/rate-limiters-auth.js';
import { deleteUserDetailsCache, userDetailsCache } from '../../redis/cache/cache-auth.js';
import redis from '../../redis/client.js';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { handleSavePortals, handleGetSavedPortals } from '../portals/portals.js';
import { handleGetMyProfile, parseLinks } from '../profile/profile.js';
import { EmailVerificationService } from '../../services/email/emailVerificationService.js';
import { OnboardingEmailService } from '../../services/email/onboardingEmailService.js';
import { TwoFactorAuthService } from '../../services/auth/twoFactorAuthService.js';
import { enrichUserWithClubData } from '../../services/club/clubEnrichmentService.js';
import { recordAnalyticsEvent } from '../../services/adminAnalytics/analyticsEventService.js';
import {
    createSession,
    revokeSession,
    verifyActiveSessionOwner,
    throttleTouchSession,
    recordSecurityEvent,
} from '../../services/session/sessionService.js';
import { time } from 'node:console';
const authRouter = express.Router();

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    console.error("FATAL: JWT_SECRET is not configured");
    process.exit(1);
}



const isProduction = process.env.NODE_ENV === "production";
const ACCESS_TOKEN_EXPIRY_MS = 8 * 60 * 60 * 1000; // 8 hours
const REFRESH_TOKEN_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const getAuthCookieOptions = () => ({
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: isProduction,
});

authRouter.post('/signup/send-email-otp', async (req: Request, res: Response) => {
    try {
        const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const userAgent = (req.headers["user-agent"] as string) || "unknown";

        const attempts = await failsOccursSignup({ ip });
        if (attempts > 10) {
            return res.status(429).json({
                success: false,
                message: "Too many verification requests. Please try again later."
            });
        }

        const rawEmail = req.body?.email || req.body?.gmail;
        if (!rawEmail || typeof rawEmail !== "string") {
            return res.status(400).json({
                success: false,
                message: "A valid email address is required."
            });
        }

        const normalizedEmail = rawEmail.trim().toLowerCase();
        if (!validator.isEmail(normalizedEmail)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid email address."
            });
        }

        // 1. Pre-check: Is email already registered?
        const existingEmailResult = await query(
            `SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1;`,
            [normalizedEmail]
        );
        if (existingEmailResult.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: "An account with this email address already exists. Please sign in instead."
            });
        }

        // 2. Pre-check: If username provided, is it taken or reserved?
        const rawUsername = req.body?.username;
        if (rawUsername && typeof rawUsername === "string") {
            const normalizedUsername = rawUsername.trim().toLowerCase();
            const handleCheck = await checkHandleAvailabilityAcrossPlatform(normalizedUsername, { entityType: "user" });
            if (!handleCheck.available) {
                return res.status(409).json({
                    success: false,
                    message: handleCheck.reason || "This username is not available. Please choose a different username."
                });
            }
        }

        // 2b. Pre-check: If phone number provided, is it taken by another personal account?
        const rawPhone = req.body?.phone;
        if (rawPhone && typeof rawPhone === "string" && rawPhone.trim()) {
            const normalizedPhone = rawPhone.trim();
            const existingPhoneResult = await query(
                `SELECT id FROM users WHERE LOWER(TRIM(phone)) = LOWER(TRIM($1)) AND COALESCE(account_type, 'personal') != 'club' LIMIT 1;`,
                [normalizedPhone]
            );
            if (existingPhoneResult.rows.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "This mobile phone number is already registered to another Orbix account."
                });
            }
        }

        // 3. Determine recipient display name for email
        const firstName = req.body?.firstName ? String(req.body.firstName).trim() : "";
        const lastName = req.body?.lastName ? String(req.body.lastName).trim() : "";
        const displayName = [firstName, lastName].filter(Boolean).join(" ") || (rawUsername ? String(rawUsername).trim() : "Developer");

        // 4. Send Pre-Registration OTP via Resend
        const result = await EmailVerificationService.sendPreRegistrationOtp({
            email: normalizedEmail,
            name: displayName,
            ipAddress: ip,
            userAgent,
        });

        return res.status(200).json(result);
    } catch (err: any) {
        const statusCode = err.statusCode || 500;
        return res.status(statusCode).json({
            success: false,
            message: err.message || "Failed to send email verification code",
            cooldownRemainingSeconds: err.cooldownRemainingSeconds || 0,
        });
    }
});

authRouter.post('/signup/verify-email-otp', async (req: Request, res: Response) => {
    try {
        const rawEmail = req.body?.email || req.body?.gmail;
        const otp = req.body?.otp;

        if (!rawEmail || typeof rawEmail !== "string") {
            return res.status(400).json({
                success: false,
                message: "Email is required."
            });
        }

        if (!otp || typeof otp !== "string") {
            return res.status(400).json({
                success: false,
                message: "6-digit verification code is required."
            });
        }

        const normalizedEmail = rawEmail.trim().toLowerCase();
        const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";

        const result = await EmailVerificationService.verifyPreRegistrationOtp({
            email: normalizedEmail,
            otp: otp.trim(),
            ipAddress: ip,
        });

        return res.status(200).json(result);
    } catch (err: any) {
        const statusCode = err.statusCode || 400;
        return res.status(statusCode).json({
            success: false,
            message: err.message || "Email verification failed",
        });
    }
});

authRouter.post('/signup', async (req: Request, res: Response) => {
    try {
        // Rate Limiting
        const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const attempts = await failsOccursSignup({ ip });
        if (attempts > 5) {
            return res.status(429).json({ success: false, message: "Too many signup attempts. Please try again later." });
        }

        // Validate Data
        const validatedData = SignupValidator(req.body);

        // Enforce Email OTP Verification Requirement
        const verificationToken = req.body?.verificationToken;
        const directOtp = req.body?.otp;

        let emailVerified = false;

        if (verificationToken && typeof verificationToken === "string") {
            const isValidToken = EmailVerificationService.verifyVerificationToken(
                verificationToken,
                validatedData.gmail
            );
            if (!isValidToken) {
                return res.status(400).json({
                    success: false,
                    message: "Email verification proof is invalid or has expired. Please verify your email again."
                });
            }
            emailVerified = true;
        } else if (directOtp && typeof directOtp === "string") {
            // Direct atomic verification support
            const otpResult = await EmailVerificationService.verifyPreRegistrationOtp({
                email: validatedData.gmail,
                otp: directOtp.trim(),
                ipAddress: ip,
            });
            if (!otpResult || !otpResult.success) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid or expired verification code."
                });
            }
            emailVerified = true;
        } else {
            return res.status(400).json({
                success: false,
                message: "Email verification is required before creating an account. Please verify your email via the OTP sent to your inbox."
            });
        }

        if (!emailVerified) {
            return res.status(400).json({
                success: false,
                message: "Email verification could not be confirmed. Please request a new code."
            });
        }

        // Authoritative handle check: enforce immunity for demo profile/club & check collisions
        const handleAvailability = await checkHandleAvailabilityAcrossPlatform(validatedData.username, { entityType: "user" });
        if (!handleAvailability.available) {
            return res.status(409).json({
                success: false,
                message: handleAvailability.reason || "This username is not available. Please choose a different username."
            });
        }

        // Hash Password AFTER validation
        const hashedPassword = await bcrypt.hash(validatedData.password, 10);

        // Resolve authoritative college name from verified institutions directory
        const instCheck = await query(
            `SELECT id, official_name FROM institutions WHERE id = $1 AND verification_status = 'verified' AND is_active = true LIMIT 1;`,
            [validatedData.collegeId]
        );
        if (instCheck.rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Selected institution is not verified or not active"
            });
        }
        const resolvedCollegeName = instCheck.rows[0].official_name;

        // 1. Insert into Database FIRST with default avatar, verified email and verified coder flag
        const defaultAvatarUrl = "https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png";
        const result = await query(
            `
                INSERT INTO users (
                    username,
                    firstname,
                    middlename,
                    lastname,
                    email,
                    password,
                    termsaccepted,
                    terms_version,
                    terms_accepted_at,
                    privacy_policy_accepted,
                    privacy_policy_version,
                    privacy_policy_accepted_at,
                    is_age_18_confirmed,
                    age_confirmed_at,
                    avatar_url,
                    account_type,
                    is_email_verified,
                    email_verified_at,
                    is_verified_coder,
                    college_id,
                    college,
                    college_updated_at
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,'v1.0',CURRENT_TIMESTAMP,true,'v1.0',CURRENT_TIMESTAMP,true,CURRENT_TIMESTAMP,$8,'personal',true,CURRENT_TIMESTAMP,true,$9,$10,$11)
                RETURNING id, username, email AS gmail, firstname AS "firstName", lastname AS "lastName", avatar_url AS "avatarUrl", photo_url AS "photoUrl", is_email_verified AS "isEmailVerified", is_verified_coder AS "isVerifiedCoder", college_id AS "collegeId", college`,
            [
                validatedData.username,
                validatedData.firstName,
                validatedData.middleName || null,
                validatedData.lastName,
                validatedData.gmail,
                hashedPassword,
                validatedData.termsAccepted,
                defaultAvatarUrl,
                validatedData.collegeId || null,
                resolvedCollegeName,
                validatedData.collegeId ? new Date() : null
            ]
        );

        const createdUser = result.rows[0];
        const userId = createdUser?.id || `usr-${Date.now()}`;

        // Audit Trail: Append-only legal consent records
        const userAgentHeader = (req.headers["user-agent"] as string) || "Unknown User-Agent";
        try {
            await query(
                `INSERT INTO user_legal_consents (user_id, document_type, document_version, action, ip_address, user_agent, metadata)
                 VALUES
                 ($1, 'terms_and_conditions', 'v1.0', 'accepted', $2, $3, $4),
                 ($1, 'privacy_policy', 'v1.0', 'accepted', $2, $3, $4),
                 ($1, 'age_confirmation', 'v1.0', 'accepted', $2, $3, $4);`,
                [
                    userId,
                    ip,
                    userAgentHeader,
                    JSON.stringify({ registrationType: "personal", agreedAt: new Date().toISOString() })
                ]
            );
        } catch (consentErr) {
            console.error("Failed to log user legal consents:", consentErr);
        }

        // Ensure leaderboard entry verification status and college affiliation are synchronized
        try {
            await query(
                `UPDATE leaderboard_entries 
                 SET is_verified = true, 
                     college_id = COALESCE($2, college_id), 
                     college = COALESCE($3, college) 
                 WHERE user_id = $1;`,
                [userId, validatedData.collegeId || null, resolvedCollegeName]
            );
        } catch {
            // Non-blocking if user doesn't have leaderboard row yet
        }

        // Create canonical persistent session record on genuine signup authentication
        const sessionResult = await createSession({
            userId,
            req,
            loginMethod: "password",
            isMfa: false,
        });
        const sessionId = sessionResult.sessionId;

        // 2. Generate Access Token & Refresh Token
        const token = jwt.sign(
            {
                sub: userId,
                gmail: validatedData.gmail,
                username: validatedData.username,
                sid: sessionId,
                accountType: "personal",
            },
            JWT_SECRET,
            {
                expiresIn: "8h",
                issuer: "orbix",
                audience: "orbix-users"
            }
        );

        const refreshToken = jwt.sign(
            {
                sub: userId,
                gmail: validatedData.gmail,
                username: validatedData.username,
                sid: sessionId,
                accountType: "personal",
                type: "refresh"
            },
            JWT_SECRET,
            {
                expiresIn: "7d",
                issuer: "orbix",
                audience: "orbix-users"
            }
        );

        // 3. Set Cookies with explicit root path
        res.cookie("token", token, {
            ...getAuthCookieOptions(),
            maxAge: ACCESS_TOKEN_EXPIRY_MS
        });

        res.cookie("refreshToken", refreshToken, {
            ...getAuthCookieOptions(),
            maxAge: REFRESH_TOKEN_EXPIRY_MS
        });


        await userDetailsCache({
            id: userId,
            firstName: validatedData.firstName,
            middleName: validatedData.middleName,
            lastName: validatedData.lastName,
            gmail: validatedData.gmail,
            username: validatedData.username,
            termsAccepted: validatedData.termsAccepted,
            accountType: "personal"
        });

        // Send founder welcome gesture email asynchronously
        OnboardingEmailService.sendPersonalWelcomeEmailAsync({
            to: validatedData.gmail,
            firstName: validatedData.firstName,
            username: validatedData.username,
            userId,
        });

        // 4. Return Success
        void recordAnalyticsEvent({
            eventName: "auth.user.signup",
            subtitle: `Personal · @${validatedData.username}`,
            actorType: "personal",
            actorRef: `usr:${String(userId).slice(0, 8)}`,
            metadata: { accountType: "personal", authProvider: "local" },
        });
        return res.status(201).json({
            success: true,
            message: 'Account registered and email verified successfully!',
            token,
            user: {
                id: userId,
                username: validatedData.username,
                firstName: validatedData.firstName,
                middleName: validatedData.middleName,
                lastName: validatedData.lastName,
                gmail: validatedData.gmail,
                avatarUrl: defaultAvatarUrl,
                photoUrl: null,
                accountType: "personal",
                isEmailVerified: true,
                isVerifiedCoder: true,
                isVerified: true,
                collegeId: validatedData.collegeId || null,
                college: resolvedCollegeName,
            }
        });

    } catch (err: any) {
        // Handle Validation Errors cleanly
        if (err instanceof ValidationError) {
            return res.status(400).json({
                success: false,
                message: err.message
            });
        }

        // Handle Postgres Unique Constraint Violation
        if (err.code === '23505') {
            return res.status(409).json({
                success: false,
                message: 'Username or email already exists!'
            });
        }

        // Log actual error on server, but DO NOT leak to client
        console.error("Signup Internal Error:", err);
        return res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
});

authRouter.post('/signin', async (req: Request, res: Response) => {
    try {
        const validatedData = SigninValidator(req.body);

        // Rate Limiting
        const failures = await getFailures({
            email: validatedData.gmail,
            ip: req.ip || "unknown",
        });

        if (failures >= 10) {
            return res.status(429).json({
                success: false,
                message: "Too many failed attempts. Please try again later."
            });
        }

        // Context-aware Account Type resolution (seamless personal vs club login)
        const requestedAccountType =
            validatedData.accountType ||
            req.body?.accountType ||
            req.body?.loginMode ||
            req.body?.expectedAccountType;
        const effectiveAccountType = requestedAccountType === "club" ? "club" : "personal";

        let Result: any = { rows: [] };

        if (effectiveAccountType === "club") {
            // 1. Club Portal Authentication:
            // First check if input matches a club user directly by username or internal club email
            Result = await query(
                `SELECT
                    id,
                    firstname AS "firstName",
                    middlename AS "middleName",
                    lastname AS "lastName",
                    email AS gmail,
                    username,
                    password AS password_hash,
                    termsaccepted AS "termsAccepted",
                    account_type AS "accountType",
                    headline,
                    bio,
                    avatar_url AS "avatarUrl",
                    photo_url AS "photoUrl",
                    previous_photo_url AS "previousPhotoUrl",
                    (previous_photo_url IS NOT NULL) AS "hasPreviousPhoto",
                    cover_image_url AS "coverImageUrl",
                    website,
                    linkedin,
                    github,
                    custom_link AS "customLink",
                    location,
                    skills,
                    links,
                    is_open_to_work AS "isOpenToWork",
                    is_hireable AS "isHireable",
                    is_public AS "isPublic",
                    COALESCE(is_email_verified, false) AS "isEmailVerified",
                    email_verified_at AS "emailVerifiedAt",
                    (COALESCE(is_email_verified, false) = true) AS "isVerifiedCoder",
                    (COALESCE(is_email_verified, false) = true) AS "isVerified",
                    COALESCE(is_two_factor_enabled, false) AS "isTwoFactorEnabled",
                    two_factor_enabled_at AS "twoFactorEnabledAt",
                    created_at AS "createdAt"
                FROM users
                WHERE (LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1))
                  AND account_type = 'club'
                LIMIT 1;`,
                [validatedData.gmail]
            );

            // 2. If not matched on users as a club account, resolve via verified_clubs or club_verification_requests
            if (Result.rows.length === 0) {
                const clubLookup = await query(
                    `SELECT auth_user_id FROM verified_clubs 
                     WHERE LOWER(slug) = LOWER($1) 
                        OR LOWER(public_email) = LOWER($1)
                        OR LOWER(name) = LOWER($1)
                        OR LOWER(REPLACE(slug, '-', '')) = LOWER(REPLACE($1, '-', ''))
                        OR LOWER(REPLACE(name, ' ', '')) = LOWER(REPLACE($1, ' ', ''))
                     LIMIT 1;`,
                    [validatedData.gmail]
                );
                let targetUserId: string | null = clubLookup.rows[0]?.auth_user_id || null;

                if (!targetUserId) {
                    const reqLookup = await query(
                        `SELECT auth_user_id FROM club_verification_requests 
                         WHERE LOWER(contact_email) = LOWER($1) 
                            OR LOWER(college_official_email) = LOWER($1)
                            OR LOWER(club_name) = LOWER($1)
                            OR LOWER(REPLACE(club_name, ' ', '')) = LOWER(REPLACE($1, ' ', ''))
                         LIMIT 1;`,
                        [validatedData.gmail]
                    );
                    targetUserId = reqLookup.rows[0]?.auth_user_id || null;
                }

                if (targetUserId) {
                    Result = await query(
                        `SELECT
                            id,
                            firstname AS "firstName",
                            middlename AS "middleName",
                            lastname AS "lastName",
                            email AS gmail,
                            username,
                            password AS password_hash,
                            termsaccepted AS "termsAccepted",
                            account_type AS "accountType",
                            headline,
                            bio,
                            avatar_url AS "avatarUrl",
                            photo_url AS "photoUrl",
                            previous_photo_url AS "previousPhotoUrl",
                            (previous_photo_url IS NOT NULL) AS "hasPreviousPhoto",
                            cover_image_url AS "coverImageUrl",
                            website,
                            linkedin,
                            github,
                            custom_link AS "customLink",
                            location,
                            skills,
                            links,
                            is_open_to_work AS "isOpenToWork",
                            is_hireable AS "isHireable",
                            is_public AS "isPublic",
                            COALESCE(is_email_verified, false) AS "isEmailVerified",
                            email_verified_at AS "emailVerifiedAt",
                            (COALESCE(is_email_verified, false) = true) AS "isVerifiedCoder",
                            (COALESCE(is_email_verified, false) = true) AS "isVerified",
                            COALESCE(is_two_factor_enabled, false) AS "isTwoFactorEnabled",
                            two_factor_enabled_at AS "twoFactorEnabledAt",
                            created_at AS "createdAt"
                        FROM users
                        WHERE id = $1
                          AND account_type = 'club'
                        LIMIT 1;`,
                        [targetUserId]
                    );
                }
            }
        } else {
            // Personal Account Authentication:
            Result = await query(
                `SELECT
                    id,
                    firstname AS "firstName",
                    middlename AS "middleName",
                    lastname AS "lastName",
                    email AS gmail,
                    username,
                    password AS password_hash,
                    termsaccepted AS "termsAccepted",
                    account_type AS "accountType",
                    headline,
                    bio,
                    avatar_url AS "avatarUrl",
                    photo_url AS "photoUrl",
                    previous_photo_url AS "previousPhotoUrl",
                    (previous_photo_url IS NOT NULL) AS "hasPreviousPhoto",
                    cover_image_url AS "coverImageUrl",
                    website,
                    linkedin,
                    github,
                    custom_link AS "customLink",
                    location,
                    skills,
                    links,
                    is_open_to_work AS "isOpenToWork",
                    is_hireable AS "isHireable",
                    is_public AS "isPublic",
                    COALESCE(is_email_verified, false) AS "isEmailVerified",
                    email_verified_at AS "emailVerifiedAt",
                    (COALESCE(is_email_verified, false) = true) AS "isVerifiedCoder",
                    (COALESCE(is_email_verified, false) = true) AS "isVerified",
                    COALESCE(is_two_factor_enabled, false) AS "isTwoFactorEnabled",
                    two_factor_enabled_at AS "twoFactorEnabledAt",
                    created_at AS "createdAt"
                FROM users
                WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1)
                LIMIT 1;`,
                [validatedData.gmail]
            );

            // If an account is found but its account_type is 'club', notify user to use club portal
            if (Result.rows[0]?.accountType === "club") {
                return res.status(403).json({
                    success: false,
                    code: "ACCOUNT_TYPE_MISMATCH",
                    message: "This is a Club account. Please use the Club Portal to sign in.",
                });
            }
        }

        const user = Result.rows[0];

        if (user && effectiveAccountType === "club" && user.accountType !== "club") {
            return res.status(403).json({
                success: false,
                code: "ACCOUNT_TYPE_MISMATCH",
                message: "Please sign in with your dedicated Club Portal credentials.",
            });
        }

        if (!user || !user.password_hash) {
            await bcrypt.compare("dummy", "$2b$10$XN4E5x6gT3x7l3eUaR9UOuQYx8wO1bU1Jv3bT6D2p7t3Z6U1q9F4W");
            await failsOccursSignin({ email: validatedData.gmail, ip: req.ip || "unknown" });
            void recordAnalyticsEvent({
                eventName: "auth.user.signin_failed",
                subtitle: `${effectiveAccountType} · account_not_found`,
                actorType: effectiveAccountType === "club" ? "club" : "personal",
                metadata: { accountType: effectiveAccountType, reason: "invalid_credentials", loginMethod: "password" },
            });
            return res.status(401).json({
                success: false,
                message: "Invalid Credentials"
            });
        }

        // Password verification against real database hash
        const isPasswordValid = await bcrypt.compare(validatedData.password, user.password_hash);

        if (!isPasswordValid) {
            await failsOccursSignin({ email: validatedData.gmail, ip: req.ip || "unknown" });
            void recordAnalyticsEvent({
                eventName: "auth.user.signin_failed",
                subtitle: `${effectiveAccountType} · password_mismatch`,
                actorType: effectiveAccountType === "club" ? "club" : "personal",
                actorRef: `usr:${String(user.id).slice(0, 8)}`,
                metadata: { accountType: effectiveAccountType, reason: "invalid_password", loginMethod: "password" },
            });
            return res.status(401).json({
                success: false,
                message: "Invalid Credentials"
            });
        }

        // Intercept login if Two-Factor Authentication is enabled on this account
        if (user.isTwoFactorEnabled) {
            const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
            const userAgent = (req.headers["user-agent"] as string) || "unknown";

            const twoFactorResult = await TwoFactorAuthService.initiateLogin2FA({
                userId: user.id,
                email: user.gmail,
                username: user.username,
                name: `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.username,
                ipAddress: clientIp,
                userAgent,
            });

            return res.status(200).json({
                success: true,
                requires2FA: true,
                accountType: effectiveAccountType,
                twoFactorChallengeToken: twoFactorResult.challengeToken,
                maskedEmail: twoFactorResult.maskedEmail,
                cooldownSeconds: twoFactorResult.cooldownSeconds,
                message: twoFactorResult.message,
            });
        }

        // Create canonical persistent session record on genuine authentication
        const sessionResult = await createSession({
            userId: user.id,
            req,
            loginMethod: "password",
            isMfa: false,
        });
        const sessionId = sessionResult.sessionId;

        // Generate Access Token & Refresh Token with context-aware accountType & session ID
        const token = jwt.sign(
            {
                sub: user.id,
                gmail: user.gmail,
                username: user.username,
                sid: sessionId,
                accountType: effectiveAccountType,
            },
            JWT_SECRET,
            {
                expiresIn: "8h",
                issuer: "orbix",
                audience: "orbix-users"
            }
        );

        const refreshToken = jwt.sign(
            {
                sub: user.id,
                gmail: user.gmail,
                username: user.username,
                sid: sessionId,
                accountType: effectiveAccountType,
                type: "refresh"
            },
            JWT_SECRET,
            {
                expiresIn: "7d",
                issuer: "orbix",
                audience: "orbix-users"
            }
        );

        // Set Cookies with explicit root path
        res.cookie("token", token, {
            ...getAuthCookieOptions(),
            maxAge: ACCESS_TOKEN_EXPIRY_MS
        });

        res.cookie("refreshToken", refreshToken, {
            ...getAuthCookieOptions(),
            maxAge: REFRESH_TOKEN_EXPIRY_MS
        });

        // Strip password_hash before returning user
        const { password_hash: _passwordHash, ...safeUser }: any = user;
        safeUser.accountType = effectiveAccountType;
        safeUser.links = parseLinks(safeUser.links, safeUser);
        safeUser.skills = Array.isArray(safeUser.skills) ? safeUser.skills : [];

        // Fetch user's connected platforms from database
        const linksResult = await query(
            `SELECT
                id,
                portal,
                portal_username AS "portalUsername",
                link,
                raw_input AS "rawInput",
                verified,
                display_name AS "displayName",
                avatar_url AS "avatarUrl",
                stats,
                is_public AS "isPublic",
                last_sync_status AS "lastSyncStatus",
                last_sync_at AS "lastSyncAt"
            FROM user_links
            WHERE username = $1 OR username = $2
            ORDER BY created_at ASC;`,
            [user.username, user.gmail]
        );
        safeUser.platforms = linksResult.rows || [];

        // Enrich club status & verified club details ONLY for club portal accounts
        if (effectiveAccountType === "club") {
            await enrichUserWithClubData(safeUser, user.id);
        } else {
            safeUser.verifiedClub = null;
            safeUser.clubStatus = "none";
            safeUser.clubName = null;
            safeUser.clubId = null;
            safeUser.application = null;
        }

        await resetSigninFailures({ email: validatedData.gmail, ip: req.ip || "unknown" });

        void userDetailsCache({
            id: user.id,
            firstName: user.firstName,
            middleName: user.middleName,
            lastName: user.lastName,
            gmail: user.gmail,
            username: user.username,
            termsAccepted: user.termsAccepted,
            accountType: effectiveAccountType,
        });
        void recordAnalyticsEvent({
            eventName: "auth.user.signin",
            subtitle: `${effectiveAccountType} · @${user.username}`,
            actorType: effectiveAccountType === "club" ? "club" : "personal",
            actorRef: `usr:${String(user.id).slice(0, 8)}`,
            metadata: {
                accountType: effectiveAccountType,
                loginMethod: "password",
                isNewDevice: sessionResult?.isNewDevice ?? false,
                riskLevel: sessionResult?.session?.riskLevel ?? "low",
            },
        });
        return res.status(200).json({
            success: true,
            message: "Login successfully",
            token,
            refreshToken,
            user: safeUser
        });

    } catch (err: any) {
        if (err instanceof ValidationError) {
            return res.status(400).json({
                success: false,
                message: err.message
            });
        }

        console.error("Signin Internal Error:", err);
        return res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const clearAuthCookies = (res: Response) => {
    res.clearCookie("token", { path: "/", httpOnly: true, sameSite: "lax", secure: isProduction });
    res.clearCookie("refreshToken", { path: "/", httpOnly: true, sameSite: "lax", secure: isProduction });
};

function normalizeNonEmptyTokenString(raw: unknown): { ok: true; value: string } | { ok: false } {
    if (typeof raw !== "string") {
        return { ok: false };
    }
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "null" || trimmed === "undefined") {
        return { ok: false };
    }
    return { ok: true, value: trimmed };
}

function extractRefreshTokenCandidate(req: Request): { token?: string; malformed: boolean } {
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, "refreshToken") && req.body.refreshToken !== undefined) {
        const parsed = normalizeNonEmptyTokenString(req.body.refreshToken);
        return parsed.ok ? { token: parsed.value, malformed: false } : { malformed: true };
    }

    if (req.cookies && Object.prototype.hasOwnProperty.call(req.cookies, "refreshToken") && req.cookies.refreshToken !== undefined) {
        const parsed = normalizeNonEmptyTokenString(req.cookies.refreshToken);
        return parsed.ok ? { token: parsed.value, malformed: false } : { malformed: true };
    }

    const authHeader = req.headers?.authorization;
    if (typeof authHeader === "string" && /^Bearer\s+/i.test(authHeader)) {
        const rawBearer = authHeader.replace(/^Bearer\s+/i, "");
        const parsed = normalizeNonEmptyTokenString(rawBearer);
        return parsed.ok ? { token: parsed.value, malformed: false } : { malformed: true };
    }

    return { malformed: false };
}

function verifyRefreshTokenProof(tokenCandidate: string): {
    ok: true;
    sub: string;
    sid: string;
    accountType: "personal" | "club";
} | { ok: false; reason: string; userId?: string; sessionId?: string } {
    let decoded: jwt.JwtPayload;
    try {
        const verified = jwt.verify(tokenCandidate, JWT_SECRET as string, {
            issuer: "orbix",
            audience: "orbix-users",
            algorithms: ["HS256"],
        });
        if (!verified || typeof verified !== "object" || Array.isArray(verified)) {
            return { ok: false, reason: "invalid_payload_type" };
        }
        decoded = verified as jwt.JwtPayload;
    } catch (verifyErr: any) {
        return { ok: false, reason: verifyErr?.name || "jwt_verify_failed" };
    }

    const sub = typeof decoded.sub === "string" ? decoded.sub.trim() : "";
    const rawSid = typeof decoded.sid === "string"
        ? decoded.sid.trim()
        : (typeof (decoded as any).sessionId === "string" ? (decoded as any).sessionId.trim() : "");

    if (decoded.type !== "refresh") {
        return { ok: false, reason: "invalid_token_type", ...(sub ? { userId: sub } : {}), ...(rawSid ? { sessionId: rawSid } : {}) };
    }
    if (typeof decoded.exp !== "number") {
        return { ok: false, reason: "missing_expiration", ...(sub ? { userId: sub } : {}), ...(rawSid ? { sessionId: rawSid } : {}) };
    }
    if (!UUID_REGEX.test(sub)) {
        return { ok: false, reason: "invalid_subject", ...(rawSid ? { sessionId: rawSid } : {}) };
    }
    if (!rawSid || rawSid.length > 128) {
        return { ok: false, reason: "missing_session_id", userId: sub };
    }
    if (decoded.accountType !== "personal" && decoded.accountType !== "club") {
        return { ok: false, reason: "invalid_account_type", userId: sub, sessionId: rawSid };
    }

    return {
        ok: true,
        sub,
        sid: rawSid,
        accountType: decoded.accountType,
    };
}

/**
 * Token Refresh Endpoint:
 * Handles refreshing expired or active access tokens strictly using a verified refresh token
 * bound to an active database session owned by the verified account.
 * Supports POST /refresh, POST /refresh-token, and GET /refresh.
 */
export const handleTokenRefresh = async (req: Request, res: Response) => {
    try {
        const { token: tokenCandidate, malformed } = extractRefreshTokenCandidate(req);

        if (malformed) {
            console.warn({
                event: "auth_refresh_rejected",
                reason: "malformed_refresh_token",
                method: req.method,
                path: req.originalUrl || req.path,
            });
            clearAuthCookies(res);
            return res.status(401).json({
                success: false,
                message: "Session expired or invalid. Please sign in again."
            });
        }

        if (!tokenCandidate) {
            return res.status(401).json({
                success: false,
                message: "No authentication token provided. Please sign in."
            });
        }

        const proof = verifyRefreshTokenProof(tokenCandidate);
        if (!proof.ok) {
            console.warn({
                event: "auth_refresh_rejected",
                reason: proof.reason,
                method: req.method,
                path: req.originalUrl || req.path,
                ...(proof.userId ? { userId: proof.userId } : {}),
                ...(proof.sessionId ? { sessionId: proof.sessionId } : {}),
            });
            clearAuthCookies(res);
            return res.status(401).json({
                success: false,
                message: "Session expired or invalid. Please sign in again."
            });
        }

        // Fetch full authoritative user profile strictly by verified immutable UUID subject
        const Result = await query(
            `SELECT
                id,
                firstname AS "firstName",
                middlename AS "middleName",
                lastname AS "lastName",
                email AS gmail,
                username,
                termsaccepted AS "termsAccepted",
                account_type AS "accountType",
                headline,
                bio,
                avatar_url AS "avatarUrl",
                photo_url AS "photoUrl",
                previous_photo_url AS "previousPhotoUrl",
                (previous_photo_url IS NOT NULL) AS "hasPreviousPhoto",
                cover_image_url AS "coverImageUrl",
                website,
                linkedin,
                github,
                custom_link AS "customLink",
                location,
                skills,
                links,
                is_open_to_work AS "isOpenToWork",
                is_hireable AS "isHireable",
                is_public AS "isPublic",
                COALESCE(is_email_verified, false) AS "isEmailVerified",
                email_verified_at AS "emailVerifiedAt",
                (COALESCE(is_email_verified, false) = true) AS "isVerifiedCoder",
                (COALESCE(is_email_verified, false) = true) AS "isVerified",
                COALESCE(is_two_factor_enabled, false) AS "isTwoFactorEnabled",
                two_factor_enabled_at AS "twoFactorEnabledAt",
                created_at AS "createdAt"
            FROM users
            WHERE id = $1::uuid
            LIMIT 1;`,
            [proof.sub]
        );
        const user = Result.rows[0];

        if (!user) {
            clearAuthCookies(res);
            return res.status(401).json({
                success: false,
                message: "User account not found. Please sign in again."
            });
        }

        const dbAccountType = user.accountType === "club" ? "club" : "personal";
        if (proof.accountType !== dbAccountType) {
            console.warn({
                event: "auth_refresh_account_type_mismatch",
                userId: user.id,
                sessionId: proof.sid,
                tokenAccountType: proof.accountType,
                dbAccountType,
            });
            clearAuthCookies(res);
            return res.status(403).json({
                success: false,
                code: "ACCOUNT_TYPE_MISMATCH",
                message: "Session account type mismatch. Please sign in again.",
            });
        }

        // Mandatory active session and session-owner binding verification
        const sessionValidation = await verifyActiveSessionOwner(proof.sid, user.id);
        if (!sessionValidation.valid) {
            console.warn({
                event: "auth_refresh_session_rejected",
                reason: sessionValidation.reason,
                userId: user.id,
                sessionId: proof.sid,
            });
            if (sessionValidation.reason === "owner_mismatch") {
                void recordAnalyticsEvent({
                    eventName: "security.refresh_mismatch",
                    subtitle: `Refresh session mismatch blocked`,
                    severity: "error",
                    actorType: dbAccountType === "club" ? "club" : "personal",
                    actorRef: `usr:${String(user.id).slice(0, 8)}`,
                    metadata: { reason: sessionValidation.reason, accountType: dbAccountType },
                });
                void recordSecurityEvent({
                    userId: user.id,
                    sessionId: proof.sid,
                    eventType: "suspicious_refresh_session_mismatch",
                    title: "Suspicious Token Refresh Blocked",
                    description: "A token refresh attempt failed active session ownership verification and was rejected.",
                    severity: "high",
                    metadata: {
                        reason: sessionValidation.reason,
                        sessionId: proof.sid,
                    },
                });
            }
            clearAuthCookies(res);
            return res.status(401).json({
                success: false,
                message: "Session has been terminated or expired. Please sign in again.",
            });
        }

        // Touch existing active session's last_active_at (throttled to once per 5 minutes)
        throttleTouchSession(proof.sid);

        const refreshedAccountType = dbAccountType;
        const existingSessionId = proof.sid;

        // Generate fresh Access Token (8 hours) and fresh Refresh Token (7 days) retaining existing session ID
        const newAccessToken = jwt.sign(
            {
                sub: user.id,
                gmail: user.gmail,
                username: user.username,
                sid: existingSessionId,
                accountType: refreshedAccountType,
            },
            JWT_SECRET,
            {
                expiresIn: "8h",
                issuer: "orbix",
                audience: "orbix-users"
            }
        );

        const newRefreshToken = jwt.sign(
            {
                sub: user.id,
                gmail: user.gmail,
                username: user.username,
                sid: existingSessionId,
                accountType: refreshedAccountType,
                type: "refresh"
            },
            JWT_SECRET,
            {
                expiresIn: "7d",
                issuer: "orbix",
                audience: "orbix-users"
            }
        );

        // Update cookies with explicit path: "/"
        res.cookie("token", newAccessToken, {
            ...getAuthCookieOptions(),
            maxAge: ACCESS_TOKEN_EXPIRY_MS
        });

        res.cookie("refreshToken", newRefreshToken, {
            ...getAuthCookieOptions(),
            maxAge: REFRESH_TOKEN_EXPIRY_MS
        });

        const { password_hash: _passwordHash, ...safeUser }: any = user;
        safeUser.accountType = refreshedAccountType;
        safeUser.links = parseLinks(safeUser.links, safeUser);
        safeUser.skills = Array.isArray(safeUser.skills) ? safeUser.skills : [];

        const linksResult = await query(
            `SELECT
                id,
                portal,
                portal_username AS "portalUsername",
                link,
                raw_input AS "rawInput",
                verified,
                display_name AS "displayName",
                avatar_url AS "avatarUrl",
                stats,
                is_public AS "isPublic",
                last_sync_status AS "lastSyncStatus",
                last_sync_at AS "lastSyncAt"
            FROM user_links
            WHERE username = $1 OR username = $2
            ORDER BY created_at ASC;`,
            [user.username, user.gmail]
        );
        safeUser.platforms = linksResult.rows || [];

        // Enrich club status & verified club details ONLY for club accounts
        if (refreshedAccountType === "club") {
            await enrichUserWithClubData(safeUser, user.id);
        } else {
            safeUser.verifiedClub = null;
            safeUser.clubStatus = "none";
            safeUser.clubName = null;
            safeUser.clubId = null;
            safeUser.application = null;
        }

        await userDetailsCache({ ...safeUser, id: user.id, accountType: refreshedAccountType });

        return res.status(200).json({
            success: true,
            message: "Token refreshed successfully",
            token: newAccessToken,
            refreshToken: newRefreshToken,
            user: safeUser
        });

    } catch (err: any) {
        console.error("Token refresh error:", err);
        return res.status(500).json({
            success: false,
            message: "Internal server error refreshing token"
        });
    }
};

authRouter.post('/refresh', handleTokenRefresh);
authRouter.post('/refresh-token', handleTokenRefresh);
authRouter.get('/refresh', handleTokenRefresh);

export const handleSignout = async (req: Request, res: Response) => {
    try {
        let gmail: string | null = null;
        let sessionId: string | null = null;
        let userId: string | null = null;

        // Extract session ID and user only from cryptographically verified tokens (allowing expired sessions to sign out)
        const bearerToken = typeof req.headers?.authorization === "string" && /^Bearer\s+/i.test(req.headers.authorization)
            ? req.headers.authorization.replace(/^Bearer\s+/i, "").trim()
            : undefined;
        const candidateTokens = [req.cookies?.token, req.cookies?.refreshToken, bearerToken]
            .filter((t): t is string => typeof t === "string" && t.trim().length > 0);

        for (const rawToken of candidateTokens) {
            try {
                const decoded = jwt.verify(rawToken.trim(), JWT_SECRET as string, {
                    issuer: "orbix",
                    audience: "orbix-users",
                    algorithms: ["HS256"],
                    ignoreExpiration: true,
                }) as any;
                if (decoded?.gmail && typeof decoded.gmail === "string") {
                    gmail = decoded.gmail;
                }
                if (decoded?.sub && typeof decoded.sub === "string") {
                    userId = decoded.sub;
                }
                if (decoded?.sid && typeof decoded.sid === "string") {
                    sessionId = decoded.sid;
                }
                if (userId || sessionId || gmail) {
                    break;
                }
            } catch {
                // Ignore unverified token candidates; try next candidate or still clear caller cookies
            }
        }

        // Revoke persistent session in database and Redis
        if (userId && sessionId) {
            void recordAnalyticsEvent({
                eventName: "auth.user.signout",
                subtitle: "Explicit session signout",
                actorType: "personal",
                actorRef: `usr:${String(userId).slice(0, 8)}`,
                metadata: { accountType: "user" },
            });
            revokeSession(userId, sessionId, "user_logout").catch((err) => {
                console.warn("[Signout] Session revocation non-blocking warning:", err?.message);
            });
        }

        if (gmail && typeof gmail === "string") {
            const normalizedGmail = gmail.toLowerCase().trim();
            void deleteUserDetailsCache(normalizedGmail).catch(() => undefined);
            if (redis.status === "ready") {
                void redis.del(`user:portals:${normalizedGmail}`, `profile:public:privacy-v2:${normalizedGmail}`).catch(() => undefined);
            }
        }

        const clearOpts = {
            ...getAuthCookieOptions(),
            expires: new Date(0),
            maxAge: 0,
        };

        // Thoroughly clear both token and refreshToken across all browser scopes
        res.clearCookie("token", { path: "/", httpOnly: true, sameSite: "lax", secure: isProduction });
        res.clearCookie("refreshToken", { path: "/", httpOnly: true, sameSite: "lax", secure: isProduction });

        res.cookie("token", "", clearOpts);
        res.cookie("refreshToken", "", clearOpts);

        return res.json({
            success: true,
            message: "Logout Successfully !"
        });
    } catch (err: any) {
        console.error("Signout error:", err);
        return res.status(500).json({
            success: false,
            message: "Error signing out"
        });
    }
};

authRouter.post('/signout', handleSignout);
authRouter.post('/logout', handleSignout);

const handleMeEndpoint = handleGetMyProfile;

authRouter.get("/profile/me", authenticate, handleGetMyProfile);
authRouter.get("/me", authenticate, handleGetMyProfile);

// Profile portal save & retrieval endpoints (/api/profile/save)
authRouter.post("/profile/save", authenticate, handleSavePortals);
authRouter.get("/profile/save", authenticate, handleGetSavedPortals);

/* ==========================================================================
   Two-Factor Authentication (2FA) Routes
   ========================================================================== */

/**
 * POST /api/auth/2fa/verify-login & /api/2fa/verify-login
 * Verifies the 6-digit OTP sent to the user's email during login challenge.
 */
const handleVerifyLogin2FA = async (req: Request, res: Response) => {
    try {
        const { challengeToken, otp } = req.body;
        if (!challengeToken || !otp) {
            return res.status(400).json({
                success: false,
                message: "Challenge token and 6-digit verification code are required."
            });
        }

        const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const { user } = await TwoFactorAuthService.verifyLoginOtp({
            challengeToken: String(challengeToken).trim(),
            otp: String(otp).trim(),
            ipAddress: ip
        });

        // Context-aware Account Type resolution on 2FA Login (enforced against authoritative DB record)
        const requestedAccountType = req.body?.accountType || req.body?.loginMode || req.body?.expectedAccountType;
        const dbAccountTypeRes = await query(`SELECT account_type FROM users WHERE id = $1 LIMIT 1;`, [user.id]);
        const dbAccountType = dbAccountTypeRes.rows[0]?.account_type === "club" ? "club" : "personal";
        if (requestedAccountType && requestedAccountType !== dbAccountType) {
            return res.status(403).json({
                success: false,
                code: "ACCOUNT_TYPE_MISMATCH",
                message:
                    dbAccountType === "club"
                        ? "This is a Club account. Please use the Club Portal to sign in."
                        : "Please sign in with your dedicated Club Portal credentials.",
            });
        }
        const effectiveAccountType = dbAccountType;

        // Create canonical persistent session record on genuine 2FA authentication
        const sessionResult = await createSession({
            userId: user.id,
            req,
            loginMethod: "2fa_otp",
            isMfa: true,
        });
        const sessionId = sessionResult.sessionId;

        // Generate Access Token & Refresh Token
        const token = jwt.sign(
            {
                sub: user.id,
                gmail: user.gmail,
                username: user.username,
                sid: sessionId,
                accountType: effectiveAccountType,
            },
            JWT_SECRET,
            {
                expiresIn: "8h",
                issuer: "orbix",
                audience: "orbix-users"
            }
        );

        const refreshToken = jwt.sign(
            {
                sub: user.id,
                gmail: user.gmail,
                username: user.username,
                sid: sessionId,
                accountType: effectiveAccountType,
                type: "refresh"
            },
            JWT_SECRET,
            {
                expiresIn: "7d",
                issuer: "orbix",
                audience: "orbix-users"
            }
        );

        // Set Auth Cookies
        res.cookie("token", token, {
            ...getAuthCookieOptions(),
            maxAge: ACCESS_TOKEN_EXPIRY_MS
        });

        res.cookie("refreshToken", refreshToken, {
            ...getAuthCookieOptions(),
            maxAge: REFRESH_TOKEN_EXPIRY_MS
        });

        const safeUser: any = { ...user };
        safeUser.accountType = effectiveAccountType;
        safeUser.links = parseLinks(safeUser.links, safeUser);
        safeUser.skills = Array.isArray(safeUser.skills) ? safeUser.skills : [];

        const linksResult = await query(
            `SELECT
                id, portal, portal_username AS "portalUsername", link, raw_input AS "rawInput",
                verified, display_name AS "displayName", avatar_url AS "avatarUrl", stats,
                is_public AS "isPublic", last_sync_status AS "lastSyncStatus", last_sync_at AS "lastSyncAt"
            FROM user_links
            WHERE username = $1 OR username = $2
            ORDER BY created_at ASC;`,
            [user.username, user.gmail]
        );
        safeUser.platforms = linksResult.rows || [];

        if (effectiveAccountType === "club") {
            await enrichUserWithClubData(safeUser, user.id);
        } else {
            safeUser.verifiedClub = null;
            safeUser.clubStatus = "none";
            safeUser.clubName = null;
            safeUser.clubId = null;
            safeUser.application = null;
        }
        await resetSigninFailures({ email: user.gmail, ip });
        await userDetailsCache({ id: user.id, firstName: user.firstName, middleName: user.middleName, lastName: user.lastName, gmail: user.gmail, username: user.username, termsAccepted: user.termsAccepted, accountType: effectiveAccountType });

        return res.status(200).json({
            success: true,
            message: "Signed in successfully with Two-Factor Authentication",
            token,
            refreshToken,
            user: safeUser
        });
    } catch (err: any) {
        return res.status(err.statusCode || 400).json({
            success: false,
            message: err.message || "Failed to verify Two-Factor code."
        });
    }
};

authRouter.post('/2fa/verify-login', handleVerifyLogin2FA);

/**
 * POST /api/auth/2fa/resend-login-otp & /api/2fa/resend-login-otp
 * Resends the 6-digit OTP code to the registered email during login.
 */
const handleResendLoginOtp = async (req: Request, res: Response) => {
    try {
        const { challengeToken } = req.body;
        if (!challengeToken) {
            return res.status(400).json({
                success: false,
                message: "Verification challenge token is required."
            });
        }

        const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const userAgent = (req.headers["user-agent"] as string) || "unknown";

        const result = await TwoFactorAuthService.resendLoginOtp({
            challengeToken: String(challengeToken).trim(),
            ipAddress: ip,
            userAgent
        });

        return res.status(200).json(result);
    } catch (err: any) {
        return res.status(err.statusCode || 400).json({
            success: false,
            message: err.message || "Failed to resend Two-Factor code."
        });
    }
};

authRouter.post('/2fa/resend-login-otp', handleResendLoginOtp);

/**
 * POST /api/auth/2fa/setup/send-otp & /api/2fa/setup/send-otp
 * Authenticated endpoint: Sends a 6-digit verification OTP to user's email to enable 2FA in Settings.
 */
const handleSendSetupOtp = async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const userId = authUser?.sub || authUser?.id;
        if (!userId) {
            return res.status(401).json({ success: false, message: "Authentication required" });
        }

        const userRes = await query(
            `SELECT id, email, username, firstname, lastname, COALESCE(is_two_factor_enabled, false) as "isTwoFactorEnabled"
             FROM users WHERE id = $1 LIMIT 1;`,
            [userId]
        );
        const user = userRes.rows[0];
        if (!user) {
            return res.status(404).json({ success: false, message: "User account not found." });
        }

        const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const userAgent = (req.headers["user-agent"] as string) || "unknown";

        const result = await TwoFactorAuthService.sendSetupOtp({
            userId: user.id,
            email: user.email,
            name: `${user.firstname || ""} ${user.lastname || ""}`.trim() || user.username,
            ipAddress: ip,
            userAgent
        });

        return res.status(200).json(result);
    } catch (err: any) {
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to send 2FA setup verification code."
        });
    }
};

authRouter.post('/2fa/setup/send-otp', authenticate, handleSendSetupOtp);

/**
 * POST /api/auth/2fa/setup/verify-otp & /api/2fa/setup/verify-otp
 * Authenticated endpoint: Verifies the 6-digit setup code and enables 2FA on the user's account.
 */
const handleVerifySetupOtp = async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const userId = authUser?.sub || authUser?.id;
        const { otp } = req.body;

        if (!userId) {
            return res.status(401).json({ success: false, message: "Authentication required" });
        }
        if (!otp || String(otp).trim().length !== 6) {
            return res.status(400).json({ success: false, message: "Please provide a valid 6-digit verification code." });
        }

        const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const result = await TwoFactorAuthService.verifySetupOtp({
            userId,
            otp: String(otp).trim(),
            ipAddress: ip
        });

        return res.status(200).json(result);
    } catch (err: any) {
        return res.status(err.statusCode || 400).json({
            success: false,
            message: err.message || "Failed to verify 2FA code."
        });
    }
};

authRouter.post('/2fa/setup/verify-otp', authenticate, handleVerifySetupOtp);

/**
 * POST /api/auth/2fa/disable & /api/2fa/disable
 * Authenticated endpoint: Disables 2FA on the user's account after optional password confirmation.
 */
const handleDisable2FA = async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const userId = authUser?.sub || authUser?.id;
        const { password } = req.body;

        if (!userId) {
            return res.status(401).json({ success: false, message: "Authentication required" });
        }

        const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const disablePayload: { userId: string; password?: string; ipAddress?: string } = {
            userId: String(userId),
            ipAddress: String(ip)
        };
        if (password) {
            disablePayload.password = String(password);
        }
        const result = await TwoFactorAuthService.disable2FA(disablePayload);

        return res.status(200).json(result);
    } catch (err: any) {
        return res.status(err.statusCode || 400).json({
            success: false,
            message: err.message || "Failed to disable Two-Factor Authentication."
        });
    }
};

authRouter.post('/2fa/disable', authenticate, handleDisable2FA);

/**
 * POST /api/auth/password/change & /api/password/change
 * Unified password change endpoint for authenticated sessions.
 */
const handlePasswordChange = async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const userId = authUser?.sub || authUser?.id;
        if (!userId) {
            return res.status(401).json({ success: false, message: "Authentication required" });
        }

        const { currentPassword, newPassword, confirmPassword } = req.body;
        const { ClubSettingsService } = await import("../../services/club/clubSettingsService.js");
        const result = await ClubSettingsService.changePassword(userId, currentPassword, newPassword, confirmPassword);
        return res.status(200).json(result);
    } catch (err: any) {
        return res.status(err.statusCode || 400).json({
            success: false,
            message: err.message || "Failed to update password."
        });
    }
};

authRouter.post('/password/change', authenticate, handlePasswordChange);

/**
 * ============================================================================
 * FORGOT PASSWORD FLOW (Instagram-Style Account Recovery & Verification)
 * ============================================================================
 */

// Step 1: Find Account by username or email and dispatch 6-digit OTP
const handleForgotPasswordFindAccount = async (req: Request, res: Response) => {
    try {
        const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const userAgent = (req.headers["user-agent"] as string) || "unknown";

        const identifier = req.body?.identifier || req.body?.username || req.body?.email || req.body?.gmail;
        const accountType = req.body?.accountType === "club" ? "club" : "personal";

        const { PasswordResetService } = await import("../../services/auth/passwordResetService.js");
        const result = await PasswordResetService.findAccountAndSendOtp({
            identifier,
            accountType,
            ipAddress: clientIp,
            userAgent,
        });

        return res.status(200).json(result);
    } catch (err: any) {
        return res.status(err.statusCode || 400).json({
            success: false,
            message: err.message || "Failed to process recovery request.",
            cooldownRemainingSeconds: err.cooldownRemainingSeconds || 0,
        });
    }
};

// Resend OTP
const handleForgotPasswordResendOtp = async (req: Request, res: Response) => {
    try {
        const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const userAgent = (req.headers["user-agent"] as string) || "unknown";
        const resetSessionToken = req.body?.resetSessionToken;

        const { PasswordResetService } = await import("../../services/auth/passwordResetService.js");
        const result = await PasswordResetService.resendResetOtp({
            resetSessionToken,
            ipAddress: clientIp,
            userAgent,
        });

        return res.status(200).json(result);
    } catch (err: any) {
        return res.status(err.statusCode || 400).json({
            success: false,
            message: err.message || "Failed to resend verification code.",
            cooldownRemainingSeconds: err.cooldownRemainingSeconds || 0,
        });
    }
};

// Step 2: Verify 6-digit OTP
const handleForgotPasswordVerifyOtp = async (req: Request, res: Response) => {
    try {
        const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const userAgent = (req.headers["user-agent"] as string) || "unknown";
        const resetSessionToken = req.body?.resetSessionToken;
        const otp = req.body?.otp;

        const { PasswordResetService } = await import("../../services/auth/passwordResetService.js");
        const result = await PasswordResetService.verifyResetOtp({
            resetSessionToken,
            otp,
            ipAddress: clientIp,
            userAgent,
        });

        return res.status(200).json(result);
    } catch (err: any) {
        return res.status(err.statusCode || 400).json({
            success: false,
            message: err.message || "Failed to verify code.",
        });
    }
};

// Step 3: Set New Password
const handleForgotPasswordReset = async (req: Request, res: Response) => {
    try {
        const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";
        const userAgent = (req.headers["user-agent"] as string) || "unknown";
        const { resetProofToken, newPassword, confirmPassword } = req.body;

        const { PasswordResetService } = await import("../../services/auth/passwordResetService.js");
        const result = await PasswordResetService.resetPassword({
            resetProofToken,
            newPassword,
            confirmPassword,
            ipAddress: clientIp,
            userAgent,
        });

        return res.status(200).json(result);
    } catch (err: any) {
        return res.status(err.statusCode || 400).json({
            success: false,
            message: err.message || "Failed to reset password.",
        });
    }
};

authRouter.post('/forgot-password/find-account', handleForgotPasswordFindAccount);
authRouter.post('/forgot-password/request-otp', handleForgotPasswordFindAccount);
authRouter.post('/forgot-password/resend-otp', handleForgotPasswordResendOtp);
authRouter.post('/forgot-password/verify-otp', handleForgotPasswordVerifyOtp);
authRouter.post('/forgot-password/reset', handleForgotPasswordReset);

export default authRouter;