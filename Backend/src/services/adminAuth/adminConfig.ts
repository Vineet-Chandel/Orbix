import crypto from "node:crypto";

export interface AdminCookieNames {
    session: string;
    challenge: string;
    csrf: string;
}

export interface AdminMfaKeyring {
    currentVersion: number;
    keys: Map<number, Buffer>;
}

export interface AdminAuthConfig {
    isProduction: boolean;
    cookieNames: AdminCookieNames;
    sessionIdleTimeoutSeconds: number;
    sessionAbsoluteTimeoutSeconds: number;
    challengeTtlSeconds: number;
    maxLoginAttempts: number;
    rateLimitWindowSeconds: number;
    maxMfaAttempts: number;
    allowedOrigins: Set<string>;
    trustedProxies: Set<string>;
    requireRedisFailClosed: boolean;
}

const WEAK_SECRET_PATTERNS = /your_|placeholder|changeme|fallback|example|test_secret|admin123|default/i;

function parseBoundedInt(
    raw: string | undefined,
    fallback: number,
    min: number,
    max: number,
    name: string,
): number {
    if (!raw || !raw.trim()) return fallback;
    const parsed = Number(raw.trim());
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
        throw new Error(`Invalid integer configuration for ${name}. Expected ${min}..${max}.`);
    }
    return parsed;
}

export function decodeAes256KeyMaterial(raw: string, varName: string): Buffer {
    const trimmed = raw.trim();
    if (!trimmed) {
        throw new Error(`Missing required secret ${varName}.`);
    }
    if (WEAK_SECRET_PATTERNS.test(trimmed)) {
        throw new Error(`Configuration error: ${varName} uses a disallowed placeholder value.`);
    }

    let keyBytes: Buffer;
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
        keyBytes = Buffer.from(trimmed, "hex");
    } else {
        keyBytes = Buffer.from(trimmed, "base64");
    }

    if (keyBytes.length !== 32) {
        throw new Error(`Configuration error: ${varName} must decode to exactly 32 bytes (64 hex chars or 32-byte base64).`);
    }

    // Reject all-zero or single-byte repeated keys
    const uniqueBytes = new Set(keyBytes.values());
    if (uniqueBytes.size < 8) {
        throw new Error(`Configuration error: ${varName} does not have sufficient entropy.`);
    }
    return keyBytes;
}

let devEphemeralMfaKey: Buffer | null = null;
let devEphemeralCsrfSecret: Buffer | null = null;

function getDevFallbackSeed(env: NodeJS.ProcessEnv): string | null {
    const candidate = env.JWT_SECRET?.trim() || env.SESSION_SECRET?.trim();
    return candidate && candidate.length >= 16 ? candidate : null;
}

function getDevEphemeralMfaKey(env: NodeJS.ProcessEnv = process.env): Buffer {
    const seed = getDevFallbackSeed(env);
    if (seed) {
        return Buffer.from(
            crypto.hkdfSync(
                "sha256",
                Buffer.from(seed, "utf8"),
                Buffer.from("orbix-admin-dev-mfa-salt"),
                Buffer.from("orbix-admin-dev-mfa-v1"),
                32,
            ),
        );
    }
    if (!devEphemeralMfaKey) {
        devEphemeralMfaKey = crypto.randomBytes(32);
    }
    return devEphemeralMfaKey;
}

function getDevEphemeralCsrfSecret(env: NodeJS.ProcessEnv = process.env): Buffer {
    const seed = getDevFallbackSeed(env);
    if (seed) {
        return Buffer.from(
            crypto.hkdfSync(
                "sha256",
                Buffer.from(seed, "utf8"),
                Buffer.from("orbix-admin-dev-csrf-salt"),
                Buffer.from("orbix-admin-dev-csrf-v1"),
                32,
            ),
        );
    }
    if (!devEphemeralCsrfSecret) {
        devEphemeralCsrfSecret = crypto.randomBytes(32);
    }
    return devEphemeralCsrfSecret;
}

export function getAdminCookieNames(env: NodeJS.ProcessEnv = process.env): AdminCookieNames {
    const isProduction = env.NODE_ENV === "production";
    if (isProduction) {
        return {
            session: "__Host-orbix_admin_session",
            challenge: "__Host-orbix_admin_challenge",
            csrf: "__Host-orbix_admin_csrf",
        };
    }
    return {
        session: "orbix_admin_session",
        challenge: "orbix_admin_challenge",
        csrf: "orbix_admin_csrf",
    };
}

