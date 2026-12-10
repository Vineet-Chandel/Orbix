import React, { useState } from "react";
import { motion } from "framer-motion";
import { Heart, Share2 } from "lucide-react";
import { useEventEngagement } from "../../hooks/useEventEngagement";
import { OrbixLoader } from "../ui/loader";
import { EventShareModal } from "./EventShareModal";

export type EventActionRowSize = "sm" | "md" | "lg" | "xl";
export type EventActionRowVariant = "inline" | "pill";

export interface EventActionRowProps {
    eventId: string;
    eventTitle?: string;
    eventSummary?: string;
    initialLikeCount?: number;
    initialLiked?: boolean;
    initialShareCount?: number;
    size?: EventActionRowSize;
    variant?: EventActionRowVariant;
    className?: string;
}

const SIZE_CONFIG: Record<
    EventActionRowSize,
    { icon: string; text: string; gap: string; rowGap: string; loaderSize: number }
> = {
    sm: {
        icon: "w-5 h-5 sm:w-5.5 sm:h-5.5",
        text: "text-sm sm:text-base font-black",
        gap: "gap-1.5 sm:gap-2",
        rowGap: "gap-3.5 sm:gap-4.5",
        loaderSize: 16,
    },
    md: {
        icon: "w-6 h-6 sm:w-7 sm:h-7",
        text: "text-base sm:text-lg font-black",
        gap: "gap-2 sm:gap-2.5",
        rowGap: "gap-5 sm:gap-6",
        loaderSize: 18,
    },
    lg: {
        icon: "w-7 h-7 sm:w-8 sm:h-8",
        text: "text-lg sm:text-xl font-black",
        gap: "gap-2.5 sm:gap-3",
        rowGap: "gap-6 sm:gap-7",
        loaderSize: 20,
    },
    xl: {
        icon: "w-8 h-8 sm:w-9 sm:h-9",
        text: "text-xl sm:text-2xl font-black",
        gap: "gap-3 sm:gap-3.5",
        rowGap: "gap-7 sm:gap-8",
        loaderSize: 22,
    },
};

