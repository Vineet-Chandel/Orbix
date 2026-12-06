import React, { useState, useEffect, useRef } from "react";
import {
    Search,
    GraduationCap,
    CheckCircle2,
    MapPin,
    Building,
    X,
    PlusCircle,
    ShieldCheck,
    AlertCircle,
    Lock,
    Clock,
} from "lucide-react";
import { OrbixLoader } from "./ui/loader";
import { searchInstitutions, type InstitutionItem } from "../utils/profileApi";
import { RequestCollegeModal } from "./RequestCollegeModal";
import { CollegeChangeWarningModal } from "./CollegeChangeWarningModal";
import { VerifiedBadge } from "./VerifiedBadge";

export interface CollegeAutocompleteProps {
    inputId?: string;
    value?: string | null; // collegeId (UUID)
    selectedCollege?: InstitutionItem | null;
    onChange: (college: InstitutionItem | null) => void;
    placeholder?: string;
    disabled?: boolean;
    canChangeCollege?: boolean;
    showChangeWarningModal?: boolean;
    collegeUpdatedAt?: string | null;
    collegeLockRemainingMs?: number;
    nextAllowedCollegeChangeAt?: string | null;
    hideFooterNote?: boolean;
    selectedCardVariant?: "card" | "inline";
    renderUnselectedFooter?: (openRequestModal: () => void) => React.ReactNode;
}

