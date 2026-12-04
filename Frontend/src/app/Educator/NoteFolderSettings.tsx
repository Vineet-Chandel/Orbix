import { useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { NOTE_FOLDER_MAX_PRICE_PAISE, type EducatorNoteFolder } from "../../../../shared/educatorNotes";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { NoteDeleteDialog } from "./NoteDeleteDialog";
import { PricingBreakdownCard } from "./PricingBreakdownCard";

export type FolderChange =
    | { action: "save"; name: string; description: string; listed: boolean; pricePaise?: number | null }
    | { action: "delete"; currentPassword: string };

export function NoteFolderSettings({
    folder,
    onChange,
}: {
    folder: EducatorNoteFolder;
    onChange: (folderId: string, change: FolderChange) => Promise<boolean | void>;
}) {
    const [name, setName] = useState(folder.name);
    const [description, setDescription] = useState(folder.description);
    const [listed, setListed] = useState(folder.listed);
    const [priceRupees, setPriceRupees] = useState(
        folder.pricePaise ? String(Math.round(folder.pricePaise / 100)) : "",
    );
    const [busy, setBusy] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [formError, setFormError] = useState<string | null>(null);

    const parsedPricePaise = (() => {
        const trimmed = priceRupees.trim();
        if (!trimmed) return null;
        const num = Number(trimmed);
        if (!Number.isInteger(num)) return NaN;
        const paise = num * 100;
        if (paise < 100 || paise > NOTE_FOLDER_MAX_PRICE_PAISE) return NaN;
        return paise;
    })();

    async function handleSave(event: FormEvent) {
        event.preventDefault();
        setFormError(null);
        if (Number.isNaN(parsedPricePaise)) {
            setFormError("Folder price must be empty or a whole rupee amount between ₹1 and ₹1,00,000.");
            return;
        }
        setBusy(true);
        try {
            await onChange(folder.id, {
                action: "save",
                name: name.trim(),
                description: description.trim(),
                listed,
                pricePaise: parsedPricePaise,
            });
        } finally {
            setBusy(false);
        }
    }

    async function handleDelete(currentPassword: string) {
        setDeleteError(null);
        setBusy(true);
        try {
            const ok = await onChange(folder.id, { action: "delete", currentPassword });
            if (ok !== false) {
                setConfirmDelete(false);
            } else {
                setDeleteError("Incorrect creator password or folder could not be deleted.");
            }
        } catch (err) {
            setDeleteError(err instanceof Error && err.message ? err.message : "Incorrect creator password or folder could not be deleted.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="space-y-6">
            <form
                onSubmit={(event) => void handleSave(event)}
                className="space-y-4 rounded-[22px] border-2 border-black bg-white p-6 shadow-[4px_4px_0_#000]"
            >
                <div className="grid gap-4 md:grid-cols-2">
                    <label className="block space-y-1.5">
                        <span className="text-xs font-black text-neutral-900">Folder name</span>
                        <input
                            type="text"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            maxLength={80}
                            required
                            className="w-full rounded-xl border-2 border-black bg-white px-3.5 py-2.5 text-sm font-medium outline-none"
                        />
                    </label>
                    <label className="block space-y-1.5">
                        <span className="text-xs font-black text-neutral-900">Folder listing price (₹, optional)</span>
                        <input
                            type="number"
                            min={1}
                            max={100000}
                            step={1}
                            value={priceRupees}
                            onChange={(event) => setPriceRupees(event.target.value)}
                            placeholder="Leave blank if notes are sold only individually"
                            className="w-full rounded-xl border-2 border-black bg-white px-3.5 py-2.5 text-sm font-medium outline-none"
                        />
                    </label>
                </div>

                <label className="block space-y-1.5">
                    <span className="text-xs font-black text-neutral-900">Folder summary</span>
                    <textarea
                        rows={3}
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                        maxLength={600}
                        className="w-full rounded-xl border-2 border-black bg-white px-3.5 py-2.5 text-sm font-medium outline-none"
                    />
                </label>

                {!Number.isNaN(parsedPricePaise) && parsedPricePaise !== null && (
                    <PricingBreakdownCard pricePaise={parsedPricePaise} subjectLabel="Folder bundle listing price" />
                )}

                <label className="flex items-start gap-3 rounded-xl border border-black/15 bg-[#FCFBF7] p-3.5 text-xs font-medium text-neutral-800">
                    <input
                        type="checkbox"
                        checked={listed}
                        onChange={(event) => setListed(event.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-black"
                    />
                    <span>
                        Show this folder in public Subject folders (unchecking hides the entire folder and unlists all published notes inside it).
                    </span>
                </label>

                {formError && (
                    <div role="alert" className="rounded-xl border-2 border-[#FF3D68] bg-[#FFF1F3] px-3.5 py-2 text-xs font-bold text-[#B41439]">
                        {formError}
                    </div>
                )}

                <div className="flex justify-end">
                    <OrbixButton type="submit" variant="black" size="md" loading={busy} loadingLabel="Saving...">
                        Save folder settings
                    </OrbixButton>
                </div>
            </form>

            <div className="rounded-[22px] border-2 border-black bg-[#FFF8F9] p-6 shadow-[4px_4px_0_#000]">
                <h3 className="text-base font-semibold text-neutral-950">Delete folder</h3>
                <p className="mt-1 text-xs font-medium text-neutral-700">
                    Removes this folder from your catalog and takes public links offline. Existing buyers keep read access to any purchased note or folder copy.
                </p>
                <div className="mt-4">
                    <OrbixButton
                        type="button"
                        variant="danger-solid"
                        size="sm"
                        icon={Trash2}
                        disabled={busy}
                        onClick={() => {
                            setDeleteError(null);
                            setConfirmDelete(true);
                        }}
                    >
                        Delete folder
                    </OrbixButton>
                </div>
            </div>

            {confirmDelete && (
                <NoteDeleteDialog
                    itemKind="folder"
                    title={folder.name}
                    busy={busy}
                    error={deleteError}
                    onCancel={() => {
                        if (!busy) setConfirmDelete(false);
                    }}
                    onConfirm={handleDelete}
                />
            )}
        </div>
    );
}
