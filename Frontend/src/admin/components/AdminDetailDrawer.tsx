import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function AdminDetailDrawer({
    open,
    onClose,
    title,
    subtitle,
    dark,
    children,
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    dark: boolean;
    children: ReactNode;
}) {
    const dialogRef = useRef<HTMLDialogElement | null>(null);
    const titleId = useId();

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        if (open) {
            if (!dialog.open && typeof dialog.showModal === "function") {
                dialog.showModal();
            }
        } else if (dialog.open) {
            dialog.close();
        }
    }, [open]);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        const handleClose = () => onClose();
        dialog.addEventListener("close", handleClose);

        // Safari light-dismiss fallback per Modern Web Guidance
        const supportsClosedBy = typeof HTMLDialogElement !== "undefined" && "closedBy" in HTMLDialogElement.prototype;
        const handleClick = (event: MouseEvent) => {
            if (event.target !== dialog) return;
            const rect = dialog.getBoundingClientRect();
            const inside =
                rect.top <= event.clientY &&
                event.clientY <= rect.top + rect.height &&
                rect.left <= event.clientX &&
                event.clientX <= rect.left + rect.width;
            if (!inside) {
                dialog.close();
            }
        };

        if (!supportsClosedBy) {
            dialog.addEventListener("click", handleClick);
        }

        return () => {
            dialog.removeEventListener("close", handleClose);
            if (!supportsClosedBy) {
                dialog.removeEventListener("click", handleClick);
            }
        };
    }, [onClose]);

    const panel = dark ? "bg-[#111114] text-zinc-100 border-l border-zinc-800" : "bg-white text-zinc-900 border-l border-zinc-200";
    const muted = dark ? "text-zinc-400" : "text-zinc-500";
    const border = dark ? "border-zinc-800" : "border-zinc-200";

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            className="orbix-admin-drawer"
            {...({ closedby: "any" } as Record<string, unknown>)}
        >
            <div className={`flex h-full flex-col ${panel}`}>
                <header className={`flex items-start justify-between gap-3 border-b ${border} px-5 py-4`}>
                    <div>
                        <h2 id={titleId} className="text-base font-semibold tracking-tight">
                            {title}
                        </h2>
                        {subtitle && <p className={`mt-0.5 text-xs ${muted}`}>{subtitle}</p>}
                    </div>
                    <button
                        type="button"
                        onClick={() => dialogRef.current?.close()}
                        aria-label="Close detail drawer"
                        className={`rounded-lg p-1.5 transition-colors ${dark ? "hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100" : "hover:bg-zinc-100 text-zinc-500 hover:text-zinc-900"}`}
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                </header>
                <div className="flex-1 overflow-y-auto p-5 text-xs leading-relaxed">
                    {children}
                </div>
            </div>
        </dialog>
    );
}