export function CollegeAutocomplete({
    inputId,
    value: _value,
    selectedCollege,
    onChange,
    placeholder = "Search by college name, acronym (IIT, NIT), or city",
    disabled = false,
    canChangeCollege = true,
    showChangeWarningModal = true,
    collegeUpdatedAt: _collegeUpdatedAt,
    collegeLockRemainingMs = 0,
    nextAllowedCollegeChangeAt,
    hideFooterNote = false,
    selectedCardVariant = "card",
    renderUnselectedFooter,
}: CollegeAutocompleteProps) {
    const [queryText, setQueryText] = useState("");
    const [results, setResults] = useState<InstitutionItem[]>([]);
    const [isOpen, setIsOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
    const [isWarningModalOpen, setIsWarningModalOpen] = useState(false);

    const inputRef = useRef<HTMLInputElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const listboxRef = useRef<HTMLUListElement>(null);
    const abortControllerRef = useRef<AbortController | null>(null);

    // Close dropdown when clicking outside (mouse and touch)
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent | TouchEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("touchstart", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("touchstart", handleClickOutside);
        };
    }, []);

    // Global Escape key listener when dropdown is open
    useEffect(() => {
        const handleGlobalKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen) {
                setIsOpen(false);
            }
        };
        window.addEventListener("keydown", handleGlobalKeyDown);
        return () => window.removeEventListener("keydown", handleGlobalKeyDown);
    }, [isOpen]);

    // Debounced search with AbortController
    useEffect(() => {
        const trimmed = queryText.trim();

        // If query is too short, reset
        if (trimmed.length < 2) {
            setResults([]);
            setIsLoading(false);
            setHasSearched(false);
            setSearchError(null);
            return;
        }

        // Abort previous in-flight request
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }

        const controller = new AbortController();
        abortControllerRef.current = controller;

        setIsLoading(true);
        setSearchError(null);

        const debounceTimer = setTimeout(async () => {
            try {
                const data = await searchInstitutions(trimmed, {
                    limit: 15,
                    signal: controller.signal,
                });
                setResults(data);
                setHasSearched(true);
                setHighlightedIndex(data.length > 0 ? 0 : -1);
            } catch (err: any) {
                if (
                    err?.name === "AbortError" ||
                    controller.signal.aborted ||
                    String(err?.message || "").toLowerCase().includes("abort")
                ) {
                    return; // Ignore aborted fetches
                }
                console.error("Institution autocomplete error:", err);
                setSearchError("Failed to search institutions. Check your connection.");
            } finally {
                setIsLoading(false);
            }
        }, 300);

        return () => {
            clearTimeout(debounceTimer);
            controller.abort();
        };
    }, [queryText]);

    // Scroll highlighted item into view
    useEffect(() => {
        if (highlightedIndex >= 0 && listboxRef.current) {
            const item = listboxRef.current.children[highlightedIndex] as HTMLElement;
            if (item) {
                item.scrollIntoView({ block: "nearest" });
            }
        }
    }, [highlightedIndex]);

    // Handle Keyboard Navigation (ARIA Combobox)
    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!isOpen) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                setIsOpen(true);
                e.preventDefault();
            }
            return;
        }

        switch (e.key) {
            case "ArrowDown":
                e.preventDefault();
                setHighlightedIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
                break;
            case "ArrowUp":
                e.preventDefault();
                setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
                break;
            case "Enter":
                e.preventDefault();
                if (highlightedIndex >= 0 && highlightedIndex < results.length) {
                    handleSelect(results[highlightedIndex]);
                } else if (results.length > 0) {
                    handleSelect(results[0]);
                }
                break;
            case "Escape":
                e.preventDefault();
                setIsOpen(false);
                break;
            case "Tab":
                setIsOpen(false);
                break;
        }
    };

    const handleSelect = (item: InstitutionItem) => {
        onChange(item);
        setIsOpen(false);
        setQueryText("");
        setResults([]);
    };

    const handleClearSelection = () => {
        onChange(null);
        setQueryText("");
        setResults([]);
        setTimeout(() => inputRef.current?.focus(), 50);
    };

    // If an institution is currently selected, display the verified selection badge card
    if (selectedCollege) {
        const isInline = selectedCardVariant === "inline";
        return (
            <div className="w-full space-y-2">
                <div
                    className={
                        isInline
                            ? "p-3.5 rounded-xl bg-[#FAF6EE] border-2 border-black flex flex-col gap-3 transition-all"
                            : "p-3.5 sm:p-4 rounded-xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] flex flex-col sm:flex-row sm:items-center justify-between gap-3 group transition-all"
                    }
                >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center flex-shrink-0 text-black shadow-[1px_1px_0px_#000] mt-0.5">
                            <GraduationCap className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5]" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-semibold text-black leading-snug break-words tracking-tight">
                                {selectedCollege.officialName}
                                {selectedCollege.verificationStatus === "verified" && (
                                    <span className="inline-flex align-middle ml-1.5">
                                        <VerifiedBadge size="sm" title="Verified Institution" />
                                    </span>
                                )}
                            </h4>
                            <div className="flex items-center gap-x-2.5 gap-y-1 text-[11px] text-neutral-700 font-semibold mt-1.5 flex-wrap">
                                {(selectedCollege.city || selectedCollege.state) && (
                                    <span className="inline-flex items-center gap-1">
                                        <MapPin className="w-3 h-3 text-neutral-500 shrink-0" />
                                        <span>{[selectedCollege.city, selectedCollege.state].filter(Boolean).join(", ")}</span>
                                    </span>
                                )}
                                {selectedCollege.institutionType && (
                                    <span className="inline-flex items-center gap-1 text-black font-bold">
                                        <Building className="w-3 h-3 text-neutral-500 shrink-0" />
                                        <span>{selectedCollege.institutionType}</span>
                                    </span>
                                )}
                                {selectedCollege.aisheCode && (
                                    <span className="font-mono text-[10px] bg-white border border-black/40 px-1.5 py-0.5 rounded font-bold text-black">
                                        AISHE: {selectedCollege.aisheCode}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {!disabled && (
                        <div className={`flex items-center ${isInline ? "justify-end pt-2 border-t border-black/15" : "justify-end sm:self-center"} flex-shrink-0`}>
                            <button
                                type="button"
                                onClick={() => {
                                    if (showChangeWarningModal && canChangeCollege !== false) {
                                        setIsWarningModalOpen(true);
                                    } else if (canChangeCollege !== false) {
                                        handleClearSelection();
                                    } else {
                                        setIsWarningModalOpen(true);
                                    }
                                }}
                                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-black border-2 border-black text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-[1.5px_1.5px_0px_#000] hover:shadow-none hover:translate-x-[1px] hover:translate-y-[1px] ${canChangeCollege === false ? "bg-amber-100 hover:bg-amber-200" : "bg-white hover:bg-neutral-100"
                                    }`}
                                title={canChangeCollege === false ? "College affiliation is locked for 3 days" : "Change or remove selected institution"}
                            >
                                {canChangeCollege === false ? (
                                    <>
                                        <Lock className="w-3.5 h-3.5 stroke-[2.5]" />
                                        <span>Locked</span>
                                    </>
                                ) : (
                                    <>
                                        <X className="w-3.5 h-3.5 stroke-[2.5]" />
                                        <span>Change college</span>
                                    </>
                                )}
                            </button>
                        </div>
                    )}
                </div>

                {!hideFooterNote && (
                    canChangeCollege === false ? (
                        <div className="flex items-center gap-1.5 px-1 text-[11px] text-amber-800 font-bold">
                            <Clock className="w-3.5 h-3.5 text-amber-600 flex-shrink-0 stroke-[2.5]" />
                            <span>College identity locked (3-day cooldown active). Click Locked button to view status.</span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-1.5 px-1 text-[11px] text-neutral-600 font-semibold">
                            <ShieldCheck className="w-3.5 h-3.5 text-black flex-shrink-0 stroke-[2.5]" />
                            <span>Cross-referenced against official AISHE directory & UGC gazette registers.</span>
                        </div>
                    )
                )}

                {/* College Change / Deletion Warning & Cooldown Modal */}
                <CollegeChangeWarningModal
                    isOpen={isWarningModalOpen}
                    onClose={() => setIsWarningModalOpen(false)}
                    onConfirm={handleClearSelection}
                    currentCollegeName={selectedCollege.officialName}
                    isLocked={canChangeCollege === false}
                    remainingMs={collegeLockRemainingMs}
                    nextAllowedDate={nextAllowedCollegeChangeAt}
                />
            </div>
        );
    }

    return (
        <div
            ref={containerRef}
            className="relative w-full"
            onBlur={(e) => {
                if (containerRef.current && !containerRef.current.contains(e.relatedTarget as Node)) {
                    setIsOpen(false);
                }
            }}
        >
            {/* Backdrop overlay for clean click-outside and visual separation */}
            {isOpen && queryText.trim().length >= 2 && (
                <div
                    className="fixed inset-0 z-40 bg-black/15 backdrop-blur-[0.5px] transition-opacity cursor-default"
                    onClick={() => setIsOpen(false)}
                    aria-hidden="true"
                />
            )}

            {/* Input Container */}
            <div className="relative">
                <div className="relative flex items-center">
                    <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 pointer-events-none stroke-[2.5]" />

                    <input
                        id={inputId}
                        ref={inputRef}
                        type="text"
                        role="combobox"
                        aria-expanded={isOpen}
                        aria-autocomplete="list"
                        aria-controls="institution-search-listbox"
                        aria-activedescendant={
                            highlightedIndex >= 0 ? `inst-option-${highlightedIndex}` : undefined
                        }
                        disabled={disabled}
                        value={queryText}
                        onChange={(e) => {
                            setQueryText(e.target.value);
                            setIsOpen(true);
                        }}
                        onFocus={() => {
                            if (queryText.trim().length >= 2) setIsOpen(true);
                        }}
                        onKeyDown={handleKeyDown}
                        placeholder={placeholder}
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl bg-[#FAF6EE] border-2 border-black text-base sm:text-sm font-bold text-black placeholder:text-neutral-400 placeholder:font-medium focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 shadow-[2px_2px_0px_#000] transition-all"
                    />

                    <div className="absolute right-3 flex items-center gap-1.5">
                        {isLoading && <OrbixLoader size="xs" variant="minimal" color="#000000" />}
                        {queryText && !isLoading && (
                            <button
                                type="button"
                                onClick={() => {
                                    setQueryText("");
                                    setResults([]);
                                    setIsOpen(false);
                                    inputRef.current?.focus();
                                }}
                                className="p-1 rounded-md text-neutral-500 hover:text-black hover:bg-neutral-200/50 transition-colors cursor-pointer"
                                aria-label="Clear search input"
                            >
                                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                        )}
                    </div>
                </div>

                {/* Dropdown Menu - Directly attached under input with elevated z-index */}
                {isOpen && queryText.trim().length >= 2 && (
                    <div className="absolute z-50 left-0 right-0 top-full mt-2 rounded-2xl bg-white border-2 border-black shadow-[6px_6px_0px_#000] overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
                        {/* Dropdown Header */}
                        <div className="px-3.5 py-2.5 bg-[#FAF6EE] border-b-2 border-black flex items-center justify-between gap-2 text-xs font-black text-black">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <Building className="w-4 h-4 text-black stroke-[2.5] shrink-0" />
                                <span className="truncate">
                                    {results.length > 0
                                        ? `${results.length} verified ${results.length === 1 ? "match" : "matches"}`
                                        : `Results for "${queryText}"`}
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                className="min-h-[32px] text-neutral-700 hover:text-black font-black text-xs px-2.5 py-1 rounded-md hover:bg-black/10 transition-colors cursor-pointer flex items-center gap-1 shrink-0"
                                aria-label="Close search dropdown"
                            >
                                <span>Close</span>
                                <span className="hidden sm:inline font-mono text-[10px] bg-neutral-200 px-1 py-0.5 rounded">Esc</span>
                            </button>
                        </div>

                        {/* Error Banner */}
                        {searchError && (
                            <div className="p-3 bg-rose-50 border-b-2 border-black flex items-center gap-2 text-rose-800 text-xs font-bold">
                                <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                                <span>{searchError}</span>
                            </div>
                        )}

                        {/* Results List */}
                        {results.length > 0 && (
                            <ul
                                ref={listboxRef}
                                id="institution-search-listbox"
                                role="listbox"
                                className="max-h-64 overflow-y-auto divide-y-2 divide-neutral-100 py-1"
                            >
                                {results.map((item, idx) => {
                                    const isHighlighted = idx === highlightedIndex;
                                    return (
                                        <li
                                            key={item.id}
                                            id={`inst-option-${idx}`}
                                            role="option"
                                            aria-selected={isHighlighted}
                                            onMouseEnter={() => setHighlightedIndex(idx)}
                                            onClick={() => handleSelect(item)}
                                            className={`group px-3.5 py-3 flex items-start sm:items-center justify-between gap-2.5 cursor-pointer transition-all ${isHighlighted
                                                ? "bg-[#FFE566]/25 border-l-4 border-l-black pl-2.5"
                                                : "hover:bg-neutral-50 border-l-4 border-l-transparent pl-2.5"
                                                }`}
                                        >
                                            <div className="min-w-0 flex-1">
                                                <span className="text-xs sm:text-[13px] font-black text-black tracking-tight leading-snug break-words">
                                                    {item.officialName}
                                                    {item.verificationStatus === "verified" && (
                                                        <span className="inline-flex align-middle ml-1.5">
                                                            <VerifiedBadge size="xs" title="Verified Institution" />
                                                        </span>
                                                    )}
                                                </span>
                                                <div className="flex items-center gap-x-2 gap-y-1 text-[11px] text-neutral-600 font-semibold mt-1 flex-wrap">
                                                    {(item.city || item.state) && (
                                                        <span className="inline-flex items-center gap-1">
                                                            <MapPin className="w-3 h-3 text-neutral-500 shrink-0" />
                                                            <span>{[item.city, item.state].filter(Boolean).join(", ")}</span>
                                                        </span>
                                                    )}
                                                    {item.institutionType && (
                                                        <span className="text-neutral-600">• {item.institutionType}</span>
                                                    )}
                                                    {item.aisheCode && (
                                                        <span className="font-mono text-[9px] bg-neutral-100 border border-black/30 px-1 rounded font-bold text-neutral-800">
                                                            {item.aisheCode}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleSelect(item);
                                                }}
                                                className="min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-lg sm:rounded-xl bg-[#a2ff86] text-black hover:bg-[#8ee673] border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[1px_1px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] active:translate-x-[1.5px] active:translate-y-[1.5px] text-[11px] sm:text-xs font-black uppercase tracking-wider flex items-center gap-1 transition-all flex-shrink-0 cursor-pointer select-none mt-0.5 sm:mt-0"
                                            >
                                                <span>Select</span>
                                                <CheckCircle2 className="w-3.5 h-3.5 text-black stroke-[2.5]" />
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}

                        {/* Empty State */}
                        {!isLoading && hasSearched && results.length === 0 && !searchError && (
                            <div className="p-6 text-center space-y-3">
                                <div className="w-11 h-11 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center mx-auto text-black shadow-[2px_2px_0px_#000]">
                                    <Building className="w-5 h-5 stroke-[2.5]" />
                                </div>
                                <div className="space-y-1">
                                    <p className="text-xs font-black text-black">
                                        No verified institutions found for "{queryText}"
                                    </p>
                                    <p className="text-[11px] text-neutral-600 max-w-sm mx-auto leading-relaxed font-medium">
                                        Only institutions verified against official Ministry of Education / AISHE registers can be selected.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsOpen(false);
                                        setIsRequestModalOpen(true);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black text-[#a2ff86] hover:bg-neutral-900 border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] transition-transform hover:scale-[1.02] cursor-pointer"
                                >
                                    <PlusCircle className="w-3.5 h-3.5 stroke-[2.5]" />
                                    <span>Request College Addition</span>
                                </button>
                            </div>
                        )}

                        {/* Dropdown Footer */}
                        <div className="p-2.5 bg-[#FAF6EE] border-t-2 border-black flex items-center justify-between text-[11px] font-bold text-neutral-700">
                            <span className="inline-flex items-center gap-1">
                                <ShieldCheck className="w-3.5 h-3.5 text-black stroke-[2.5]" />
                                <span>Official Indian Higher Education Directory</span>
                            </span>
                            <button
                                type="button"
                                onClick={() => {
                                    setIsOpen(false);
                                    setIsRequestModalOpen(true);
                                }}
                                className="text-black hover:underline font-black cursor-pointer underline-offset-2"
                            >
                                Request Addition
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Helper label below input */}
            {renderUnselectedFooter ? (
                renderUnselectedFooter(() => setIsRequestModalOpen(true))
            ) : (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-neutral-600 font-semibold mt-2 px-0.5">
                        <span>Type at least 2 characters to search by official name, short form (e.g. IIT, NIT, BITS), or city.</span>
                        <button
                            type="button"
                            onClick={() => setIsRequestModalOpen(true)}
                            className="text-black underline hover:text-neutral-700 font-black transition-colors cursor-pointer shrink-0"
                        >
                            Can't find your college?
                        </button>
                    </div>

                    {!hideFooterNote && (
                        <div className="flex items-center gap-1.5 px-0.5 mt-2 text-[11px] text-neutral-600 font-semibold">
                            <ShieldCheck className="w-3.5 h-3.5 text-black flex-shrink-0 stroke-[2.5]" />
                            <span>Selected college identity will be locked for <b>3 days</b> once saved to your profile.</span>
                        </div>
                    )}
                </>
            )}

            {/* Request College Modal */}
            <RequestCollegeModal
                isOpen={isRequestModalOpen}
                onClose={() => setIsRequestModalOpen(false)}
                initialQuery={queryText}
                onSubmitted={() => {
                    setIsRequestModalOpen(false);
                }}
            />
        </div>
    );
}
