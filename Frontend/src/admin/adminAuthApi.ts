export type AdminOnboardingStep =
    | "change_initial_password"
    | "mfa_setup_required"
    | "mfa_verify_required"
    | "acknowledge_recovery_codes";

export interface AdminIdentity {
    id: string;
    email: string;
    username: string;
    firstName: string;
    lastName: string;
    lastLoginAt?: string | null;
}

export interface AdminSessionMeta {
    sessionId: string;
    createdAt?: string;
    lastActivityAt?: string;
    expiresAt: string;
    idleTimeoutSeconds: number;
}

export interface AdminSessionStatusResponse {
    authenticated: boolean;
    pendingStep: AdminOnboardingStep | null;
    challengeExpiresAt?: string | null;
    admin: AdminIdentity | null;
    session: AdminSessionMeta | null;
}

export interface AdminMfaSetupPayload {
    issuer: string;
    accountLabel: string;
    otpauthUri: string;
    manualEntryKey: string;
    qrCodeDataUrl: string;
    challengeExpiresAt: string;
}

export class AdminApiRequestError extends Error {
    public readonly status: number;
    public readonly code: string;
    public readonly retryAfterSeconds: number | undefined;

    constructor(message: string, status: number, code = "REQUEST_FAILED", retryAfterSeconds?: number) {
        super(message);
        this.name = "AdminApiRequestError";
        this.status = status;
        this.code = code;
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

const REQUEST_TIMEOUT_MS = 15_000;
const API_BASE = (((import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL) || "/api").replace(/\/$/, "");

// Memory-only CSRF token; never persisted in localStorage, sessionStorage, or URLs.
let inMemoryCsrfToken: string | null = null;

function buildAdminAuthUrl(path: string): string {
    return `${API_BASE}/admin/auth${path.startsWith("/") ? path : `/${path}`}`;
}

export function clearInMemoryAdminCsrf(): void {
    inMemoryCsrfToken = null;
}

async function fetchWithTimeout(
    url: string,
    init: RequestInit,
    externalSignal?: AbortSignal,
): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(new Error("Request timed out.")), REQUEST_TIMEOUT_MS);

    const onExternalAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
        if (externalSignal.aborted) {
            clearTimeout(timeoutId);
            controller.abort(externalSignal.reason);
        } else {
            externalSignal.addEventListener("abort", onExternalAbort, { once: true });
        }
    }

    try {
        return await fetch(url, {
            ...init,
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
        });
    } catch {
        if (controller.signal.aborted) {
            throw new AdminApiRequestError(
                externalSignal?.aborted
                    ? "Request was cancelled."
                    : "The verification server took too long to respond. Please try again.",
                408,
                "REQUEST_TIMEOUT",
            );
        }
        throw new AdminApiRequestError(
            "Unable to reach the administrative authentication service. Check your connection.",
            0,
            "NETWORK_ERROR",
        );
    } finally {
        clearTimeout(timeoutId);
        if (externalSignal) {
            externalSignal.removeEventListener("abort", onExternalAbort);
        }
    }
}

export async function ensureAdminCsrfToken(forceRefresh = false, signal?: AbortSignal): Promise<string> {
    if (!forceRefresh && inMemoryCsrfToken) {
        return inMemoryCsrfToken;
    }

    const res = await fetchWithTimeout(
        buildAdminAuthUrl("/csrf"),
        {
            method: "GET",
            headers: { Accept: "application/json" },
        },
        signal,
    );

    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.csrfToken) {
        throw new AdminApiRequestError(
            payload?.message || "Unable to initialize secure request protection.",
            res.status || 500,
            payload?.code || "CSRF_INIT_FAILED",
        );
    }
    inMemoryCsrfToken = String(payload.csrfToken);
    return inMemoryCsrfToken;
}

