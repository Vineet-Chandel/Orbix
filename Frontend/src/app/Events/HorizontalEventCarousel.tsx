import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export interface HorizontalEventCarouselProps<T> {
    title: string;
    items: T[];
    renderItem: (item: T) => React.ReactNode;
    emptyState?: React.ReactNode;
}

/**
 * Reusable neo-brutalist horizontally scrollable carousel for College & National Events Hub sections.
 * Keeps full untruncated section titles and provides w-8 h-8 prev/next controls when scrollable.
 */
export function HorizontalEventCarousel<T>({
    title,
    items,
    renderItem,
    emptyState,
}: HorizontalEventCarouselProps<T>) {
    const trackRef = useRef<HTMLDivElement>(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(items.length > 1);

    const updateScrollState = useCallback(() => {
        const el = trackRef.current;
        if (!el) return;
        const maxScrollLeft = el.scrollWidth - el.clientWidth;
        setCanScrollLeft(el.scrollLeft > 4);
        setCanScrollRight(maxScrollLeft > 4 && el.scrollLeft < maxScrollLeft - 4);
    }, []);

    useEffect(() => {
        const el = trackRef.current;
        if (!el) return;

        updateScrollState();
        el.addEventListener("scroll", updateScrollState, { passive: true });
        const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateScrollState) : null;
        observer?.observe(el);

        return () => {
            el.removeEventListener("scroll", updateScrollState);
            observer?.disconnect();
        };
    }, [items.length, updateScrollState]);

    const scrollByStep = (direction: -1 | 1) => {
        const el = trackRef.current;
        if (!el) return;
        const reducedMotion =
            typeof window !== "undefined" &&
            typeof window.matchMedia === "function" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const distance = Math.max(280, Math.round(el.clientWidth * 0.78));
        el.scrollBy({
            left: direction * distance,
            behavior: reducedMotion ? "auto" : "smooth",
        });
    };

    const showControls = items.length > 1 && (canScrollLeft || canScrollRight);

    return (
        <div className="min-w-0">
            <div className="flex items-center justify-between gap-3 mb-3.5">
                <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-neutral-950">
                    {title}
                </h2>

                {showControls && (
                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => scrollByStep(-1)}
                            disabled={!canScrollLeft}
                            aria-label={`Scroll ${title} left`}
                            title="Previous events"
                            className="w-8 h-8 rounded-full bg-white hover:bg-[#FDE047] text-black border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-white active:translate-y-0.5 active:shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-black focus-visible:outline-offset-2"
                        >
                            <ChevronLeft className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            onClick={() => scrollByStep(1)}
                            disabled={!canScrollRight}
                            aria-label={`Scroll ${title} right`}
                            title="More events"
                            className="w-8 h-8 rounded-full bg-white hover:bg-[#FDE047] text-black border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-white active:translate-y-0.5 active:shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-black focus-visible:outline-offset-2"
                        >
                            <ChevronRight className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                        </button>
                    </div>
                )}
            </div>

            {items.length === 0 ? (
                emptyState ?? null
            ) : (
                <div
                    ref={trackRef}
                    role="region"
                    aria-label={`${title} horizontal list`}
                    className="flex flex-nowrap items-stretch gap-4 sm:gap-5 overflow-x-auto no-scrollbar motion-safe:scroll-smooth snap-x snap-mandatory pt-1.5 pb-3 pl-0.5 pr-2 -mx-0.5 min-w-0"
                >
                    {items.map((item) => renderItem(item))}
                </div>
            )}
        </div>
    );
}