export function getAdminMfaKeyring(env: NodeJS.ProcessEnv = process.env): AdminMfaKeyring {
    const isProduction = env.NODE_ENV === "production";
    const currentVersion = parseBoundedInt(env.ADMIN_MFA_KEY_VERSION, 1, 1, 1000, "ADMIN_MFA_KEY_VERSION");
    const keys = new Map<number, Buffer>();

    if (env.ADMIN_MFA_ENCRYPTION_KEYS_JSON?.trim()) {
        let parsedJson: unknown;
        try {
            parsedJson = JSON.parse(env.ADMIN_MFA_ENCRYPTION_KEYS_JSON);
        } catch {
            throw new Error("Configuration error: ADMIN_MFA_ENCRYPTION_KEYS_JSON must be valid JSON.");
        }
        if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
            throw new Error("Configuration error: ADMIN_MFA_ENCRYPTION_KEYS_JSON must map version numbers to keys.");
        }
        for (const [verStr, keyVal] of Object.entries(parsedJson as Record<string, unknown>)) {
            const ver = Number(verStr);
            if (!Number.isInteger(ver) || ver < 1 || typeof keyVal !== "string") {
                throw new Error("Configuration error: Invalid key entry in ADMIN_MFA_ENCRYPTION_KEYS_JSON.");
            }
            keys.set(ver, decodeAes256KeyMaterial(keyVal, `ADMIN_MFA_ENCRYPTION_KEYS_JSON[${verStr}]`));
        }
    }

    if (env.ADMIN_MFA_ENCRYPTION_KEY?.trim()) {
        keys.set(currentVersion, decodeAes256KeyMaterial(env.ADMIN_MFA_ENCRYPTION_KEY, "ADMIN_MFA_ENCRYPTION_KEY"));
    }

    if (env.ADMIN_MFA_PREVIOUS_ENCRYPTION_KEY?.trim() && currentVersion > 1) {
        keys.set(
            currentVersion - 1,
            decodeAes256KeyMaterial(env.ADMIN_MFA_PREVIOUS_ENCRYPTION_KEY, "ADMIN_MFA_PREVIOUS_ENCRYPTION_KEY"),
        );
    }

    if (!keys.has(currentVersion)) {
        if (isProduction) {
            throw new Error("Server configuration requires a valid 32-byte ADMIN_MFA_ENCRYPTION_KEY in production.");
        }
        keys.set(currentVersion, getDevEphemeralMfaKey(env));
    }

    return { currentVersion, keys };
}

export function getAdminCsrfSecret(env: NodeJS.ProcessEnv = process.env): Buffer {
    const isProduction = env.NODE_ENV === "production";
    const explicit = env.ADMIN_CSRF_SECRET?.trim();
    if (explicit) {
        if (WEAK_SECRET_PATTERNS.test(explicit) || explicit.length < 32) {
            throw new Error("Configuration error: ADMIN_CSRF_SECRET must be at least 32 non-placeholder characters.");
        }
        return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(explicit, "utf8"), Buffer.from("orbix-admin-csrf-salt"), Buffer.from("orbix-admin-csrf-v1"), 32));
    }

    const keyring = getAdminMfaKeyring(env);
    const activeKey = keyring.keys.get(keyring.currentVersion);
    if (activeKey && env.ADMIN_MFA_ENCRYPTION_KEY?.trim()) {
        return Buffer.from(crypto.hkdfSync("sha256", activeKey, Buffer.from("orbix-admin-csrf-salt"), Buffer.from("orbix-admin-csrf-v1"), 32));
    }
    if (isProduction) {
        throw new Error("Server configuration requires ADMIN_CSRF_SECRET or ADMIN_MFA_ENCRYPTION_KEY in production.");
    }
    return getDevEphemeralCsrfSecret(env);
}

