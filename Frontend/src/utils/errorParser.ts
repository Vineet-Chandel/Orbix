import { connectionErrorMessage, publicErrorMessage, unexpectedErrorMessage } from "../../../shared/publicErrors.js";

export interface ParsedError {
    title: string;
    message: string;
    statusCode?: number;
}

const statusMessages: Readonly<Record<number, string>> = {
    400: "Check the information you entered and try again.",
    401: "Please sign in or check your account details and try again.",
    403: "You don’t have access to do this.",
    404: "We couldn’t find what you requested.",
    409: "This information may have changed. Refresh and try again.",
    413: "This file is too large. Choose a smaller file and try again.",
    422: "Check the information you entered and try again.",
    429: "Too many attempts. Please wait a moment and try again.",
};

export async function parseError(
    error: unknown,
    fallbackTitle = "Action Failed",
    fallbackMessage = unexpectedErrorMessage,
): Promise<ParsedError> {
    const response = error instanceof Response ? error : undefined;
    const payload = response ? await response.clone().json().catch(() => null) : error;
    const data = payload && typeof payload === "object"
        ? payload as { status?: unknown; message?: unknown; code?: unknown }
        : undefined;
    const statusCode = response?.status ?? (typeof data?.status === "number" ? data.status : undefined);
    const message = data?.message ?? (typeof payload === "string" ? payload : undefined);
    if (!response && statusCode === undefined && typeof message === "string" &&
        /failed to fetch|fetch failed|load failed|networkerror|network request failed/i.test(message)) {
        return { title: "Connection interrupted", message: connectionErrorMessage };
    }

    return {
        title: fallbackTitle,
        message: publicErrorMessage(message, statusCode, data?.code,
            (statusCode === undefined ? undefined : statusMessages[statusCode]) ?? fallbackMessage),
        ...(statusCode === undefined ? {} : { statusCode }),
    };
}
