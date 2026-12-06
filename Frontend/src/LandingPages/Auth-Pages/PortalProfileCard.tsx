import { useState, useEffect, useRef } from "react";
import { getPortalIcon } from "../../utils/portalIcons";
import { PORTALS } from "../../utils/portalParser";
import { buildApiUrl } from "../../api/apiClient";
import type { OwnershipStatus } from "../../types/platformVerification";
import { matchesPortalProfileIdentity } from "./portalProfileIdentity";
import { normalizePortalError, type NormalizedPortalError } from "./portalErrorMapping";

export interface PortalProfileData {
    success: boolean;
    portal: string;
    username: string;
    name: string;
    avatar: string;
    avatarUrl?: string;
    stats: Array<{ label: string; value: string }>;
    profileUrl: string;
    verified: boolean;
    ownershipStatus?: OwnershipStatus;
    verificationMethod?: string | null;
    verifiedAt?: string | null;
}

export interface PortalFetchState {
    loading: boolean;
    error: string | null;
    errorState?: NormalizedPortalError | null;
    profile: PortalProfileData | null;
}

interface PortalProfileCardProps {
    portalId: string;
    username: string;
    isConnected: boolean;
    initialProfile?: PortalProfileData | null;
    onConnect: (data: PortalProfileData) => void;
    onDisconnect: () => void;
    onFetchStateChange?: (state: PortalFetchState) => void;
}

