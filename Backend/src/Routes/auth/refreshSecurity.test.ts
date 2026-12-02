import { test, describe, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import cookieParser from "cookie-parser";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { pool } from "../../database/client.js";
import redis from "../../redis/client.js";
import { resolveAuthenticatedUser } from "../../middlewares/auth.middleware.js";

const JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-at-least-32-chars-long";
process.env.JWT_SECRET = JWT_SECRET;

const { default: authRouter } = await import("./auth.js");
const { oauthRouter } = await import("./oauthRoutes.js");
const { default: manageAccountsRouter } = await import("../account/manageAccountsRoutes.js");

const PERSONAL_USER_ID = "11111111-1111-4111-8111-111111111111";
const CLUB_USER_ID = "22222222-2222-4222-8222-222222222222";
const PERSONAL_SESSION_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CLUB_SESSION_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REVOKED_SESSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const EXPIRED_SESSION_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const REDIS_REVOKED_SESSION_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

interface MockUserRow {
    id: string;
    firstName: string;
    middleName: string | null;
    lastName: string;
    gmail: string;
    username: string;
    termsAccepted: boolean;
    accountType: "personal" | "club";
    headline: string | null;
    bio: string | null;
    avatarUrl: string | null;
    photoUrl: string | null;
    previousPhotoUrl: string | null;
    hasPreviousPhoto: boolean;
    coverImageUrl: string | null;
    website: string | null;
    linkedin: string | null;
    github: string | null;
    customLink: string | null;
    location: string | null;
    skills: string[];
    links: Record<string, any>;
    isEmailVerified: boolean;
    emailVerifiedAt: string | null;
    isVerifiedCoder: boolean;
    isVerified: boolean;
    isTwoFactorEnabled: boolean;
    twoFactorEnabledAt: string | null;
    createdAt: string;
}

interface MockSessionRow {
    user_id: string;
    session_id: string;
    status: string;
    expires_at: Date;
    revoked_at: Date | null;
}

function buildUserRow(overrides: Partial<MockUserRow> = {}): MockUserRow {
    return {
        id: PERSONAL_USER_ID,
        firstName: "Alice",
        middleName: null,
        lastName: "Coder",
        gmail: "alice@example.com",
        username: "alice",
        termsAccepted: true,
        accountType: "personal",
        headline: null,
        bio: null,
        avatarUrl: null,
        photoUrl: null,
        previousPhotoUrl: null,
        hasPreviousPhoto: false,
        coverImageUrl: null,
        website: null,
        linkedin: null,
        github: null,
        customLink: null,
        location: null,
        skills: ["TypeScript"],
        links: {},
        isEmailVerified: true,
        emailVerifiedAt: new Date().toISOString(),
        isVerifiedCoder: true,
        isVerified: true,
        isTwoFactorEnabled: false,
        twoFactorEnabledAt: null,
        createdAt: new Date().toISOString(),
        ...overrides,
    };
}

function unsignedJwt(payload: Record<string, any>): string {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${header}.${body}.`;
}

describe("SEC-01 Refresh Endpoint & Session-Owner Security", () => {
    const originalPoolQuery = pool.query.bind(pool);
    const originalPoolConnect = pool.connect.bind(pool);
    const originalRedisGet = redis.get.bind(redis);
    const originalRedisSet = redis.set.bind(redis);
    const originalRedisDel = redis.del.bind(redis);
    const originalRedisMget = redis.mget.bind(redis);
    const originalRedisHset = redis.hset.bind(redis);
    const originalRedisHdel = redis.hdel.bind(redis);
    const originalRedisHgetall = redis.hgetall.bind(redis);
    const originalRedisExpire = redis.expire.bind(redis);

    let server: http.Server;
    let baseUrl = "";

    let usersById = new Map<string, MockUserRow>();
    let sessionsById = new Map<string, MockSessionRow>();
    let redisStore = new Map<string, string>();
    let executedQueries: Array<{ sql: string; values: any[] }> = [];
    let securityEvents: Array<{ userId: string; eventType: string; sessionId: string | null }> = [];
    let revokedSessionsCalled: Array<{ userId: string; sessionId: string }> = [];

    before(async () => {
        const app = express();
        app.use(cookieParser());
        app.use(express.json());
        const apiRouter = express.Router();
        apiRouter.use("/auth", authRouter);
        apiRouter.use("/auth", oauthRouter);
        apiRouter.use("/settings/manage-account", manageAccountsRouter);
        apiRouter.use("/", authRouter);
        app.use("/api", apiRouter);

        await new Promise<void>((resolve) => {
            server = app.listen(0, "127.0.0.1", () => {
                const addr = server.address();
                if (addr && typeof addr === "object") {
                    baseUrl = `http://127.0.0.1:${addr.port}`;
                }
                resolve();
            });
        });
    });

    beforeEach(() => {
        executedQueries = [];
        securityEvents = [];
        revokedSessionsCalled = [];
        redisStore = new Map<string, string>();
        usersById = new Map<string, MockUserRow>([
            [PERSONAL_USER_ID, buildUserRow()],
            [
                CLUB_USER_ID,
                buildUserRow({
                    id: CLUB_USER_ID,
                    firstName: "Robotics Club",
                    lastName: "Club",
                    gmail: "robotics@club.orbix",
                    username: "robotics-club",
                    accountType: "club",
                }),
            ],
        ]);
        const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        const past = new Date(Date.now() - 60 * 60 * 1000);
        sessionsById = new Map<string, MockSessionRow>([
            [
                PERSONAL_SESSION_ID,
                {
                    user_id: PERSONAL_USER_ID,
                    session_id: PERSONAL_SESSION_ID,
                    status: "active",
                    expires_at: future,
                    revoked_at: null,
                },
            ],
            [
                CLUB_SESSION_ID,
                {
                    user_id: CLUB_USER_ID,
                    session_id: CLUB_SESSION_ID,
                    status: "active",
                    expires_at: future,
                    revoked_at: null,
                },
            ],
            [
                REVOKED_SESSION_ID,
                {
                    user_id: PERSONAL_USER_ID,
                    session_id: REVOKED_SESSION_ID,
                    status: "revoked",
                    expires_at: future,
                    revoked_at: new Date(),
                },
            ],
            [
                EXPIRED_SESSION_ID,
                {
                    user_id: PERSONAL_USER_ID,
                    session_id: EXPIRED_SESSION_ID,
                    status: "active",
                    expires_at: past,
                    revoked_at: null,
                },
            ],
            [
                REDIS_REVOKED_SESSION_ID,
                {
                    user_id: PERSONAL_USER_ID,
                    session_id: REDIS_REVOKED_SESSION_ID,
                    status: "active",
                    expires_at: future,
                    revoked_at: null,
                },
            ],
        ]);

        redisStore.set(`session:revoked:${REDIS_REVOKED_SESSION_ID}`, "1");

        redis.disconnect();
        (redis as any).status = "ready";
        (redis as any).get = async (key: string) => redisStore.get(key) ?? null;
        (redis as any).set = async (key: string, val: string) => {
            redisStore.set(key, String(val));
            return "OK";
        };
        (redis as any).del = async (...keys: string[]) => {
            let count = 0;
            for (const k of keys) {
                if (redisStore.delete(k)) count++;
            }
            return count;
        };
        (redis as any).mget = async (...keys: string[]) => keys.map((k) => redisStore.get(k) ?? null);
        (redis as any).hset = async () => 1;
        (redis as any).hdel = async () => 1;
        (redis as any).hgetall = async () => ({});
        (redis as any).expire = async () => 1;

        (pool as any).query = async (sql: string, values: any[] = []) => {
            executedQueries.push({ sql, values });

            if (sql.includes("FROM users") && sql.includes("WHERE id = $1::uuid")) {
                const user = usersById.get(String(values[0]));
                return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
            }
            if (sql.includes("FROM users") && sql.includes("WHERE")) {
                throw new Error("Refresh handler must not query users by mutable email or username");
            }
            if (sql.includes("FROM user_sessions") && sql.includes("WHERE session_id = $1")) {
                const session = sessionsById.get(String(values[0]));
                return { rows: session ? [session] : [], rowCount: session ? 1 : 0 };
            }
            if (sql.includes("FROM user_sessions") && sql.includes("WHERE user_id = $1")) {
                const session = sessionsById.get(String(values[1]));
                if (session && session.user_id === values[0]) {
                    return { rows: [{ ...session, id: "row-1" }], rowCount: 1 };
                }
                return { rows: [], rowCount: 0 };
            }
            if (sql.includes("UPDATE user_sessions") && sql.includes("SET status = 'revoked'")) {
                revokedSessionsCalled.push({
                    userId: String(values[1]),
                    sessionId: String(values[1]),
                });
                return { rows: [], rowCount: 1 };
            }
            if (sql.includes("INSERT INTO account_security_events")) {
                securityEvents.push({
                    userId: String(values[0]),
                    sessionId: values[1] ? String(values[1]) : null,
                    eventType: String(values[2]),
                });
                return { rows: [], rowCount: 1 };
            }
            if (sql.includes("FROM user_links")) {
                return { rows: [], rowCount: 0 };
            }
            if (sql.includes("FROM verified_clubs")) {
                return {
                    rows: [
                        {
                            id: "club-1",
                            name: "Robotics Club",
                            slug: "robotics-club",
                            clubUsername: "robotics-club",
                            category: "Tech",
                            college_name: "Orbix Institute",
                            logo_url: null,
                            is_active: true,
                        },
                    ],
                    rowCount: 1,
                };
            }
            if (sql.includes("FROM club_verification_requests")) {
                return { rows: [], rowCount: 0 };
            }
            return { rows: [], rowCount: 0 };
        };
    });

    after(async () => {
        (pool as any).query = originalPoolQuery;
        (pool as any).connect = originalPoolConnect;
        (redis as any).get = originalRedisGet;
        (redis as any).set = originalRedisSet;
        (redis as any).del = originalRedisDel;
        (redis as any).mget = originalRedisMget;
        (redis as any).hset = originalRedisHset;
        (redis as any).hdel = originalRedisHdel;
        (redis as any).hgetall = originalRedisHgetall;
        (redis as any).expire = originalRedisExpire;

        await new Promise<void>((resolve) => server.close(() => resolve()));
        redis.disconnect();
        await pool.end();
    });

    function signRefresh(payload: Record<string, any>, options: jwt.SignOptions = {}, secret = JWT_SECRET): string {
        return jwt.sign(
            {
                sub: PERSONAL_USER_ID,
                gmail: "alice@example.com",
                username: "alice",
                sid: PERSONAL_SESSION_ID,
                accountType: "personal",
                type: "refresh",
                ...payload,
            },
            secret,
            {
                expiresIn: "7d",
                issuer: "orbix",
                audience: "orbix-users",
                ...options,
            }
        );
    }

    test("rejects unsigned alg=none forged JWTs on all 6 mounted refresh endpoints without touching users table", async () => {
        const forged = unsignedJwt({
            sub: PERSONAL_USER_ID,
            gmail: "alice@example.com",
            sid: PERSONAL_SESSION_ID,
            accountType: "personal",
            type: "refresh",
        });

        const routes: Array<{ method: "GET" | "POST"; path: string }> = [
            { method: "POST", path: "/api/auth/refresh" },
            { method: "POST", path: "/api/auth/refresh-token" },
            { method: "GET", path: "/api/auth/refresh" },
            { method: "POST", path: "/api/refresh" },
            { method: "POST", path: "/api/refresh-token" },
            { method: "GET", path: "/api/refresh" },
        ];

        for (const route of routes) {
            const res = await fetch(`${baseUrl}${route.path}`, {
                method: route.method,
                headers: {
                    Cookie: `refreshToken=${forged}`,
                    ...(route.method === "POST" ? { "Content-Type": "application/json" } : {}),
                },
                ...(route.method === "POST" ? { body: JSON.stringify({ refreshToken: forged }) } : {}),
            });
            assert.equal(res.status, 401, `${route.method} ${route.path} must reject unsigned JWT`);
            const body: any = await res.json();
            assert.equal(body.success, false);
            assert.equal(body.token, undefined);
            assert.equal(body.refreshToken, undefined);
        }

        assert.equal(
            executedQueries.some((q) => q.sql.includes("FROM users")),
            false,
            "Unverified tokens must be rejected before querying users"
        );
    });

    test("rejects wrong secret, tampered payload, expired token, wrong issuer, wrong audience, and missing exp", async () => {
        const valid = signRefresh({});
        const parts = valid.split(".");
        const tamperedPayload = Buffer.from(
            JSON.stringify({
                sub: CLUB_USER_ID,
                gmail: "robotics@club.orbix",
                sid: CLUB_SESSION_ID,
                accountType: "club",
                type: "refresh",
                iss: "orbix",
                aud: "orbix-users",
                exp: Math.floor(Date.now() / 1000) + 3600,
            })
        ).toString("base64url");
        const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

        const wrongSecret = signRefresh({}, {}, "completely-wrong-secret-0123456789abcdef");
        const expired = signRefresh({}, { expiresIn: -10 });
        const wrongIssuer = signRefresh({}, { issuer: "other-issuer" });
        const wrongAudience = signRefresh({}, { audience: "orbix-2fa" });
        const noExpiration = jwt.sign(
            {
                sub: PERSONAL_USER_ID,
                gmail: "alice@example.com",
                sid: PERSONAL_SESSION_ID,
                accountType: "personal",
                type: "refresh",
            },
            JWT_SECRET,
            { issuer: "orbix", audience: "orbix-users" }
        );

        for (const badToken of [tampered, wrongSecret, expired, wrongIssuer, wrongAudience, noExpiration]) {
            const res = await fetch(`${baseUrl}/api/auth/refresh`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ refreshToken: badToken }),
            });
            assert.equal(res.status, 401);
            const setCookies = res.headers.getSetCookie?.() || [];
            assert.ok(
                setCookies.some((c) => c.startsWith("refreshToken=;")),
                "Rejected proof must clear refreshToken cookie"
            );
        }

        assert.equal(
            executedQueries.some((q) => q.sql.includes("FROM users")),
            false
        );
    });

    test("enforces type='refresh' and rejects access tokens, 2FA tokens, and token-field confusion", async () => {
        const accessToken = jwt.sign(
            {
                sub: PERSONAL_USER_ID,
                gmail: "alice@example.com",
                username: "alice",
                sid: PERSONAL_SESSION_ID,
                accountType: "personal",
            },
            JWT_SECRET,
            { expiresIn: "8h", issuer: "orbix", audience: "orbix-users" }
        );
        const challengeToken = jwt.sign(
            {
                sub: PERSONAL_USER_ID,
                email: "alice@example.com",
                type: "2fa_challenge",
            },
            JWT_SECRET,
            { expiresIn: "10m", issuer: "orbix", audience: "orbix-2fa" }
        );

        // 1. Access token sent in body.refreshToken -> 401
        const r1 = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: accessToken }),
        });
        assert.equal(r1.status, 401);

        // 2. Access token sent only in body.token or cookies.token -> 401
        const r2 = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Cookie: `token=${accessToken}`,
            },
            body: JSON.stringify({ token: accessToken }),
        });
        assert.equal(r2.status, 401);

        // 3. Access token sent in Authorization Bearer -> 401
        const r3 = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        assert.equal(r3.status, 401);

        // 4. 2FA token -> 401
        const r4 = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: challengeToken }),
        });
        assert.equal(r4.status, 401);

        // 5. Explicit empty body.refreshToken must fail even if valid cookie exists
        const validRefresh = signRefresh({});
        const r5 = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Cookie: `refreshToken=${validRefresh}`,
            },
            body: JSON.stringify({ refreshToken: "" }),
        });
        assert.equal(r5.status, 401);
    });

    test("enforces mandatory session ID, active session status, and session-owner binding", async () => {
        // Missing sid
        const missingSid = jwt.sign(
            {
                sub: PERSONAL_USER_ID,
                gmail: "alice@example.com",
                accountType: "personal",
                type: "refresh",
            },
            JWT_SECRET,
            { expiresIn: "7d", issuer: "orbix", audience: "orbix-users" }
        );
        const rMissingSid = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: missingSid }),
        });
        assert.equal(rMissingSid.status, 401);

        // Unknown sid
        const unknownSid = signRefresh({ sid: "99999999-9999-4999-8999-999999999999" });
        const rUnknown = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: unknownSid }),
        });
        assert.equal(rUnknown.status, 401);

        // Revoked in DB
        const dbRevoked = signRefresh({ sid: REVOKED_SESSION_ID });
        const rDbRevoked = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: dbRevoked }),
        });
        assert.equal(rDbRevoked.status, 401);

        // Revoked in Redis
        const redisRevoked = signRefresh({ sid: REDIS_REVOKED_SESSION_ID });
        const rRedisRevoked = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: redisRevoked }),
        });
        assert.equal(rRedisRevoked.status, 401);

        // Expired in DB
        const dbExpired = signRefresh({ sid: EXPIRED_SESSION_ID });
        const rDbExpired = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: dbExpired }),
        });
        assert.equal(rDbExpired.status, 401);

        // Session-owner mismatch: User A's sub paired with User B's active session ID
        const ownerMismatch = signRefresh({
            sub: PERSONAL_USER_ID,
            sid: CLUB_SESSION_ID,
            accountType: "personal",
        });
        const rMismatch = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: ownerMismatch }),
        });
        assert.equal(rMismatch.status, 401);
        assert.ok(
            securityEvents.some(
                (e) =>
                    e.userId === PERSONAL_USER_ID &&
                    e.eventType === "suspicious_refresh_session_mismatch"
            ),
            "Cross-owner refresh attempt must record a high-severity security event"
        );
    });

    test("enforces strict personal/club accountType integrity on refresh", async () => {
        const missingType = jwt.sign(
            {
                sub: PERSONAL_USER_ID,
                gmail: "alice@example.com",
                sid: PERSONAL_SESSION_ID,
                type: "refresh",
            },
            JWT_SECRET,
            { expiresIn: "7d", issuer: "orbix", audience: "orbix-users" }
        );
        const rMissing = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: missingType }),
        });
        assert.equal(rMissing.status, 401);

        const mismatched = signRefresh({
            sub: PERSONAL_USER_ID,
            sid: PERSONAL_SESSION_ID,
            accountType: "club",
        });
        const rMismatched = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken: mismatched }),
        });
        assert.equal(rMismatched.status, 403);
        const body: any = await rMismatched.json();
        assert.equal(body.code, "ACCOUNT_TYPE_MISMATCH");
    });

    test("allows valid personal and club refresh proofs bound to matching active sessions", async () => {
        const personalRefresh = signRefresh({});
        const expiredAccess = jwt.sign(
            {
                sub: PERSONAL_USER_ID,
                gmail: "alice@example.com",
                sid: PERSONAL_SESSION_ID,
                accountType: "personal",
            },
            JWT_SECRET,
            { expiresIn: -60, issuer: "orbix", audience: "orbix-users" }
        );

        // Browser apiClient sends expired Bearer access token + valid refreshToken cookie
        const rPersonal = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${expiredAccess}`,
                Cookie: `refreshToken=${personalRefresh}; token=${expiredAccess}`,
            },
        });
        assert.equal(rPersonal.status, 200);
        const pBody: any = await rPersonal.json();
        assert.equal(pBody.success, true);
        assert.ok(pBody.token);
        assert.ok(pBody.refreshToken);
        assert.equal(pBody.user.id, PERSONAL_USER_ID);
        assert.equal(pBody.user.accountType, "personal");

        const decodedNewAccess: any = jwt.verify(pBody.token, JWT_SECRET, {
            issuer: "orbix",
            audience: "orbix-users",
        });
        const decodedNewRefresh: any = jwt.verify(pBody.refreshToken, JWT_SECRET, {
            issuer: "orbix",
            audience: "orbix-users",
        });
        assert.equal(decodedNewAccess.sid, PERSONAL_SESSION_ID);
        assert.equal(decodedNewAccess.type, undefined);
        assert.equal(decodedNewRefresh.sid, PERSONAL_SESSION_ID);
        assert.equal(decodedNewRefresh.type, "refresh");

        // Club refresh via Bearer refreshToken
        const clubRefresh = signRefresh({
            sub: CLUB_USER_ID,
            gmail: "robotics@club.orbix",
            username: "robotics-club",
            sid: CLUB_SESSION_ID,
            accountType: "club",
        });
        const rClub = await fetch(`${baseUrl}/api/auth/refresh`, {
            method: "GET",
            headers: { Authorization: `Bearer ${clubRefresh}` },
        });
        assert.equal(rClub.status, 200);
        const cBody: any = await rClub.json();
        assert.equal(cBody.success, true);
        assert.equal(cBody.user.accountType, "club");
        assert.equal(cBody.user.clubStatus, "approved");
        assert.equal(cBody.user.clubName, "Robotics Club");
    });

    test("auth middleware rejects refresh tokens used as access tokens and oauth/session requires active sid", async () => {
        const refreshToken = signRefresh({});
        const outcome = await resolveAuthenticatedUser({
            headers: { authorization: `Bearer ${refreshToken}` },
            cookies: {},
        } as any);
        assert.equal(outcome.ok, false);
        assert.equal(outcome.status, 401);

        const sessionlessAccess = jwt.sign(
            {
                sub: PERSONAL_USER_ID,
                gmail: "alice@example.com",
                username: "alice",
                accountType: "personal",
            },
            JWT_SECRET,
            { expiresIn: "1h", issuer: "orbix", audience: "orbix-users" }
        );
        const res = await fetch(`${baseUrl}/api/auth/oauth/session`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${sessionlessAccess}`,
            },
            body: JSON.stringify({ token: sessionlessAccess }),
        });
        assert.equal(res.status, 401);
    });

    test("signout ignores unverified tokens and still revokes valid expired tokens", async () => {
        const forged = unsignedJwt({
            sub: PERSONAL_USER_ID,
            gmail: "alice@example.com",
            sid: PERSONAL_SESSION_ID,
        });
        const rForged = await fetch(`${baseUrl}/api/auth/logout`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${forged}`,
            },
        });
        assert.equal(rForged.status, 200);
        assert.equal(revokedSessionsCalled.length, 0);

        const validExpired = jwt.sign(
            {
                sub: PERSONAL_USER_ID,
                gmail: "alice@example.com",
                sid: PERSONAL_SESSION_ID,
                accountType: "personal",
            },
            JWT_SECRET,
            { expiresIn: -60, issuer: "orbix", audience: "orbix-users" }
        );
        const rValid = await fetch(`${baseUrl}/api/auth/logout`, {
            method: "POST",
            headers: { Authorization: `Bearer ${validExpired}` },
        });
        assert.equal(rValid.status, 200);
        assert.equal(revokedSessionsCalled.length, 1);
    });

    test("username change preserves active sid on re-issued refreshToken so subsequent refresh succeeds", async () => {
        const prevResend = process.env.RESEND_API_KEY;
        const prevSmtpUser = process.env.SMTP_USER;
        const prevSmtpPass = process.env.SMTP_PASS;
        const prevGmailPass = process.env.GMAIL_APP_PASSWORD;
        delete process.env.RESEND_API_KEY;
        delete process.env.SMTP_USER;
        delete process.env.SMTP_PASS;
        delete process.env.GMAIL_APP_PASSWORD;

        try {
            const passwordHash = await bcrypt.hash("CorrectPassword!1", 4);
            const accessToken = jwt.sign(
                {
                    sub: PERSONAL_USER_ID,
                    gmail: "alice@example.com",
                    username: "alice",
                    sid: PERSONAL_SESSION_ID,
                    accountType: "personal",
                },
                JWT_SECRET,
                { expiresIn: "1h", issuer: "orbix", audience: "orbix-users" }
            );

            const basePoolQuery = (pool as any).query;
            (pool as any).query = async (sql: string, values: any[] = []) => {
                if (sql.includes("FROM users u") && sql.includes("LEFT JOIN verified_clubs")) {
                    return {
                        rows: [
                            {
                                id: PERSONAL_USER_ID,
                                authEmail: "alice@example.com",
                                userUsername: "alice",
                                firstName: "Alice",
                                lastName: "Coder",
                                avatarUrl: null,
                                photoUrl: null,
                                password: passwordHash,
                                rawAccountType: "personal",
                                isEmailVerified: true,
                                emailVerifiedAt: new Date(),
                                usernameUpdatedAt: null,
                                pendingEmail: null,
                                pendingEmailOperationId: null,
                                clubId: null,
                                clubName: null,
                                clubSlug: null,
                                clubPublicEmail: null,
                                verificationContactEmail: null,
                                collegeOfficialEmail: null,
                            },
                        ],
                        rowCount: 1,
                    };
                }
                return basePoolQuery(sql, values);
            };
            (pool as any).connect = async () => ({
                query: async (sql: string) => {
                    if (sql.includes("SELECT COUNT(*)::int AS count")) return { rows: [{ count: 0 }], rowCount: 1 };
                    if (sql.includes("UPDATE users") && sql.includes("RETURNING")) {
                        const current = usersById.get(PERSONAL_USER_ID)!;
                        usersById.set(PERSONAL_USER_ID, { ...current, username: "alice_new" });
                        return { rows: [{ ...current, username: "alice_new" }], rowCount: 1 };
                    }
                    return { rows: [], rowCount: 0 };
                },
                release: () => {},
            });

            const changeRes = await fetch(`${baseUrl}/api/settings/manage-account/username/change/confirm`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${accessToken}`,
                },
                body: JSON.stringify({
                    newUsername: "alice_new",
                    currentPassword: "CorrectPassword!1",
                }),
            });
            assert.equal(changeRes.status, 200);
            const changeBody: any = await changeRes.json();
            assert.ok(changeBody.refreshToken);

            const decodedRefresh: any = jwt.verify(changeBody.refreshToken, JWT_SECRET, {
                issuer: "orbix",
                audience: "orbix-users",
            });
            assert.equal(decodedRefresh.sid, PERSONAL_SESSION_ID);
            assert.equal(decodedRefresh.type, "refresh");

            const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ refreshToken: changeBody.refreshToken }),
            });
            assert.equal(refreshRes.status, 200);
            const refreshBody: any = await refreshRes.json();
            assert.equal(refreshBody.user.username, "alice_new");
        } finally {
            if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
            if (prevSmtpUser !== undefined) process.env.SMTP_USER = prevSmtpUser;
            if (prevSmtpPass !== undefined) process.env.SMTP_PASS = prevSmtpPass;
            if (prevGmailPass !== undefined) process.env.GMAIL_APP_PASSWORD = prevGmailPass;
        }
    });
});
