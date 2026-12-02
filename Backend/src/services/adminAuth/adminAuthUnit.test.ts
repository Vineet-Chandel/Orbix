import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import * as OTPAuth from "otpauth";
import {
    getAdminAuthConfig,
    getAdminCookieAttributes,
    getAdminCookieNames,
    getAdminCsrfSecret,
    getAdminMfaKeyring,
    validateAdminProductionConfig,
} from "./adminConfig.js";
import {
    buildTotpEnrollmentDisplayFromEncrypted,
    decryptMfaSecret,
    encryptMfaSecret,
    generateRecoveryCodeBatch,
    generateTotpEnrollmentData,
    normalizeRecoveryCode,
    resolveAdminMfaIconUrl,
    verifyRecoveryCodeHash,
    verifyTotpCode,
} from "./adminMfaService.js";
import {
    hashAdminPassword,
    normalizeAdminEmail,
    validateAdminEmail,
    validateAdminPasswordPolicy,
    validateAdminUsername,
    verifyAdminPassword,
    verifyDummyAdminPassword,
} from "./adminPasswordService.js";
import { sanitizeAuditMetadata } from "./adminAuditService.js";
import {
    AdminAuthRateLimitError,
    AdminRateLimitService,
    AdminSecurityDependencyUnavailableError,
    createDevMemoryRateLimitStore,
    resolveTrustedClientIp,
    setAdminRateLimitStoreForTests,
} from "./adminRateLimitService.js";
import { assertNoPlaintextPasswordArgs } from "../../scripts/admin/promptHelpers.js";

test("production configuration validation fails closed without leaking secret material", () => {
    assert.throws(
        () =>
            validateAdminProductionConfig({
                NODE_ENV: "production",
                ADMIN_ALLOWED_ORIGIN: "https://orbix.world",
                ADMIN_MFA_ENCRYPTION_KEY: "your_placeholder_admin_secret_key",
            }),
        (err: Error) => !err.message.includes("your_placeholder_admin_secret_key"),
    );

    assert.throws(() =>
        validateAdminProductionConfig({
            NODE_ENV: "production",
            ADMIN_ALLOWED_ORIGIN: "http://orbix.world",
            ADMIN_MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
        }),
    );

    validateAdminProductionConfig({
        NODE_ENV: "production",
        ADMIN_ALLOWED_ORIGIN: "https://orbix.world",
        ADMIN_MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
    });
});

test("development fallback keys stay deterministic across calls when JWT_SECRET is set while production stays fail-closed", () => {
    const devEnv: NodeJS.ProcessEnv = {
        NODE_ENV: "development",
        JWT_SECRET: "dev-jwt-seed-value-0123456789abcdef",
    };
    const keyringA = getAdminMfaKeyring(devEnv);
    const keyringB = getAdminMfaKeyring(devEnv);
    assert.equal(
        keyringA.keys.get(keyringA.currentVersion)!.toString("hex"),
        keyringB.keys.get(keyringB.currentVersion)!.toString("hex"),
    );
    assert.equal(getAdminCsrfSecret(devEnv).toString("hex"), getAdminCsrfSecret(devEnv).toString("hex"));
    assert.notEqual(
        keyringA.keys.get(keyringA.currentVersion)!.toString("hex"),
        getAdminCsrfSecret(devEnv).toString("hex"),
    );
    assert.throws(() =>
        getAdminMfaKeyring({
            NODE_ENV: "production",
            JWT_SECRET: "dev-jwt-seed-value-0123456789abcdef",
        }),
    );
});

test("cookie configuration uses __Host- prefix, Secure, HttpOnly, SameSite=Strict, Path=/ without Domain in production", () => {
    const prodNames = getAdminCookieNames({ NODE_ENV: "production" });
    assert.equal(prodNames.session, "__Host-orbix_admin_session");
    assert.equal(prodNames.challenge, "__Host-orbix_admin_challenge");
    assert.equal(prodNames.csrf, "__Host-orbix_admin_csrf");

    const attrs = getAdminCookieAttributes(900_000, { NODE_ENV: "production" });
    assert.equal(attrs.httpOnly, true);
    assert.equal(attrs.secure, true);
    assert.equal(attrs.sameSite, "strict");
    assert.equal(attrs.path, "/");
    assert.equal("domain" in attrs, false);

    const devNames = getAdminCookieNames({ NODE_ENV: "development" });
    assert.equal(devNames.session, "orbix_admin_session");
});

