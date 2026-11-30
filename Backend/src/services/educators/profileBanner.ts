import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import type { Response } from "express";
import multer from "multer";
import { EDUCATOR_BANNER_MAX_BYTES, EDUCATOR_BANNER_MIME_TYPES } from "../../../../shared/educatorWorkspace.js";
import { assertCloudinaryConfigured, cloudinary } from "../../config/cloudinary.js";
import { validateBufferMagicBytes } from "../workspace/workspaceFileValidator.js";
import { EducatorError } from "./errors.js";

const parseBanner = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: EDUCATOR_BANNER_MAX_BYTES + 1, files: 1, fields: 1, fieldSize: 48 * 1024 },
}).single("banner");

export const readBannerForm: typeof parseBanner = (req, res, next) => {
    parseBanner(req, res, error => {
        if (error) {
            return next(error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
                ? new EducatorError(413, "BANNER_TOO_LARGE", "Choose a banner up to 5 MB.")
                : new EducatorError(400, "INVALID_BANNER", "Choose a PNG, JPEG, or WebP banner and try again."));
        }
        next();
    });
};

const assetId = (id: string) => `orbix/educator_banners/${id}`;
const storageUnavailable = () => new EducatorError(503, "BANNER_STORAGE_UNAVAILABLE", "Banner storage is temporarily unavailable. Try again.");

function configureStorage() {
    try {
        assertCloudinaryConfigured();
    } catch {
        throw storageUnavailable();
    }
}

export async function uploadProfileBanner(id: string, file: Express.Multer.File) {
    if (file.size > EDUCATOR_BANNER_MAX_BYTES) throw new EducatorError(413, "BANNER_TOO_LARGE", "Choose a banner up to 5 MB.");
    if (!EDUCATOR_BANNER_MIME_TYPES.includes(file.mimetype)
        || !validateBufferMagicBytes(file.buffer, `banner.${file.mimetype.slice("image/".length)}`, file.mimetype).isValid) {
        throw new EducatorError(400, "INVALID_BANNER", "Choose a valid PNG, JPEG, or WebP banner.");
    }
    configureStorage();
    await new Promise<void>((resolve, reject) => {
        const unavailable = () => reject(storageUnavailable());
        cloudinary.uploader.upload_stream({
            public_id: assetId(id),
            resource_type: "image",
            type: "authenticated",
            overwrite: false,
            allowed_formats: ["png", "jpg", "jpeg", "webp"],
            format: "webp",
            transformation: { crop: "fill", width: 1300, height: 500, quality: "auto:good" },
            timeout: 15_000,
        }, (error, result) => {
            if (error || result?.format !== "webp") unavailable();
            else resolve();
        }).on("error", unavailable).end(file.buffer);
    });
}

export async function deleteProfileBanner(id: string) {
    try {
        assertCloudinaryConfigured();
        const options = {
            resource_type: "image", type: "authenticated", invalidate: true, timeout: 10_000,
        } as const;
        const result = await cloudinary.uploader.destroy(assetId(id), options);
        if (result.result !== "ok" && result.result !== "not found") throw new Error("Image removal failed");
    } catch {
        console.warn(JSON.stringify({ event: "educator_banner_cleanup_failed", bannerId: id }));
    }
}

export async function serveProfileBanner(id: string, res: Response) {
    configureStorage();
    const url = cloudinary.url(assetId(id), {
        resource_type: "image", type: "authenticated", secure: true, sign_url: true, format: "webp",
    });
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(12_000) }).catch(() => null);
    if (!response?.ok || !response.body || response.headers.get("content-type")?.split(";")[0] !== "image/webp") {
        await response?.body?.cancel().catch(() => {});
        throw storageUnavailable();
    }
    res.type("webp");
    await pipeline(Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>), res);
}
