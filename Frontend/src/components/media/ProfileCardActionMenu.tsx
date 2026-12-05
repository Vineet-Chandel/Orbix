import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Copy, MoreVertical, UserX } from "lucide-react";
import { profileMenuPosition } from "./profileMenuGeometry";
import { useToast } from "../../context/ToastContext";

interface ProfileCardActionMenuProps {
    username: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onBlock: () => void;
    floating?: boolean;
}

export function ProfileCardActionMenu({ username, open, onOpenChange, onBlock, floating = false }: ProfileCardActionMenuProps) {
    const toast = useToast();
    const triggerRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        if (!floating || !open) return;
        const trigger = triggerRef.current;
        const panel = panelRef.current;
        if (!trigger || !panel) return;
        const position = () => {
            const rect = trigger.getBoundingClientRect();
            const viewport = window.visualViewport;
            const width = viewport?.width ?? window.innerWidth;
            const height = viewport?.height ?? window.innerHeight;
            const leftEdge = viewport?.offsetLeft ?? 0;
            const topEdge = viewport?.offsetTop ?? 0;
            const margin = 12;
            const panelWidth = Math.min(192, Math.max(0, width - margin * 2));
            panel.style.width = `${panelWidth}px`;
            panel.style.maxHeight = `${Math.max(0, height - margin * 2)}px`;
            const panelHeight = panel.offsetHeight;
            const { left, top } = profileMenuPosition(rect, { left: leftEdge, top: topEdge, width, height }, { width: panelWidth, height: panelHeight }, margin);
            panel.style.left = `${left}px`;
            panel.style.top = `${top}px`;
            panel.style.visibility = "visible";
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                onOpenChange(false);
                trigger.focus();
            }
        };
        position();
        window.addEventListener("resize", position);
        window.addEventListener("scroll", position, true);
        window.visualViewport?.addEventListener("resize", position);
        window.visualViewport?.addEventListener("scroll", position);
        document.addEventListener("keydown", escape);
        return () => {
            window.removeEventListener("resize", position);
            window.removeEventListener("scroll", position, true);
            window.visualViewport?.removeEventListener("resize", position);
            window.visualViewport?.removeEventListener("scroll", position);
            document.removeEventListener("keydown", escape);
        };
    }, [floating, open, onOpenChange]);

    useLayoutEffect(() => {
        if (floating && open) panelRef.current?.querySelector("button")?.focus({ preventScroll: true });
    }, [floating, open]);

    const handleCopyProfileLink = () => {
        const url = `${window.location.origin}/u/${encodeURIComponent(username)}`;
        navigator.clipboard.writeText(url).then(
            () => toast.success(`Profile link copied: @${username}`),
            () => toast.error("Could not copy link to clipboard")
        );
    };

    const menu = (
                <>
                    <div
                        className={`fixed inset-0 cursor-default ${floating ? "z-[79]" : "z-30"}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            onOpenChange(false);
                        }}
                    />
                    <div
                        ref={panelRef}
                        style={floating ? { visibility: "hidden" } : undefined}
                        className={`${floating ? "fixed z-[80] overflow-y-auto" : "absolute right-0 top-full mt-1.5 w-48 z-40"} bg-white border-2 border-black rounded-xl shadow-[3px_3px_0px_#000] p-1.5 animate-in fade-in zoom-in-95 text-left`}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            onClick={() => {
                                onOpenChange(false);
                                if (floating) triggerRef.current?.focus();
                                handleCopyProfileLink();
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-neutral-800 hover:bg-neutral-100 rounded-lg transition-colors text-left cursor-pointer"
                        >
                            <Copy className="w-3.5 h-3.5 stroke-[2]" />
                            <span>Copy Profile Link</span>
                        </button>
                        <div className="my-1 border-t border-black/10" />
                        <button
                            type="button"
                            onClick={() => {
                                onOpenChange(false);
                                onBlock();
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-black text-rose-600 hover:bg-rose-50 rounded-lg transition-colors text-left cursor-pointer"
                        >
                            <UserX className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>Block Account</span>
                        </button>
                    </div>
                </>
    );
    return (
        <div className="relative shrink-0">
            <button
                ref={triggerRef}
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onOpenChange(!open);
                }}
                className="p-1.5 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 text-black shadow-[1.5px_1.5px_0px_#000] hover:shadow-[2px_2px_0px_#000] cursor-pointer transition-all active:translate-x-[0.5px] active:translate-y-[0.5px] flex items-center justify-center"
                title="More actions"
                aria-label="More actions"
                aria-expanded={open}
            >
                <MoreVertical className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>

            {open && (floating && typeof document !== "undefined" ? createPortal(menu, document.body) : menu)}
        </div>
    );
}
