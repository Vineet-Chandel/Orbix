import { useEffect, useId, useState, type FormEvent } from "react";
import { Globe, Lock, ShieldAlert, Trash2, Users } from "lucide-react";
import { FormInput } from "../../LandingPages/Auth-Pages/FormInput";
import { OrbixButton } from "../../components/ui/button/OrbixButton";

export interface NoteDeleteDialogProps {
    itemKind?: "note" | "folder";
    title: string;
    busy?: boolean;
    error?: string | null;
    onCancel: () => void;
    onConfirm: (currentPassword: string) => Promise<void> | void;
}

export function NoteDeleteDialog({
    itemKind = "note",
    title,
    busy = false,
    error = null,
    onCancel,
    onConfirm,
}: NoteDeleteDialogProps) {
    const [password, setPassword] = useState("");
    const [localError, setLocalError] = useState<string | null>(null);
    const titleId = useId();
    const descId = useId();
    const isFolder = itemKind === "folder";

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape" && !busy) {
                event.preventDefault();
                onCancel();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [busy, onCancel]);

    const visibleError = error || localError;

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (busy) return;
        if (!password.trim()) {
            setLocalError("Enter your creator account password to confirm deletion.");
            return;
        }
        setLocalError(null);
        await onConfirm(password);
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
            onClick={() => {
                if (!busy) onCancel();
            }}
        >
            <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={descId}
                onClick={(event) => event.stopPropagation()}
                className="w-full max-w-lg overflow-hidden rounded-[22px] border-[2.5px] border-black bg-white shadow-[7px_7px_0_#000]"
            >
                <div className="flex items-start gap-3.5 border-b-2 border-black bg-[#FFF1F3] px-6 py-4">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-black bg-[#FF3D68] text-white shadow-[2.5px_2.5px_0_#000]">
                        <Trash2 className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <span className="inline-block rounded-full border border-black/20 bg-white px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-[#B41439]">
                            Permanent Creator Action
                        </span>
                        <h3 id={titleId} className="mt-1 text-lg font-semibold tracking-tight text-neutral-950">
                            {isFolder ? "Delete this folder permanently?" : "Delete this note permanently?"}
                        </h3>
                        <p className="mt-0.5 truncate text-xs font-bold text-neutral-700" title={title}>
                            &ldquo;{title}&rdquo;
                        </p>
                    </div>
                </div>

                <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4 p-6">
                    <div id={descId} className="space-y-2.5 rounded-2xl border-2 border-black/15 bg-[#FCFBF7] p-4">
                        <p className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-neutral-800">
                            <ShieldAlert className="h-4 w-4 text-[#FF3D68]" />
                            What happens after you confirm
                        </p>
                        <ul className="space-y-2 text-xs font-medium leading-relaxed text-neutral-700">
                            <li className="flex items-start gap-2.5">
                                <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-900" />
                                <span>
                                    {isFolder
                                        ? "The public folder page and all folder share links immediately return 404."
                                        : "The public note listing, previews, and share links stop working immediately."}
                                </span>
                            </li>
                            <li className="flex items-start gap-2.5">
                                <Trash2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-900" />
                                <span>
                                    {isFolder
                                        ? "Removed from your Creator Catalog; any unpurchased notes inside this folder are permanently erased."
                                        : "Removed from your Creator Catalog; unpurchased file drafts are permanently deleted."}
                                </span>
                            </li>
                            <li className="flex items-start gap-2.5">
                                <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-900" />
                                <span>
                                    Previous buyers keep permanent read access to their purchased copy in their Personal Library.
                                </span>
                            </li>
                        </ul>
                    </div>

                    <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-neutral-700">
                            <Lock className="h-3.5 w-3.5" />
                            <span>Security verification required</span>
                        </div>
                        <FormInput
                            label="Creator account password"
                            name="currentPassword"
                            type="password"
                            isPassword
                            value={password}
                            onChange={(event) => {
                                setPassword(event.target.value);
                                if (localError) setLocalError(null);
                            }}
                            placeholder="Enter your password to confirm deletion"
                            autoComplete="current-password"
                            required
                            disabled={busy}
                        />
                    </div>

                    {visibleError && (
                        <div
                            role="alert"
                            className="rounded-xl border-2 border-[#FF3D68] bg-[#FFF1F3] px-3.5 py-2.5 text-xs font-bold text-[#B41439]"
                        >
                            {visibleError}
                        </div>
                    )}

                    <div className="flex items-center justify-end gap-3 border-t border-black/10 pt-4">
                        <OrbixButton
                            type="button"
                            variant="white"
                            size="md"
                            disabled={busy}
                            onClick={onCancel}
                        >
                            Cancel
                        </OrbixButton>
                        <OrbixButton
                            type="submit"
                            variant="danger-solid"
                            size="md"
                            icon={Trash2}
                            loading={busy}
                            loadingLabel="Deleting..."
                            disabled={busy || !password.trim()}
                        >
                            {isFolder ? "Delete folder" : "Delete note"}
                        </OrbixButton>
                    </div>
                </form>
            </div>
        </div>
    );
}
