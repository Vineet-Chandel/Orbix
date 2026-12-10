import React, { useState, useRef, useEffect, useId, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Check } from "lucide-react";

export interface NeoSelectOption {
    value: string | number;
    label: string;
    icon?: React.ReactNode;
    disabled?: boolean;
    description?: string;
    style?: React.CSSProperties;
    destructive?: boolean;
}

export interface NeoSelectProps {
    value?: string | number;
    defaultValue?: string | number;
    onChange?: (value: string) => void;
    options?: NeoSelectOption[];
    children?: React.ReactNode;
    placeholder?: string;
    disabled?: boolean;
    className?: string;
    triggerClassName?: string;
    dropdownClassName?: string;
    name?: string;
    id?: string;
    label?: string;
    error?: string;
    "aria-label"?: string;
    size?: "sm" | "md" | "lg";
    portal?: boolean;
    placement?: "bottom" | "top" | "auto" | "inline";
    dropdownWidth?: number | string;
    variant?: "select" | "menu";
    triggerVariant?: "boxed" | "ghost";
    triggerContent?: React.ReactNode;
    align?: "left" | "right";
}

/**
 * NeoSelect — Reusable Neo-Brutalist Select Dropdown Component
 * Replaces default system browser <select> dropdowns with a styled, accessible,
 * in-place Neo-brutalist popover menu with thick black borders, brutalist shadow,
 * and full keyboard navigation.
 */
