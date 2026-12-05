// Backend/src/redis/workspaceRecognitionRedis.ts
import redis from "./client.js";
import type {
    LeaderboardPeriod,
} from "../types/workspaceTypes.js";

export type RecognitionBoardType = "contributors" | "leaders" | "departments";

export interface RedisRankEntry {
    entityId: string;
    score: number;
    rank: number;
    isTarget?: boolean;
}

export class WorkspaceRecognitionRedisService {
    private static basePrefix = "orbix:recognition:leaderboard:";

    /**
     * Constructs standard Redis sorted set key:
     * orbix:recognition:leaderboard:{workspaceId}:{boardType}:{period}[:dept:{departmentId}]
     */
    static buildZSetKey(
        workspaceId: string,
        boardType: RecognitionBoardType,
        period: LeaderboardPeriod,
        departmentId?: string
    ): string {
        const wsId = workspaceId.toLowerCase().trim();
        const base = `${this.basePrefix}${wsId}:${boardType}:${period}`;
        if (departmentId && departmentId !== "all") {
            return `${base}:dept:${departmentId.toLowerCase().trim()}`;
        }
        return base;
    }

    /**
     * Verifies if Redis client is available and ready
     */
    static isAvailable(): boolean {
        return !!redis && redis.status === "ready";
    }

    /**
     * Updates an entity's absolute score in a sorted set (Authoritative projection)
     * Using absolute score ZADD ensures idempotency and immunity to outbox retries.
     */
    static async updateScore(
        workspaceId: string,
        boardType: RecognitionBoardType,
        period: LeaderboardPeriod,
        entityId: string,
        score: number,
        departmentId?: string
    ): Promise<boolean> {
        try {
            if (!this.isAvailable()) return false;
            const key = this.buildZSetKey(workspaceId, boardType, period, departmentId);
            const safeScore = Number.isFinite(score) ? score : 0;
            await redis.zadd(key, safeScore, entityId);
            return true;
        } catch (err: any) {
            console.warn(`[RecognitionRedis] Failed to update score for ${entityId}:`, err.message);
            return false;
        }
    }

    /**
     * Batch update multiple entity scores atomically using a pipeline.
     */
    static async batchUpdateScores(
        workspaceId: string,
        boardType: RecognitionBoardType,
        period: LeaderboardPeriod,
        entries: Array<{ entityId: string; score: number }>,
        departmentId?: string
    ): Promise<boolean> {
        try {
            if (!this.isAvailable() || entries.length === 0) return false;
            const key = this.buildZSetKey(workspaceId, boardType, period, departmentId);
            const pipeline = redis.pipeline();

            for (const entry of entries) {
                const safeScore = Number.isFinite(entry.score) ? entry.score : 0;
                pipeline.zadd(key, safeScore, entry.entityId);
            }

            await pipeline.exec();
            return true;
        } catch (err: any) {
            console.warn(`[RecognitionRedis] Failed to batch update scores:`, err.message);
            return false;
        }
    }

    /**
     * Retrieves the top rankings from the sorted set in descending order.
     */
    static async getTopRankings(
        workspaceId: string,
        boardType: RecognitionBoardType,
        period: LeaderboardPeriod,
        limit = 50,
        offset = 0,
        departmentId?: string
    ): Promise<RedisRankEntry[] | null> {
        try {
            if (!this.isAvailable()) return null;
            const key = this.buildZSetKey(workspaceId, boardType, period, departmentId);

            // Bounded limit: max 100 entries
            const boundedLimit = Math.min(Math.max(1, limit), 100);
            const stop = offset + boundedLimit - 1;

            const raw = await redis.zrevrange(key, offset, stop, "WITHSCORES");
            if (!raw || raw.length === 0) return null;

            const results: RedisRankEntry[] = [];
            for (let i = 0; i < raw.length; i += 2) {
                const entityId = raw[i];
                if (entityId === undefined) return null;
                const rawScore = raw[i + 1];
                if (rawScore === undefined) return null;
                const score = Number(rawScore);
                if (!Number.isFinite(score)) return null;
                const rank = offset + Math.floor(i / 2) + 1;
                results.push({ entityId, score, rank });
            }

            return results;
        } catch (err: any) {
            console.warn(`[RecognitionRedis] Failed to get top rankings:`, err.message);
            return null; // Fallback to PostgreSQL
        }
    }

    /**
     * Retrieves a single entity's rank and score.
     */
    static async getEntityRank(
        workspaceId: string,
        boardType: RecognitionBoardType,
        period: LeaderboardPeriod,
        entityId: string,
        departmentId?: string
    ): Promise<{ rank: number | null; score: number | null }> {
        try {
            if (!this.isAvailable()) return { rank: null, score: null };
            const key = this.buildZSetKey(workspaceId, boardType, period, departmentId);

            const pipeline = redis.pipeline();
            pipeline.zrevrank(key, entityId);
            pipeline.zscore(key, entityId);

            const results = await pipeline.exec();
            if (!results?.[0] || !results[1]) return { rank: null, score: null };

            const [rankErr, rankIdx] = results[0];
            const [scoreErr, rawScore] = results[1];

            if (rankErr || scoreErr || typeof rankIdx !== "number") {
                return { rank: null, score: null };
            }

            const rank = rankIdx + 1; // 1-based rank
            const score = typeof rawScore === "string" && Number.isFinite(Number(rawScore)) ? Number(rawScore) : null;

            return { rank, score };
        } catch (err: any) {
            console.warn(`[RecognitionRedis] Failed to get entity rank for ${entityId}:`, err.message);
            return { rank: null, score: null };
        }
    }

