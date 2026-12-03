import crypto from "node:crypto";
import type { Request } from "express";
import { Redis } from "ioredis";
import { logServiceEvent } from "../../utils/serviceLog.js";
import { getAdminAuthConfig, type AdminAuthConfig } from "./adminConfig.js";

export interface AdminRateLimitStore {
    incrementWindow(key: string, windowSeconds: number): Promise<{ count: number; ttlSeconds: number }>;
    getTtl(key: string): Promise<number>;
    setTtlValue(key: string, value: string, ttlSeconds: number): Promise<void>;
    deleteKey(key: string): Promise<void>;
    isReady(): boolean;
}

export class AdminAuthRateLimitError extends Error {
    public readonly statusCode: number;
    public readonly retryAfterSeconds: number;
    public readonly dimension: string;

    constructor(message: string, retryAfterSeconds: number, dimension: string, statusCode = 429) {
        super(message);
        this.name = "AdminAuthRateLimitError";
        this.statusCode = statusCode;
        this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
        this.dimension = dimension;
    }
}

export class AdminSecurityDependencyUnavailableError extends Error {
    public readonly statusCode = 503;

    constructor(message = "Administrative authentication security service is temporarily unavailable.") {
        super(message);
        this.name = "AdminSecurityDependencyUnavailableError";
    }
}

const ADMIN_RL_PREFIX = "orbix:admin_auth:rl:";

let dedicatedAdminRateLimitRedis: Redis | null = null;

function getAdminRateLimitRedis(): Redis {
    if (!dedicatedAdminRateLimitRedis) {
        const url = process.env.REDIS_RATELIMIT_URL || process.env.REDIS_URL;
        const client =
            url && (url.startsWith("redis://") || url.startsWith("rediss://"))
                ? new Redis(url, {
                      maxRetriesPerRequest: 1,
                      commandTimeout: 750,
                      connectTimeout: 1500,
                      enableOfflineQueue: false,
                      enableReadyCheck: true,
                      lazyConnect: false,
                  })
                : new Redis({
                      host: process.env.REDIS_HOST || "127.0.0.1",
                      port: Number(process.env.REDIS_PORT) || 6379,
                      ...(process.env.REDIS_USERNAME ? { username: process.env.REDIS_USERNAME } : {}),
                      ...(process.env.REDIS_PASSWORD ? { password: process.env.REDIS_PASSWORD } : {}),
                      maxRetriesPerRequest: 1,
                      commandTimeout: 750,
                      connectTimeout: 1500,
                      enableOfflineQueue: false,
                      enableReadyCheck: true,
                      lazyConnect: false,
                  });

        client.on("ready", () => {
            logServiceEvent("redis.ready", { role: "ratelimit" });
        });
        client.on("error", (err: Error) => {
            logServiceEvent("redis.connection_warning", { role: "ratelimit", error: err.message }, "warn");
        });
        dedicatedAdminRateLimitRedis = client;
    }
    return dedicatedAdminRateLimitRedis;
}

export function createRedisAdminRateLimitStore(redisClient: Redis = getAdminRateLimitRedis()): AdminRateLimitStore {
    return {
        isReady() {
            return redisClient.status === "ready";
        },
        async incrementWindow(key: string, windowSeconds: number) {
            const fullKey = `${ADMIN_RL_PREFIX}${key}`;
            // Atomic Lua script: increments and sets TTL on first hit without race
            const result = (await redisClient.eval(
                `local count = redis.call('INCR', KEYS[1])
                 if count == 1 then
                   redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
                   return {count, tonumber(ARGV[1])}
                 end
                 local ttl = redis.call('TTL', KEYS[1])
                 if ttl < 0 then
                   redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
                   ttl = tonumber(ARGV[1])
                 end
                 return {count, ttl}`,
                1,
                fullKey,
                String(windowSeconds),
            )) as [number, number];
            return {
                count: Number(result[0] || 0),
                ttlSeconds: Number(result[1] || windowSeconds),
            };
        },
        async getTtl(key: string) {
            const ttl = await redisClient.ttl(`${ADMIN_RL_PREFIX}${key}`);
            return ttl > 0 ? ttl : 0;
        },
        async setTtlValue(key: string, value: string, ttlSeconds: number) {
            await redisClient.set(`${ADMIN_RL_PREFIX}${key}`, value, "EX", ttlSeconds);
        },
        async deleteKey(key: string) {
            await redisClient.del(`${ADMIN_RL_PREFIX}${key}`);
        },
    };
}

