import React, { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, X, AlertCircle, ArrowUpRight, ShieldCheck } from "lucide-react";
import { PORTALS, DASHBOARD_PLATFORMS_ORDER, judgePortalInput } from "../../utils/portalParser";
import { getPortalIcon } from "../../utils/portalIcons";
import { useToast } from "../../context/ToastContext";
import { usePlatformSync, type UsePlatformSyncReturn } from "../../hooks/usePlatformSync";
import { editPlatformHandle, disconnectPlatform } from "../../utils/profileApi";
import { PlatformDifficultyGauge, type DifficultyBreakdown } from "./PlatformDifficultyGauge";
import { useAppDispatch, useAppSelector, fetchUserProfile } from "../../store";
import { invalidateConnectedPlatformCaches } from "../../utils/cacheManager";
import { useModalDismiss } from "../../hooks/useModalDismiss";
import { buildApiUrl } from "../../api/apiClient";
import { OwnershipStatusBadge } from "../../components/verification/OwnershipStatusBadge";
import { OwnershipVerificationModal } from "../../components/verification/OwnershipVerificationModal";
import { isPlatformVerificationSupported } from "../../utils/platformVerificationSupport";
import type { OwnershipStatus } from "../../types/platformVerification";
import { normalizePortalError, type NormalizedPortalError } from "../../LandingPages/Auth-Pages/portalErrorMapping";
import { debounceProfileLookup } from "../../utils/debounceProfileLookup";

export interface PortalProfileData {
    success: boolean;
    portal: string;
    username: string;
    name: string;
    avatar: string;
    stats: Array<{ label: string; value: string }>;
    profileUrl: string;
    verified: boolean;
    ownershipStatus?: OwnershipStatus;
    verificationMethod?: string | null;
    verifiedAt?: string | null;
    syncStatus?: "valid" | "broken" | "error" | "pending";
    lastSyncAt?: string;
    syncError?: string;
    difficulty?: DifficultyBreakdown;
}

export interface PlatformStatDisplay {
    count: string;
    label: string;
}

export function getPlatformProblemStats(
    profile?: PortalProfileData | null,
    portalId?: string
): PlatformStatDisplay {
    if (!profile) {
        return { count: "0", label: "solved" };
    }

    const stats = Array.isArray(profile.stats) ? profile.stats : [];

    // 1. Explicit 'solved' label or value containing 'solved'
    const solvedStat = stats.find(
        (s) => s.label?.toLowerCase() === "solved" || s.value?.toLowerCase().includes("solved")
    );
    if (solvedStat) {
        const numMatch = solvedStat.value.match(/([\d,]+)/);
        if (numMatch) {
            return { count: numMatch[1], label: "solved" };
        }
    }

    // 2. Look for 'problems' or 'tasks'
    const probStat = stats.find(
        (s) =>
            s.label?.toLowerCase().includes("problem") ||
            s.value?.toLowerCase().includes("problem") ||
            s.label?.toLowerCase().includes("task") ||
            s.value?.toLowerCase().includes("task")
    );
    if (probStat) {
        const numMatch = probStat.value.match(/([\d,]+)/);
        if (numMatch) {
            return { count: numMatch[1], label: "solved" };
        }
    }

    // 3. Submissions (e.g. CSES)
    const subStat = stats.find(
        (s) => s.label?.toLowerCase() === "submissions" || s.value?.toLowerCase().includes("submission")
    );
    if (subStat) {
        const numMatch = subStat.value.match(/([\d,]+)/);
        if (numMatch) {
            return { count: numMatch[1], label: "solved" };
        }
    }

    // 4. GitHub repositories
    if (portalId === "github") {
        const repoStat = stats.find(
            (s) => s.label?.toLowerCase() === "repos" || s.value?.toLowerCase().includes("repo")
        );
        if (repoStat) {
            const numMatch = repoStat.value.match(/([\d,]+)/);
            if (numMatch) {
                return { count: numMatch[1], label: "repos" };
            }
        }
    }

    // 5. Publishing platforms (Medium, Substack)
    if (portalId === "medium") {
        const storyStat = stats.find(
            (s) => s.label?.toLowerCase() === "stories" || s.value?.toLowerCase().includes("stor")
        );
        if (storyStat) {
            const numMatch = storyStat.value.match(/([\d,]+)/);
            if (numMatch) {
                return { count: numMatch[1], label: "stories" };
            }
        }
    }
    if (portalId === "substack") {
        const postStat = stats.find(
            (s) => s.label?.toLowerCase() === "posts" || s.value?.toLowerCase().includes("post")
        );
        if (postStat) {
            const numMatch = postStat.value.match(/([\d,]+)/);
            if (numMatch) {
                return { count: numMatch[1], label: "posts" };
            }
        }
    }

    // 6. Any other numeric stat
    const numericStat = stats.find((s) => /[\d,]+/.test(s.value));
    if (numericStat) {
        const numMatch = numericStat.value.match(/([\d,]+)/);
        if (numMatch) {
            const isCp =
                portalId &&
                [
                    "leetcode",
                    "geeksforgeeks",
                    "codeforces",
                    "codechef",
                    "hackerrank",
                    "atcoder",
                    "code360",
                    "interviewbit",
                    "topcoder",
                    "hackerearth",
                    "cses",
                    "spoj",
                ].includes(portalId.toLowerCase());

            if (numericStat.label?.toLowerCase().includes("rating")) {
                return { count: numMatch[1], label: "rating" };
            }
            return { count: numMatch[1], label: isCp ? "solved" : numericStat.label || "solved" };
        }
    }

    // Fallback default for connected platforms
    if (portalId === "github") return { count: "0", label: "repos" };
    if (portalId === "medium") return { count: "0", label: "stories" };
    if (portalId === "substack") return { count: "0", label: "posts" };
    return { count: "0", label: "solved" };
}

export interface PlatformProblemMeta {
    totalQuestions: number;
    easyTotal: number;
    mediumTotal: number;
    hardTotal: number;
    hasDifficulty: boolean;
}