export const PortalProfileCard = ({
    portalId,
    username,
    isConnected,
    initialProfile,
    onConnect,
    onDisconnect,
    onFetchStateChange,
}: PortalProfileCardProps) => {
    const config = PORTALS[portalId];
    const matchingInitialProfile = matchesPortalProfileIdentity(initialProfile, portalId, username) ? initialProfile || null : null;
    const [profile, setProfile] = useState<PortalProfileData | null>(matchingInitialProfile);
    const [loading, setLoading] = useState(!matchingInitialProfile && username.trim().length >= 2);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [avatarFailed, setAvatarFailed] = useState(false);
    const onFetchStateChangeRef = useRef(onFetchStateChange);
    onFetchStateChangeRef.current = onFetchStateChange;

    useEffect(() => {
        setAvatarFailed(false);
    }, [profile?.avatar]);

    useEffect(() => {
        if (!username || username.trim().length < 2) {
            setProfile(null);
            setLoading(false);
            setFetchError(null);
            onFetchStateChangeRef.current?.({ loading: false, error: null, errorState: null, profile: null });
            return;
        }

        // If we already have a valid profile matching the handle, reuse it immediately
        if (
            initialProfile && matchesPortalProfileIdentity(initialProfile, portalId, username)
        ) {
            setProfile(initialProfile);
            setLoading(false);
            setFetchError(null);
            onFetchStateChangeRef.current?.({ loading: false, error: null, errorState: null, profile: initialProfile });
            return;
        }

        let isMounted = true;
        const controller = new AbortController();

        // Clear the previous identity and error before typing debounce begins.
        setProfile(null);
        setLoading(true);
        setFetchError(null);
        onFetchStateChangeRef.current?.({ loading: true, error: null, errorState: null, profile: null });

        const fetchDetails = async () => {
            setLoading(true);
            setFetchError(null);
            onFetchStateChangeRef.current?.({ loading: true, error: null, errorState: null, profile: null });

            const endpoints = [buildApiUrl(`/api/portals/fetch?portal=${encodeURIComponent(portalId)}&username=${encodeURIComponent(username)}`)];

            let data: PortalProfileData | null = null;
            let normalizedError: NormalizedPortalError | null = null;

            for (const url of endpoints) {
                try {
                    const res = await fetch(url, {
                        signal: controller.signal,
                    });
                    if (res.ok) {
                        const json = await res.json();
                        if (json && matchesPortalProfileIdentity(json, portalId, username)) {
                            data = json;
                            break;
                        }
                    } else {
                        const errJson = await res.json().catch(() => ({}));
                        normalizedError = normalizePortalError(res.status, errJson, config?.name || portalId);
                        break;
                    }
                } catch (err: any) {
                    if (err?.name === "AbortError") {
                        // Request cancelled; don't update state
                        return;
                    }
                    normalizedError = normalizePortalError(0, { message: err?.message }, config?.name || portalId);
                    continue;
                }
            }

            if (!isMounted) return;

            if (data && data.success) {
                setProfile(data);
                setFetchError(null);
                onFetchStateChangeRef.current?.({ loading: false, error: null, errorState: null, profile: data });
            } else {
                const finalErr = normalizedError || normalizePortalError(404, null, config?.name || portalId);
                setProfile(null);
                setFetchError(finalErr.message);
                onFetchStateChangeRef.current?.({
                    loading: false,
                    error: finalErr.message,
                    errorState: finalErr,
                    profile: null,
                });
            }
            setLoading(false);
        };

        // Debounce fetch slightly to wait for typing pause
        const timer = setTimeout(fetchDetails, 450);

        return () => {
            isMounted = false;
            clearTimeout(timer);
            controller.abort();
        };
    }, [portalId, username, config?.name, initialProfile]);

    if (!username || username.trim().length < 2) {
        return null;
    }

    // Loading State
    if (loading) {
        return (
            <div className="mt-3 rounded-xl border-2 border-black bg-[#FAF6EE] p-3.5 text-black shadow-[2px_2px_0px_#000] animate-pulse">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="h-11 w-11 rounded-lg border-2 border-black bg-neutral-200 shrink-0" />
                        <div className="space-y-2 min-w-0">
                            <div className="h-3.5 w-28 rounded bg-neutral-300" />
                            <div className="h-2.5 w-20 rounded bg-neutral-200" />
                        </div>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-black uppercase text-black border-2 border-black bg-white px-3 py-1.5 rounded-lg shadow-[1.5px_1.5px_0px_#000]">
                        <span className="w-3.5 h-3.5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                        <span>Loading account...</span>
                    </div>
                </div>
            </div>
        );
    }

    // If fetch failed or user does not exist on platform, DO NOT SHOW THE CARD AT ALL
    if (fetchError || !profile || !matchesPortalProfileIdentity(profile, portalId, username)) {
        return null;
    }

    return (
        <div className="mt-3 rounded-xl border-2 border-black bg-[#FAF6EE] p-3.5 sm:p-4 text-black shadow-[3px_3px_0px_#000] transition-all duration-200 animate-fadeIn">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                {/* Left: Avatar with Portal Badge + User Details + Stats */}
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                    {/* Avatar with Platform Mini Badge at bottom-right */}
                    <div className="relative flex-shrink-0">
                        <div
                            className="h-11 w-11 sm:h-12 sm:w-12 rounded-lg border-2 border-black p-0.5 bg-white shadow-[2px_2px_0px_#000] flex items-center justify-center overflow-hidden"
                        >
                            {!avatarFailed && profile.avatar && profile.avatar.trim().length > 5 && !profile.avatar.includes("ui-avatars.com") ? (
                                <img
                                    src={profile.avatar.trim()}
                                    alt={profile.name || username}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full rounded-md object-cover"
                                    onError={() => setAvatarFailed(true)}
                                />
                            ) : (
                                <div className="w-full h-full rounded-md bg-white flex items-center justify-center p-2 text-black">
                                    {getPortalIcon(portalId, "w-full h-full object-contain")}
                                </div>
                            )}
                        </div>
                        {/* Mini portal badge in the bottom-right corner */}
                        {!avatarFailed && profile.avatar && profile.avatar.trim().length > 5 && !profile.avatar.includes("ui-avatars.com") && (
                            <div
                                className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-md bg-white p-0.5 shadow-[1px_1px_0px_#000] border-2 border-black"
                            >
                                {getPortalIcon(portalId, "h-3.5 w-3.5")}
                            </div>
                        )}
                    </div>

                    {/* Info and Stats Pills */}
                    <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-x-2 gap-y-0.5 flex-wrap">
                            <h4 className="text-sm sm:text-base font-semibold text-black tracking-tight leading-tight break-words">
                                {profile.name}
                            </h4>
                            <span className="text-xs font-mono font-bold text-neutral-600 break-all">
                                @{profile.username}
                            </span>
                        </div>

                        {/* Stats Tags Row */}
                        {profile.stats && profile.stats.length > 0 && (
                            <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                {profile.stats.map((st, idx) => (
                                    <span
                                        key={idx}
                                        className="inline-flex items-center rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-black border border-black/40"
                                    >
                                        {st.value}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {/* Right: Clear Confirmation Action */}
                <div className="flex flex-col sm:items-end gap-1.5 flex-shrink-0 pt-2.5 sm:pt-0 border-t border-black/15 sm:border-t-0">
                    {!isConnected ? (
                        <>
                            <span className="text-[11px] font-bold text-neutral-600 sm:text-right">
                                Confirm this is your profile
                            </span>
                            <button
                                type="button"
                                onClick={() =>
                                    onConnect({
                                        ...profile,
                                        verified: false,
                                        ownershipStatus: "CONNECTED_UNVERIFIED",
                                    })
                                }
                                className="w-full sm:w-auto min-h-[42px] flex items-center justify-center gap-1.5 rounded-lg border-2 border-black bg-[#a2ff86] hover:bg-[#92f574] px-4 py-2 text-xs sm:text-sm font-black uppercase tracking-wide text-black shadow-[2.5px_2.5px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] active:shadow-none cursor-pointer transition-all"
                            >
                                <svg className="h-4 w-4 stroke-[3]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <polyline points="20 6 9 17 4 12" />
                                </svg>
                                <span>Connect Account</span>
                            </button>
                        </>
                    ) : (
                        <div className="flex items-center justify-end gap-2">
                            <div className="flex items-center gap-1.5 rounded-lg bg-[#a2ff86] border-2 border-black px-3 py-1.5 text-xs font-black uppercase text-black shadow-[2px_2px_0px_#000]">
                                <svg className="h-3.5 w-3.5 stroke-[3] text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <polyline points="20 6 9 17 4 12" />
                                </svg>
                                <span>Connected</span>
                            </div>
                            <button
                                type="button"
                                onClick={onDisconnect}
                                className="min-h-[38px] text-xs font-bold text-black border-2 border-black bg-white hover:bg-rose-100 rounded-lg px-2.5 py-1.5 shadow-[2px_2px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] active:shadow-none transition-all cursor-pointer"
                                title="Disconnect account"
                            >
                                Disconnect
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
