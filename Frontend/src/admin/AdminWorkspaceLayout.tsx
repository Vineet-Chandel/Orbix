import { Suspense, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
    Activity,
    BarChart3,
    ChevronDown,
    ChevronRight,
    Clock,
    FileSpreadsheet,
    Headphones,
    LayoutDashboard,
    LogOut,
    Megaphone,
    Menu,
    Moon,
    PanelLeftClose,
    PanelLeftOpen,
    RefreshCw,
    ShieldCheck,
    Sun,
    Monitor,
    Wallet,
    X,
} from "lucide-react";
import { ANALYTICS_SECTIONS, type AdminTimezone, type DateRangePreset } from "../../../shared/adminAnalytics/contracts";
import { BUSINESS_WORKSPACES } from "../../../shared/adminBusiness/contracts";
import { OrbixLogo } from "../components/OrbixLogo";
import { AdminConsoleLoader } from "./AdminConsoleShell";
import { useAdminAuth } from "./adminAuthState";
import { useAdminFilters } from "./adminFilterState";
import { MANAGEMENT_WORKSPACES } from "./managementWorkspaces";
import "./adminConsole.css";

const BUSINESS_ICONS = {
    finance: Wallet,
    support: Headphones,
    announcements: Megaphone,
    reports: FileSpreadsheet,
} as const;

const GROUPS: Array<{ id: "product_growth" | "domain_modules" | "technical_ops"; label: string }> = [
    { id: "product_growth", label: "Product & Growth" },
    { id: "domain_modules", label: "Domain & Modules" },
    { id: "technical_ops", label: "Technical & Operations" },
];

