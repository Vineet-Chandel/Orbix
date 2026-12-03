import { Copy, MoreVertical, UserX } from "lucide-react";
import { useToast } from "../../context/ToastContext";

interface ProfileCardActionMenuProps {
    username: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onBlock: () => void;
}

export function ProfileCardActionMenu({ username, open, onOpenChange, onBlock }: ProfileCardActionMenuProps) {
    const toast = useToast();

    const handleCopyProfileLink = () => {
        const url = `${window.location.origin}/u/${encodeURIComponent(username)}`;
        navigator.clipboard.writeText(url).then(
            () => toast.success(`Profile link copied: @${username}`),
            () => toast.error("Could not copy link to clipboard")
        );
    };

    return (
        <div className="relative shrink-0">
            <button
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

            {open && (
                <>
                    <div
                        className="fixed inset-0 z-30 cursor-default"
                        onClick={(e) => {
                            e.stopPropagation();
                            onOpenChange(false);
                        }}
                    />
                    <div
                        className="absolute right-0 top-full mt-1.5 w-48 bg-white border-2 border-black rounded-xl shadow-[3px_3px_0px_#000] p-1.5 z-40 animate-in fade-in zoom-in-95 text-left"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            onClick={() => {
                                onOpenChange(false);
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
            )}
        </div>
    );
}
