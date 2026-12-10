import React, { useState } from "react";
import { DEFAULT_AVATAR_URL } from "../../utils/avatarConstants";
import {
    BadgeCheck,
    KeyRound,
    UserCog,
    Bookmark,
    Activity,
    Bell,
    Users,
    UserX,
    MessageSquare,
    HelpCircle,
    ShieldCheck,
    CheckCircle2,
    LogOut,
    ChevronRight,
    Search,
    User,
    Lock,
    Globe,
} from "lucide-react";
import type { SettingsViewKey } from "./types";
import { OrbixLogo } from "../../components/OrbixLogo";

interface SettingsHubProps {
    user: any;
    isPublic?: boolean;
    educator?: boolean;
    onSelectView: (view: SettingsViewKey) => void;
    onRequestLogout: () => void;
}

export const SettingsHub: React.FC<SettingsHubProps> = ({
    user,
    isPublic,
    educator = false,
    onSelectView,
    onRequestLogout,
}) => {
    const [searchQuery, setSearchQuery] = useState("");

    const displayName = user?.firstName
        ? `${user.firstName} ${user.lastName || ""}`.trim()
        : user?.username || "Developer";

    // How you use Orbix items
    const usageItems = [
        {
            id: "saved" as SettingsViewKey,
            title: "Saved",
            description: "View and manage your saved bookmarks, questions, and repos",
            icon: <Bookmark className="w-5 h-5 text-black stroke-[2.5]" />,
            iconBg: "bg-[#FFE566]",
        },
        {
            id: "your-activity" as SettingsViewKey,
            title: "Your activity",
            description: "Where you're logged in, active device sessions & security history",
            icon: <Activity className="w-5 h-5 text-black stroke-[2.5]" />,
            iconBg: "bg-[#a2ff86]",
        },
        {
            id: "notifications" as SettingsViewKey,
            title: "Notifications",
            description: "Push, email notifications, and contest reminders",
            icon: <Bell className="w-5 h-5 text-black stroke-[2.5]" />,
            iconBg: "bg-sky-200",
        },
        {
            id: "blocked" as SettingsViewKey,
            title: "Blocked",
            description: "Blocked accounts and restricted connections",
            icon: <UserX className="w-5 h-5 text-black stroke-[2.5]" />,
            iconBg: "bg-rose-200",
        },
        {
            id: "connections" as SettingsViewKey,
            title: "Connections",
            description: "Linked peers, mentors, and collegiate network",
            icon: <Users className="w-5 h-5 text-black stroke-[2.5]" />,
            iconBg: "bg-amber-200",
        },
        {
            id: "comments" as SettingsViewKey,
            title: "Comments",
            description: "Your discussions, thread replies, and code reviews",
            icon: <MessageSquare className="w-5 h-5 text-black stroke-[2.5]" />,
            iconBg: "bg-emerald-200",
        },
    ];

    // More info and support items
    const supportItems = [
        {
            id: "help" as SettingsViewKey,
            title: "Help",
            description: "Help Center, ticket resolution & bug reporting",
            icon: <HelpCircle className="w-5 h-5 text-black stroke-[2.5]" />,
            iconBg: "bg-sky-200",
        },
        {
            id: "privacy-center" as SettingsViewKey,
            title: "Privacy center",
            description: "Privacy policy, data safety, and compliance",
            icon: <ShieldCheck className="w-5 h-5 text-black stroke-[2.5]" />,
            iconBg: "bg-[#a2ff86]",
        },
        {
            id: "account-status" as SettingsViewKey,
            title: "Account status",
            description: "Platform standing, verified badges, and limits",
            icon: <CheckCircle2 className="w-5 h-5 text-black stroke-[2.5]" />,
            iconBg: "bg-[#FFE566]",
        },
        {
            id: "about" as SettingsViewKey,
            title: "About",
            description: "Orbix version, terms of service, and licenses",
            icon: <OrbixLogo className="w-5 h-5 text-black" />,
            iconBg: "bg-[#FFE566]",
        },
    ];

    // Filter items if searching
    const query = searchQuery.trim().toLowerCase();
    const filteredUsage = educator ? [] : query
        ? usageItems.filter(
              (i) =>
                  i.title.toLowerCase().includes(query) ||
                  i.description.toLowerCase().includes(query)
          )
        : usageItems;

    const filteredSupport = query
        ? supportItems.filter(
              (i) =>
                  i.title.toLowerCase().includes(query) ||
                  i.description.toLowerCase().includes(query)
          )
        : supportItems;

    return (
        <div className="space-y-6 animate-fadeIn">
            {/* Search Input Filter */}
            <div className="relative">
                <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 stroke-[2.5]" />
                <input
                    type="search"
                    aria-label="Search settings"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search settings & privacy..."
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white border-2 border-black text-sm font-bold text-black placeholder:text-neutral-500 shadow-[3px_3px_0px_#000] focus:outline-none focus:bg-[#FAF6EE] transition-all"
                />
            </div>

            {/* ========================================================================= */}
            {/* 1. ACCOUNT CENTER (PROMINENT HERO SECTION)                                */}
            {/* ========================================================================= */}
            {(!query || (educator ? "account center verify verification platform email privacy password security sessions manage export archive username" : "account center verify verification college university enrollment degree privacy password manage").includes(query)) && (
                <div className="space-y-2.5">
                    <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
                            Account Center
                        </span>
                        <span className="text-[11px] font-mono font-bold text-neutral-500">
                            Core Controls
                        </span>
                    </div>

                    <div className="rounded-2xl bg-white border-2 border-black p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-3.5">
                        {/* Account Center Header Hero */}
                        <button
                            type="button"
                            onClick={() => onSelectView("account-center")}
                            className="w-full text-left p-3.5 sm:p-4 rounded-2xl bg-[#FAF6EE] border-2 border-black hover:bg-[#FFF5C0] transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                        >
                            <div className="flex items-center gap-3 min-w-0">
                                <img
                                    src={user?.photoUrl || user?.avatarUrl || DEFAULT_AVATAR_URL}
                                    alt={displayName}
                                    className="w-11 h-11 sm:w-12 sm:h-12 rounded-full border-2 border-black object-cover bg-[#FFE566] shrink-0"
                                    onError={(e) => {
                                        (e.target as HTMLImageElement).src = DEFAULT_AVATAR_URL;
                                    }}
                                />
                                <div className="space-y-0.5 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h3 className="text-sm sm:text-base font-semibold text-black leading-tight">
                                            {displayName}
                                        </h3>
                                        <span className="text-xs font-mono font-bold text-neutral-600 truncate">
                                            {user?.username ? `@${user.username}` : educator ? user?.email : "@"}
                                        </span>
                                    </div>
                                    <p className="text-xs text-neutral-600 font-medium truncate">
                                        Password, security, verification & privacy
                                    </p>
                                </div>
                            </div>

                            <div className="w-8 h-8 rounded-lg bg-white border border-black flex items-center justify-center shrink-0 group-hover:bg-[#FFE566] transition-colors">
                                <ChevronRight className="w-4 h-4 text-black stroke-[2.5] group-hover:translate-x-0.5 transition-transform" />
                            </div>
                        </button>

                        {/* Account Center 4 Sub-options Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 pt-1">
                            {/* 1. Verify Account */}
                            <button
                                type="button"
                                onClick={() => onSelectView("verify-account")}
                                className="text-left p-3 sm:p-3.5 rounded-xl bg-white hover:bg-[#FAF6EE] border-2 border-black transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-9 h-9 rounded-lg bg-[#FFE566] border border-black flex items-center justify-center shrink-0">
                                        <BadgeCheck className="w-4 h-4 text-black stroke-[2.5]" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-black text-black">
                                            Verify account
                                        </p>
                                        <p className="text-[11px] text-neutral-600 font-medium truncate">
                                            {educator ? "Verified email and connected platforms" : "Collegiate identity & student coder badge"}
                                        </p>
                                    </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-black shrink-0 transition-transform group-hover:translate-x-0.5" />
                            </button>

                            {/* 2. Account & Privacy */}
                            <button
                                type="button"
                                onClick={() => onSelectView("account-privacy")}
                                className="text-left p-3 sm:p-3.5 rounded-xl bg-white hover:bg-[#FAF6EE] border-2 border-black transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className={`w-9 h-9 rounded-lg border border-black flex items-center justify-center shrink-0 ${isPublic ? "bg-[#a2ff86]" : "bg-[#FFE566]"}`}>
                                        {isPublic ? (
                                            <Globe className="w-4 h-4 text-black stroke-[2.5]" />
                                        ) : (
                                            <Lock className="w-4 h-4 text-black stroke-[2.5]" />
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <p className="text-xs font-black text-black">
                                                Account & Privacy
                                            </p>
                                            {isPublic !== undefined && <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${isPublic ? "bg-[#a2ff86] text-black" : "bg-black text-white"}`}>
                                                {isPublic ? "Public" : "Private"}
                                            </span>}
                                        </div>
                                        <p className="text-[11px] text-neutral-600 font-medium truncate">
                                            {educator ? "Public profile, bio, and platform visibility" : "Public profile, recruiter access & field matrix"}
                                        </p>
                                    </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-black shrink-0 transition-transform group-hover:translate-x-0.5" />
                            </button>

                            {/* 3. Password and Security */}
                            <button
                                type="button"
                                onClick={() => onSelectView("password-security")}
                                className="text-left p-3 sm:p-3.5 rounded-xl bg-white hover:bg-[#FAF6EE] border-2 border-black transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-9 h-9 rounded-lg bg-sky-200 border border-black flex items-center justify-center shrink-0">
                                        <KeyRound className="w-4 h-4 text-black stroke-[2.5]" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-black text-black">
                                            Password and Security
                                        </p>
                                        <p className="text-[11px] text-neutral-600 font-medium truncate">
                                            {educator ? "Password, email sign-in codes & active devices" : "Password credentials, 2FA & active devices"}
                                        </p>
                                    </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-black shrink-0 transition-transform group-hover:translate-x-0.5" />
                            </button>

                            {/* 4. Manage Account */}
                            <button
                                type="button"
                                onClick={() => onSelectView("manage-account")}
                                className="text-left p-3 sm:p-3.5 rounded-xl bg-white hover:bg-[#FAF6EE] border-2 border-black transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-9 h-9 rounded-lg bg-purple-200 border border-black flex items-center justify-center shrink-0">
                                        <UserCog className="w-4 h-4 text-black stroke-[2.5]" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-black text-black group-hover:text-black">
                                            Manage Account
                                        </p>
                                        <p className="text-[11px] text-neutral-600 font-medium truncate">
                                            {educator ? "Email updates, username changes & data archive export" : "Email updates, data archive export & deactivation"}
                                        </p>
                                    </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-black shrink-0 transition-transform group-hover:translate-x-0.5" />
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ========================================================================= */}
            {/* 2. HOW YOU USE ORBIX                                                      */}
            {/* ========================================================================= */}
            {filteredUsage.length > 0 && (
                <div className="space-y-2.5">
                    <span className="text-xs font-black uppercase tracking-wider text-neutral-600 px-1">
                        How you use Orbix
                    </span>

                    <div className="rounded-2xl bg-white border-2 border-black p-2.5 sm:p-3.5 shadow-[4px_4px_0px_#000] divide-y-2 divide-black/10">
                        {filteredUsage.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => onSelectView(item.id)}
                                className="w-full text-left p-3 rounded-xl hover:bg-[#FAF6EE] transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div
                                        className={`w-10 h-10 rounded-xl border-2 border-black flex items-center justify-center shrink-0 ${item.iconBg}`}
                                    >
                                        {item.icon}
                                    </div>
                                    <div className="min-w-0 space-y-0.5">
                                        <p className="text-xs sm:text-sm font-black text-black">
                                            {item.title}
                                        </p>
                                        <p className="text-[11px] text-neutral-600 font-medium truncate">
                                            {item.description}
                                        </p>
                                    </div>
                                </div>

                                <div className="w-8 h-8 rounded-lg bg-neutral-100 group-hover:bg-[#FFE566] border border-black flex items-center justify-center shrink-0 transition-colors">
                                    <ChevronRight className="w-3.5 h-3.5 text-black stroke-[2.5] group-hover:translate-x-0.5 transition-transform" />
                                </div>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* ========================================================================= */}
            {/* 3. MORE INFO AND SUPPORT                                                  */}
            {/* ========================================================================= */}
            {filteredSupport.length > 0 && (
                <div className="space-y-2.5">
                    <span className="text-xs font-black uppercase tracking-wider text-neutral-600 px-1">
                        More info and support
                    </span>

                    <div className="rounded-2xl bg-white border-2 border-black p-2.5 sm:p-3.5 shadow-[4px_4px_0px_#000] divide-y-2 divide-black/10">
                        {filteredSupport.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => onSelectView(item.id)}
                                className="w-full text-left p-3 rounded-xl hover:bg-[#FAF6EE] transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div
                                        className={`w-10 h-10 rounded-xl border-2 border-black flex items-center justify-center shrink-0 ${item.iconBg}`}
                                    >
                                        {item.icon}
                                    </div>
                                    <div className="min-w-0 space-y-0.5">
                                        <p className="text-xs sm:text-sm font-black text-black">
                                            {item.title}
                                        </p>
                                        <p className="text-[11px] text-neutral-600 font-medium truncate">
                                            {item.description}
                                        </p>
                                    </div>
                                </div>

                                <div className="w-8 h-8 rounded-lg bg-neutral-100 group-hover:bg-[#FFE566] border border-black flex items-center justify-center shrink-0 transition-colors">
                                    <ChevronRight className="w-3.5 h-3.5 text-black stroke-[2.5] group-hover:translate-x-0.5 transition-transform" />
                                </div>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* ========================================================================= */}
            {/* 4. LOG OUT OPTION                                                         */}
            {/* ========================================================================= */}
            <div className="space-y-2.5 pt-2">
                <span className="text-xs font-black uppercase tracking-wider text-neutral-600 px-1">
                    Session & Security
                </span>

                <button
                    type="button"
                    onClick={onRequestLogout}
                    className="w-full text-left p-4 rounded-2xl bg-white hover:bg-rose-50 border-2 border-black shadow-[4px_4px_0px_#000] hover:shadow-[5px_5px_0px_#000] hover:-translate-y-0.5 active:translate-x-[1px] active:translate-y-[1px] transition-all cursor-pointer flex items-center justify-between gap-4 group"
                >
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-rose-100 border-2 border-black flex items-center justify-center shrink-0">
                            <LogOut className="w-5 h-5 text-rose-600 stroke-[2.5]" />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                            <p className="text-xs sm:text-sm font-black text-rose-600 group-hover:text-rose-700">
                                Log Out
                            </p>
                            <p className="text-[11px] text-neutral-600 font-medium truncate">
                                Sign out of {educator ? user?.email : `@${user?.username || "account"}`} on this device
                            </p>
                        </div>
                    </div>

                    <div className="px-3 py-1.5 rounded-xl bg-rose-100 border border-black text-rose-700 text-xs font-black uppercase tracking-wider shrink-0">
                        Log Out
                    </div>
                </button>
            </div>
        </div>
    );
};
