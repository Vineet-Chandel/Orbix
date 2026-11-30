import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import type { UploadApiOptions, UploadApiResponse } from "cloudinary";
import type { Response as ExpressResponse } from "express";
import { EDUCATOR_BANNER_MAX_BYTES } from "../../../../shared/educatorWorkspace.js";
import { cloudinary } from "../../config/cloudinary.js";
import { deleteProfileBanner, serveProfileBanner, uploadProfileBanner } from "./profileBanner.js";

const id = "310ab75d-e16a-41ab-9e69-03652f2f70e6";
const assetId = `orbix/educator_banners/${id}`;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOeUAAAAASUVORK5CYII=", "base64");
const webp = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==", "base64");

test("only valid bounded image files reach Cloudinary, with authenticated WebP delivery", async t => {
    t.mock.method(cloudinary.uploader, "upload_stream", (options: UploadApiOptions, done: (error?: undefined, result?: UploadApiResponse) => void) => {
        assert.equal(options.public_id, assetId);
        assert.equal(options.type, "authenticated");
        assert.equal(options.format, "webp");
        assert.deepEqual(options.transformation, { crop: "fill", width: 1300, height: 500, quality: "auto:good" });
        const stream = new PassThrough();
        stream.once("data", chunk => assert.deepEqual(chunk, png));
        stream.once("finish", () => done(undefined, { format: "webp" } as UploadApiResponse));
        return stream;
    });
    const destroy = t.mock.method(cloudinary.uploader, "destroy", async () => ({ result: "ok" }));
    t.mock.method(globalThis, "fetch", async (url: string) => {
        const delivery = new URL(url);
        assert.equal(delivery.hostname, "res.cloudinary.com");
        assert.match(delivery.pathname, /\/image\/authenticated\/s--[\w-]+--\//);
        assert.ok(delivery.pathname.endsWith(`/${assetId}.webp`));
        return new Response(webp, { headers: { "Content-Type": "image/webp" } });
    });

    const overrides = { CLOUDINARY_CLOUD_NAME: "educator-test", CLOUDINARY_API_KEY: "test-key", CLOUDINARY_API_SECRET: "test-secret" };
    const previous = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]));
    Object.assign(process.env, overrides);
    t.after(() => {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    });

    const file = { buffer: png, size: png.length, mimetype: "image/png" } as Express.Multer.File;
    await assert.rejects(uploadProfileBanner(id, { ...file, size: EDUCATOR_BANNER_MAX_BYTES + 1 }), { code: "BANNER_TOO_LARGE" });
    await assert.rejects(uploadProfileBanner(id, { ...file, mimetype: "image/jpeg" }), { code: "INVALID_BANNER" });
    await uploadProfileBanner(id, file);

    const body = new PassThrough();
    const chunks: Buffer[] = [];
    body.on("data", chunk => chunks.push(chunk));
    const response = Object.assign(body, { type: (format: string) => assert.equal(format, "webp") });
    await serveProfileBanner(id, response as unknown as ExpressResponse);
    assert.deepEqual(Buffer.concat(chunks), webp);
    await deleteProfileBanner(id);
    assert.equal(destroy.mock.callCount(), 1);
    assert.deepEqual(destroy.mock.calls[0]?.arguments, [assetId, { resource_type: "image", type: "authenticated", invalidate: true, timeout: 10_000 }]);
});