    /**
     * Retrieves nearby members around an entity (e.g. ±radius positions)
     */
    static async getNearbyRankings(
        workspaceId: string,
        boardType: RecognitionBoardType,
        period: LeaderboardPeriod,
        entityId: string,
        radius = 2,
        departmentId?: string
    ): Promise<RedisRankEntry[] | null> {
        try {
            if (!this.isAvailable()) return null;
            const key = this.buildZSetKey(workspaceId, boardType, period, departmentId);

            const targetIdx = await redis.zrevrank(key, entityId);
            if (targetIdx === null) return null;

            const safeRadius = Math.min(Math.max(1, radius), 10);
            const start = Math.max(0, targetIdx - safeRadius);
            const stop = targetIdx + safeRadius;

            const raw = await redis.zrevrange(key, start, stop, "WITHSCORES");
            if (!raw || raw.length === 0) return null;

            const results: RedisRankEntry[] = [];
            for (let i = 0; i < raw.length; i += 2) {
                const id = raw[i];
                if (id === undefined) return null;
                const rawScore = raw[i + 1];
                if (rawScore === undefined) return null;
                const score = Number(rawScore);
                if (!Number.isFinite(score)) return null;
                const rank = start + Math.floor(i / 2) + 1;
                results.push({
                    entityId: id,
                    score,
                    rank,
                    isTarget: id === entityId,
                });
            }

            return results;
        } catch (err: any) {
            console.warn(`[RecognitionRedis] Failed to get nearby rankings for ${entityId}:`, err.message);
            return null;
        }
    }

    /**
     * Removes an entity from a sorted set (e.g. on member removal or role change)
     */
    static async removeEntity(
        workspaceId: string,
        boardType: RecognitionBoardType,
        period: LeaderboardPeriod,
        entityId: string,
        departmentId?: string
    ): Promise<boolean> {
        try {
            if (!this.isAvailable()) return false;
            const key = this.buildZSetKey(workspaceId, boardType, period, departmentId);
            await redis.zrem(key, entityId);
            return true;
        } catch (err: any) {
            console.warn(`[RecognitionRedis] Failed to remove entity ${entityId}:`, err.message);
            return false;
        }
    }

    /**
     * Clears a specific leaderboard sorted set
     */
    static async clearLeaderboard(
        workspaceId: string,
        boardType: RecognitionBoardType,
        period: LeaderboardPeriod,
        departmentId?: string
    ): Promise<boolean> {
        try {
            if (!this.isAvailable()) return false;
            const key = this.buildZSetKey(workspaceId, boardType, period, departmentId);
            await redis.del(key);
            return true;
        } catch (err: any) {
            console.warn(`[RecognitionRedis] Failed to clear leaderboard ${boardType}:`, err.message);
            return false;
        }
    }

    /**
     * Purges all leaderboard keys for a given workspace
     */
    static async clearAllWorkspaceLeaderboards(workspaceId: string): Promise<number> {
        try {
            if (!this.isAvailable()) return 0;
            const pattern = `${this.basePrefix}${workspaceId.toLowerCase().trim()}:*`;
            const keys = await redis.keys(pattern);
            if (keys.length > 0) {
                await redis.del(...keys);
                return keys.length;
            }
            return 0;
        } catch (err: any) {
            console.warn(`[RecognitionRedis] Failed to clear all leaderboards for ${workspaceId}:`, err.message);
            return 0;
        }
    }

    /**
     * Rate limits high-frequency operations per user (e.g. max 25 requests per 10 seconds)
     */
    static async checkBurstRateLimit(
        actionKey: string,
        maxHits: number = 25,
        windowSeconds: number = 10
    ): Promise<{ allowed: boolean; remaining: number }> {
        try {
            if (!this.isAvailable()) return { allowed: true, remaining: maxHits };
            const key = `orbix:ratelimit:rec:${actionKey}`;
            const current = await redis.incr(key);
            if (current === 1) {
                await redis.expire(key, windowSeconds);
            }
            if (current > maxHits) {
                return { allowed: false, remaining: 0 };
            }
            return { allowed: true, remaining: maxHits - current };
        } catch {
            return { allowed: true, remaining: maxHits };
        }
    }

    /**
     * Checks if a leaderboard key exists in Redis and contains entries
     */
    static async hasLeaderboard(
        workspaceId: string,
        boardType: RecognitionBoardType,
        period: LeaderboardPeriod,
        departmentId?: string
    ): Promise<boolean> {
        try {
            if (!this.isAvailable()) return false;
            const key = this.buildZSetKey(workspaceId, boardType, period, departmentId);
            const count = await redis.zcard(key);
            return count > 0;
        } catch {
            return false;
        }
    }


}