export const NeoSelect: React.FC<NeoSelectProps> = ({
    value: controlledValue,
    defaultValue,
    onChange,
    options: optionsProp,
    children,
    placeholder = "Select an option...",
    disabled = false,
    className = "",
    triggerClassName = "",
    dropdownClassName = "",
    name,
    id: propId,
    label,
    error,
    "aria-label": ariaLabel,
    size = "md",
    placement = "auto",
    portal = false,
    dropdownWidth,
    variant = "select",
    triggerVariant = "boxed",
    triggerContent,
    align,
}) => {
    const isMenu = variant === "menu";
    const resolvedAlign = align ?? (isMenu ? "right" : "left");
    const generatedId = useId();
    const id = propId || generatedId;
    const listboxId = `${id}-listbox`;

    // Parse options from either `options` prop or child `<option>` elements
    const parsedOptions: NeoSelectOption[] = React.useMemo(() => {
        if (optionsProp && optionsProp.length > 0) {
            return optionsProp;
        }

        const childOptions: NeoSelectOption[] = [];
        React.Children.forEach(children, (child) => {
            if (React.isValidElement(child) && (child.type === "option" || (child.props as any).value !== undefined)) {
                const props = child.props as any;
                childOptions.push({
                    value: props.value !== undefined ? props.value : String(props.children),
                    label: typeof props.children === "string" ? props.children : String(props.value || ""),
                    disabled: Boolean(props.disabled),
                    description: props["data-description"] || props.description,
                    style: props.style,
                });
            }
        });
        return childOptions;
    }, [optionsProp, children]);

    // Handle controlled vs uncontrolled state
    const isControlled = controlledValue !== undefined;
    const [internalValue, setInternalValue] = useState<string | number>(() => {
        if (controlledValue !== undefined) return controlledValue;
        if (defaultValue !== undefined) return defaultValue;
        return parsedOptions[0]?.value ?? "";
    });

    const currentValue = isControlled ? controlledValue : internalValue;

    const [isOpen, setIsOpen] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const [autoPlacement, setAutoPlacement] = useState<"top" | "bottom">("bottom");
    const containerRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const listboxRef = useRef<HTMLUListElement>(null);

    const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
    useLayoutEffect(() => {
        if (!isOpen || !portal) return;
        const position = () => {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (!rect) return;
            const below = window.innerHeight - rect.bottom - 12;
            const above = rect.top - 12;
            const top = placement === "top" || (placement === "auto" && below < 240 && above > below);
            const targetWidth = typeof dropdownWidth === "number"
                ? dropdownWidth
                : typeof dropdownWidth === "string"
                    ? parseInt(dropdownWidth, 10) || rect.width
                    : Math.max(rect.width, isMenu ? 220 : 160);
            const width = Math.min(targetWidth, window.innerWidth - 24);
            const fitsOnRight = rect.left + width <= window.innerWidth - 12;
            const left = resolvedAlign === "right"
                ? Math.min(window.innerWidth - width - 12, Math.max(12, rect.right - width))
                : fitsOnRight
                    ? Math.max(12, rect.left)
                    : Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
            setMenuStyle({
                position: "fixed",
                width,
                left,
                top: top ? undefined : rect.bottom + 6,
                bottom: top ? window.innerHeight - rect.top + 6 : undefined,
                maxHeight: Math.max(0, Math.min(320, top ? above : below)),
                zIndex: 10000,
            });
        };
        position();
        window.addEventListener("resize", position);
        window.addEventListener("scroll", position, true);
        return () => {
            window.removeEventListener("resize", position);
            window.removeEventListener("scroll", position, true);
        };
    }, [isOpen, portal, placement, dropdownWidth, isMenu, resolvedAlign]);

    // Compute dynamic placement
    useEffect(() => {
        if (isOpen && placement === "auto") {
            if (triggerRef.current) {
                const rect = triggerRef.current.getBoundingClientRect();
                const spaceBelow = window.innerHeight - rect.bottom;
                if (spaceBelow < 220 && rect.top > 220) {
                    setAutoPlacement("top");
                } else {
                    setAutoPlacement("bottom");
                }
            }
        }
    }, [isOpen, placement]);

    const effectivePlacement =
        placement === "top" ? "top" : placement === "bottom" ? "bottom" : autoPlacement;
    const horizontalClass = resolvedAlign === "right" ? "right-0 min-w-[13rem]" : "inset-x-0";
    const menuPosition = portal ? "" : placement === "inline" ? "mt-1.5" : effectivePlacement === "top"
        ? `absolute ${horizontalClass} bottom-full mb-1.5`
        : `absolute ${horizontalClass} top-full mt-1.5`;

    // Selected option object
    const selectedOption = parsedOptions.find(
        (opt) =>
            String(opt.value) === String(currentValue) ||
            String(opt.value).toLowerCase() === String(currentValue).toLowerCase() ||
            String(opt.value).toLowerCase() ===
                String(currentValue)
                    .toLowerCase()
                    .split(",")[0]
                    .replace(/['"]/g, "")
                    .trim()
    );

    // Close on click outside and capture Escape while open
    useEffect(() => {
        if (!isOpen) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node) && !listboxRef.current?.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopImmediatePropagation();
                setIsOpen(false);
                triggerRef.current?.focus();
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        window.addEventListener("keydown", handleEscape, true);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            window.removeEventListener("keydown", handleEscape, true);
        };
    }, [isOpen]);

    // Scroll highlighted option into view
    useEffect(() => {
        if (isOpen && highlightedIndex >= 0 && listboxRef.current) {
            const listItems = listboxRef.current.children;
            const targetItem = listItems[highlightedIndex] as HTMLElement;
            if (targetItem) {
                targetItem.scrollIntoView({ block: "nearest" });
            }
        }
    }, [isOpen, highlightedIndex]);

    const handleSelect = (val: string | number) => {
        if (!isMenu && !isControlled) {
            setInternalValue(val);
        }
        onChange?.(String(val));
        setIsOpen(false);
        triggerRef.current?.focus();
    };

    const toggleOpen = () => {
        if (disabled) return;
        if (!isOpen) {
            if (isMenu) {
                setHighlightedIndex(-1);
            } else {
                const initialIdx = parsedOptions.findIndex((opt) => String(opt.value) === String(currentValue));
                setHighlightedIndex(initialIdx >= 0 ? initialIdx : 0);
            }
            setIsOpen(true);
        } else {
            setIsOpen(false);
        }
    };

    // Keyboard navigation
    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (disabled) return;

        switch (e.key) {
            case "ArrowDown":
                e.preventDefault();
                if (!isOpen) {
                    setIsOpen(true);
                    const init = isMenu
                        ? parsedOptions.findIndex((opt) => !opt.disabled)
                        : parsedOptions.findIndex((opt) => String(opt.value) === String(currentValue));
                    setHighlightedIndex(init >= 0 ? init : 0);
                } else {
                    setHighlightedIndex((prev) => {
                        let next = prev + 1;
                        while (next < parsedOptions.length && parsedOptions[next]?.disabled) {
                            next++;
                        }
                        return next < parsedOptions.length ? next : prev;
                    });
                }
                break;

            case "ArrowUp":
                e.preventDefault();
                if (!isOpen) {
                    setIsOpen(true);
                    const init = isMenu
                        ? parsedOptions.findLastIndex((opt) => !opt.disabled)
                        : parsedOptions.findIndex((opt) => String(opt.value) === String(currentValue));
                    setHighlightedIndex(init >= 0 ? init : parsedOptions.length - 1);
                } else {
                    setHighlightedIndex((prev) => {
                        let next = prev - 1;
                        while (next >= 0 && parsedOptions[next]?.disabled) {
                            next--;
                        }
                        return next >= 0 ? next : prev;
                    });
                }
                break;

            case "Home":
                if (isOpen) {
                    e.preventDefault();
                    setHighlightedIndex(0);
                }
                break;

            case "End":
                if (isOpen) {
                    e.preventDefault();
                    setHighlightedIndex(parsedOptions.length - 1);
                }
                break;

            case "Enter":
            case " ":
                e.preventDefault();
                if (isOpen) {
                    if (highlightedIndex >= 0 && highlightedIndex < parsedOptions.length) {
                        const opt = parsedOptions[highlightedIndex];
                        if (opt && !opt.disabled) {
                            handleSelect(opt.value);
                        }
                    }
                } else {
                    toggleOpen();
                }
                break;

            case "Escape":
                if (isOpen) {
                    e.preventDefault();
                    setIsOpen(false);
                    triggerRef.current?.focus();
                }
                break;

            case "Tab":
                if (isOpen) {
                    setIsOpen(false);
                }
                break;
        }
    };

    // Size mappings
    const sizeClasses = {
        sm: "h-9 px-2.5 text-xs rounded-xl",
        md: "h-11 px-3 text-xs sm:text-sm rounded-xl sm:rounded-2xl",
        lg: "h-12 px-4 text-sm rounded-2xl",
    };

    const renderMenu = (menu: React.ReactNode) => portal ? createPortal(menu, document.body) : menu;

    return (
        <div className={`relative ${isMenu || triggerContent ? "inline-flex shrink-0" : "w-full"} ${className}`} ref={containerRef}>
            {label && (
                <label
                    htmlFor={id}
                    className="block text-[11px] font-black uppercase tracking-wider text-neutral-600 mb-1"
                >
                    {label}
                </label>
            )}

            {/* Hidden native input for standard form serialization */}
            {name && !isMenu && (
                <input
                    type="hidden"
                    name={name}
                    value={currentValue !== undefined && currentValue !== null ? String(currentValue) : ""}
                />
            )}

            {/* Trigger Button */}
            <button
                type="button"
                id={id}
                ref={triggerRef}
                onClick={toggleOpen}
                onKeyDown={handleKeyDown}
                disabled={disabled}
                aria-haspopup={isMenu ? "menu" : "listbox"}
                aria-expanded={isOpen}
                aria-controls={listboxId}
                aria-activedescendant={isOpen && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined}
                aria-label={ariaLabel || label}
                className={triggerContent
                    ? triggerVariant === "ghost"
                        ? `flex items-center justify-center rounded-lg p-1.5 bg-transparent hover:bg-neutral-100 text-black font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-black/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none ${triggerClassName}`
                        : `flex items-center justify-center border-2 border-black bg-white hover:bg-neutral-100 text-black font-bold transition-all shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0px_#000] focus:outline-none focus:ring-2 focus:ring-black/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none rounded-lg p-1.5 ${triggerClassName}`
                    : `w-full flex items-center justify-between gap-2 bg-[#FAF6EE] hover:bg-white focus:bg-white text-black border-2 border-black font-bold transition-all shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0px_#000] focus:outline-none focus:ring-2 focus:ring-black/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none ${sizeClasses[size]} ${
                        error ? "border-rose-600 bg-rose-50" : ""
                    } ${triggerClassName}`
                }
            >
                {triggerContent ?? (
                    <>
                        <div className="flex items-center gap-2 truncate text-left min-w-0">
                            {selectedOption?.icon && <span className="flex shrink-0 items-center">{selectedOption.icon}</span>}
                            <span
                                className={`truncate ${!selectedOption ? "text-neutral-500 font-medium" : "text-black font-bold"}`}
                                style={selectedOption?.style}
                            >
                                {selectedOption ? selectedOption.label : placeholder}
                            </span>
                        </div>

                        <ChevronDown
                            className={`w-4 h-4 text-black flex-shrink-0 stroke-[2.5] transition-transform duration-200 ${
                                isOpen ? "rotate-180" : ""
                            }`}
                        />
                    </>
                )}
            </button>

            {/* Dropdown Popover */}
            {isOpen && renderMenu(
                <ul
                    id={listboxId}
                    ref={listboxRef}
                    role={isMenu ? "menu" : "listbox"}
                    aria-activedescendant={highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined}
                    tabIndex={-1}
                    style={portal ? menuStyle : undefined}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => e.stopPropagation()}
                    className={`${menuPosition} z-[100] rounded-xl sm:rounded-2xl bg-white border-2 border-black shadow-[5px_5px_0px_#000] p-1.5 space-y-1 overflow-y-auto max-h-60 animate-fadeIn ${dropdownClassName}`}
                >
                    {parsedOptions.length === 0 ? (
                        <li className="px-3 py-2 text-xs font-bold text-neutral-500 text-center select-none">
                            No options available
                        </li>
                    ) : (
                        parsedOptions.map((opt, idx) => {
                            const isSelected = !isMenu && String(opt.value) === String(currentValue);
                            const isHighlighted = idx === highlightedIndex;

                            return (
                                <li
                                    key={`${opt.value}-${idx}`}
                                    id={`${listboxId}-opt-${idx}`}
                                    role={isMenu ? "menuitem" : "option"}
                                    {...(!isMenu ? { "aria-selected": isSelected } : {})}
                                    aria-disabled={opt.disabled}
                                    onClick={() => {
                                        if (!opt.disabled) handleSelect(opt.value);
                                    }}
                                    onMouseEnter={() => {
                                        if (!opt.disabled) setHighlightedIndex(idx);
                                    }}
                                    className={`px-3 py-2 text-xs sm:text-sm rounded-lg sm:rounded-xl cursor-pointer flex items-center justify-between gap-2 transition-colors select-none ${
                                        opt.disabled
                                            ? "opacity-40 cursor-not-allowed"
                                            : isSelected
                                            ? "bg-[#a2ff86] text-black font-black border border-black shadow-[1px_1px_0px_#000]"
                                            : opt.destructive
                                            ? isHighlighted
                                                ? "bg-red-50 text-red-700 font-bold"
                                                : "text-red-600 font-bold hover:bg-red-50 hover:text-red-700"
                                            : isHighlighted
                                            ? "bg-[#FAF6EE] text-black font-bold"
                                            : "text-neutral-800 font-bold hover:bg-[#FAF6EE] hover:text-black"
                                    }`}
                                >
                                    <div className="flex items-center gap-2 truncate min-w-0">
                                        {opt.icon && <span className="flex shrink-0 items-center">{opt.icon}</span>}
                                        <div className="truncate">
                                            <div className="truncate text-xs sm:text-sm" style={opt.style}>
                                                {opt.label}
                                            </div>
                                            {opt.description && (
                                                <div className="text-[10px] text-neutral-500 font-medium truncate font-sans">
                                                    {opt.description}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {isSelected && (
                                        <Check className="w-3.5 h-3.5 stroke-[3] text-black flex-shrink-0" />
                                    )}
                                </li>
                            );
                        })
                    )}
                </ul>
            )}

            {error && <p className="text-[11px] font-bold text-rose-600 mt-1">{error}</p>}
        </div>
    );
};

export default NeoSelect;
