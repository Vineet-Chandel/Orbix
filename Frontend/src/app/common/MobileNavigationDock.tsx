import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, matchPath, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";

const ORBIT_EASE = [0.22, 1, 0.36, 1] as const;
const STAGE_W = 400;
const STAGE_H = 238;
const HUB_X = 200;
const HUB_Y = 216;
const ORBIT_R = 162;

function computeOrbitAngles(count: number): number[] {
    if (count <= 0) return [];
    if (count === 1) return [90];
    if (count === 2) return [126, 54];
    if (count === 3) return [144, 90, 36];
    if (count === 4) return [156, 112, 68, 24];
    if (count === 5) return [164, 127, 90, 53, 16];
    const start = 170;
    const end = 10;
    return Array.from({ length: count }, (_, i) => start - (i * (start - end)) / (count - 1));
}

function semiCircleArcPath(cx: number, cy: number, r: number): string {
    return `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
}

interface OrbitalFanMenuProps {
    tab: DockTab;
    pathname: string;
    onClose: () => void;
    onSelect: (item: DockItem) => void;
    onMenuMount: (menuEl: HTMLDivElement | null) => void;
}

function OrbitalFanMenu({ tab, pathname, onClose, onSelect, onMenuMount }: OrbitalFanMenuProps) {
    const prefersReducedMotion = useReducedMotion();
    const items = tab.items ?? [];
    const angles = computeOrbitAngles(items.length);

    const nodes = items.map((item, index) => {
        const deg = angles[index] ?? 90;
        const rad = (deg * Math.PI) / 180;
        const x = HUB_X + ORBIT_R * Math.cos(rad);
        const y = HUB_Y - ORBIT_R * Math.sin(rad);
        const isCurrent = Boolean(
            item.current ?? (item.path && matchPath({ path: item.path, end: false }, pathname))
        );
        return {
            item,
            index,
            x,
            y,
            isCurrent,
        };
    });

    return (
        <div className="pointer-events-none absolute bottom-[calc(100%+0.65rem)] inset-x-0 flex justify-center">
            <motion.div
                key={tab.id}
                id={`orbix-mobile-navigation-menu-${tab.id}`}
                role="region"
                aria-label={`${tab.label} navigation orbit`}
                ref={onMenuMount}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 14 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 10 }}
                transition={prefersReducedMotion ? { duration: 0.1 } : { duration: 0.22, ease: ORBIT_EASE }}
                style={{ transformOrigin: "bottom center" }}
                className="pointer-events-none relative w-full max-w-[calc((100dvh-7.5rem)*1.68)] aspect-[400/238] select-none"
            >
                {/* Single Orbital Circumference & Subtle Radial Guides */}
                <svg
                    aria-hidden="true"
                    viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
                    className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                >
                    {/* Main orbital circumference connecting all fields */}
                    <motion.path
                        d={semiCircleArcPath(HUB_X, HUB_Y, ORBIT_R)}
                        fill="none"
                        stroke="rgba(250,246,238,0.75)"
                        strokeWidth="2"
                        strokeDasharray="6 6"
                        strokeLinecap="round"
                        initial={prefersReducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
                        animate={
                            prefersReducedMotion
                                ? { pathLength: 1 }
                                : { pathLength: 1, strokeDashoffset: [0, -24] }
                        }
                        transition={
                            prefersReducedMotion
                                ? { duration: 0 }
                                : {
                                      pathLength: { duration: 0.42, ease: ORBIT_EASE },
                                      strokeDashoffset: { duration: 3.6, repeat: Infinity, ease: "linear" },
                                  }
                        }
                    />

                    {/* Subtle radial spokes from dock origin to each orbital node */}
                    {nodes.map(({ item, index, x, y, isCurrent }) => (
                        <motion.line
                            key={`spoke-${item.id}`}
                            x1={HUB_X}
                            y1={HUB_Y}
                            x2={x}
                            y2={y}
                            stroke={isCurrent ? "rgba(162,255,134,0.85)" : "rgba(250,246,238,0.28)"}
                            strokeWidth={isCurrent ? 2 : 1.2}
                            strokeDasharray={isCurrent ? undefined : "3 5"}
                            strokeLinecap="round"
                            initial={prefersReducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
                            animate={{ pathLength: 1 }}
                            transition={
                                prefersReducedMotion
                                    ? { duration: 0 }
                                    : { duration: 0.3, delay: 0.04 + index * 0.035, ease: ORBIT_EASE }
                            }
                        />
                    ))}
                </svg>

                {/* Orbital Action Nodes Placed Around the Half-Circle Circumference */}
                {nodes.map(({ item, index, x, y, isCurrent }) => {
                    const hubDx = HUB_X - x;
                    const hubDy = HUB_Y - y;
                    const leftPct = `${(x / STAGE_W) * 100}%`;
                    const topPct = `${(y / STAGE_H) * 100}%`;

                    const nodeContent = (
                        <>
                            <div className="relative">
                                {isCurrent && (
                                    <motion.span
                                        aria-hidden="true"
                                        initial={false}
                                        animate={
                                            prefersReducedMotion
                                                ? { scale: 1 }
                                                : { scale: [1, 1.13, 1], opacity: [0.85, 0.35, 0.85] }
                                        }
                                        transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                                        className="absolute -inset-1 rounded-[18px] border-2 border-black bg-[#a2ff86]/75 pointer-events-none"
                                    />
                                )}
                                <span
                                    data-sidebar-icon=""
                                    className="relative flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-2xl border-2 border-black text-black shadow-[2.5px_2.5px_0px_#000] transition-shadow group-hover/node:shadow-[3.5px_3.5px_0px_#000]"
                                    style={{ backgroundColor: item.color }}
                                >
                                    {item.icon}
                                </span>

                                {item.badge !== undefined ? (
                                    <span
                                        className={`absolute -top-1.5 -right-1.5 z-10 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full border-[1.5px] border-black text-[9.5px] font-black text-black shadow-[1px_1px_0px_#000] ${
                                            item.badgeVariant === "danger" ? "bg-[#FF6B6B]" : "bg-[#FFE566]"
                                        }`}
                                    >
                                        {item.badge}
                                    </span>
                                ) : isCurrent ? (
                                    <span className="absolute -top-1.5 -right-1.5 z-10 flex h-[18px] w-[18px] items-center justify-center rounded-full border-[1.5px] border-black bg-[#a2ff86] text-black shadow-[1px_1px_0px_#000]">
                                        <Check aria-hidden="true" className="h-2.5 w-2.5 stroke-[3.2]" />
                                    </span>
                                ) : null}
                            </div>

                            <span
                                className={`mt-1.5 max-w-[82px] sm:max-w-[92px] truncate rounded-full border-[1.5px] border-black px-2 py-0.5 text-[9.5px] sm:text-[10px] font-black leading-tight text-black shadow-[1.5px_1.5px_0px_#000] transition-colors ${
                                    isCurrent ? "bg-[#a2ff86]" : "bg-white group-hover/node:bg-[#FFE566]"
                                }`}
                            >
                                {item.label}
                            </span>
                        </>
                    );

                    const commonClass =
                        "group/node pointer-events-auto flex flex-col items-center text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white rounded-2xl cursor-pointer disabled:opacity-60";

                    const commonProps = {
                        "data-sidebar-motion": item.iconMotion ?? item.id,
                        "aria-label": item.label,
                        title: item.label,
                        "aria-current": isCurrent ? ("page" as const) : undefined,
                        className: commonClass,
                        onClick: () => {
                            onClose();
                            item.action?.();
                            onSelect(item);
                        },
                    };

                    return (
                        <div
                            key={item.id}
                            style={{ left: leftPct, top: topPct }}
                            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-10"
                        >
                            <motion.div
                                initial={
                                    prefersReducedMotion
                                        ? false
                                        : { x: hubDx, y: hubDy, scale: 0.35, opacity: 0, rotate: -12 }
                                }
                                animate={{
                                    x: 0,
                                    y: 0,
                                    scale: 1,
                                    opacity: 1,
                                    rotate: 0,
                                    transition: prefersReducedMotion
                                        ? { duration: 0 }
                                        : {
                                              type: "spring",
                                              stiffness: 360,
                                              damping: 23,
                                              mass: 0.85,
                                              delay: 0.03 + index * 0.045,
                                          },
                                }}
                                exit={
                                    prefersReducedMotion
                                        ? { opacity: 0 }
                                        : {
                                              x: hubDx * 0.55,
                                              y: hubDy * 0.55,
                                              scale: 0.4,
                                              opacity: 0,
                                              transition: { duration: 0.15, ease: "easeIn" },
                                          }
                                }
                                whileHover={prefersReducedMotion ? undefined : { scale: 1.09, y: -2 }}
                                whileTap={prefersReducedMotion ? undefined : { scale: 0.91 }}
                            >
                                {item.path ? (
                                    <Link to={item.path} {...commonProps}>
                                        {nodeContent}
                                    </Link>
                                ) : (
                                    <button type="button" disabled={item.disabled} {...commonProps}>
                                        {nodeContent}
                                    </button>
                                )}
                            </motion.div>
                        </div>
                    );
                })}
            </motion.div>
        </div>
    );
}

export interface DockItem {
    id: string;
    label: string;
    icon: ReactNode;
    iconMotion?: string;
    path?: string;
    action?: () => void;
    disabled?: boolean;
    badge?: string | number;
    badgeVariant?: "danger" | "default";
    color: string;
    current?: boolean;
}

export interface DockTab {
    id: string;
    label: string;
    icon: ReactNode;
    iconMotion?: string;
    shaderColor: string;
    path?: string;
    items?: DockItem[];
    badge?: number | string;
}

interface MobileNavigationDockProps {
    tabs: DockTab[];
    currentTab: string;
    onItemSelect?: (item: { id: string; path?: string }) => void;
    layerClassName?: string;
}

export function MobileNavigationDock({
    tabs,
    currentTab,
    onItemSelect,
    layerClassName = "z-[9991]",
}: MobileNavigationDockProps) {
    const { pathname, search } = useLocation();
    const navigate = useNavigate();
    const route = pathname + search;
    const [menu, setMenu] = useState<{ route: string; tabId: string | null }>({ route, tabId: null });
    const openMenu = menu.route === route ? menu.tabId : null;
    if (menu.route !== route) setMenu({ route, tabId: null });
    const menuTrigger = useRef<HTMLButtonElement | null>(null);
    const focusMenuOnOpen = useRef(false);
    const activeTab = tabs.find((tab) => tab.id === openMenu && tab.items);
    const activeMenu = activeTab?.id;
    const highlightedTab = activeMenu ?? currentTab;

    useEffect(() => {
        const desktop = window.matchMedia("(min-width: 1024px)");
        const handleResize = () => {
            if (desktop.matches) setMenu((current) => ({ ...current, tabId: null }));
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || !menuTrigger.current) return;
            const trigger = menuTrigger.current;
            if (trigger.closest("nav")?.contains(document.activeElement)) trigger.focus();
            menuTrigger.current = null;
            setMenu((current) => ({ ...current, tabId: null }));
        };
        desktop.addEventListener("change", handleResize);
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            desktop.removeEventListener("change", handleResize);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, []);

    useEffect(() => {
        if (!openMenu) menuTrigger.current = null;
    }, [openMenu]);

    const handleTabClick = (tab: DockTab, trigger: HTMLButtonElement, fromKeyboard: boolean) => {
        if (tab.items) {
            menuTrigger.current = trigger;
            focusMenuOnOpen.current = fromKeyboard && openMenu !== tab.id;
            setMenu({ route, tabId: openMenu === tab.id ? null : tab.id });
        } else if (tab.path) {
            setMenu((current) => ({ ...current, tabId: null }));
            navigate(tab.path);
            onItemSelect?.(tab);
        }
    };

    if (typeof document === "undefined") return null;

    return createPortal(
        <div className={`pointer-events-none fixed inset-0 lg:hidden ${layerClassName}`}>
            <AnimatePresence>
                {activeMenu && (
                    <motion.div
                        key="navigation-backdrop"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => setMenu((current) => ({ ...current, tabId: null }))}
                        className="pointer-events-auto absolute inset-0 bg-black/50"
                    />
                )}
            </AnimatePresence>

            <nav
                id="orbix-mobile-bottom-nav"
                aria-label="Mobile navigation"
                className="pointer-events-auto absolute bottom-[var(--mobile-dock-bottom)] inset-x-0 mx-auto w-[calc(100%-1.5rem)] max-w-md"
            >
                <AnimatePresence mode="wait">
                    {activeTab && (
                        <OrbitalFanMenu
                            key={activeTab.id}
                            tab={activeTab}
                            pathname={pathname}
                            onClose={() => setMenu((current) => ({ ...current, tabId: null }))}
                            onSelect={(item) => onItemSelect?.(item)}
                            onMenuMount={(menuEl) => {
                                if (!menuEl || !focusMenuOnOpen.current) return;
                                focusMenuOnOpen.current = false;
                                menuEl.querySelector<HTMLElement>("a, button")?.focus();
                            }}
                        />
                    )}
                </AnimatePresence>

                {/* Main Toggle Dock Bar with Moving Shader */}
                <div style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }} className="grid h-[var(--mobile-dock-height)] gap-1 rounded-2xl border-2 border-black bg-[#FAF6EE] p-1.5 shadow-[4px_4px_0px_#000]">
                    {tabs.map((tab) => {
                        const isActive = highlightedTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                data-sidebar-motion={tab.iconMotion ?? tab.id}
                                type="button"
                                onClick={(event) => handleTabClick(tab, event.currentTarget, event.detail === 0)}
                                className="relative flex min-w-0 flex-col items-center justify-center rounded-xl border border-black bg-white text-black shadow-[2px_2px_0px_#000] transition-transform active:scale-95 focus-visible:z-20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                                aria-label={tab.label}
                                aria-controls={activeMenu === tab.id ? `orbix-mobile-navigation-menu-${tab.id}` : undefined}
                                aria-current={isActive && !activeMenu && !tab.items ? "page" : undefined}
                                aria-expanded={tab.items ? activeMenu === tab.id : undefined}
                            >
                                {/* Moving Shader / Active Pill Indicator */}
                                {isActive && (
                                    <motion.div
                                        layoutId="mobileNavShader"
                                        className="absolute inset-0 rounded-[inherit] pointer-events-none"
                                        style={{ backgroundColor: tab.shaderColor }}
                                        transition={{
                                            type: "spring",
                                            stiffness: 480,
                                            damping: 32,
                                        }}
                                    />
                                )}

                                {/* Icon and Text Content */}
                                <div
                                    className={`relative z-10 flex flex-col items-center justify-center transition-colors duration-150 ${
                                        isActive
                                            ? "text-black font-black"
                                            : "text-neutral-700 hover:text-black font-bold"
                                    }`}
                                >
                                    <div data-sidebar-icon="" className="relative flex items-center justify-center">
                                        {tab.icon}
                                        {tab.badge !== undefined && (
                                            <span className="absolute -top-1 -right-2 z-20 px-1 h-3.5 min-w-[14px] flex items-center justify-center rounded-full text-[8.5px] font-black bg-[#FFE566] text-black border border-black shadow-[1px_1px_0px_#000] leading-none pointer-events-none">
                                                {tab.badge}
                                            </span>
                                        )}
                                    </div>
                                    <span className="text-[10px] tracking-tight mt-0.5 leading-none">
                                        {tab.label}
                                    </span>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </nav>
        </div>,
        document.body
    );
}
