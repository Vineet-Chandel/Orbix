import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldAlert, ArrowRight, X } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAppDispatch, useAppSelector, fetchUserProfile, type User } from "../../store";
import { useToast } from "../../context/ToastContext";
import { useModalDismiss } from "../../hooks/useModalDismiss";
import {
    getVerificationConnections,
    calculateVerificationCounts,
    determineLeaderboardVerificationUIState,
} from "./verificationConnections";

// ============================================================================
// Development / Testing Fixtures
// ============================================================================
export const DEV_AUTH_FIXTURES: Record<string, { user: User; platforms: Array<Record<string, unknown>> }> = {
    zero_unconnected: {
        user: { id: "dev-user-1", username: "developer", firstName: "Developer", lastName: "User", gmail: "dev@orbix.test" },
        platforms: [],
    },
    zero_unverified: {
        user: { id: "dev-user-2", username: "developer", firstName: "Developer", lastName: "User", gmail: "dev@orbix.test" },
        platforms: [
            { portal: "leetcode", portalUsername: "coder", ownershipStatus: "CONNECTED_UNVERIFIED" },
            { portal: "codeforces", portalUsername: "cf_coder", ownershipStatus: "PENDING" },
        ],
    },
    partial: {
        user: { id: "dev-user-3", username: "developer", firstName: "Developer", lastName: "User", gmail: "dev@orbix.test" },
        platforms: [
            { portal: "github", portalUsername: "dev", ownershipStatus: "VERIFIED" },
            { portal: "leetcode", portalUsername: "coder", ownershipStatus: "CONNECTED_UNVERIFIED" },
        ],
    },
    partial_multiple: {
        user: { id: "dev-user-4", username: "developer", firstName: "Developer", lastName: "User", gmail: "dev@orbix.test" },
        platforms: [
            { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
            { portal: "leetcode", portalUsername: "lc", ownershipStatus: "VERIFIED" },
            { portal: "codeforces", portalUsername: "cf", ownershipStatus: "CONNECTED_UNVERIFIED" },
            { portal: "codechef", portalUsername: "cc", ownershipStatus: "PENDING" },
            { portal: "atcoder", portalUsername: "ac", ownershipStatus: "CONNECTED_UNVERIFIED" },
        ],
    },
    verified: {
        user: { id: "dev-user-5", username: "developer", firstName: "Developer", lastName: "User", gmail: "dev@orbix.test" },
        platforms: [
            { portal: "github", portalUsername: "gh", ownershipStatus: "VERIFIED" },
            { portal: "leetcode", portalUsername: "lc", ownershipStatus: "VERIFIED" },
        ],
    },
};

// ============================================================================
// State A: Zero-Verification Modal
// ============================================================================
export interface ZeroVerificationModalProps {
    isOpen: boolean;
    hasConnectedPlatforms: boolean;
    onClose: () => void;
    onVerifyClick?: () => void;
}

export const ZeroVerificationModal: React.FC<ZeroVerificationModalProps> = ({
    isOpen,
    hasConnectedPlatforms,
    onClose,
    onVerifyClick,
}) => {
    const dialogRef = useRef<HTMLDivElement>(null);
    let navigate: ReturnType<typeof useNavigate> | null = null;
    try {
        navigate = useNavigate();
    } catch {
        // Safe fallback in test environments outside a Router
    }

    const { handleBackdropClick } = useModalDismiss({
        isOpen,
        onClose,
    });

    useEffect(() => {
        if (!isOpen) return;
        const previousFocus = document.activeElement as HTMLElement | null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        dialogRef.current?.focus();
        return () => {
            document.body.style.overflow = previousOverflow;
            previousFocus?.focus();
        };
    }, [isOpen]);

    if (!isOpen) return null;

    const handlePrimaryClick = () => {
        if (onVerifyClick) {
            onVerifyClick();
        } else if (navigate) {
            navigate("/onboarding");
        }
    };

    const modalContent = (
        <div
            className="fixed inset-0 z-[90] bg-black/70 flex items-center justify-center p-3 sm:p-5"
            onClick={handleBackdropClick}
            data-testid="zero-verification-modal-backdrop"
        >
            <div
                ref={dialogRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-labelledby="zeroVerificationModalTitle"
                aria-describedby="zeroVerificationModalDesc"
                className="w-full max-w-lg rounded-2xl border-2 border-black bg-white p-6 sm:p-7 shadow-[6px_6px_0px_#000] text-black outline-none"
                onKeyDown={(event) => {
                    if (event.key !== "Tab") return;
                    const elements = dialogRef.current?.querySelectorAll<HTMLElement>(
                        'button:not(:disabled), a[href], [tabindex="0"]'
                    );
                    if (!elements?.length) return;
                    const first = elements[0];
                    const last = elements[elements.length - 1];
                    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
                        event.preventDefault();
                        last.focus();
                    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) {
                        event.preventDefault();
                        first.focus();
                    }
                }}
            >
                {/* Header Row */}
                <div className="flex items-start justify-between gap-4">
                    <div className="w-12 h-12 rounded-xl bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center shrink-0">
                        <ShieldAlert className="w-6 h-6 text-black stroke-[2.5]" />
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close modal"
                        className="p-1.5 shrink-0 border-2 border-black rounded-lg hover:bg-neutral-100 transition-colors cursor-pointer"
                    >
                        <X className="w-5 h-5 text-black" />
                    </button>
                </div>

                {/* Title & Copy */}
                <div className="mt-4">
                    <h2 id="zeroVerificationModalTitle" className="text-xl sm:text-2xl font-black text-black tracking-tight">
                        You&apos;re not leaderboard-eligible yet!
                    </h2>
                    <p id="zeroVerificationModalDesc" className="mt-3 text-sm text-neutral-800 font-medium leading-relaxed">
                        {hasConnectedPlatforms
                            ? "You haven't verified ownership of any connected coding-platform account yet. Verify at least one platform to make its statistics eligible for leaderboard scoring."
                            : "You haven't connected or verified any coding-platform accounts yet. Connect a platform and verify ownership to start contributing to the Orbix leaderboard."}
                    </p>
                    <p className="mt-2 text-xs text-neutral-600 font-medium leading-relaxed">
                        You can still explore the leaderboard. Your competitive score contribution will remain zero until at least one platform is verified.
                    </p>
                </div>

                {/* Actions */}
                <div className="mt-6 pt-5 border-t-2 border-black/10 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-full sm:w-auto inline-flex items-center justify-center rounded-xl border-2 border-black bg-white px-5 py-2.5 text-sm font-black text-black hover:bg-neutral-100 transition-colors cursor-pointer"
                    >
                        Maybe later
                    </button>
                    <button
                        type="button"
                        onClick={handlePrimaryClick}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border-2 border-black bg-[#FFE566] px-5 py-2.5 text-sm font-black text-black shadow-[3px_3px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all cursor-pointer"
                    >
                        <span>Verify a platform</span>
                        <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                    </button>
                </div>
            </div>
        </div>
    );

    if (typeof document !== "undefined") {
        return createPortal(modalContent, document.body);
    }
    return modalContent;
};

// ============================================================================
// State B: Partial-Verification Banner
// ============================================================================
export interface PartialVerificationBannerProps {
    verifiedCount: number;
    unverifiedCount: number;
    onVerifyClick?: () => void;
}

export const PartialVerificationBanner: React.FC<PartialVerificationBannerProps> = ({
    verifiedCount,
    unverifiedCount,
    onVerifyClick,
}) => {
    let navigate: ReturnType<typeof useNavigate> | null = null;
    try {
        navigate = useNavigate();
    } catch {
        // Safe fallback in test environments outside a Router
    }

    const handlePrimaryClick = () => {
        if (onVerifyClick) {
            onVerifyClick();
        } else if (navigate) {
            navigate("/onboarding");
        }
    };

    return (
        <div
            role="region"
            aria-label="Platform verification status"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-[#FFF8D6] border-2 border-black shadow-[3px_3px_0px_#000] text-black"
        >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#FFE566] border-2 border-black shadow-[1.5px_1.5px_0px_#000] flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                    <ShieldAlert className="w-5 h-5 text-black stroke-[2.5]" />
                </div>
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-black text-black">Not all your platforms are verified</h4>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-black shadow-[1px_1px_0px_#000] text-xs font-mono font-black text-black">
                            {verifiedCount} verified · {unverifiedCount} unverified
                        </span>
                    </div>
                    <p className="text-xs text-neutral-800 font-medium mt-1">
                        Some of your connected coding-platform accounts haven&apos;t been verified yet. Only verified platforms contribute to your leaderboard score.
                    </p>
                </div>
            </div>

            <button
                type="button"
                onClick={handlePrimaryClick}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg border-2 border-black px-4 py-2 bg-[#FFE566] text-xs sm:text-sm font-black text-black shadow-[2px_2px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all cursor-pointer"
            >
                <span>Verify remaining platforms</span>
                <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
        </div>
    );
};

// ============================================================================
// Combined Container: LeaderboardVerificationPrompt
// ============================================================================
export interface LeaderboardVerificationPromptProps {
    user?: User | null;
    platforms?: Array<Record<string, unknown>>;
    onVerified?: () => Promise<void>;
    onNavigateToPlatforms?: () => void;
    // Optional props for controlled testing or overrides:
    initialPlatforms?: Array<Record<string, unknown>>;
    forceLoading?: boolean;
    forceError?: boolean;
}

export function LeaderboardVerificationPrompt({
    user: propUser,
    platforms: propPlatforms,
    onVerified,
    onNavigateToPlatforms,
    initialPlatforms,
    forceLoading,
    forceError,
}: LeaderboardVerificationPromptProps) {
    const dispatch = useAppDispatch();
    const toast = useToast();
    const { user: reduxUser } = useAppSelector((state) => state.user);

    let searchParams: URLSearchParams | null = null;
    let setSearchParams: ((params: URLSearchParams, options?: { replace?: boolean }) => void) | null = null;

    try {
        const [params, setParams] = useSearchParams();
        searchParams = params;
        setSearchParams = setParams;
    } catch {
        // Outside react-router context (e.g. unit tests)
    }

    const devAuthState = typeof window !== "undefined" ? searchParams?.get("mockAuthState") || searchParams?.get("devAuthState") : null;
    const devFixture = devAuthState ? DEV_AUTH_FIXTURES[devAuthState] : null;

    // Resolve authoritative active user from devFixture, props, Redux, or localStorage
    const activeUser = useMemo(() => {
        if (devFixture?.user) return devFixture.user;
        if (propUser) return propUser;
        if (reduxUser) return reduxUser;
        if (typeof window !== "undefined") {
            try {
                const raw = localStorage.getItem("orbix_user");
                if (raw) return JSON.parse(raw);
            } catch {}
        }
        return null;
    }, [devFixture, propUser, reduxUser]);

    // Resolve authoritative platforms: devFixture -> initialPlatforms -> propPlatforms -> window override -> activeUser.platforms
    const activePlatforms = useMemo(() => {
        if (devFixture?.platforms !== undefined) return devFixture.platforms;
        if (initialPlatforms !== undefined) return initialPlatforms;
        if (propPlatforms !== undefined) return propPlatforms;
        if (typeof window !== "undefined" && (window as any).__ORBIX_DEV_PLATFORMS__ !== undefined) {
            return (window as any).__ORBIX_DEV_PLATFORMS__;
        }
        if (activeUser?.platforms !== undefined && Array.isArray(activeUser.platforms)) {
            return activeUser.platforms;
        }
        return [];
    }, [devFixture, initialPlatforms, propPlatforms, activeUser?.platforms]);

    // Synchronously compute connections and counts
    const connections = useMemo(() => getVerificationConnections(activePlatforms), [activePlatforms]);
    const { verifiedCount, unverifiedCount } = useMemo(() => calculateVerificationCounts(connections), [connections]);

    // Dismissed state is scoped to the current visit of LeaderboardPage
    const [isDismissed, setIsDismissed] = useState<boolean>(false);

    const onVerifiedRef = useRef(onVerified);
    onVerifiedRef.current = onVerified;

    const initialReturn = useRef(
        searchParams?.get("portal") === "github"
            ? {
                  status: searchParams.get("status"),
                  action: searchParams.get("action"),
                  error: searchParams.get("error"),
              }
            : null
    );

    // Handle OAuth verification return (e.g. GitHub callback to /leaderboard?portal=github&status=success...)
    useEffect(() => {
        const result = initialReturn.current;
        if (result?.status && searchParams && setSearchParams) {
            const clean = new URLSearchParams(searchParams);
            for (const key of ["status", "portal", "action", "username", "error"]) {
                clean.delete(key);
            }
            setSearchParams(clean, { replace: true });

            if (result.status === "success" && result.action === "linked") {
                toast.success("GitHub ownership verified. Updating your ranking.");
                void dispatch(fetchUserProfile({ force: true })).then(async () => {
                    if (onVerifiedRef.current) await onVerifiedRef.current();
                });
            } else if (result.status === "error" || result.status === "cancelled") {
                toast.error(result.error || "GitHub verification was cancelled. You can try again.");
            }
        }
    }, [dispatch, searchParams, setSearchParams, toast]);

    // Determine awareness UI state
    const effectiveLoading = forceLoading ?? false;
    const effectiveError = forceError ?? false;

    const uiState = determineLeaderboardVerificationUIState({
        verifiedCount,
        unverifiedCount,
        loading: effectiveLoading,
        error: effectiveError,
    });

    return (
        <>
            {uiState.type === "modal" && (
                <ZeroVerificationModal
                    isOpen={!isDismissed}
                    hasConnectedPlatforms={uiState.hasConnectedPlatforms}
                    onClose={() => setIsDismissed(true)}
                    onVerifyClick={onNavigateToPlatforms}
                />
            )}
            {uiState.type === "banner" && (
                <PartialVerificationBanner
                    verifiedCount={uiState.verifiedCount}
                    unverifiedCount={uiState.unverifiedCount}
                    onVerifyClick={onNavigateToPlatforms}
                />
            )}
        </>
    );
}
