export const unexpectedErrorMessage = "Something went wrong. Please try again.";
export const connectionErrorMessage = "Could not connect to Orbix. Check your internet connection and try again.";

const serviceMessages: Readonly<Record<string, string>> = {
    NOTE_SCANNER_UNAVAILABLE: "We couldn’t check your document right now. Your draft is saved. Please try uploading again shortly.",
    NOTE_PREVIEW_UNAVAILABLE: "We couldn’t prepare the PDF preview right now. Your draft is saved. Please try again shortly.",
    NOTE_PAGE_CHECK_UNAVAILABLE: "We couldn’t check your document’s page count right now. Your draft is saved. Please try again shortly.",
    NOTE_CHECKOUT_DISABLED: "Checkout is currently unavailable. Please try again later.",
    NOTE_CHECKOUT_PROVIDER: "We couldn’t complete checkout. Please try again.",
    BANNER_STORAGE_UNAVAILABLE: "We couldn’t upload your banner right now. Please try again shortly.",
    UPLOAD_UNAVAILABLE: "We couldn’t upload your file right now. Please try again shortly.",
    NETWORK_ERROR: "We couldn’t reach the platform. Please try again shortly.",
    PLATFORM_UNAVAILABLE: "We couldn’t load this profile right now. Please try again shortly.",
    EMAIL_UNAVAILABLE: "We couldn’t send your code. Please try again shortly.",
    EMAIL_DELIVERY_FAILED: "We couldn’t send your code. Please request a new code in a moment.",
    PROVIDER_RATE_LIMITED: "This platform is busy. Try again later or choose another platform.",
    PROVIDER_NOT_CONFIGURED: "This platform is currently unavailable. Try again later or choose another platform.",
    PROVIDER_ACCESS_REQUIRED: "This platform is currently unavailable. Try again later or choose another platform.",
    PROVIDER_UNAVAILABLE: "We couldn’t look up this profile right now. Please try again shortly.",
};

const internalText = [
    /[\r\n\u0000-\u0008\u000b\u000c\u000e-\u001f]|<\/?[a-z!][^>]*>/i,
    /^(?:\{\s*"|\[\s*[{"\[]|(?:Error|Exception):)/i,
    /\b(?:ClamAV|clamd|Poppler|pdftoppm|Cloudinary|Supabase|Redis|Postgres(?:QL)?|SQLSTATE|SMTP|Multer|AxiosError|TypeError|SyntaxError|ReferenceError|AggregateError)\b/i,
    /\b(?:ECONN\w*|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EACCES|EPERM|ENOENT|EPIPE|ERR_[A-Z0-9_]+)\b/,
    /\b(?:[A-Z][A-Z0-9]*_){2,}[A-Z0-9_]+\b/,
    /\b(?:API[_ -]?(?:key|secret)|environment variables?|backend status|database (?:error|update|migration|connection)|stack trace|command failed|exit (?:code|status)|stderr|stdout)\b/i,
    /\b(?:relation|column|table) .+ does not exist|duplicate key value|violates .+ constraint|SQL syntax/i,
    /\b(?:SELECT .+ FROM|INSERT INTO|UPDATE .+ SET|DELETE FROM)\b/,
    /cannot read propert(?:y|ies) of|is not a function|unexpected token|failed to parse JSON|dynamically imported module|loading chunk|command not found|segmentation fault|(?:request failed with status|status code)\s*\d+/i,
    /(?:https?|postgres(?:ql)?|redis|file):\/\/|\b(?:localhost|127\.0\.0\.1)\b|(?:^|[\s'"`])(?:\/[\w.-]+){2,}|\b[A-Z]:\\[^\s]+|\b[^\s]+\.(?:[cm]?[jt]sx?):\d+(?::\d+)?\b/i,
    /\bBearer\s+[\w.-]+|\b(?:gh[pousr]_|sk_(?:live|test)_|re_)[A-Za-z0-9_-]{16,}/i,
];

export function safePublicErrorText(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const message = value.trim();
    return message && message.length <= 500 && !internalText.some(pattern => pattern.test(message)) ? message : undefined;
}

export function publicErrorMessage(message: unknown, status?: number, code?: unknown, fallback = unexpectedErrorMessage): string {
    if (typeof code === "string" && Object.hasOwn(serviceMessages, code)) return serviceMessages[code]!;
    if (status !== undefined && status >= 500) return unexpectedErrorMessage;
    return safePublicErrorText(message) ?? fallback;
}
