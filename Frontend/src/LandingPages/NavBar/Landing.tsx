import { educatorApi, useEducatorStatusQuery } from "../../store/educatorApi";
import React, { useState, useRef, useEffect, useCallback, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
    MoreVertical,
    BookOpen,
    Newspaper,
    Bell,
    User,
    ArrowRight,
    ArrowUpRight,
    X,
} from 'lucide-react';
import { useAppSelector, useAppDispatch, fetchUserProfile, clearUser } from '../../store';
import { OrbixLogo } from '../../components/OrbixLogo';
import {
    PixelButton,
    type PixelButtonAnimation,
    type PixelButtonColor,
} from '../../components/buttons';
import {
    deleteNotification,
    fetchNotifications,
    fetchUnreadNotificationCount,
    type UserNotification,
} from '../../utils/profileApi';
import { DEFAULT_AVATAR_URL } from '../../utils/avatarConstants';
import { beginSignOut } from '../../api/authRequests';
import { educatorRequest } from '../../api/educatorApi';
import { buildApiUrl } from '../../api/apiClient';
import { useToast } from '../../context/ToastContext';
import type { ClubInboxPreviewItem, CreatorAnnouncementPreviewItem } from './NavAccountDropdown';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

import { isApprovedClubAccount, resolveNavAccountKind } from './navAccountConfig';

// Only authenticated users opening the menu need its account-specific UI.
const NavAccountPanel = lazyWithRetry(() => import('./NavAccountDropdown').then(module => ({ default: module.NavAccountPanel })));

export interface NavItem {
    id: string;
    title: string;
    icon: React.ReactNode;
    dropdown?: boolean;
}

const NAV_ITEMS: NavItem[] = [
    {
        id: 'developers',
        title: 'Developers',
        dropdown: false,
        icon: (
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="16 18 22 12 16 6" />
                <polyline points="8 6 2 12 8 18" />
            </svg>
        ),
    },
    {
        id: 'clubs',
        title: 'Clubs',
        dropdown: false,
        icon: (
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
        ),
    },
    {
        id: 'docs',
        title: 'Docs',
        dropdown: false,
        icon: (
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                <line x1="8" y1="7" x2="16" y2="7" />
                <line x1="8" y1="11" x2="14" y2="11" />
            </svg>
        ),
    },
    {
        id: 'blogs',
        title: 'Blogs',
        dropdown: true,
        icon: (
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 20H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1m2 13a2 2 0 0 1-2-2V7m2 13a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
            </svg>
        ),
    },
];

interface NavBarProps {
    activeTab?: string;
    onTabChange?: (tabId: string) => void;
}