async function adminPostJson<T>(
    path: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
): Promise<T> {
    let csrfToken = await ensureAdminCsrfToken(false, signal);

    const send = async (token: string) =>
        fetchWithTimeout(
            buildAdminAuthUrl(path),
            {
                method: "POST",
                headers: {
                    Accept: "application/json",
                    "Content-Type": "application/json",
                    "X-Admin-CSRF-Token": token,
                },
                body: JSON.stringify(body),
            },
            signal,
        );

    let res = await send(csrfToken);
    let data = await res.json().catch(() => null);

    // Retry cleanly once if the HMAC CSRF cookie rotated in another tab or expired
    if (res.status === 403 && data?.code === "CSRF_INVALID") {
        csrfToken = await ensureAdminCsrfToken(true, signal);
        res = await send(csrfToken);
        data = await res.json().catch(() => null);
    }

    if (typeof data?.csrfToken === "string" && data.csrfToken) {
        inMemoryCsrfToken = data.csrfToken;
    }

    if (!res.ok) {
        throw new AdminApiRequestError(
            data?.message || "Administrative authentication request failed.",
            res.status,
            data?.code || "REQUEST_FAILED",
            typeof data?.retryAfterSeconds === "number" ? data.retryAfterSeconds : undefined,
        );
    }

    return data as T;
}

export async function fetchAdminSessionStatus(signal?: AbortSignal): Promise<AdminSessionStatusResponse> {
    const res = await fetchWithTimeout(
        buildAdminAuthUrl("/session"),
        {
            method: "GET",
            headers: { Accept: "application/json" },
        },
        signal,
    );

    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
        throw new AdminApiRequestError(
            data?.message || "Unable to verify administrative session.",
            res.status || 500,
            data?.code || "SESSION_CHECK_FAILED",
        );
    }

    return {
        authenticated: Boolean(data.authenticated),
        pendingStep: data.pendingStep ?? null,
        challengeExpiresAt: data.challengeExpiresAt ?? null,
        admin: data.admin ?? null,
        session: data.session ?? null,
    };
}

export function signinAdminAccount(
    identifier: string,
    password: string,
    signal?: AbortSignal,
): Promise<{ nextStep: AdminOnboardingStep; challengeExpiresAt: string }> {
    return adminPostJson("/signin", { identifier, password }, signal);
}

export function changeAdminInitialPassword(
    newPassword: string,
    confirmPassword: string,
    signal?: AbortSignal,
): Promise<{ nextStep: AdminOnboardingStep; challengeExpiresAt: string }> {
    return adminPostJson("/change-initial-password", { newPassword, confirmPassword }, signal);
}

export function requestAdminMfaSetup(
    regenerate = false,
    signal?: AbortSignal,
): Promise<AdminMfaSetupPayload> {
    return adminPostJson("/mfa/setup", { regenerate }, signal);
}

export function confirmAdminMfaSetup(
    code: string,
    signal?: AbortSignal,
): Promise<{ nextStep: "acknowledge_recovery_codes"; recoveryCodes: string[]; challengeExpiresAt: string }> {
    return adminPostJson("/mfa/confirm", { code }, signal);
}

export function acknowledgeAdminRecoveryCodes(
    acknowledged: boolean,
    signal?: AbortSignal,
): Promise<{ authenticated: true; admin: AdminIdentity; session: AdminSessionMeta }> {
    return adminPostJson("/mfa/acknowledge-recovery", { acknowledged }, signal);
}

export function verifyAdminMfaCode(
    code: string,
    signal?: AbortSignal,
): Promise<{ authenticated: true; admin: AdminIdentity; session: AdminSessionMeta }> {
    return adminPostJson("/mfa/verify", { code }, signal);
}

export function verifyAdminRecoveryCode(
    recoveryCode: string,
    signal?: AbortSignal,
): Promise<{ nextStep: "mfa_setup_required"; challengeExpiresAt: string; message?: string }> {
    return adminPostJson("/mfa/recovery", { recoveryCode }, signal);
}

export async function signoutAdminSession(signal?: AbortSignal): Promise<void> {
    await adminPostJson("/signout", {}, signal);
    clearInMemoryAdminCsrf();
}
