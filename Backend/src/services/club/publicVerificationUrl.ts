import crypto from "crypto";

const DEFAULT_PUBLIC_ORIGIN = "https://theorbix.world";
const DEV_PUBLIC_ORIGIN = "http://localhost:5173";

/**
 * Normalizes an HTTP/HTTPS origin string without trailing slashes.
 */
function normalizeOrigin(raw: string | undefined): string | null {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) return null;
    try {
        const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
        const parsed = new URL(candidate);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
        return parsed.origin.replace(/\/+$/, "");
    } catch {
        return null;
    }
}

/**
 * Resolves the canonical public frontend base URL for certificate verification links & QR codes.
 * Reads configured environment variables rather than hardcoding deployment domains.
 */
export function resolvePublicVerificationBaseUrl(override?: string): string {
    const candidates = [
        override,
        process.env.PUBLIC_VERIFICATION_BASE_URL,
        process.env.SITE_URL,
        process.env.PUBLIC_SITE_URL,
        process.env.FRONTEND_URL,
        process.env.CLIENT_URL,
    ];
    for (const candidate of candidates) {
        const normalized = normalizeOrigin(candidate);
        if (normalized) return normalized;
    }
    if (process.env.NODE_ENV === "test" && override) {
        return normalizeOrigin(override) || DEFAULT_PUBLIC_ORIGIN;
    }
    return DEFAULT_PUBLIC_ORIGIN;
}

const LEGACY_VERIFY_HOST_RE = /(^|\.)orbix\.dev$/i;
const LEGACY_VERIFY_PATH_RE = /^\/(?:verify\/certificate|verify\/cert|verify-cert|verify)(?:\/|$)/i;

/**
 * Ensures QR codes encode the canonical public `/certifications/verify/:id` URL on the live Orbix
 * domain, upgrading legacy `orbix.dev` or `/verify/...` URLs stored inside historical snapshots.
 */
export function resolveCanonicalQrVerificationUrl(
    rawVerificationUrl: string | undefined,
    fallbackIdentifier: string,
    baseUrlOverride?: string
): string {
    const trimmed = typeof rawVerificationUrl === "string" ? rawVerificationUrl.trim() : "";
    const resolvedBase = baseUrlOverride ? resolvePublicVerificationBaseUrl(baseUrlOverride) : undefined;
    if (trimmed && /^https?:\/\//i.test(trimmed)) {
        try {
            const parsed = new URL(trimmed);
            const isLegacyHost = LEGACY_VERIFY_HOST_RE.test(parsed.hostname);
            const isLegacyOrbixPath =
                isLegacyHost ||
                (parsed.hostname.includes("orbix") && LEGACY_VERIFY_PATH_RE.test(parsed.pathname)) ||
                parsed.pathname.startsWith("/verify/certificate/") ||
                parsed.pathname.startsWith("/verify-cert/") ||
                parsed.pathname.startsWith("/verify/cert/");

            if (!isLegacyOrbixPath) {
                return trimmed;
            }

            const segments = parsed.pathname.split("/").filter(Boolean);
            const extractedId =
                (segments[0] === "verify" && (segments[1] === "certificate" || segments[1] === "cert") && segments[2]) ||
                ((segments[0] === "verify-cert" || segments[0] === "verify") && segments[1]) ||
                fallbackIdentifier;
            return buildPublicVerificationUrl(fallbackIdentifier || decodeURIComponent(extractedId), resolvedBase);
        } catch {
            // Fall through to canonical builder
        }
    }
    return buildPublicVerificationUrl(fallbackIdentifier, resolvedBase);
}

/**
 * Generates a 256-bit cryptographically random URL-safe verification identifier.
 * Encoded as 43 base64url characters ([A-Za-z0-9_-]{43}).
 */
export function generatePublicVerificationId(): string {
    return crypto.randomBytes(32).toString("base64url");
}

/**
 * Builds the canonical public verification URL encoded inside certificate QR codes.
 */
export function buildPublicVerificationUrl(verificationId: string, baseUrlOverride?: string): string {
    const baseUrl = resolvePublicVerificationBaseUrl(baseUrlOverride);
    return `${baseUrl}/certifications/verify/${encodeURIComponent(verificationId.trim())}`;
}

/**
 * Validates and normalizes a public verification identifier or legacy credential code.
 * Rejects control characters, whitespace, path traversal, quotes, and oversized payloads.
 */
export function normalizeVerificationIdentifier(raw: unknown): {
    valid: boolean;
    value: string;
    reason?: string;
} {
    if (typeof raw !== "string") {
        return { valid: false, value: "", reason: "Verification identifier must be a string." };
    }
    const trimmed = raw.trim();
    if (!trimmed) {
        return { valid: false, value: "", reason: "Please enter a Certificate ID or verification code." };
    }
    if (trimmed.length < 4 || trimmed.length > 128) {
        return {
            valid: false,
            value: "",
            reason: "Certificate identifier length must be between 4 and 128 characters.",
        };
    }
    // Allow base64url tokens ([A-Za-z0-9_-]) and legacy credential codes (alphanumeric, hyphens, underscores, dots)
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{2,126}[A-Za-z0-9_-]$/.test(trimmed)) {
        return {
            valid: false,
            value: "",
            reason: "Certificate identifier contains invalid characters.",
        };
    }
    return { valid: true, value: trimmed };
}