function formatRelativeTime(dateString: string): string {
    try {
        const date = new Date(dateString);
        const now = new Date();
        const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

        if (diffInSeconds < 60) return "Just now";
        if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
        if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
        if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)}d ago`;
        return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    } catch {
        return "";
    }
}

const NavBar: React.FC<NavBarProps> = ({ activeTab: externalActiveTab, onTabChange }) => {
    const navigate = useNavigate();
    const location = useLocation();
    // Auto-detect route if activeTab is not explicitly specified
    let detectedTab: string | null = null;
    if (location.pathname === '/clubs' || location.pathname.startsWith('/clubs')) {
        detectedTab = 'clubs';
    } else if (location.pathname === '/' || location.pathname === '') {
        detectedTab = 'developers';
    } else if (location.pathname.startsWith('/docs')) {
        detectedTab = 'docs';
    } else if (location.pathname.startsWith('/blog') || location.pathname.startsWith('/blogs')) {
        detectedTab = 'blogs';
    }

    const [tabSelection, setTabSelection] = useState<{ path: string; tab: string | null } | null>(null);
    const [hoveredTab, setHoveredTab] = useState<string | null>(null);
    const [openDropdown, setOpenDropdown] = useState<string | null>(null);
    const [isClickOpen, setIsClickOpen] = useState(false);
    const dropdownTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
    const navRef = useRef<HTMLElement>(null);

    // Account & Mobile Navigation / Notifications State
    const [accountMenuState, setAccountMenuState] = useState<{ path: string; open: boolean }>({
        path: location.pathname,
        open: false,
    });
    const [mobileMenuState, setMobileMenuState] = useState<{ path: string; open: boolean }>({
        path: location.pathname,
        open: false,
    });
    const [isNotificationsExpanded, setIsNotificationsExpanded] = useState(false);
    const [unreadCount, setUnreadCount] = useState<number>(0);
    const [accountNotifications, setAccountNotifications] = useState<UserNotification[]>([]);
    const [clubInboxItems, setClubInboxItems] = useState<ClubInboxPreviewItem[]>([]);
    const [creatorAnnouncements, setCreatorAnnouncements] = useState<CreatorAnnouncementPreviewItem[]>([]);
    const [loadingAccountUpdates, setLoadingAccountUpdates] = useState(false);
    const [deletingNotificationId, setDeletingNotificationId] = useState<string | null>(null);
    const [signingOut, setSigningOut] = useState(false);
    const toast = useToast();

    const isAccountMenuOpen = accountMenuState.path === location.pathname && accountMenuState.open;
    const isMobileMenuOpen = mobileMenuState.path === location.pathname && mobileMenuState.open;
    const setIsAccountMenuOpen = useCallback(
        (next: boolean | ((prev: boolean) => boolean)) => {
            setAccountMenuState((prev) => {
                const currentOpen = prev.path === location.pathname && prev.open;
                const resolved = typeof next === "function" ? next(currentOpen) : next;
                return { path: location.pathname, open: resolved };
            });
        },
        [location.pathname]
    );
    const setIsMobileMenuOpen = useCallback(
        (next: boolean | ((prev: boolean) => boolean)) => {
            setMobileMenuState((prev) => {
                const currentOpen = prev.path === location.pathname && prev.open;
                const resolved = typeof next === "function" ? next(currentOpen) : next;
                return { path: location.pathname, open: resolved };
            });
        },
        [location.pathname]
    );

    const internalActiveTab = tabSelection?.path === location.pathname ? tabSelection.tab : detectedTab;
    const activeTab = externalActiveTab !== undefined ? externalActiveTab : internalActiveTab;

    const { user, loading, isAuthenticated, currentRequestId } = useAppSelector((state) => state.user);
    const dispatch = useAppDispatch();
    const [openingWorkspace, setOpeningWorkspace] = useState(false);
    const openingRef = useRef(false);

    // Track online connectivity to prevent treating past cached data as active sessions when offline
    const [isOnline, setIsOnline] = useState<boolean>(
        typeof navigator === "undefined" ? true : navigator.onLine
    );

    useEffect(() => {
        const handleOnline = () => setIsOnline(true);
        const handleOffline = () => setIsOnline(false);
        window.addEventListener("online", handleOnline);
        window.addEventListener("offline", handleOffline);
        return () => {
            window.removeEventListener("online", handleOnline);
            window.removeEventListener("offline", handleOffline);
        };
    }, []);

    // Revalidate active JWT sessions on returning to the landing page and periodically.
    useEffect(() => {
        if (!isAuthenticated || !isOnline) return;
        const verify = () => {
            if (!openingRef.current && document.visibilityState === "visible") {
                void dispatch(fetchUserProfile());
            }
        };
        const timer = window.setInterval(verify, 60_000);
        window.addEventListener("focus", verify);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", verify);
        };
    }, [dispatch, isAuthenticated, isOnline]);

    // Strict account verification: Logged in and workspace redirection ONLY occurs when account is verified by server
    const verifyingSession = loading || Boolean(currentRequestId);
    const isLoggedIn = Boolean(isAuthenticated && user && isOnline && !verifyingSession);
    const currentUser = isLoggedIn ? user : null;
    const creatorSession = useEducatorStatusQuery(undefined, {
        skip: !isOnline || verifyingSession || isLoggedIn, refetchOnMountOrArgChange: true, refetchOnFocus: true, pollingInterval: 60_000,
    });
    const creator = isOnline && !verifyingSession && !isLoggedIn && !creatorSession.isFetching && creatorSession.isSuccess && !creatorSession.isError ? creatorSession.currentData : undefined;
    const hasWorkspace = isLoggedIn || Boolean(creator);
    const workspaceLoading = openingWorkspace || verifyingSession || (!isLoggedIn && creatorSession.isFetching);
    const accountKind = resolveNavAccountKind({
        isLoggedIn,
        accountType: currentUser?.accountType,
        hasCreator: Boolean(creator),
    });
    const isApprovedClub = isApprovedClubAccount(currentUser);
    const activeClubId = currentUser?.verifiedClub?.id || currentUser?.clubId;
    const visibleUnreadCount = accountKind ? unreadCount : 0;

    // Unread count synchronization for desktop & mobile menu badge across all 3 account types
    const updateUnreadCount = useCallback(async () => {
        if (!accountKind || !isOnline) {
            return;
        }
        try {
            if (accountKind === "club" && isApprovedClub) {
                const queryParam = activeClubId ? `?clubId=${encodeURIComponent(activeClubId)}` : "";
                const res = await fetch(buildApiUrl(`/club/inbox/unread-count${queryParam}`), {
                    credentials: "include",
                });
                if (res.ok) {
                    const data = await res.json();
                    setUnreadCount(Number(data?.counts?.unreadCount) || 0);
                }
                return;
            }
            if (accountKind === "creator") {
                const res = await fetch(buildApiUrl("/announcements/official"), {
                    method: "GET",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Orbix-Educator": "1",
                    },
                });
                if (res.ok) {
                    const data = await res.json();
                    setUnreadCount(Number(data?.unreadCount) || 0);
                }
                return;
            }
            const count = await fetchUnreadNotificationCount();
            setUnreadCount(count);
        } catch {
            // background poll silent catch
        }
    }, [accountKind, isApprovedClub, isOnline, activeClubId]);

    useEffect(() => {
        if (!accountKind) {
            return;
        }
        const initialTimer = window.setTimeout(() => {
            void updateUnreadCount();
        }, 0);

        const interval = window.setInterval(() => {
            void updateUnreadCount();
        }, 25000);
        const onSync = () => {
            void updateUnreadCount();
        };

        window.addEventListener("focus", onSync);
        window.addEventListener("orbix_notifications_updated", onSync);

        return () => {
            window.clearTimeout(initialTimer);
            window.clearInterval(interval);
            window.removeEventListener("focus", onSync);
            window.removeEventListener("orbix_notifications_updated", onSync);
        };
    }, [accountKind, updateUnreadCount]);

    // Close menus when clicking outside or pressing Escape
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (navRef.current && !navRef.current.contains(e.target as Node)) {
                setOpenDropdown(null);
                setIsClickOpen(false);
                setIsAccountMenuOpen(false);
                setIsMobileMenuOpen(false);
                setIsNotificationsExpanded(false);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setOpenDropdown(null);
                setIsClickOpen(false);
                setIsAccountMenuOpen(false);
                setIsMobileMenuOpen(false);
                setIsNotificationsExpanded(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [setIsAccountMenuOpen, setIsMobileMenuOpen]);

    // Close mobile menu on desktop resize and account menu on mobile resize
    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth >= 768) {
                setIsMobileMenuOpen(false);
            } else {
                setIsAccountMenuOpen(false);
            }
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, [setIsAccountMenuOpen, setIsMobileMenuOpen]);

    const handleTabClick = (tabId: string) => {
        setTabSelection({ path: location.pathname, tab: tabId });
        onTabChange?.(tabId);

        setIsClickOpen(false);
        setOpenDropdown(null);

        if (tabId === 'developers') {
            navigate('/');
            return;
        }

        if (tabId === 'clubs') {
            navigate('/clubs');
            return;
        }

        if (tabId === 'blogs') {
            navigate('/blogs');
            return;
        }

        if (tabId === 'docs') {
            navigate('/docs');
            return;
        }
    };

    const isClubAccount = currentUser?.accountType === "club";

    const displayName = creator?.creatorName || (isClubAccount
        ? (currentUser?.verifiedClub?.name || currentUser?.clubName || currentUser?.application?.clubName || currentUser?.firstName || currentUser?.username || "Club")
        : (currentUser?.firstName
            ? `${currentUser.firstName} ${currentUser.lastName || ""}`.trim()
            : currentUser?.username || "Developer"));

    const legacyUserFields = currentUser as (typeof currentUser & {
        verifiedClub?: { logo_url?: string | null } | null;
        photo_url?: string | null;
        avatar_url?: string | null;
        avatar?: string | null;
    }) | null;

    const avatarSrc = creator?.avatarUrl || (isClubAccount && currentUser?.verifiedClub?.logoUrl)
        || (isClubAccount && legacyUserFields?.verifiedClub?.logo_url)
        || currentUser?.photoUrl
        || currentUser?.avatarUrl
        || legacyUserFields?.photo_url
        || legacyUserFields?.avatar_url
        || legacyUserFields?.avatar
        || DEFAULT_AVATAR_URL;

    // Stage-aware visual & animation config for the primary Sign in / Workspace PixelButton
    const workspaceButtonTheme: {
        color: PixelButtonColor;
        animation: PixelButtonAnimation;
        isLight: boolean;
        title: string;
    } = !isOnline && !hasWorkspace
        ? {
            color: "red",
            animation: "sparkle",
            isLight: false,
            title: "Offline - Sign in to Orbix",
        }
        : accountKind === "creator"
        ? {
            color: "purple",
            animation: "orbit",
            isLight: false,
            title: workspaceLoading ? "Verifying your session" : `${displayName} - Open Creator Studio`,
        }
        : accountKind === "club"
        ? isApprovedClub
            ? {
                color: "green",
                animation: "wave",
                isLight: false,
                title: workspaceLoading ? "Verifying your session" : `${displayName} - Open Club Workspace`,
            }
            : {
                color: "yellow",
                animation: "aurora",
                isLight: true,
                title: workspaceLoading ? "Verifying your session" : `${displayName} - Check Club Review Status`,
            }
        : accountKind === "personal"
        ? {
            color: "black",
            animation: "sparkle",
            isLight: false,
            title: workspaceLoading ? "Verifying your session" : `${displayName} - Open Workspace`,
        }
        : {
            color: "blue",
            animation: "gather",
            isLight: false,
            title: workspaceLoading ? "Verifying your session" : "Sign in to Orbix",
        };

    const handleWorkspaceClick = async (e: React.MouseEvent) => {
        e.preventDefault();
        if (workspaceLoading || openingRef.current) return;
        if (!hasWorkspace) {
            navigate("/auth/signin");
            return;
        }
        openingRef.current = true;
        setOpeningWorkspace(true);
        try {
            if (creator) {
                await creatorSession.refetch().unwrap();
                // A fresh document also avoids stale lazy chunks after a deployment.
                window.location.assign("/educator");
                return;
            }
            const verified = await dispatch(fetchUserProfile({ force: true })).unwrap();
            const destination = verified.accountType === "club"
                ? (verified.clubStatus === "approved" || verified.verifiedClub ? "/club/dashboard" : "/club/status")
                : "/dashboard";
            window.location.assign(destination);
        } catch {
            navigate(creator ? "/auth/signin?tab=educator" : isClubAccount ? "/auth/signin?tab=club" : "/auth/signin");
        } finally {
            openingRef.current = false;
            setOpeningWorkspace(false);
        }
    };

    const handleMouseEnterTab = (tabId: string) => {
        if (dropdownTimeout.current) clearTimeout(dropdownTimeout.current);
        setHoveredTab(tabId);
        if (tabId === 'blogs') {
            setIsAccountMenuOpen(false);
            setOpenDropdown('blogs');
        } else {
            setOpenDropdown(null);
        }
    };

    const handleMouseLeaveTab = () => {
        setHoveredTab(null);
        if (isClickOpen) return;
        if (dropdownTimeout.current) clearTimeout(dropdownTimeout.current);
        dropdownTimeout.current = setTimeout(() => {
            setOpenDropdown(null);
        }, 280);
    };

    const handleMouseEnterDropdown = () => {
        if (dropdownTimeout.current) clearTimeout(dropdownTimeout.current);
    };

    const handleMouseLeaveDropdown = () => {
        if (isClickOpen) return;
        if (dropdownTimeout.current) clearTimeout(dropdownTimeout.current);
        dropdownTimeout.current = setTimeout(() => {
            setOpenDropdown(null);
        }, 250);
    };

    const toggleAccountMenu = () => {
        setOpenDropdown(null);
        setIsClickOpen(false);
        setIsMobileMenuOpen(false);
        setIsAccountMenuOpen((prev) => !prev);
    };

    const toggleMobileMenu = () => {
        setOpenDropdown(null);
        setIsClickOpen(false);
        setIsAccountMenuOpen(false);
        setIsMobileMenuOpen((prev) => !prev);
    };

    const handleToggleNotifications = async () => {
        const nextState = !isNotificationsExpanded;
        setIsNotificationsExpanded(nextState);

        if (!nextState || !accountKind) return;

        setLoadingAccountUpdates(true);
        try {
            if (accountKind === "club" && isApprovedClub) {
                const res = await fetch(buildApiUrl("/club/inbox?filter=inbox"), {
                    credentials: "include",
                });
                const data = await res.json().catch(() => null);
                if (data?.success && Array.isArray(data.conversations)) {
                    setClubInboxItems(data.conversations);
                    const unread = (data.conversations as Array<{ isReadByClub?: boolean; isMuted?: boolean }>)
                        .filter((c) => !c.isReadByClub && !c.isMuted).length;
                    setUnreadCount(unread);
                }
            } else if (accountKind === "creator") {
                const res = await fetch(buildApiUrl("/announcements/official"), {
                    method: "GET",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Orbix-Educator": "1",
                    },
                });
                const data = await res.json().catch(() => null);
                if (data?.success && Array.isArray(data.announcements)) {
                    setCreatorAnnouncements(data.announcements);
                    setUnreadCount(Number(data.unreadCount) || 0);
                }
            } else {
                const res = await fetchNotifications(true);
                setAccountNotifications(res.notifications || []);
                setUnreadCount(res.unreadCount || 0);
                if (typeof window !== "undefined") {
                    window.dispatchEvent(new Event("orbix_notifications_updated"));
                }
            }
        } catch (err) {
            console.error("Failed to fetch account updates:", err);
        } finally {
            setLoadingAccountUpdates(false);
        }
    };

    const handleDeleteNotification = async (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        setDeletingNotificationId(id);
        try {
            const success = await deleteNotification(id);
            if (success) {
                setAccountNotifications((prev) => prev.filter((n) => n.id !== id));
                if (typeof window !== "undefined") {
                    window.dispatchEvent(new Event("orbix_notifications_updated"));
                }
            }
        } catch (err) {
            console.error("Failed to delete notification:", err);
        } finally {
            setDeletingNotificationId(null);
        }
    };

    const handleNavigateFromMenu = (path: string) => {
        setIsAccountMenuOpen(false);
        setIsMobileMenuOpen(false);
        setIsNotificationsExpanded(false);
        navigate(path);
    };

    const handleSignOut = async () => {
        if (signingOut || !accountKind) return;
        if (accountKind === "creator") {
            setSigningOut(true);
            try {
                await educatorRequest("/signout", {});
                dispatch(educatorApi.util.resetApiState());
                setIsAccountMenuOpen(false);
                setIsMobileMenuOpen(false);
                setIsNotificationsExpanded(false);
                setCreatorAnnouncements([]);
                setUnreadCount(0);
                toast.success("Signed out of your creator account.");
            } catch (error) {
                void toast.handleError(error, "Could not sign out. Please try again.");
            } finally {
                setSigningOut(false);
            }
            return;
        }

        const revocation = beginSignOut();
        dispatch(clearUser());
        setIsAccountMenuOpen(false);
        setIsMobileMenuOpen(false);
        setIsNotificationsExpanded(false);
        setAccountNotifications([]);
        setClubInboxItems([]);
        setUnreadCount(0);
        toast.success("Signed out of your Orbix account.");
        void revocation.catch((error) => console.warn("[Auth]", error.message));
    };

    return (
        <header className="fixed top-3 sm:top-6 left-0 right-0 z-50 flex justify-center px-2 sm:px-4 pointer-events-none">
            <nav
                ref={navRef}
                aria-label="Main Navigation"
                className="w-[96%] sm:w-[95%] md:w-[96%] lg:w-[88%] xl:w-[80%] max-w-5xl pointer-events-auto relative flex items-center justify-between gap-1 sm:gap-2 lg:gap-2.5 p-1 pl-2 sm:pl-3 lg:pl-4 pr-1 sm:pr-2 lg:pr-2.5 rounded-full bg-white border-2 border-black shadow-[3px_3px_0px_#000] sm:shadow-[4px_4px_0px_#000] transition-colors duration-300 h-[50px] sm:h-[52px] lg:h-[54px]"
            >
                {/* Brand Logo & Title */}
                <Link
                    to="/"
                    className="flex items-center gap-1.5 sm:gap-2 lg:gap-2.5 py-1 mr-1 sm:mr-1.5 lg:mr-2 group focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 hover:opacity-85 transition-opacity shrink-0"
                >
                    <OrbixLogo className="w-7 h-7 sm:w-8 sm:h-8 lg:w-9 lg:h-9 text-black group-hover:scale-105 transition-transform flex-shrink-0" />
                    <span className="font-black text-lg sm:text-xl md:text-xl lg:text-2xl tracking-tight text-black leading-none">
                        Orbix
                    </span>
                </Link>

                {/* Navigation Items with Animated Slider (Desktop Only) */}
                <div className="hidden md:flex items-center gap-0.5 lg:gap-1 shrink-0">
                    {NAV_ITEMS.map((item) => {
                        const isRouteActive = activeTab === item.id;
                        const isHovered = hoveredTab === item.id;
                        // Blogs is selected when active or when dropdown is open/hovered
                        const isBlogsHovered = item.id === 'blogs' && (isHovered || openDropdown === 'blogs');
                        const isSelected = item.id === 'blogs' ? (isBlogsHovered || isRouteActive) : isRouteActive;

                        return (
                            <div
                                key={item.id}
                                className="relative flex items-center h-full"
                                onMouseEnter={() => handleMouseEnterTab(item.id)}
                                onMouseLeave={handleMouseLeaveTab}
                            >
                                <button
                                    id={`nav-item-${item.id}`}
                                    type="button"
                                    onClick={() => handleTabClick(item.id)}
                                    className={`relative z-10 flex items-center h-[34px] sm:h-[36px] lg:h-[40px] px-2 md:px-2.5 lg:px-4 rounded-full text-xs lg:text-sm transition-colors duration-200 focus:outline-none select-none cursor-pointer ${isSelected
                                        ? 'text-white font-semibold'
                                        : isHovered
                                            ? 'text-neutral-950 font-medium'
                                            : 'text-neutral-600 hover:text-neutral-950'
                                        }`}
                                >
                                    {/* Active sliding pill indicator */}
                                    {isSelected && (
                                        <motion.div
                                            layoutId="active-nav-pill"
                                            className="absolute inset-0 bg-neutral-950 rounded-full shadow-[0_2px_12px_rgba(0,0,0,0.22)] -z-10"
                                            transition={{
                                                type: 'spring',
                                                stiffness: 420,
                                                damping: 30,
                                            }}
                                        />
                                    )}

                                    {/* Light hover shader */}
                                    {!isSelected && isHovered && (
                                        <motion.div
                                            layoutId="hover-nav-pill"
                                            className="absolute inset-0 bg-neutral-100 rounded-full border border-black/5 -z-10 pointer-events-none"
                                            transition={{
                                                type: 'spring',
                                                stiffness: 400,
                                                damping: 28,
                                                mass: 0.65,
                                            }}
                                        />
                                    )}

                                    <div className="flex items-center gap-1 lg:gap-2">
                                        {/* Item Icon */}
                                        <span className={`transition-colors duration-200 ${isSelected ? 'text-white' : isHovered ? 'text-neutral-950' : 'text-neutral-500'}`}>
                                            {item.icon}
                                        </span>

                                        {/* Item Title */}
                                        <span>{item.title}</span>

                                        {/* Dropdown Chevron if item has dropdown */}
                                        {item.dropdown && (
                                            <svg
                                                className={`w-3 h-3 transition-transform duration-200 ${openDropdown === item.id ? 'rotate-180' : ''
                                                    } ${isSelected ? 'text-white' : isHovered ? 'text-neutral-950' : 'text-neutral-500'}`}
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="2.2"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            >
                                                <polyline points="6 9 12 15 18 9" />
                                            </svg>
                                        )}
                                    </div>
                                </button>
                            </div>
                        );
                    })}
                </div>

                {/* Right Action Buttons */}
                <div className="flex items-center gap-1 sm:gap-2 lg:gap-2.5 ml-auto shrink-0">
                    {/* Logged-in Three-Dots Vertical Account & Notifications Menu Trigger (Desktop Only, left of Workspace) */}
                    {hasWorkspace && accountKind && (
                        <button
                            type="button"
                            onClick={toggleAccountMenu}
                            aria-label={`Open ${accountKind} account menu${visibleUnreadCount > 0 ? ` (${visibleUnreadCount} unread)` : ""}`}
                            aria-expanded={isAccountMenuOpen}
                            aria-haspopup="menu"
                            className={`hidden md:flex relative items-center justify-center min-w-[28px] min-h-[36px] w-7 h-9 lg:w-8 lg:h-10 p-0 bg-transparent border-0 shadow-none rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-1 transition-colors duration-150 cursor-pointer shrink-0 ${isAccountMenuOpen
                                ? "text-black"
                                : "text-neutral-800 hover:text-black"
                                }`}
                            title="Account menu, notifications & quick links"
                        >
                            <MoreVertical
                                className={`w-[18px] h-[18px] lg:w-5 lg:h-5 stroke-[2.5] transition-transform duration-150 ${isAccountMenuOpen ? "scale-110" : ""}`}
                                aria-hidden="true"
                            />
                            {visibleUnreadCount > 0 && (
                                <span className="absolute top-0 -right-1 z-10 flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[9px] font-black leading-none text-black bg-[#FFE566] rounded-full border-2 border-black shadow-[1.5px_1.5px_0px_#000] pointer-events-none select-none">
                                    {visibleUnreadCount > 99 ? "99+" : visibleUnreadCount}
                                </span>
                            )}
                        </button>
                    )}

                    {/* Mobile Three-Dots Overflow Menu Trigger (Mobile Only, directly left of Workspace / Sign in button) */}
                    <button
                        type="button"
                        onClick={toggleMobileMenu}
                        aria-label="Toggle navigation menu"
                        aria-expanded={isMobileMenuOpen}
                        className={`md:hidden relative flex items-center justify-center min-w-[32px] min-h-[36px] w-8 h-9 p-0 bg-transparent border-0 shadow-none rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-1 transition-colors duration-150 cursor-pointer shrink-0 ${isMobileMenuOpen
                            ? "text-black"
                            : "text-neutral-800 hover:text-black"
                            }`}
                        title="Open menu (Docs, Blogs, Notifications)"
                    >
                        <MoreVertical
                            className={`w-[18px] h-[18px] stroke-[2.5] transition-transform duration-150 ${isMobileMenuOpen ? "scale-110" : ""}`}
                            aria-hidden="true"
                        />
                        {hasWorkspace && visibleUnreadCount > 0 && (
                            <span className="absolute top-0.5 right-0.5 flex h-2.5 w-2.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-600 border border-black" />
                            </span>
                        )}
                    </button>

                    {/* Primary CTA Button: Workspace (with Avatar when logged in) or Sign in (when logged out) */}
                    <PixelButton
                        type="button"
                        size="nav"
                        surface="brutal"
                        color={workspaceButtonTheme.color}
                        animation={workspaceButtonTheme.animation}
                        twinkling={workspaceLoading}
                        loading={workspaceLoading}
                        onClick={handleWorkspaceClick}
                        title={workspaceButtonTheme.title}
                        className={`mr-0.5 sm:mr-1 ${hasWorkspace ? "pl-1.5 sm:pl-2 pr-2.5 sm:pr-3 lg:pr-3.5" : "pl-3.5 sm:pl-4 lg:pl-[18px] pr-2.5 sm:pr-3 lg:pr-3.5"}`}
                        iconLeft={
                            hasWorkspace ? (
                                <img
                                    src={avatarSrc}
                                    alt={displayName}
                                    onError={(e) => {
                                        (e.target as HTMLImageElement).src = DEFAULT_AVATAR_URL;
                                    }}
                                    className={`w-5 h-5 sm:w-6 sm:h-6 lg:w-7 lg:h-7 rounded-full object-cover shadow-xs flex-shrink-0 ring-1 ${
                                        workspaceButtonTheme.isLight ? "ring-black/25" : "ring-white/25"
                                    }`}
                                />
                            ) : undefined
                        }
                        iconRight={
                            <span
                                className={`ml-1 sm:ml-1.5 w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center transition-transform duration-200 flex-shrink-0 ${
                                    workspaceButtonTheme.isLight ? "bg-black/10" : "bg-white/15"
                                } ${workspaceLoading ? "" : "group-hover:translate-x-0.5"}`}
                                aria-hidden="true"
                            >
                                {workspaceLoading ? (
                                    <svg
                                        className="w-3 h-3 animate-spin motion-reduce:[animation-duration:6s] text-current"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                    >
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                                        <path className="opacity-85" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                    </svg>
                                ) : (
                                    <svg
                                        className="w-3 h-3 text-current"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2.5"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    >
                                        <line x1="5" y1="12" x2="19" y2="12" />
                                        <polyline points="12 5 19 12 12 19" />
                                    </svg>
                                )}
                            </span>
                        }
                    >
                        <span>{openingWorkspace ? "Opening…" : workspaceLoading ? "Checking…" : hasWorkspace ? "Workspace" : "Sign in"}</span>
                    </PixelButton>
                </div>

                {/* Mobile Dropdown Menu (Docs, Blogs, Notifications, Demo Profile) */}
                <AnimatePresence>
                    {isMobileMenuOpen && (
                        <div
                            className="absolute top-full left-0 right-0 mt-2.5 z-50 pointer-events-auto md:hidden"
                        >
                            <motion.div
                                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                                className="w-full bg-white text-black rounded-3xl p-3 sm:p-4 border-3 border-black shadow-[6px_6px_0px_#000] space-y-2.5 max-h-[82vh] overflow-y-auto select-none"
                            >
                                {/* Header Row */}
                                <div className="flex items-center justify-between px-1.5 pb-2 border-b-2 border-black/10">
                                    <div className="flex items-center gap-2">
                                        <span className="w-2 h-2 rounded-full bg-[#a2ff86] border border-black animate-pulse" />
                                        <span className="text-[10px] font-mono font-black uppercase tracking-wider text-neutral-600">
                                            Menu & Navigation
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsMobileMenuOpen(false)}
                                        className="p-1 rounded-lg hover:bg-neutral-100 text-neutral-500 hover:text-black cursor-pointer border border-transparent hover:border-black/20"
                                        aria-label="Close menu"
                                    >
                                        <X className="w-3.5 h-3.5 stroke-[2.5]" />
                                    </button>
                                </div>

                                {/* Item 0A: Developers */}
                                <Link
                                    to="/"
                                    onClick={() => setIsMobileMenuOpen(false)}
                                    className={`flex items-center justify-between p-2.5 rounded-2xl border-2 border-black transition-all ${location.pathname === '/'
                                        ? 'bg-[#FFE566] shadow-[2.5px_2.5px_0px_#000]'
                                        : 'bg-[#FAF6EE] hover:bg-[#FFE566]/40 shadow-[2px_2px_0px_#000] active:translate-x-0.5 active:translate-y-0.5'
                                        }`}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-xl bg-white border-2 border-black flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] shrink-0">
                                            <User className="w-4 h-4 text-black stroke-[2.5]" />
                                        </div>
                                        <div className="text-left">
                                            <div className="text-xs font-black text-black flex items-center gap-1.5">
                                                <span>Developers & Showcase</span>
                                                {location.pathname === '/' && (
                                                    <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-black text-[#FFE566] font-mono font-bold">
                                                        ACTIVE
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-[10px] text-neutral-600 font-medium">
                                                Personal profile, portfolio & ratings
                                            </p>
                                        </div>
                                    </div>
                                    <ArrowRight className="w-4 h-4 text-black stroke-[2.5] shrink-0" />
                                </Link>

                                {/* Item 0B: Clubs */}
                                <Link
                                    to="/clubs"
                                    onClick={() => setIsMobileMenuOpen(false)}
                                    className={`flex items-center justify-between p-2.5 rounded-2xl border-2 border-black transition-all ${location.pathname === '/clubs' || location.pathname.startsWith('/clubs')
                                        ? 'bg-[#a2ff86] shadow-[2.5px_2.5px_0px_#000]'
                                        : 'bg-[#FAF6EE] hover:bg-[#a2ff86]/40 shadow-[2px_2px_0px_#000] active:translate-x-0.5 active:translate-y-0.5'
                                        }`}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-xl bg-white border-2 border-black flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] shrink-0">
                                            <svg className="w-4 h-4 text-black" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                                                <circle cx="9" cy="7" r="4" />
                                                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                                                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                                            </svg>
                                        </div>
                                        <div className="text-left">
                                            <div className="text-xs font-black text-black flex items-center gap-1.5">
                                                <span>Clubs & Campus Hub</span>
                                                {(location.pathname === '/clubs' || location.pathname.startsWith('/clubs')) && (
                                                    <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-black text-[#a2ff86] font-mono font-bold">
                                                        ACTIVE
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-[10px] text-neutral-600 font-medium">
                                                Campus chapters, event creation & leader tools
                                            </p>
                                        </div>
                                    </div>
                                    <ArrowRight className="w-4 h-4 text-black stroke-[2.5] shrink-0" />
                                </Link>

                                {/* Item 1: Docs */}
                                <Link
                                    to="/docs"
                                    onClick={() => setIsMobileMenuOpen(false)}
                                    className={`flex items-center justify-between p-2.5 rounded-2xl border-2 border-black transition-all ${location.pathname.startsWith('/docs')
                                        ? 'bg-[#FFE566] shadow-[2.5px_2.5px_0px_#000]'
                                        : 'bg-[#FAF6EE] hover:bg-[#FFE566]/40 shadow-[2px_2px_0px_#000] active:translate-x-0.5 active:translate-y-0.5'
                                        }`}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-xl bg-white border-2 border-black flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] shrink-0">
                                            <BookOpen className="w-4 h-4 text-black stroke-[2.5]" />
                                        </div>
                                        <div className="text-left">
                                            <div className="text-xs font-black text-black flex items-center gap-1.5">
                                                <span>Docs & Architecture</span>
                                                {location.pathname.startsWith('/docs') && (
                                                    <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-black text-[#FFE566] font-mono font-bold">
                                                        ACTIVE
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-[10px] text-neutral-600 font-medium">
                                                Ranking algorithms, formulas & developer playbooks
                                            </p>
                                        </div>
                                    </div>
                                    <ArrowRight className="w-4 h-4 text-black stroke-[2.5] shrink-0" />
                                </Link>

                                {/* Item 2: Blogs */}
                                <Link
                                    to="/blogs"
                                    onClick={() => setIsMobileMenuOpen(false)}
                                    className={`flex items-center justify-between p-2.5 rounded-2xl border-2 border-black transition-all ${location.pathname.startsWith('/blog') || location.pathname.startsWith('/blogs')
                                        ? 'bg-[#a2ff86] shadow-[2.5px_2.5px_0px_#000]'
                                        : 'bg-[#FAF6EE] hover:bg-[#a2ff86]/40 shadow-[2px_2px_0px_#000] active:translate-x-0.5 active:translate-y-0.5'
                                        }`}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-xl bg-white border-2 border-black flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] shrink-0">
                                            <Newspaper className="w-4 h-4 text-black stroke-[2.5]" />
                                        </div>
                                        <div className="text-left">
                                            <div className="text-xs font-black text-black flex items-center gap-1.5">
                                                <span>Blogs & Workbooks</span>
                                                {(location.pathname.startsWith('/blog') || location.pathname.startsWith('/blogs')) && (
                                                    <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-black text-[#a2ff86] font-mono font-bold">
                                                        ACTIVE
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-[10px] text-neutral-600 font-medium">
                                                AWS Launchpad, EC2 guides & tutorials
                                            </p>
                                        </div>
                                    </div>
                                    <ArrowRight className="w-4 h-4 text-black stroke-[2.5] shrink-0" />
                                </Link>

                                {/* Account Section (Logged in: Personal, Club, or Creator) vs Guest Notifications & Demo Profile */}
                                {hasWorkspace && accountKind ? (
                                    <div className="pt-1 border-t-2 border-black/10">
                                        <Suspense fallback={<p role="status" className="p-4 text-sm text-neutral-600">Loading account menu…</p>}>
                                            <NavAccountPanel
                                                accountKind={accountKind}
                                                currentUser={currentUser}
                                                creator={creator}
                                                displayName={displayName}
                                                avatarSrc={avatarSrc}
                                                unreadCount={visibleUnreadCount}
                                                isNotificationsOpen={isNotificationsExpanded}
                                                onToggleNotifications={handleToggleNotifications}
                                                loadingNotifications={loadingAccountUpdates}
                                                notifications={accountNotifications}
                                                clubInboxItems={clubInboxItems}
                                                creatorAnnouncements={creatorAnnouncements}
                                                deletingNotificationId={deletingNotificationId}
                                                onDeleteNotification={handleDeleteNotification}
                                                onNavigatePath={handleNavigateFromMenu}
                                                onCloseMenu={() => setIsMobileMenuOpen(false)}
                                                onSignOut={handleSignOut}
                                                signingOut={signingOut}
                                                formatRelativeTime={formatRelativeTime}
                                                showHeaderBar={false}
                                            />
                                        </Suspense>
                                    </div>
                                ) : (
                                    <>
                                        {/* Guest Notifications Prompt */}
                                        <div className="pt-0.5">
                                            <Link
                                                to="/auth/signin"
                                                onClick={() => setIsMobileMenuOpen(false)}
                                                className="flex items-center justify-between p-2.5 rounded-2xl bg-[#FAF6EE] hover:bg-neutral-100 border-2 border-black shadow-[2px_2px_0px_#000] transition-all"
                                            >
                                                <div className="flex items-center gap-3">
                                                    <div className="w-9 h-9 rounded-xl bg-white border-2 border-black flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] shrink-0">
                                                        <Bell className="w-4 h-4 text-neutral-400 stroke-[2.5]" />
                                                    </div>
                                                    <div className="text-left">
                                                        <div className="text-xs font-black text-black">
                                                            Notifications
                                                        </div>
                                                        <p className="text-[10px] text-neutral-600 font-medium">
                                                            Sign in to view real-time developer notifications
                                                        </p>
                                                    </div>
                                                </div>
                                                <span className="px-2 py-0.5 rounded-full bg-black text-[#a2ff86] text-[10px] font-black border border-black shadow-[1px_1px_0px_#000]">
                                                    Sign In
                                                </span>
                                            </Link>
                                        </div>

                                        {/* Item 4: Demo Profile */}
                                        <Link
                                            to="/profile/u/Vineet-Chandel"
                                            onClick={() => setIsMobileMenuOpen(false)}
                                            className="flex items-center justify-between p-2.5 rounded-2xl bg-white hover:bg-neutral-100 border-2 border-black shadow-[2px_2px_0px_#000] transition-all"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-xl bg-[#38BDF8] border-2 border-black flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] shrink-0">
                                                    <User className="w-4 h-4 text-black stroke-[2.5]" />
                                                </div>
                                                <div className="text-left">
                                                    <div className="text-xs font-black text-black">
                                                        Demo Profile Showcase
                                                    </div>
                                                    <p className="text-[10px] text-neutral-600 font-medium">
                                                        View sample public profile (@Vineet-Chandel)
                                                    </p>
                                                </div>
                                            </div>
                                            <ArrowRight className="w-4 h-4 text-black stroke-[2.5] shrink-0" />
                                        </Link>
                                    </>
                                )}
                            </motion.div>
                        </div>
                    )}
                </AnimatePresence>

                {/* Desktop Redesigned Account, Notifications & Sign-Out Dropdown (All 3 Logins) */}
                <AnimatePresence>
                    {isAccountMenuOpen && hasWorkspace && accountKind && (
                        <div className="hidden md:block absolute top-full right-0 mt-2.5 z-50 pointer-events-auto">
                            <motion.div
                                role="menu"
                                aria-label="Account menu"
                                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                                className="w-[390px] lg:w-[410px] max-w-[calc(100vw-1.5rem)] bg-white text-black rounded-3xl p-3.5 sm:p-4 border-3 border-black shadow-[6px_6px_0px_#000] max-h-[calc(100dvh-5.5rem)] overflow-y-auto select-none"
                            >
                                <Suspense fallback={<p role="status" className="p-4 text-sm text-neutral-600">Loading account menu…</p>}>
                                    <NavAccountPanel
                                        accountKind={accountKind}
                                        currentUser={currentUser}
                                        creator={creator}
                                        displayName={displayName}
                                        avatarSrc={avatarSrc}
                                        unreadCount={visibleUnreadCount}
                                        isNotificationsOpen={isNotificationsExpanded}
                                        onToggleNotifications={handleToggleNotifications}
                                        loadingNotifications={loadingAccountUpdates}
                                        notifications={accountNotifications}
                                        clubInboxItems={clubInboxItems}
                                        creatorAnnouncements={creatorAnnouncements}
                                        deletingNotificationId={deletingNotificationId}
                                        onDeleteNotification={handleDeleteNotification}
                                        onNavigatePath={handleNavigateFromMenu}
                                        onCloseMenu={() => setIsAccountMenuOpen(false)}
                                        onSignOut={handleSignOut}
                                        signingOut={signingOut}
                                        formatRelativeTime={formatRelativeTime}
                                        showHeaderBar
                                    />
                                </Suspense>
                            </motion.div>
                        </div>
                    )}
                </AnimatePresence>

                {/* Full Megamenu Dropdown positioned below the navbar (Desktop Only) */}
                <AnimatePresence>
                    {openDropdown === 'blogs' && (
                        <div
                            className="hidden md:block absolute top-full left-1/2 -translate-x-1/2 pt-2.5 z-50 pointer-events-auto"
                            onMouseEnter={handleMouseEnterDropdown}
                            onMouseLeave={handleMouseLeaveDropdown}
                        >
                            <motion.div
                                initial={{ opacity: 0, y: 10, scale: 0.98 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                                className="w-[860px] max-w-[95vw] bg-white text-black rounded-[24px] sm:rounded-[28px] p-5 sm:p-6 shadow-[8px_8px_0px_#000] border-2 border-black overflow-hidden select-none"
                            >
                                {/* Header Row */}
                                <div className="flex items-center justify-between pb-3 mb-4 border-b-2 border-black/15">
                                    <div className="flex items-center gap-2">
                                        <span className="w-2.5 h-2.5 rounded-full bg-[#a2ff86] border border-black animate-pulse" />
                                        <span className="text-xs font-mono font-black tracking-wider uppercase text-black">
                                            Featured Workshop & Blog
                                        </span>
                                    </div>
                                    <Link
                                        to="/blogs"
                                        onClick={() => { setOpenDropdown(null); setIsClickOpen(false); }}
                                        className="group inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#FAF6EE] hover:bg-[#FFE566] text-black border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer"
                                    >
                                        <span>View All Blogs</span>
                                        <span className="transition-transform group-hover:translate-x-1 font-bold">→</span>
                                    </Link>
                                </div>

                                <div className="grid grid-cols-12 gap-5 sm:gap-6">
                                    {/* Left: Featured AWS Launchpad Blog Card with Cloudinary Banner */}
                                    <div className="col-span-12 lg:col-span-7 flex flex-col">
                                        <Link
                                            to="/blog/aws-sbg-psit/aws-launchpad-2026"
                                            onClick={() => { setOpenDropdown(null); setIsClickOpen(false); }}
                                            className="group flex flex-col h-full rounded-2xl bg-[#FAF6EE] hover:bg-[#FAF6EE]/90 border-2 border-black p-3.5 sm:p-4 shadow-[3px_3px_0px_#000] hover:shadow-[5px_5px_0px_#000] hover:-translate-y-0.5 active:translate-x-0.5 active:translate-y-0.5 transition-all duration-200 cursor-pointer text-left"
                                        >
                                            {/* Cloudinary Banner Image */}
                                            <div className="relative w-full aspect-[16/9] rounded-xl overflow-hidden border-2 border-black bg-black mb-3 shadow-[2px_2px_0px_#000]">
                                                <img
                                                    src="https://res.cloudinary.com/dj0ivep44/image/upload/v1792919453/AWS_EC2_Deployment_Banner_samf2y.png"
                                                    alt="AWS EC2 Deployment Guide Banner"
                                                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                                                />
                                                <div className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-black text-[#a2ff86] border border-black text-[10px] font-mono font-black shadow-[1.5px_1.5px_0px_#000]">
                                                    AWS LAUNCHPAD 2026
                                                </div>
                                            </div>

                                            {/* Tags & Time */}
                                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-2.5">
                                                <span className="text-[10px] font-mono font-black text-black bg-[#FFE566] px-2 py-0.5 rounded-full border border-black shadow-[1px_1px_0px_#000]">
                                                    AWS SBG PSIT
                                                </span>
                                                <span className="text-[10px] font-mono font-bold text-black bg-white px-2 py-0.5 rounded-full border border-black shadow-[1px_1px_0px_#000]">
                                                    ~120 min read
                                                </span>
                                                <span className="text-[10px] font-mono font-black text-black bg-[#a2ff86] px-2 py-0.5 rounded-full border border-black shadow-[1px_1px_0px_#000] ml-auto">
                                                    Beginner Friendly
                                                </span>
                                            </div>

                                            {/* Title & Description */}
                                            <h3 className="text-base sm:text-lg font-semibold text-black group-hover:underline transition-colors leading-snug mb-1.5">
                                                Deploy your first website to AWS
                                            </h3>
                                            <p className="text-xs text-neutral-700 font-medium line-clamp-2 leading-relaxed mb-3.5">
                                                A visual, step-by-step workbook for launching EC2 instances, configuring security groups, setting up Nginx, and deploying production applications.
                                            </p>

                                            {/* Action Button */}
                                            <div className="mt-auto pt-2.5 flex items-center justify-between border-t-2 border-black/15">
                                                <span className="text-xs font-black text-black">
                                                    Start reading guide
                                                </span>
                                                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-black text-[#a2ff86] border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] group-hover:translate-x-0.5 transition-transform">
                                                    <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" />
                                                </span>
                                            </div>
                                        </Link>
                                    </div>

                                    {/* Right: Quick Chapter Links */}
                                    <div className="col-span-12 lg:col-span-5 flex flex-col justify-between gap-2">
                                        <div className="flex items-center justify-between pb-0.5">
                                            <span className="text-xs font-mono font-black uppercase text-black tracking-wider">
                                                Workbook Chapters
                                            </span>
                                            <span className="text-[10px] font-mono font-bold text-neutral-700 bg-[#FAF6EE] px-2 py-0.5 rounded-full border border-black shadow-[1px_1px_0px_#000]">
                                                5 Modules
                                            </span>
                                        </div>

                                        <div className="flex flex-col gap-2 flex-1">
                                            {[
                                                {
                                                    chapter: '01',
                                                    title: 'Architecture & EC2',
                                                    desc: 'Repository to live website & EC2 fundamentals',
                                                    path: '/blog/aws-sbg-psit/aws-launchpad-2026/intro-ec2-architecture',
                                                },
                                                {
                                                    chapter: '02',
                                                    title: 'Step-by-Step Deployment',
                                                    desc: 'Connect, configure Nginx, and deploy web assets',
                                                    path: '/blog/aws-sbg-psit/aws-launchpad-2026/deploy-inspect-and-launch',
                                                },
                                                {
                                                    chapter: '03',
                                                    title: 'Verification Checklist',
                                                    desc: '8-step live deployment verification & validation',
                                                    path: '/blog/aws-sbg-psit/aws-launchpad-2026/verification-checklist',
                                                },
                                                {
                                                    chapter: '04',
                                                    title: 'Troubleshooting Toolkit',
                                                    desc: 'Common error diagnostics and remediation steps',
                                                    path: '/blog/aws-sbg-psit/aws-launchpad-2026/troubleshoot-common-errors',
                                                },
                                                {
                                                    chapter: '05',
                                                    title: 'Independent Challenge',
                                                    desc: 'Build and deploy a second custom project to EC2',
                                                    path: '/blog/aws-sbg-psit/aws-launchpad-2026/challenge-project-two',
                                                },
                                            ].map((ch) => (
                                                <Link
                                                    key={ch.chapter}
                                                    to={ch.path}
                                                    onClick={() => { setOpenDropdown(null); setIsClickOpen(false); }}
                                                    className="p-2.5 rounded-xl bg-[#FAF6EE] hover:bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] hover:-translate-y-0.5 active:translate-x-0.5 active:translate-y-0.5 transition-all text-left group"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <span className="text-[10px] font-mono font-black text-[#a2ff86] bg-black border border-black px-1.5 py-0.5 rounded shrink-0">
                                                                CH {ch.chapter}
                                                            </span>
                                                            <h4 className="text-xs font-semibold text-black group-hover:text-black transition-colors truncate">
                                                                {ch.title}
                                                            </h4>
                                                        </div>
                                                        <span className="text-black font-bold text-xs opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0">
                                                            →
                                                        </span>
                                                    </div>
                                                    <p className="text-[11px] text-neutral-700 font-medium mt-0.5 line-clamp-1">
                                                        {ch.desc}
                                                    </p>
                                                </Link>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        </div>
                    )}
                </AnimatePresence>
            </nav>
        </header>
    );
};

export default NavBar;
