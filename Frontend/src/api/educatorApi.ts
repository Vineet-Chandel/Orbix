import type { EducatorPlatform, PlatformCapabilities } from "../../../shared/educatorPlatforms";
import type { EducatorNote, NoteFormat } from "../../../shared/educatorNotes";
import { buildApiUrl } from "./apiClient";
import { connectionErrorMessage, publicErrorMessage } from "../../../shared/publicErrors.js";

export class EducatorApiError extends Error {
    readonly status: number;
    readonly code: string;

    constructor(status: number, code: string, message: string) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

export async function educatorRequest<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
    const multipart = body instanceof FormData;
    return sendEducatorRequest<T>(path, {
        credentials: "include", redirect: "error", ...(signal ? { signal } : {}),
        ...(body ? { method: "POST", headers: { "X-Orbix-Educator": "1", ...(multipart ? {} : { "Content-Type": "application/json" }) },
            body: multipart ? body : JSON.stringify(body) } : {}),
    });
}

async function sendEducatorRequest<T>(path: string, options: RequestInit): Promise<T> {
    const response = await fetch(buildApiUrl(`/educators${path}`), options);
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
        const code = typeof data?.code === "string" ? data.code : "REQUEST_FAILED";
        throw new EducatorApiError(response.status, code, publicErrorMessage(data?.message, response.status, code));
    }
    return data as T;
}

export function educatorFormError(error: unknown) {
    return error instanceof EducatorApiError ? error.message
        : connectionErrorMessage;
}

export function providerEnabled(platform: EducatorPlatform, capabilities?: PlatformCapabilities) {
    return platform !== "facebook" && Boolean(capabilities?.[platform as keyof PlatformCapabilities]);
}

export function uploadEducatorNote(note: EducatorNote, file: File, format: NoteFormat) {
    return sendEducatorRequest<{ note: EducatorNote }>(`/workspace/notes/${note.id}/source`, {
        method: "POST", credentials: "include", redirect: "error", body: file,
        headers: {
            "Content-Type": "application/octet-stream",
            "X-Orbix-Educator": "1",
            "X-Orbix-Note-Format": format,
            "X-Orbix-Note-Revision": String(note.revision),
        },
    });
}
