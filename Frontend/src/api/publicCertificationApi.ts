import { buildApiUrl } from "./apiClient";

export type PublicCertificationStatus = "valid" | "revoked" | "expired" | "superseded";

export interface PublicCertificationRecord {
    verificationId: string;
    credentialCode: string;
    title: string;
    certificateType: string;
    achievement: string;
    description: string;
    issueDate: string;
    expiryDate: string | null;
    status: PublicCertificationStatus;
    version: number;
    recipient: {
        displayName: string;
        isTeam: boolean;
        teamName: string | null;
        teamMembers?: Array<{
            name: string;
            role?: string;
            customPosition?: string;
            isCaptain?: boolean;
        }>;
    };
    issuer: {
        name: string;
        slug: string;
        collegeName: string;
        logoUrl: string;
        signerName: string;
        signerRole: string;
    };
    event: {
        title: string;
        date: string | null;
    } | null;
    revocationReason: string | null;
    revokedAt: string | null;
    supersededBy: {
        verificationId: string;
        credentialCode: string;
        issueDate: string;
        version: number;
    } | null;
    reissuedFrom: {
        verificationId: string;
        credentialCode: string;
        issueDate: string;
        version: number;
    } | null;
    sha256Hash: string | null;
    verificationCount: number;
    lastVerifiedAt: string | null;
    downloadAvailable: boolean;
    previewAvailable: boolean;
    downloadPath: string | null;
    previewPath: string | null;
    signingMetadata: {
        algorithm: string;
        infrastructure: string;
        isAsymmetricKms: boolean;
        kmsKeyId?: string;
    };
}

export type PublicCertificationLookupResult =
    | {
          kind: "found";
          verified: boolean;
          status: PublicCertificationStatus;
          message: string;
          certificate: PublicCertificationRecord;
      }
    | {
          kind: "not_found";
          message: string;
      }
    | {
          kind: "invalid_input";
          message: string;
      }
    | {
          kind: "rate_limited";
          message: string;
          retryAfterSeconds?: number;
      }
    | {
          kind: "network_error";
          message: string;
      };

/**
 * Extracts a certificate verification ID or credential code from either raw text or a full Orbix verification URL.
 */
export function extractVerificationIdentifier(rawInput: string): string {
    const trimmed = String(rawInput || "").trim();
    if (!trimmed) return "";

    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) {
        try {
            const parsed = new URL(trimmed, "https://theorbix.world");
            const segments = parsed.pathname.split("/").filter(Boolean);
            // Match /certifications/verify/:id or /verify/certificate/:id or /verify-cert/:id or /verify/:id
            if (segments[0] === "certifications" && segments[1] === "verify" && segments[2]) {
                return decodeURIComponent(segments[2]).trim();
            }
            if (segments[0] === "verify" && segments[1] === "certificate" && segments[2]) {
                return decodeURIComponent(segments[2]).trim();
            }
            if ((segments[0] === "verify-cert" || segments[0] === "verify") && segments[1]) {
                return decodeURIComponent(segments[1]).trim();
            }
        } catch {
            // Fall through to validator below
        }
    }

    return trimmed;
}

/**
 * Client-side validation aligned with backend identifier constraints before making a lookup request.
 */
export function validateCertificateInput(rawInput: string): {
    valid: boolean;
    value: string;
    reason?: string;
} {
    const extracted = extractVerificationIdentifier(rawInput);
    if (!extracted) {
        return {
            valid: false,
            value: "",
            reason: "Please enter a Certificate ID, Credential Code, or QR verification link.",
        };
    }
    if (extracted.length < 4 || extracted.length > 128) {
        return {
            valid: false,
            value: extracted,
            reason: "Certificate identifier must be between 4 and 128 characters.",
        };
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{2,126}[A-Za-z0-9_-]$/.test(extracted)) {
        return {
            valid: false,
            value: extracted,
            reason: "Invalid identifier format. Use letters, numbers, hyphens, dots, or underscores only.",
        };
    }
    return { valid: true, value: extracted };
}

export function getPublicCertificationAssetUrl(path: string | null | undefined): string {
    if (!path) return "";
    return buildApiUrl(path);
}

/**
 * Queries the public certification verification endpoint without relying on any authentication session.
 */
export async function fetchPublicCertification(
    rawIdentifier: string,
    signal?: AbortSignal
): Promise<PublicCertificationLookupResult> {
    const validated = validateCertificateInput(rawIdentifier);
    if (!validated.valid) {
        return {
            kind: "invalid_input",
            message: validated.reason || "Invalid certificate verification identifier.",
        };
    }

    const endpoint = buildApiUrl(`/api/public/certifications/${encodeURIComponent(validated.value)}`);

    try {
        const res = await fetch(endpoint, {
            method: "GET",
            credentials: "omit",
            headers: {
                Accept: "application/json",
            },
            signal,
        });

        let payload: any = null;
        try {
            payload = await res.json();
        } catch {
            payload = null;
        }

        if (res.status === 429) {
            const retryHeader = res.headers.get("Retry-After");
            const retrySeconds = retryHeader ? Number(retryHeader) : undefined;
            return {
                kind: "rate_limited",
                message:
                    payload?.message ||
                    "Too many verification attempts right now. Please wait a moment and try again.",
                ...(Number.isFinite(retrySeconds) ? { retryAfterSeconds: retrySeconds } : {}),
            };
        }

        if (res.status === 400) {
            return {
                kind: "invalid_input",
                message: payload?.message || "Invalid certificate identifier format.",
            };
        }

        if (res.status === 404) {
            return {
                kind: "not_found",
                message:
                    payload?.message ||
                    "No certificate matching this verification identifier was found in Orbix records.",
            };
        }

        if (!res.ok) {
            return {
                kind: "network_error",
                message:
                    payload?.message ||
                    "Verification service encountered an unexpected error. Please retry.",
            };
        }

        if (!payload?.certificate) {
            return {
                kind: "not_found",
                message: "Certificate record unavailable.",
            };
        }

        return {
            kind: "found",
            verified: Boolean(payload.verified),
            status: payload.status as PublicCertificationStatus,
            message: String(payload.message || ""),
            certificate: payload.certificate as PublicCertificationRecord,
        };
    } catch (err: any) {
        if (err?.name === "AbortError") {
            throw err;
        }
        return {
            kind: "network_error",
            message: "Unable to reach Orbix verification servers. Check your connection and try again.",
        };
    }
}

/**
 * Triggers an authorized PDF download cleanly via fetch + Blob URL so HTTP errors (403/429/500)
 * are surfaced inline instead of navigating the visitor onto an error JSON page.
 */
export async function downloadPublicCertificatePdf(
    downloadPath: string,
    fallbackFilename: string
): Promise<{ ok: boolean; error?: string }> {
    try {
        const res = await fetch(buildApiUrl(downloadPath), {
            method: "GET",
            credentials: "omit",
        });
        if (!res.ok) {
            let errMsg = "Unable to download certificate.";
            try {
                const body = await res.json();
                if (body?.message) errMsg = body.message;
            } catch {
                // ignore parse issue
            }
            return { ok: false, error: errMsg };
        }

        const blob = await res.blob();
        const disposition = res.headers.get("Content-Disposition") || "";
        const match = /filename="([^"]+)"/i.exec(disposition);
        const filename = match?.[1] || `${fallbackFilename}.pdf`;

        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        return { ok: true };
    } catch {
        return { ok: false, error: "Network error while downloading certificate PDF." };
    }
}
