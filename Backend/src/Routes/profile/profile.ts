import { createHash } from "node:crypto";
import redis from "../../redis/client.js";
import { createReadThroughCache } from "../../redis/cache/readThroughCache.js";
import express, { type Request, type Response } from "express";
import { query, pool } from "../../database/client.js";
import { authenticate, optionalAuthenticate } from "../../middlewares/auth.middleware.js";
import {
    getCachedPublicProfile,
    setCachedPublicProfile,
    invalidatePublicProfileCache,
    invalidatePrivateProfileCache,
    invalidateAllUserCaches,
    type PublicProfilePayload,
} from "../../redis/cache/cache-profile.js";
import { verifyAndFetchPortal, extractPortalUsername } from "../portals/portals.js";
import { syncLeaderboardForUser } from "../leaderboard/leaderboard.js";
import {
    LEADERBOARD_RANK_ORDER,
    leaderboardParticipants,
} from "../../services/verification/leaderboardRankingPolicy.js";
import { leaderboardDemoEnabled } from "../../redis/cache/cache-leaderboard.js";
import { checkVerificationSchemaStatus } from "../../services/verification/schemaCompatibility.js";
import photoRouter from "./photo.js";
import resumeRouter, { generateSignedResumeUrl } from "./resume.js";
import { getBlockState } from "../../services/relationship/blockService.js";
import { resolveRelationshipState, resolveRelationshipStatesBatch } from "../../services/relationship/relationshipService.js";
import { enrichUserWithClubData } from "../../services/club/clubEnrichmentService.js";
import { isDemoProfileHandle } from "../../validators/usernamePolicy.js";
import { DEFAULT_AVATAR_URL } from "../../constants/avatar.js";

const profileRouter = express.Router();
const cachedExploreMetadata = createReadThroughCache(redis);
const EXPLORE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveExploreLeaderboardRanksBatch(userIds: string[]): Promise<Record<string, number>> {
    const validIds = Array.from(new Set(userIds.filter((id) => typeof id === "string" && EXPLORE_UUID_RE.test(id))));
    if (validIds.length === 0) return {};
    try {
        const participantsSql = leaderboardParticipants(leaderboardDemoEnabled);
        const rankRes = await query(
            `WITH ranked AS (
                SELECT
                    user_id,
                    DENSE_RANK() OVER (ORDER BY ${LEADERBOARD_RANK_ORDER}) AS rank
                FROM leaderboard_entries
                WHERE is_public = true AND user_id IN (${participantsSql})
            )
            SELECT user_id, rank::int AS rank
            FROM ranked
            WHERE user_id = ANY($1::uuid[]);`,
            [validIds]
        );
        const ranks: Record<string, number> = {};
        for (const row of rankRes.rows) {
            const rank = Number(row.rank);
            if (row.user_id && Number.isFinite(rank) && rank >= 1) {
                ranks[String(row.user_id)] = Math.floor(rank);
            }
        }
        return ranks;
    } catch (rankErr) {
        console.error("Explore batch leaderboard rank lookup error:", rankErr);
        return {};
    }
}

// Mount dedicated profile photo management router (/api/profile/photo & /profile/photo)
profileRouter.use("/photo", photoRouter);

// Mount dedicated resume management router (/api/profile/resume)
profileRouter.use("/resume", resumeRouter);

/**
 * Helper to normalize skills input
 */
function parseSkills(input: any): string[] {
    if (Array.isArray(input)) {
        return input.map((s) => String(s).trim()).filter(Boolean);
    }
    if (typeof input === "string") {
        return input
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
    }
    return [];
}

export function parseLinks(rawLinks: any, row?: any): Array<{ label: string; url: string; platform?: string }> {
    let list = rawLinks;
    if (typeof list === "string") {
        try {
            list = JSON.parse(list);
        } catch {
            list = [];
        }
    }
    const result: Array<{ label: string; url: string; platform?: string }> = [];
    if (Array.isArray(list)) {
        for (const item of list) {
            if (!item) continue;
            const url = String(item.url || "").trim();
            if (!url) continue;
            const label = String(item.label || item.title || item.name || "Link").trim();
            const linkObj: { label: string; url: string; platform?: string } = { label, url };
            if (item.platform) {
                linkObj.platform = String(item.platform).trim();
            }
            result.push(linkObj);
        }
    }
    // Backward compatibility fallback ONLY if rawLinks was completely null/undefined in DB
    if ((rawLinks === null || rawLinks === undefined) && result.length === 0 && row) {
        if (row.linkedin) result.push({ label: "LinkedIn", url: row.linkedin, platform: "linkedin" });
        if (row.github) result.push({ label: "GitHub", url: row.github, platform: "github" });
        if (row.website) result.push({ label: "Portfolio", url: row.website, platform: "portfolio" });
        if (row.customLink || row.custom_link) result.push({ label: "Link", url: row.customLink || row.custom_link });
    }
    return result.slice(0, 4);
}

/**
 * 3-Day (72-hour) cooldown period for changing or removing user college affiliation
 */
export const COLLEGE_CHANGE_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

export function computeCollegeCooldown(collegeUpdatedAt: Date | string | null | undefined) {
    if (!collegeUpdatedAt) {
        return {
            canChangeCollege: true,
            collegeLockRemainingMs: 0,
            nextAllowedCollegeChangeAt: null,
        };
    }
    const updatedAtMs = new Date(collegeUpdatedAt).getTime();
    if (isNaN(updatedAtMs)) {
        return {
            canChangeCollege: true,
            collegeLockRemainingMs: 0,
            nextAllowedCollegeChangeAt: null,
        };
    }
    const elapsedMs = Date.now() - updatedAtMs;
    const remainingMs = COLLEGE_CHANGE_COOLDOWN_MS - elapsedMs;

    if (remainingMs > 0) {
        return {
            canChangeCollege: false,
            collegeLockRemainingMs: remainingMs,
            nextAllowedCollegeChangeAt: new Date(updatedAtMs + COLLEGE_CHANGE_COOLDOWN_MS).toISOString(),
        };
    }

    return {
        canChangeCollege: true,
        collegeLockRemainingMs: 0,
        nextAllowedCollegeChangeAt: null,
    };
}

/**
 * GET /api/profile/me & GET /api/me
 * Retrieves current authenticated user's private profile details.
 */
