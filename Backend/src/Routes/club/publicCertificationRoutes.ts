import express, { type Request, type Response, type NextFunction } from "express";
import redis from "../../redis/client.js";
import { PublicCertificationService, type DbQueryExecutor } from "../../services/club/publicCertificationService.js";
import { CertificatePdfService } from "../../services/club/certificatePdfService.js";
import { CertificatePreviewService } from "../../services/club/certificatePreviewService.js";

interface RateLimiterOptions {
    keyPrefix: string;
    windowSeconds: number;
    maxRequests: number;
}

interface BucketEntry {
    count: number;
    expiresAt: number;
}

/**
 * Creates a distributed Redis + in-memory fallback IP rate limiter middleware
 * for public verification and certificate download endpoints.
 */
export function createPublicRateLimiter(options: RateLimiterOptions) {
    const localBuckets = new Map<string, BucketEntry>();

    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        const clientIp = (req.ip || req.socket?.remoteAddress || "unknown").replace(/[^a-fA-F0-9.:_-]/g, "_");
        const bucketKey = `orbix:rl:${options.keyPrefix}:${clientIp}`;

        try {
            if (redis && redis.status === "ready") {
                const count = await redis.incr(bucketKey);
                if (count === 1) {
                    await redis.expire(bucketKey, options.windowSeconds);
                }
                const ttl = Math.max(1, await redis.ttl(bucketKey));
                res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
                res.setHeader("X-RateLimit-Remaining", String(Math.max(0, options.maxRequests - count)));
                if (count > options.maxRequests) {
                    res.setHeader("Retry-After", String(ttl));
                    res.status(429).json({
                        success: false,
                        code: "RATE_LIMIT_EXCEEDED",
                        message: "Too many verification requests. Please wait a moment and try again.",
                    });
                    return;
                }
                next();
                return;
            }
        } catch {
            // Fall through to in-memory limiter when Redis is unavailable
        }

        const now = Date.now();
        if (localBuckets.size > 5000) {
            for (const [k, v] of localBuckets.entries()) {
                if (v.expiresAt <= now) localBuckets.delete(k);
            }
        }

        const current = localBuckets.get(bucketKey);
        if (!current || current.expiresAt <= now) {
            localBuckets.set(bucketKey, { count: 1, expiresAt: now + options.windowSeconds * 1000 });
            res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
            res.setHeader("X-RateLimit-Remaining", String(Math.max(0, options.maxRequests - 1)));
            next();
            return;
        }

        current.count += 1;
        const retryAfter = Math.max(1, Math.ceil((current.expiresAt - now) / 1000));
        res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
        res.setHeader("X-RateLimit-Remaining", String(Math.max(0, options.maxRequests - current.count)));

        if (current.count > options.maxRequests) {
            res.setHeader("Retry-After", String(retryAfter));
            res.status(429).json({
                success: false,
                code: "RATE_LIMIT_EXCEEDED",
                message: "Too many verification requests. Please wait a moment and try again.",
            });
            return;
        }

        next();
    };
}

export interface PublicCertificationRouterDeps {
    db?: DbQueryExecutor;
    renderPdf?: typeof CertificatePdfService.renderCertificatePdf;
    renderSvg?: typeof CertificatePreviewService.renderCertificateSvg;
    verifyMaxPerWindow?: number;
    verifyWindowSeconds?: number;
    downloadMaxPerWindow?: number;
    downloadWindowSeconds?: number;
}

export function createPublicCertificationRouter(deps: PublicCertificationRouterDeps = {}) {
    const router = express.Router();

    const verifyLimiter = createPublicRateLimiter({
        keyPrefix: "public_cert_verify",
        windowSeconds: deps.verifyWindowSeconds ?? 60,
        maxRequests: deps.verifyMaxPerWindow ?? 60,
    });

    const downloadLimiter = createPublicRateLimiter({
        keyPrefix: "public_cert_download",
        windowSeconds: deps.downloadWindowSeconds ?? 60,
        maxRequests: deps.downloadMaxPerWindow ?? 20,
    });

    /**
     * GET /api/public/certifications/:verificationId
     * Unauthenticated public verification lookup. Returns only explicit non-PII certificate fields.
     */
    router.get("/:verificationId", verifyLimiter, async (req: Request, res: Response) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Robots-Tag", "noindex, nofollow");

        try {
            const result = await PublicCertificationService.verifyByIdentifier(req.params.verificationId, {
                db: deps.db,
            });

            if (!result.ok || !result.certificate) {
                res.status(result.httpStatus).json({
                    success: false,
                    verified: false,
                    status: result.status,
                    message: result.message,
                });
                return;
            }

            res.status(200).json({
                success: true,
                verified: result.verified,
                status: result.status,
                message: result.message,
                certificate: result.certificate,
            });
        } catch (err) {
            console.error("[PublicCertificationRouter] Verification lookup failed:", err);
            res.status(500).json({
                success: false,
                verified: false,
                status: "error",
                message: "Unable to verify certificate right now. Please try again.",
            });
        }
    });

    /**
     * GET /api/public/certifications/:verificationId/download
     * Streams authoritative PDF when certificate is valid and downloadable.
     */
    router.get("/:verificationId/download", downloadLimiter, async (req: Request, res: Response) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Robots-Tag", "noindex, nofollow");

        try {
            const result = await PublicCertificationService.renderAuthorizedDownload(req.params.verificationId, {
                db: deps.db,
                renderPdf: deps.renderPdf,
            });

            if (!result.ok) {
                res.status(result.httpStatus).json({
                    success: false,
                    message: result.message,
                });
                return;
            }

            res.setHeader("Content-Type", "application/pdf");
            res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
            res.setHeader("X-Certificate-SHA256", result.sha256Hash);
            res.status(200).send(result.pdfBuffer);
        } catch (err) {
            console.error("[PublicCertificationRouter] Download failed:", err);
            res.status(500).json({
                success: false,
                message: "Failed to generate certificate PDF.",
            });
        }
    });

    /**
     * GET /api/public/certifications/:verificationId/preview
     * Returns sandboxed SVG preview for non-revoked issued certificates.
     */
    router.get("/:verificationId/preview", downloadLimiter, async (req: Request, res: Response) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Robots-Tag", "noindex, nofollow");

        try {
            const result = await PublicCertificationService.renderAuthorizedPreview(req.params.verificationId, {
                db: deps.db,
                renderSvg: deps.renderSvg,
            });

            if (!result.ok) {
                res.status(result.httpStatus).json({
                    success: false,
                    message: result.message,
                });
                return;
            }

            res.setHeader(
                "Content-Security-Policy",
                "default-src 'none'; img-src data: https:; style-src 'unsafe-inline'; sandbox"
            );
            res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
            res.status(200).send(result.svg);
        } catch (err) {
            console.error("[PublicCertificationRouter] Preview failed:", err);
            res.status(500).json({
                success: false,
                message: "Failed to generate certificate preview.",
            });
        }
    });

    return router;
}

export const publicCertificationRouter = createPublicCertificationRouter();
export default publicCertificationRouter;
