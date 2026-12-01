import { createHash } from "node:crypto";

export function archiveChecksum(executiveSummary: object, data: object) {
    const payload = JSON.stringify({ executiveSummary, data }, null, 2);
    return {
        sha256Checksum: createHash("sha256").update(payload).digest("hex"),
        fileSizeBytes: Buffer.byteLength(payload, "utf8"),
    };
}