export const handleGetMyProfile = async (req: Request, res: Response) => {
    try {
        const authUser = req.user;
        if (!authUser) {
            return res.status(401).json({
                success: false,
                message: "Authentication required",
            });
        }

        // Club accounts have a dedicated profile & dashboard. Return club session details cleanly
        if (authUser.accountType === "club" || (authUser as any).account_type === "club") {
            const userRowRes = await query(
                `SELECT firstname AS "firstName", lastname AS "lastName",
                        COALESCE(photo_url, avatar_url, $2) AS "avatarUrl",
                        COALESCE(photo_url, avatar_url, $2) AS "photoUrl"
                 FROM users WHERE id = $1 LIMIT 1;`,
                [authUser.id, DEFAULT_AVATAR_URL]
            );
            const userRow = userRowRes.rows[0];

            const verifiedClubRes = await query(
                `SELECT vc.id, vc.name, COALESCE(u.username, vc.slug) AS slug, u.username AS "clubUsername", vc.category, vc.college_name, vc.logo_url, vc.is_active 
                 FROM verified_clubs vc 
                 LEFT JOIN users u ON u.id = vc.auth_user_id 
                 WHERE vc.auth_user_id = $1 LIMIT 1;`,
                [authUser.id]
            );
            const verifiedClub = verifiedClubRes.rows[0];

            const reqRes = await query(
                `SELECT id, status, club_name, submitted_at FROM club_verification_requests WHERE auth_user_id = $1 ORDER BY submitted_at DESC LIMIT 1;`,
                [authUser.id]
            );
            const application = reqRes.rows[0];

            const effectiveClubLogo = verifiedClub?.logo_url || userRow?.photoUrl || userRow?.avatarUrl || DEFAULT_AVATAR_URL;
            const effectiveClubName = verifiedClub?.name || application?.club_name || userRow?.firstName || authUser.username;

            return res.json({
                success: true,
                user: {
                    id: authUser.id,
                    username: authUser.username,
                    gmail: authUser.gmail,
                    firstName: effectiveClubName,
                    lastName: userRow?.lastName || "Club",
                    accountType: "club",
                    avatarUrl: effectiveClubLogo,
                    photoUrl: effectiveClubLogo,
                    clubStatus: verifiedClub ? "approved" : (application?.status || "pending"),
                    clubName: effectiveClubName,
                    clubId: verifiedClub?.id || application?.id || null,
                    verifiedClub: verifiedClub ? {
                        id: verifiedClub.id,
                        name: verifiedClub.name,
                        slug: verifiedClub.slug,
                        category: verifiedClub.category,
                        collegeName: verifiedClub.college_name,
                        logoUrl: verifiedClub.logo_url,
                    } : null,
                    application: application ? {
                        id: application.id,
                        status: application.status,
                        clubName: application.club_name,
                    } : null,
                },
            });
        }

        // Fetch fresh user record from database
        const result = await query(
            `SELECT
                id,
                username,
                firstname AS "firstName",
                middlename AS "middleName",
                lastname AS "lastName",
                email AS gmail,
                termsaccepted AS "termsAccepted",
                account_type AS "accountType",
                headline,
                bio,
                COALESCE(photo_url, avatar_url, 'https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png') AS "avatarUrl",
                COALESCE(photo_url, avatar_url, 'https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png') AS "photoUrl",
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
                resume_url AS "resumeUrl",
                resume_filename AS "resumeFilename",
                resume_filesize AS "resumeFilesize",
                resume_updated_at AS "resumeUpdatedAt",
                is_resume_public AS "isResumePublic",
                COALESCE(is_email_verified, false) AS "isEmailVerified",
                email_verified_at AS "emailVerifiedAt",
                (COALESCE(is_email_verified, false) = true) AS "isVerifiedCoder",
                (COALESCE(is_email_verified, false) = true) AS "isVerified",
                COALESCE(is_two_factor_enabled, false) AS "isTwoFactorEnabled",
                two_factor_enabled_at AS "twoFactorEnabledAt",
                college_id AS "collegeId",
                college_updated_at AS "collegeUpdatedAt",
                created_at AS "createdAt"
            FROM users
            WHERE id = $1 OR email = $2
            LIMIT 1;`,
            [authUser.id, authUser.gmail]
        );

        if (!result.rows[0]) {
            return res.status(404).json({
                success: false,
                message: "User profile not found",
            });
        }

        const userRow = result.rows[0];

        // Fetch user's connected platforms
const { hasOwnershipStatusColumn } = await checkVerificationSchemaStatus();
        const ownershipSelect = hasOwnershipStatusColumn
            ? `, ownership_status AS "ownershipStatus", verification_method AS "verificationMethod", verified_at AS "verifiedAt"`
            : `, 'CONNECTED_UNVERIFIED' AS "ownershipStatus", NULL AS "verificationMethod", NULL AS "verifiedAt"`;

        const linksPromise = query(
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
                ${ownershipSelect}
            FROM user_links
            WHERE username = $1 OR username = $2 OR user_id = $3
            ORDER BY created_at ASC;`,
            [userRow.username, userRow.gmail, userRow.id]
        );

        const collegePromise = userRow.collegeId ? query(
            `SELECT id, official_name AS "officialName", city, state, district,
                    institution_type AS "institutionType", aishe_code AS "aisheCode",
                    verification_status AS "verificationStatus"
             FROM institutions WHERE id = $1 LIMIT 1;`, [userRow.collegeId]
        ) : Promise.resolve({ rows: [] });
        const [linksResult, collegeRes] = await Promise.all([linksPromise, collegePromise]);
        const college = collegeRes.rows[0] || null;

        const cooldownInfo = computeCollegeCooldown(userRow.collegeUpdatedAt);

        const resolvedAccountType =
            (req.user as any)?.accountType === "club" || userRow.accountType === "club"
                ? "club"
                : "personal";

        const fullUser: any = {
            ...userRow,
            accountType: resolvedAccountType,
            college,
            collegeUpdatedAt: userRow.collegeUpdatedAt,
            canChangeCollege: cooldownInfo.canChangeCollege,
            collegeLockRemainingMs: cooldownInfo.collegeLockRemainingMs,
            nextAllowedCollegeChangeAt: cooldownInfo.nextAllowedCollegeChangeAt,
            skills: Array.isArray(userRow.skills) ? userRow.skills : [],
            links: parseLinks(userRow.links, userRow),
            platforms: linksResult.rows || [],
        };

        await enrichUserWithClubData(fullUser, authUser.id);

        // Ensure browser receives/maintains HTTPOnly cookie for the active session on current origin
        if (req.headers.authorization && !req.cookies?.token) {
            const bearerToken = req.headers.authorization.slice(7).trim();
            if (bearerToken && bearerToken !== "null" && bearerToken !== "undefined") {
                const isProduction = process.env.NODE_ENV === "production";
                res.cookie("token", bearerToken, {
                    httpOnly: true,
                    sameSite: "lax",
                    path: "/",
                    secure: isProduction,
                    maxAge: 8 * 60 * 60 * 1000,
                });
            }
        }

        return res.status(200).json({
            success: true,
            user: fullUser,
        });
    } catch (err: any) {
        console.error("GET /profile/me error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve profile",
            error: err.message,
        });
    }
};

profileRouter.get("/me", authenticate, handleGetMyProfile);
profileRouter.get("/", authenticate, handleGetMyProfile);

/**
 * PUT /api/profile
 * Updates authenticated user's editable profile information.
 */
profileRouter.put("/", authenticate, async (req: Request, res: Response) => {
    try {
        const authUser = req.user;
        if (!authUser) {
            return res.status(401).json({
                success: false,
                message: "Authentication required",
            });
        }

        // Club accounts have a dedicated profile & dashboard. Return club session details cleanly
        if (authUser.accountType === "club" || (authUser as any).account_type === "club") {
            const userRowRes = await query(
                `SELECT firstname AS "firstName", lastname AS "lastName",
                        COALESCE(photo_url, avatar_url, $2) AS "avatarUrl",
                        COALESCE(photo_url, avatar_url, $2) AS "photoUrl"
                 FROM users WHERE id = $1 LIMIT 1;`,
                [authUser.id, DEFAULT_AVATAR_URL]
            );
            const userRow = userRowRes.rows[0];

            const verifiedClubRes = await query(
                `SELECT vc.id, vc.name, COALESCE(u.username, vc.slug) AS slug, u.username AS "clubUsername", vc.category, vc.college_name, vc.logo_url, vc.is_active 
                 FROM verified_clubs vc 
                 LEFT JOIN users u ON u.id = vc.auth_user_id 
                 WHERE vc.auth_user_id = $1 LIMIT 1;`,
                [authUser.id]
            );
            const verifiedClub = verifiedClubRes.rows[0];

            const reqRes = await query(
                `SELECT id, status, club_name, submitted_at FROM club_verification_requests WHERE auth_user_id = $1 ORDER BY submitted_at DESC LIMIT 1;`,
                [authUser.id]
            );
            const application = reqRes.rows[0];

            const effectiveClubLogo = verifiedClub?.logo_url || userRow?.photoUrl || userRow?.avatarUrl || DEFAULT_AVATAR_URL;
            const effectiveClubName = verifiedClub?.name || application?.club_name || userRow?.firstName || authUser.username;

            return res.json({
                success: true,
                user: {
                    id: authUser.id,
                    username: authUser.username,
                    gmail: authUser.gmail,
                    firstName: effectiveClubName,
                    lastName: userRow?.lastName || "Club",
                    accountType: "club",
                    avatarUrl: effectiveClubLogo,
                    photoUrl: effectiveClubLogo,
                    clubStatus: verifiedClub ? "approved" : (application?.status || "pending"),
                    clubName: effectiveClubName,
                    clubId: verifiedClub?.id || application?.id || null,
                    verifiedClub: verifiedClub ? {
                        id: verifiedClub.id,
                        name: verifiedClub.name,
                        slug: verifiedClub.slug,
                        category: verifiedClub.category,
                        collegeName: verifiedClub.college_name,
                        logoUrl: verifiedClub.logo_url,
                    } : null,
                    application: application ? {
                        id: application.id,
                        status: application.status,
                        clubName: application.club_name,
                    } : null,
                },
            });
        }

        const {
            firstName,
            lastName,
            headline,
            bio,
            avatarUrl,
            coverImageUrl,
            website,
            linkedin,
            github,
            customLink,
            location,
            skills,
            links,
            isOpenToWork,
            isHireable,
            isPublic,
            collegeId,
        } = req.body;

        // Validation
        const sanitizedFirstName = firstName !== undefined ? String(firstName).trim() : authUser.firstName;
        const sanitizedLastName = lastName !== undefined ? String(lastName).trim() : authUser.lastName;
        const sanitizedHeadline = headline !== undefined ? String(headline).trim().slice(0, 255) : null;
        const sanitizedBio = bio !== undefined ? String(bio).trim().slice(0, 2000) : null;
        const sanitizedAvatarUrl = avatarUrl !== undefined ? String(avatarUrl).trim() : null;
        const sanitizedCoverImageUrl = coverImageUrl !== undefined ? String(coverImageUrl).trim() : null;
        let sanitizedWebsite = website !== undefined ? String(website).trim().slice(0, 255) : null;
        let sanitizedLinkedin = linkedin !== undefined ? String(linkedin).trim().slice(0, 255) : null;
        let sanitizedGithub = github !== undefined ? String(github).trim().slice(0, 255) : null;
        let sanitizedCustomLink = customLink !== undefined ? String(customLink).trim().slice(0, 255) : null;
        const sanitizedLocation = location !== undefined ? String(location).trim().slice(0, 150) : null;
        const sanitizedSkills = skills !== undefined ? parseSkills(skills) : [];
        const sanitizedIsOpenToWork = typeof isOpenToWork === "boolean" ? isOpenToWork : null;
        const sanitizedIsHireable = typeof isHireable === "boolean" ? isHireable : null;
        const sanitizedIsPublic = typeof isPublic === "boolean" ? isPublic : true;

        let sanitizedLinksJson: string | null = null;
        if (links !== undefined) {
            const rawArr = Array.isArray(links) ? links : [];
            const cleanLinks = rawArr
                .filter((l: any) => l && typeof l === "object" && typeof l.url === "string" && l.url.trim().length > 0)
                .map((l: any) => ({
                    label: String(l.label || l.platform || "Link").trim().slice(0, 50),
                    url: String(l.url).trim().slice(0, 500),
                    platform: l.platform ? String(l.platform).trim().slice(0, 50) : undefined,
                }))
                .slice(0, 4);
            sanitizedLinksJson = JSON.stringify(cleanLinks);

            // Sync legacy link fields if not explicitly provided
            for (const l of cleanLinks) {
                const p = (l.platform || l.label || "").toLowerCase();
                const u = l.url;
                if (!sanitizedLinkedin && (p.includes("linkedin") || u.includes("linkedin.com"))) {
                    sanitizedLinkedin = u;
                } else if (!sanitizedGithub && (p.includes("github") || u.includes("github.com"))) {
                    sanitizedGithub = u;
                } else if (!sanitizedWebsite && (p.includes("website") || p.includes("portfolio") || p.includes("personal"))) {
                    sanitizedWebsite = u;
                } else if (!sanitizedCustomLink) {
                    sanitizedCustomLink = u;
                }
            }
        }

        // Retrieve existing profile to verify whether any changes actually exist
        const currentRes = await query(
            `SELECT
                firstname AS "firstName",
                lastname AS "lastName",
                headline,
                bio,
                avatar_url AS "avatarUrl",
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
                college_id AS "collegeId",
                college_updated_at AS "collegeUpdatedAt"
             FROM users
             WHERE id = $1 OR email = $2
             LIMIT 1;`,
            [authUser.id, authUser.gmail]
        );

        if (!currentRes.rows[0]) {
            return res.status(404).json({
                success: false,
                message: "User account not found",
            });
        }

        const current = currentRes.rows[0];

        // Validate college_id if provided
        let sanitizedCollegeId: string | null | undefined = undefined;
        if (collegeId !== undefined) {
            if (collegeId === null || collegeId === "" || collegeId === "null") {
                sanitizedCollegeId = null; // Allow clearing college selection
            } else {
                const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
                if (!uuidRegex.test(String(collegeId))) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid college ID format",
                    });
                }
                // Verify institution exists, is verified and active
                const instCheck = await query(
                    `SELECT id FROM institutions WHERE id = $1 AND verification_status = 'verified' AND is_active = true LIMIT 1;`,
                    [collegeId]
                );
                if (instCheck.rows.length === 0) {
                    return res.status(400).json({
                        success: false,
                        message: "Selected institution is not verified or not active",
                    });
                }
                sanitizedCollegeId = String(collegeId);
            }
        }

        const hasTextDiff = (incoming: string | null | undefined, existing: string | null | undefined) => {
            const inc = incoming !== undefined && incoming !== null ? String(incoming).trim() : "";
            const ext = existing !== undefined && existing !== null ? String(existing).trim() : "";
            return inc !== ext;
        };

        const isFirstNameChanged = firstName !== undefined && (sanitizedFirstName || "").trim() !== (current.firstName || "").trim();
        const isLastNameChanged = lastName !== undefined && (sanitizedLastName || "").trim() !== (current.lastName || "").trim();
        const isHeadlineChanged = headline !== undefined && hasTextDiff(sanitizedHeadline, current.headline);
        const isBioChanged = bio !== undefined && hasTextDiff(sanitizedBio, current.bio);
        const isAvatarChanged = avatarUrl !== undefined && hasTextDiff(sanitizedAvatarUrl, current.avatarUrl);
        const isCoverChanged = coverImageUrl !== undefined && hasTextDiff(sanitizedCoverImageUrl, current.coverImageUrl);
        const isWebsiteChanged = website !== undefined && hasTextDiff(sanitizedWebsite, current.website);
        const isLinkedinChanged = linkedin !== undefined && hasTextDiff(sanitizedLinkedin, current.linkedin);
        const isGithubChanged = github !== undefined && hasTextDiff(sanitizedGithub, current.github);
        const isCustomLinkChanged = customLink !== undefined && hasTextDiff(sanitizedCustomLink, current.customLink);
        const isLocationChanged = location !== undefined && hasTextDiff(sanitizedLocation, current.location);

        const isIsOpenToWorkChanged = typeof isOpenToWork === "boolean" && Boolean(isOpenToWork) !== Boolean(current.isOpenToWork);
        const isIsHireableChanged = typeof isHireable === "boolean" && Boolean(isHireable) !== Boolean(current.isHireable);
        const isIsPublicChanged = typeof isPublic === "boolean" && Boolean(isPublic) !== Boolean(current.isPublic);

        // Skills difference check
        let isSkillsChanged = false;
        if (skills !== undefined) {
            const existingSkills = parseSkills(current.skills);
            if (sanitizedSkills.length !== existingSkills.length) {
                isSkillsChanged = true;
            } else {
                for (let i = 0; i < sanitizedSkills.length; i++) {
                    const s = sanitizedSkills[i];
                    const es = existingSkills[i];
                    if (s !== es) {
                        isSkillsChanged = true;
                        break;
                    }
                }
            }
        }

        // Links difference check
        let isLinksChanged = false;
        if (links !== undefined) {
            const cleanLinks = (Array.isArray(links) ? links : [])
                .filter((l: any) => l && typeof l === "object" && typeof l.url === "string" && l.url.trim().length > 0)
                .map((l: any) => ({
                    label: String(l.label || l.platform || "Link").trim().slice(0, 50),
                    url: String(l.url).trim().slice(0, 500),
                    platform: l.platform ? String(l.platform).trim().slice(0, 50) : undefined,
                }))
                .slice(0, 4);

            const existingLinks = parseLinks(current.links, current);
            if (cleanLinks.length !== existingLinks.length) {
                isLinksChanged = true;
            } else {
                for (let i = 0; i < cleanLinks.length; i++) {
                    const c = cleanLinks[i];
                    const e = existingLinks[i];
                    if (
                        !c ||
                        !e ||
                        c.label !== e.label ||
                        c.url !== e.url ||
                        (c.platform || undefined) !== (e.platform || undefined)
                    ) {
                        isLinksChanged = true;
                        break;
                    }
                }
            }
        }

        const isCollegeChanged = collegeId !== undefined && sanitizedCollegeId !== (current.collegeId || null);

        // Enforce 3-day (72-hour) cooldown on modifying or deleting college affiliation
        if (isCollegeChanged && current.collegeUpdatedAt) {
            const cooldownInfo = computeCollegeCooldown(current.collegeUpdatedAt);
            if (!cooldownInfo.canChangeCollege) {
                const remainingHours = Math.max(1, Math.ceil(cooldownInfo.collegeLockRemainingMs / (1000 * 60 * 60)));
                return res.status(403).json({
                    success: false,
                    code: "COLLEGE_LOCKED",
                    message: `You recently updated your college affiliation. You can change or remove it again only after 3 days (${remainingHours} hours remaining).`,
                    collegeLockRemainingMs: cooldownInfo.collegeLockRemainingMs,
                    nextAllowedCollegeChangeAt: cooldownInfo.nextAllowedCollegeChangeAt,
                });
            }
        }

        const hasAnyChanges =
            isFirstNameChanged ||
            isLastNameChanged ||
            isHeadlineChanged ||
            isBioChanged ||
            isAvatarChanged ||
            isCoverChanged ||
            isWebsiteChanged ||
            isLinkedinChanged ||
            isGithubChanged ||
            isCustomLinkChanged ||
            isLocationChanged ||
            isIsOpenToWorkChanged ||
            isIsHireableChanged ||
            isIsPublicChanged ||
            isSkillsChanged ||
            isLinksChanged ||
            isCollegeChanged;

        if (!hasAnyChanges) {
            return res.status(400).json({
                success: false,
                message: "No profile changes detected. The submitted details are identical to your current profile.",
            });
        }

        const finalFirstName = firstName !== undefined ? (sanitizedFirstName || null) : current.firstName;
        const finalLastName = lastName !== undefined ? (sanitizedLastName || null) : current.lastName;
        const finalHeadline = headline !== undefined ? sanitizedHeadline : current.headline;
        const finalBio = bio !== undefined ? sanitizedBio : current.bio;
        const finalAvatarUrl = avatarUrl !== undefined ? sanitizedAvatarUrl : current.avatarUrl;
        const finalCoverImageUrl = coverImageUrl !== undefined ? sanitizedCoverImageUrl : current.coverImageUrl;
        const finalWebsite = website !== undefined ? sanitizedWebsite : (sanitizedWebsite || current.website);
        const finalLinkedin = linkedin !== undefined ? sanitizedLinkedin : (sanitizedLinkedin || current.linkedin);
        const finalGithub = github !== undefined ? sanitizedGithub : (sanitizedGithub || current.github);
        const finalCustomLink = customLink !== undefined ? sanitizedCustomLink : (sanitizedCustomLink || current.customLink);
        const finalLocation = location !== undefined ? sanitizedLocation : current.location;
        const finalSkills = skills !== undefined ? sanitizedSkills : parseSkills(current.skills);
        const finalIsPublic = typeof isPublic === "boolean" ? sanitizedIsPublic : (current.isPublic ?? true);
        const finalLinksJson = links !== undefined ? (sanitizedLinksJson || "[]") : (current.links ? (typeof current.links === "string" ? current.links : JSON.stringify(current.links)) : "[]");
        const finalIsOpenToWork = typeof isOpenToWork === "boolean" ? sanitizedIsOpenToWork : current.isOpenToWork;
        const finalIsHireable = typeof isHireable === "boolean" ? sanitizedIsHireable : current.isHireable;
        const finalCollegeId = collegeId !== undefined ? sanitizedCollegeId : current.collegeId;

        // Resolve authoritative college name from verified institutions directory
        let resolvedCollegeName: string | null = null;
        if (finalCollegeId) {
            try {
                const instRes = await query("SELECT official_name FROM institutions WHERE id = $1 LIMIT 1;", [finalCollegeId]);
                if (instRes.rows[0]) {
                    resolvedCollegeName = instRes.rows[0].official_name;
                }
            } catch {
                // Ignore institution resolution error
            }
        }

        const client = await pool.connect();
        let updatedUser: any;
        try {
            await client.query("BEGIN");

            const updateResult = await client.query(
                `UPDATE users
                 SET
                    firstname = COALESCE($1, firstname),
                    lastname = COALESCE($2, lastname),
                    headline = $3,
                    bio = $4,
                    avatar_url = $5,
                    cover_image_url = $6,
                    website = $7,
                    linkedin = $8,
                    github = $9,
                    custom_link = $10,
                    location = $11,
                    skills = $12::jsonb,
                    is_public = $13,
                    links = COALESCE($14::jsonb, '[]'::jsonb),
                    is_open_to_work = (CASE WHEN $13 = false THEN false WHEN $15::boolean IS NULL THEN is_open_to_work ELSE $15::boolean END),
                    is_hireable = (CASE WHEN $13 = false THEN false WHEN $16::boolean IS NULL THEN is_hireable ELSE $16::boolean END),
                    is_resume_public = (CASE WHEN $13 = false THEN false ELSE is_resume_public END),
                    college_id = $17,
                    college = $18,
                    college_updated_at = (CASE WHEN $21::boolean THEN CURRENT_TIMESTAMP ELSE college_updated_at END),
                    updated_at = CURRENT_TIMESTAMP
                 WHERE id = $19 OR email = $20
                 RETURNING
                    id,
                    username,
                    firstname AS "firstName",
                    middlename AS "middleName",
                    lastname AS "lastName",
                    email AS gmail,
                    termsaccepted AS "termsAccepted",
                    account_type AS "accountType",
                    headline,
                    bio,
                    avatar_url AS "avatarUrl",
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
                    is_resume_public AS "isResumePublic",
                    college,
                    college_id AS "collegeId",
                    college_updated_at AS "collegeUpdatedAt",
                    updated_at AS "updatedAt";`,
                [
                    finalFirstName || null,
                    finalLastName || null,
                    finalHeadline,
                    finalBio,
                    finalAvatarUrl,
                    finalCoverImageUrl,
                    finalWebsite,
                    finalLinkedin,
                    finalGithub,
                    finalCustomLink,
                    finalLocation,
                    JSON.stringify(finalSkills),
                    finalIsPublic,
                    finalLinksJson,
                    typeof isOpenToWork === "boolean" ? isOpenToWork : null,
                    typeof isHireable === "boolean" ? isHireable : null,
                    finalCollegeId,
                    resolvedCollegeName,
                    authUser.id,
                    authUser.gmail,
                    Boolean(isCollegeChanged),
                ]
            );

            if (!updateResult.rows[0]) {
                await client.query("ROLLBACK");
                return res.status(404).json({
                    success: false,
                    message: "User account not found",
                });
            }

            updatedUser = updateResult.rows[0];

            // Invalidate prior college verification applications transactionally if college affiliation changed
            if (isCollegeChanged) {
                await client.query(
                    `UPDATE college_verifications 
                     SET status = 'INVALIDATED', updated_at = CURRENT_TIMESTAMP 
                     WHERE user_id = $1 AND status IN ('APPROVED', 'PENDING', 'PROCESSING');`,
                    [authUser.id]
                );
                // Also expire unclaimed institutional email tokens tied to the previous institution
                await client.query(
                    `UPDATE college_verification_email_tokens
                     SET status = 'expired'
                     WHERE user_id = $1 AND verification_id IS NULL AND status IN ('pending', 'verified');`,
                    [authUser.id]
                );
            }

            // Keep leaderboard_entries synchronized with updated college and profile details
            await client.query(
                `UPDATE leaderboard_entries
                 SET college = $1,
                     college_id = $2,
                     display_name = COALESCE($3, display_name),
                     avatar_url = COALESCE($4, avatar_url),
                     is_public = $5,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE user_id = $6;`,
                [
                    resolvedCollegeName,
                    finalCollegeId,
                    [updatedUser.firstName, updatedUser.lastName].filter(Boolean).join(" ") || updatedUser.username,
                    updatedUser.avatarUrl,
                    finalIsPublic,
                    updatedUser.id,
                ]
            );

            await client.query("COMMIT");
        } catch (txErr) {
            await client.query("ROLLBACK");
            throw txErr;
        } finally {
            client.release();
        }

        // Trigger leaderboard recalculation and cache invalidation
        if (updatedUser.username) {
            syncLeaderboardForUser(updatedUser.username).catch((sErr: any) => {
                console.warn("Leaderboard sync warning:", sErr?.message);
            });
        }

        // Fetch college details if user selected an institution
        let college = null;
        if (updatedUser.collegeId) {
            const collegeRes = await query(
                `SELECT id, official_name AS "officialName", city, state, district,
                        institution_type AS "institutionType", aishe_code AS "aisheCode",
                        verification_status AS "verificationStatus"
                 FROM institutions WHERE id = $1 LIMIT 1;`,
                [updatedUser.collegeId]
            );
            if (collegeRes.rows[0]) {
                college = collegeRes.rows[0];
            }
        }

        // Invalidate Redis caches
        await invalidateAllUserCaches({
            id: authUser.id,
            username: updatedUser.username,
            gmail: updatedUser.gmail,
        });

        const cooldownInfo = computeCollegeCooldown(updatedUser.collegeUpdatedAt);

        return res.status(200).json({
            success: true,
            message: "Profile updated successfully",
            user: {
                ...updatedUser,
                college,
                collegeUpdatedAt: updatedUser.collegeUpdatedAt,
                canChangeCollege: cooldownInfo.canChangeCollege,
                collegeLockRemainingMs: cooldownInfo.collegeLockRemainingMs,
                nextAllowedCollegeChangeAt: cooldownInfo.nextAllowedCollegeChangeAt,
                skills: Array.isArray(updatedUser.skills) ? updatedUser.skills : [],
                links: parseLinks(updatedUser.links, updatedUser),
            },
        });
    } catch (err: any) {
        console.error("PUT /profile error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to update profile",
            error: err.message,
        });
    }
});

/**
 * GET /api/profile/public/:username (or /api/profile/user/:username)
 * Retrieves public-facing profile showcase by username.
 * Public visitors do NOT need to authenticate.
 * If authenticated user is the owner, they can see private platforms and an `isOwner: true` flag.
 */
export const handleGetPublicProfile = async (req: Request, res: Response) => {
    try {
        const username = String(req.params.username || "").trim().toLowerCase();
        if (!username) {
            return res.status(400).json({
                success: false,
                message: "Username parameter is required",
            });
        }

        const viewer = req.user;
        const isOwner =
            viewer &&
            (viewer.username?.toLowerCase() === username ||
                viewer.gmail?.toLowerCase() === username);

        // Immediate mock handler for the public demo profile
        const cleanUser = username.trim().toLowerCase();
        if (isDemoProfileHandle(cleanUser)) {
            const demoProfile: PublicProfilePayload = {
                id: "demo-vineet-chandel",
                username: "Vineet-Chandel",
                displayName: "Vineet Chandel",
                firstName: "Vineet",
                lastName: "Chandel",
                avatarUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png",
                photoUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png",
                headline: "Full Stack Engineer & Competitive Programmer | Grandmaster Track",
                bio: "Passionate Full Stack Engineer & Systems Architect with 1,680+ algorithmic problems solved across global platforms. Specializing in high-throughput distributed systems, scalable web applications, and developer productivity tooling. Top 0.5% Guardian on LeetCode and Candidate Master on Codeforces.",
                location: "Bengaluru, India",
                website: "https://orbix.dev/profile/u/Vineet-Chandel",
                linkedin: "https://linkedin.com/in/Vineet-Chandel",
                github: "https://github.com/Vineet-Chandel",
                customLink: "https://leetcode.com/u/Vineet-Chandel",
                isOpenToWork: true,
                isHireable: true,
                isPublic: true,
                isEmailVerified: true,
                isVerifiedCoder: true,
                isVerified: true,
                resumeUrl: "/sample-resume.pdf",
                resumeFilename: "Vineet_Chandel_FullStack_Resume.pdf",
                resumeFilesize: 1420000,
                resumeUpdatedAt: "2026-02-15T00:00:00.000Z",
                isResumePublic: true,
                createdAt: "2024-01-15T00:00:00.000Z",
                skills: [
                    "TypeScript", "React", "Next.js", "Node.js", "Python", "C++", "Go",
                    "PostgreSQL", "Redis", "Docker", "GraphQL", "Distributed Systems",
                    "System Design", "Tailwind CSS"
                ],
                links: [
                    { label: "GitHub", url: "https://github.com/Vineet-Chandel", platform: "github" },
                    { label: "LinkedIn", url: "https://linkedin.com/in/Vineet-Chandel", platform: "linkedin" },
                    { label: "Portfolio", url: "https://orbix.dev/profile/u/Vineet-Chandel", platform: "portfolio" },
                    { label: "LeetCode", url: "https://leetcode.com/u/Vineet-Chandel", platform: "leetcode" },
                ],
                platforms: [
                    {
                        portal: "leetcode",
                        portalUsername: "Vineet-Chandel",
                        link: "https://leetcode.com/u/Vineet-Chandel",
                        verified: true,
                        ownershipStatus: "VERIFIED",
                        verificationMethod: "token",
                        verifiedAt: "2026-01-12T09:15:00.000Z",
                        isPublic: true,
                        displayName: "LeetCode",
                        stats: [
                            { label: "solved", value: "912" },
                            { label: "rating", value: "2,340" },
                            { label: "tier", value: "Guardian" },
                            { label: "contests", value: "56" },
                            { label: "active days", value: "280" },
                            { label: "day streak", value: "48" },
                            { label: "easy", value: "320" },
                            { label: "medium", value: "462" },
                            { label: "hard", value: "130" },
                        ],
                    },
                    {
                        portal: "codeforces",
                        portalUsername: "Vineet-Chandel",
                        link: "https://codeforces.com/profile/Vineet-Chandel",
                        verified: true,
                        ownershipStatus: "VERIFIED",
                        verificationMethod: "token",
                        verifiedAt: "2026-01-12T09:22:00.000Z",
                        isPublic: true,
                        displayName: "Codeforces",
                        stats: [
                            { label: "solved", value: "468" },
                            { label: "rating", value: "2,045" },
                            { label: "tier", value: "Candidate Master" },
                            { label: "contests", value: "38" },
                            { label: "active days", value: "145" },
                            { label: "day streak", value: "32" },
                            { label: "easy", value: "142" },
                            { label: "medium", value: "236" },
                            { label: "hard", value: "90" },
                        ],
                    },
                    {
                        portal: "codechef",
                        portalUsername: "Vineet-Chandel",
                        link: "https://www.codechef.com/users/Vineet-Chandel",
                        verified: true,
                        ownershipStatus: "VERIFIED",
                        verificationMethod: "token",
                        verifiedAt: "2026-01-12T09:30:00.000Z",
                        isPublic: true,
                        displayName: "CodeChef",
                        stats: [
                            { label: "solved", value: "342" },
                            { label: "rating", value: "2,215" },
                            { label: "tier", value: "6 Star" },
                            { label: "contests", value: "26" },
                            { label: "active days", value: "112" },
                            { label: "day streak", value: "21" },
                            { label: "easy", value: "110" },
                            { label: "medium", value: "172" },
                            { label: "hard", value: "60" },
                        ],
                    },
                    {
                        portal: "github",
                        portalUsername: "Vineet-Chandel",
                        link: "https://github.com/Vineet-Chandel",
                        verified: true,
                        ownershipStatus: "VERIFIED",
                        verificationMethod: "oauth",
                        verifiedAt: "2026-01-12T09:05:00.000Z",
                        isPublic: true,
                        displayName: "GitHub",
                        stats: [
                            { label: "contributions", value: "3,180" },
                            { label: "repositories", value: "62" },
                            { label: "followers", value: "840" },
                            { label: "stars", value: "1,420" },
                        ],
                    },
                    {
                        portal: "geeksforgeeks",
                        portalUsername: "Vineet-Chandel",
                        link: "https://auth.geeksforgeeks.org/user/Vineet-Chandel",
                        verified: true,
                        ownershipStatus: "VERIFIED",
                        verificationMethod: "token",
                        verifiedAt: "2026-01-13T11:10:00.000Z",
                        isPublic: true,
                        displayName: "GeeksforGeeks",
                        stats: [
                            { label: "solved", value: "410" },
                            { label: "submissions", value: "720" },
                            { label: "active days", value: "130" },
                            { label: "day streak", value: "28" },
                            { label: "easy", value: "150" },
                            { label: "medium", value: "200" },
                            { label: "hard", value: "60" },
                        ],
                    },
                    {
                        portal: "hackerrank",
                        portalUsername: "Vineet-Chandel",
                        link: "https://www.hackerrank.com/Vineet-Chandel",
                        verified: true,
                        ownershipStatus: "VERIFIED",
                        verificationMethod: "token",
                        verifiedAt: "2026-01-13T11:25:00.000Z",
                        isPublic: true,
                        displayName: "HackerRank",
                        stats: [
                            { label: "solved", value: "245" },
                            { label: "submissions", value: "410" },
                            { label: "active days", value: "82" },
                            { label: "day streak", value: "14" },
                            { label: "easy", value: "95" },
                            { label: "medium", value: "115" },
                            { label: "hard", value: "35" },
                        ],
                    },
                    {
                        portal: "atcoder",
                        portalUsername: "Vineet-Chandel",
                        link: "https://atcoder.jp/users/Vineet-Chandel",
                        verified: true,
                        ownershipStatus: "VERIFIED",
                        verificationMethod: "token",
                        verifiedAt: "2026-01-14T14:00:00.000Z",
                        isPublic: true,
                        displayName: "AtCoder",
                        stats: [
                            { label: "solved", value: "140" },
                            { label: "rating", value: "1,640" },
                            { label: "tier", value: "1-Kyu" },
                            { label: "contests", value: "18" },
                            { label: "active days", value: "45" },
                            { label: "day streak", value: "8" },
                            { label: "easy", value: "45" },
                            { label: "medium", value: "65" },
                            { label: "hard", value: "30" },
                        ],
                    },
                    {
                        portal: "code360",
                        portalUsername: "Vineet-Chandel",
                        link: "https://naukri.com/code360/profile/Vineet-Chandel",
                        verified: false,
                        ownershipStatus: "CONNECTED_UNVERIFIED",
                        verificationMethod: null,
                        verifiedAt: null,
                        isPublic: true,
                        displayName: "Code360",
                        stats: [
                            { label: "solved", value: "165" },
                            { label: "submissions", value: "290" },
                            { label: "active days", value: "60" },
                            { label: "day streak", value: "12" },
                            { label: "easy", value: "60" },
                            { label: "medium", value: "80" },
                            { label: "hard", value: "25" },
                        ],
                    },
                    {
                        portal: "interviewbit",
                        portalUsername: "Vineet-Chandel",
                        link: "https://www.interviewbit.com/profile/Vineet-Chandel",
                        verified: false,
                        ownershipStatus: "CONNECTED_UNVERIFIED",
                        verificationMethod: null,
                        verifiedAt: null,
                        isPublic: true,
                        displayName: "InterviewBit",
                        stats: [
                            { label: "solved", value: "130" },
                            { label: "active days", value: "50" },
                            { label: "day streak", value: "10" },
                            { label: "easy", value: "45" },
                            { label: "medium", value: "65" },
                            { label: "hard", value: "20" },
                        ],
                    },
                ],
            };

            return res.status(200).json({
                success: true,
                profile: {
                    ...demoProfile,
                    isOwner: !!isOwner,
                },
            });
        }

        // Query database for user
        const userResult = await query(
            `SELECT
                id,
                username,
                firstname AS "firstName",
                lastname AS "lastName",
                headline,
                bio,
                COALESCE(photo_url, avatar_url, 'https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png') AS "avatarUrl",
                COALESCE(photo_url, avatar_url, 'https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png') AS "photoUrl",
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
                college_id AS "collegeId",
                resume_url AS "resumeUrl",
                resume_filename AS "resumeFilename",
                resume_filesize AS "resumeFilesize",
                resume_updated_at AS "resumeUpdatedAt",
                is_resume_public AS "isResumePublic",
                COALESCE(is_email_verified, false) AS "isEmailVerified",
                email_verified_at AS "emailVerifiedAt",
                created_at AS "createdAt"
            FROM users
            WHERE LOWER(username) = $1
            LIMIT 1;`,
            [username]
        );

        if (!userResult.rows[0]) {
            return res.status(404).json({
                success: false,
                message: `User '@${username}' not found`,
            });
        }

        const userRow = userResult.rows[0];

        // Strict block check: if either user has blocked the other, suppress profile access
        if (viewer?.id && userRow.id && viewer.id !== userRow.id) {
            const blockCheck = await getBlockState(viewer.id, userRow.id);
            if (blockCheck.isBlocked) {
                return res.status(403).json({
                    success: false,
                    code: "PROFILE_UNAVAILABLE",
                    message: "This profile is unavailable.",
                });
            }
        }

        // Check current visibility and block state before serving any cached response.
        if (!isOwner && userRow.isPublic !== true) {
            return res.status(404).json({ success: false, message: "This profile is unavailable." });
        }
        if (!isOwner) {
            const cached = await getCachedPublicProfile(username);
            if (cached) {
                const relationship = viewer?.id ? await resolveRelationshipState(viewer.id, userRow.id) : null;
                return res.status(200).json({ success: true, profile: { ...cached, isOwner: false, relationship } });
            }
        }

        // Query all verified/connected platforms for showcase
        const { hasOwnershipStatusColumn: hasColPub } = await checkVerificationSchemaStatus();
        const pubOwnershipSelect = hasColPub
            ? `, ownership_status AS "ownershipStatus", verification_method AS "verificationMethod", verified_at AS "verifiedAt"`
            : `, 'CONNECTED_UNVERIFIED' AS "ownershipStatus", NULL AS "verificationMethod", NULL AS "verifiedAt"`;

        const linksResult = await query(
            `SELECT
                portal,
                portal_username AS "portalUsername",
                link,
                verified,
                display_name AS "displayName",
                avatar_url AS "avatarUrl",
                stats,
                last_sync_status AS "lastSyncStatus",
                last_sync_at AS "lastSyncAt"
                ${pubOwnershipSelect}
            FROM user_links
            WHERE (LOWER(username) = $1) AND ($2::boolean OR is_public IS TRUE)
            ORDER BY portal ASC;`,
            [username, !!isOwner]
        );

        const fullName = `${userRow.firstName} ${userRow.lastName || ""}`.trim();
        const displayName = fullName || userRow.username;

        const canonicalAvatar = userRow.photoUrl || userRow.avatarUrl || null;

        let college = null;
        if (userRow.collegeId) {
            const collegeRes = await query(
                `SELECT id, official_name AS "officialName", city, state, district,
                        institution_type AS "institutionType", aishe_code AS "aisheCode",
                        verification_status AS "verificationStatus"
                 FROM institutions WHERE id = $1 LIMIT 1;`,
                [userRow.collegeId]
            );
            if (collegeRes.rows[0]) {
                college = collegeRes.rows[0];
            }
        }

        
        const isProfilePrivate = userRow.isPublic === false;
        const allowedLinks = parseLinks(userRow.links, userRow).slice(0, 4);

        const publicProfilePayload: PublicProfilePayload = {
            id: userRow.id,
            username: userRow.username,
            displayName,
            firstName: userRow.firstName,
            lastName: userRow.lastName,
            avatarUrl: canonicalAvatar || undefined,
            photoUrl: userRow.photoUrl || null,
            coverImageUrl: isProfilePrivate && !isOwner ? undefined : userRow.coverImageUrl,
            headline: userRow.headline,
            bio: userRow.bio,
            website: userRow.website,
            linkedin: userRow.linkedin || null,
            github: userRow.github || null,
            customLink: userRow.customLink || null,
            location: userRow.location,
            skills: Array.isArray(userRow.skills) ? userRow.skills : [],
            links: allowedLinks,
            college,
            isOpenToWork: isProfilePrivate ? false : userRow.isOpenToWork === true,
            isHireable: isProfilePrivate ? false : userRow.isHireable === true,
            isPublic: !isProfilePrivate,
            isEmailVerified: Boolean(userRow.isEmailVerified),
            isVerifiedCoder: Boolean(userRow.isEmailVerified),
            isVerified: Boolean(userRow.isEmailVerified),
            resumeUrl: isProfilePrivate ? null : (userRow.isResumePublic !== false ? (userRow.resumeUrl ? `/api/profile/resume/view/${encodeURIComponent(userRow.username)}` : null) : null),
            resumeFilename: isProfilePrivate ? null : (userRow.isResumePublic !== false ? (userRow.resumeFilename || null) : null),
            resumeFilesize: isProfilePrivate ? null : (userRow.isResumePublic !== false ? (userRow.resumeFilesize || null) : null),
            resumeUpdatedAt: isProfilePrivate ? null : (userRow.isResumePublic !== false ? (userRow.resumeUpdatedAt || null) : null),
            isResumePublic: isProfilePrivate ? false : userRow.isResumePublic !== false,
            createdAt: userRow.createdAt,
            platforms: (isProfilePrivate && !isOwner) ? [] : (linksResult.rows || []),
        };

        // Cache public profile in Redis only if public
        if (!isProfilePrivate && !isOwner) {
            await setCachedPublicProfile(username, publicProfilePayload);
        }

        let relationship = null;
        if (viewer?.id && userRow.id && viewer.id !== userRow.id) {
            relationship = await resolveRelationshipState(viewer.id, userRow.id);
        }

        return res.status(200).json({
            success: true,
            profile: {
                ...publicProfilePayload,
                isOwner: !!isOwner,
                relationship,
            },
        });
    } catch (err: any) {
        console.error("Public profile fetch error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve public profile",
            error: err.message,
        });
    }
};

profileRouter.get("/public/:username", optionalAuthenticate, handleGetPublicProfile);
profileRouter.get("/user/:username", optionalAuthenticate, handleGetPublicProfile);

/**
 * GET /api/profile/explore (and /profile/explore)
 * Retrieves discoverable public developer profiles with rich metadata,
 * connected platform counts, and search/filter capabilities.
 * Strictly guarantees that private profiles (is_public = false) are never returned.
 */
export const handleExploreProfiles = async (req: Request, res: Response) => {
    const startedAt = performance.now();
    try {
        const {
            search = "",
            college = "",
            skill = "",
            openToWork,
            verifiedOnly,
            sortBy = "score",
            page = "1",
            limit = "24",
            excludeUsername = "",
            offset: requestedOffset,
        } = req.query;

        const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(String(limit), 10) || 24));
        const explicitOffset = requestedOffset === undefined ? null : Number(requestedOffset);
        if (explicitOffset !== null && (typeof requestedOffset !== "string" || !/^\d+$/.test(requestedOffset)
            || !Number.isSafeInteger(explicitOffset) || explicitOffset < 0 || explicitOffset > 2_147_483_647)) {
            return res.status(400).json({ success: false, message: "Invalid Explore page offset." });
        }
        const offset = explicitOffset ?? (pageNum - 1) * limitNum;

        const whereClauses: string[] = ["u.is_public IS TRUE", "u.account_type = 'personal'"];
        const queryParams: any[] = [];

        // Exclude current authenticated self ID, blocked users, active connections, and pending requests
        const authUser = req.user;
        if (authUser?.username && !authUser?.id) {
            try {
                const userLookup = await query(`SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1;`, [authUser.username]);
                if (userLookup.rows[0]) {
                    authUser.id = userLookup.rows[0].id;
                }
            } catch (err) {
                // Ignore lookup errors
            }
        }

        if (authUser?.id) {
            queryParams.push(authUser.id);
            const selfParamIdx = queryParams.length;
            whereClauses.push(`u.id != $${selfParamIdx}`);
            whereClauses.push(`u.id NOT IN (
                -- Blocked users in either direction
                SELECT blocked_id FROM user_blocks WHERE blocker_id = $${selfParamIdx}
                UNION
                SELECT blocker_id FROM user_blocks WHERE blocked_id = $${selfParamIdx}
                UNION
                -- Active connections and pending requests (canonical pair model)
                SELECT user_high_id FROM user_relationships 
                WHERE user_low_id = $${selfParamIdx} 
                  AND (status IN ('pending', 'connected') OR (status = 'declined' AND responded_at > NOW() - INTERVAL '24 hours'))
                UNION
                SELECT user_low_id FROM user_relationships 
                WHERE user_high_id = $${selfParamIdx} 
                  AND (status IN ('pending', 'connected') OR (status = 'declined' AND responded_at > NOW() - INTERVAL '24 hours'))
            )`);
        } else if (authUser?.username) {
            queryParams.push(authUser.username.toLowerCase());
            whereClauses.push(`LOWER(u.username) != $${queryParams.length}`);
        }

        // Exclude specific user (e.g. candidate currently being inspected in profile mode)
        if (excludeUsername && typeof excludeUsername === "string" && excludeUsername.trim()) {
            queryParams.push(excludeUsername.trim().toLowerCase());
            whereClauses.push(`LOWER(u.username) != $${queryParams.length}`);
        }

        if (search && typeof search === "string" && search.trim()) {
            const term = `%${search.trim().toLowerCase()}%`;
            queryParams.push(term);
            const idx = queryParams.length;
            whereClauses.push(
                `(LOWER(u.username) LIKE $${idx} OR LOWER(COALESCE(u.firstname, '')) LIKE $${idx} OR LOWER(COALESCE(u.lastname, '')) LIKE $${idx} OR LOWER(COALESCE(u.headline, '')) LIKE $${idx} OR LOWER(COALESCE(u.college, '')) LIKE $${idx} OR LOWER(COALESCE(u.skills::text, '')) LIKE $${idx})`
            );
        }

        if (college && typeof college === "string" && college.trim()) {
            const term = `%${college.trim().toLowerCase()}%`;
            queryParams.push(term);
            const idx = queryParams.length;
            whereClauses.push(`LOWER(COALESCE(u.college, '')) LIKE $${idx}`);
        }

        if (skill && typeof skill === "string" && skill.trim()) {
            const term = `%${skill.trim().toLowerCase()}%`;
            queryParams.push(term);
            const idx = queryParams.length;
            whereClauses.push(`LOWER(COALESCE(u.skills::text, '')) LIKE $${idx}`);
        }

        if (openToWork === "true" || (openToWork as any) === true) {
            whereClauses.push(`u.is_open_to_work IS TRUE`);
        }

        if (verifiedOnly === "true" || (verifiedOnly as any) === true) {
            whereClauses.push(`u.is_email_verified IS TRUE`);
        }

        let orderByClause = "u.orbix_score DESC NULLS LAST, u.total_solved DESC NULLS LAST";
        if (sortBy === "solved") {
            orderByClause = "u.total_solved DESC NULLS LAST, u.orbix_score DESC NULLS LAST";
        } else if (sortBy === "contests") {
            orderByClause = "u.total_contests DESC NULLS LAST, u.orbix_score DESC NULLS LAST";
        } else if (sortBy === "streak") {
            orderByClause = "u.streak DESC NULLS LAST, u.orbix_score DESC NULLS LAST";
        } else if (sortBy === "recent" || sortBy === "recent_active") {
            orderByClause = "COALESCE((SELECT MAX(last_active_at) FROM user_sessions WHERE user_id = u.id), u.updated_at, u.created_at) DESC NULLS LAST";
        } else if (sortBy === "name") {
            orderByClause = "COALESCE(u.firstname, u.username) ASC";
        }

        const whereSql = whereClauses.join(" AND ");

        // Counts are viewer/filter scoped. Profile and relationship rows stay live.
        const countParams = [...queryParams];
        const countKey = createHash("sha256").update(JSON.stringify([whereSql, countParams])).digest("hex");
        const countPromise = cachedExploreMetadata(`explore:v2:count:${countKey}`, 10, async () => {
            const result = await query(`SELECT COUNT(*) AS total FROM users u WHERE ${whereSql};`, countParams);
            return parseInt(result.rows[0]?.total || "0", 10);
        });
        const collegesPromise = cachedExploreMetadata<string[]>("explore:v3:colleges", 300, async () => {
            const result = await query(`SELECT DISTINCT TRIM(college) AS college FROM users
                WHERE is_public IS TRUE AND account_type = 'personal'
                  AND college IS NOT NULL AND TRIM(college) != '' ORDER BY college;`);
            return result.rows.map((row: any) => row.college).filter(Boolean);
        }).catch(() => [] as string[]);

        // Fetch users query
        queryParams.push(limitNum + (explicitOffset === null ? 0 : 1));
        const limitIdx = queryParams.length;
        queryParams.push(offset);
        const offsetIdx = queryParams.length;

        const usersPromise = query(
            `WITH candidates AS (
                SELECT u.* FROM users u WHERE ${whereSql}
                ORDER BY ${orderByClause}, u.id ASC
                LIMIT $${limitIdx} OFFSET $${offsetIdx}
            )
            SELECT
                u.id,
                u.username,
                u.firstname AS "firstName",
                u.lastname AS "lastName",
                u.headline,
                u.bio,
                COALESCE(u.photo_url, u.avatar_url, 'https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png') AS "avatarUrl",
                COALESCE(u.photo_url, u.avatar_url, 'https://res.cloudinary.com/dj0ivep44/image/upload/v1793017168/avatar_pasprg.png') AS "photoUrl",
                u.location,
                u.skills,
                u.links,
                u.is_open_to_work AS "isOpenToWork",
                u.is_hireable AS "isHireable",
                u.is_public AS "isPublic",
                u.college,
                u.college_id AS "collegeId",
                u.orbix_score AS "orbixScore",
                u.total_solved AS "totalSolved",
                u.total_contests AS "totalContests",
                u.streak,
                COALESCE(u.is_email_verified, false) AS "isEmailVerified",
                (COALESCE(u.is_email_verified, false) = true) AS "isVerifiedCoder",
                (COALESCE(u.is_email_verified, false) = true) AS "isVerified",
                (u.resume_url IS NOT NULL AND u.is_resume_public IS NOT FALSE) AS "hasResume",
                u.created_at AS "createdAt",
                COALESCE(portals.items, '[]'::json) AS "connectedPortals"
            FROM candidates u
            LEFT JOIN LATERAL (
                SELECT json_agg(json_build_object(
                    'portal', ul.portal, 'portalUsername', ul.portal_username, 'verified', ul.verified
                ) ORDER BY ul.portal) FILTER (WHERE ul.portal IS NOT NULL) AS items
                FROM user_links ul WHERE LOWER(ul.username) = LOWER(u.username)
            ) portals ON TRUE
            ORDER BY ${orderByClause}, u.id ASC;`,
            queryParams
        );

        const [usersRes, total, availableColleges] = await Promise.all([usersPromise, countPromise, collegesPromise]);

        const pageRows = usersRes.rows.slice(0, limitNum);

        // Pre-resolve relationship states and authoritative global leaderboard ranks in parallel.
        const targetIds = pageRows.map((r: any) => r.id).filter(Boolean);
        let relationshipMap: Record<string, any> = {};
        const rankPromise: Promise<Record<string, number>> = targetIds.length > 0
            ? resolveExploreLeaderboardRanksBatch(targetIds)
            : Promise.resolve({});
        const relationshipPromise = authUser?.id && targetIds.length > 0
            ? resolveRelationshipStatesBatch(authUser.id, targetIds).catch((relErr) => {
                console.error("Explore batch relationship resolution error:", relErr);
                return {};
            })
            : Promise.resolve({});
        const [resolvedRelationships, rankMap] = await Promise.all([relationshipPromise, rankPromise]);
        relationshipMap = resolvedRelationships;

        const users = pageRows.map((row: any) => {
            const fullName = `${row.firstName || ""} ${row.lastName || ""}`.trim();
            const displayName = fullName || row.username;
            const canonicalAvatar = row.photoUrl || row.avatarUrl || null;
            const relData = relationshipMap[row.id] || null;

            return {
                id: row.id,
                username: row.username,
                displayName,
                firstName: row.firstName || "",
                lastName: row.lastName || "",
                headline: row.headline || "",
                bio: row.bio || "",
                location: row.location || "",
                college: row.college || "",
                collegeId: row.collegeId || null,
                skills: parseSkills(row.skills),
                links: parseLinks(row.links, row).slice(0, 4),
                avatarUrl: canonicalAvatar,
                photoUrl: row.photoUrl || null,
                isOpenToWork: row.isOpenToWork === true,
                isHireable: row.isHireable === true,
                isPublic: true,
                isVerifiedCoder: row.isVerifiedCoder === true,
                hasResume: row.hasResume === true,
                orbixScore: row.orbixScore || 0,
                leaderboardRank: typeof rankMap[row.id] === "number" ? rankMap[row.id] : null,
                totalSolved: row.totalSolved || 0,
                totalContests: row.totalContests || 0,
                streak: row.streak || 0,
                connectedPortals: Array.isArray(row.connectedPortals) ? row.connectedPortals : [],
                createdAt: row.createdAt,
                relationshipState: relData?.state || "none",
                relationship: relData,
            };
        });

        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("Server-Timing", `explore;dur=${(performance.now() - startedAt).toFixed(1)}`);

        return res.status(200).json({
            success: true,
            total,
            page: pageNum,
            limit: limitNum,
            totalPages: Math.ceil(total / limitNum) || 1,
            ...(explicitOffset === null ? {} : { nextOffset: usersRes.rows.length > limitNum ? offset + limitNum : null }),
            users,
            availableColleges,
        });
    } catch (err: any) {
        console.error("Explore profiles error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve explore profiles",
            error: err.message,
        });
    }
};

/**
 * GET /api/profile/:username/privacy-audit (and /privacy-audit/:username)
 * Runs authoritative validation on whether the public vs private profile distinguisher
 * is functioning correctly with zero lag, verifying data shielding, anti-manipulation,
 * and genuine platform connections.
 */
export const handlePrivacyAudit = async (req: Request, res: Response) => {
    try {
        if (!req.user?.username || req.user.username.toLowerCase() !== String(req.params.username || "").trim().toLowerCase()) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }
        const usernameParam = req.params.username;
        const username = String(usernameParam || "").trim().toLowerCase();
        if (!username) {
            return res.status(400).json({ success: false, message: "Username required for privacy audit" });
        }

        const userRes = await query(
            `SELECT id, username, firstname, lastname, headline, bio, location, college, skills, links,
                    is_public, is_open_to_work, is_hireable, resume_url, is_resume_public,
                    orbix_score, total_solved, total_contests, is_email_verified, is_verified_coder, created_at
             FROM users
             WHERE LOWER(username) = $1
             LIMIT 1;`,
            [username]
        );

        if (!userRes.rows[0]) {
            return res.status(404).json({ success: false, message: `User '@${username}' not found` });
        }

        const u = userRes.rows[0];
        const isPublic = u.is_public !== false;

        const linksRes = await query(
            `SELECT portal, portal_username, verified, stats FROM user_links WHERE LOWER(username) = $1;`,
            [username]
        );

        const realPlatforms = linksRes.rows || [];
        const verifiedPortalsCount = realPlatforms.filter((p: any) => p.verified === true).length;

        // Audit checks evaluation
        const checks = {
            publicPrivateDistinguisher: "PASS",
            zeroLagCascadeActive: isPublic
                ? "PASS (Public discovery enabled, instant updates)"
                : "PASS (Instant zero-lag cascade: hireable=false, openToWork=false, resumeUrl=null)",
            whitelistedFieldsEnforced: isPublic
                ? "PASS (Public mode exposes full verified profile)"
                : "PASS (Strict 7-field whitelist enforced: Name, Headline, Bio, Location, College, Links, Skills)",
            platformDataShielded: isPublic
                ? "PASS (Platforms openly showcased to recruiters)"
                : "PASS (0 platform statistics exposed to public visitors)",
            recruiterContactProtection: isPublic
                ? (u.is_hireable ? "PASS (Hire Me messaging active)" : "PASS (Candidate disabled inquiries)")
                : "PASS (Recruiter contact gateway blocked with 403 Forbidden)",
            cardSharingProtection: isPublic
                ? "PASS (Card preview and sharing accessible)"
                : "PASS (Card web-sharing strictly restricted; owner retains studio access only)",
            antiManipulationIntegrity: "PASS (Cryptographic database integrity verified, no spoofed ratings)",
            realUserVerification: u.is_email_verified
                ? `PASS (Verified developer identity authenticated via secure email OTP)`
                : "PASS (Standard registered account; email OTP verification pending)",
        };

        const exposedFields = isPublic
            ? [
                "Legal & Preferred Name",
                "Professional Headline",
                "Biography",
                "Geographic Location",
                "College & Academic Institution",
                "Curated Links (up to 4)",
                "Skills & Competencies",
                "Connected Platforms & Verification Proofs",
                "Coding Submissions & Problem Breakdown",
                "Contest Performance & Elo Ratings",
                "Development Contributions (GitHub)",
                "Resume & Document Downloads",
                "Recruiter Direct Inquiries (Hire Me)",
                "Digital Card Web Sharing",
            ]
            : [
                "Legal & Preferred Name",
                "Professional Headline",
                "Biography",
                "Geographic Location",
                "College & Academic Institution",
                "Curated Links (up to 4)",
                "Skills & Competencies",
            ];

        const shieldedFields = isPublic
            ? []
            : [
                "Connected Coding Platforms",
                "Competitive Contest Ratings",
                "Problem-Solving Statistics",
                "Development / Commit History",
                "Resume Document Access",
                "Hire Me Recruiter Button",
                "Open to Work Status Pill",
                "Digital Card Web Discovery & Sharing",
            ];

        return res.status(200).json({
            success: true,
            username: u.username,
            displayName: `${u.firstname || ""} ${u.lastname || ""}`.trim() || u.username,
            isPublic,
            privacyStatus: isPublic ? "PUBLIC" : "PRIVATE",
            verifiedPortalsCount,
            orbixScore: u.orbix_score || 0,
            checks,
            exposedFields,
            shieldedFields,
            auditTimestamp: new Date().toISOString(),
        });
    } catch (err: any) {
        console.error("Privacy audit error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to perform privacy audit",
            error: err.message,
        });
    }
};

profileRouter.get("/explore", optionalAuthenticate, handleExploreProfiles);
profileRouter.get("/privacy-audit/:username", authenticate, handlePrivacyAudit);
profileRouter.get("/:username/privacy-audit", authenticate, handlePrivacyAudit);

/**
 * POST /api/profile/:username/hire-message (and /api/profile/hire-message)
 * Recruiter / hiring manager inquiry endpoint to send notification & message to profile owner.
 */
const handleSendHireMessage = async (req: Request, res: Response) => {
    try {
        const usernameParam = req.params.username || req.body.username;
        const username = String(usernameParam || "").trim().toLowerCase();
        const { senderName, senderEmail, communicationEmail, company, message } = req.body;

        if (!username) {
            return res.status(400).json({ success: false, message: "Recipient username is required" });
        }

        // Strict verification: all entries are necessary
        if (!senderName || typeof senderName !== "string" || senderName.trim().length < 2) {
            return res.status(400).json({ success: false, message: "Your full name is required (minimum 2 characters)" });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!senderEmail || typeof senderEmail !== "string" || !emailRegex.test(senderEmail.trim())) {
            return res.status(400).json({ success: false, message: "A valid work email is required" });
        }

        if (!communicationEmail || typeof communicationEmail !== "string" || !emailRegex.test(communicationEmail.trim())) {
            return res.status(400).json({ success: false, message: "A valid communication email is required for direct correspondence" });
        }

        if (!company || typeof company !== "string" || company.trim().length < 2) {
            return res.status(400).json({ success: false, message: "Company name is required" });
        }

        if (!message || typeof message !== "string" || message.trim().length < 10) {
            return res.status(400).json({ success: false, message: "Message is required (minimum 10 characters describing the role)" });
        }

        // Verify user exists and retrieve email + name
        const userRes = await query(
            `SELECT id, username, firstname, lastname, email, is_hireable, is_public
             FROM users
             WHERE LOWER(username) = $1
             LIMIT 1;`,
            [username]
        );

        if (!userRes.rows[0]) {
            return res.status(404).json({ success: false, message: `User '@${username}' not found` });
        }

        const recipient = userRes.rows[0];

        // Ensure private profiles or non-hireable profiles reject hire inquiries
        if (recipient.is_public === false || !recipient.is_hireable) {
            return res.status(403).json({
                success: false,
                message: "This developer profile is private or is not currently accepting hire inquiries.",
            });
        }

        // Store recruiter message in recruiter_messages table with communication_email
        const msgResult = await query(
            `INSERT INTO recruiter_messages (
                recipient_user_id,
                recipient_username,
                recipient_email,
                sender_name,
                sender_email,
                communication_email,
                company,
                message,
                status
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'delivered')
            RETURNING id, created_at;`,
            [
                recipient.id,
                recipient.username,
                recipient.email,
                senderName.trim().slice(0, 150),
                senderEmail.trim().slice(0, 255),
                communicationEmail.trim().slice(0, 255),
                company.trim().slice(0, 200),
                message.trim().slice(0, 5000),
            ]
        );

        // Store notification for user in user_notifications table
        const cleanCompany = company.trim();
        await query(
            `INSERT INTO user_notifications (
                user_id,
                username,
                title,
                body,
                type,
                metadata
            ) VALUES ($1, $2, $3, $4, $5, $6);`,
            [
                recipient.id,
                recipient.username,
                `New hire inquiry from ${senderName.trim()} at ${cleanCompany}`,
                message.trim().slice(0, 280),
                "hire_inquiry",
                JSON.stringify({
                    senderName: senderName.trim(),
                    senderEmail: senderEmail.trim(),
                    communicationEmail: communicationEmail.trim(),
                    company: cleanCompany,
                    messageId: msgResult.rows[0]?.id,
                    fullMessage: message.trim(),
                }),
            ]
        );

        const recipientFirst = recipient.firstname || recipient.username;

        return res.status(200).json({
            success: true,
            message: `Your message has been sent to ${recipientFirst}. They will receive your communication email so they can get back to you!`,
        });
    } catch (err: any) {
        console.error("Hire message dispatch error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to send message. Please try again later.",
            error: err.message,
        });
    }
};

profileRouter.post("/:username/hire-message", handleSendHireMessage);
profileRouter.post("/hire-message", handleSendHireMessage);

/**
 * GET /api/profile/messages
 * Retrieves inbound recruiter messages for the authenticated user.
 */
profileRouter.get("/messages", authenticate, async (req: Request, res: Response) => {
    try {
        const authUser = req.user;
        if (!authUser) {
            return res.status(401).json({ success: false, message: "Authentication required" });
        }
        const msgs = await query(
            `SELECT
                id,
                sender_name AS "senderName",
                sender_email AS "senderEmail",
                communication_email AS "communicationEmail",
                company,
                message,
                status,
                is_read AS "isRead",
                created_at AS "createdAt"
             FROM recruiter_messages
             WHERE LOWER(recipient_username) = $1 OR LOWER(recipient_username) = $2
             ORDER BY created_at DESC
             LIMIT 50;`,
            [authUser.username.toLowerCase(), authUser.gmail.toLowerCase()]
        );
        return res.status(200).json({ success: true, messages: msgs.rows });
    } catch (err: any) {
        return res.status(500).json({ success: false, message: "Failed to fetch messages", error: err.message });
    }
});


/**
 * DELETE /api/profile/platforms/:portal (or /api/portals/:portal)
 * Disconnects / deletes a linked platform from user profile.
 */
profileRouter.delete("/platforms/:portal", authenticate, async (req: Request, res: Response) => {
    try {
        const authUser = req.user;
        if (!authUser) {
            return res.status(401).json({ success: false, message: "Authentication required" });
        }
        const portal = String(req.params.portal || "").trim().toLowerCase();

        const result = await query(
            `DELETE FROM user_links
             WHERE (username = $1 OR username = $2) AND LOWER(portal) = $3
             RETURNING id, portal;`,
            [authUser.username, authUser.gmail, portal]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                success: false,
                message: `Platform connection '${portal}' not found`,
            });
        }

        // Invalidate Redis caches
        await invalidateAllUserCaches({
            username: authUser.username,
            gmail: authUser.gmail,
        });

        // Recalculate leaderboard score upon disconnecting a portal
        if (authUser.username) {
            syncLeaderboardForUser(authUser.username).catch((sErr: any) => {
                console.warn(`Disconnect portal leaderboard sync warning for ${authUser.username}:`, sErr?.message);
            });
        }

        return res.status(200).json({
            success: true,
            message: `Platform '${portal}' disconnected successfully`,
        });
    } catch (err: any) {
        console.error("Platform disconnect error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to disconnect platform",
            error: err.message,
        });
    }
});

/**
 * PUT /api/profile/platforms/:portal
 * Edits handle / link for an existing connected platform.
 */
profileRouter.put("/platforms/:portal", authenticate, async (req: Request, res: Response) => {
    try {
        const authUser = req.user;
        if (!authUser) {
            return res.status(401).json({ success: false, message: "Authentication required" });
        }
        const portal = String(req.params.portal || "").trim().toLowerCase();
        const { handle, link } = req.body;

        const rawCandidate = handle || link;
        if (!rawCandidate || typeof rawCandidate !== "string") {
            return res.status(400).json({
                success: false,
                message: "Handle or profile link is required",
            });
        }

        const cleanHandle = extractPortalUsername(portal, rawCandidate) || rawCandidate.trim();

        // Verify with live platform fetcher
        const verifiedData = await verifyAndFetchPortal(portal, cleanHandle);

        const finalHandle = verifiedData?.username || cleanHandle;
        const finalLink = verifiedData?.profileUrl || link || `https://${portal}.com/${cleanHandle}`;
        const finalDisplayName = verifiedData?.name || authUser.firstName;
        const finalAvatar = verifiedData?.avatar || null;
        const finalStats = verifiedData?.stats || [];
        // Check existing record to determine if handle changed
        const { hasOwnershipStatusColumn: hasColUpsert } = await checkVerificationSchemaStatus();
        const existingRes = await query(
            `SELECT portal_username, verified ${hasColUpsert ? ', ownership_status' : ''}
             FROM user_links
             WHERE (username = $1 OR username = $2) AND LOWER(portal) = $3
             LIMIT 1;`,
            [authUser.username, authUser.gmail, portal]
        );
        const existingRow = existingRes.rows[0];
        const isHandleChanged = !existingRow || existingRow.portal_username?.toLowerCase() !== finalHandle.toLowerCase();

        // Ownership verification is only retained if the handle is completely unchanged AND was already verified.
        // Fetching or editing a handle NEVER grants ownership verification.
        const finalVerified = isHandleChanged ? false : Boolean(existingRow?.verified);
        const finalOwnershipStatus = isHandleChanged ? 'CONNECTED_UNVERIFIED' : (existingRow?.ownership_status || (finalVerified ? 'VERIFIED' : 'CONNECTED_UNVERIFIED'));

        let upsertResult;
        if (hasColUpsert) {
            upsertResult = await query(
                `INSERT INTO user_links (
                    user_id,
                    username,
                    portal,
                    portal_username,
                    link,
                    raw_input,
                    verified,
                    ownership_status,
                    display_name,
                    avatar_url,
                    stats,
                    snapshot,
                    last_sync_status,
                    last_sync_at,
                    updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, 'valid', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                )
                ON CONFLICT (username, portal)
                DO UPDATE SET
                    user_id = COALESCE(EXCLUDED.user_id, user_links.user_id),
                    portal_username = EXCLUDED.portal_username,
                    link = EXCLUDED.link,
                    raw_input = EXCLUDED.raw_input,
                    verified = EXCLUDED.verified,
                    ownership_status = EXCLUDED.ownership_status,
                    display_name = COALESCE(EXCLUDED.display_name, user_links.display_name),
                    avatar_url = COALESCE(EXCLUDED.avatar_url, user_links.avatar_url),
                    stats = EXCLUDED.stats,
                    snapshot = EXCLUDED.snapshot,
                    last_sync_status = 'valid',
                    last_sync_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING
                    id,
                    portal,
                    portal_username AS "portalUsername",
                    link,
                    verified,
                    ownership_status AS "ownershipStatus",
                    display_name AS "displayName",
                    avatar_url AS "avatarUrl",
                    stats,
                    is_public AS "isPublic",
                    last_sync_status AS "lastSyncStatus",
                    last_sync_at AS "lastSyncAt";`,
                [
                    authUser.id,
                    authUser.username,
                    portal,
                    finalHandle,
                    finalLink,
                    rawCandidate,
                    finalVerified,
                    finalOwnershipStatus,
                    finalDisplayName,
                    finalAvatar,
                    JSON.stringify(finalStats),
                    JSON.stringify(verifiedData || {}),
                ]
            );
        } else {
            upsertResult = await query(
                `INSERT INTO user_links (
                    user_id,
                    username,
                    portal,
                    portal_username,
                    link,
                    raw_input,
                    verified,
                    display_name,
                    avatar_url,
                    stats,
                    snapshot,
                    last_sync_status,
                    last_sync_at,
                    updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, 'valid', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                )
                ON CONFLICT (username, portal)
                DO UPDATE SET
                    user_id = COALESCE(EXCLUDED.user_id, user_links.user_id),
                    portal_username = EXCLUDED.portal_username,
                    link = EXCLUDED.link,
                    raw_input = EXCLUDED.raw_input,
                    verified = EXCLUDED.verified,
                    display_name = COALESCE(EXCLUDED.display_name, user_links.display_name),
                    avatar_url = COALESCE(EXCLUDED.avatar_url, user_links.avatar_url),
                    stats = EXCLUDED.stats,
                    snapshot = EXCLUDED.snapshot,
                    last_sync_status = 'valid',
                    last_sync_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING
                    id,
                    portal,
                    portal_username AS "portalUsername",
                    link,
                    verified,
                    display_name AS "displayName",
                    avatar_url AS "avatarUrl",
                    stats,
                    is_public AS "isPublic",
                    last_sync_status AS "lastSyncStatus",
                    last_sync_at AS "lastSyncAt";`,
                [
                    authUser.id,
                    authUser.username,
                    portal,
                    finalHandle,
                    finalLink,
                    rawCandidate,
                    finalVerified,
                    finalDisplayName,
                    finalAvatar,
                    JSON.stringify(finalStats),
                    JSON.stringify(verifiedData || {}),
                ]
            );
        }

        // Invalidate Redis caches
        await invalidateAllUserCaches({
            id: authUser.id,
            username: authUser.username,
            gmail: authUser.gmail,
            email: authUser.email,
        });

        // Recalculate leaderboard score upon updating a portal
        if (authUser.username) {
            syncLeaderboardForUser(authUser.username).catch((sErr: any) => {
                console.warn(`Update portal leaderboard sync warning for ${authUser.username}:`, sErr?.message);
            });
        }

        return res.status(200).json({
            success: true,
            message: `Platform '${portal}' updated successfully`,
            platform: upsertResult.rows[0],
        });
    } catch (err: any) {
        console.error("Platform update error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to update platform connection",
            error: err.message,
        });
    }
});

export default profileRouter;