function formatCompactNumber(num: number): string {
    if (num >= 1000000) {
        return `${(num / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
    }
    if (num >= 1000) {
        return `${(num / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    }
    return String(num || 0);
}

/**
 * EventActionRow
 * Instagram-inspired compact action bar for events:
 * [Heart Icon + Like Count]   [Share Icon + Share Count]
 * Features optimistic updates, instant SWR cache display, dynamic OrbixLoader, and multi-instance sync.
 */
export const EventActionRow: React.FC<EventActionRowProps> = ({
    eventId,
    eventTitle,
    eventSummary,
    initialLikeCount,
    initialLiked,
    initialShareCount,
    size = "sm",
    variant = "inline",
    className = "",
}) => {
    const {
        likeCount,
        likedByViewer,
        shareCount,
        loading,
        isLiking,
        isSharing,
        toggleLike,
        shareEvent,
        copyEventLink,
        shareEventInternally,
    } = useEventEngagement(eventId, {
        eventTitle,
        eventSummary,
        initialLikeCount,
        initialLiked,
        initialShareCount,
    });

    const [isShareModalOpen, setIsShareModalOpen] = useState(false);

    return (
        <EngagementActionButtons resource="event" size={size} variant={variant} className={className} likeCount={likeCount} likedByViewer={likedByViewer}
            shareCount={shareCount} loading={loading} isLiking={isLiking} isSharing={isSharing}
            onLike={toggleLike} onShare={() => setIsShareModalOpen(true)}>
            <EventShareModal
                isOpen={isShareModalOpen}
                onClose={() => setIsShareModalOpen(false)}
                eventId={eventId}
                eventTitle={eventTitle}
                eventSummary={eventSummary}
                shareCount={shareCount}
                onInternalShare={shareEventInternally}
                onNativeShare={shareEvent}
                onCopyLink={copyEventLink}
            />
        </EngagementActionButtons>
    );
};

export function EngagementActionButtons({ resource, size = "sm", variant = "inline", className = "", likeCount, likedByViewer, shareCount, loading = false,
    isLiking = false, isSharing = false, onLike, onShare, children }: {
    resource: "event" | "folder";
    size?: EventActionRowSize;
    variant?: EventActionRowVariant;
    className?: string;
    likeCount: number;
    likedByViewer: boolean;
    shareCount: number;
    loading?: boolean;
    isLiking?: boolean;
    isSharing?: boolean;
    onLike: () => void;
    onShare: () => void;
    children?: React.ReactNode;
}) {
    const config = SIZE_CONFIG[size];
    const isPill = variant === "pill";
    const formattedLikeCount = formatCompactNumber(likeCount);
    const formattedShareCount = formatCompactNumber(shareCount);

    const handleLikeClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        onLike();
    };

    const handleShareClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        onShare();
    };

    return (
        <div
            className={`${isPill ? "flex items-center gap-1.5 shrink-0" : `inline-flex items-center ${config.rowGap}`} ${className}`.trim()}
            onClick={(e) => e.stopPropagation()}
            role="toolbar"
            aria-label={`${resource} actions`}
        >
            {/* 1. Like Button */}
            <motion.button
                type="button"
                onClick={handleLikeClick}
                disabled={isLiking}
                whileHover={{ scale: isPill ? 1.03 : 1.08 }}
                whileTap={{ scale: 0.94 }}
                className={
                    isPill
                        ? "group inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FAF8F5] border border-black/15 hover:border-black hover:bg-white text-xs font-bold tabular-nums select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 disabled:opacity-60 transition-colors"
                        : `group inline-flex items-center ${config.gap} bg-transparent border-0 shadow-none select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 hover:opacity-90 active:scale-95 disabled:opacity-60 transition-all`
                }
                aria-label={likedByViewer ? `Unlike ${resource}` : `Appreciate ${resource}`}
                aria-pressed={likedByViewer}
                title={likedByViewer ? `Unlike ${resource}` : `Appreciate ${resource}`}
            >
                <motion.div
                    key={likedByViewer ? "liked" : "unliked"}
                    initial={{ scale: 0.8 }}
                    animate={{ scale: [0.8, 1.25, 1] }}
                    transition={{ type: "spring", stiffness: 400, damping: 15 }}
                    className="flex items-center justify-center shrink-0"
                >
                    <Heart
                        className={`${isPill ? "w-3.5 h-3.5" : config.icon} transition-colors duration-150 ${
                            likedByViewer
                                ? "fill-rose-500 text-rose-500 stroke-rose-500 stroke-[2]"
                                : "fill-none text-rose-500 dark:text-rose-400 group-hover:fill-rose-500/20 stroke-[2.25]"
                        }`}
                    />
                </motion.div>
                <span
                    className={`${isPill ? "text-xs font-bold tabular-nums leading-none" : `font-mono ${config.text} tracking-tight tabular-nums leading-none drop-shadow-sm`} transition-colors duration-150 inline-flex items-center justify-center min-w-[1ch] ${
                        likedByViewer
                            ? "text-rose-600 dark:text-rose-400 font-bold"
                            : "text-neutral-900 dark:text-neutral-100 group-hover:text-black dark:group-hover:text-white"
                    }`}
                >
                    {loading ? (
                        <OrbixLoader
                            size={isPill ? 12 : config.loaderSize}
                            variant="minimal"
                            color="currentColor"
                        />
                    ) : (
                        formattedLikeCount
                    )}
                </span>
            </motion.button>

            {/* 2. Share Button */}
            <motion.button
                type="button"
                onClick={handleShareClick}
                disabled={isSharing}
                whileHover={{ scale: isPill ? 1.03 : 1.08 }}
                whileTap={{ scale: 0.94 }}
                className={
                    isPill
                        ? "group inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FAF8F5] border border-black/15 hover:border-black hover:bg-white text-xs font-bold tabular-nums select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70 disabled:opacity-60 transition-colors"
                        : `group inline-flex items-center ${config.gap} bg-transparent border-0 shadow-none select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70 hover:opacity-90 active:scale-95 disabled:opacity-60 transition-all`
                }
                aria-label={`Share ${resource}`}
                title={`Share ${resource} link`}
            >
                <div className="flex items-center justify-center shrink-0">
                    <Share2
                        className={`${isPill ? "w-3.5 h-3.5" : config.icon} transition-colors duration-150 text-blue-600 dark:text-blue-400 group-hover:text-blue-700 stroke-[2.25]`}
                    />
                </div>
                <span
                    className={`${isPill ? "text-xs font-bold tabular-nums leading-none" : `font-mono ${config.text} tracking-tight tabular-nums leading-none drop-shadow-sm`} transition-colors duration-150 inline-flex items-center justify-center min-w-[1ch] text-neutral-900 dark:text-neutral-100 group-hover:text-black dark:group-hover:text-white`}
                >
                    {loading ? (
                        <OrbixLoader
                            size={isPill ? 12 : config.loaderSize}
                            variant="minimal"
                            color="currentColor"
                        />
                    ) : (
                        formattedShareCount
                    )}
                </span>
            </motion.button>

            {children}
        </div>
    );
}

export default EventActionRow;