export function AdminWorkspaceLayout() {
    const location = useLocation();
    const navigate = useNavigate();
    const { admin, signout } = useAdminAuth();
    const {
        filters,
        setRange,
        setCompare,
        setTimezone,
        themeMode,
        setThemeMode,
        resolvedDark,
        triggerRefresh,
        lastRefreshedAt,
    } = useAdminFilters();

    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [analyticsNavOpen, setAnalyticsNavOpen] = useState(location.pathname.startsWith("/admin/analytics"));
    const [signingOut, setSigningOut] = useState(false);

    const handleSignout = async () => {
        if (signingOut) return;
        setSigningOut(true);
        try {
            await signout();
        } finally {
            setSigningOut(false);
            navigate("/admin/signin", { replace: true });
        }
    };

    const currentCrumb = (() => {
        if (location.pathname.startsWith("/admin/live-activity")) return "Live Activity";
        if (location.pathname.startsWith("/admin/analytics/")) {
            const slug = location.pathname.replace("/admin/analytics/", "").split("/")[0];
            const found = ANALYTICS_SECTIONS.find((s) => s.slug === slug);
            return found ? `Analytics / ${found.label}` : "Analytics";
        }
        if (location.pathname.startsWith("/admin/analytics")) return "Analytics";
        const bizFound = BUSINESS_WORKSPACES.find((b) => location.pathname.startsWith(b.route));
        if (bizFound) return bizFound.label;
        return MANAGEMENT_WORKSPACES.find(({ id }) => location.pathname.split("/")[2] === id)?.label ?? "Dashboard";
    })();

    const rootCls = resolvedDark ? "bg-[#09090B] text-zinc-100" : "bg-[#F8FAFC] text-zinc-900";
    const sidebarCls = resolvedDark
        ? "bg-[#0D0D10] border-zinc-800/90 text-zinc-300"
        : "bg-white border-zinc-200 text-zinc-700";
    const headerCls = resolvedDark
        ? "bg-[#0D0D10]/90 border-zinc-800/90 text-zinc-200"
        : "bg-white/95 border-zinc-200 text-zinc-800";
    const mutedCls = resolvedDark ? "text-zinc-400" : "text-zinc-500";
    const borderCls = resolvedDark ? "border-zinc-800" : "border-zinc-200";
    const inputCls = resolvedDark
        ? "bg-[#151519] border-zinc-800 text-zinc-100 focus:border-zinc-600"
        : "bg-white border-zinc-300 text-zinc-900 focus:border-zinc-500";

    const navLinkCls = (isActive: boolean) =>
        `flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
            isActive
                ? resolvedDark
                    ? "bg-zinc-800/90 text-white"
                    : "bg-zinc-900 text-white"
                : resolvedDark
                    ? "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
        }`;

    const envLabel = typeof window !== "undefined" && ["theorbix.world", "www.theorbix.world", "admin.theorbix.world", "orbix.world"].includes(window.location.hostname)
        ? "PRODUCTION"
        : import.meta.env.DEV
            ? "DEV"
            : "STAGING";

    const sidebarBody = (
        <div className="flex h-full flex-col">
            <div className={`flex items-center justify-between border-b ${borderCls} px-3.5 py-3.5`}>
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${borderCls} ${resolvedDark ? "bg-[#141418]" : "bg-zinc-900"}`}>
                        <OrbixLogo className="w-4 h-4 text-white" color="#FFFFFF" strokeColor="#FFFFFF" />
                    </div>
                    {!sidebarCollapsed && (
                        <div className="min-w-0">
                            <div className="text-xs font-bold tracking-[0.2em] uppercase leading-none">ORBIX</div>
                            <div className={`mt-1 text-[10px] font-medium tracking-wider uppercase truncate ${mutedCls}`}>
                                Admin Console
                            </div>
                        </div>
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => setSidebarCollapsed((c) => !c)}
                    title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                    aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                    className={`hidden lg:inline-flex rounded-lg p-1.5 ${resolvedDark ? "hover:bg-zinc-800 text-zinc-400" : "hover:bg-zinc-100 text-zinc-500"}`}
                >
                    {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
                </button>
                <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation menu"
                    className={`lg:hidden rounded-lg p-1.5 ${resolvedDark ? "hover:bg-zinc-800 text-zinc-400" : "hover:bg-zinc-100 text-zinc-500"}`}
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5" aria-label="Administrative Console Navigation">
                <div>
                    {!sidebarCollapsed && (
                        <div className={`px-3 mb-2 text-[10px] font-semibold tracking-[0.14em] uppercase ${mutedCls}`}>
                            OVERVIEW
                        </div>
                    )}
                    <div className="space-y-1">
                        <NavLink
                            to="/admin/dashboard"
                            onClick={() => setMobileMenuOpen(false)}
                            className={({ isActive }) => navLinkCls(isActive)}
                        >
                            <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {!sidebarCollapsed && <span>Dashboard</span>}
                        </NavLink>

                        <NavLink
                            to="/admin/live-activity"
                            onClick={() => setMobileMenuOpen(false)}
                            className={({ isActive }) => navLinkCls(isActive)}
                        >
                            <Activity className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {!sidebarCollapsed && (
                                <span className="flex items-center justify-between flex-1">
                                    <span>Live Activity</span>
                                    <span className="h-2 w-2 rounded-full bg-emerald-400 motion-safe:animate-pulse" aria-hidden="true" />
                                </span>
                            )}
                        </NavLink>

                        <div>
                            <button
                                type="button"
                                onClick={() => {
                                    if (sidebarCollapsed) {
                                        setSidebarCollapsed(false);
                                        setAnalyticsNavOpen(true);
                                    } else {
                                        setAnalyticsNavOpen((o) => !o);
                                    }
                                    if (!location.pathname.startsWith("/admin/analytics")) {
                                        navigate("/admin/analytics/overview");
                                    }
                                }}
                                aria-expanded={analyticsNavOpen}
                                className={`w-full ${navLinkCls(location.pathname.startsWith("/admin/analytics"))}`}
                            >
                                <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />
                                {!sidebarCollapsed && (
                                    <>
                                        <span className="flex-1 text-left">Analytics</span>
                                        {analyticsNavOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                    </>
                                )}
                            </button>

                            {!sidebarCollapsed && analyticsNavOpen && (
                                <div className="mt-1.5 ml-3 pl-2.5 border-l border-zinc-700/40 space-y-3 py-1">
                                    {GROUPS.map((grp) => (
                                        <div key={grp.id}>
                                            <div className={`px-2 mb-1 text-[10px] font-semibold tracking-wider uppercase ${mutedCls}`}>
                                                {grp.label}
                                            </div>
                                            <div className="space-y-0.5">
                                                {ANALYTICS_SECTIONS.filter((s) => s.group === grp.id).map((sec) => (
                                                    <NavLink
                                                        key={sec.slug}
                                                        to={`/admin/analytics/${sec.slug}`}
                                                        onClick={() => setMobileMenuOpen(false)}
                                                        className={({ isActive }) =>
                                                            `block rounded-md px-2 py-1 text-[11px] transition-colors truncate ${
                                                                isActive
                                                                    ? resolvedDark
                                                                        ? "bg-zinc-800 text-white font-medium"
                                                                        : "bg-zinc-900 text-white font-medium"
                                                                    : resolvedDark
                                                                        ? "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/70"
                                                                        : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100"
                                                            }`
                                                        }
                                                    >
                                                        {sec.label}
                                                    </NavLink>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                <div>
                    {!sidebarCollapsed && (
                        <div className={`px-3 mb-2 text-[10px] font-semibold tracking-[0.14em] uppercase ${mutedCls}`}>
                            Platform Management
                        </div>
                    )}
                    <div className="space-y-1">
                        {MANAGEMENT_WORKSPACES.map(({ id, label, icon: Icon }) => (
                            <NavLink
                                key={id}
                                to={`/admin/${id}`}
                                aria-label={label}
                                title={sidebarCollapsed ? label : undefined}
                                onClick={() => setMobileMenuOpen(false)}
                                className={({ isActive }) => navLinkCls(isActive)}
                            >
                                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                {!sidebarCollapsed && <span>{label}</span>}
                            </NavLink>
                        ))}
                    </div>
                </div>
                <div>
                    {!sidebarCollapsed && (
                        <div className={`px-3 mb-2 flex items-center justify-between text-[10px] font-semibold tracking-[0.14em] uppercase ${mutedCls}`}>
                            <span>BUSINESS</span>
                            <span className={`rounded-full px-2 py-0.5 text-[9px] font-medium ${resolvedDark ? "bg-zinc-800 text-zinc-300" : "bg-zinc-100 text-zinc-600"}`}>
                                Phase 4
                            </span>
                        </div>
                    )}
                    <div className="space-y-1">
                        {BUSINESS_WORKSPACES.map(({ id, label, route }) => {
                            const Icon = BUSINESS_ICONS[id];
                            return (
                                <NavLink
                                    key={id}
                                    to={route}
                                    aria-label={label}
                                    title={sidebarCollapsed ? label : undefined}
                                    onClick={() => setMobileMenuOpen(false)}
                                    className={({ isActive }) => navLinkCls(isActive)}
                                >
                                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    {!sidebarCollapsed && (
                                        <span className="flex-1 flex items-center justify-between gap-2">
                                            <span>{label}</span>
                                            <ChevronRight className="h-3.5 w-3.5 opacity-45" aria-hidden="true" />
                                        </span>
                                    )}
                                </NavLink>
                            );
                        })}
                    </div>
                </div>
            </nav>

            <div className={`border-t ${borderCls} p-3`}>
                {!sidebarCollapsed && (
                    <div className={`px-2 mb-2 text-[10px] font-semibold tracking-[0.14em] uppercase ${mutedCls}`}>
                        ADMINISTRATOR
                    </div>
                )}
                {admin && !sidebarCollapsed && (
                    <div className={`mb-2 rounded-lg border ${borderCls} px-3 py-2 text-xs`}>
                        <div className="font-medium truncate">
                            {admin.firstName} {admin.lastName}
                        </div>
                        <div className={`text-[11px] truncate ${mutedCls}`}>@{admin.username}</div>
                        <div className="mt-1 inline-flex items-center gap-1 text-[10px] text-emerald-500 font-medium">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            <span>Isolated MFA Session</span>
                        </div>
                    </div>
                )}
                <button
                    type="button"
                    onClick={() => void handleSignout()}
                    disabled={signingOut}
                    className={`w-full flex items-center justify-center gap-2 rounded-lg border ${borderCls} px-3 py-2 text-xs font-medium transition-colors ${
                        resolvedDark
                            ? "text-zinc-200 hover:bg-zinc-800/80 disabled:opacity-60"
                            : "text-zinc-800 hover:bg-zinc-100 disabled:opacity-60"
                    }`}
                >
                    <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {!sidebarCollapsed && <span>{signingOut ? "Signing out..." : "Sign out"}</span>}
                </button>
            </div>
        </div>
    );

    return (
        <div className={`min-h-dvh flex ${rootCls} transition-colors`}>
            {/* Desktop Sidebar */}
            <aside className={`hidden lg:sticky lg:top-0 lg:h-dvh lg:flex flex-col border-r ${sidebarCls} shrink-0 transition-all ${sidebarCollapsed ? "w-16" : "w-64"}`}>
                {sidebarBody}
            </aside>

            {/* Mobile Drawer Overlay */}
            {mobileMenuOpen && (
                <div className="fixed inset-0 z-50 lg:hidden flex">
                    <div className="fixed inset-0 bg-black/60" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />
                    <aside className={`relative z-10 flex w-72 max-w-[85vw] flex-col border-r ${sidebarCls}`}>
                        {sidebarBody}
                    </aside>
                </div>
            )}

            {/* Main Content Frame */}
            <div className="flex-1 flex flex-col min-w-0">
                <header className={`sticky top-0 z-30 border-b backdrop-blur ${headerCls} px-4 py-3 sm:px-6`}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <button
                                type="button"
                                onClick={() => setMobileMenuOpen(true)}
                                aria-label="Open navigation menu"
                                className={`lg:hidden rounded-lg border ${borderCls} p-1.5`}
                            >
                                <Menu className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <div className="min-w-0">
                                <div className={`text-[10px] font-medium tracking-[0.14em] uppercase ${mutedCls}`}>
                                    ORBIX / ADMINISTRATION / {currentCrumb}
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wider ${
                                envLabel === "PRODUCTION"
                                    ? "bg-emerald-500/15 text-emerald-500"
                                    : resolvedDark
                                        ? "bg-zinc-800 text-zinc-300"
                                        : "bg-zinc-200 text-zinc-700"
                            }`}>
                                {envLabel}
                            </span>

                            <select
                                aria-label="Date range"
                                value={filters.range}
                                onChange={(e) => setRange(e.target.value as DateRangePreset)}
                                className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                            >
                                <option value="24h">Last 24 hours</option>
                                <option value="7d">Last 7 days</option>
                                <option value="30d">Last 30 days</option>
                                <option value="90d">Last 90 days</option>
                            </select>

                            <select
                                aria-label="Timezone"
                                value={filters.timezone}
                                onChange={(e) => setTimezone(e.target.value as AdminTimezone)}
                                className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                            >
                                <option value="Asia/Kolkata">IST (Asia/Kolkata)</option>
                                <option value="UTC">UTC</option>
                            </select>

                            <button
                                type="button"
                                onClick={() => setCompare(!filters.compare)}
                                aria-pressed={filters.compare}
                                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                    filters.compare
                                        ? resolvedDark
                                            ? "bg-zinc-800 border-zinc-600 text-white"
                                            : "bg-zinc-900 border-zinc-900 text-white"
                                        : `${borderCls} ${mutedCls}`
                                }`}
                            >
                                Compare
                            </button>

                            <div className={`inline-flex items-center rounded-lg border ${borderCls} p-0.5`} role="group" aria-label="Color scheme">
                                <button
                                    type="button"
                                    onClick={() => setThemeMode("light")}
                                    aria-label="Light theme"
                                    aria-pressed={themeMode === "light"}
                                    className={`rounded-md p-1 ${themeMode === "light" ? (resolvedDark ? "bg-zinc-800 text-white" : "bg-zinc-200 text-zinc-900") : mutedCls}`}
                                >
                                    <Sun className="h-3.5 w-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setThemeMode("dark")}
                                    aria-label="Dark theme"
                                    aria-pressed={themeMode === "dark"}
                                    className={`rounded-md p-1 ${themeMode === "dark" ? (resolvedDark ? "bg-zinc-800 text-white" : "bg-zinc-200 text-zinc-900") : mutedCls}`}
                                >
                                    <Moon className="h-3.5 w-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setThemeMode("system")}
                                    aria-label="System color scheme"
                                    aria-pressed={themeMode === "system"}
                                    className={`rounded-md p-1 ${themeMode === "system" ? (resolvedDark ? "bg-zinc-800 text-white" : "bg-zinc-200 text-zinc-900") : mutedCls}`}
                                >
                                    <Monitor className="h-3.5 w-3.5" />
                                </button>
                            </div>

                            <button
                                type="button"
                                onClick={triggerRefresh}
                                title="Refresh current view"
                                className={`inline-flex items-center gap-1.5 rounded-lg border ${borderCls} px-2.5 py-1.5 text-xs font-medium ${resolvedDark ? "hover:bg-zinc-800" : "hover:bg-zinc-100"}`}
                            >
                                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="hidden md:inline">Refresh</span>
                            </button>

                            {lastRefreshedAt && (
                                <span className={`hidden xl:inline-flex items-center gap-1 text-[11px] tabular-nums ${mutedCls}`}>
                                    <Clock className="h-3 w-3" aria-hidden="true" />
                                    {new Date(lastRefreshedAt).toLocaleTimeString("en-IN", { hour12: false })}
                                </span>
                            )}
                        </div>
                    </div>
                </header>

                <main className="flex flex-1 flex-col p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
                    <Suspense fallback={<AdminConsoleLoader scope="content" dark={resolvedDark} label="Loading section..." />}>
                        <Outlet />
                    </Suspense>
                </main>
            </div>
        </div>
    );
}