export const PLATFORM_PROBLEM_TOTALS: Record<string, PlatformProblemMeta> = {
    leetcode: {
        totalQuestions: 4082,
        easyTotal: 971,
        mediumTotal: 2128,
        hardTotal: 983,
        hasDifficulty: true,
    },
    codeforces: {
        totalQuestions: 9500,
        easyTotal: 3000,
        mediumTotal: 4500,
        hardTotal: 2000,
        hasDifficulty: true,
    },
    geeksforgeeks: {
        totalQuestions: 3400,
        easyTotal: 1500,
        mediumTotal: 1350,
        hardTotal: 550,
        hasDifficulty: true,
    },
    codechef: {
        totalQuestions: 4800,
        easyTotal: 2200,
        mediumTotal: 1800,
        hardTotal: 800,
        hasDifficulty: true,
    },
    hackerrank: {
        totalQuestions: 1850,
        easyTotal: 950,
        mediumTotal: 650,
        hardTotal: 250,
        hasDifficulty: true,
    },
    atcoder: {
        totalQuestions: 3800,
        easyTotal: 1600,
        mediumTotal: 1500,
        hardTotal: 700,
        hasDifficulty: true,
    },
    cses: {
        totalQuestions: 300,
        easyTotal: 100,
        mediumTotal: 120,
        hardTotal: 80,
        hasDifficulty: true,
    },
    interviewbit: {
        totalQuestions: 650,
        easyTotal: 250,
        mediumTotal: 300,
        hardTotal: 100,
        hasDifficulty: true,
    },
    code360: {
        totalQuestions: 2500,
        easyTotal: 1100,
        mediumTotal: 1000,
        hardTotal: 400,
        hasDifficulty: true,
    },
    spoj: {
        totalQuestions: 6200,
        easyTotal: 2200,
        mediumTotal: 2600,
        hardTotal: 1400,
        hasDifficulty: true,
    },
    hackerearth: {
        totalQuestions: 2200,
        easyTotal: 1000,
        mediumTotal: 850,
        hardTotal: 350,
        hasDifficulty: true,
    },
    topcoder: {
        totalQuestions: 3500,
        easyTotal: 1200,
        mediumTotal: 1500,
        hardTotal: 800,
        hasDifficulty: true,
    },
    github: {
        totalQuestions: 0,
        easyTotal: 0,
        mediumTotal: 0,
        hardTotal: 0,
        hasDifficulty: false,
    },
    medium: {
        totalQuestions: 0,
        easyTotal: 0,
        mediumTotal: 0,
        hardTotal: 0,
        hasDifficulty: false,
    },
    substack: {
        totalQuestions: 0,
        easyTotal: 0,
        mediumTotal: 0,
        hardTotal: 0,
        hasDifficulty: false,
    },
};

export function getPlatformMeta(portalId?: string): PlatformProblemMeta {
    const key = (portalId || "").toLowerCase();
    if (PLATFORM_PROBLEM_TOTALS[key]) {
        return PLATFORM_PROBLEM_TOTALS[key];
    }
    return {
        totalQuestions: 2000,
        easyTotal: 900,
        mediumTotal: 800,
        hardTotal: 300,
        hasDifficulty: true,
    };
}

export function getPlatformDifficulty(
    profile?: PortalProfileData | null,
    portalId?: string
): DifficultyBreakdown {
    const meta = getPlatformMeta(portalId);

    // 1. If backend already provided difficulty object:
    if (profile?.difficulty && typeof profile.difficulty.total === "number") {
        return {
            easy: profile.difficulty.easy ?? 0,
            medium: profile.difficulty.medium ?? 0,
            hard: profile.difficulty.hard ?? 0,
            total: profile.difficulty.total,
            easyTotal: profile.difficulty.easyTotal ?? meta.easyTotal,
            mediumTotal: profile.difficulty.mediumTotal ?? meta.mediumTotal,
            hardTotal: profile.difficulty.hardTotal ?? meta.hardTotal,
            totalQuestions: profile.difficulty.totalQuestions ?? meta.totalQuestions,
            attempting: profile.difficulty.attempting ?? (profile.difficulty.total > 0 ? 1 : 0),
        };
    }

    // 2. Check stats array for easy, medium, hard
    const stats = Array.isArray(profile?.stats) ? profile.stats : [];
    let easyFound: number | null = null;
    let mediumFound: number | null = null;
    let hardFound: number | null = null;

    for (const s of stats) {
        const lbl = s.label?.toLowerCase() || "";
        const val = s.value?.toLowerCase() || "";
        if (lbl === "easy" || val.includes("easy")) {
            const m = s.value.match(/([\d,]+)/);
            if (m) easyFound = parseInt(m[1].replace(/,/g, ""), 10);
        }
        if (lbl === "medium" || lbl === "med" || val.includes("medium")) {
            const m = s.value.match(/([\d,]+)/);
            if (m) mediumFound = parseInt(m[1].replace(/,/g, ""), 10);
        }
        if (lbl === "hard" || val.includes("hard")) {
            const m = s.value.match(/([\d,]+)/);
            if (m) hardFound = parseInt(m[1].replace(/,/g, ""), 10);
        }
    }

    if (easyFound !== null && mediumFound !== null && hardFound !== null) {
        const total = easyFound + mediumFound + hardFound;
        return {
            easy: easyFound,
            medium: mediumFound,
            hard: hardFound,
            total,
            easyTotal: meta.easyTotal,
            mediumTotal: meta.mediumTotal,
            hardTotal: meta.hardTotal,
            totalQuestions: meta.totalQuestions,
            attempting: total > 0 ? 1 : 0,
        };
    }

    // 3. Fallback extraction based on total solved:
    const statDisplay = getPlatformProblemStats(profile, portalId);
    const total = parseInt(statDisplay.count.replace(/,/g, ""), 10) || 0;

    return {
        easy: easyFound ?? 0,
        medium: mediumFound ?? 0,
        hard: hardFound ?? 0,
        total,
        easyTotal: meta.easyTotal,
        mediumTotal: meta.mediumTotal,
        hardTotal: meta.hardTotal,
        totalQuestions: meta.totalQuestions,
        attempting: 0,
    };
}

interface ConnectedPlatformsSectionProps {
    connectedPortals: Record<string, PortalProfileData>;
    onPortalsChange?: (updated: Record<string, PortalProfileData>) => void;
    syncState?: UsePlatformSyncReturn;
    connectionOnly?: boolean;
    onConnectionClose?: () => void;
}