export function resolveAdminAllowedOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
    const isProduction = env.NODE_ENV === "production";
    const origins = new Set<string>();
    const rawList = (env.ADMIN_ALLOWED_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean);

    for (const candidate of rawList) {
        let parsed: URL;
        try {
            parsed = new URL(candidate);
        } catch {
            throw new Error(`Configuration error: Invalid URL in ADMIN_ALLOWED_ORIGIN.`);
        }
        if (parsed.pathname !== "/" || parsed.search || parsed.hash || parsed.username || parsed.password) {
            throw new Error(`Configuration error: ADMIN_ALLOWED_ORIGIN must contain only scheme, host, and optional port.`);
        }
        if (isProduction && parsed.protocol !== "https:") {
            throw new Error(`Configuration error: ADMIN_ALLOWED_ORIGIN must use HTTPS in production.`);
        }
        if (!["http:", "https:"].includes(parsed.protocol)) {
            throw new Error(`Configuration error: ADMIN_ALLOWED_ORIGIN supports only HTTP/HTTPS.`);
        }
        origins.add(parsed.origin);
    }

    if (origins.size === 0) {
        if (isProduction) {
            // Do not silently trust wildcard origins; require explicit configuration in production
            throw new Error("Server configuration requires ADMIN_ALLOWED_ORIGIN in production.");
        }
        origins.add("http://localhost:5173");
        origins.add("http://127.0.0.1:5173");
        origins.add("http://localhost:3000");
        origins.add("http://127.0.0.1:3000");
        if (env.FRONTEND_URL?.trim()) {
            try {
                const u = new URL(env.FRONTEND_URL.trim());
                if (["http:", "https:"].includes(u.protocol)) origins.add(u.origin);
            } catch {
                // Ignore invalid dev FRONTEND_URL here
            }
        }
    }

    return origins;
}

export function getAdminAuthConfig(env: NodeJS.ProcessEnv = process.env): AdminAuthConfig {
    const isProduction = env.NODE_ENV === "production";
    const trustedProxies = new Set(
        (env.ADMIN_TRUSTED_PROXIES || "")
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean),
    );

    return {
        isProduction,
        cookieNames: getAdminCookieNames(env),
        sessionIdleTimeoutSeconds: parseBoundedInt(
            env.ADMIN_SESSION_IDLE_TIMEOUT_SECONDS,
            900,
            60,
            86400,
            "ADMIN_SESSION_IDLE_TIMEOUT_SECONDS",
        ),
        sessionAbsoluteTimeoutSeconds: parseBoundedInt(
            env.ADMIN_SESSION_ABSOLUTE_TIMEOUT_SECONDS,
            28800,
            300,
            86400,
            "ADMIN_SESSION_ABSOLUTE_TIMEOUT_SECONDS",
        ),
        challengeTtlSeconds: parseBoundedInt(
            env.ADMIN_AUTH_CHALLENGE_TTL_SECONDS,
            300,
            60,
            1800,
            "ADMIN_AUTH_CHALLENGE_TTL_SECONDS",
        ),
        maxLoginAttempts: parseBoundedInt(
            env.ADMIN_AUTH_MAX_ATTEMPTS,
            5,
            3,
            50,
            "ADMIN_AUTH_MAX_ATTEMPTS",
        ),
        rateLimitWindowSeconds: parseBoundedInt(
            env.ADMIN_AUTH_RATE_LIMIT_WINDOW_SECONDS,
            900,
            60,
            7200,
            "ADMIN_AUTH_RATE_LIMIT_WINDOW_SECONDS",
        ),
        maxMfaAttempts: parseBoundedInt(
            env.ADMIN_MFA_MAX_ATTEMPTS,
            5,
            3,
            20,
            "ADMIN_MFA_MAX_ATTEMPTS",
        ),
        allowedOrigins: resolveAdminAllowedOrigins(env),
        trustedProxies,
        requireRedisFailClosed: isProduction || env.ADMIN_RATE_LIMIT_FAIL_CLOSED === "true",
    };
}

/**
 * Validates mandatory production admin security configuration during server startup.
 * Fails closed cleanly without printing secret values.
 */
export function validateAdminProductionConfig(env: NodeJS.ProcessEnv = process.env): void {
    const cfg = getAdminAuthConfig(env);
    getAdminMfaKeyring(env);
    getAdminCsrfSecret(env);
    if (cfg.sessionIdleTimeoutSeconds > cfg.sessionAbsoluteTimeoutSeconds) {
        throw new Error("ADMIN_SESSION_IDLE_TIMEOUT_SECONDS cannot exceed ADMIN_SESSION_ABSOLUTE_TIMEOUT_SECONDS.");
    }
}

export function getAdminCookieAttributes(maxAgeMs: number, env: NodeJS.ProcessEnv = process.env) {
    const isProduction = env.NODE_ENV === "production";
    return {
        httpOnly: true as const,
        secure: isProduction,
        sameSite: "strict" as const,
        path: "/",
        maxAge: maxAgeMs,
    };
}

export function getAdminClearCookieAttributes(env: NodeJS.ProcessEnv = process.env) {
    const isProduction = env.NODE_ENV === "production";
    return {
        httpOnly: true as const,
        secure: isProduction,
        sameSite: "strict" as const,
        path: "/",
    };
}
