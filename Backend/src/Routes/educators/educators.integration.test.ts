import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer, type AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import type { UploadApiErrorResponse, UploadApiOptions, UploadApiResponse } from "cloudinary";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";

const dbUrl = process.env.EDUCATOR_TEST_DATABASE_URL;
const redisUrl = process.env.EDUCATOR_TEST_REDIS_URL;

test("educator signup, recovery, session isolation and transactional ownership", {
    skip: !dbUrl || !redisUrl ? "Requires disposable local PostgreSQL and Redis" : false,
    timeout: 60_000,
}, async t => {
    const db = new URL(dbUrl!);
    const redis = new URL(redisUrl!);
    assert.ok(["localhost", "127.0.0.1"].includes(db.hostname) && db.pathname === "/orbix_educator_test");
    assert.ok(["localhost", "127.0.0.1"].includes(redis.hostname) && redis.pathname === "/14");
    Object.assign(process.env, {
        NODE_ENV: "test", DATABASE_URL: dbUrl, SUPABASE_DB_URL: dbUrl, REDIS_URL: redisUrl,
        REDIS_CACHE_URL: redisUrl, REDIS_RATELIMIT_URL: redisUrl, JWT_SECRET: "educator-integration-test-only",
        EDUCATOR_YOUTUBE_API_KEY: "test-key", EDUCATOR_INSTAGRAM_ACCESS_TOKEN: "", EDUCATOR_TWITCH_CLIENT_ID: "twitch-test-client", EDUCATOR_TWITCH_CLIENT_SECRET: "twitch-test-secret",
        EDUCATOR_META_API_VERSION: "v27.0", EDUCATOR_FACEBOOK_APP_ID: "42", EDUCATOR_FACEBOOK_APP_SECRET: "mock-meta-secret",
        EDUCATOR_FACEBOOK_REDIRECT_URI: "https://app.example.invalid/api/educators/signup/facebook/callback",
        RESEND_API_KEY: "re_test_educator", RESEND_BASE_URL: "https://resend.example.invalid",
        EMAIL_PROVIDER: "resend", EMAIL_QUEUE_ENABLED: "false", SMTP_USER: "", SMTP_HOST: "",
        CLOUDINARY_CLOUD_NAME: "educator-test", CLOUDINARY_API_KEY: "test-key", CLOUDINARY_API_SECRET: "test-secret",
    });
    const channelId = "UC" + randomBytes(16).toString("base64url");
    const substituteId = "UC" + randomBytes(16).toString("base64url");
    let returnedChannel = channelId;
    let description = "";
    const twitchId = Date.now();
    let customUrl = "@science";
    let title = "Demo science";
    let avatar = "https://yt3.ggpht.com/first";
    let failYouTube = false;
    let statistics: { hiddenSubscriberCount?: boolean; subscriberCount?: string } = { hiddenSubscriberCount: true };
    let failMail = false;
    const messages = new Map<string, string>();
    const banners = new Set<string>();
    const webp = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==", "base64");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOeUAAAAASUVORK5CYII=", "base64");
    const { cloudinary } = await import("../../config/cloudinary.js");
    t.mock.method(cloudinary.uploader, "upload_stream", (options: UploadApiOptions, callback: (error?: UploadApiErrorResponse, result?: UploadApiResponse) => void) => {
        assert.equal(options?.type, "authenticated");
        assert.equal(options?.format, "webp");
        const id = options?.public_id;
        assert.ok(id && id.startsWith("orbix/educator_banners/"));
        const stream = new PassThrough();
        const chunks: Buffer[] = [];
        stream.on("data", chunk => chunks.push(chunk));
        stream.once("finish", () => {
            assert.deepEqual(Buffer.concat(chunks), png);
            banners.add(id);
            callback(undefined, { format: "webp" } as UploadApiResponse);
        });
        return stream;
    });
    t.mock.method(cloudinary.uploader, "destroy", async (id: string, options: { type?: string }) => {
        assert.equal(options?.type, "authenticated");
        return { result: banners.delete(id) ? "ok" : "not found" };
    });
    const nativeFetch = fetch;
    t.mock.method(globalThis, "fetch", async (input: string | URL | Request, options?: RequestInit) => {
        const url = new URL(String(input));
        if (url.hostname === "res.cloudinary.com") {
            const match = url.pathname.match(/^\/educator-test\/image\/authenticated\/s--[\w-]+--\/(?:v\d+\/)?(orbix\/educator_banners\/[\w-]+)\.webp$/);
            assert.ok(match, "Banner delivery must use a signed authenticated Cloudinary URL");
            return banners.has(match[1]!) ? new Response(webp, { headers: { "Content-Type": "image/webp" } }) : new Response(null, { status: 404 });
        }
        if (url.hostname === "ipwho.is") {
            return Response.json({ city: "Test City", region: "Test Region", country: "Test Country" });
        }
        if (url.hostname === "resend.example.invalid") {
            if (failMail) return Response.json({ error: "mock delivery failure" }, { status: 400 });
            const payload = JSON.parse(String(options?.body));
            const otp = /(?:one-time code|security code|email change code) is (\d{6})/.exec(payload.text)?.[1];
            if (payload.subject === "Verify your Orbix educator email") {
                assert.match(payload.html, /src="https:\/\/theorbix.world\/orbix-email-logo.png"/);
                assert.equal(payload.attachments, undefined);
            }
            if (payload.subject === "Welcome to Orbix for educators") {
                assert.match(payload.html, /Open educator workspace/);
                assert.match(payload.html, /orbix-email-logo\.png/);
            }
            if (otp) messages.set([payload.to].flat()[0], otp);
            return Response.json({ id: "mock-delivery" });
        }
        if (url.hostname === "graph.facebook.com") {
            if (url.pathname.endsWith("/oauth/access_token")) {
                assert.equal(url.searchParams.get("code"), "authorized-test-code");
                return Response.json({ access_token: "mock-meta-user-token" });
            }
            assert.equal(url.pathname, "/v27.0/me/accounts");
            assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer mock-meta-user-token");
            return Response.json({ data: [{ id: String(Date.now()), name: "Test Page", tasks: ["PROFILE_PLUS_FULL_CONTROL"] },
                { id: "2", name: "Ineligible page", tasks: ["ANALYZE"] }] });
        }
        if (url.hostname === "id.twitch.tv") return Response.json({ access_token: "mock-twitch-token", expires_in: 3600 });
        if (url.hostname === "api.twitch.tv") {
            assert.equal(url.pathname, "/helix/users");
            assert.equal(new Headers(options?.headers).get("Client-Id"), "twitch-test-client");
            return Response.json({ data: [{ id: String(twitchId), login: "orbix_teacher", display_name: "Orbix Teacher", description }] });
        }
        assert.equal(url.hostname, "www.googleapis.com", "External providers must be mocked");
        if (failYouTube) return Response.json({}, {status: 503});
        return Response.json({ items: [{ id: returnedChannel, snippet: { title, description, customUrl, thumbnails: { default: {url: avatar} } },
            statistics }] });
    });

    const { pool } = await import("../../database/client.js");
    const { createRedisClient } = await import("../../redis/client.js");
    const testRateRedis = createRedisClient(undefined, "ratelimit");
    t.after(async () => {
        await testRateRedis.quit().catch(() => {});
        await pool.end();
    });
    const resetRateLimitPrefix = async (pattern: string) => {
        if (testRateRedis.status !== "ready") {
            await new Promise<void>((resolve, reject) => {
                testRateRedis.once("ready", resolve);
                testRateRedis.once("error", reject);
            });
        }
        const keys = await testRateRedis.keys(pattern);
        if (keys.length > 0) await testRateRedis.del(...keys);
    };
    await pool.query(await readFile(new URL("../../database/migrations/073_educator_accounts.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/085_educator_visibility_schema.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/075_educator_signup_attempts.sql", import.meta.url), "utf8"));
    if (!(await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='educator_accounts' AND column_name='primary_platform_id'")).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/076_educator_primary_account.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='verified_educator_platforms' AND column_name='profile_metadata'")).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/077_educator_platform_metadata.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='educator_signup_attempts' AND column_name='platform_intent'")).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/078_educator_connected_platforms.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='educator_signup_attempts' AND column_name='target_platform_id'")).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/079_educator_platform_edit_target.sql", import.meta.url), "utf8"));
    }
    await pool.query(`CREATE TABLE IF NOT EXISTS public.users (
        id uuid PRIMARY KEY, email text NOT NULL, account_type text NOT NULL DEFAULT 'personal'
    )`);
    await pool.query(`ALTER TABLE public.users ADD COLUMN IF NOT EXISTS firstname text,
        ADD COLUMN IF NOT EXISTS middlename text, ADD COLUMN IF NOT EXISTS lastname text,
        ADD COLUMN IF NOT EXISTS username text, ADD COLUMN IF NOT EXISTS termsaccepted boolean DEFAULT false`);
    await pool.query(await readFile(new URL("../../database/migrations/007_help_center_tickets.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/020_settings_governance_system.sql", import.meta.url), "utf8"));
    if (!(await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='help_tickets' AND column_name='source_account_id'")).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/080_help_ticket_account_source.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='educator_accounts' AND column_name='anonymous_telemetry'")).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/081_educator_account_preferences.sql", import.meta.url), "utf8"));
    }
    await pool.query(await readFile(new URL("../../database/migrations/082_educator_twitch_signup_attempts.sql", import.meta.url), "utf8"));
    if (!(await pool.query("SELECT to_regclass('public.educator_notes') AS table")).rows[0].table) {
        await pool.query(await readFile(new URL("../../database/migrations/083_educator_notes.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='educator_accounts' AND column_name='note_folder_sort'")).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/084_educator_note_catalogue.sql", import.meta.url), "utf8"));
    }
    await pool.query(await readFile(new URL("../../database/migrations/086_educator_profile_branding.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/087_educator_note_marketplace.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/088_educator_note_visibility.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/089_educator_note_purchases.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/090_educator_note_verification.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/098_educator_note_review_rejection.sql", import.meta.url), "utf8"));
    if (!(await pool.query("SELECT to_regclass('public.educator_note_folders') AS table")).rows[0].table) {
        await pool.query(await readFile(new URL("../../database/migrations/091_educator_note_folders.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT to_regclass('public.educator_subscriptions') AS table")).rows[0].table) {
        await pool.query(await readFile(new URL("../../database/migrations/092_educator_subscriptions.sql", import.meta.url), "utf8"));
    }
    await pool.query(await readFile(new URL("../../database/migrations/094_educator_platform_visibility.sql", import.meta.url), "utf8"));
    if (!(await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='educator_accounts' AND column_name='username'")).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/095_educator_usernames.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT to_regclass('public.educator_data_exports') AS relation")).rows[0].relation) {
        await pool.query(await readFile(new URL("../../database/migrations/012_account_data_exports.sql", import.meta.url), "utf8"));
        await pool.query(await readFile(new URL("../../database/migrations/096_educator_data_archives.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='educator_sessions' AND column_name='session_id'")).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/097_educator_security_sessions.sql", import.meta.url), "utf8"));
    }
    await pool.query(await readFile(new URL("../../database/migrations/099_educator_note_pdf_upload_limit.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/100_educator_note_document_upload_limit.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/101_educator_note_page_count.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/102_educator_note_deletion.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/103_educator_note_folder_commerce.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../../database/migrations/104_educator_note_folder_key.sql", import.meta.url), "utf8"));
    if (!(await pool.query(`SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'educator_note_sources' AND column_name = 'review_source_sha256'`)).rowCount) {
        await pool.query(await readFile(new URL("../../database/migrations/109_admin_marketplace_scan_receipts.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT to_regclass('orbix_admin.admin_accounts') AS relation")).rows[0].relation) {
        await pool.query(await readFile(new URL("../../database/migrations/106_admin_identity_and_onboarding.sql", import.meta.url), "utf8"));
    }
    if (!(await pool.query("SELECT to_regclass('orbix_support.sla_policies') AS relation")).rows[0].relation) {
        await pool.query(await readFile(new URL("../../database/migrations/112_admin_phase4_support.sql", import.meta.url), "utf8"));
    }
    const { educatorRouter } = await import("./educators.js");
    const { helpRouter } = await import("../help/helpRoutes.js");
    const { authenticate, requireClubAccount } = await import("../../middlewares/auth.middleware.js");
    const { safeUnhandledError } = await import("../../middlewares/responsePrivacy.middleware.js");
    const app = express();
    app.set("trust proxy", 1);
    app.use(cookieParser());
    app.post("/api/educators/marketplace/razorpay/webhook", express.raw({ type: "application/json", limit: "128kb", inflate: false }));
    app.use(express.json());
    app.use("/api/educators", educatorRouter);
    app.use("/api/help", helpRouter);
    app.get("/api/club-fixture", authenticate, requireClubAccount, (_req, res) => { res.sendStatus(204); });
    app.use(safeUnhandledError);
    const server = app.listen(0, "127.0.0.1");
    t.after(() => { server.close(); });
    await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const runId = Date.now();
    const ip = `198.18.${Math.floor(runId / 250) % 250}.${runId % 250 + 1}`;
    const passwords = { password: "Z62*MaKxR", passwordConfirm: "Z62*MaKxR" };
    async function api(path: string, body?: object, cookie?: string, expected = 200, requestIp = ip) {
        const result = await nativeFetch(`${base}/api/educators${path}`, {
            headers: { "X-Forwarded-For": requestIp, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json", "X-Orbix-Educator": "1" } : {}) },
            ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
        });
        const data = await result.json();
        assert.equal(result.status, expected, `${path}: ${data.code || ""}`);
        return { data, cookie: result.headers.get("set-cookie")?.split(";")[0] };
    }
    const details = (email: string) => ({ ...passwords, email, firstName: "Demo", lastName: "Teacher", username: "edu-" + createHash("sha256").update(email).digest("hex").slice(0, 16), platform: "youtube", reference: "@science", termsAccepted: true, privacyPolicyAccepted: true, isAgeConfirmed: true });
    async function start(email: string) {
        const { cookie } = await api("/signup/code", { email });
        assert.ok(cookie);
        const rightCode = messages.get(email);
        assert.match(rightCode || "", /^\d{6}$/);
        await api("/signup", details(email), cookie, 409);
        await api("/signup/email", { code: rightCode === "000000" ? "999999" : "000000" }, cookie, 400);
        await api("/signup/email", { code: rightCode }, cookie);
        await api("/signup/email", { code: rightCode }, cookie, 400);
        await api("/status", undefined, cookie, 401);
        return cookie;
    }
    async function register(email: string, otherAttempt?: string) {
        const cookie = await start(email);
        const form = details(email);
        await api("/signup", { ...form, verified: true }, cookie, 409);
        await api("/signup/platform/challenge", { ...form, platform: "x", reference: "@science" }, cookie, 400);
        const { data: abandoned } = await api("/signup/platform/challenge", form, cookie);
        await api("/signup/platform/reset", {}, cookie);
        await api("/signup/platform/verify", { challengeId: abandoned.challengeId }, cookie, 409);
        const { data: challenge } = await api("/signup/platform/challenge", form, cookie);
        if (otherAttempt) await api("/signup/platform/verify", { challengeId: challenge.challengeId }, otherAttempt, 409);
        await api("/signup/platform/verify", { challengeId: challenge.challengeId }, cookie, 422);
        description = challenge.code;
        const original = returnedChannel;
        returnedChannel = original === channelId ? substituteId : channelId;
        await api("/signup/platform/verify", { challengeId: challenge.challengeId }, cookie, 409);
        returnedChannel = original;
        await api("/signup/platform/verify", { challengeId: challenge.challengeId }, cookie);
        await api("/signup/platform/verify", { challengeId: challenge.challengeId }, cookie, 409);
        await api("/signup", { ...form, email: "changed@example.org" }, cookie, 409);
        await api("/signup", { ...form, reference: "@different" }, cookie, 409);
        const signup = await api("/signup", form, cookie, 201);
        assert.ok(signup.cookie);
        await api("/signup", form, cookie, 409);
        return signup.cookie;
    }

    await api("/status", undefined, "token=personal-session", 401);
    const missingHeader = await nativeFetch(`${base}/api/educators/signin`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    });
    assert.equal(missingHeader.status, 403);

    const email = `teacher-${runId}@example.org`;
    const fbEmail = `facebook-${runId}@example.org`;
    const fbAttempt = await start(fbEmail);
    for (const field of ["termsAccepted", "privacyPolicyAccepted", "isAgeConfirmed"]) {
        const { data } = await api("/signup", { ...details(fbEmail), [field]: false }, fbAttempt, 400, ip.replace("198.18.", "198.19."));
        assert.equal(data.code, "CONSENT_REQUIRED");
    }
    const { data: fb } = await api("/signup/facebook/start", {}, fbAttempt);
    const state = new URL(fb.url).searchParams.get("state");
    const callback = (state: string, cookie?: string) => nativeFetch(`${base}/api/educators/signup/facebook/callback?state=${state}&code=authorized-test-code`,
        { headers: cookie ? { Cookie: cookie } : {} });
    assert.equal((await callback(state!)).status, 400);
    assert.equal((await callback("a".repeat(43), fbAttempt)).status, 400);
    assert.equal((await callback(state!, fbAttempt)).status, 200);
    assert.equal((await callback(state!, fbAttempt)).status, 400);
    const { data: pageOptions } = await api("/signup/facebook/pages", undefined, fbAttempt);
    assert.equal(pageOptions.pages.length, 1);
    await api("/signup/facebook/select", { id: "2" }, fbAttempt, 409);
    const { data: selection } = await api("/signup/facebook/select", { id: pageOptions.pages[0].id }, fbAttempt);
    await api("/signup", { ...details(fbEmail), platform: "facebook", reference: selection.reference }, fbAttempt, 201);

    failMail = true;
    assert.equal((await api("/signup/code", { email: `fail-${runId}@example.org` }, undefined, 503)).cookie, undefined);
    failMail = false;
    const expiredEmail = `expired-${runId}@example.org`;
    const expiredAttempt = await start(expiredEmail);
    await api("/signup/code", { email: expiredEmail }, expiredAttempt, 429);
    const educator = await register(email, expiredAttempt);
    await pool.query("UPDATE public.educator_signup_attempts SET expires_at = now() WHERE email = $1", [expiredEmail]);
    await api("/signup", details(expiredEmail), expiredAttempt, 409);
    const otpExpiredEmail = `otp-expired-${runId}@example.org`;
    const { cookie: expiredOtp } = await api("/signup/code", { email: otpExpiredEmail });
    await pool.query("UPDATE public.educator_email_challenges SET expires_at = now() WHERE email = $1", [otpExpiredEmail]);
    await api("/signup/email", { code: messages.get(otpExpiredEmail) }, expiredOtp, 400);
    returnedChannel = substituteId;
    const second = await register(`creator-${runId}@example.org`);
    returnedChannel = channelId;
    await t.test("creator notes enforce ownership, scanning and publication lifecycle", async t => {
        const notes = "/workspace/notes";
        const id = randomUUID();
        const { PDFDocument } = createRequire(import.meta.url)("pdf-lib") as typeof import("pdf-lib");
        const pdf = await PDFDocument.create();
        for (let page = 1; page <= 6; page++) pdf.addPage().drawText(`Test notes page ${page}`, { x: 72, y: 700 });
        const smallDocument = Buffer.from(await pdf.save());
        const trailer = smallDocument.lastIndexOf("startxref");
        assert.ok(trailer > 0);
        // Pad before the final pointer to keep the PDF valid and the internal offsets intact.
        const document = Buffer.concat([smallDocument.subarray(0, trailer),
            Buffer.alloc(10 * 1024 * 1024, 0x0a), smallDocument.subarray(trailer)]);
        pdf.addPage().drawText("Revised edition", { x: 72, y: 700 });
        const revisedDocument = Buffer.from(await pdf.save());
        let expectedSource = document;
        const market = "/marketplace/notes";
        const preview = (path: string, cookie?: string) => nativeFetch(`${base}/api/educators${path}`, cookie ? { headers: { Cookie: cookie } } : {});
        const listing = {
            id, title: "Network fundamentals", subject: "Computer Networks", course: "B.Tech", pricePaise: 14950,
            description: "Notes on TCP flow control and socket programming.",
            sample: "",
        };
        let verdict = "stream: Eicar-Test-Signature FOUND\0";
        const scanner = createServer(socket => {
            const chunks: Buffer[] = [];
            let received = 0;
            socket.on("data", chunk => {
                const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
                chunks.push(bytes);
                received += bytes.length;
                if (received < expectedSource.length + 18) return;
                const request = Buffer.concat(chunks, received);
                assert.equal(request.subarray(0, 9).toString(), "zINSTREAM");
                assert.equal(request.readUInt32BE(10), expectedSource.length);
                assert.deepEqual(request.subarray(14, -4), expectedSource);
                assert.equal(request.readUInt32BE(request.length - 4), 0);
                socket.end(verdict);
            });
        });
        await new Promise<void>((resolve, reject) => {
            scanner.once("error", reject);
            scanner.listen(0, "127.0.0.1", () => resolve());
        });
        t.after(() => {
            scanner.close();
            delete process.env.NOTES_CLAMD_HOST;
            delete process.env.NOTES_CLAMD_PORT;
        });
        delete process.env.NOTES_CLAMD_HOST;
        async function upload(cookie: string, revision: number, expected: number, format = "pdf", source = document) {
            expectedSource = source;
            const response = await nativeFetch(`${base}/api/educators${notes}/${id}/source`, {
                method: "POST", body: source, headers: {
                    Cookie: cookie, "Content-Type": "application/octet-stream", "X-Orbix-Educator": "1",
                    "X-Orbix-Note-Format": format, "X-Orbix-Note-Revision": String(revision),
                },
            });
            const body = await response.json();
            assert.equal(response.status, expected, body.code);
            return body;
        }

        await api(notes, undefined, undefined, 401);
        await api(notes, { ...listing, pricePaise: 149.5 }, educator, 400);
        const { data: { note: draft } } = await api(notes, listing, educator);
        const { data: { publicId: catalogCreatorId } } = await api("/visibility", undefined, educator);
        const creatorResources = `/public/${catalogCreatorId}/resources`;
        const draftCatalogue = (await api(creatorResources)).data;
        assert.deepEqual(draftCatalogue.notes, []);
        assert.deepEqual(draftCatalogue.folders, []);
        assert.equal(draft.status, "unlisted");
        assert.equal(draft.pricePaise, listing.pricePaise);
        assert.equal((await api(notes, listing, educator)).data.note.revision, draft.revision);
        assert.deepEqual((await api(notes, undefined, second)).data.notes, []);
        await api(`${notes}/catalogue`, { sort: "manual", folderOrder: ["others", "computer networks"] }, second, 409);
        const order = { sort: "manual", folderOrder: ["computer networks", "others"] };
        assert.deepEqual((await api(`${notes}/catalogue`, order, educator)).data.catalogue, order);
        await api(`${notes}/catalogue`, { sort: "newest" }, educator);
        assert.deepEqual((await api(notes, undefined, educator)).data.catalogue, { ...order, sort: "newest" });
        assert.deepEqual((await api(notes, undefined, second)).data.catalogue, { sort: "name-asc", folderOrder: [] });
        await api(`${notes}/${id}/details`, { ...listing, revision: draft.revision }, second, 404);
        await api(`${notes}/${id}/status`, { action: "publish", rights: true, revision: draft.revision }, educator, 409);
        assert.equal((await upload(second, draft.revision, 404)).code, "NOTE_NOT_FOUND");
        assert.equal((await upload(educator, draft.revision, 422, "docx", smallDocument)).code, "NOTE_INVALID_DOCUMENT");
        assert.equal((await upload(educator, draft.revision, 503)).code, "NOTE_SCANNER_UNAVAILABLE");
        process.env.NOTES_CLAMD_HOST = "127.0.0.1";
        process.env.NOTES_CLAMD_PORT = String((scanner.address() as AddressInfo).port);
        assert.equal((await upload(educator, draft.revision, 422)).code, "NOTE_SCAN_REJECTED");
        assert.equal((await api(notes, undefined, educator)).data.notes[0].format, null);
        verdict = "stream: OK\0";
        const { note: uploaded } = await upload(educator, draft.revision, 200);
        assert.equal(uploaded.status, "unlisted");
        assert.equal(uploaded.verificationRequestedAt, null);
        assert.equal(uploaded.format, "pdf");
        assert.equal(uploaded.fileSize, document.length);
        assert.equal(uploaded.previewPageCount, 3);
        assert.equal(uploaded.pageCount, 6);
        assert.equal((await preview(`${notes}/${id}/preview/1`, educator)).status, 200);
        assert.equal((await preview(`${notes}/${id}/preview/1`, second)).status, 404);
        assert.equal((await preview(`${market}/${id}/preview/1`)).status, 401);
        assert.equal((await preview(`${market}/${id}/preview/1`, educator)).status, 404);
        await pool.query("DELETE FROM public.educator_note_preview_pages WHERE note_id = $1", [id]);
        await pool.query("UPDATE public.educator_note_sources SET preview_page_count = 0 WHERE note_id = $1", [id]);
        const restorePath = `${notes}/${id}/preview`;
        await api(restorePath, {}, undefined, 401);
        await api(restorePath, {}, second, 404);
        assert.equal((await api(`${notes}/${id}`, undefined, educator)).data.note.previewPageCount, 0);
        const restored = (await api(restorePath, {}, educator)).data.note;
        assert.deepEqual(restored, uploaded);
        assert.deepEqual((await api(restorePath, {}, educator)).data.note, restored);
        for (let page = 1; page <= 3; page++) {
            assert.equal((await preview(`${restorePath}/${page}`, educator)).status, 200);
            assert.equal((await preview(`${market}/${id}/preview/${page}`, educator)).status, 404);
        }
        await api(`${market}/${id}`, undefined, educator, 404);
        assert.equal((await upload(educator, draft.revision, 409)).code, "NOTE_CHANGED");
        const statusPath = `${notes}/${id}/status`;
        const review = (revision: number, cookie = educator, expected = 200) =>
            api(statusPath, { action: "request-verification", revision, verified: true }, cookie, expected);
        async function approve(revision: number) {
            return pool.query(`UPDATE public.educator_notes SET verified = true
                WHERE id = $1 AND revision = $2 AND verification_requested_at IS NOT NULL AND NOT verified`, [id, revision]);
        }

        assert.equal(uploaded.verified, false);
        assert.equal((await api(statusPath, { action: "publish", rights: true, revision: uploaded.revision }, educator, 409)).data.code, "NOTE_VERIFICATION_REQUIRED");
        await assert.rejects(pool.query("UPDATE public.educator_notes SET verified = true WHERE id = $1", [id]), { code: "23514" });
        await review(uploaded.revision, second, 404);
        const { data: { note: requested } } = await review(uploaded.revision);
        assert.equal(requested.status, "unlisted");
        assert.equal(requested.verified, false);
        assert.ok(requested.verificationRequestedAt);
        assert.equal((await review(requested.revision)).data.note.revision, requested.revision);
        await api(statusPath, { action: "publish", rights: true, revision: requested.revision }, educator, 409);
        assert.equal((await approve(uploaded.revision)).rowCount, 0);
        const { marketplaceDomain, readMarketplaceReviewPreview } = await import("../../services/platformManagement/marketplace.js");
        const marketplaceRecordId = `note:${id}`;
        const reviewClient = await pool.connect();
        try {
            const detail = await marketplaceDomain.detail(reviewClient, marketplaceRecordId);
            assert.ok(detail);
            const approval = detail.actions.find(action => action.id === "approve-version");
            assert.ok(approval?.checklist);
            const version = detail.version;
            assert.equal(version, `${requested.revision}.${createHash("sha256").update(document).digest("hex")}`);
            assert.equal(detail.preview?.pages, 3);
            assert.deepEqual(
                (await readMarketplaceReviewPreview(reviewClient, marketplaceRecordId, version, 1))?.subarray(0, 3),
                Buffer.from("ffd8ff", "hex"),
            );
            assert.equal(await readMarketplaceReviewPreview(reviewClient, marketplaceRecordId, version, 4), null);
            assert.equal(await readMarketplaceReviewPreview(reviewClient, marketplaceRecordId, String(uploaded.revision), 1), null);

            const command = (checkedVersion: string, checklist = approval.checklist!) =>
                marketplaceDomain.act!(reviewClient, marketplaceRecordId, "approve-version", {
                    version: checkedVersion, checklist, reason: "Isolated review fixture", adminId: randomUUID(),
                });
            await reviewClient.query("BEGIN");
            const { rows: [removed] } = await reviewClient.query(
                "DELETE FROM public.educator_note_preview_pages WHERE note_id = $1 AND page_number = 1 RETURNING jpeg_bytes", [id],
            );
            await assert.rejects(command(version), { status: 409 });
            await reviewClient.query(
                "INSERT INTO public.educator_note_preview_pages (note_id, page_number, jpeg_bytes) VALUES ($1, 1, $2)", [id, removed.jpeg_bytes],
            );
            await reviewClient.query("UPDATE public.educator_note_sources SET review_source_sha256 = NULL WHERE note_id = $1", [id]);
            await assert.rejects(command(String(requested.revision)), { status: 409 });
            await reviewClient.query(`UPDATE public.educator_note_sources
                SET review_source_sha256 = sha256(source_bytes) WHERE note_id = $1`, [id]);
            await assert.rejects(command(String(uploaded.revision)), { status: 409 });
            await assert.rejects(command(version, []), { status: 400 });
            await command(version);
            await assert.rejects(command(version), { status: 409 });
            await reviewClient.query("COMMIT");
            assert.equal(await readMarketplaceReviewPreview(reviewClient, marketplaceRecordId, version, 1), null);
        } finally {
            await reviewClient.query("ROLLBACK");
            reviewClient.release();
        }
        await api(`${notes}/${id}`, undefined, second, 404);
        const { data: { note: approved } } = await api(`${notes}/${id}`, undefined, educator);
        assert.equal(approved.status, "unlisted");
        assert.equal(approved.verified, true);
        await api(`${market}/${id}`, undefined, educator, 404);
        await api(statusPath, { action: "publish", rights: true, revision: requested.revision }, educator, 409);
        await api(statusPath, { action: "publish", revision: approved.revision }, educator, 400);
        const { note: reuploaded } = await upload(educator, approved.revision, 200);
        assert.equal(reuploaded.status, "unlisted");
        assert.equal(reuploaded.verified, false);
        assert.equal(reuploaded.verificationRequestedAt, null);
        assert.equal(reuploaded.revision, approved.revision + 1);
        await api(statusPath, { action: "publish", rights: true, revision: reuploaded.revision }, educator, 409);
        const { data: { note: resubmitted } } = await review(reuploaded.revision);
        assert.equal((await approve(resubmitted.revision)).rowCount, 1);
        const { data: { note: reapproved } } = await api(`${notes}/${id}`, undefined, educator);
        const { data: { note: published } } = await api(statusPath,
            { action: "publish", rights: true, revision: reapproved.revision }, educator);
        assert.equal(published.status, "published");
        assert.ok(published.firstPublishedAt);
        assert.equal(published.publishedAt, published.firstPublishedAt);
        await api(`${market}/${id}`, undefined, undefined, 401);
        await api(market, undefined, undefined, 401);
        const { data: buyer } = await api(`${market}/${id}`, undefined, educator);
        assert.equal(buyer.course, "B.Tech");
        assert.equal(buyer.previewPageCount, 3);
        assert.equal(buyer.pageCount, 6);
        assert.equal(buyer.format, "pdf");
        assert.equal(buyer.likeCount, 0);
        assert.equal(buyer.liked, false);
        assert.deepEqual(Object.keys(buyer).sort(), ["collectionName", "course", "creatorAvatar", "creatorName", "creatorPublicId", "creatorSubscriberCount", "creatorVerified", "description", "folderId", "format", "id", "likeCount", "liked",
            "pageCount", "previewPageCount", "pricePaise", "revision", "sample", "subject", "title", "updatedAt"]);
        assert.ok((await api(market, undefined, educator)).data.notes.some((item: { id: string }) => item.id === id));
        const creatorCatalogue = (await api(creatorResources)).data;
        assert.deepEqual(creatorCatalogue.notes.map((note: { id: string; format: string }) => [note.id, note.format]), [[id, "pdf"]]);
        assert.deepEqual(creatorCatalogue.folders.map((folder: { id: string; noteCount: number; pricePaise: number | null }) =>
            [folder.id, folder.noteCount, folder.pricePaise]), [[published.folderId, 1, null]]);
        await api(`${market}/${id}/like`, { liked: true }, educator, 401);
        const buyerId = randomUUID();
        const clubUserId = randomUUID();
        await pool.query("INSERT INTO public.users (id, email, username, account_type) VALUES ($1, $2, $3, 'personal'), ($4, $5, $6, 'club')",
            [buyerId, `notes-buyer-${runId}@example.org`, `buyer${runId}`, clubUserId, `notes-club-${runId}@example.org`, `club${runId}`]);
        t.after(async () => { await pool.query("DELETE FROM public.users WHERE id IN ($1, $2)", [buyerId, clubUserId]); });
        const buyerCookie = `token=${jwt.sign({ sub: buyerId, accountType: "personal" }, process.env.JWT_SECRET!,
            { issuer: "orbix", audience: "orbix-users" })}`;
        const clubCookie = `token=${jwt.sign({ sub: clubUserId, accountType: "club" }, process.env.JWT_SECRET!,
            { issuer: "orbix", audience: "orbix-users" })}`;
        await api(market, undefined, clubCookie, 403);
        await api(`${market}/${id}`, undefined, clubCookie, 403);
        for (const liked of [true, true, false]) {
            const { data } = await api(`${market}/${id}/like`, { liked }, buyerCookie);
            assert.deepEqual(data, { liked, likeCount: Number(liked) });
            assert.equal((await api(`${market}/${id}`, undefined, buyerCookie)).data.liked, liked);
        }
        assert.equal((await preview(`${market}/${id}/preview/3`)).status, 401);
        const publicPage = await preview(`${market}/${id}/preview/3`, buyerCookie);
        assert.equal(publicPage.headers.get("Content-Type"), "image/jpeg");
        assert.equal(publicPage.headers.get("Cache-Control"), "private, no-cache");
        assert.deepEqual(Buffer.from(await publicPage.arrayBuffer()).subarray(0, 3), Buffer.from("ffd8ff", "hex"));
        assert.equal((await preview(`${market}/${id}/preview/4`, buyerCookie)).status, 404);
        assert.equal((await preview(`${notes}/${id}/preview/4`, educator)).status, 404);
        const razorpayKey = "rzp_test_orbix";
        const razorpaySecret = "integration-checkout-only";
        const webhookSecret = "integration-webhook-only";
        const config = { RAZORPAY_KEY_ID: razorpayKey, RAZORPAY_KEY_SECRET: razorpaySecret, RAZORPAY_WEBHOOK_SECRET: webhookSecret };
        const previousConfig = Object.fromEntries(Object.keys(config).map(name => [name, process.env[name]]));
        Object.assign(process.env, config);
        t.after(() => {
            for (const [name, value] of Object.entries(previousConfig)) {
                if (value === undefined) delete process.env[name];
                else process.env[name] = value;
            }
        });
        const orderId = `order_${runId}`;
        const paymentId = `pay_${runId}`;
        let orderCalls = 0;
        let expectedOrderAmount = listing.pricePaise;
        let nextOrderId = orderId;
        let paymentStatus = "authorized";
        let refunded = 0;
        const payment = () => ({ id: paymentId, order_id: orderId, status: paymentStatus,
            amount: listing.pricePaise, currency: "INR", amount_refunded: refunded });
        const fallbackFetch = globalThis.fetch;
        t.mock.method(globalThis, "fetch", async (input: string | URL | Request, options?: RequestInit) => {
            const target = new URL(String(input));
            if (target.host !== "api.razorpay.com") return fallbackFetch(input, options);
            if (target.pathname === "/v1/orders") {
                orderCalls++;
                const request = JSON.parse(String(options?.body));
                assert.equal(request.amount, expectedOrderAmount);
                assert.equal(request.currency, "INR");
                return Response.json({ id: nextOrderId, amount: expectedOrderAmount, currency: "INR" });
            }
            if (target.pathname === `/v1/orders/${orderId}/payments`) return Response.json({ items: [payment()] });
            assert.equal(target.pathname, `/v1/payments/${paymentId}`);
            return Response.json(payment());
        });
        function sendWebhook(event: string, payload: object, secret = webhookSecret) {
            const body = JSON.stringify({ event, payload });
            return nativeFetch(`${base}/api/educators/marketplace/razorpay/webhook`, {
                method: "POST", body, headers: { "Content-Type": "application/json",
                    "X-Razorpay-Signature": createHmac("sha256", secret).update(body).digest("hex") },
            });
        }
        const checkout = `${market}/${id}/checkout`;
        const reader = `${market}/${id}/read`;
        const readerPage = `${reader}/6`;
        assert.equal((await preview(reader)).status, 401);
        assert.equal((await preview(readerPage)).status, 401);
        assert.equal((await preview(readerPage, educator)).status, 401);
        assert.equal((await preview(readerPage, buyerCookie)).status, 404);
        await api(checkout, { expectedPricePaise: 100 }, buyerCookie, 409);
        const { data: checkoutOrder } = await api(checkout, { expectedPricePaise: listing.pricePaise }, buyerCookie);
        assert.deepEqual(checkoutOrder, { purchased: false, orderId, amount: listing.pricePaise, key: razorpayKey });
        assert.deepEqual((await api(checkout, { expectedPricePaise: listing.pricePaise }, buyerCookie)).data, checkoutOrder);
        assert.equal(orderCalls, 1);
        const proof = { razorpay_payment_id: paymentId, razorpay_order_id: orderId,
            razorpay_signature: createHmac("sha256", razorpaySecret).update(`${orderId}|${paymentId}`).digest("hex") };
        await api(`${checkout}/confirm`, { proof: { ...proof, razorpay_signature: "0".repeat(64) } }, buyerCookie, 400);
        assert.deepEqual((await api(`${checkout}/confirm`, { proof }, buyerCookie)).data, { purchased: false });
        assert.equal((await preview(readerPage, buyerCookie)).status, 404);
        paymentStatus = "captured";
        assert.equal((await sendWebhook("payment.captured", { payment: { entity: payment() } }, "incorrect")).status, 400);
        assert.equal((await sendWebhook("payment.captured", { payment: { entity: payment() } })).status, 200);
        assert.deepEqual((await api(`${checkout}/confirm`, { proof }, buyerCookie)).data, { purchased: true });
        const { folders: buyerFolders } = (await api("/marketplace/library", undefined, buyerCookie)).data;
        assert.equal(buyerFolders.length, 1);
        assert.equal(buyerFolders[0].folderId, published.folderId);
        assert.equal(buyerFolders[0].purchasedAsFolder, false);
        assert.deepEqual(buyerFolders[0].notes.map((note: { id: string }) => note.id), [id]);
        assert.deepEqual((await api(reader, undefined, buyerCookie)).data, { title: listing.title, pageCount: 6 });
        const ownedPage = await preview(readerPage, buyerCookie);
        assert.equal(ownedPage.status, 200);
        assert.equal(ownedPage.headers.get("Content-Type"), "image/jpeg");
        assert.equal(ownedPage.headers.get("Cache-Control"), "private, no-store");
        assert.deepEqual(Buffer.from(await ownedPage.arrayBuffer()).subarray(0, 3), Buffer.from("ffd8ff", "hex"));
        assert.equal((await preview(`${reader}/7`, buyerCookie)).status, 404);
        assert.equal((await preview(`${market}/${id}/download`, buyerCookie)).status, 404);
        assert.deepEqual((await api(checkout, { expectedPricePaise: listing.pricePaise }, buyerCookie)).data, { purchased: true });
        assert.equal(orderCalls, 1);
        const folderId = published.folderId;
        const publicFolder = `/marketplace/folders/${folderId}`;
        const settings = `${notes}/folders/${folderId}`;
        const folderSettings = { action: "save", name: "Networking notes", description: "TCP resources", listed: true };
        await api(settings, folderSettings, second, 404);
        await api(publicFolder, undefined, undefined, 401);
        assert.equal((await api(publicFolder, undefined, buyerCookie)).data.notes[0].id, id);
        await api(settings, folderSettings, educator);
        assert.equal((await api(publicFolder, undefined, buyerCookie)).data.name, folderSettings.name);
        await api(settings, { ...folderSettings, name: "Others" }, educator, 409);
        await api(`${publicFolder}/like`, { liked: true }, undefined, 401);
        for (const liked of [true, true, false]) {
            assert.deepEqual((await api(`${publicFolder}/like`, { liked }, buyerCookie)).data, { liked, likeCount: Number(liked) });
        }
        const requestId = randomUUID();
        for (let replay = 0; replay < 2; replay++) {
            assert.deepEqual((await api(`${publicFolder}/share`, { requestId }, buyerCookie)).data, { shareCount: 1 });
        }
        await api(settings, { ...folderSettings, listed: false }, educator);
        await api(publicFolder, undefined, buyerCookie, 404);
        await api(`${market}/${id}`, undefined, buyerCookie, 404);
        assert.equal((await preview(`${market}/${id}/preview/1`, buyerCookie)).status, 404);
        assert.equal((await preview(readerPage, buyerCookie)).status, 200);
        await api(settings, folderSettings, educator);
        assert.deepEqual((await api(publicFolder, undefined, buyerCookie)).data.notes, []);
        const { data: { note: unlistedAfterFolderHide } } = await api(`${notes}/${id}`, undefined, educator);
        assert.equal(unlistedAfterFolderHide.status, "unlisted");
        await api(statusPath, { action: "publish", rights: true, revision: unlistedAfterFolderHide.revision }, educator, 409);

        const originalPath = `${notes}/${id}/source`;
        assert.equal((await preview(originalPath)).status, 401);
        assert.equal((await preview(originalPath, second)).status, 404);
        const original = await preview(originalPath, educator);
        assert.equal(original.headers.get("Cache-Control"), "private, no-store");
        assert.match(original.headers.get("Content-Disposition") ?? "", /attachment; filename="note-.*\.pdf"/);
        assert.deepEqual(Buffer.from(await original.arrayBuffer()), document);
        assert.equal((await upload(second, unlistedAfterFolderHide.revision, 404)).code, "NOTE_NOT_FOUND");
        const { note: replaced } = await upload(educator, unlistedAfterFolderHide.revision, 200, "pdf", revisedDocument);
        assert.equal(replaced.status, "unlisted");
        assert.equal(replaced.verified, false);
        assert.equal(replaced.verificationRequestedAt, null);
        assert.equal(replaced.firstPublishedAt, published.firstPublishedAt);
        assert.deepEqual((await api(reader, undefined, buyerCookie)).data, { title: listing.title, pageCount: 6 });
        assert.equal((await preview(`${market}/${id}/preview/1`)).status, 401);
        assert.equal((await preview(`${market}/${id}/preview/1`, buyerCookie)).status, 404);
        await api(`${market}/${id}`, undefined, buyerCookie, 404);
        await assert.rejects(pool.query("UPDATE public.educator_notes SET status = 'published' WHERE id = $1", [id]), { code: "23514" });
        const { data: { note: replacementRequest } } = await review(replaced.revision);
        assert.equal((await approve(requested.revision)).rowCount, 0);
        const { note: replacedWhilePending } = await upload(educator, replacementRequest.revision, 200, "pdf", revisedDocument);
        assert.equal(replacedWhilePending.status, "unlisted");
        assert.equal(replacedWhilePending.verified, false);
        assert.equal(replacedWhilePending.verificationRequestedAt, null);
        assert.equal((await approve(replacementRequest.revision)).rowCount, 0);
        const { data: { note: latestRequest } } = await review(replacedWhilePending.revision);
        const replacementReviewClient = await pool.connect();
        try {
            const replacementDetail = await marketplaceDomain.detail(replacementReviewClient, marketplaceRecordId);
            assert.ok(replacementDetail?.actions.every(action => action.id !== "approve-version"));
            assert.equal(replacementDetail?.actions.some(action => action.id === "reject-version"), true);
            assert.equal((await api(reader, undefined, buyerCookie)).data.pageCount, 6);
        } finally {
            replacementReviewClient.release();
        }
        const reject = (revision: number) => pool.query(`UPDATE public.educator_notes
            SET status = 'unlisted', verification_requested_at = NULL, verification_rejected_at = now()
            WHERE id = $1 AND revision = $2 AND verification_requested_at IS NOT NULL AND NOT verified`, [id, revision]);
        assert.equal((await reject(replacementRequest.revision)).rowCount, 0);
        assert.equal((await reject(latestRequest.revision)).rowCount, 1);
        const { data: { note: rejected } } = await api(`${notes}/${id}`, undefined, educator);
        assert.equal(rejected.status, "unlisted");
        assert.equal(rejected.verified, false);
        assert.equal(rejected.verificationRequestedAt, null);
        assert.ok(rejected.verificationRejectedAt);
        assert.equal(rejected.revision, latestRequest.revision + 1);
        await api(statusPath, { action: "publish", rights: true, revision: rejected.revision }, educator, 409);
        await api(`${market}/${id}`, undefined, buyerCookie, 404);
        const { data: { note: retriedRequest } } = await review(rejected.revision);
        assert.equal(retriedRequest.verificationRejectedAt, null);
        assert.ok(retriedRequest.verificationRequestedAt);
        assert.equal((await approve(retriedRequest.revision)).rowCount, 1);
        const { data: { note: approvedReplacement } } = await api(`${notes}/${id}`, undefined, educator);
        assert.equal(approvedReplacement.status, "unlisted");
        assert.equal((await api(reader, undefined, buyerCookie)).data.pageCount, 7);
        const { data: { note: republished } } = await api(statusPath,
            { action: "publish", rights: true, revision: approvedReplacement.revision }, educator);
        await pool.query("UPDATE public.educator_notes SET verified = false WHERE id = $1", [id]);
        const { data: { note: revoked } } = await api(`${notes}/${id}`, undefined, educator);
        assert.equal(revoked.status, "unlisted");
        assert.equal(revoked.verificationRequestedAt, null);
        assert.equal((await api(statusPath, { action: "publish", rights: true, revision: republished.revision }, educator, 409)).data.code, "NOTE_CHANGED");
        assert.equal((await preview(readerPage, buyerCookie)).status, 200);
        const { data: { notes: [metadata] } } = await api(notes, undefined, educator);
        assert.deepEqual(Object.keys(metadata).sort(), ["course", "description", "fileSize", "firstPublishedAt", "folderId", "format", "id",
            "pageCount", "previewPageCount", "pricePaise", "publishedAt", "revision", "sample", "status", "subject", "title", "updatedAt", "verificationRejectedAt", "verificationRequestedAt", "verified"]);
        const { rows: [stored] } = await pool.query("SELECT source_bytes FROM public.educator_note_sources WHERE note_id = $1", [id]);
        assert.deepEqual(stored.source_bytes, revisedDocument);
        const discardId = randomUUID();
        const { data: { note: discarded } } = await api(notes, { ...listing, id: discardId }, educator);
        await api(`${notes}/${discardId}/status`, { action: "discard", revision: discarded.revision }, educator, 403);
        await api(`${notes}/${discardId}/status`, { action: "discard", revision: discarded.revision, currentPassword: "wrong" }, educator, 403);
        await api(`${notes}/${discardId}/status`, { action: "discard", revision: discarded.revision, currentPassword: passwords.password }, second, 404);
        await api(`${notes}/${discardId}/status`, { action: "discard", revision: discarded.revision, currentPassword: passwords.password }, educator);
        assert.equal((await pool.query("SELECT 1 FROM public.educator_notes WHERE id=$1", [discardId])).rowCount, 0);
        assert.equal((await api(notes, undefined, educator)).data.notes.length, 1);

        const { data: { note: finalRequest } } = await review(revoked.revision);
        assert.equal((await approve(finalRequest.revision)).rowCount, 1);
        const { data: { note: finalApproval } } = await api(`${notes}/${id}`, undefined, educator);
        const { data: { note: liveNote } } = await api(statusPath, { action: "publish", rights: true, revision: finalApproval.revision }, educator);
        await api(`${market}/${id}`, undefined, buyerCookie);
        assert.equal((await api(statusPath, { action: "discard", revision: liveNote.revision, currentPassword: passwords.password }, educator)).data.note, null);
        assert.deepEqual((await api(notes, undefined, educator)).data.notes, []);
        await api(`${notes}/${id}`, undefined, educator, 404);
        await api(`${market}/${id}`, undefined, buyerCookie, 404);
        assert.equal((await preview(`${notes}/${id}/source`, educator)).status, 404);
        assert.equal((await preview(`${market}/${id}/preview/1`, buyerCookie)).status, 404);
        assert.equal((await api(reader, undefined, buyerCookie)).data.pageCount, 7);

        await api(settings, { action: "delete", currentPassword: "wrong" }, educator, 403);
        await api(settings, { action: "delete", currentPassword: passwords.password }, second, 404);
        const deleted = (await api(settings, { action: "delete", currentPassword: passwords.password }, educator)).data;
        assert.deepEqual(deleted.notes, []);
        assert.ok(!deleted.folders.some((folder: { id: string }) => folder.id === folderId));
        await api(publicFolder, undefined, buyerCookie, 404);
        await api(`${notes}/${id}`, undefined, educator, 404);
        assert.equal((await api(reader, undefined, buyerCookie)).data.pageCount, 7);

        // 4-step folder creation, verification, price changes, bundle purchase, personal library & deletion preservation.
        const bundleFolderRes = await api(`${notes}/folders`, { name: "Algorithms Bundle", description: "Complete graphs & DP pack", pricePaise: 29900 }, educator, 201);
        const bundleFolderId = bundleFolderRes.data.folder.id;
        assert.equal(bundleFolderRes.data.folder.listed, false);
        assert.equal(bundleFolderRes.data.folder.status, "unlisted");
        await api(`/marketplace/folders/${bundleFolderId}`, undefined, buyerCookie, 404);
        await api(`${notes}/folders/${bundleFolderId}/status`, { action: "submit", revision: bundleFolderRes.data.folder.revision }, educator, 409);

        const bundledNoteId = randomUUID();
        const { data: { note: bundledNote } } = await api(notes, {
            id: bundledNoteId, title: "Graph Shortest Paths", subject: "Algorithms Bundle", course: "CS",
            description: "Dijkstra and Bellman-Ford derivations with proof notes.", pricePaise: 9900, sample: "Detailed graph derivation excerpt for public preview.",
        }, educator);
        await resetRateLimitPrefix("educators:limit:notes-upload:*");
        expectedSource = document;
        const bundledUploadRes = await nativeFetch(`${base}/api/educators${notes}/${bundledNoteId}/source`, {
            method: "POST", body: document, headers: { "X-Forwarded-For": ip, Cookie: educator, "X-Orbix-Educator": "1", "Content-Type": "application/octet-stream", "X-Orbix-Note-Revision": String(bundledNote.revision), "X-Orbix-Note-Format": "pdf" },
        });
        assert.equal(bundledUploadRes.status, 200);
        const { note: bundledUploaded } = (await bundledUploadRes.json()) as { note: { revision: number } };
        const { data: { note: bundledSubmitted } } = await api(`${notes}/${bundledNoteId}/status`, { action: "request-verification", revision: bundledUploaded.revision }, educator);
        await pool.query("UPDATE public.educator_notes SET verified = true WHERE id = $1 AND verification_requested_at IS NOT NULL", [bundledNoteId]);
        const { data: { note: bundledApproved } } = await api(`${notes}/${bundledNoteId}`, undefined, educator);
        await api(`${notes}/${bundledNoteId}/status`, { action: "publish", revision: bundledApproved.revision, rights: true }, educator);

        const folderSubmitted = await api(`${notes}/folders/${bundleFolderId}/status`, { action: "submit", revision: bundleFolderRes.data.folder.revision }, educator);
        await pool.query("UPDATE public.educator_note_folders SET verified = true WHERE id = $1 AND verification_requested_at IS NOT NULL", [bundleFolderId]);
        const folderApproved = (await api(notes, undefined, educator)).data.folders.find((f: { id: string }) => f.id === bundleFolderId);
        const folderPublished = await api(`${notes}/folders/${bundleFolderId}/status`, { action: "publish", revision: folderApproved.revision, rights: true }, educator);
        assert.equal(folderPublished.data.folder.status, "published");
        assert.equal(folderPublished.data.folder.listed, true);

        const repricedFolder = await api(`${notes}/folders/${bundleFolderId}/details`, { revision: folderPublished.data.folder.revision, pricePaise: 34900 }, educator);
        assert.equal(repricedFolder.data.folder.verified, true);
        assert.equal(repricedFolder.data.folder.status, "published");
        const marketFolderList = (await api("/marketplace/folders", undefined, buyerCookie)).data.folders;
        assert.ok(marketFolderList.some((item: { id: string; pricePaise: number }) => item.id === bundleFolderId && item.pricePaise === 34900));
        const marketSearch = (await api(`${market}?q=Dijkstra&subject=Algorithms%20Bundle&format=pdf&facets=1`, undefined, buyerCookie)).data;
        assert.deepEqual(marketSearch.notes.map((item: { id: string }) => item.id), [bundledNoteId]);
        assert.ok(marketSearch.subjects.includes("Algorithms Bundle"));
        const collectionSearch = (await api("/marketplace/folders?q=Dijkstra&course=CS", undefined, buyerCookie)).data.folders;
        const matchingBundle = collectionSearch.find((item: { id: string }) => item.id === bundleFolderId);
        assert.equal(matchingBundle?.individualTotalPaise, 9900);
        assert.deepEqual(matchingBundle?.coverNotes.map((item: { id: string }) => item.id), [bundledNoteId]);

        await api("/marketplace/creators", undefined, undefined, 401);
        const creatorList = (await api("/marketplace/creators", undefined, buyerCookie)).data.creators;
        const listedCreator = creatorList.find((item: { publicId: string }) => item.publicId === catalogCreatorId);
        assert.ok(listedCreator);
        assert.ok(listedCreator.listedFolderCount >= 1);
        assert.ok(listedCreator.bundleFolderCount >= 1);
        assert.ok(listedCreator.publishedNoteCount >= 1);
        const creatorStorefront = (await api(`/marketplace/creators/${catalogCreatorId}`, undefined, buyerCookie)).data;
        assert.equal(creatorStorefront.creator.publicId, catalogCreatorId);
        assert.ok(creatorStorefront.folders.some((item: { id: string }) => item.id === bundleFolderId));
        assert.ok(creatorStorefront.notes.some((item: { id: string }) => item.id === bundledNoteId));
        assert.ok((await api("/marketplace/creators", undefined, educator)).data.creators.some((item: { publicId: string }) => item.publicId === catalogCreatorId));

        const buyerLibraryBeforeBundle = (await api("/marketplace/library", undefined, buyerCookie)).data.folders;
        assert.ok(buyerLibraryBeforeBundle.some((item: { folderId: string; notes: Array<{ id: string }> }) => item.folderId === folderId && item.notes.some(n => n.id === id)));

        const staleBundleOrder = await api(`/marketplace/folders/${bundleFolderId}/checkout`, {
            expectedPricePaise: 34900, expectedNoteIds: [], expectedOwnedNoteCount: 0,
        }, buyerCookie, 409);
        assert.equal(staleBundleOrder.data.code, "NOTE_FOLDER_CONTENT_CHANGED");
        expectedOrderAmount = 34900;
        nextOrderId = `order_b${runId}`;
        const folderCheckoutOrder = await api(`/marketplace/folders/${bundleFolderId}/checkout`, {
            expectedPricePaise: 34900, expectedNoteIds: [bundledNoteId], expectedOwnedNoteCount: 0,
        }, buyerCookie);
        assert.equal(folderCheckoutOrder.data.amount, 34900);
        const folderPaymentId = `pay_${randomUUID().replace(/-/g, "").slice(0, 14)}`;
        await pool.query("UPDATE public.educator_note_folder_purchases SET razorpay_payment_id = $2, captured_at = now() WHERE razorpay_order_id = $1", [folderCheckoutOrder.data.orderId, folderPaymentId]);
        assert.equal((await api(`${market}/${bundledNoteId}/checkout`, undefined, buyerCookie)).data.purchased, true);
        const updatedLibrary = (await api("/marketplace/library", undefined, buyerCookie)).data.folders;
        const purchasedFolderEntry = updatedLibrary.find((item: { folderId: string }) => item.folderId === bundleFolderId);
        assert.equal(purchasedFolderEntry?.purchasedAsFolder, true);
        assert.ok(purchasedFolderEntry?.notes.some((n: { id: string }) => n.id === bundledNoteId));

        await api(`${notes}/folders/${bundleFolderId}`, { action: "delete", currentPassword: passwords.password }, educator);
        await api(`/marketplace/folders/${bundleFolderId}`, undefined, buyerCookie, 404);
        await api(`${market}/${bundledNoteId}`, undefined, buyerCookie, 404);
        assert.equal((await api(`${market}/${bundledNoteId}/read`, undefined, buyerCookie)).data.title, "Graph Shortest Paths");
        const libraryAfterDelete = (await api("/marketplace/library", undefined, buyerCookie)).data.folders;
        assert.equal(libraryAfterDelete.find((item: { folderId: string }) => item.folderId === bundleFolderId)?.stillListed, false);
        refunded = listing.pricePaise;
        paymentStatus = "refunded";
        assert.equal((await sendWebhook("refund.processed", { refund: { entity: { payment_id: paymentId } } })).status, 200);
        assert.equal((await preview(readerPage, buyerCookie)).status, 404);
    });
    const clubProbe = await nativeFetch(`${base}/api/club-fixture`, { headers: { Cookie: educator } });
    assert.equal(clubProbe.status, 401);
    messages.delete(email);
    const existingSignup = await api("/signup/code", { email: email.toUpperCase() }, undefined, 409);
    assert.equal(existingSignup.data.code, "EDUCATOR_EXISTS");
    assert.equal(messages.has(email), false);
    const { data: initial } = await api("/status", undefined, educator);
    assert.ok(initial.emailVerifiedAt);
    assert.ok(initial.platform.verifiedAt);
    assert.equal((await api("/settings/privacy-preferences", undefined, educator)).data.preferences.anonymousTelemetry, false);
    await api("/settings/privacy-preferences", { anonymousTelemetry: true }, educator);
    assert.equal((await api("/settings/privacy-preferences", undefined, educator)).data.preferences.anonymousTelemetry, true);
    const replyTo = `creator-${runId}@example.org`;
    async function help(path: string, cookie: string, body?: object, expected = 200) {
        const result = await nativeFetch(`${base}/api/help${path}`, {
            headers: { Cookie: cookie, "X-Orbix-Educator": "1", "Content-Type": "application/json" },
            ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
        });
        assert.equal(result.status, expected);
        return result.json();
    }
    const { ticket } = await help("/tickets", educator, {
        category: "general_inquiry", subject: "Educator settings test", description: "A support ticket from the educator workspace.",
        contactEmail: replyTo, sourceAccountType: "club", sourceAccountId: "spoofed",
    }, 201);
    const { rows: [source] } = await pool.query(`SELECT source_account_type, source_account_id, source_account_email, contact_email
        FROM public.help_tickets WHERE id = $1`, [ticket.id]);
    assert.deepEqual(source, {
        source_account_type: "educator", source_account_id: initial.id, source_account_email: email, contact_email: replyTo,
    });
    assert.equal((await help("/tickets", second)).tickets.length, 0);
    await help(`/tickets/${ticket.id}`, second, undefined, 403);
    await help(`/tickets/${ticket.id}/messages`, second, { message: "Denied reply" }, 403);
    await help(`/tickets/${ticket.id}/messages`, educator, { message: "Owner follow-up" }, 201);
    assert.equal((await help(`/tickets/${ticket.id}`, educator)).ticket.messages.length, 2);
    const exportData = (await api("/settings/export",{currentPassword:passwords.password},educator)).data;
    assert.equal(exportData.archivePayload.data.identity[0].email,email);
    assert.equal(exportData.archivePayload.data.support[0].id, ticket.id);
    assert.match(exportData.sha256Checksum, /^[a-f0-9]{64}$/);
    assert.equal((await api("/settings/export/info", undefined, educator)).data.recentExports[0].exportId, exportData.exportId);
    const download = await nativeFetch(`${base}/api/educators/settings/export/download/${exportData.exportId}`, { headers: { Cookie: educator } });
    assert.equal(download.status, 200);
    assert.deepEqual(await download.json(), exportData.archivePayload);
    await api(`/settings/export/download/${exportData.exportId}`, undefined, second, 404);
    await api("/settings/export", { categories: ["resumes"], stepUpPassword: passwords.password }, educator, 400);
    await api("/settings/export", { categories: ["identity"], stepUpPassword: passwords.password }, educator, 429);
    const secondEmail = `creator-${runId}@example.org`;
    const challenge = (await api("/settings/export/request-code", {}, second)).data;
    const archiveCode = messages.get(secondEmail);
    assert.match(archiveCode ?? "", /^\d{6}$/);
    await api("/settings/export", { categories: ["analytics"], challengeId: challenge.challengeId,
        stepUpOtp: archiveCode === "000000" ? "999999" : "000000" }, second, 400);
    const customized = (await api("/settings/export", { categories: ["analytics"], challengeId: challenge.challengeId,
        stepUpOtp: archiveCode }, second)).data;
    assert.deepEqual(Object.keys(customized.archivePayload.data), ["analytics"]);
    assert.equal((await pool.query("SELECT 1 FROM public.educator_email_challenges WHERE id=$1", [challenge.challengeId])).rowCount, 0);
    assert.doesNotMatch(JSON.stringify(exportData),/password_hash|token_hash|session_hash/);
    const { data: preview } = await api("/platform/preview", undefined, educator);
    assert.equal(preview.profile.countStatus, "hidden");
    const previewPath = `/platform/preview?platformId=${initial.platform.id}`;
    assert.equal(preview.profile.handle, "@science");
    async function releaseRefreshLease() {
        await pool.query("UPDATE public.verified_educator_platforms SET metadata_refresh_after=now() WHERE platform_account_id=$1", [initial.platform.id]);
    }
    const manualPath = "/platform/refresh";
    const body = { platformId: initial.platform.id };
    customUrl = "https://www.youtube.com/%40newscience";
    title = "New science";
    avatar = "https://yt3.ggpht.com/new";
    statistics = { hiddenSubscriberCount: false, subscriberCount: "123" };
    assert.equal((await api(previewPath, undefined, educator)).data.profile.handle, "@science");
    await api(manualPath, body, second, 409);
    await api(manualPath, body, educator, 429);
    await releaseRefreshLease();
    const {data: refreshed} = await api(manualPath, body, educator);
    assert.equal(refreshed.profile.handle, "@newscience");
    assert.equal(refreshed.profile.name, title);
    assert.equal(refreshed.profile.avatar, avatar);
    assert.equal(refreshed.profile.count, 123);
    assert.ok(refreshed.profile.syncedAt);
    assert.deepEqual((await api(previewPath, undefined, educator)).data, refreshed);

    // Automatic refresh picks up later count changes after the freshness window.
    statistics = { subscriberCount: "124" };
    await pool.query(`UPDATE public.verified_educator_platforms SET metadata_refresh_after=now(),
        profile_metadata=jsonb_set(profile_metadata, '{syncedAt}', to_jsonb(now() - interval '3 minutes'))
        WHERE platform_account_id=$1`, [initial.platform.id]);
    const {data: automatic} = await api(previewPath, undefined, educator);
    assert.equal(automatic.profile.count, 124);

    await releaseRefreshLease();
    failYouTube = true;
    await api(manualPath, body, educator, 503);
    failYouTube = false;
    await releaseRefreshLease();
    returnedChannel = substituteId;
    await api(manualPath, body, educator, 409);
    assert.deepEqual((await api(previewPath, undefined, educator)).data, automatic);
    returnedChannel = channelId;
    assert.deepEqual((await api(previewPath, undefined, second)).data, {profile:null});
    assert.equal((await api("/preview", { platform: "medium", reference: "https://medium.com/@lesson" })).data.profile, null);
    const duplicateEmail = `duplicate-${runId}@example.org`;
    const duplicateAttempt = await start(duplicateEmail);
    const duplicateForm = details(duplicateEmail);
    const { data: expiredSignupProof } = await api("/signup/platform/challenge", duplicateForm, duplicateAttempt);
    await pool.query("UPDATE public.educator_signup_attempts SET proof_expires_at = now() WHERE challenge_id = $1", [expiredSignupProof.challengeId]);
    await api("/signup/platform/verify", { challengeId: expiredSignupProof.challengeId }, duplicateAttempt, 409);
    const { data: duplicateClaim } = await api("/signup/platform/challenge", duplicateForm, duplicateAttempt);
    description = duplicateClaim.code;
    await api("/signup/platform/verify", { challengeId: duplicateClaim.challengeId }, duplicateAttempt);
    await api("/signup", duplicateForm, duplicateAttempt, 409);
    assert.equal((await pool.query("SELECT id FROM public.educator_accounts WHERE email = $1", [duplicateEmail])).rowCount, 0);

    await api("/platform", { remove: true }, educator, 409);
    await api("/platform", { platform: "youtube", reference: "@science", revoke: true }, educator, 409);
    await assert.rejects(pool.query("DELETE FROM public.verified_educator_platforms WHERE platform_account_id=$1", [initial.platform.id]), {code: "23503"});
    await api("/settings/profile", { ...details(email), firstName: "Updated", lastName: "Educator" }, educator);
    const updatedStatus = (await api("/status", undefined, educator)).data;
    assert.equal(updatedStatus.firstName, "Updated");
    assert.equal(updatedStatus.lastName, "Educator");
    assert.equal(updatedStatus.creatorName, refreshed.profile.name);
    const failedStart = await api("/settings/platform/start", { currentPassword: "wrong", intent: "add" }, educator, 403);
    assert.ok(!failedStart.cookie);
    await api("/signup/platform/challenge", { platform: "youtube", reference: "@additional" }, educator, 409);
    await api("/visibility", undefined, "token=personal-or-club-session", 401);
    await api("/analytics", undefined, undefined, 401);
    const initialProfile = (await api("/visibility", undefined, educator)).data;
    assert.deepEqual(initialProfile,
        { publicId: initialProfile.publicId, bio: "", visible: true, showPlatform: false, platformId: null });
    assert.match(initialProfile.publicId, /^[a-f0-9-]{36}$/);
    assert.equal((await api(`/public/${initialProfile.publicId}`)).data.platform.name, initial.platform.platform);
    const profileFields = { bio: "Science teacher", showPlatform: true, platformId: initial.platform.id };
    const { data: privateDraft } = await api("/visibility", { ...profileFields, visible: false }, educator);
    assert.equal(privateDraft.platformId, initial.platform.id);
    await api(`/public/${privateDraft.publicId}`, undefined, undefined, 404);
    await api(`/public/${privateDraft.publicId}/resources`, undefined, undefined, 404);
    await api("/visibility", { ...profileFields, visible: true, platformId: (await api("/status", undefined, second)).data.platform.id }, educator, 409);
    const { data: publication } = await api("/visibility", { ...profileFields, visible: true }, educator);
    assert.equal(publication.publicId, privateDraft.publicId);
    const publicPath = `/public/${publication.publicId}`;
    const { data: published } = await api(publicPath);
    assert.equal(published.bio, "Science teacher");
    assert.equal(published.creatorName, refreshed.profile.name);
    assert.equal(published.username, details(email).username);
    assert.ok(published.platform.verifiedAt);
    assert.deepEqual(Object.keys(published).sort(), ["bio", "creatorName", "platform", "platforms", "publicId", "username"]);
    assert.ok((await api("/public")).data.educators.some((profile: { publicId: string }) => profile.publicId === publication.publicId));
    await t.test("creator subscriptions are unique, private to the viewer and filtered by discovery visibility", async () => {
        const followerId = randomUUID();
        await pool.query("INSERT INTO public.users(id,email,username,account_type) VALUES ($1,$2,$3,'personal')",
            [followerId, `follower-${runId}@example.org`, `follower${runId}`]);
        try {
            const cookie = `token=${jwt.sign({ sub: followerId, accountType: "personal" }, process.env.JWT_SECRET!,
                { issuer: "orbix", audience: "orbix-users" })}`;
            const endpoint = `${publicPath}/subscription`;
            await api(endpoint, { subscribed: true }, undefined, 401);
            await api(endpoint, { subscribed: "true" }, cookie, 400);
            const duplicate = await Promise.all(Array.from({ length: 4 }, () => api(endpoint, { subscribed: true }, cookie)));
            for (const { data } of duplicate) assert.deepEqual(data, { subscribed: true, subscriberCount: 1 });
            assert.deepEqual((await api(endpoint)).data, { subscribed: false, subscriberCount: 1 });
            await api("/public?following=true", undefined, undefined, 401);
            const following = async () => (await api("/public?following=true", undefined, cookie)).data.educators;
            assert.deepEqual((await following()).map((profile: { publicId: string }) => profile.publicId), [publication.publicId]);
            await api("/visibility", { ...profileFields, visible: false }, educator);
            await api(endpoint, undefined, cookie, 404);
            await api(endpoint, { subscribed: true }, cookie, 404);
            assert.deepEqual(await following(), []);
            await api("/visibility", { ...profileFields, visible: true }, educator);
            assert.deepEqual((await api(endpoint, undefined, cookie)).data, { subscribed: true, subscriberCount: 1 });
            const other = (await api("/visibility", { visible: true, bio: "", showPlatform: false }, second)).data;
            await api(`/public/${other.publicId}/subscription`, { subscribed: true }, cookie);
            assert.equal((await following()).length, 2);
            await api("/visibility", { visible: false, bio: "", showPlatform: false }, second);
            for (let attempt = 0; attempt < 2; attempt++) {
                assert.deepEqual((await api(endpoint, { subscribed: false }, cookie)).data, { subscribed: false, subscriberCount: 0 });
            }
            assert.deepEqual(await following(), []);
        } finally {
            await pool.query("DELETE FROM public.users WHERE id=$1", [followerId]);
        }
    });
    assert.equal((await api(`${publicPath}/visit`, {})).data.accepted, false);
    await pool.query(`INSERT INTO public.educator_profile_daily_visits (educator_id, visit_day, visits)
        VALUES ($1, (now() AT TIME ZONE 'UTC')::date, 3)`, [initial.id]);
    assert.equal((await api("/analytics?days=7", undefined, educator)).data.profileVisits, 3);
    assert.equal((await api("/analytics?days=7", undefined, second)).data.profileVisits, 0);
    await pool.query("UPDATE public.educator_accounts SET status = 'suspended' WHERE id = $1", [initial.id]);
    await api(publicPath, undefined, undefined, 404);
    await api("/analytics", undefined, educator, 401);
    await pool.query("UPDATE public.educator_accounts SET status = 'active' WHERE id = $1", [initial.id]);
    const { data: hidden } = await api("/visibility", { visible: false, bio: "Science teacher", showPlatform: true }, educator);
    assert.equal(hidden.publicId, publication.publicId);
    assert.equal(hidden.showPlatform, false);
    await api(publicPath, undefined, undefined, 404);

    const markdownBio = "## Science lessons\n\n" + "**Experiments** and notes for curious learners.\n".repeat(15);
    const brandingFields = { ...profileFields, bio: markdownBio.trim(), visible: false };
    const saveBanner = async (file: Blob, visible = false, expected = 200) => {
        const form = new FormData();
        form.set("profile", JSON.stringify({ ...brandingFields, visible }));
        form.set("banner", file, "science-banner.png");
        const response = await nativeFetch(`${base}/api/educators/visibility`, {
            method: "POST", headers: { Cookie: educator, "X-Orbix-Educator": "1", "X-Forwarded-For": ip }, body: form,
        });
        const data = await response.json();
        assert.equal(response.status, expected, data.code);
        return data;
    };
    const readBanner = (path: string, cookie?: string) => nativeFetch(`${base}/api${path}`, cookie ? { headers: { Cookie: cookie } } : {});
    const file = new Blob([png], { type: "image/png" });
    const brandedDraft = await saveBanner(file);
    const draftBannerId = brandedDraft.bannerUrl.split("/").at(-1);
    const draftPublicBanner = `/educators${publicPath}/banner/${draftBannerId}`;
    assert.equal(brandedDraft.bio, brandingFields.bio);
    assert.equal((await api("/visibility", undefined, educator)).data.bannerUrl, brandedDraft.bannerUrl);
    const ownerBanner = await readBanner(brandedDraft.bannerUrl, educator);
    assert.equal(ownerBanner.status, 200);
    assert.equal(ownerBanner.headers.get("Content-Type"), "image/webp");
    assert.equal(ownerBanner.headers.get("Cache-Control"), "private, no-store");
    assert.deepEqual(Buffer.from(await ownerBanner.arrayBuffer()), webp);
    assert.equal((await readBanner(brandedDraft.bannerUrl, second)).status, 404);
    assert.equal((await readBanner(draftPublicBanner)).status, 404);
    assert.equal((await saveBanner(new Blob(["invalid image"], { type: "image/png" }), true, 400)).code, "INVALID_BANNER");
    assert.equal((await api("/visibility", undefined, educator)).data.bannerUrl, brandedDraft.bannerUrl);
    await api("/visibility", { ...brandingFields, visible: true }, educator);
    const { data: brandedPublic } = await api(publicPath);
    assert.equal(brandedPublic.bio, brandingFields.bio);
    assert.equal(brandedPublic.bannerUrl, draftPublicBanner);
    assert.equal((await readBanner(brandedPublic.bannerUrl)).status, 200);
    const replaced = await saveBanner(file, true);
    assert.notEqual(replaced.bannerUrl, brandedDraft.bannerUrl);
    assert.equal((await readBanner(brandedPublic.bannerUrl)).status, 404);
    const { data: replacedPublic } = await api(publicPath);
    assert.equal((await readBanner(replacedPublic.bannerUrl)).status, 200);
    await api("/visibility", brandingFields, educator);
    assert.equal((await readBanner(replacedPublic.bannerUrl)).status, 404);
    assert.equal((await readBanner(replaced.bannerUrl, educator)).status, 200);
    const { data: removed } = await api("/visibility", { ...brandingFields, removeBanner: true }, educator);
    assert.equal(removed.bannerUrl, undefined);
    assert.equal((await readBanner(replaced.bannerUrl, educator)).status, 404);
    assert.equal(banners.size, 0);

    await resetRateLimitPrefix("educators:limit:confirm-password:*");
    const attempt = (await api("/settings/platform/start", {currentPassword: passwords.password}, educator)).cookie!;
    const cookies = educator + "; " + attempt;
    const replacement = {platform: "youtube", reference: "@replacement"};
    await api("/settings/platform/confirm", replacement, cookies, 409);
    returnedChannel = substituteId;
    await api("/signup/platform/challenge", replacement, attempt, 409);
    await api("/signup/platform/challenge", replacement, second + "; " + attempt, 409);
    const {data: duplicate} = await api("/signup/platform/challenge", replacement, cookies);
    description = duplicate.code;
    await api("/signup/platform/verify", {challengeId:duplicate.challengeId}, attempt, 409);
    await api("/signup/platform/verify", {challengeId:duplicate.challengeId}, cookies);
    await api("/settings/platform/confirm", replacement, second + "; " + attempt, 409);
    await api("/settings/platform/confirm", replacement, cookies, 409);
    assert.deepEqual((await api("/status", undefined, educator)).data.platform, initial.platform);
    returnedChannel = "UC" + randomBytes(16).toString("base64url");
    const {data: fresh} = await api("/signup/platform/challenge", replacement, cookies);
    description = fresh.code;
    await api("/signup/platform/verify", {challengeId:fresh.challengeId}, cookies);
    await api("/settings/platform/confirm", replacement, cookies);
    await api("/settings/platform/confirm", replacement, cookies, 409);
    assert.equal((await api("/status", undefined, educator)).data.platform.reference, replacement.reference);

    await resetRateLimitPrefix("educators:limit:confirm-password:*");

    const addAttempt = (await api("/settings/platform/start", { currentPassword: passwords.password, intent: "add" }, educator)).cookie!;
    const addCookies = educator + "; " + addAttempt;
    const addition = { platform: "youtube", reference: "@additional" };
    await api("/settings/platform/confirm", addition, addCookies, 409);
    const existing = await api("/signup/platform/challenge", {
        platform: "youtube", reference: `https://www.youtube.com/channel/${returnedChannel}`,
    }, addCookies);
    assert.equal(existing.data.alreadyLinked, true);
    assert.equal(existing.data.code, undefined);
    assert.equal(existing.data.challengeId, undefined);
    assert.equal((await api("/platforms", undefined, educator)).data.platforms.length, 1);
    await api("/settings/platform/confirm", replacement, addCookies, 409);
    returnedChannel = "UC" + randomBytes(16).toString("base64url");
    const { data: addProof } = await api("/signup/platform/challenge", addition, addCookies);
    description = addProof.code;
    await api("/signup/platform/verify", { challengeId: addProof.challengeId }, addCookies);
    await api("/settings/platform/confirm", addition, addCookies);
    const { data: linkedPlatforms } = await api("/platforms", undefined, educator);
    assert.equal(linkedPlatforms.platforms.length, 2);
    assert.equal(linkedPlatforms.platforms[0].reference, replacement.reference);
    assert.equal(linkedPlatforms.platforms[0].isPrimary, true);
    assert.equal(linkedPlatforms.platforms[1].isPrimary, false);
    assert.equal(linkedPlatforms.platforms[1].reference, addition.reference);
    assert.equal((await api("/status", undefined, educator)).data.platform.id, linkedPlatforms.platforms[0].id);
    const additionalPath = `/platform/preview?platformId=${linkedPlatforms.platforms[1].id}`;
    assert.ok((await api(additionalPath, undefined, educator)).data.profile);
    assert.equal((await api(additionalPath, undefined, second)).data.profile, null);

    const additionalId = linkedPlatforms.platforms[1].id;
    await api("/visibility", { visible: true, bio: "" }, educator);
    const visiblePlatforms = async () => (await api(publicPath)).data.platforms.map((entry: { id: string }) => entry.id);
    const allPlatformIds = [linkedPlatforms.platforms[0].id, additionalId];
    assert.deepEqual(await visiblePlatforms(), allPlatformIds);
    await api("/settings/platform/visibility", { platformId: allPlatformIds[0], show: false }, educator, 409);
    await api("/settings/platform/visibility", { platformId: additionalId, show: false }, second, 409);
    await api("/settings/platform/visibility", { platformId: additionalId, show: false }, educator);
    assert.deepEqual(await visiblePlatforms(), allPlatformIds.slice(0, 1));
    await api("/settings/platform/visibility", { platformId: additionalId, show: true }, educator);
    assert.deepEqual(await visiblePlatforms(), allPlatformIds);
    await api("/visibility", { visible: false, bio: "" }, educator);

    await api("/settings/platform/start", { currentPassword: passwords.password, intent: "edit", platformId: additionalId }, second, 404);
    const editAttempt = (await api("/settings/platform/start", {
        currentPassword: passwords.password, intent: "edit", platformId: additionalId,
    }, educator)).cookie!;
    const editCookies = educator + "; " + editAttempt;
    const renamed = { ...addition, reference: "@renamed" };
    const { data: editProof } = await api("/signup/platform/challenge", renamed, editCookies);
    description = editProof.code;
    await api("/signup/platform/verify", { challengeId: editProof.challengeId }, editCookies);
    await api("/settings/platform/confirm", { ...renamed, platformId: linkedPlatforms.platforms[0].id }, editCookies, 409);
    await api("/settings/platform/confirm", { ...renamed, platformId: additionalId }, editCookies);
    const { data: edited } = await api("/platforms", undefined, educator);
    assert.equal(edited.platforms.length, 2);
    assert.deepEqual(edited.platforms[0], linkedPlatforms.platforms[0]);
    assert.equal(edited.platforms[1].id, additionalId);
    assert.equal(edited.platforms[1].reference, renamed.reference);

    const primaryId = edited.platforms[0].id;
    const primaryEditAttempt = (await api("/settings/platform/start", {
        currentPassword: passwords.password, intent: "edit", platformId: primaryId,
    }, educator)).cookie!;
    const primaryEditCookies = educator + "; " + primaryEditAttempt;
    const newPrimary = { ...replacement, reference: "@new-primary" };
    returnedChannel = "UC" + randomBytes(16).toString("base64url");
    const { data: primaryProof } = await api("/signup/platform/challenge", newPrimary, primaryEditCookies);
    description = primaryProof.code;
    await api("/signup/platform/verify", { challengeId: primaryProof.challengeId }, primaryEditCookies);
    await api("/settings/platform/confirm", { ...newPrimary, platformId: primaryId }, primaryEditCookies);
    const { data: primaryEdited } = await api("/platforms", undefined, educator);
    assert.equal(primaryEdited.platforms.length, 2);
    assert.equal(primaryEdited.platforms[0].reference, newPrimary.reference);
    assert.deepEqual(primaryEdited.platforms[1], edited.platforms[1]);

    const { cookie: parallelSession } = await api("/signin", { email, password: passwords.password });
    const { data: deviceSessions } = await api("/settings/sessions", undefined, educator);
    assert.equal(deviceSessions.sessions.length, 2);
    assert.equal(deviceSessions.overview.currentSession.isCurrentSession, true);
    assert.equal(deviceSessions.overview.currentSession.locationSummary, "Test City, Test Region, Test Country");
    assert.match(deviceSessions.overview.currentSession.ipAddressMasked, /\*/);
    const otherDevice = deviceSessions.sessions.find((session: { current: boolean }) => !session.current);
    await api("/settings/sessions/revoke", { sessionId: deviceSessions.overview.currentSession.sessionId }, educator, 404);
    await api("/settings/sessions/revoke", { sessionId: otherDevice.sessionId }, educator);
    await api("/status", undefined, parallelSession, 401);
    const { cookie: additionalSession } = await api("/signin", { email, password: passwords.password });
    assert.equal((await api("/settings/sessions/revoke-others", {}, educator)).data.revokedCount, 1);
    await api("/status", undefined, additionalSession, 401);
    await api("/settings/password", {...passwords,currentPassword:"wrong"}, educator, 403);
    const changed = "Z62*MaKxR2";
    const rotated = (await api("/settings/password", {currentPassword:passwords.password,password:changed,passwordConfirm:changed}, educator)).cookie!;
    await api("/status", undefined, educator, 401);
    await api("/status", undefined, rotated);

    const { cookie: resetPeer } = await api("/signin", { email, password: changed });
    const { data: firstResetChallenge } = await api("/settings/password/reset/send", {}, rotated);
    const oldResetCode = { challengeId: firstResetChallenge.challengeId, code: messages.get(email) };
    await api("/settings/password/reset/send", {}, rotated, 429);
    const { data: resetAccount } = await api("/status", undefined, rotated);
    const { default: redisClient } = await import("../../redis/client.js");
    // Advance past the resend cooldown without waiting a real minute.
    await redisClient.del(`educators:limit:settings-reset:${createHash("sha256").update(resetAccount.id).digest("hex")}`);
    const { data: resetChallenge } = await api("/settings/password/reset/send", {}, rotated);
    const resetCode = { challengeId: resetChallenge.challengeId, code: messages.get(email) };
    await api("/settings/password/reset/verify", oldResetCode, rotated, 400);
    await api("/settings/password/reset/verify", resetCode, resetPeer, 400);
    const { data: proof } = await api("/settings/password/reset/verify", resetCode, rotated);
    await api("/settings/password/reset/verify", resetCode, rotated, 400);
    const resetPassword = { resetProofToken: proof.resetProofToken, newPassword: "V3#PkMvKq", confirmPassword: "V3#PkMvKq" };
    await api("/settings/password/reset/complete", resetPassword, resetPeer, 400);
    const { cookie: resetSession } = await api("/settings/password/reset/complete", resetPassword, rotated);
    await api("/status", undefined, resetPeer, 401);
    await api("/status", undefined, rotated, 401);
    await api("/status", undefined, resetSession);
    await api("/settings/password/reset/complete", resetPassword, resetSession, 400);

    messages.delete(email);
    const { data: recovery } = await api("/recovery/code", { email });
    await api("/recovery/code", { email: `absent-${runId}@example.org` });
    for (let i = 0; i < 25 && !messages.has(email); i++) await new Promise(resolve => setTimeout(resolve, 20));
    const next = { password: "H82!KoVkJ", passwordConfirm: "H82!KoVkJ" };
    await api("/recovery/reset", { email, ...next, challengeId: recovery.challengeId, code: messages.get(email) });
    await api("/status", undefined, resetSession, 401);
    await api("/status", undefined, educator, 401);
    await api("/signin", { email, password: passwords.password }, undefined, 401);
    const { cookie: newSession } = await api("/signin", { identifier: details(email).username.toUpperCase(), password: next.password });
    // A pre-migration account without evidence can authenticate for repair only.
    const legacyEmail = `legacy-${runId}@example.org`;
    const legacy = (await pool.query(`INSERT INTO public.educator_accounts(id,email,password_hash,first_name,last_name,username,email_verified_at,consent_version,status)
        SELECT gen_random_uuid(),$2,password_hash,'Legacy','Teacher','legacy-' || left(md5($2), 12),now(),'v1.0','verification_required'
        FROM public.educator_accounts WHERE email=$1 RETURNING id`, [email,legacyEmail])).rows[0];
    const legacySession = (await api("/signin",{email:legacyEmail,password:next.password})).cookie!;
    assert.equal((await api("/status",undefined,legacySession)).data.platform,null);
    await api("/visibility",undefined,legacySession,401);
    await assert.rejects(pool.query("UPDATE public.educator_accounts SET status='active' WHERE id=$1",[legacy.id]), {code:"23514"});
    const repair = (await api("/settings/platform/start",{currentPassword:next.password},legacySession)).cookie!;
    const repairCookies = legacySession + "; " + repair;
    returnedChannel = "UC"+randomBytes(16).toString("base64url");
    const repairCode = (await api("/signup/platform/challenge",replacement,repairCookies)).data;
    description = repairCode.code;
    await api("/signup/platform/verify",{challengeId:repairCode.challengeId},repairCookies);
    await api("/settings/platform/confirm",replacement,repairCookies);
    assert.ok((await api("/status",undefined,legacySession)).data.platform.verifiedAt);
    await api("/visibility",undefined,legacySession);

    const switchPath = "/settings/platform/primary";
    const switchAdd = await api("/settings/platform/start", { currentPassword: next.password, intent: "add" }, legacySession);
    const switchCookies = legacySession + "; " + switchAdd.cookie;
    returnedChannel = "UC" + randomBytes(16).toString("base64url");
    const twitch = { platform: "twitch", reference: "https://www.twitch.tv/Orbix_Teacher" };
    const { data: switchProof } = await api("/signup/platform/challenge", twitch, switchCookies);
    description = switchProof.code;
    await api("/signup/platform/verify", { challengeId: switchProof.challengeId }, switchCookies);
    await api("/settings/platform/confirm", twitch, switchCookies);
    const { data: beforeSwitch } = await api("/platforms", undefined, legacySession);
    const [original, alternate] = beforeSwitch.platforms;
    assert.equal(alternate.platform, "twitch");
    assert.equal(alternate.reference, "orbix_teacher");
    const switchBody = { currentPassword: next.password, platformId: alternate.id };
    await api(switchPath, { ...switchBody, currentPassword: "wrong" }, legacySession, 403);
    await api(switchPath, { ...switchBody, currentPassword: passwords.password }, second, 404);
    assert.equal((await api("/status", undefined, legacySession)).data.platform.id, original.id);
    await api(switchPath, switchBody, legacySession);
    assert.equal((await api("/status", undefined, legacySession)).data.platform.id, alternate.id);
    assert.deepEqual((await api("/platforms", undefined, legacySession)).data.platforms,
        [{ ...alternate, isPrimary: true }, { ...original, isPrimary: false }]);
    await api(switchPath, { ...switchBody, platformId: original.id }, legacySession);
    assert.deepEqual((await api("/platforms", undefined, legacySession)).data, beforeSwitch);

    const retired = (await pool.query(`INSERT INTO public.educator_platform_accounts (id,educator_id,platform,reference)
        VALUES (gen_random_uuid(),$1,'x','https://x.com/old_handle') RETURNING id`, [legacy.id])).rows[0];
    assert.deepEqual((await api("/platforms", undefined, legacySession)).data, beforeSwitch);
    await api(switchPath, { currentPassword: next.password, platformId: retired.id }, legacySession, 404);
    const { data: capabilities } = await api("/signup/capabilities");
    assert.equal(capabilities.twitch, true);
    assert.equal(capabilities.x, undefined);

    const newEmail = `changed-${runId}@example.org`;
    const emailChange = (await api("/settings/email/start", {email:newEmail,currentPassword:next.password}, newSession)).data;
    await api("/settings/email/confirm", {id:emailChange.id,oldCode:"bad",newCode:"bad"},newSession,400);
    const changedSession = (await api("/settings/email/confirm", {id:emailChange.id,oldCode:messages.get(email),newCode:messages.get(newEmail)},newSession)).cookie!;
    assert.equal((await api("/status",undefined,changedSession)).data.email,newEmail);
    await api("/status", undefined, newSession, 401);
    const login = {email:newEmail,password:next.password};
    const { cookie: setupPeer } = await api("/signin", login);
    const { data: setup } = await api("/settings/login-otp/setup/send", {}, changedSession);
    const setupCode = { challengeId: setup.challengeId, code: messages.get(newEmail) };
    await api("/settings/login-otp/setup/verify", setupCode, setupPeer, 400);
    await api("/settings/login-otp/setup/verify", setupCode, changedSession);
    assert.equal((await api("/status", undefined, changedSession)).data.loginOtp, true);
    await api("/status", undefined, setupPeer, 401);
    await api("/settings/login-otp/setup/verify", setupCode, changedSession, 400);
    const step = await api("/signin",login);
    assert.ok(step.data.challengeId);
    assert.equal(step.cookie,undefined);
    const verifiedSession = (await api("/signin",{...login,challengeId:step.data.challengeId,code:messages.get(newEmail)})).cookie;
    assert.ok(verifiedSession);
    await api("/signout", {}, verifiedSession);
    await api("/status", undefined, verifiedSession, 401);
    const { data: publishedBeforeDeactivation } = await api("/visibility", {
        visible: true, bio: "Temporarily deactivated creator", showPlatform: false,
    }, changedSession);
    await resetRateLimitPrefix("educators:limit:confirm-password:*");

    const reactivationPath = `/public/${publishedBeforeDeactivation.publicId}`;
    await api(reactivationPath);
    await api("/settings/deactivate", { currentPassword: next.password }, changedSession);
    await api("/status", undefined, changedSession, 401);
    await api(reactivationPath, undefined, undefined, 404);
    const reactivate = await api("/signin", login);
    await api(reactivationPath, undefined, undefined, 404);
    const restored = await api("/signin", { ...login, challengeId: reactivate.data.challengeId, code: messages.get(newEmail) });
    assert.ok(restored.cookie);
    await api(reactivationPath);
    await api("/settings/login-otp/disable", { currentPassword: "wrong" }, restored.cookie, 403);
    await api("/settings/login-otp/disable", { currentPassword: next.password }, restored.cookie);
    assert.equal((await api("/status", undefined, restored.cookie)).data.loginOtp, false);
    assert.ok((await api("/signin", login)).cookie);

    for (let attempt = 0; attempt < 10; attempt++) {
        await api("/signin", { email: `limited-${runId}@example.org`, password: next.password }, undefined, 401);
    }
    await api("/signin", { email: `limited-${runId}@example.org`, password: next.password }, undefined, 429);
});
