import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
    clearInMemoryAdminCsrf,
    ensureAdminCsrfToken,
    fetchAdminSessionStatus,
    signoutAdminSession,
    type AdminIdentity,
    type AdminOnboardingStep,
    type AdminSessionMeta,
} from "./adminAuthApi";
import {
    AdminAuthContext,
    type AdminAuthContextValue,
    type AdminAuthStatus,
} from "./adminAuthState";

export function AdminAuthProvider({ children }: { children: ReactNode }) {
    const [status, setStatus] = useState<AdminAuthStatus>("loading");
    const [pendingStep, setPendingStep] = useState<AdminOnboardingStep | null>(null);
    const [challengeExpiresAt, setChallengeExpiresAt] = useState<string | null>(null);
    const [admin, setAdmin] = useState<AdminIdentity | null>(null);
    const [session, setSession] = useState<AdminSessionMeta | null>(null);
    const [recoveryCodesOnce, setRecoveryCodesOnce] = useState<string[] | null>(null);
    const refreshAbortRef = useRef<AbortController | null>(null);

    const resetToUnauthenticated = useCallback(() => {
        setStatus("unauthenticated");
        setPendingStep(null);
        setChallengeExpiresAt(null);
        setAdmin(null);
        setSession(null);
        setRecoveryCodesOnce(null);
    }, []);

    const executeRefresh = useCallback(
        async (signal?: AbortSignal) => {
            try {
                const [sessionState] = await Promise.all([
                    fetchAdminSessionStatus(signal),
                    ensureAdminCsrfToken(false, signal).catch(() => null),
                ]);

                if (signal?.aborted) return;

                if (sessionState.authenticated && sessionState.admin && sessionState.session) {
                    setStatus("authenticated");
                    setPendingStep(null);
                    setChallengeExpiresAt(null);
                    setAdmin(sessionState.admin);
                    setSession(sessionState.session);
                    setRecoveryCodesOnce(null);
                    return;
                }

                if (sessionState.pendingStep) {
                    setStatus("pending_challenge");
                    setPendingStep(sessionState.pendingStep);
                    setChallengeExpiresAt(sessionState.challengeExpiresAt ?? null);
                    setAdmin(null);
                    setSession(null);
                    if (sessionState.pendingStep !== "acknowledge_recovery_codes") {
                        setRecoveryCodesOnce(null);
                    }
                    return;
                }

                resetToUnauthenticated();
            } catch {
                if (!signal?.aborted) {
                    resetToUnauthenticated();
                }
            }
        },
        [resetToUnauthenticated],
    );

    const refreshSession = useCallback(async () => {
        refreshAbortRef.current?.abort();
        const controller = new AbortController();
        refreshAbortRef.current = controller;
        await executeRefresh(controller.signal);
    }, [executeRefresh]);

    useEffect(() => {
        refreshAbortRef.current?.abort();
        const controller = new AbortController();
        refreshAbortRef.current = controller;

        void Promise.resolve().then(() => {
            if (!controller.signal.aborted) {
                return executeRefresh(controller.signal);
            }
            return undefined;
        });

        // Guard against BFCache restoring stale admin DOM on browser Back navigation after sign-out
        const handlePageShow = (event: PageTransitionEvent) => {
            if (event.persisted) {
                setAdmin(null);
                setSession(null);
                setRecoveryCodesOnce(null);
                setStatus("loading");
                void refreshSession();
            }
        };

        window.addEventListener("pageshow", handlePageShow);
        return () => {
            window.removeEventListener("pageshow", handlePageShow);
            controller.abort();
        };
    }, [executeRefresh, refreshSession]);

    const applyChallengeStep = useCallback(
        (step: AdminOnboardingStep, expiresAt?: string | null, oneTimeRecoveryCodes?: string[] | null) => {
            setStatus("pending_challenge");
            setPendingStep(step);
            setChallengeExpiresAt(expiresAt ?? null);
            setAdmin(null);
            setSession(null);
            setRecoveryCodesOnce(oneTimeRecoveryCodes ?? null);
        },
        [],
    );

    const applyAuthenticatedSession = useCallback((nextAdmin: AdminIdentity, nextSession: AdminSessionMeta) => {
        setStatus("authenticated");
        setPendingStep(null);
        setChallengeExpiresAt(null);
        setAdmin(nextAdmin);
        setSession(nextSession);
        setRecoveryCodesOnce(null);
    }, []);

    const signout = useCallback(async () => {
        try {
            await signoutAdminSession();
        } finally {
            clearInMemoryAdminCsrf();
            resetToUnauthenticated();
        }
    }, [resetToUnauthenticated]);

    const value = useMemo<AdminAuthContextValue>(
        () => ({
            status,
            pendingStep,
            challengeExpiresAt,
            admin,
            session,
            recoveryCodesOnce,
            refreshSession,
            applyChallengeStep,
            applyAuthenticatedSession,
            resetToUnauthenticated,
            signout,
        }),
        [
            status,
            pendingStep,
            challengeExpiresAt,
            admin,
            session,
            recoveryCodesOnce,
            refreshSession,
            applyChallengeStep,
            applyAuthenticatedSession,
            resetToUnauthenticated,
            signout,
        ],
    );

    return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}