test("email normalization preserves Gmail dots and plus aliases; password policy enforces 15+ chars and 64+ char passphrases", async () => {
    assert.equal(normalizeAdminEmail("  Vineet.Chandel+admin@Gmail.com "), "vineet.chandel+admin@gmail.com");
    assert.notEqual(
        normalizeAdminEmail("vineet.chandel+admin@gmail.com"),
        normalizeAdminEmail("vineetchandel@gmail.com"),
    );

    assert.equal(validateAdminEmail("alice+ops@orbix.world").ok, true);
    assert.equal(validateAdminUsername("orbix.admin_01").ok, true);
    assert.equal(validateAdminUsername("admin@orbix").ok, false);

    assert.equal(validateAdminPasswordPolicy("TooShort123!").ok, false);
    assert.equal(validateAdminPasswordPolicy("aaaaaaaaaaaaaaa").ok, false);
    assert.equal(validateAdminPasswordPolicy("correct horse battery staple").ok, false);

    const longPassphrase = "blue river cedar lantern winter compass orbital shield fortress galaxy summit";
    assert.ok(longPassphrase.length > 64);
    assert.equal(validateAdminPasswordPolicy(longPassphrase).ok, true);

    const hash = await hashAdminPassword(longPassphrase);
    assert.match(hash, /^\$argon2id\$/);

    // Ensure full 64+ chars are verified without 72-byte or prefix truncation
    assert.equal((await verifyAdminPassword(hash, longPassphrase)).verified, true);
    assert.equal((await verifyAdminPassword(hash, `${longPassphrase}x`)).verified, false);

    await verifyDummyAdminPassword("nonexistent-user-candidate");
});

test("TOTP secret encryption uses AES-256-GCM AAD binding, supports key rotation, and enforces narrow time window", async () => {
    const k1 = crypto.randomBytes(32).toString("hex");
    const k2 = crypto.randomBytes(32).toString("hex");
    const adminId = crypto.randomUUID();
    const otherAdminId = crypto.randomUUID();

    const envV1: NodeJS.ProcessEnv = {
        NODE_ENV: "test",
        ADMIN_MFA_ENCRYPTION_KEY: k1,
        ADMIN_MFA_KEY_VERSION: "1",
    };

    const enrolled = await generateTotpEnrollmentData(adminId, "admin@orbix.world", envV1);
    assert.match(enrolled.encryptedSecret, /^v1:/);
    assert.match(enrolled.otpauthUri, /\bissuer=Orbix%20Admin\b/);
    assert.match(enrolled.otpauthUri, /&image=https%3A%2F%2Ftheorbix\.world%2Ficon-192\.png$/);

    const parsedUri = OTPAuth.URI.parse(enrolled.otpauthUri);
    assert.equal(parsedUri.issuer, "Orbix Admin");
    assert.equal(parsedUri.secret.base32, enrolled.manualEntryKey);

    const rehydratedDisplay = await buildTotpEnrollmentDisplayFromEncrypted(
        adminId,
        enrolled.encryptedSecret,
        1,
        "admin@orbix.world",
        envV1,
    );
    assert.equal(rehydratedDisplay.otpauthUri, enrolled.otpauthUri);

    assert.equal(resolveAdminMfaIconUrl({}), "https://theorbix.world/icon-192.png");
    assert.equal(
        resolveAdminMfaIconUrl({ SITE_URL: "https://orbix.world" }),
        "https://orbix.world/icon-192.png",
    );
    assert.equal(
        resolveAdminMfaIconUrl({ ADMIN_MFA_ICON_URL: "https://cdn.orbix.world/logo.png" }),
        "https://cdn.orbix.world/logo.png",
    );
    assert.equal(
        resolveAdminMfaIconUrl({ ADMIN_MFA_ICON_URL: "http://localhost:5173/icon-192.png" }),
        "https://theorbix.world/icon-192.png",
    );

    // AAD binding rejects cross-account ciphertext transplantation
    assert.throws(() => decryptMfaSecret(enrolled.encryptedSecret, otherAdminId, 1, envV1));

    // Tampered payload rejected by GCM authentication tag
    const tampered = `${enrolled.encryptedSecret.slice(0, -4)}AAAA`;
    assert.throws(() => decryptMfaSecret(tampered, adminId, 1, envV1));

    // Key rotation v1 -> v2 decrypts v1 payload and signals needsRotation
    const envV2: NodeJS.ProcessEnv = {
        NODE_ENV: "test",
        ADMIN_MFA_ENCRYPTION_KEY: k2,
        ADMIN_MFA_PREVIOUS_ENCRYPTION_KEY: k1,
        ADMIN_MFA_KEY_VERSION: "2",
    };
    const decrypted = decryptMfaSecret(enrolled.encryptedSecret, adminId, 1, envV2);
    assert.equal(decrypted.secret, enrolled.manualEntryKey);
    assert.equal(decrypted.needsRotation, true);

    const reencrypted = encryptMfaSecret(decrypted.secret, adminId, envV2);
    assert.match(reencrypted.encryptedSecret, /^v2:/);
    assert.equal(decryptMfaSecret(reencrypted.encryptedSecret, adminId, 2, envV2).needsRotation, false);

    const totp = new OTPAuth.TOTP({
        issuer: "Orbix Admin",
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        secret: OTPAuth.Secret.fromBase32(decrypted.secret),
    });
    const now = 1_760_000_000_000;
    const validToken = totp.generate({ timestamp: now });
    const farPastToken = totp.generate({ timestamp: now - 120_000 });

    const ok = verifyTotpCode(decrypted.secret, validToken, now);
    assert.equal(ok.valid, true);
    assert.equal(verifyTotpCode(decrypted.secret, farPastToken, now).valid, false);
    assert.equal(verifyTotpCode(decrypted.secret, "abcdef", now).valid, false);
});

