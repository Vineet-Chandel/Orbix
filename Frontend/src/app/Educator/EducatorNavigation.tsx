import { useEffect, useId, useRef, useState } from "react";
import { BookOpen, ChartNoAxesColumn, ChevronDown, FileText, LayoutDashboard, LogOut, Map, Newspaper, Settings, UserRound } from "lucide-react";
import { Link, NavLink, useLocation } from "react-router-dom";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";
import { OrbixLogo } from "../../components/OrbixLogo";
import { useToast } from "../../context/ToastContext";
import { useEducatorSavedPreviewQuery } from "../../store/educatorApi";
import { MobileNavigationDock, type DockTab } from "../common/MobileNavigationDock";
import { SidebarDropdownGroup } from "../common/SidebarDropdownGroup";
import { WorkspaceAvatar } from "../common/WorkspaceAvatar";
import { useEducatorSignOut } from "./EducatorSignOut";

const overview = { key: "overview", to: "/educator", label: "Overview", icon: LayoutDashboard, color: "#FFE566" };
const analytics = { key: "bars", to: "/educator/analytics", label: "Analytics", icon: ChartNoAxesColumn, color: "#38BDF8" };

export const educatorContentDestinations = [
    { key: "notes", to: "/educator/content/notes", label: "Notes", icon: FileText, color: "#a2ff86" },
    { key: "roadmaps", to: "/educator/content/roadmaps", label: "Roadmaps", icon: Map, color: "#a2ff86" },
    { key: "blogs", to: "/educator/content/blogs", label: "Blogs", icon: Newspaper, color: "#a2ff86" },
] as const;

const accountLinks = [
    { key: "profile", to: "/educator/status", label: "Profile", icon: UserRound, color: "#a2ff86" },
    { key: "settings", to: "/educator/settings", label: "Settings", icon: Settings, color: "#FAF6EE" },
] as const;

export const educatorDestinations = [overview, ...educatorContentDestinations, analytics, ...accountLinks];
const contentIndex = "/educator/content";
const menuRow =
    "flex min-h-9 items-center gap-2.5 rounded-xl px-3 py-2 font-bold text-neutral-800 hover:bg-black/5 focus-visible:outline-2";

