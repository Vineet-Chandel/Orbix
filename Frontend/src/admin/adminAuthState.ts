import { createContext, useContext } from "react";
import type { AdminIdentity, AdminOnboardingStep, AdminSessionMeta } from "./adminAuthApi";

export type AdminAuthStatus =
    | "loading"
    | "unauthenticated"
    | "pending_challenge"
    | "authenticated";

export interface AdminAuthContextValue {
    status: AdminAuthStatus;
    pendingStep: AdminOnboardingStep | null;
    challengeExpiresAt: string | null;
    admin: AdminIdentity | null;
    session: AdminSessionMeta | null;
    recoveryCodesOnce: string[] | null;
    refreshSession: () => Promise<void>;
    applyChallengeStep: (
        step: AdminOnboardingStep,
        expiresAt?: string | null,
        oneTimeRecoveryCodes?: string[] | null,
    ) => void;
    applyAuthenticatedSession: (admin: AdminIdentity, session: AdminSessionMeta) => void;
    resetToUnauthenticated: () => void;
    signout: () => Promise<void>;
}

export const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function pathForPendingStep(step: AdminOnboardingStep | null): string {
    switch (step) {
        case "change_initial_password":
            return "/admin/onboarding/change-password";
        case "mfa_setup_required":
        case "acknowledge_recovery_codes":
            return "/admin/onboarding/setup-mfa";
        case "mfa_verify_required":
            return "/admin/verify";
        default:
            return "/admin/signin";
    }
}

export function useAdminAuth(): AdminAuthContextValue {
    const ctx = useContext(AdminAuthContext);
    if (!ctx) {
        throw new Error("useAdminAuth must be used inside AdminAuthProvider.");
    }
    return ctx;
}

export function adminReturnDestination(state: unknown): string {
    if (!state || typeof state !== "object" || !("adminDestination" in state)) return "/admin/dashboard";
    const destination = state.adminDestination;
    if (typeof destination !== "string" || !destination.startsWith("/admin/") || destination.includes("\\") || /[\r\n]/.test(destination)) return "/admin/dashboard";
    const resolved = new URL(destination, "https://admin.invalid");
    return resolved.origin === "https://admin.invalid" && /^\/admin\/(dashboard|live-activity|analytics|users|clubs|events|creators|marketplace|certificates|leaderboards|connected-profiles)(?:\/|$)/.test(resolved.pathname)
        ? `${resolved.pathname}${resolved.search}${resolved.hash}`
        : "/admin/dashboard";
}
