import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Link, useLocation } from "react-router-dom";
import {
    ArrowUpRight,
    Award,
    Bell,
    BookOpen,
    Calendar,
    CalendarDays,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Compass,
    FileText,
    FolderGit2,
    Inbox,
    Laptop,
    Layers,
    LayoutDashboard,
    LogOut,
    Mail,
    Map,
    Megaphone,
    Newspaper,
    Settings,
    ShieldCheck,
    Store,
    Ticket,
    Trash2,
    TrendingUp,
    Trophy,
    User,
    UserPlus,
    Users,
    X,
} from "lucide-react";
import type { User as StoreUser } from "../../store/userSlice";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";
import type { UserNotification } from "../../utils/profileApi";
import { DEFAULT_AVATAR_URL } from "../../utils/avatarConstants";
import { OrbixLoader } from "../../components/ui/loader";
import {
    getNavAccountBadge,
    getNavAccountFields,
    getNavAccountHeaderLink,
    getNavAccountSectionTitle,
    isApprovedClubAccount,
    type NavAccountIconKey,
    type NavAccountKind,
} from "./navAccountConfig";

export interface ClubInboxPreviewItem {
    id: string;
    subject: string;
    isReadByClub: boolean;
    lastMessagePreview: string | null;
    lastMessageAt: string;
    username: string;
    firstName: string | null;
    lastName: string | null;
}

export interface CreatorAnnouncementPreviewItem {
    id: string;
    sourceBadge?: string;
    title: string;
    bodyHtml: string;
    severity?: "info" | "warning" | "critical";
    ctaLabel?: string | null;
    ctaUrl?: string | null;
    publishedAt?: string | null;
    isRead?: boolean;
}

interface NavAccountPanelProps {
    accountKind: NavAccountKind;
    currentUser: StoreUser | null;
    creator?: EducatorStatus;
    displayName: string;
    avatarSrc: string;
    unreadCount: number;
    isNotificationsOpen: boolean;
    onToggleNotifications: () => void;
    loadingNotifications: boolean;
    notifications: UserNotification[];
    clubInboxItems: ClubInboxPreviewItem[];
    creatorAnnouncements: CreatorAnnouncementPreviewItem[];
    deletingNotificationId: string | null;
    onDeleteNotification: (e: React.MouseEvent, id: string) => void;
    onNavigatePath: (path: string) => void;
    onCloseMenu: () => void;
    onSignOut: () => void;
    signingOut: boolean;
    formatRelativeTime: (dateString: string) => string;
    showHeaderBar?: boolean;
}

function renderFieldIcon(icon: NavAccountIconKey) {
    const iconProps = { className: "w-4 h-4 text-black stroke-[2.3]", "aria-hidden": true as const };
    switch (icon) {
        case "leaderboard":
            return <Trophy {...iconProps} />;
        case "explore":
            return <Compass {...iconProps} />;
        case "events":
            return <CalendarDays {...iconProps} />;
        case "clubs":
            return <Users {...iconProps} />;
        case "projects":
            return <FolderGit2 {...iconProps} />;
        case "resume":
        case "notes":
            return <FileText {...iconProps} />;
        case "profile":
            return <User {...iconProps} />;
        case "settings":
            return <Settings {...iconProps} />;
        case "dashboard":
            return <LayoutDashboard {...iconProps} />;
        case "analytics":
            return <TrendingUp {...iconProps} />;
        case "certificates":
            return <Award {...iconProps} />;
        case "workspace":
            return <Layers {...iconProps} />;
        case "recruitment":
            return <UserPlus {...iconProps} />;
        case "announcements":
            return <Megaphone {...iconProps} />;
        case "status":
            return <ShieldCheck {...iconProps} />;
        case "docs":
            return <BookOpen {...iconProps} />;
        case "blogs":
            return <Newspaper {...iconProps} />;
        case "roadmaps":
            return <Map {...iconProps} />;
        case "marketplace":
            return <Store {...iconProps} />;
    }
}

function cleanEmojiText(text: string): string {
    if (!text) return "";
    return text
        .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1FA70}-\u{1FAFF}]/gu, "")
        .replace(/\s+/g, " ")
        .trim();
}

