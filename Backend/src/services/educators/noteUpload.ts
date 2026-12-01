import { createConnection } from "node:net";
import { NOTE_UPLOAD_MAX_MB, noteUploadMaxBytes, type NoteFormat } from "../../../../shared/educatorNotes.js";
import { EducatorError } from "./errors.js";

const oleHeader = Buffer.from("d0cf11e0a1b11ae1", "hex");
const wordStream = Buffer.from("WordDocument\0", "utf16le");
const zipHeader = Buffer.from("504b0304", "hex");

export function noteFormat(value: unknown): NoteFormat {
    if (value === "pdf" || value === "doc" || value === "docx") return value;
    throw new EducatorError(400, "NOTE_FORMAT", "Choose a PDF, DOC, or DOCX file.");
}

export function noteUploadSizeMessage(format: NoteFormat) {
    return `Choose a non-empty file up to ${NOTE_UPLOAD_MAX_MB[format]} MB.`;
}

export function validateNoteSource(source: unknown, format: NoteFormat): Buffer {
    if (!Buffer.isBuffer(source) || source.length === 0 || source.length > noteUploadMaxBytes(format)) {
        throw new EducatorError(400, "NOTE_SIZE", noteUploadSizeMessage(format));
    }

    // Check container markers without unpacking or executing an uploaded document.
    const valid = format === "pdf"
        ? /^%PDF-[12]\.\d\b/.test(source.toString("ascii", 0, 10)) && /%%EOF[\x00\t\n\f\r ]*$/.test(source.subarray(-1024).toString("latin1"))
        : format === "doc"
            ? source.length >= 512 && source.subarray(0, 8).equals(oleHeader) && source.includes(wordStream)
            : source.subarray(0, 4).equals(zipHeader) && source.includes("[Content_Types].xml") && source.includes("word/document.xml");
    if (!valid) throw new EducatorError(422, "NOTE_INVALID_DOCUMENT", "The file does not match the selected document format.");
    return source;
}

function scannerUnavailable(reason: "configuration" | "connection" | "timeout" | "response") {
    console.warn(JSON.stringify({ event: "note_scanner_unavailable", reason }));
    const development = process.env.NODE_ENV !== "production";
    const message = development
        ? "The note scanner is unavailable. Check that ClamAV is running and reachable, then retry the upload. Your draft is saved."
        : "Document scanning is temporarily unavailable. Your draft is saved. Please retry the upload later.";
    return new EducatorError(503, "NOTE_SCANNER_UNAVAILABLE", message);
}

export async function scanNoteSource(source: Buffer): Promise<void> {
    const localDevelopment = process.env.NODE_ENV !== "production" && process.env.NODE_ENV !== "test";
    const host = process.env.NOTES_CLAMD_HOST?.trim() || (localDevelopment ? "127.0.0.1" : "");
    const port = Number(process.env.NOTES_CLAMD_PORT ?? "3310");
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) throw scannerUnavailable("configuration");

    await new Promise<void>((resolve, reject) => {
        const socket = createConnection({ host, port });
        const scanTimeout = source.length > noteUploadMaxBytes("docx") ? 60_000 : 25_000;
        const deadline = setTimeout(() => finish(scannerUnavailable("timeout")), scanTimeout);
        let reply = "";
        let finished = false;
        function finish(error?: EducatorError) {
            if (finished) return;
            finished = true;
            clearTimeout(deadline);
            socket.destroy();
            if (error) reject(error);
            else resolve();
        }
        const connectionLost = () => {
            if (!finished) finish(scannerUnavailable("connection"));
        };
        socket.once("error", connectionLost);
        socket.once("close", connectionLost);
        socket.once("connect", () => {
            const length = Buffer.alloc(4);
            length.writeUInt32BE(source.length);
            socket.cork();
            socket.write("zINSTREAM\0");
            socket.write(length);
            socket.write(source);
            socket.write(Buffer.alloc(4));
            socket.uncork();
        });
        socket.on("data", data => {
            reply += data.toString("utf8");
            if (reply.length > 1024) return finish(scannerUnavailable("response"));
            if (!reply.endsWith("\0")) return;
            if (reply === "stream: OK\0") return finish();
            if (reply.startsWith("stream: ") && reply.endsWith(" FOUND\0")) {
                return finish(new EducatorError(422, "NOTE_SCAN_REJECTED", "The document failed security checks. Upload a clean, unprotected copy."));
            }
            finish(scannerUnavailable("response"));
        });
    });
}