// Explicit non-production dev fallback store (blocked in production when requireRedisFailClosed=true)
export function createDevMemoryRateLimitStore(): AdminRateLimitStore {
    const entries = new Map<string, { count: number; expiresAt: number }>();
    return {
        isReady: () => true,
        async incrementWindow(key: string, windowSeconds: number) {
            const now = Date.now();
            const current = entries.get(key);
            if (!current || current.expiresAt <= now) {
                const next = { count: 1, expiresAt: now + windowSeconds * 1000 };
                entries.set(key, next);
                return { count: 1, ttlSeconds: windowSeconds };
            }
            current.count += 1;
            return {
                count: current.count,
                ttlSeconds: Math.max(1, Math.ceil((current.expiresAt - now) / 1000)),
            };
        },
        async getTtl(key: string) {
            const current = entries.get(key);
            if (!current || current.expiresAt <= Date.now()) {
                entries.delete(key);
                return 0;
            }
            return Math.max(1, Math.ceil((current.expiresAt - Date.now()) / 1000));
        },
        async setTtlValue(key: string, _value: string, ttlSeconds: number) {
            entries.set(key, { count: 1, expiresAt: Date.now() + ttlSeconds * 1000 });
        },
        async deleteKey(key: string) {
            entries.delete(key);
        },
    };
}

let activeOverrideStore: AdminRateLimitStore | null = null;
const nonProdFallbackStore = createDevMemoryRateLimitStore();

export function setAdminRateLimitStoreForTests(store: AdminRateLimitStore | null): void {
    activeOverrideStore = store;
}

function normalizeRemoteAddr(rawAddr: string | undefined): string {
    if (!rawAddr) return "unknown";
    return rawAddr.replace(/^::ffff:/, "").trim() || "unknown";
}

/**
 * Resolves the authoritative client IP safely against forwarding header spoofing:
 * - Never trusts user-supplied multi-hop X-Forwarded-For unless the direct socket peer
 *   is an explicitly configured trusted proxy (or loopback proxy in reverse-proxy mode).
 */
export function resolveTrustedClientIp(
    req: Pick<Request, "ip" | "headers" | "socket">,
    config: AdminAuthConfig = getAdminAuthConfig(),
): string {
    const socketRemote = normalizeRemoteAddr(req.socket?.remoteAddress);
    const expressIp = normalizeRemoteAddr(req.ip);
    const hasExplicitTrustedProxies = config.trustedProxies.size > 0;

    if (hasExplicitTrustedProxies) {
        if (!config.trustedProxies.has(socketRemote)) {
            return socketRemote !== "unknown" ? socketRemote : expressIp;
        }
        return expressIp !== "unknown" ? expressIp : socketRemote;
    }

    // Without explicit ADMIN_TRUSTED_PROXIES, honor Express's proxy hop ONLY when
    // the direct TCP peer is local loopback (typical nginx/local reverse proxy);
    // otherwise ignore any spoofable forwarding headers and use direct socket peer IP.
    if (socketRemote === "127.0.0.1" || socketRemote === "::1") {
        return expressIp !== "unknown" ? expressIp : socketRemote;
    }
    return socketRemote !== "unknown" ? socketRemote : expressIp;
}

function hashDimension(value: string): string {
    return crypto.createHash("sha256").update(value).digest("hex").slice(0, 32);
}

export class AdminRateLimitService {
    private static resolveStore(config: AdminAuthConfig): AdminRateLimitStore {
        if (activeOverrideStore) {
            if (config.requireRedisFailClosed && !activeOverrideStore.isReady()) {
                throw new AdminSecurityDependencyUnavailableError();
            }
            return activeOverrideStore;
        }

        const redisStore = createRedisAdminRateLimitStore();
        if (redisStore.isReady()) {
            return redisStore;
        }

        if (config.requireRedisFailClosed) {
            throw new AdminSecurityDependencyUnavailableError();
        }
        return nonProdFallbackStore;
    }

    static async checkAndConsumePreAuthLimits(params: {
        ip: string;
        normalizedIdentifier: string;
        config?: AdminAuthConfig;
    }): Promise<void> {
        const config = params.config ?? getAdminAuthConfig();
        const store = this.resolveStore(config);

        const globalTraffic = await store.incrementWindow("global:auth", 60);
        if (globalTraffic.count > Math.max(120, config.maxLoginAttempts * 24)) {
            throw new AdminAuthRateLimitError(
                "Too many authentication attempts. Please wait and try again.",
                globalTraffic.ttlSeconds,
                "global",
            );
        }

        const ipKey = `ip:signin:${hashDimension(params.ip)}`;
        const ipBucket = await store.incrementWindow(ipKey, config.rateLimitWindowSeconds);
        const ipLimit = Math.max(config.maxLoginAttempts * 4, 20);
        if (ipBucket.count > ipLimit) {
            throw new AdminAuthRateLimitError(
                "Too many authentication attempts. Please wait and try again.",
                ipBucket.ttlSeconds,
                "ip",
            );
        }

        const idHash = hashDimension(params.normalizedIdentifier);
        const cooldownTtl = await store.getTtl(`cooldown:id:${idHash}`);
        if (cooldownTtl > 0) {
            throw new AdminAuthRateLimitError(
                "Too many authentication attempts. Please wait and try again.",
                cooldownTtl,
                "identifier_cooldown",
            );
        }
    }

