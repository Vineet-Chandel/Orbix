import { persistCodingProfiles } from "./saveCodingProfiles";
import { useState, useMemo, useRef, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, ChevronRight, Link2, Search, ShieldCheck, X } from "lucide-react";
import { PORTALS, judgePortalInput, type JudgmentResult } from "../../../utils/portalParser";
import { getPortalIcon } from "../../../utils/portalIcons";
import { PortalProfileInput } from "../PortalProfileInput";
import type { PortalProfileData } from "../PortalProfileCard";
import { useAppDispatch, useAppSelector, setPortalProfiles, fetchUserProfile } from "../../../store";
import { ToastActionNotice, useToast } from "../../../context/ToastContext";
import { Sidebar } from "../../../app/Dashboard/Sidebar";
import { invalidateConnectedPlatformCaches } from "../../../utils/cacheManager";
import { SectionBottomIllustration } from "../../../app/common/SectionBottomIllustration";
import { useModalDismiss } from "../../../hooks/useModalDismiss";
import { buildApiUrl } from "../../../api/apiClient";
import { OwnershipVerificationModal } from "../../../components/verification/OwnershipVerificationModal";
import { OwnershipStatusBadge } from "../../../components/verification/OwnershipStatusBadge";
import { isPlatformVerificationSupported } from "../../../utils/platformVerificationSupport";

interface CodingProfilesOAuthDraft {
    userId: string;
    profiles: Record<string, PortalProfileData>;
    values: Record<string, string>;
    savedProfiles: Record<string, PortalProfileData>;
    savedValues: Record<string, string>;
    deleted: string[];
}
const OAUTH_DRAFT_KEY = "orbix_coding_profiles_oauth_draft";

type CategoryFilter = "all" | "cp" | "practice" | "dev";

const ALL_PORTALS = Object.values(PORTALS);
const TOTAL_PORTALS = ALL_PORTALS.length;
const CATEGORY_COUNTS: Record<CategoryFilter, number> = {
    all: TOTAL_PORTALS,
    cp: ALL_PORTALS.filter((p) => p.category === "cp").length,
    practice: ALL_PORTALS.filter((p) => p.category === "practice").length,
    dev: ALL_PORTALS.filter((p) => p.category === "dev").length,
};

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
    { id: "all", label: `All (${CATEGORY_COUNTS.all})` },
    { id: "cp", label: `CP (${CATEGORY_COUNTS.cp})` },
    { id: "practice", label: `Practice (${CATEGORY_COUNTS.practice})` },
    { id: "dev", label: `Dev (${CATEGORY_COUNTS.dev})` },
];

// Dedicated Platform Avatar Component with Automatic Fallback to Real Platform SVG Icon
const ConnectedPlatformAvatar = ({
    portalId,
    avatarUrl,
    name,
    username,
    brandColor: _brandColor,
    size = "md",
}: {
    portalId: string;
    avatarUrl?: string | null;
    name?: string;
    username?: string;
    brandColor: string;
    size?: "sm" | "md" | "lg";
}) => {
    const [imgFailed, setImgFailed] = useState(false);

    useEffect(() => {
        setImgFailed(false);
    }, [avatarUrl]);

    const cleanAvatar =
        !imgFailed &&
            avatarUrl &&
            typeof avatarUrl === "string" &&
            avatarUrl.trim().length > 5 &&
            !avatarUrl.includes("ui-avatars.com")
            ? avatarUrl.trim()
            : null;

    const dimClasses =
        size === "sm"
            ? "h-8 w-8"
            : size === "lg"
                ? "h-11 w-11 sm:h-12 sm:w-12"
                : "h-9 w-9 sm:h-10 sm:w-10";

    return (
        <div className="relative flex-shrink-0">
            <div
                className={`${dimClasses} rounded-lg border-2 border-black p-0.5 bg-white shadow-[2px_2px_0px_#000] flex items-center justify-center overflow-hidden transition-transform group-hover:scale-105`}
            >
                {cleanAvatar ? (
                    <img
                        src={cleanAvatar}
                        alt={name || username || portalId}
                        referrerPolicy="no-referrer"
                        className="h-full w-full rounded-md object-cover"
                        onError={() => setImgFailed(true)}
                    />
                ) : (
                    <div className="w-full h-full rounded-md bg-white flex items-center justify-center p-1.5">
                        {getPortalIcon(portalId, "w-full h-full object-contain")}
                    </div>
                )}
            </div>

            {/* Mini Platform Badge at Bottom-Right (rendered when displaying user's photo) */}
            {cleanAvatar && (
                <div
                    className="absolute -bottom-1 -right-1 flex h-4 w-4 sm:h-4.5 sm:w-4.5 items-center justify-center rounded-md bg-white p-0.5 shadow-[1px_1px_0px_#000] border-2 border-black"
                    title={PORTALS[portalId]?.name || portalId}
                >
                    {getPortalIcon(portalId, "w-2.5 h-2.5 sm:w-3 sm:h-3")}
                </div>
            )}
        </div>
    );
};

// Sub-component for Mobile floating pill icons
const MobilePillAvatar = ({
    portalId,
    avatarUrl,
    name,
}: {
    portalId: string;
    avatarUrl?: string | null;
    name?: string;
}) => {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        setFailed(false);
    }, [avatarUrl]);

    const hasAvatar =
        !failed &&
        avatarUrl &&
        typeof avatarUrl === "string" &&
        avatarUrl.trim().length > 5 &&
        !avatarUrl.includes("ui-avatars.com");

    return (
        <div className="inline-block h-4 w-4 rounded-full ring-1 ring-white bg-white overflow-hidden flex items-center justify-center p-0.5">
            {hasAvatar ? (
                <img
                    src={avatarUrl.trim()}
                    alt={name || portalId}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover rounded-full"
                    onError={() => setFailed(true)}
                />
            ) : (
                getPortalIcon(portalId, "w-full h-full object-contain")
            )}
        </div>
    );
};

