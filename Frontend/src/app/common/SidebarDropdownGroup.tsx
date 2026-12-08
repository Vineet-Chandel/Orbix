import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

const DROPDOWN_EASE = [0.22, 1, 0.36, 1] as const;

interface SidebarDropdownGroupProps {
    id: string;
    label: string;
    icon: ReactNode;
    iconMotion?: string;
    isOpen: boolean;
    onToggle: () => void;
    /**
     * Pass a boolean when expansion is state-controlled (Personal & Club sidebars).
     * Omit to use CSS `group-hover` / `group-focus-within` expansion (Educator sidebar).
     */
    isExpanded?: boolean;
    /** Forces expanded styling even when `isExpanded` is omitted (e.g. account menu open). */
    forceCssExpanded?: boolean;
    hasActiveChild?: boolean;
    badge?: ReactNode;
    collapsedDot?: boolean;
    children: ReactNode;
}

export function SidebarDropdownGroup({
    id,
    label,
    icon,
    iconMotion,
    isOpen,
    onToggle,
    isExpanded,
    forceCssExpanded = false,
    hasActiveChild = false,
    badge,
    collapsedDot = false,
    children,
}: SidebarDropdownGroupProps) {
    const prefersReducedMotion = useReducedMotion();
    const cssControlled = isExpanded === undefined;
    const showExpandedContent = cssControlled || isExpanded;

    const treeContainerClass = cssControlled
        ? forceCssExpanded
            ? "pt-1 pb-0.5 ml-[21px] pl-2.5 border-l-[1.5px] border-black/20 space-y-1"
            : "pt-1 pb-0.5 space-y-1 transition-[margin,padding,border-color] duration-200 ml-0 pl-0 border-l-0 group-hover:ml-[21px] group-hover:pl-2.5 group-hover:border-l-[1.5px] group-hover:border-black/20 group-focus-within:ml-[21px] group-focus-within:pl-2.5 group-focus-within:border-l-[1.5px] group-focus-within:border-black/20"
        : isExpanded
        ? "pt-1 pb-0.5 ml-[19px] sm:ml-[21px] pl-2.5 border-l-[1.5px] border-black/20 space-y-1"
        : "pt-1 pb-0.5 space-y-1";

    return (
        <div className="space-y-0.5">
            <button
                type="button"
                data-sidebar-motion={iconMotion}
                onClick={onToggle}
                aria-expanded={isOpen}
                title={isExpanded === false ? label : undefined}
                className={`flex items-center h-11 rounded-xl text-xs sm:text-sm transition-colors duration-150 group/trigger select-none cursor-pointer relative w-full border-2 border-transparent hover:bg-black/5 ${
                    isOpen || hasActiveChild
                        ? "bg-black/[0.04] text-black"
                        : "text-neutral-800 hover:text-black"
                }`}
            >
                <div className="flex items-center w-full min-w-0">
                    <div className="w-10 sm:w-11 h-10 sm:h-11 flex items-center justify-center flex-shrink-0">
                        <span
                            data-sidebar-icon=""
                            className={`w-5 h-5 flex items-center justify-center transition-colors ${
                                isOpen || hasActiveChild
                                    ? "text-black"
                                    : "text-neutral-700 group-hover/trigger:text-black"
                            }`}
                        >
                            {icon}
                        </span>
                    </div>

                    {showExpandedContent && (
                        <span
                            className={`whitespace-nowrap truncate pl-0.5 ${
                                cssControlled
                                    ? forceCssExpanded
                                        ? ""
                                        : "opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
                                    : "animate-fadeIn"
                            } ${
                                isOpen || hasActiveChild
                                    ? "font-black text-black"
                                    : "font-bold text-neutral-800 group-hover/trigger:text-black"
                            }`}
                        >
                            {label}
                        </span>
                    )}
                </div>

                {showExpandedContent && (
                    <div
                        className={`flex items-center gap-1.5 pr-2.5 flex-shrink-0 ml-auto ${
                            cssControlled && !forceCssExpanded
                                ? "opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
                                : ""
                        }`}
                    >
                        {badge}
                        <ChevronDown
                            data-sidebar-icon=""
                            aria-hidden="true"
                            className={`w-4 h-4 text-neutral-600 group-hover/trigger:text-black transition-transform duration-200 stroke-[2.3] flex-shrink-0 ${
                                isOpen ? "rotate-180" : ""
                            }`}
                        />
                    </div>
                )}

                {isExpanded === false && collapsedDot && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#FFE566] border border-black" />
                )}

                {isExpanded === false && (
                    <div className="absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-xl bg-black text-white text-xs font-black border-2 border-black shadow-[3px_3px_0px_#a2ff86] pointer-events-none opacity-0 group-hover/trigger:opacity-100 transition-opacity z-[90] whitespace-nowrap hidden sm:flex items-center gap-1.5">
                        <span>{label}</span>
                    </div>
                )}
            </button>

            <AnimatePresence initial={false}>
                {isOpen && (
                    <motion.div
                        key={`${id}-items`}
                        initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
                        animate={{
                            height: "auto",
                            opacity: 1,
                            transition: prefersReducedMotion
                                ? { duration: 0 }
                                : {
                                      height: { duration: 0.28, ease: DROPDOWN_EASE },
                                      opacity: { duration: 0.22, ease: "easeOut", delay: 0.03 },
                                  },
                        }}
                        exit={{
                            height: 0,
                            opacity: 0,
                            transition: prefersReducedMotion
                                ? { duration: 0 }
                                : {
                                      height: { duration: 0.22, ease: DROPDOWN_EASE },
                                      opacity: { duration: 0.14, ease: "easeIn" },
                                  },
                        }}
                        className="overflow-hidden"
                    >
                        <div className={treeContainerClass}>{children}</div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