function stripHtmlTags(html: string): string {
    if (!html) return "";
    return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function getNotificationVisual(title: string, body?: string) {
    const lower = `${title} ${body || ""}`.toLowerCase();
    if (lower.includes("login") || lower.includes("device") || lower.includes("session")) {
        return { Icon: Laptop, bg: "bg-sky-100 text-sky-900" };
    }
    if (lower.includes("security") || lower.includes("password") || lower.includes("alert")) {
        return { Icon: ShieldCheck, bg: "bg-amber-100 text-amber-900" };
    }
    if (lower.includes("certificate") || lower.includes("award") || lower.includes("credential")) {
        return { Icon: Award, bg: "bg-[#FFE566] text-black" };
    }
    if (lower.includes("application") || lower.includes("accepted") || lower.includes("approved")) {
        return { Icon: CheckCircle2, bg: "bg-[#a2ff86] text-black" };
    }
    if (lower.includes("ticket") || lower.includes("pass") || lower.includes("check in")) {
        return { Icon: Ticket, bg: "bg-[#a2ff86] text-black" };
    }
    if (lower.includes("event") || lower.includes("workshop") || lower.includes("campus")) {
        return { Icon: Calendar, bg: "bg-[#a2ff86] text-black" };
    }
    if (lower.includes("recruiter") || lower.includes("inquiry") || lower.includes("message") || lower.includes("mail")) {
        return { Icon: Mail, bg: "bg-purple-100 text-purple-900" };
    }
    return { Icon: Bell, bg: "bg-[#FAF6EE] text-black" };
}

export const NavAccountPanel: React.FC<NavAccountPanelProps> = ({
    accountKind,
    currentUser,
    creator,
    displayName,
    avatarSrc,
    unreadCount,
    isNotificationsOpen,
    onToggleNotifications,
    loadingNotifications,
    notifications,
    clubInboxItems,
    creatorAnnouncements,
    deletingNotificationId,
    onDeleteNotification,
    onNavigatePath,
    onCloseMenu,
    onSignOut,
    signingOut,
    formatRelativeTime,
    showHeaderBar = true,
}) => {
    const location = useLocation();
    const isApprovedClub = isApprovedClubAccount(currentUser);
    const badge = getNavAccountBadge(accountKind, currentUser, creator);
    const sectionTitle = getNavAccountSectionTitle(accountKind, currentUser);
    const headerLink = getNavAccountHeaderLink(accountKind, currentUser, creator);
    const fields = getNavAccountFields(accountKind, currentUser);

    const subtitle = accountKind === "creator"
        ? creator?.email || creator?.category || "Educator Account"
        : accountKind === "club"
            ? currentUser?.verifiedClub?.collegeName || currentUser?.gmail || "Campus Club Account"
            : currentUser?.username
                ? `@${currentUser.username}`
                : currentUser?.gmail || "Personal Account";

    const notifTitle = accountKind === "club" && isApprovedClub
        ? "Club Inbox"
        : accountKind === "creator"
            ? "Creator Updates"
            : "Notifications";

    const notifCtaLabel = accountKind === "club" && isApprovedClub
        ? "Open Club Inbox"
        : accountKind === "creator"
            ? "Open Creator Status"
            : "Open Notifications Inbox";

    const notifCtaPath = accountKind === "club" && isApprovedClub
        ? "/club/inbox"
        : accountKind === "creator"
            ? "/educator/status"
            : "/notifications";

    return (
        <div className="space-y-2.5">
            {/* Top Bar (Desktop Dropdown) */}
            {showHeaderBar && (
                <div className="flex items-center justify-between px-1 pb-2 border-b-2 border-black/10">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-[#a2ff86] border border-black animate-pulse shrink-0" />
                        <span className="text-[10px] font-mono font-black uppercase tracking-wider text-neutral-600 truncate">
                            Account &amp; Quick Menu
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={onCloseMenu}
                        className="p-1 rounded-lg bg-white hover:bg-neutral-100 text-neutral-600 hover:text-black cursor-pointer border-2 border-black shadow-[1.5px_1.5px_0px_#000] transition-all shrink-0"
                        aria-label="Close account menu"
                    >
                        <X className="w-3.5 h-3.5 stroke-[2.5]" />
                    </button>
                </div>
            )}

            {/* Account Identity Card */}
            <div className="rounded-2xl bg-[#FAF6EE] border-2 border-black p-2.5 sm:p-3 shadow-[2px_2px_0px_#000] flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                    <img
                        src={avatarSrc}
                        alt={displayName}
                        onError={(e) => {
                            (e.target as HTMLImageElement).src = DEFAULT_AVATAR_URL;
                        }}
                        className="w-10 h-10 rounded-xl object-cover border-2 border-black shadow-[1.5px_1.5px_0px_#000] bg-white shrink-0"
                    />
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-xs sm:text-sm font-black text-black truncate max-w-[165px]">
                                {displayName}
                            </p>
                            <span className={`text-[9px] font-mono font-black px-1.5 py-0.5 rounded-md border border-black shadow-[1px_1px_0px_#000] shrink-0 ${badge.bgClass}`}>
                                {badge.label}
                            </span>
                        </div>
                        <p className="text-[11px] font-bold text-neutral-600 truncate mt-0.5">
                            {subtitle}
                        </p>
                    </div>
                </div>

                {headerLink && (
                    <Link
                        to={headerLink.to}
                        onClick={onCloseMenu}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white hover:bg-[#FFE566] text-black text-[10px] font-black border-2 border-black shadow-[1.5px_1.5px_0px_#000] transition-all shrink-0"
                    >
                        <span>{headerLink.label}</span>
                        <ArrowUpRight className="w-3 h-3 stroke-[2.5]" />
                    </Link>
                )}
            </div>

            {/* Notifications / Club Inbox / Creator Updates Accordion */}
            <div className="space-y-1.5">
                <button
                    type="button"
                    onClick={onToggleNotifications}
                    aria-expanded={isNotificationsOpen}
                    className="w-full flex items-center justify-between p-2.5 rounded-2xl bg-[#FAF6EE] hover:bg-[#FFE566]/35 border-2 border-black shadow-[2px_2px_0px_#000] transition-all cursor-pointer text-left"
                >
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="relative w-9 h-9 rounded-xl bg-white border-2 border-black flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] shrink-0">
                            {accountKind === "club" && isApprovedClub ? (
                                <Inbox className="w-4 h-4 text-black stroke-[2.5]" />
                            ) : (
                                <Bell className="w-4 h-4 text-black stroke-[2.5]" />
                            )}
                            {unreadCount > 0 && (
                                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 border border-black" />
                            )}
                        </div>
                        <div className="min-w-0">
                            <div className="text-xs font-black text-black flex items-center gap-2">
                                <span>{notifTitle}</span>
                                {unreadCount > 0 ? (
                                    <span className="px-1.5 py-0.5 rounded-full bg-[#FFE566] text-black text-[10px] font-mono font-black border border-black shadow-[1px_1px_0px_#000]">
                                        {unreadCount > 99 ? "99+" : unreadCount} NEW
                                    </span>
                                ) : (
                                    <span className="text-[10px] text-neutral-500 font-bold">All caught up</span>
                                )}
                            </div>
                            <p className="text-[10px] text-neutral-600 font-medium truncate">
                                {isNotificationsOpen ? "Tap to collapse" : "Tap to view recent alerts & messages"}
                            </p>
                        </div>
                    </div>
                    {isNotificationsOpen ? (
                        <ChevronUp className="w-4 h-4 text-neutral-700 stroke-[2.5] shrink-0" />
                    ) : (
                        <ChevronDown className="w-4 h-4 text-neutral-700 stroke-[2.5] shrink-0" />
                    )}
                </button>

                <AnimatePresence initial={false}>
                    {isNotificationsOpen && (
                        <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.18 }}
                            className="rounded-2xl border-2 border-black bg-white p-2.5 space-y-2 overflow-hidden shadow-[2px_2px_0px_#000]"
                        >
                            {loadingNotifications ? (
                                <div className="py-4 flex flex-col items-center justify-center gap-2">
                                    <OrbixLoader size="sm" variant="inline" color="#000" />
                                    <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                                        Syncing updates...
                                    </span>
                                </div>
                            ) : accountKind === "club" && isApprovedClub ? (
                                clubInboxItems.length === 0 ? (
                                    <div className="py-4 px-3 text-center text-xs font-bold text-neutral-500 bg-[#FAF6EE] rounded-xl border border-black/10">
                                        No student inquiries yet
                                    </div>
                                ) : (
                                    <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                                        {clubInboxItems.slice(0, 4).map((conv) => {
                                            const senderName = [conv.firstName, conv.lastName].filter(Boolean).join(" ").trim() || conv.username || "Student";
                                            return (
                                                <button
                                                    key={conv.id}
                                                    type="button"
                                                    onClick={() => onNavigatePath("/club/inbox")}
                                                    className="w-full p-2 rounded-xl bg-[#FAF6EE] hover:bg-[#FFE566]/35 border border-black/25 text-left cursor-pointer transition-colors flex items-start gap-2.5"
                                                >
                                                    <div className="w-7 h-7 rounded-lg bg-[#FFE566] border border-black flex items-center justify-center shrink-0 mt-0.5">
                                                        <Mail className="w-3.5 h-3.5 text-black stroke-[2.3]" />
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center justify-between gap-1.5">
                                                            <span className="text-[11px] font-black text-black truncate">
                                                                {senderName}
                                                            </span>
                                                            <span className="text-[9px] font-mono text-neutral-500 shrink-0">
                                                                {formatRelativeTime(conv.lastMessageAt)}
                                                            </span>
                                                        </div>
                                                        <p className="text-[10px] font-bold text-neutral-800 truncate">
                                                            {conv.subject}
                                                        </p>
                                                        {conv.lastMessagePreview && (
                                                            <p className="text-[10px] text-neutral-600 line-clamp-1">
                                                                {conv.lastMessagePreview}
                                                            </p>
                                                        )}
                                                    </div>
                                                    {!conv.isReadByClub && (
                                                        <span className="w-2 h-2 rounded-full bg-rose-500 border border-black shrink-0 mt-1" />
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )
                            ) : accountKind === "creator" ? (
                                creatorAnnouncements.length === 0 ? (
                                    <div className="py-4 px-3 text-center text-xs font-bold text-neutral-500 bg-[#FAF6EE] rounded-xl border border-black/10">
                                        {creator?.platform?.verifiedAt
                                            ? "All caught up — no new creator updates"
                                            : "Verify your primary platform to unlock full creator publishing"}
                                    </div>
                                ) : (
                                    <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                                        {creatorAnnouncements.slice(0, 4).map((item) => {
                                            const summary = stripHtmlTags(item.bodyHtml);
                                            const target = item.ctaUrl && item.ctaUrl.startsWith("/") ? item.ctaUrl : "/educator/status";
                                            return (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => onNavigatePath(target)}
                                                    className="w-full p-2 rounded-xl bg-[#FAF6EE] hover:bg-[#FFE566]/35 border border-black/25 text-left cursor-pointer transition-colors flex items-start gap-2.5"
                                                >
                                                    <div className="w-7 h-7 rounded-lg bg-[#38BDF8] border border-black flex items-center justify-center shrink-0 mt-0.5">
                                                        <Megaphone className="w-3.5 h-3.5 text-black stroke-[2.3]" />
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center justify-between gap-1.5">
                                                            <span className="text-[11px] font-black text-black truncate">
                                                                {item.title}
                                                            </span>
                                                            {item.publishedAt && (
                                                                <span className="text-[9px] font-mono text-neutral-500 shrink-0">
                                                                    {formatRelativeTime(item.publishedAt)}
                                                                </span>
                                                            )}
                                                        </div>
                                                        {summary && (
                                                            <p className="text-[10px] text-neutral-700 line-clamp-2 mt-0.5">
                                                                {summary}
                                                            </p>
                                                        )}
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )
                            ) : notifications.length === 0 ? (
                                <div className="py-4 px-3 text-center text-xs font-bold text-neutral-500 bg-[#FAF6EE] rounded-xl border border-black/10">
                                    No notifications yet
                                </div>
                            ) : (
                                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                                    {notifications.slice(0, 4).map((item) => {
                                        const meta = item.metadata || {};
                                        const rawTitle = item.title || "Notification";
                                        const title = cleanEmojiText(meta.senderName || rawTitle);
                                        const snippet = cleanEmojiText(meta.fullMessage || item.body || "New notification");
                                        const { Icon: NotifIcon, bg: iconBg } = getNotificationVisual(rawTitle, snippet);
                                        const isDeleting = deletingNotificationId === item.id;

                                        return (
                                            <div
                                                key={item.id}
                                                onClick={() => onNavigatePath(`/notifications?id=${encodeURIComponent(item.id)}`)}
                                                className="group p-2 rounded-xl bg-[#FAF6EE] hover:bg-[#FFE566]/35 border border-black/25 text-left cursor-pointer transition-colors flex items-start gap-2.5"
                                            >
                                                <div className={`w-7 h-7 rounded-lg border border-black flex items-center justify-center shrink-0 mt-0.5 ${iconBg}`}>
                                                    <NotifIcon className="w-3.5 h-3.5 stroke-[2.3]" />
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center justify-between gap-1">
                                                        <span className="text-[11px] font-black text-black truncate">{title}</span>
                                                        <span className="text-[9px] font-mono text-neutral-500 shrink-0">
                                                            {formatRelativeTime(item.createdAt)}
                                                        </span>
                                                    </div>
                                                    <p className="text-[10px] text-neutral-700 line-clamp-1 mt-0.5">
                                                        {snippet}
                                                    </p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={(e) => onDeleteNotification(e, item.id)}
                                                    disabled={isDeleting}
                                                    title="Delete notification"
                                                    aria-label="Delete notification"
                                                    className="p-1 rounded-md bg-white hover:bg-rose-50 text-neutral-500 hover:text-rose-600 border border-black/30 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0 cursor-pointer"
                                                >
                                                    {isDeleting ? (
                                                        <OrbixLoader size="xs" variant="inline" color="currentColor" />
                                                    ) : (
                                                        <Trash2 className="w-3 h-3" />
                                                    )}
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            <button
                                type="button"
                                onClick={() => onNavigatePath(notifCtaPath)}
                                className="w-full py-1.5 px-3 rounded-xl bg-black hover:bg-neutral-800 text-[#a2ff86] font-black text-xs border-2 border-black shadow-[1.5px_1.5px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5"
                            >
                                <span>{notifCtaLabel}</span>
                                <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Account-Specific Important Fields */}
            <div className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] font-mono font-black uppercase tracking-wider text-neutral-600">
                        {sectionTitle}
                    </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                    {fields.map((field) => {
                        const isActive = location.pathname === field.to || (field.to !== "/" && field.to !== "/educator" && location.pathname.startsWith(field.to));
                        return (
                            <Link
                                key={field.id}
                                to={field.to}
                                onClick={onCloseMenu}
                                role="menuitem"
                                className={`flex items-center gap-2.5 p-2 rounded-2xl border-2 border-black transition-all text-left min-w-0 ${
                                    isActive
                                        ? "bg-[#a2ff86] shadow-[2.5px_2.5px_0px_#000]"
                                        : "bg-[#FAF6EE] hover:bg-[#FFE566]/45 shadow-[2px_2px_0px_#000] active:translate-x-0.5 active:translate-y-0.5"
                                }`}
                            >
                                <div
                                    className="w-8 h-8 rounded-xl border-2 border-black flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] shrink-0"
                                    style={{ backgroundColor: field.accentColor }}
                                >
                                    {renderFieldIcon(field.icon)}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-black text-black truncate leading-tight">
                                        {field.label}
                                    </div>
                                    <p className="text-[10px] text-neutral-600 font-medium truncate mt-0.5">
                                        {field.description}
                                    </p>
                                </div>
                            </Link>
                        );
                    })}
                </div>
            </div>

            {/* Sign Out Action (All Three Account Logins) */}
            <div className="pt-1 border-t-2 border-black/10">
                <button
                    type="button"
                    role="menuitem"
                    disabled={signingOut}
                    onClick={onSignOut}
                    className="w-full flex items-center justify-between p-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait text-left"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-white border-2 border-black flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] shrink-0">
                            {signingOut ? (
                                <OrbixLoader size="xs" variant="inline" color="#be123c" />
                            ) : (
                                <LogOut className="w-4 h-4 text-rose-700 stroke-[2.5]" />
                            )}
                        </div>
                        <div className="min-w-0">
                            <div className="text-xs font-black text-rose-700 leading-tight">
                                {signingOut ? "Signing out…" : "Sign out"}
                            </div>
                            <p className="text-[10px] text-rose-600/80 font-bold truncate">
                                End {accountKind} session
                            </p>
                        </div>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-rose-700 stroke-[2.5] shrink-0" />
                </button>
            </div>
        </div>
    );
};