export default function ProfilesOnboardingPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const dispatch = useAppDispatch();
    const toast = useToast();
    const { user } = useAppSelector((state) => state.user);
    const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

    const [oauthDraft] = useState<CodingProfilesOAuthDraft | null>(() => {
        try {
            if (searchParams.get("portal") !== "github" || !searchParams.has("status")) return null;
            const draft = JSON.parse(sessionStorage.getItem(OAUTH_DRAFT_KEY) || "null");
            return draft?.userId === user?.id && draft?.profiles && draft?.values && draft?.savedProfiles && draft?.savedValues && Array.isArray(draft?.deleted) ? draft : null;
        } catch { return null; }
    });
    const handledOAuthReturn = useRef(false);
    const linkedGitHubOnReturn = useRef(searchParams.get("status") === "success" && searchParams.get("action") === "linked" && searchParams.get("portal") === "github");

    // Connected profiles with rich crawled details (avatar, name, stats, verified)
    const [connectedProfiles, setConnectedProfiles] = useState<Record<string, PortalProfileData>>(() => {
        if (oauthDraft) return oauthDraft.profiles;
        try {
            const saved = localStorage.getItem("orbix_connected_portals");
            if (saved) {
                const parsed = JSON.parse(saved);
                const normalized: Record<string, PortalProfileData> = {};
                for (const [k, v] of Object.entries(parsed)) {
                    if (!v || typeof v !== "object") continue;
                    const p = v as any;
                    const av = p.avatar || p.avatarUrl || p.avatar_url || "";
                    normalized[k] = {
                        ...p,
                        portal: p.portal || k,
                        name: p.name || p.displayName || p.display_name || p.username || k,
                        avatar: av,
                        avatarUrl: av,
                    };
                }
                return normalized;
            }
        } catch {
            return {};
        }
        return {};
    });

    // Raw input values for each portal
    const [portalValues, setPortalValues] = useState<Record<string, string>>(() => {
        if (oauthDraft) return oauthDraft.values;
        try {
            const saved = localStorage.getItem("orbix_portals");
            if (saved) {
                const parsed = JSON.parse(saved);
                const initial: Record<string, string> = {};
                for (const [key, val] of Object.entries(parsed)) {
                    initial[key] = (val as any)?.raw || (val as any)?.username || "";
                }
                return initial;
            }
        } catch {
            // ignore
        }
        return {};
    });

    // Cache of recent profile data to avoid refetching when returning to disconnect stage
    const [recentProfilesHistory, setRecentProfilesHistory] = useState<Record<string, PortalProfileData>>(() => {
        try {
            const saved = localStorage.getItem("orbix_connected_portals");
            if (saved) {
                const parsed = JSON.parse(saved);
                const normalized: Record<string, PortalProfileData> = {};
                for (const [k, v] of Object.entries(parsed)) {
                    if (!v || typeof v !== "object") continue;
                    const p = v as any;
                    const av = p.avatar || p.avatarUrl || p.avatar_url || "";
                    normalized[k] = {
                        ...p,
                        portal: p.portal || k,
                        name: p.name || p.displayName || p.display_name || p.username || k,
                        avatar: av,
                        avatarUrl: av,
                    };
                }
                return normalized;
            }
        } catch {
            return {};
        }
        return {};
    });

    const [judgments, setJudgments] = useState<Record<string, JudgmentResult>>({});
    const [activeCategory, setActiveCategory] = useState<CategoryFilter>("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const [savedRevision, setSavedRevision] = useState(0);
    const [isMobileBucketOpen, setIsMobileBucketOpen] = useState(false);
    const [verificationModalState, setVerificationModalState] = useState<{
        isOpen: boolean;
        portalId: string;
        username: string;
    } | null>(null);

    const { handleBackdropClick: handleMobileBucketBackdropClick } = useModalDismiss({
        isOpen: isMobileBucketOpen,
        onClose: () => setIsMobileBucketOpen(false),
    });

    // Refs for dirty state tracking (production-level change detection)
    const initialConnectedProfilesRef = useRef<Record<string, PortalProfileData>>({ ...(oauthDraft?.savedProfiles || connectedProfiles) });
    const initialPortalValuesRef = useRef<Record<string, string>>({ ...(oauthDraft?.savedValues || portalValues) });
    const deletedPortalsRef = useRef<Set<string>>(new Set(oauthDraft?.deleted || []));
    const userInteractedRef = useRef<boolean>(false);

    // OAuth only reports the result here; ownership is refreshed from the server.
    useEffect(() => {
        if (handledOAuthReturn.current || searchParams.get("portal") !== "github" || !searchParams.has("status")) return;
        handledOAuthReturn.current = true;
        try { sessionStorage.removeItem(OAUTH_DRAFT_KEY); } catch { /* Storage may be disabled. */ }
        const status = searchParams.get("status");
        if (status === "success" && searchParams.get("action") === "linked") {
            dispatch(fetchUserProfile({ force: true }));
            toast.success("Your GitHub account ownership is verified.");
        } else if (status === "error" || status === "cancelled") {
            toast.error(searchParams.get("error") || "GitHub verification was cancelled. You can try again.");
        }
        const cleaned = new URLSearchParams(searchParams);
        for (const key of ["status", "portal", "action", "username", "error"]) cleaned.delete(key);
        setSearchParams(cleaned, { replace: true });
    }, [searchParams, setSearchParams, dispatch, toast]);

    // Fetch initial saved links from backend on mount if authenticated and user hasn't interacted
    useEffect(() => {
        let isMounted = true;
        const loadSavedFromBackend = async () => {
            try {
                const token = localStorage.getItem("orbix_token") || "";
                const headers: Record<string, string> = { "Content-Type": "application/json" };
                if (token) headers["Authorization"] = `Bearer ${token}`;

                const primarySave = buildApiUrl("/api/portals/save");
                const endpoints = [primarySave];
                let serverLinks: any[] = [];

                for (const url of endpoints) {
                    try {
                        const res = await fetch(url, {
                            method: "GET",
                            headers,
                            credentials: "include",
                        });
                        if (res.ok) {
                            const data = await res.json();
                            if (data && data.success && Array.isArray(data.links)) {
                                serverLinks = data.links;
                                break;
                            }
                        }
                    } catch {
                        // try next endpoint
                    }
                }

                if (serverLinks.length > 0 && isMounted && !userInteractedRef.current) {
                    const loadedProfiles: Record<string, PortalProfileData> = {};
                    for (const link of serverLinks) {
                        const pId = String(link.portal || "").toLowerCase();
                        if (!pId) continue;

                        let parsedStats: any[] = [];
                        try {
                            parsedStats = Array.isArray(link.stats)
                                ? link.stats
                                : JSON.parse(link.stats || "[]");
                        } catch {
                            parsedStats = [];
                        }

                        const pUsername = link.portal_username || link.username || "";
                        const pName = link.display_name || pUsername;

                        const isOwnershipVerified = link.ownershipStatus === "VERIFIED" || link.ownership_status === "VERIFIED";
                        loadedProfiles[pId] = {
                            success: true,
                            portal: pId,
                            username: pUsername,
                            name: pName,
                            avatar: link.avatar_url || link.avatarUrl || link.avatar || "",
                            stats: parsedStats,
                            profileUrl: link.link || "",
                            verified: isOwnershipVerified,
                            ownershipStatus: isOwnershipVerified ? "VERIFIED" : (link.ownershipStatus || link.ownership_status || "CONNECTED_UNVERIFIED"),
                            verificationMethod: link.verificationMethod || link.verification_method || null,
                            verifiedAt: link.verifiedAt || link.verified_at || null,
                        };
                    }

                    if (Object.keys(loadedProfiles).length > 0) {
                        setConnectedProfiles((prev) => {
                            const merged = oauthDraft ? { ...loadedProfiles, ...prev } : { ...prev, ...loadedProfiles };
                            if (oauthDraft) {
                                for (const deleted of oauthDraft.deleted) delete merged[deleted];
                                if (linkedGitHubOnReturn.current && loadedProfiles.github) merged.github = loadedProfiles.github;
                                initialConnectedProfilesRef.current = {
                                    ...oauthDraft.savedProfiles,
                                    ...(linkedGitHubOnReturn.current && loadedProfiles.github ? { github: loadedProfiles.github } : {}),
                                };
                            } else {
                                initialConnectedProfilesRef.current = { ...merged };
                            }
                            try {
                                localStorage.setItem("orbix_connected_portals", JSON.stringify(merged));
                            } catch {
                                // ignore
                            }
                            return merged;
                        });
                    }
                }
            } catch {
                // Non-fatal fallback
            }
        };

        loadSavedFromBackend();

        return () => {
            isMounted = false;
        };
    }, []);

    // Background enrich any connected accounts that lack a custom avatar
    useEffect(() => {
        let isMounted = true;
        const enrichMissingAvatars = async () => {
            const updates: Record<string, string> = {};
            let hasUpdates = false;

            for (const [pId, p] of Object.entries(connectedProfiles)) {
                const currentAvatar = p.avatar || (p as any).avatarUrl || (p as any).avatar_url;
                if (!currentAvatar || currentAvatar.includes("ui-avatars.com")) {
                    const uname = p.username || (p as any).portal_username || (p as any).portalUsername;
                    if (!uname) continue;

                    try {
                        const primaryFetch = buildApiUrl(`/api/portals/fetch?portal=${encodeURIComponent(pId)}&username=${encodeURIComponent(uname)}`);
                        const endpoints = [primaryFetch];
                        for (const url of endpoints) {
                            try {
                                const res = await fetch(url);
                                if (res.ok) {
                                    const json = await res.json();
                                    if (json && json.success && json.avatar && !json.avatar.includes("ui-avatars.com")) {
                                        updates[pId] = json.avatar;
                                        hasUpdates = true;
                                        break;
                                    }
                                }
                            } catch {
                                // try next endpoint
                            }
                        }
                    } catch {
                        // ignore
                    }
                }
            }

            if (hasUpdates && isMounted) {
                setConnectedProfiles((prev) => {
                    const next = { ...prev };
                    for (const [pId, newAvatar] of Object.entries(updates)) {
                        if (next[pId]) {
                            next[pId] = {
                                ...next[pId],
                                avatar: newAvatar,
                                avatarUrl: newAvatar,
                            };
                        }
                    }
                    try {
                        localStorage.setItem("orbix_connected_portals", JSON.stringify(next));
                    } catch { }
                    return next;
                });
            }
        };

        const timer = setTimeout(enrichMissingAvatars, 300);
        return () => {
            isMounted = false;
            clearTimeout(timer);
        };
    }, []);

    const handleInputChange = (portalId: string, raw: string, judgment: JudgmentResult) => {
        userInteractedRef.current = true;
        setPortalValues((prev) => ({ ...prev, [portalId]: raw }));
        setJudgments((prev) => ({ ...prev, [portalId]: judgment }));
    };

    // When the user taps "Yes, connect":
    // 1. Move the profile into the Connected Bucket on the right
    // 2. Cache its profile data and retain its input link/username
    // 3. Remove from the available portal list on the left
    const handleConnectProfile = (portalId: string, data: PortalProfileData) => {
        userInteractedRef.current = true;
        deletedPortalsRef.current.delete(portalId);

        const connectedData: PortalProfileData = {
            ...data,
            verified: false,
            ownershipStatus: "CONNECTED_UNVERIFIED",
        };

        setRecentProfilesHistory((prev) => ({ ...prev, [portalId]: connectedData }));

        const currentInput = portalValues[portalId]?.trim();
        const effectiveInput = currentInput || data.profileUrl || data.username;
        setPortalValues((prev) => ({ ...prev, [portalId]: effectiveInput }));
        setJudgments((prev) => ({ ...prev, [portalId]: judgePortalInput(portalId, effectiveInput) }));

        setConnectedProfiles((prev) => {
            const next = { ...prev, [portalId]: connectedData };
            return next;
        });

        toast.success(`Added ${PORTALS[portalId]?.name || portalId} (@${data.username}) — click Save to Dashboard when ready.`, {
            title: "Profile Added",
        });
    };

    // When the user taps the cross (X) in the bucket:
    // 1. Remove from connectedProfiles (bucket on the right)
    // 2. Return to the list on the left in the "disconnect stage"
    // 3. Mark for backend deletion upon save if it was previously saved
    const handleDisconnectProfile = (portalId: string) => {
        userInteractedRef.current = true;

        if (initialConnectedProfilesRef.current[portalId]) {
            deletedPortalsRef.current.add(portalId);
        }

        const profile = connectedProfiles[portalId] || recentProfilesHistory[portalId];
        const existingInput = portalValues[portalId]?.trim();
        const restoredValue = existingInput || profile?.profileUrl || profile?.username || "";

        setPortalValues((prev) => ({
            ...prev,
            [portalId]: restoredValue,
        }));

        if (restoredValue) {
            setJudgments((prev) => ({
                ...prev,
                [portalId]: judgePortalInput(portalId, restoredValue),
            }));
        }

        if (profile) {
            setRecentProfilesHistory((prev) => ({ ...prev, [portalId]: profile }));
        }

        setConnectedProfiles((prev) => {
            const next = { ...prev };
            delete next[portalId];
            return next;
        });

        invalidateConnectedPlatformCaches(dispatch, user?.username);
        toast.info(`Disconnected ${PORTALS[portalId]?.name || portalId} profile. Returned to edit stage.`);
    };

    // Filter portals by category and search
    const portalList = useMemo(() => {
        return Object.values(PORTALS).filter((portal) => {
            const matchesCategory =
                activeCategory === "all" ? true : portal.category === activeCategory;
            const matchesSearch =
                portal.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                portal.placeholder.toLowerCase().includes(searchQuery.toLowerCase());
            return matchesCategory && matchesSearch;
        });
    }, [activeCategory, searchQuery]);

    // Available portals: Portals that are NOT yet in the bucket
    const availablePortalList = useMemo(() => {
        return portalList.filter((portal) => !connectedProfiles[portal.id]);
    }, [portalList, connectedProfiles]);

    // Count of verified connected profiles
    const connectedCount = useMemo(() => {
        return Object.keys(connectedProfiles).length;
    }, [connectedProfiles]);

    // Track whether the user has staged connection/removal changes (to avoid showing the bottom save bar mid-typing over the preview card)
    const hasBucketChanges = useMemo(() => {
        if (deletedPortalsRef.current.size > 0) return true;
        const initial = initialConnectedProfilesRef.current;
        const currentKeys = Object.keys(connectedProfiles);
        const initialKeys = Object.keys(initial);
        if (currentKeys.length !== initialKeys.length) return true;
        for (const key of currentKeys) {
            if (!initial[key] || initial[key].username !== connectedProfiles[key].username) return true;
        }
        return false;
    }, [connectedProfiles, savedRevision]);

    // Robust Dirty State Tracking:
    // Returns true ONLY when an addition, edit, or deletion actually occurred
    const isDirty = useMemo(() => {
        // 1. Pending deletions & connected profile changes
        if (hasBucketChanges) return true;

        // 2. New valid unconnected inputs that differ from initial
        for (const [key, val] of Object.entries(portalValues)) {
            if (connectedProfiles[key]) continue;
            const initialVal = initialPortalValuesRef.current[key] || "";
            if (val.trim() && val.trim() !== initialVal.trim()) {
                const j = judgments[key];
                if (j && j.isValid) return true;
            }
        }

        return false;
    }, [hasBucketChanges, connectedProfiles, portalValues, judgments]);

    const handleSave = async () => {
        if (!isDirty || isSaving) return;

        setIsSaving(true);

        try {
            const authToken = localStorage.getItem("orbix_token") || "";
            const headers: Record<string, string> = {
                "Content-Type": "application/json",
            };
            if (authToken) {
                headers["Authorization"] = `Bearer ${authToken}`;
            }

            const portalsToDelete = Array.from(deletedPortalsRef.current);
            // 2. Resolve final profiles to save
            const resolvedProfiles: Record<string, { raw: string; username: string; url: string }> = {};

            for (const [key, profile] of Object.entries(connectedProfiles)) {
                resolvedProfiles[key] = {
                    raw: profile.username,
                    username: profile.username,
                    url: profile.profileUrl,
                };
            }

            for (const [key, val] of Object.entries(portalValues)) {
                if (val.trim() && !resolvedProfiles[key] && !deletedPortalsRef.current.has(key)) {
                    const judgment = judgments[key];
                    if (judgment && judgment.isValid) {
                        resolvedProfiles[key] = {
                            raw: val.trim(),
                            username: judgment.username,
                            url: judgment.normalizedUrl,
                        };
                    }
                }
            }

            const activeUser = user || (() => {
                try {
                    const stored = localStorage.getItem("orbix_user");
                    return stored ? JSON.parse(stored) : null;
                } catch {
                    return null;
                }
            })();

            // 3. Persist to Backend API with correct user_id, username, and auth headers
            const savePayload = {
                user_id: activeUser?.id,
                userId: activeUser?.id,
                username: activeUser?.username,
                portals: resolvedProfiles,
                connectedProfiles,
                deletedPortals: portalsToDelete,
                syncMode: "exact",
            };

            await persistCodingProfiles(buildApiUrl("/api/portals/save"), savePayload, headers);

            // Commit the saved state only after the server confirms persistence.
            dispatch(setPortalProfiles(resolvedProfiles));
            localStorage.setItem("orbix_connected_portals", JSON.stringify(connectedProfiles));
            invalidateConnectedPlatformCaches(dispatch, activeUser?.username);
            deletedPortalsRef.current.clear();

            // Reset dirty snapshot
            initialConnectedProfilesRef.current = { ...connectedProfiles };
            initialPortalValuesRef.current = { ...portalValues };
            setSavedRevision((revision) => revision + 1);

            toast.success("Your coding profiles have been saved.", { title: "Profiles Updated" });
        } catch (err: any) {
            console.error("Save error:", err);
            toast.error(err.message || "Couldn’t save coding profiles. Your changes are ready to retry.");
        } finally {
            setIsSaving(false);

        }
    };

    return (
        <div className="min-h-screen bg-[#F0F2F6] text-neutral-900 font-sans flex antialiased selection:bg-neutral-900 selection:text-white">
            {/* Left Sidebar */}
            <Sidebar
                activeTab="connect-platform"
                onTabChange={(tab) => {
                    if (tab === "dashboard") navigate("/dashboard");
                    if (tab === "profile") navigate("/profile");
                    if (tab === "resume") navigate("/resume");
                    if (tab === "projects") navigate("/projects");
                    if (tab === "connect-platform") navigate("/onboarding");
                }}
                isOpen={isMobileSidebarOpen}
                onClose={() => setIsMobileSidebarOpen(false)}
            />

            {/* Right Main Content Workspace */}
            <div className="flex-1 min-w-0 flex flex-col min-h-screen p-0 sm:p-3">
                {/* Main Scrollable Content Card */}
                <div className="flex-1 w-full min-h-0 bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] sm:rounded-2xl sm:border-2 sm:border-black sm:shadow-[6px_6px_0px_#000] overflow-y-auto scrollbar-none flex flex-col justify-between">
                    <div
                        className={`px-3.5 pt-4 sm:p-6 lg:p-8 flex-1 ${
                            isDirty || isSaving
                                ? "pb-[calc(var(--mobile-dock-clearance)+6.5rem)] lg:pb-24"
                                : "pb-[calc(var(--mobile-dock-clearance)+1.5rem)] lg:pb-8"
                        }`}
                    >
                        <div className="mx-auto w-full max-w-7xl my-1">
                            {/* Page Header */}
                            <div className="mb-5 lg:mb-7 pb-4 lg:pb-5 border-b-2 border-black/20 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
                                <div className="space-y-2">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#FFE566] border-2 border-black text-[11px] font-black uppercase tracking-wider text-black shadow-[1.5px_1.5px_0px_#000]">
                                            <Link2 className="w-3.5 h-3.5 stroke-[2.5]" />
                                            Step 2 of 2
                                        </span>
                                        <span className="text-xs font-bold text-neutral-600">
                                            Coding profiles • Optional
                                        </span>
                                    </div>
                                    <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight text-black">
                                        Connect your coding profiles
                                    </h1>
                                    <p className="text-xs sm:text-sm font-medium text-neutral-700 leading-relaxed max-w-2xl">
                                        {user?.firstName ? `Hi ${user.firstName}! ` : ""}
                                        Add your username or profile link for any platform you use, tap Connect Account, and save to sync your stats to your Orbix dashboard.
                                    </p>
                                </div>

                                <div className="flex items-center gap-2.5 flex-wrap self-start lg:self-end">
                                    <span
                                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-black border-2 border-black shadow-[2px_2px_0px_#000] ${
                                            connectedCount > 0 ? "bg-[#a2ff86] text-black" : "bg-white text-black"
                                        }`}
                                    >
                                        <span className={`w-2 h-2 rounded-full ${connectedCount > 0 ? "bg-black" : "bg-neutral-400"}`} />
                                        <span>{connectedCount} of {TOTAL_PORTALS} connected</span>
                                    </span>

                                    <button
                                        type="button"
                                        onClick={() => navigate("/dashboard")}
                                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border-2 border-black bg-white hover:bg-neutral-100 text-xs font-black text-black shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all cursor-pointer"
                                    >
                                        <span>{connectedCount > 0 && !isDirty ? "Go to Dashboard" : "Skip to Dashboard"}</span>
                                        <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                    </button>
                                </div>
                            </div>

                            {/* Mobile Connected Profiles Summary Strip (keeps workflow visible above platforms without floating clutter) */}
                            <div className="lg:hidden mb-4">
                                {connectedCount === 0 ? (
                                    <div className="rounded-xl border-2 border-black bg-white px-3.5 py-3 shadow-[2px_2px_0px_#000] flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-lg border border-black bg-[#FAF6EE] flex items-center justify-center shrink-0">
                                            <Link2 className="w-4 h-4 text-black stroke-[2.5]" />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-black text-black leading-tight">
                                                No profiles added yet
                                            </p>
                                            <p className="text-[11px] font-medium text-neutral-600 leading-snug mt-0.5">
                                                Enter a handle below and tap Connect Account to stage it for saving.
                                            </p>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="rounded-xl border-2 border-black bg-white p-3.5 shadow-[3px_3px_0px_#000] space-y-2.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div className="flex -space-x-1.5 overflow-hidden shrink-0">
                                                    {Object.entries(connectedProfiles).slice(0, 3).map(([pId, p]) => (
                                                        <MobilePillAvatar
                                                            key={pId}
                                                            portalId={pId}
                                                            avatarUrl={p.avatar || (p as any).avatarUrl || (p as any).avatar_url}
                                                            name={p.name}
                                                        />
                                                    ))}
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-xs font-black text-black leading-tight">
                                                        {connectedCount} {connectedCount === 1 ? "profile" : "profiles"} connected
                                                    </p>
                                                    <p className="text-[11px] font-medium text-neutral-600 truncate">
                                                        {isDirty ? "Tap Save to Dashboard below to sync" : "Saved to your Orbix dashboard"}
                                                    </p>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setIsMobileBucketOpen(true)}
                                                className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border-2 border-black bg-[#a2ff86] hover:bg-[#92f574] text-xs font-black text-black shadow-[2px_2px_0px_#000] shrink-0 cursor-pointer"
                                            >
                                                <span>Manage</span>
                                                <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                            </button>
                                        </div>

                                        {/* Quick connected chips */}
                                        <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-black/10">
                                            {Object.entries(connectedProfiles).slice(0, 3).map(([pId, profile]) => (
                                                <span
                                                    key={pId}
                                                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#FAF6EE] border border-black/30 text-[11px] font-bold text-black max-w-full"
                                                >
                                                    {getPortalIcon(pId, "w-3.5 h-3.5 shrink-0")}
                                                    <span className="truncate max-w-[140px]">@{profile.username}</span>
                                                </span>
                                            ))}
                                            {connectedCount > 3 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setIsMobileBucketOpen(true)}
                                                    className="px-2 py-1 rounded-md bg-neutral-100 border border-black/30 text-[11px] font-black text-black cursor-pointer"
                                                >
                                                    +{connectedCount - 3} more
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* 2-Column Responsive Layout:
                                - Left: Platforms & handle inputs (7 cols)
                                - Right: Connected Profiles staging panel (5 cols, sticky on desktop) */}
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
                                {/* Left Column: Platform search, filters & inputs */}
                                <div className="lg:col-span-7 space-y-4">
                                    {/* Search and Filter Control Bar */}
                                    <div className="bg-white border-2 border-black rounded-xl p-3.5 sm:p-4 space-y-3 shadow-[3px_3px_0px_#000]">
                                        <div>
                                            <h2 className="text-xs sm:text-sm font-black text-black tracking-tight uppercase">
                                                Available Platforms
                                            </h2>
                                            <p className="text-xs font-medium text-neutral-600 mt-0.5">
                                                Enter your username or paste a profile link, then connect your account.
                                            </p>
                                        </div>

                                        {/* Search input with clear button */}
                                        <div className="relative w-full">
                                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-neutral-700">
                                                <Search className="w-4 h-4 stroke-[2.5]" />
                                            </div>
                                            <input
                                                type="text"
                                                value={searchQuery}
                                                onChange={(e) => setSearchQuery(e.target.value)}
                                                placeholder="Search platforms (e.g. LeetCode, GitHub)"
                                                autoCorrect="off"
                                                autoCapitalize="off"
                                                spellCheck={false}
                                                className="w-full min-h-[44px] pl-9 pr-10 py-2 bg-[#FAF6EE] focus:bg-white text-base sm:text-sm font-semibold text-black placeholder:text-neutral-500 placeholder:font-normal rounded-lg border-2 border-black focus:outline-none shadow-[2px_2px_0px_#000] transition-all"
                                            />
                                            {searchQuery && (
                                                <button
                                                    type="button"
                                                    onClick={() => setSearchQuery("")}
                                                    className="absolute inset-y-0 right-0 px-3 flex items-center text-neutral-700 hover:text-black cursor-pointer"
                                                    title="Clear search"
                                                    aria-label="Clear platform search"
                                                >
                                                    <X className="w-4 h-4 stroke-[2.5]" />
                                                </button>
                                            )}
                                        </div>

                                        {/* Single-row Category Filter Pills */}
                                        <div
                                            role="tablist"
                                            aria-label="Platform categories"
                                            className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5"
                                        >
                                            {CATEGORY_TABS.map((tab) => {
                                                const active = activeCategory === tab.id;
                                                return (
                                                    <button
                                                        key={tab.id}
                                                        type="button"
                                                        role="tab"
                                                        aria-selected={active}
                                                        onClick={() => setActiveCategory(tab.id)}
                                                        className={`min-h-[36px] px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-black whitespace-nowrap shrink-0 border-2 transition-all cursor-pointer ${
                                                            active
                                                                ? "bg-[#a2ff86] text-black border-black shadow-[2px_2px_0px_#000]"
                                                                : "bg-[#FAF6EE] text-neutral-700 border-black/25 hover:border-black hover:text-black"
                                                        }`}
                                                    >
                                                        {tab.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Portal Inputs List (Available portals) */}
                                    <div className="space-y-3">
                                        {availablePortalList.map((portal) => (
                                            <div
                                                key={portal.id}
                                                className="bg-white border-2 border-black rounded-xl p-3.5 sm:p-4 shadow-[3px_3px_0px_#000] transition-all"
                                            >
                                                <PortalProfileInput
                                                    portalId={portal.id}
                                                    value={portalValues[portal.id] || ""}
                                                    isConnected={false}
                                                    connectedProfile={null}
                                                    recentProfile={recentProfilesHistory[portal.id] || null}
                                                    onChange={handleInputChange}
                                                    onConnectProfile={handleConnectProfile}
                                                    onDisconnectProfile={handleDisconnectProfile}
                                                    onVerifyOwnership={(pId, u) => setVerificationModalState({ isOpen: true, portalId: pId, username: u })}
                                                />
                                            </div>
                                        ))}

                                        {/* Empty state when all portals in category or search are connected or filtered out */}
                                        {availablePortalList.length === 0 && (
                                            <div className="py-8 px-5 text-center space-y-3 bg-white border-2 border-dashed border-black rounded-xl shadow-[3px_3px_0px_#000]">
                                                <div className="w-10 h-10 mx-auto rounded-lg border-2 border-black bg-[#a2ff86] text-black flex items-center justify-center shadow-[2px_2px_0px_#000]">
                                                    <Check className="w-5 h-5 stroke-[3]" />
                                                </div>
                                                <h4 className="text-sm font-black text-black">
                                                    {connectedCount === TOTAL_PORTALS
                                                        ? `All ${TOTAL_PORTALS} platforms connected!`
                                                        : searchQuery.trim()
                                                            ? `No platforms match "${searchQuery.trim()}"`
                                                            : "All platforms in this category are connected"}
                                                </h4>
                                                <p className="text-xs font-medium text-neutral-600 max-w-sm mx-auto leading-relaxed">
                                                    {connectedCount === TOTAL_PORTALS
                                                        ? "Every supported platform is in your Connected Profiles list. Click Save to Dashboard to sync."
                                                        : searchQuery.trim()
                                                            ? "Try clearing your search or switching to All platforms."
                                                            : `You have connected ${connectedCount} ${connectedCount === 1 ? "platform" : "platforms"}. Switch tabs above to connect more.`}
                                                </p>
                                                {(searchQuery.trim() || activeCategory !== "all") && connectedCount < TOTAL_PORTALS && (
                                                    <div className="pt-1 flex items-center justify-center gap-2 flex-wrap">
                                                        {searchQuery.trim() && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setSearchQuery("")}
                                                                className="min-h-[36px] px-3 py-1.5 rounded-lg border-2 border-black bg-[#FAF6EE] hover:bg-neutral-100 text-xs font-black text-black cursor-pointer"
                                                            >
                                                                Clear search
                                                            </button>
                                                        )}
                                                        {activeCategory !== "all" && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setActiveCategory("all")}
                                                                className="min-h-[36px] px-3 py-1.5 rounded-lg border-2 border-black bg-[#a2ff86] hover:bg-[#92f574] text-xs font-black text-black cursor-pointer"
                                                            >
                                                                Show all ({TOTAL_PORTALS})
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Right Column: Connected Profiles Staging Panel (Desktop only; mobile uses top summary + drawer) */}
                                <div className="hidden lg:block lg:col-span-5 lg:sticky lg:top-4 space-y-4">
                                    <div className="rounded-xl border-2 border-black bg-white p-5 shadow-[4px_4px_0px_#000] transition-all space-y-4">
                                        {/* Panel Header */}
                                        <div className="flex items-center justify-between gap-3 pb-3.5 border-b-2 border-black/15">
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div className="flex h-9 w-9 items-center justify-center rounded-lg border-2 border-black bg-[#a2ff86] text-black shadow-[2px_2px_0px_#000] shrink-0">
                                                    <Link2 className="w-4 h-4 stroke-[2.5]" />
                                                </div>
                                                <div className="min-w-0">
                                                    <h3 className="text-sm font-black text-black uppercase tracking-wide leading-tight">
                                                        Connected Profiles
                                                    </h3>
                                                    <p className="text-[11px] font-medium text-neutral-600 mt-0.5">
                                                        Accounts ready to save to your dashboard
                                                    </p>
                                                </div>
                                            </div>

                                            <span
                                                className={`text-xs font-black px-2.5 py-1 rounded-md border-2 border-black transition-all flex items-center gap-1.5 shrink-0 ${
                                                    connectedCount > 0 ? "text-black bg-[#a2ff86]" : "text-neutral-700 bg-[#FAF6EE]"
                                                }`}
                                            >
                                                {connectedCount} added
                                            </span>
                                        </div>

                                        {/* Connected Cards List or Purposeful Empty Guide */}
                                        {connectedCount > 0 ? (
                                            <div className="space-y-2.5 max-h-[calc(100vh-360px)] overflow-y-auto pr-1 scrollbar-none">
                                                {Object.entries(connectedProfiles).map(([pId, profile]) => {
                                                    const portalConf = PORTALS[pId];
                                                    const brandColor = portalConf?.brandColor || "#0D8BD9";
                                                    return (
                                                        <div
                                                            key={pId}
                                                            className="flex items-center justify-between gap-3 p-2.5 rounded-lg border-2 border-black bg-[#FAF6EE] hover:bg-white transition-all group"
                                                        >
                                                            <div className="flex items-center gap-2.5 min-w-0">
                                                                <ConnectedPlatformAvatar
                                                                    portalId={pId}
                                                                    avatarUrl={profile.avatar || (profile as any).avatarUrl || (profile as any).avatar_url}
                                                                    name={profile.name}
                                                                    username={profile.username}
                                                                    brandColor={brandColor}
                                                                    size="md"
                                                                />
                                                                <div className="min-w-0">
                                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                                        <span className="text-xs font-black text-black uppercase truncate">
                                                                            {portalConf?.name || pId}
                                                                        </span>
                                                                        <OwnershipStatusBadge
                                                                            status={profile.ownershipStatus || (profile.verified ? "VERIFIED" : "CONNECTED_UNVERIFIED")}
                                                                            isSupported={isPlatformVerificationSupported(pId)}
                                                                            size="xs"
                                                                            showLabel={false}
                                                                            showBox={false}
                                                                        />
                                                                    </div>
                                                                    <p className="text-[11px] text-neutral-700 font-mono font-bold truncate">
                                                                        @{profile.username}
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                                                {isPlatformVerificationSupported(pId) && (profile.ownershipStatus !== "VERIFIED" && !profile.verified) && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setVerificationModalState({ isOpen: true, portalId: pId, username: profile.username })}
                                                                        className="min-h-[32px] inline-flex items-center gap-1 px-2 py-1 text-[10px] font-black uppercase text-black bg-[#FFE566] hover:bg-[#ffd93d] border-2 border-black rounded-md shadow-[1.5px_1.5px_0px_#000] cursor-pointer"
                                                                        title={`Verify ownership of ${portalConf?.name || pId}`}
                                                                    >
                                                                        <ShieldCheck className="w-3 h-3 stroke-[2.5]" />
                                                                        <span>Verify</span>
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDisconnectProfile(pId)}
                                                                    className="min-h-[32px] min-w-[32px] flex items-center justify-center p-1.5 text-black bg-white hover:bg-rose-100 rounded-md border-2 border-black shadow-[1.5px_1.5px_0px_#000] cursor-pointer"
                                                                    title={`Remove ${portalConf?.name || pId}`}
                                                                    aria-label={`Remove ${portalConf?.name || pId}`}
                                                                >
                                                                    <X className="w-3.5 h-3.5 stroke-[2.5]" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            <div className="rounded-xl border border-black/25 bg-[#FAF6EE] p-4 space-y-2.5">
                                                <h4 className="text-xs font-black uppercase tracking-wide text-black">
                                                    How it works
                                                </h4>
                                                <ol className="space-y-1.5 text-xs text-neutral-700 font-medium leading-relaxed list-decimal list-inside">
                                                    <li>Enter your handle or profile URL on any platform.</li>
                                                    <li>
                                                        Tap <strong className="font-black text-black">Connect Account</strong> on your preview card to add it here.
                                                    </li>
                                                    <li>
                                                        Click <strong className="font-black text-black">Save to Dashboard</strong> to sync your coding stats.
                                                    </li>
                                                </ol>
                                            </div>
                                        )}

                                        {/* Explicit Save / Next Action inside Desktop Panel */}
                                        {(isDirty || isSaving) ? (
                                            <button
                                                type="button"
                                                onClick={handleSave}
                                                disabled={isSaving}
                                                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border-2 border-black bg-[#a2ff86] hover:bg-[#92f574] text-black font-black text-sm shadow-[3px_3px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                                            >
                                                {isSaving && <span aria-hidden="true" className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />}
                                                <span>{isSaving ? "Saving to Dashboard…" : "Save to Dashboard"}</span>
                                            </button>
                                        ) : connectedCount > 0 ? (
                                            <div className="pt-3 border-t border-black/15 flex items-center justify-between gap-2 text-xs">
                                                <span className="font-bold text-emerald-700 flex items-center gap-1">
                                                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                                                    Synced to dashboard
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => navigate("/dashboard")}
                                                    className="font-black text-black underline underline-offset-2 hover:text-emerald-700 cursor-pointer"
                                                >
                                                    Open Dashboard →
                                                </button>
                                            </div>
                                        ) : null}

                                        <p className="text-[11px] text-neutral-500 font-medium leading-relaxed pt-1 border-t border-black/10">
                                            Optional ownership verification (yellow Verify badge) can be done now or anytime from Dashboard settings.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Bottom Full-Width Illustration grounded at the bottom of the container */}
                    <SectionBottomIllustration alt="Connected platforms workspace illustration" />
                </div>
            </div>

            {/* Unified Toast-Safe Save Action Bar (never overlaps toasts, preview cards, or MobileBottomNav) */}
            <ToastActionNotice
                open={(hasBucketChanges || isSaving) && !isMobileBucketOpen}
                title={
                    isSaving
                        ? "Saving to your dashboard…"
                        : `${connectedCount} ${connectedCount === 1 ? "profile" : "profiles"} ready to save`
                }
                actions={
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={isSaving}
                        className="min-h-[40px] px-4 rounded-xl border-2 border-black bg-[#a2ff86] hover:bg-[#92f574] font-black text-xs sm:text-sm text-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                        aria-busy={isSaving}
                    >
                        {isSaving && <span aria-hidden="true" className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />}
                        <span>{isSaving ? "Saving…" : "Save to Dashboard"}</span>
                    </button>
                }
            />

            {/* Mobile Responsive Connected Profiles Drawer / Modal */}
            {isMobileBucketOpen && (
                <div
                    className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-fadeIn"
                    onClick={handleMobileBucketBackdropClick}
                >
                    <div
                        className="w-full max-w-lg bg-white border-2 border-black rounded-t-3xl sm:rounded-xl text-black p-5 pb-[max(1.5rem,calc(env(safe-area-inset-bottom,0px)+1rem))] flex flex-col max-h-[85vh] shadow-[8px_8px_0px_#000] animate-slideUp"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Drawer handle for mobile */}
                        <div className="w-12 h-1.5 bg-black rounded-full mx-auto mb-4 sm:hidden" />

                        {/* Drawer Header */}
                        <div className="flex items-center justify-between gap-3 pb-3 border-b-2 border-black/15">
                            <div className="min-w-0">
                                <h3 className="text-base font-black text-black flex items-center gap-2 uppercase tracking-wide flex-wrap">
                                    <span>Connected Profiles</span>
                                    <span className="text-xs font-black text-black bg-[#a2ff86] border-2 border-black px-2 py-0.5 rounded-md">
                                        {connectedCount}
                                    </span>
                                </h3>
                                <p className="text-xs font-medium text-neutral-600 mt-0.5">
                                    Verify ownership or remove an account back to edit mode.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsMobileBucketOpen(false)}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center p-1.5 text-black hover:bg-neutral-100 rounded-lg border-2 border-black shadow-[2px_2px_0px_#000] cursor-pointer shrink-0"
                                aria-label="Close connected profiles drawer"
                            >
                                <X className="w-5 h-5 stroke-[2.5]" />
                            </button>
                        </div>

                        {/* Connected Accounts List */}
                        <div className="overflow-y-auto scrollbar-none py-3 space-y-2.5 flex-1 pr-0.5">
                            {Object.entries(connectedProfiles).map(([pId, profile]) => {
                                const portalConf = PORTALS[pId];
                                const brandColor = portalConf?.brandColor || "#0D8BD9";
                                return (
                                    <div
                                        key={pId}
                                        className="flex flex-col xs:flex-row xs:items-center justify-between gap-2.5 p-3 rounded-xl border-2 border-black bg-[#FAF6EE] shadow-[2px_2px_0px_#000]"
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <ConnectedPlatformAvatar
                                                portalId={pId}
                                                avatarUrl={profile.avatar || (profile as any).avatarUrl || (profile as any).avatar_url}
                                                name={profile.name}
                                                username={profile.username}
                                                brandColor={brandColor}
                                                size="md"
                                            />
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-xs font-black text-black uppercase">
                                                        {portalConf?.name || pId}
                                                    </span>
                                                    <OwnershipStatusBadge
                                                        status={profile.ownershipStatus || (profile.verified ? "VERIFIED" : "CONNECTED_UNVERIFIED")}
                                                        isSupported={isPlatformVerificationSupported(pId)}
                                                        size="xs"
                                                        showLabel={false}
                                                        showBox={false}
                                                    />
                                                </div>
                                                <p className="text-xs text-neutral-900 font-bold truncate">
                                                    {profile.name}
                                                </p>
                                                <p className="text-[11px] text-neutral-600 font-mono font-bold break-all">
                                                    @{profile.username}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-end gap-1.5 flex-shrink-0 pt-2 xs:pt-0 border-t border-black/10 xs:border-t-0">
                                            {isPlatformVerificationSupported(pId) && (profile.ownershipStatus !== "VERIFIED" && !profile.verified) && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsMobileBucketOpen(false);
                                                        setVerificationModalState({ isOpen: true, portalId: pId, username: profile.username });
                                                    }}
                                                    className="min-h-[36px] px-2.5 py-1 text-[11px] font-black uppercase text-black bg-[#FFE566] hover:bg-[#ffd93d] border-2 border-black rounded-lg shadow-[1.5px_1.5px_0px_#000] cursor-pointer flex items-center gap-1"
                                                    title={`Verify ownership of ${portalConf?.name || pId}`}
                                                >
                                                    <ShieldCheck className="w-3.5 h-3.5 stroke-[2.5]" />
                                                    <span>Verify</span>
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => handleDisconnectProfile(pId)}
                                                className="min-h-[36px] px-3 py-1.5 text-xs font-black text-black bg-white hover:bg-rose-100 border-2 border-black rounded-lg shadow-[1.5px_1.5px_0px_#000] transition-all cursor-pointer flex items-center gap-1"
                                            >
                                                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                                                <span>Remove</span>
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Modal Action Buttons */}
                        <div className="pt-3 border-t-2 border-black/15 flex items-center gap-2">
                            {isDirty ? (
                                <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => {
                                        setIsMobileBucketOpen(false);
                                        handleSave();
                                    }}
                                    className="w-full h-11 rounded-xl border-2 border-black bg-[#a2ff86] hover:bg-[#92f574] text-black font-black text-xs sm:text-sm shadow-[2px_2px_0px_#000] transition-all cursor-pointer flex items-center justify-center gap-2"
                                >
                                    <span>Save to Dashboard</span>
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setIsMobileBucketOpen(false)}
                                    className="w-full h-11 rounded-xl border-2 border-black bg-[#a2ff86] hover:bg-[#92f574] text-black font-black text-xs sm:text-sm shadow-[2px_2px_0px_#000] transition-all cursor-pointer flex items-center justify-center"
                                >
                                    Done
                                </button>
                            )}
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
                    onBeforeOAuthRedirect={() => {
                        sessionStorage.setItem(OAUTH_DRAFT_KEY, JSON.stringify({
                            userId: user?.id, profiles: connectedProfiles, values: portalValues,
                            savedProfiles: initialConnectedProfilesRef.current, savedValues: initialPortalValuesRef.current,
                            deleted: Array.from(deletedPortalsRef.current),
                        }));
                    }}
                    onVerifiedSuccess={(res) => {
                        const pId = res.portal.toLowerCase();
                        setConnectedProfiles((prev) => {
                            const existing = prev[pId];
                            if (!existing) return prev;
                            const updated = {
                                ...prev,
                                [pId]: {
                                    ...existing,
                                    verified: true,
                                    ownershipStatus: "VERIFIED" as const,
                                    verificationMethod: res.verificationMethod,
                                    verifiedAt: res.verifiedAt,
                                },
                            };
                            // Verification commits this one connection on the server; other drafts remain pending.
                            initialConnectedProfilesRef.current[pId] = updated[pId];
                            initialPortalValuesRef.current[pId] = portalValues[pId] || "";
                            deletedPortalsRef.current.delete(pId);
                            try {
                                localStorage.setItem("orbix_connected_portals", JSON.stringify(updated));
                            } catch {
                                // ignore
                            }
                            return updated;
                        });
                        setSavedRevision((revision) => revision + 1);
                        window.dispatchEvent(new Event("orbix_portals_updated"));
                        invalidateConnectedPlatformCaches(dispatch, user?.username);
                        dispatch(fetchUserProfile({ force: true }));
                    }}
                />
            )}
        </div>
    );
}