export function EducatorNavigation({ account, currentPath }: { account?: EducatorStatus; currentPath: string }) {
    const location = useLocation();
    const menuId = useId();
    const trigger = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const resolveGroup = (path: string): "content" | "account" | null => {
        if (educatorContentDestinations.some(({ to }) => to === path)) return "content";
        if (accountLinks.some(({ to }) => to === path)) return "account";
        return null;
    };
    const [openGroup, setOpenGroup] = useState<"content" | "account" | null>(
        () => resolveGroup(currentPath) ?? "content"
    );
    const [prevPath, setPrevPath] = useState(currentPath);
    if (currentPath !== prevPath) {
        setPrevPath(currentPath);
        const matched = resolveGroup(currentPath);
        if (matched) setOpenGroup(matched);
    }
    const { signOut, busy, error } = useEducatorSignOut();
    const toast = useToast();
    const platform = account?.platform;
    const accountName = [account?.firstName, account?.lastName].filter(Boolean).join(" ");
    const preview = useEducatorSavedPreviewQuery(platform?.id ?? "", {
        skip: !platform?.verifiedAt || platform.platform === "x",
        pollingInterval: 30_000,
        skipPollingIfUnfocused: true,
        refetchOnFocus: true,
        refetchOnReconnect: true,
        refetchOnMountOrArgChange: 30,
    });
    const avatar = preview.currentData?.profile?.avatar ?? account?.avatarUrl;

    useEffect(() => {
        if (error) toast.error(error);
    }, [error, toast]);

    useEffect(() => {
        setOpen(false);
    }, [location.key]);

    useEffect(() => {
        if (!open) return;
        const desktop = window.matchMedia("(min-width: 1024px)");
        const dismissOnResize = () => {
            if (!desktop.matches) setOpen(false);
        };
        const dismissOnPointer = (event: PointerEvent) => {
            if (event.target instanceof Node && !menu.current?.contains(event.target)) setOpen(false);
        };
        const dismissOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            if (menu.current?.contains(document.activeElement)) trigger.current?.focus();
            setOpen(false);
        };
        desktop.addEventListener("change", dismissOnResize);
        document.addEventListener("pointerdown", dismissOnPointer);
        document.addEventListener("keydown", dismissOnEscape);
        return () => {
            desktop.removeEventListener("change", dismissOnResize);
            document.removeEventListener("pointerdown", dismissOnPointer);
            document.removeEventListener("keydown", dismissOnEscape);
        };
    }, [open]);

    const dockTabs: DockTab[] = [overview, analytics].map(({ key, to, label, icon: Icon, color }) => ({
        id: to,
        iconMotion: key,
        path: to,
        label,
        icon: <Icon className="size-5 stroke-[2.3]" aria-hidden="true" />,
        shaderColor: color,
    }));
    dockTabs.splice(1, 0, {
        id: contentIndex,
        label: "Content",
        iconMotion: "book",
        icon: <BookOpen className="size-5 stroke-[2.3]" aria-hidden="true" />,
        shaderColor: "#a2ff86",
        items: educatorContentDestinations.map(({ key, to, label, icon: Icon, color }) => ({
            id: to,
            iconMotion: key,
            path: to,
            label,
            current: currentPath === to,
            icon: <Icon className="size-5 stroke-[2.3]" aria-hidden="true" />,
            color,
        })),
    });
    const currentDockTab = educatorContentDestinations.some(({ to }) => currentPath === to)
        ? contentIndex : accountLinks.some(({ to }) => to === currentPath) ? "account" : currentPath;
    if (account) {
        dockTabs.push({
            id: "account",
            label: "Profile",
            icon: <WorkspaceAvatar src={avatar} mobile />,
            shaderColor: "#ff80d7",
            items: [
                ...accountLinks.map(({ key, to, label, icon: Icon, color }) => ({
                    id: to,
                    iconMotion: key,
                    label,
                    path: to,
                    current: currentPath === to,
                    icon: <Icon className="size-5 stroke-[2.3]" aria-hidden="true" />,
                    color,
                })),
                {
                    id: "signout",
                    label: "Sign out",
                    action: signOut,
                    disabled: busy,
                    color: "#ff70a6",
                    icon: <LogOut className="size-5 stroke-[2.3] text-rose-700" aria-hidden="true" />,
                },
            ],
        });
    }

    return (
        <>
            <div className="relative z-50 hidden w-[88px] shrink-0 lg:block">
                <aside
                    className={`group absolute inset-y-0 left-0 flex flex-col rounded-2xl border-3 border-black bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] px-2 py-3 transition-[width,box-shadow] ${open ? "w-[264px] shadow-[6px_6px_0px_#000]" : "w-[72px] shadow-[4px_4px_0px_#000] hover:w-[264px] focus-within:w-[264px] hover:shadow-[6px_6px_0px_#000] focus-within:shadow-[6px_6px_0px_#000]"}`}
                >
                    <Link
                        to="/educator"
                        aria-label="Orbix Educator overview"
                        data-sidebar-motion="brand"
                        className="flex items-center gap-2.5 overflow-hidden border-b-2 border-black/15 px-1 pb-3 pt-0.5"
                    >
                        <OrbixLogo data-sidebar-icon="" className="size-10 shrink-0" />
                        <span
                            className={`whitespace-nowrap ${open ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                        >
                            <span className="block text-2xl font-black leading-tight">Orbix</span>
                            <span className="block text-[11px] font-bold text-neutral-600">Educator Workspace</span>
                        </span>
                    </Link>
                    <nav
                        aria-label="Educator navigation"
                        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overflow-x-hidden px-0.5 pb-2 pr-1 pt-2.5"
                    >
                        <div className="space-y-1">
                            {[overview, analytics].map(({ key, to, label, icon: Icon }) => (
                                <NavLink
                                    key={to}
                                    data-sidebar-motion={key}
                                    to={to}
                                    end={to === "/educator"}
                                    aria-label={label}
                                    title={label}
                                    className="relative flex h-11 items-center overflow-hidden rounded-xl border-2 border-transparent text-sm font-bold text-neutral-800 hover:bg-black/5 aria-[current=page]:border-black aria-[current=page]:bg-[#a2ff86] aria-[current=page]:font-black aria-[current=page]:text-black aria-[current=page]:shadow-[2.5px_2.5px_0px_#000]"
                                >
                                    {currentPath === to && (
                                        <span
                                            className={`absolute left-1.5 h-5 w-1 rounded-full bg-black ${open ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                                        />
                                    )}
                                    <span className="grid w-11 shrink-0 place-items-center">
                                        <Icon data-sidebar-icon="" className="size-5 stroke-[2.2]" aria-hidden="true" />
                                    </span>
                                    <span
                                        className={`whitespace-nowrap pl-0.5 ${open ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                                    >
                                        {label}
                                    </span>
                                </NavLink>
                            ))}
                        </div>

                        <div
                            className={`my-2 h-0.5 bg-black/15 transition-[width] ${
                                open ? "w-full" : "mx-auto w-8 group-hover:w-full group-focus-within:w-full"
                            }`}
                        />

                        <SidebarDropdownGroup
                            id="educator-content"
                            label="Content"
                            iconMotion="book"
                            icon={<BookOpen className="size-5 stroke-[2.2]" aria-hidden="true" />}
                            isOpen={openGroup === "content"}
                            onToggle={() => setOpenGroup((prev) => (prev === "content" ? null : "content"))}
                            forceCssExpanded={open}
                            hasActiveChild={educatorContentDestinations.some(({ to }) => to === currentPath)}
                        >
                            {educatorContentDestinations.map(({ key, to, label, icon: Icon }) => (
                                <NavLink
                                    key={to}
                                    data-sidebar-motion={key}
                                    to={to}
                                    aria-label={label}
                                    title={label}
                                    className={`relative flex items-center overflow-hidden rounded-xl border-2 border-transparent text-xs sm:text-[13px] font-bold text-neutral-800 hover:bg-black/5 aria-[current=page]:border-black aria-[current=page]:bg-[#a2ff86] aria-[current=page]:font-black aria-[current=page]:text-black aria-[current=page]:shadow-[2.5px_2.5px_0px_#000] ${
                                        open ? "h-10" : "h-11 group-hover:h-10 group-focus-within:h-10"
                                    }`}
                                >
                                    {currentPath === to && (
                                        <span
                                            className={`absolute left-1.5 h-4 w-1 rounded-full bg-black ${open ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                                        />
                                    )}
                                    <span
                                        className={`grid shrink-0 place-items-center ${
                                            open ? "ml-2 w-9" : "w-11 group-hover:ml-2 group-hover:w-9 group-focus-within:ml-2 group-focus-within:w-9"
                                        }`}
                                    >
                                        <Icon data-sidebar-icon="" className="size-5 stroke-[2.2]" aria-hidden="true" />
                                    </span>
                                    <span
                                        className={`whitespace-nowrap pl-0.5 ${open ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                                    >
                                        {label}
                                    </span>
                                </NavLink>
                            ))}
                        </SidebarDropdownGroup>

                        <SidebarDropdownGroup
                            id="educator-account"
                            label="Account"
                            iconMotion="profile"
                            icon={<UserRound className="size-5 stroke-[2.2]" aria-hidden="true" />}
                            isOpen={openGroup === "account"}
                            onToggle={() => setOpenGroup((prev) => (prev === "account" ? null : "account"))}
                            forceCssExpanded={open}
                            hasActiveChild={accountLinks.some(({ to }) => to === currentPath)}
                        >
                            {accountLinks.map(({ key, to, label, icon: Icon }) => (
                                <NavLink
                                    key={to}
                                    data-sidebar-motion={key}
                                    to={to}
                                    aria-label={label}
                                    title={label}
                                    className={`relative flex items-center overflow-hidden rounded-xl border-2 border-transparent text-xs sm:text-[13px] font-bold text-neutral-800 hover:bg-black/5 aria-[current=page]:border-black aria-[current=page]:bg-[#a2ff86] aria-[current=page]:font-black aria-[current=page]:text-black aria-[current=page]:shadow-[2.5px_2.5px_0px_#000] ${
                                        open ? "h-10" : "h-11 group-hover:h-10 group-focus-within:h-10"
                                    }`}
                                >
                                    {currentPath === to && (
                                        <span
                                            className={`absolute left-1.5 h-4 w-1 rounded-full bg-black ${open ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                                        />
                                    )}
                                    <span
                                        className={`grid shrink-0 place-items-center ${
                                            open ? "ml-2 w-9" : "w-11 group-hover:ml-2 group-hover:w-9 group-focus-within:ml-2 group-focus-within:w-9"
                                        }`}
                                    >
                                        <Icon data-sidebar-icon="" className="size-5 stroke-[2.2]" aria-hidden="true" />
                                    </span>
                                    <span
                                        className={`whitespace-nowrap pl-0.5 ${open ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}
                                    >
                                        {label}
                                    </span>
                                </NavLink>
                            ))}
                        </SidebarDropdownGroup>
                    </nav>
                    {account && (
                        <div
                            ref={menu}
                            className="relative shrink-0 border-t-2 border-black/15 pt-2.5"
                            onBlur={(event) => {
                                if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
                            }}
                        >
                            <button
                                ref={trigger}
                                type="button"
                                aria-label="Educator account menu"
                                data-sidebar-motion="chevron"
                                aria-expanded={open}
                                aria-controls={open ? menuId : undefined}
                                title={`${accountName} (${account.email})`}
                                onClick={() => setOpen((previous) => !previous)}
                                className="-mx-0.5 flex h-14 w-[calc(100%+0.25rem)] items-center overflow-hidden rounded-xl border-2 border-transparent text-left transition-colors hover:border-black/25 hover:bg-black/5 aria-expanded:border-black/25 aria-expanded:bg-black/5"
                            >
                                <span className="relative z-10 shrink-0"><WorkspaceAvatar src={avatar} /></span>
                                <span className="min-w-0 flex-1 pl-2.5">
                                    <span className="block truncate text-sm font-black">{accountName}</span>
                                    <span className="block truncate text-[11px] font-bold text-neutral-600">
                                        {account.email}
                                    </span>
                                </span>
                                <ChevronDown
                                    data-sidebar-icon=""
                                    aria-hidden="true"
                                    className={`mr-2 size-4 shrink-0 stroke-[2.5] transition-transform ${open ? "rotate-180" : ""}`}
                                />
                            </button>
                            {open && (
                                <div
                                    id={menuId}
                                    className="absolute inset-x-0 bottom-full z-[90] mb-2 rounded-2xl border-2 border-black bg-[#FAF6EE] p-2 text-xs text-black shadow-[6px_6px_0px_#000] animate-fadeIn"
                                >
                                    <div className="mb-1.5 border-b-2 border-black/15 px-3 py-2">
                                        <p className="truncate font-black">{accountName}</p>
                                        <p className="truncate text-[11px] font-bold text-neutral-600">{account.email}</p>
                                    </div>
                                    {accountLinks.map(({ key, to, label, icon: Icon }) => (
                                        <Link key={to} to={to} data-sidebar-motion={key} onClick={() => setOpen(false)} className={menuRow}>
                                            <Icon
                                                data-sidebar-icon=""
                                                aria-hidden="true"
                                                className="size-3.5 shrink-0 stroke-[2.5] text-neutral-700"
                                            />
                                            <span className="truncate">{label}</span>
                                        </Link>
                                    ))}
                                    <div className="my-1.5 border-t-2 border-black/15" />
                                    <button
                                        type="button"
                                        disabled={busy}
                                        data-sidebar-motion="signout"
                                        onClick={() => {
                                            trigger.current?.focus();
                                            setOpen(false);
                                            signOut();
                                        }}
                                        className="flex min-h-9 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-black text-rose-700 hover:bg-rose-100/60 disabled:opacity-60"
                                    >
                                        <LogOut data-sidebar-icon="" aria-hidden="true" className="size-3.5 shrink-0 stroke-[2.5]" /> Sign out
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </aside>
            </div>
            <MobileNavigationDock
                tabs={dockTabs}
                currentTab={currentDockTab}
            />
        </>
    );
}