export const ConnectedPlatformsSection: React.FC<ConnectedPlatformsSectionProps> = ({
    connectedPortals,
    onPortalsChange,
    syncState,
    connectionOnly = false,
    onConnectionClose,
}) => {
    const toast = useToast();
    const dispatch = useAppDispatch();
    const user = useAppSelector((state) => state.user.user);
    const internalSync = usePlatformSync(!connectionOnly);
    const activeSync = syncState || internalSync;

    // Local reactive mirror of connected portals
    const [portalsState, setPortalsState] = useState<Record<string, PortalProfileData>>(connectedPortals);

    // Sync with parent props
    useEffect(() => {
        setPortalsState(connectedPortals);
    }, [connectedPortals]);

    // Management toolbar toggle and filters
    const [isManageOpen, setIsManageOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [filterCategory, setFilterCategory] = useState<"all" | "connected" | "broken" | "unconnected">("all");

    // Modal state for Connecting / Updating an account
    const [connectingPortalId, setConnectingPortalId] = useState<string | null>(connectionOnly ? "github" : null);
    const [inputValue, setInputValue] = useState("");
    const [isVerifying, setIsVerifying] = useState(false);
    const [connectError, setConnectError] = useState<NormalizedPortalError | null>(null);
    const [verifiedProfile, setVerifiedProfile] = useState<PortalProfileData | null>(null);
    const [isSavingConnect, setIsSavingConnect] = useState(false);

    // Modal state for Viewing/Managing a connected account
    const [viewingPortalId, setViewingPortalId] = useState<string | null>(null);
    const [isSingleVerifying, setIsSingleVerifying] = useState(false);
    const [verificationModalState, setVerificationModalState] = useState<{
        isOpen: boolean;
        portalId: string;
        username: string;
    } | null>(null);

    const { handleBackdropClick: handleConnectBackdropClick } = useModalDismiss({
        isOpen: Boolean(connectingPortalId),
        onClose: () => {
            if (!isSavingConnect) { setConnectingPortalId(null); onConnectionClose?.(); }
        },
        disableEscape: isSavingConnect,
        disableBackdrop: isSavingConnect,
    });

    const { handleBackdropClick: handleViewingBackdropClick } = useModalDismiss({
        isOpen: Boolean(viewingPortalId),
        onClose: () => setViewingPortalId(null),
    });

    // Counts
    const connectedCount = useMemo(() => {
        return DASHBOARD_PLATFORMS_ORDER.filter((id) => !!portalsState[id]).length;
    }, [portalsState]);

    const brokenCount = useMemo(() => {
        return DASHBOARD_PLATFORMS_ORDER.filter((id) => {
            const prof = portalsState[id];
            return prof && prof.syncStatus === "broken";
        }).length;
    }, [portalsState]);

    // Save portals helper
    const persistPortals = (next: Record<string, PortalProfileData>, alreadySaved = false) => {
        setPortalsState(next);
        try {
            localStorage.setItem("orbix_connected_portals", JSON.stringify(next));

            // Also synchronize orbix_portals format for backwards compatibility
            const rawPortals: Record<string, { raw: string; username: string; url: string }> = {};
            for (const [id, prof] of Object.entries(next)) {
                rawPortals[id] = {
                    raw: prof.username,
                    username: prof.username,
                    url: prof.profileUrl,
                };
            }
            localStorage.setItem("orbix_portals", JSON.stringify(rawPortals));

            // Broadcast to other components (Sidebar, etc.)
            window.dispatchEvent(new Event("orbix_portals_updated"));
            window.dispatchEvent(new Event("storage"));
            invalidateConnectedPlatformCaches(dispatch, user?.username);

            // Authoritative server persistence to PostgreSQL and Redis
            const token = localStorage.getItem("orbix_token") || localStorage.getItem("token") || "";
            const headers: Record<string, string> = { "Content-Type": "application/json" };
            if (token) headers["Authorization"] = `Bearer ${token}`;

            const savePayload = {
                connectedProfiles: next,
                syncMode: "exact",
                username: user?.username,
            };

            const saveUrl = buildApiUrl("/api/portals/save");
            if (!alreadySaved) fetch(saveUrl, {
                method: "POST",
                headers,
                credentials: "include",
                body: JSON.stringify(savePayload),
            }).catch(() => {});
        } catch (e) {
            console.error("Failed to persist connected portals:", e);
        }

        onPortalsChange?.(next);
    };

    // Filtered platform list
    const displayedPlatforms = useMemo(() => {
        return DASHBOARD_PLATFORMS_ORDER.filter((id) => {
            const config = PORTALS[id];
            if (!config) return false;

            const profile = portalsState[id];
            const isConnected = !!profile;
            const isBroken = isConnected && (profile.verified === false || profile.syncStatus === "broken");

            // Filter tab
            if (filterCategory === "connected" && !isConnected) return false;
            if (filterCategory === "unconnected" && isConnected) return false;
            if (filterCategory === "broken" && !isBroken) return false;

            // Search query
            if (searchQuery.trim()) {
                const query = searchQuery.toLowerCase();
                const nameMatches = config.name.toLowerCase().includes(query);
                const handleMatches = profile?.username.toLowerCase().includes(query);
                if (!nameMatches && !handleMatches) return false;
            }

            return true;
        });
    }, [portalsState, filterCategory, searchQuery]);

    // Debounced live verification in Connect modal
    useEffect(() => {
        if (!connectingPortalId) {
            setVerifiedProfile(null);
            setConnectError(null);
            setIsVerifying(false);
            return;
        }

        const trimmed = inputValue.trim();
        if (!trimmed) {
            setVerifiedProfile(null);
            setConnectError(null);
            setIsVerifying(false);
            return;
        }

        const config = PORTALS[connectingPortalId];
        if (!config) return;

        const judgment = judgePortalInput(connectingPortalId, trimmed);
        if (!judgment.isValid || !judgment.username) {
            setVerifiedProfile(null);
            setConnectError({
                category: "UNKNOWN_ERROR",
                badgeLabel: "Invalid Handle",
                message: judgment.message || "Invalid handle format",
            });
            setIsVerifying(false);
            return;
        }

        const username = judgment.username;
        const portalId = connectingPortalId;

        setIsVerifying(true);
        setConnectError(null);

        return debounceProfileLookup(async signal => {
            const endpoint = buildApiUrl(`/api/portals/fetch?portal=${encodeURIComponent(portalId)}&username=${encodeURIComponent(username)}`);
            let data: PortalProfileData | null = null;
            let normalizedError: NormalizedPortalError | null = null;

            try {
                const res = await fetch(endpoint, { signal });
                if (res.ok) {
                    const json = await res.json();
                    if (json && json.success) {
                        data = json;
                    }
                } else {
                    const errJson = await res.json().catch(() => ({}));
                    normalizedError = normalizePortalError(res.status, errJson, config.name);
                }
            } catch (err: any) {
                if (err?.name === "AbortError") return;
                normalizedError = normalizePortalError(0, { message: err?.message }, config.name);
            }

            if (signal.aborted) return;

            setIsVerifying(false);
            if (data && data.success) {
                setVerifiedProfile(data);
                setConnectError(null);
            } else {
                setVerifiedProfile(null);
                setConnectError(normalizedError || normalizePortalError(404, null, config.name));
            }
        });
    }, [connectingPortalId, inputValue]);

    // Handle Opening Connect Modal
    const handleOpenConnect = (portalId: string, defaultUsername?: string) => {
        setConnectingPortalId(portalId);
        setInputValue(defaultUsername || "");
        setConnectError(null);
        setVerifiedProfile(null);
        setIsVerifying(false);
    };

    // Handle Confirm Connect or Update with Verified Data
    const handleConfirmVerifiedConnect = async (profileToConnect?: PortalProfileData) => {
        const profile = profileToConnect || verifiedProfile;
        if (!connectingPortalId || !profile || isSavingConnect) return;
        setIsSavingConnect(true);

        const config = PORTALS[connectingPortalId];

        try {
            await editPlatformHandle(connectingPortalId, profile.username);
        } catch {
            setIsSavingConnect(false);
            toast.error("Could not connect the account. Please try again.");
            return;
        }

        const existingAccount = portalsState[connectingPortalId];
        const isSameHandle = existingAccount && existingAccount.username?.toLowerCase() === profile.username.toLowerCase();
        const existingVerified = Boolean(isSameHandle && existingAccount.verified);
        const existingOwnershipStatus = isSameHandle && existingAccount.ownershipStatus
            ? existingAccount.ownershipStatus
            : (existingVerified ? "VERIFIED" : "CONNECTED_UNVERIFIED");

        const next = {
            ...portalsState,
            [connectingPortalId]: {
                ...profile,
                verified: existingVerified,
                ownershipStatus: existingOwnershipStatus,
                syncStatus: "valid" as const,
                lastSyncAt: new Date().toISOString(),
                syncError: undefined,
            },
        };

        persistPortals(next, true);
        setIsSavingConnect(false);
        setIsVerifying(false);
        setConnectingPortalId(null);
        setVerifiedProfile(null);
        setInputValue("");
        toast.success(`Successfully connected ${config?.name || connectingPortalId} account (@${profile.username})!`, {
            title: "Platform Linked",
        });
        onConnectionClose?.();
    };

    // Handle Disconnecting
    const handleDisconnect = async (portalId: string) => {
        const config = PORTALS[portalId];
        try { await disconnectPlatform(portalId); } catch { toast.error("Could not disconnect the account. Please try again."); return; }
        const next = { ...portalsState };
        delete next[portalId];
        persistPortals(next, true);
        setViewingPortalId(null);
        toast.info(`Disconnected ${config?.name || portalId} account.`, {
            title: "Platform Unlinked",
        });
    };

    // Handle single platform reverification
    const handleSingleReverify = async (portalId: string) => {
        const profile = portalsState[portalId];
        const config = PORTALS[portalId];
        if (!profile || !config) return;

        setIsSingleVerifying(true);
        const endpoint = buildApiUrl(`/api/portals/fetch?portal=${encodeURIComponent(portalId)}&username=${encodeURIComponent(profile.username)}`);

        let fetched: PortalProfileData | null = null;
        let is404 = false;

        try {
            const res = await fetch(endpoint);
            if (res.ok) {
                const json = await res.json();
                if (json && json.success) {
                    fetched = json;
                }
            } else if (res.status === 404) {
                is404 = true;
            }
        } catch {
            // ignore
        }

        const now = new Date().toISOString();

        if (fetched && fetched.success) {
            const next = {
                ...portalsState,
                [portalId]: {
                    ...portalsState[portalId],
                    ...fetched,
                    verified: portalsState[portalId].verified,
                    ownershipStatus: portalsState[portalId].ownershipStatus,
                    syncStatus: "valid" as const,
                    lastSyncAt: now,
                    syncError: undefined,
                },
            };
            persistPortals(next);
            toast.success(`@${profile.username} profile is active and reachable on ${config.name}!`, {
                title: "Sync Healthy",
            });
        } else if (is404) {
            const next = {
                ...portalsState,
                [portalId]: {
                    ...portalsState[portalId],
                    syncStatus: "broken" as const,
                    lastSyncAt: now,
                    syncError: `Account '@${profile.username}' no longer exists on ${config.name}.`,
                },
            };
            persistPortals(next);
            toast.warning(`Account '@${profile.username}' was not found on ${config.name}.`, {
                title: "Connection Broken",
            });
        } else {
            toast.info(`Could not reach ${config.name} API right now. Please try again later.`, {
                title: "Sync Unreachable",
            });
        }

        setIsSingleVerifying(false);
    };

    const activeConnectingConfig = connectingPortalId ? PORTALS[connectingPortalId] : null;
    const activeViewingProfile = viewingPortalId ? portalsState[viewingPortalId] : null;
    const activeViewingConfig = viewingPortalId ? PORTALS[viewingPortalId] : null;

    return (
        <section className={connectionOnly ? "" : "rounded-2xl bg-white border-2 border-black p-4 sm:p-6 shadow-[4px_4px_0px_#000] space-y-4 sm:space-y-5 transition-all"}>
            {!connectionOnly && <>
            {/* Header: Title, Counter, and Manage Trigger */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b-2 border-black/10">
                {/* Left: Icon and Title */}
                <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center text-black shadow-[2px_2px_0px_#000]">
                        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <path d="M12 2L2 7l10 5 10-5-10-5z" strokeLinecap="round" strokeLinejoin="round" />
                            <path d="M2 12l10 5 10-5" strokeLinecap="round" strokeLinejoin="round" />
                            <path d="M2 17l10 5 10-5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h3 className="text-sm sm:text-base font-semibold text-neutral-900 tracking-tight leading-tight">
                                Platforms
                            </h3>
                            {activeSync.isSyncing && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-bold text-blue-700 animate-pulse">
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-ping" />
                                    <span>Syncing...</span>
                                </span>
                            )}
                        </div>
                        <p className="text-[11px] text-neutral-500 font-medium">
                            Connect your developer and competitive programming profiles.
                        </p>
                    </div>
                </div>

                {/* Right: Counters, Background Sync Trigger and Manage Button */}
                <div className="flex items-center gap-2 sm:gap-2.5 self-end sm:self-auto">
                    {/* Broken Warning Pill if any */}
                    {brokenCount > 0 && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 shadow-2xs animate-pulse">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                            <span className="text-xs font-bold text-rose-700">
                                {brokenCount} broken
                            </span>
                        </div>
                    )}

                    {/* Connected Pill */}
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/[0.04] border border-black/10">
                        <span className="w-1.5 h-1.5 rounded-full bg-neutral-900" />
                        <span className="text-xs font-bold text-neutral-800">
                            {connectedCount} of 16 connected
                        </span>
                    </div>

                    <span className="text-neutral-300 select-none">·</span>

                    {/* Manual Re-sync Button */}
                    <button
                        type="button"
                        onClick={() => activeSync.resyncAll({ silent: false, force: true })}
                        disabled={activeSync.isSyncing}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-200/90 text-xs font-bold text-neutral-700 hover:text-neutral-950 transition-all cursor-pointer disabled:opacity-60 shadow-2xs active:scale-95"
                        title="Re-verify all platform usernames and sync live stats"
                    >
                        <svg
                            className={`w-3 h-3 ${activeSync.isSyncing ? "animate-spin text-neutral-900" : "text-neutral-500"}`}
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                        >
                            <polyline points="23 4 23 10 17 10" />
                            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                        </svg>
                        <span>{activeSync.isSyncing ? "Checking..." : "Re-sync"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsManageOpen((prev) => !prev)}
                        className={`text-xs font-bold transition-all px-2.5 py-1 rounded-lg cursor-pointer ${
                            isManageOpen
                                ? "bg-neutral-900 text-white shadow-xs"
                                : "text-neutral-700 hover:text-neutral-950 hover:bg-neutral-100"
                        }`}
                        title="Toggle manage toolbar"
                    >
                        Manage
                    </button>
                </div>
            </div>

            {/* Collapsible Manage & Filter Bar */}
            {isManageOpen && (
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200/80 flex flex-col sm:flex-row items-center justify-between gap-3 animate-fadeIn">
                    {/* Category Filter Pills */}
                    <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
                        <button
                            type="button"
                            onClick={() => setFilterCategory("all")}
                            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                                filterCategory === "all"
                                    ? "bg-neutral-900 text-white shadow-xs"
                                    : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200"
                            }`}
                        >
                            All (16)
                        </button>
                        <button
                            type="button"
                            onClick={() => setFilterCategory("connected")}
                            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                                filterCategory === "connected"
                                    ? "bg-emerald-600 text-white shadow-xs"
                                    : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200"
                            }`}
                        >
                            Connected ({connectedCount})
                        </button>
                        {brokenCount > 0 && (
                            <button
                                type="button"
                                onClick={() => setFilterCategory("broken")}
                                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                                    filterCategory === "broken"
                                        ? "bg-rose-600 text-white shadow-xs"
                                        : "bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                                }`}
                            >
                                Broken ({brokenCount})
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setFilterCategory("unconnected")}
                            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                                filterCategory === "unconnected"
                                    ? "bg-neutral-900 text-white shadow-xs"
                                    : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200"
                            }`}
                        >
                            Not Connected ({16 - connectedCount})
                        </button>
                    </div>

                    {/* Search Field & Bucket Link */}
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                        <div className="relative flex-1 sm:w-48">
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search platform..."
                                className="w-full pl-8 pr-3 py-1 rounded-lg bg-white border border-neutral-200 text-xs font-medium text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900"
                            />
                            <svg
                                className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth="2"
                            >
                                <circle cx="11" cy="11" r="8" />
                                <line x1="21" y1="21" x2="16.65" y2="16.65" />
                            </svg>
                        </div>

                        <Link
                            to="/onboarding"
                            className="px-3 py-1 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-200 text-xs font-bold text-neutral-700 hover:text-neutral-950 transition-colors whitespace-nowrap shadow-2xs"
                        >
                            Bucket Page →
                        </Link>
                    </div>
                </div>
            )}

            {/* 16-Platform Grid (4 columns on Desktop) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
                {displayedPlatforms.map((portalId) => {
                    const config = PORTALS[portalId];
                    if (!config) return null;

                    const profile = portalsState[portalId];
                    const isConnected = !!profile;
                    const isBroken = isConnected && (profile.verified === false || profile.syncStatus === "broken");

                    return (
                        <div
                            key={portalId}
                            onClick={() => {
                                if (isConnected && !isBroken) {
                                    setViewingPortalId(portalId);
                                }
                            }}
                            className={`group relative rounded-xl border p-3 sm:p-3.5 flex items-center justify-between gap-3 transition-all duration-200 ${
                                isBroken
                                    ? "bg-rose-50/50 border-rose-300 hover:border-rose-400 shadow-2xs"
                                    : isConnected
                                    ? "bg-white border-neutral-200/90 hover:border-neutral-300 shadow-2xs hover:shadow-xs cursor-pointer"
                                    : "bg-neutral-50/70 hover:bg-white border-neutral-200/80 hover:border-neutral-300 hover:shadow-2xs"
                            }`}
                        >
                            {/* Left: Icon and Details */}
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                {/* Platform Icon Box */}
                                <div className="w-10 h-10 rounded-xl bg-white border border-neutral-200/90 shadow-2xs flex items-center justify-center p-2 flex-shrink-0 group-hover:scale-105 transition-transform">
                                    {getPortalIcon(portalId, "w-5 h-5")}
                                </div>

                                {/* Names and Connected Status */}
                                <div className="min-w-0 flex-1">
                                    <h4 className="text-xs sm:text-sm font-bold text-neutral-900 tracking-tight leading-tight truncate">
                                        {config.name}
                                    </h4>

                                    {isBroken ? (
                                        <div className="flex items-center gap-1.5 mt-0.5">
                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 flex-shrink-0 animate-pulse" />
                                            <span
                                                className="text-[11px] font-bold text-rose-600 truncate"
                                                title={profile.syncError || "Account handle no longer exists"}
                                            >
                                                Handle broken
                                            </span>
                                        </div>
                                    ) : isConnected ? (
                                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
                                            <span
                                                className="text-[11px] font-semibold text-emerald-700 font-mono truncate"
                                                title={`@${profile.username}`}
                                            >
                                                @{profile.username}
                                            </span>
                                            <OwnershipStatusBadge
                                                status={profile.ownershipStatus || (profile.verified ? "VERIFIED" : "CONNECTED_UNVERIFIED")}
                                                isSupported={isPlatformVerificationSupported(portalId)}
                                                size="xs"
                                                showLabel={false}
                                                showBox={false}
                                            />
                                        </div>
                                    ) : (
                                        <p className="text-[11px] text-neutral-400 font-medium leading-none mt-1">
                                            Not connected
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* Right: Interactive Action Button / Solved Count */}
                            <div className="flex-shrink-0">
                                {isBroken ? (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleOpenConnect(portalId, profile.username);
                                        }}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95"
                                        title="Account handle no longer exists. Click to reconnect with valid username."
                                    >
                                        <span>Fix Link</span>
                                        <AlertTriangle className="w-3 h-3 text-white stroke-[2.5]" />
                                    </button>
                                ) : isConnected ? (
                                    (() => {
                                        const stat = getPlatformProblemStats(profile, portalId);
                                        return (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setViewingPortalId(portalId);
                                                }}
                                                className="flex flex-col items-end justify-center px-2 py-0.5 rounded-lg hover:bg-neutral-100/90 transition-all text-right cursor-pointer group/stat flex-shrink-0"
                                                title={`Connected (@${profile.username}) · ${stat.count} ${stat.label} · Click to view details`}
                                            >
                                                <span className="text-sm sm:text-base font-black text-neutral-900 leading-tight group-hover/stat:text-black">
                                                    {stat.count}
                                                </span>
                                                <span className="text-[11px] font-medium text-neutral-500 leading-none mt-0.5 lowercase group-hover/stat:text-neutral-700">
                                                    {stat.label}
                                                </span>
                                            </button>
                                        );
                                    })()
                                ) : (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleOpenConnect(portalId);
                                        }}
                                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-white hover:bg-neutral-900 text-neutral-800 hover:text-white border border-neutral-300 hover:border-neutral-900 text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95"
                                        title={`Connect ${config.name}`}
                                    >
                                        <span>+ Connect</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Empty filter message */}
            {displayedPlatforms.length === 0 && (
                <div className="p-8 text-center rounded-xl bg-neutral-50 border border-neutral-200/80 text-neutral-500 text-xs font-medium space-y-2">
                    <p>No platforms match your filter criteria.</p>
                    <button
                        type="button"
                        onClick={() => {
                            setFilterCategory("all");
                            setSearchQuery("");
                        }}
                        className="px-3 py-1 rounded-full bg-neutral-900 text-white font-bold text-xs"
                    >
                        Reset Filters
                    </button>
                </div>
            )}

            </>}
            {/* MODAL 1: Connect or Update Platform Procedural Modal */}
            {connectingPortalId && activeConnectingConfig && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fadeIn"
                    onClick={handleConnectBackdropClick}
                >
                    <div
                        role="dialog" aria-modal="true" aria-label="Connect platform"
                        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-white rounded-2xl border border-neutral-200 shadow-2xl p-5 sm:p-6 space-y-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Modal Header */}
                        <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-center p-2 shadow-2xs">
                                    {getPortalIcon(connectingPortalId, "w-6 h-6")}
                                </div>
                                <div>
                                    <h4 className="text-base font-semibold text-neutral-900 leading-tight">
                                        {portalsState[connectingPortalId] ? "Update" : "Connect"} {activeConnectingConfig.name}
                                    </h4>
                                    <p className="text-xs text-neutral-500">
                                        Verify your account handle on {activeConnectingConfig.name}.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={isSavingConnect}
                                aria-label="Close connection dialog"
                                onClick={() => { setConnectingPortalId(null); onConnectionClose?.(); }}
                                className="w-8 h-8 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-700 flex items-center justify-center transition-colors cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Input & Verification Section */}
                        <div className="space-y-3.5 pt-1">
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <label className="text-xs font-bold text-neutral-700 block">
                                        Username or Profile URL
                                    </label>
                                    {/* Real-time input detection badge */}
                                    {(() => {
                                        if (!inputValue.trim()) return null;
                                        const judgment = judgePortalInput(connectingPortalId, inputValue);
                                        if (judgment.badgeVariant === "username") {
                                            return (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                                                    <Check className="w-3 h-3 text-emerald-600 stroke-[2.5]" />
                                                    <span>Username detected</span>
                                                </span>
                                            );
                                        }
                                        if (judgment.badgeVariant === "link") {
                                            return (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 bg-sky-50 px-2.5 py-0.5 rounded-full border border-sky-200">
                                                    <Check className="w-3 h-3 text-sky-600 stroke-[2.5]" />
                                                    <span>Full Link detected</span>
                                                </span>
                                            );
                                        }
                                        if (judgment.badgeVariant === "error") {
                                            return (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700 bg-neutral-100 px-2.5 py-0.5 rounded-full border border-neutral-300">
                                                    <AlertCircle className="w-3 h-3 text-amber-600 stroke-[2.5]" />
                                                    <span>{judgment.badgeLabel}</span>
                                                </span>
                                            );
                                        }
                                        return null;
                                    })()}
                                </div>

                                <div className="relative">
                                    <input
                                        type="text"
                                        autoFocus
                                        disabled={isSavingConnect}
                                        value={inputValue}
                                        onChange={(e) => {
                                            setInputValue(e.target.value);
                                            setConnectError(null);
                                        }}
                                        placeholder={activeConnectingConfig.placeholder}
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 border border-neutral-200 text-xs sm:text-sm font-medium text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:bg-white focus:border-neutral-900 transition-all pr-8"
                                    />
                                    {inputValue && (
                                        <button
                                            type="button"
                                            onClick={() => setInputValue("")}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 text-xs p-1 cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>

                                <p className="text-[11px] text-neutral-400 leading-relaxed">
                                    Tip: You can paste your full profile link (e.g.{" "}
                                    <span className="font-mono text-neutral-600">
                                        {activeConnectingConfig.buildUrl("johndoe")}
                                    </span>
                                    ) or just enter your handle.
                                </p>
                            </div>

                            {/* Verification In-Progress Skeleton */}
                            {isVerifying && (
                                <div className="rounded-2xl border border-neutral-200 bg-neutral-50/80 p-3.5 animate-pulse flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <div className="w-11 h-11 rounded-full bg-neutral-200" />
                                        <div className="space-y-1.5">
                                            <div className="w-28 h-3 bg-neutral-200 rounded" />
                                            <div className="w-16 h-2.5 bg-neutral-200 rounded" />
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 text-xs text-neutral-500 font-semibold">
                                        <span className="w-3.5 h-3.5 border-2 border-neutral-400 border-t-neutral-800 rounded-full animate-spin" />
                                        <span>Verifying account on {activeConnectingConfig.name}...</span>
                                    </div>
                                </div>
                            )}

                            {/* Error Banner when Account Not Found or Platform Issue — Connect button is completely hidden! */}
                            {connectError && !isVerifying && (
                                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200/90 text-xs font-semibold text-rose-700 flex items-start gap-2.5 animate-fadeIn">
                                    <AlertTriangle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                                    <div className="flex-1">
                                        <p>{connectError.message}</p>
                                        <p className="text-[11px] font-normal text-rose-600/80 mt-0.5">
                                            {connectError.category === "ACCOUNT_NOT_FOUND"
                                                ? `Make sure the username exists publicly on ${activeConnectingConfig.name}.`
                                                : `You can retry or check your account directly on ${activeConnectingConfig.name}.`}
                                        </p>
                                    </div>
                                </div>
                            )}

                            {/* Interactive Verified Preview Card — Appears ONLY when verified! */}
                            {verifiedProfile && !isVerifying && (
                                <div className="rounded-2xl border border-black/10 bg-black/[0.03] p-4 text-neutral-900 shadow-sm animate-fadeIn">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                                        {/* Left: Avatar with Brand ring & Portal badge + User info + Stats */}
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="relative flex-shrink-0">
                                                <img
                                                    src={verifiedProfile.avatar}
                                                    alt={verifiedProfile.name}
                                                    referrerPolicy="no-referrer"
                                                    className="h-12 w-12 rounded-full object-cover border-2 p-0.5 bg-white shadow-md"
                                                    style={{ borderColor: activeConnectingConfig.brandColor }}
                                                    onError={(e) => {
                                                        (e.target as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${encodeURIComponent(
                                                            verifiedProfile.name || verifiedProfile.username
                                                        )}&background=${(activeConnectingConfig.brandColor || "#000").replace("#", "")}&color=fff&size=128&bold=true`;
                                                    }}
                                                />
                                                <div className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-white p-0.5 shadow-md">
                                                    {getPortalIcon(connectingPortalId, "h-3.5 w-3.5")}
                                                </div>
                                            </div>

                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <h4 className="truncate text-sm sm:text-base font-bold text-neutral-900 tracking-tight">
                                                        {verifiedProfile.name}
                                                    </h4>
                                                    <span className="text-xs font-mono text-neutral-500 truncate">
                                                        @{verifiedProfile.username}
                                                    </span>
                                                </div>

                                                {/* Stats tags row */}
                                                {verifiedProfile.stats && verifiedProfile.stats.length > 0 && (
                                                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                                        {verifiedProfile.stats.map((st, idx) => (
                                                            <span
                                                                key={idx}
                                                                className="inline-flex items-center rounded-md bg-white px-2 py-0.5 text-[10px] sm:text-xs font-medium text-neutral-700 border border-black/10 shadow-2xs"
                                                            >
                                                                {st.value}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* Right: Confirmation prompt + Yes, connect button */}
                                        <div className="flex items-center justify-end gap-2.5 flex-shrink-0 pt-2 sm:pt-0 border-t border-black/10 sm:border-t-0">
                                            <span className="text-xs font-medium text-neutral-500 hidden sm:inline-block">
                                                Is this you?
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => handleConfirmVerifiedConnect(verifiedProfile)}
                                                disabled={isSavingConnect}
                                                className="flex items-center gap-1.5 rounded-full px-4 sm:px-5 py-2 text-xs sm:text-sm font-bold text-white bg-black hover:bg-neutral-800 shadow-md transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                                            >
                                                {isSavingConnect ? (
                                                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                ) : (
                                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                                                        <polyline points="20 6 9 17 4 12" />
                                                    </svg>
                                                )}
                                                <span>{isSavingConnect ? "Connecting..." : "Yes, connect"}</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Modal Footer Actions */}
                        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-neutral-100">
                            <button
                                type="button"
                                disabled={isSavingConnect}
                                onClick={() => setConnectingPortalId(null)}
                                className="px-4 py-2 rounded-xl text-xs font-semibold text-neutral-600 hover:bg-neutral-100 transition-colors cursor-pointer"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL 2: View & Manage Connected Account Details */}
            {viewingPortalId && activeViewingProfile && activeViewingConfig && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-fadeIn"
                    onClick={handleViewingBackdropClick}
                >
                    <div
                        className="w-full max-w-lg bg-white rounded-2xl border border-neutral-200 shadow-2xl p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto scrollbar-none"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-center p-2 shadow-2xs">
                                    {getPortalIcon(viewingPortalId, "w-6 h-6")}
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h4 className="text-base font-semibold text-neutral-900">
                                            {activeViewingConfig.name}
                                        </h4>
                                        {activeViewingProfile.verified === false || activeViewingProfile.syncStatus === "broken" ? (
                                            <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-[10px] font-bold text-rose-700">
                                                Broken
                                            </span>
                                        ) : (
                                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                                                Active
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs font-mono text-neutral-500 mt-0.5">
                                        @{activeViewingProfile.username}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setViewingPortalId(null)}
                                className="w-8 h-8 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-700 flex items-center justify-center transition-colors cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Health Status Callout */}
                        {activeViewingProfile.verified === false || activeViewingProfile.syncStatus === "broken" ? (
                            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                                <div className="flex items-center gap-1.5 text-rose-700 font-bold text-xs">
                                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                                    <span>Connection Broken</span>
                                </div>
                                <p className="text-xs text-rose-600 leading-relaxed">
                                    {activeViewingProfile.syncError ||
                                        `The account '@${activeViewingProfile.username}' could not be verified on ${activeViewingConfig.name}.`}
                                </p>
                                <div className="flex items-center gap-2 pt-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const pid = viewingPortalId;
                                            setViewingPortalId(null);
                                            if (pid) handleOpenConnect(pid, activeViewingProfile.username);
                                        }}
                                        className="px-3.5 py-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
                                    >
                                        Update Username →
                                    </button>
                                    <button
                                        type="button"
                                        disabled={isSingleVerifying}
                                        onClick={() => handleSingleReverify(viewingPortalId)}
                                        className="px-3 py-1.5 rounded-full bg-white border border-rose-300 text-rose-700 text-xs font-bold hover:bg-rose-100/60 cursor-pointer disabled:opacity-50"
                                    >
                                        {isSingleVerifying ? "Checking..." : "Re-check Now"}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200/80 flex items-center justify-between text-xs">
                                <div className="flex items-center gap-2 text-neutral-800 font-semibold">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                    <span>Sync reachable on {activeViewingConfig.name}</span>
                                </div>
                                <button
                                    type="button"
                                    disabled={isSingleVerifying}
                                    onClick={() => handleSingleReverify(viewingPortalId)}
                                    className="text-[11px] font-bold text-neutral-700 hover:text-black underline cursor-pointer disabled:opacity-50"
                                >
                                    {isSingleVerifying ? "Syncing..." : "Re-sync"}
                                </button>
                            </div>
                        )}

                        {/* Ownership Verification Status Callout */}
                        <div className="p-3.5 rounded-xl border-2 border-black bg-white shadow-[3px_3px_0px_#000] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-black uppercase tracking-wider text-black">
                                    Ownership Verification
                                </span>
                                <OwnershipStatusBadge
                                    status={activeViewingProfile.ownershipStatus || (activeViewingProfile.verified ? "VERIFIED" : "CONNECTED_UNVERIFIED")}
                                    isSupported={isPlatformVerificationSupported(viewingPortalId)}
                                    size="sm"
                                />
                            </div>

                            {activeViewingProfile.ownershipStatus === "VERIFIED" || activeViewingProfile.verified ? (
                                <p className="text-xs font-bold text-neutral-700">
                                    Account ownership is cryptographically verified
                                    {activeViewingProfile.verificationMethod ? ` via ${activeViewingProfile.verificationMethod}` : ""}.
                                    Public activity from this platform can contribute to your Orbix Score.
                                </p>
                            ) : isPlatformVerificationSupported(viewingPortalId) ? (
                                <div className="space-y-2 pt-1">
                                    <p className="text-xs font-bold text-neutral-600 leading-relaxed">
                                        Ownership verification is optional for leaderboard scoring. Public activity from this platform can contribute to your Orbix Score.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const pid = viewingPortalId;
                                            const uname = activeViewingProfile.username;
                                            setViewingPortalId(null);
                                            setVerificationModalState({ isOpen: true, portalId: pid, username: uname });
                                        }}
                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border-2 border-black bg-[#FFE566] hover:bg-[#ffd93d] text-xs font-black uppercase text-black shadow-[2px_2px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] active:shadow-none transition-all cursor-pointer"
                                    >
                                        <ShieldCheck className="w-3.5 h-3.5 stroke-[2.5]" />
                                        <span>Verify Ownership</span>
                                    </button>
                                </div>
                            ) : (
                                <p className="text-xs font-bold text-neutral-500 italic">
                                    Cryptographic ownership verification is not currently supported for {activeViewingConfig.name}.
                                </p>
                            )}
                        </div>

                        {/* Profile Card Preview */}
                        <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200/80 flex items-center gap-3.5">
                            <img
                                src={activeViewingProfile.avatar}
                                alt={activeViewingProfile.name}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-full object-cover border-2 border-white shadow-xs"
                                onError={(e) => {
                                    (e.target as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${encodeURIComponent(
                                        activeViewingProfile.username
                                    )}&background=000&color=fff&size=128&bold=true`;
                                }}
                            />
                            <div className="min-w-0 flex-1">
                                <h5 className="text-sm font-extrabold text-neutral-900 truncate">
                                    {activeViewingProfile.name || activeViewingProfile.username}
                                </h5>
                                <a
                                    href={activeViewingProfile.profileUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-xs font-semibold text-neutral-600 hover:text-neutral-950 hover:underline flex items-center gap-1 mt-0.5"
                                >
                                    <span>Visit public profile</span>
                                    <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                </a>
                            </div>
                        </div>

                        {/* Platform Progress Section (Light Theme) */}
                        {activeViewingConfig.category === "dev" ? (
                            <div className="rounded-2xl border border-neutral-200/90 bg-white p-4 sm:p-5 text-neutral-900 shadow-xs space-y-3">
                                <div className="flex items-center justify-between pb-2.5 border-b border-neutral-100">
                                    <div className="flex items-center gap-2">
                                        <span
                                            className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                                            style={{ backgroundColor: activeViewingConfig.brandColor }}
                                        />
                                        <span className="text-xs font-extrabold text-neutral-900 tracking-tight">
                                            {activeViewingConfig.name} Activity Overview
                                        </span>
                                    </div>
                                    <span className="text-[11px] font-bold text-neutral-400">
                                        Profile
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                                    {activeViewingProfile.stats.map((st, idx) => (
                                        <div key={idx} className="p-3 rounded-xl bg-neutral-50/80 border border-neutral-200/70 text-center shadow-2xs">
                                            <p className="text-[10px] text-neutral-400 font-bold uppercase truncate">
                                                {st.label}
                                            </p>
                                            <p className="text-sm sm:text-base font-black text-neutral-900 mt-0.5 truncate">
                                                {st.value}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <PlatformDifficultyGauge
                                difficulty={getPlatformDifficulty(activeViewingProfile, viewingPortalId)}
                                platformName={activeViewingConfig.name}
                                brandColor={activeViewingConfig.brandColor}
                                theme="light"
                            />
                        )}

                        {/* Other Profile Stats & Badges if available */}
                        {(() => {
                            const additionalStats = (activeViewingProfile.stats || []).filter((st) => {
                                const l = st.label?.toLowerCase() || "";
                                const v = st.value?.toLowerCase() || "";
                                if (activeViewingConfig.category === "dev") return false; // already shown in dev overview
                                if (["easy", "medium", "hard", "solved"].includes(l)) return false;
                                if (v.includes("solved")) return false;
                                return true;
                            });

                            if (additionalStats.length === 0) return null;

                            return (
                                <div className="space-y-1.5">
                                    <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
                                        Additional Platform Badges & Stats
                                    </span>
                                    <div className="grid grid-cols-2 gap-2">
                                        {additionalStats.map((st, idx) => (
                                            <div
                                                key={idx}
                                                className="p-2.5 rounded-xl bg-neutral-50/80 border border-neutral-200/80 shadow-2xs"
                                            >
                                                <p className="text-[10px] text-neutral-400 font-bold uppercase truncate">
                                                    {st.label}
                                                </p>
                                                <p className="text-xs font-black text-neutral-900 truncate mt-0.5">
                                                    {st.value}
                                                </p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        })()}

                        {/* Bottom Actions */}
                        <div className="flex items-center justify-between pt-2 border-t border-neutral-100">
                            <button
                                type="button"
                                onClick={() => handleDisconnect(viewingPortalId)}
                                className="px-4 py-2 rounded-full border border-rose-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300 text-xs font-bold transition-all cursor-pointer"
                            >
                                Disconnect Account
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewingPortalId(null)}
                                className="px-5 py-2 rounded-full bg-neutral-900 text-white hover:bg-neutral-800 text-xs font-bold transition-all shadow-xs cursor-pointer"
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Ownership Verification Challenge Modal */}
            {verificationModalState?.isOpen && (
                <OwnershipVerificationModal
                    isOpen={verificationModalState.isOpen}
                    portalId={verificationModalState.portalId}
                    username={verificationModalState.username}
                    onClose={() => setVerificationModalState(null)}
                    onVerifiedSuccess={(res) => {
                        const pId = res.portal.toLowerCase();
                        const existing = portalsState[pId];
                        if (existing) {
                            const next = {
                                ...portalsState,
                                [pId]: {
                                    ...existing,
                                    verified: true,
                                    ownershipStatus: "VERIFIED" as const,
                                    verificationMethod: res.verificationMethod,
                                    verifiedAt: res.verifiedAt,
                                },
                            };
                            // Proof is already persisted; do not re-save every connection from a stale snapshot.
                            setPortalsState(next);
                            try { localStorage.setItem("orbix_connected_portals", JSON.stringify(next)); } catch { /* Storage may be unavailable. */ }
                            window.dispatchEvent(new Event("orbix_portals_updated"));
                            invalidateConnectedPlatformCaches(dispatch, user?.username);
                        }
                        dispatch(fetchUserProfile({ force: true }));
                    }}
                />
            )}
        </section>
    );
};