test("recovery codes are individually hashed with Argon2id and normalized cleanly", async () => {
    const batch = await generateRecoveryCodeBatch(4);
    assert.equal(batch.plaintextCodes.length, 4);
    assert.equal(batch.hashedCodes.length, 4);
    for (const hash of batch.hashedCodes) {
        assert.match(hash, /^\$argon2id\$/);
    }

    const first = batch.plaintextCodes[0]!;
    const compactLower = normalizeRecoveryCode(first).toLowerCase();
    assert.equal(await verifyRecoveryCodeHash(batch.hashedCodes[0]!, first), true);
    assert.equal(await verifyRecoveryCodeHash(batch.hashedCodes[0]!, compactLower), true);
    assert.equal(await verifyRecoveryCodeHash(batch.hashedCodes[0]!, "WRONG-CODE-0000"), false);
});

test("audit metadata redactor strips sensitive secret fields recursively", () => {
    const sanitized = sanitizeAuditMetadata({
        reason: "invalid_code",
        password: "super-secret-password",
        passwordHash: "$argon2id$...",
        totpSecret: "JBSWY3DPEHPK3PXP",
        recoveryCodes: ["AAAA-BBBB-CCCC"],
        nested: {
            csrfToken: "abc.def",
            safeField: "keep-me",
        },
    });
    assert.equal("password" in sanitized, false);
    assert.equal("passwordHash" in sanitized, false);
    assert.equal("totpSecret" in sanitized, false);
    assert.equal("recoveryCodes" in sanitized, false);
    assert.equal((sanitized.nested as any).csrfToken, undefined);
    assert.equal((sanitized.nested as any).safeField, "keep-me");
});

test("CLI rejects plaintext password flags and client IP resolution ignores spoofed X-Forwarded-For", () => {
    assert.throws(() => assertNoPlaintextPasswordArgs(["--password", "secret123"]));
    assert.throws(() => assertNoPlaintextPasswordArgs(["-p=secret123"]));
    assertNoPlaintextPasswordArgs(["--identifier", "admin@orbix.world", "--confirm"]);

    const prodCfg = getAdminAuthConfig({
        NODE_ENV: "production",
        ADMIN_ALLOWED_ORIGIN: "https://orbix.world",
        ADMIN_MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
        ADMIN_TRUSTED_PROXIES: "10.0.0.10",
    });

    // Direct connection from untrusted remote address cannot spoof IP via X-Forwarded-For
    const untrustedIp = resolveTrustedClientIp(
        {
            ip: "203.0.113.99",
            headers: { "x-forwarded-for": "203.0.113.99" },
            socket: { remoteAddress: "198.51.100.42" } as any,
        },
        prodCfg,
    );
    assert.equal(untrustedIp, "198.51.100.42");

    // Explicitly trusted proxy forwards verified client IP
    const proxiedIp = resolveTrustedClientIp(
        {
            ip: "203.0.113.99",
            headers: { "x-forwarded-for": "203.0.113.99" },
            socket: { remoteAddress: "10.0.0.10" } as any,
        },
        prodCfg,
    );
    assert.equal(proxiedIp, "203.0.113.99");
});

test("rate limiting fails closed in production when Redis is unavailable and enforces cooldowns", async () => {
    const prodCfg = getAdminAuthConfig({
        NODE_ENV: "production",
        ADMIN_ALLOWED_ORIGIN: "https://orbix.world",
        ADMIN_MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
        ADMIN_AUTH_MAX_ATTEMPTS: "3",
    });

    setAdminRateLimitStoreForTests({
        isReady: () => false,
        incrementWindow: async () => ({ count: 1, ttlSeconds: 60 }),
        getTtl: async () => 0,
        setTtlValue: async () => {},
        deleteKey: async () => {},
    });

    try {
        await assert.rejects(
            () =>
                AdminRateLimitService.checkAndConsumePreAuthLimits({
                    ip: "198.51.100.10",
                    normalizedIdentifier: "admin@orbix.world",
                    config: prodCfg,
                }),
            AdminSecurityDependencyUnavailableError,
        );

        const memStore = createDevMemoryRateLimitStore();
        setAdminRateLimitStoreForTests(memStore);

        for (let i = 0; i < 3; i++) {
            await AdminRateLimitService.recordSigninFailure({
                ip: "198.51.100.10",
                normalizedIdentifier: "admin@orbix.world",
                config: prodCfg,
            });
        }

        await assert.rejects(
            () =>
                AdminRateLimitService.checkAndConsumePreAuthLimits({
                    ip: "198.51.100.10",
                    normalizedIdentifier: "admin@orbix.world",
                    config: prodCfg,
                }),
            AdminAuthRateLimitError,
        );
    } finally {
        setAdminRateLimitStoreForTests(null);
    }
});
