import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldAlert, ArrowRight, X } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAppDispatch, useAppSelector, fetchUserProfile, type User } from "../../store";
import { useToast } from "../../context/ToastContext";
import { useModalDismiss } from "../../hooks/useModalDismiss";
import { detectPlatform, getPlatformIcon } from "../../utils/platformLinks";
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
    zero_unverified_3: {
        user: { id: "dev-user-2b", username: "developer", firstName: "Developer", lastName: "User", gmail: "dev@orbix.test" },
        platforms: [
            { portal: "leetcode", portalUsername: "coder", ownershipStatus: "CONNECTED_UNVERIFIED" },
            { portal: "codeforces", portalUsername: "cf_coder", ownershipStatus: "PENDING" },
            { portal: "codechef", portalUsername: "cc_coder", ownershipStatus: "CONNECTED_UNVERIFIED" },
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
// State A: Zero-Verification Modal (Asymmetric Split Layout)
// ============================================================================
export interface ZeroVerificationModalProps {
    isOpen: boolean;
    hasConnectedPlatforms?: boolean;
    verifiedCount?: number;
    unverifiedCount?: number;
    totalConnected?: number;
    unverifiedAccounts?: Array<{ portal: string; username?: string }>;
    onClose: () => void;
    onVerifyClick?: () => void;
}

export const ZeroVerificationModal: React.FC<ZeroVerificationModalProps> = ({
    isOpen,
    hasConnectedPlatforms = true,
    verifiedCount,
    unverifiedCount,
    totalConnected,
    unverifiedAccounts,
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

    const displayVerified = verifiedCount ?? 0;
    const displayTotal =
        totalConnected ??
        (displayVerified + (unverifiedCount ?? (hasConnectedPlatforms ? 2 : 0)));

    const segmentCount = Math.min(Math.max(displayTotal, 0), 10);
    const segments = useMemo(() => {
        return Array.from({ length: segmentCount }, (_, i) => i < displayVerified);
    }, [segmentCount, displayVerified]);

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
                className="w-full max-w-2xl rounded-2xl border-2 sm:border-3 border-black bg-white shadow-[6px_6px_0px_#000] text-black outline-none overflow-hidden flex flex-col md:flex-row animate-in fade-in zoom-in-95 duration-200"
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
                {/* Left Panel: Verification Status Module (34-38% on desktop, stacked on mobile) */}
                <div className="w-full md:w-[36%] bg-[#FFE566] border-b-2 md:border-b-0 md:border-r-2 border-black p-5 sm:p-6 flex flex-col items-center justify-center text-center gap-3 shrink-0 relative overflow-hidden">
                    {/* Subtle dot-grid texture overlay */}
                    <div className="absolute inset-0 bg-[radial-gradient(#000_1px,transparent_1px)] [background-size:12px_12px] opacity-[0.07] pointer-events-none" />

                    <div className="relative z-10 w-full flex flex-col items-center gap-3">
                        {/* Top Label */}
                        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-black bg-white/60 shadow-[1px_1px_0px_#000] text-[10px] font-mono font-black uppercase tracking-wider text-black">
                            <ShieldAlert className="w-3.5 h-3.5 text-black stroke-[2.5]" />
                            <span>OWNERSHIP STATUS</span>
                        </div>

                        {/* Main Metric & Metric Label */}
                        <div className="space-y-0.5 text-center">
                            <div
                                className="text-3xl sm:text-4xl font-mono font-black text-black tracking-tight"
                                data-testid="verification-count-ratio"
                            >
                                {displayVerified} / {displayTotal}
                            </div>
                            <div className="text-[10px] sm:text-xs font-black tracking-wider text-black uppercase">
                                PLATFORMS VERIFIED
                            </div>
                        </div>

                        {/* Segmented Completion Indicator */}
                        {segmentCount > 0 && (
                            <div
                                className="w-full max-w-[170px] flex items-center gap-1.5 pt-0.5"
                                data-testid="verification-progress-segments"
                            >
                                {segments.map((isVerified, idx) => (
                                    <div
                                        key={idx}
                                        className={`h-2 flex-1 rounded-sm border-2 border-black ${
                                            isVerified ? "bg-black" : "bg-white"
                                        }`}
                                    />
                                ))}
                            </div>
                        )}

                        {/* Account List: Awaiting Verification */}
                        {unverifiedAccounts && unverifiedAccounts.length > 0 && (
                            <div className="w-full pt-1 flex flex-col items-center gap-1.5">
                                <div className="text-[10px] font-mono font-black uppercase tracking-wider text-black/75">
                                    AWAITING VERIFICATION
                                </div>
                                <div className="w-full flex flex-col gap-1.5">
                                    {unverifiedAccounts.slice(0, 2).map((acc, idx) => {
                                        const platformDef = detectPlatform(acc.portal);
                                        const platformName = platformDef?.name || acc.portal;
                                        return (
                                            <div
                                                key={`${acc.portal}-${idx}`}
                                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white border-2 border-black shadow-[2px_2px_0px_#000]"
                                            >
                                                <div className="w-6 h-6 rounded-md bg-neutral-100 border border-black flex items-center justify-center shrink-0">
                                                    {getPlatformIcon(acc.portal, "w-3.5 h-3.5")}
                                                </div>
                                                <div className="min-w-0 flex-1 text-left">
                                                    <div className="text-xs font-black text-black truncate leading-tight">
                                                        {platformName}
                                                    </div>
                                                    <div className="text-[10px] font-semibold text-neutral-600 leading-tight">
                                                        Ownership pending
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                                {unverifiedAccounts.length > 2 && (
                                    <div className="text-[10px] font-black text-black/80 tracking-wide">
                                        +{unverifiedAccounts.length - 2} more awaiting verification
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Panel: Refined Content, Close control, and Action */}
                <div className="flex-1 bg-white p-5 sm:p-6 md:p-7 flex flex-col justify-between relative">
                    {/* Close Button in upper-right corner */}
                    <div className="absolute top-4 right-4 sm:top-5 sm:right-5">
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close modal"
                            className="p-1.5 sm:p-2 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 shadow-[2px_2px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] active:shadow-none transition-all cursor-pointer shrink-0"
                        >
                            <X className="w-4 h-4 sm:w-5 sm:h-5 text-black stroke-[2.5]" />
                        </button>
                    </div>

                    {/* Header Eyebrow & Title */}
                    <div className="pr-12">
                        <span className="text-[10px] sm:text-xs font-mono font-black uppercase tracking-wider text-neutral-500 block">
                            LEADERBOARD ACCESS
                        </span>
                        <h2
                            id="zeroVerificationModalTitle"
                            className="text-xl sm:text-2xl font-semibold text-black tracking-tight leading-tight mt-1"
                        >
                            Your score is waiting.
                        </h2>
                    </div>

                    {/* Description & Supporting Text */}
                    <div className="mt-3 space-y-2">
                        <p id="zeroVerificationModalDesc" className="text-xs sm:text-sm text-neutral-800 font-medium leading-relaxed">
                            Your connected coding accounts are waiting for ownership verification. Verify at least one account to make its statistics count toward your Orbix Score.
                        </p>
                        <p className="text-[11px] sm:text-xs text-neutral-600 font-medium leading-relaxed">
                            You can still explore the leaderboard. Your competitive score contribution will remain zero until an account is verified.
                        </p>
                    </div>

                    {/* Actions */}
                    <div className="mt-5 sm:mt-6 pt-4 border-t-2 border-black/10 flex justify-end">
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
        </div>
    );

    if (typeof document !== "undefined") {
        return createPortal(modalContent, document.body);
    }
    return modalContent;
};

// ============================================================================
// State B: Compact Verification Status Row
// ============================================================================
export interface VerificationStatusRowProps {
    verifiedCount: number;
    unverifiedCount: number;
    onReviewClick?: () => void;
}

export const VerificationStatusRow: React.FC<VerificationStatusRowProps> = ({
    verifiedCount,
    unverifiedCount,
    onReviewClick,
}) => {
    let navigate: ReturnType<typeof useNavigate> | null = null;
    try {
        navigate = useNavigate();
    } catch {
        // Safe fallback in test environments outside a Router
    }

    const totalConnected = verifiedCount + unverifiedCount;

    const handleActionClick = () => {
        if (onReviewClick) {
            onReviewClick();
        } else if (navigate) {
            navigate("/onboarding");
        }
    };

    return (
        <div
            role="region"
            aria-label="Platform verification status"
            data-testid="verification-status-row"
            className="w-full rounded-xl border-2 border-black bg-white px-3.5 py-2.5 sm:px-4 sm:py-2.5 shadow-[2px_2px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 transition-all text-black"
        >
            {/* Left Section: Small yellow square status icon + Heading + Accurate count + Supporting explanation */}
            <div className="flex items-center gap-3 min-w-0">
                <div
                    aria-hidden="true"
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#FFE566] border-2 border-black shadow-[1px_1px_0px_#000] flex items-center justify-center shrink-0"
                >
                    <ShieldAlert className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-black stroke-[2.5]" />
                </div>
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-black text-black">
                            Verification incomplete
                        </span>
                        <span className="text-[11px] sm:text-xs font-semibold text-neutral-600">
                            • {verifiedCount} of {totalConnected} connected {totalConnected === 1 ? "platform" : "platforms"} verified
                        </span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-neutral-500 font-medium leading-tight">
                        Unverified accounts don&apos;t contribute to your score.
                    </p>
                </div>
            </div>

            {/* Right Section: Compact status indicator (e.g. 2 pending) + Simple text action (Review →) */}
            <div className="flex items-center gap-3 shrink-0 self-end sm:self-auto">
                <span className="px-2 py-0.5 rounded-md border border-black bg-[#FFE566] text-black text-[11px] font-black shadow-[1px_1px_0px_#000]">
                    {unverifiedCount} pending
                </span>
                <button
                    type="button"
                    onClick={handleActionClick}
                    className="inline-flex items-center gap-1 text-xs font-black text-black hover:underline underline-offset-2 transition-colors cursor-pointer"
                >
                    <span>Review</span>
                    <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
            </div>
        </div>
    );
};

// Backwards-compatible alias for existing imports / test suites
export const PartialVerificationBanner = VerificationStatusRow;
export type PartialVerificationBannerProps = VerificationStatusRowProps;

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
    const unverifiedConnections = useMemo(
        () => connections.filter((c) => !c.verified).map((c) => ({ portal: c.portal, username: c.username })),
        [connections]
    );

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
            {uiState.showModal && (
                <ZeroVerificationModal
                    isOpen={!isDismissed}
                    hasConnectedPlatforms={uiState.totalConnected > 0}
                    verifiedCount={uiState.verifiedCount}
                    unverifiedCount={uiState.unverifiedCount}
                    totalConnected={uiState.totalConnected}
                    unverifiedAccounts={unverifiedConnections}
                    onClose={() => setIsDismissed(true)}
                    onVerifyClick={onNavigateToPlatforms}
                />
            )}
            {uiState.showStatusRow && (
                <VerificationStatusRow
                    verifiedCount={uiState.verifiedCount}
                    unverifiedCount={uiState.unverifiedCount}
                    onReviewClick={onNavigateToPlatforms}
                />
            )}
        </>
    );
}