    static async recordSigninFailure(params: {
        ip: string;
        normalizedIdentifier: string;
        adminId?: string | null;
        config?: AdminAuthConfig;
    }): Promise<{ limited: boolean; retryAfterSeconds: number }> {
        const config = params.config ?? getAdminAuthConfig();
        const store = this.resolveStore(config);

        const idHash = hashDimension(params.normalizedIdentifier);
        const failBucket = await store.incrementWindow(`fail:id:${idHash}`, config.rateLimitWindowSeconds);

        if (params.adminId) {
            await store.incrementWindow(`fail:account:${params.adminId}`, config.rateLimitWindowSeconds);
        }

        if (failBucket.count >= config.maxLoginAttempts) {
            // Bounded progressive cooldown so unauthenticated attackers cannot permanently lock accounts
            const excess = failBucket.count - config.maxLoginAttempts;
            const cooldownSeconds = Math.min(config.rateLimitWindowSeconds, 30 * Math.pow(2, Math.min(excess, 5)));
            await store.setTtlValue(`cooldown:id:${idHash}`, String(failBucket.count), cooldownSeconds);
            return { limited: true, retryAfterSeconds: cooldownSeconds };
        }

        return { limited: false, retryAfterSeconds: 0 };
    }

    static async clearIdentifierFailureCooldown(
        normalizedIdentifier: string,
        config: AdminAuthConfig = getAdminAuthConfig(),
    ): Promise<void> {
        const store = this.resolveStore(config);
        const idHash = hashDimension(normalizedIdentifier);
        await Promise.all([
            store.deleteKey(`fail:id:${idHash}`),
            store.deleteKey(`cooldown:id:${idHash}`),
        ]);
    }

    static async checkAndConsumeChallengeAttempt(params: {
        ip: string;
        challengeId: string;
        adminId: string;
        scope: "mfa" | "recovery" | "password_change" | "setup";
        config?: AdminAuthConfig;
    }): Promise<void> {
        const config = params.config ?? getAdminAuthConfig();
        const store = this.resolveStore(config);

        const globalBucket = await store.incrementWindow(`global:${params.scope}`, 60);
        if (globalBucket.count > 120) {
            throw new AdminAuthRateLimitError(
                "Too many verification attempts. Please wait and try again.",
                globalBucket.ttlSeconds,
                "global_challenge",
            );
        }

        const ipBucket = await store.incrementWindow(
            `ip:${params.scope}:${hashDimension(params.ip)}`,
            config.rateLimitWindowSeconds,
        );
        const maxIpChallenge = Math.max(config.maxMfaAttempts * 6, 30);
        if (ipBucket.count > maxIpChallenge) {
            throw new AdminAuthRateLimitError(
                "Too many verification attempts. Please wait and try again.",
                ipBucket.ttlSeconds,
                "ip_challenge",
            );
        }

        const maxAttempts = params.scope === "setup" ? Math.max(config.maxMfaAttempts * 3, 15) : config.maxMfaAttempts;
        const challengeBucket = await store.incrementWindow(`challenge:${params.scope}:${params.challengeId}`, config.challengeTtlSeconds);
        if (challengeBucket.count > maxAttempts) {
            throw new AdminAuthRateLimitError(
                "Maximum verification attempts exceeded for this challenge. Please sign in again.",
                challengeBucket.ttlSeconds,
                "challenge",
            );
        }

        const accountBucket = await store.incrementWindow(
            `account:${params.scope}:${params.adminId}`,
            config.rateLimitWindowSeconds,
        );
        const maxAccountLimit = params.scope === "setup" ? 30 : Math.max(config.maxMfaAttempts * 2, 10);
        if (accountBucket.count > maxAccountLimit) {
            throw new AdminAuthRateLimitError(
                "Too many verification attempts. Please wait and try again.",
                accountBucket.ttlSeconds,
                "account_challenge",
            );
        }
    }

    static async checkManagementLimit(
        adminId: string,
        operation: "read" | "export" | "reauthenticate" | "execute",
    ): Promise<void> {
        const store = this.resolveStore(getAdminAuthConfig());
        const limits = { read: 180, export: 3, reauthenticate: 8, execute: 15 };
        const bucket = await store.incrementWindow(`management:${operation}:${adminId}`, 60);
        if (bucket.count > limits[operation]) {
            throw new AdminAuthRateLimitError(
                "Too many management requests. Please wait and try again.",
                bucket.ttlSeconds,
                "account_challenge",
            );
        }
    }

    static async close(): Promise<void> {
        if (dedicatedAdminRateLimitRedis) {
            const client = dedicatedAdminRateLimitRedis;
            dedicatedAdminRateLimitRedis = null;
            await client.quit().catch(() => {});
        }
    }
}
