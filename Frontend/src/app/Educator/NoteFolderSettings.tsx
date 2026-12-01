import { useState } from "react";
import { Link } from "react-router-dom";
import { noteFolderPublicPath, type EducatorNoteFolder } from "../../../../shared/educatorNotes";
import { educatorFormError } from "../../api/educatorApi";
import { ConfirmationModal } from "../../components/ConfirmationModal";
import NeoCheckbox from "../../components/NeoCheckbox";
import { linkClass, PrimaryButton } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";

export type FolderChange = { action: "save"; name: string; description: string; listed: boolean } | { action: "delete" };
const field = "mt-1.5 w-full rounded-lg border border-neutral-400 bg-white p-2.5 text-sm font-normal";

export function NoteFolderSettings({ folder, onChange }: {
    folder: EducatorNoteFolder;
    onChange: (id: string, change: FolderChange) => Promise<void>;
}) {
    const [name, setName] = useState(folder.name);
    const [description, setDescription] = useState(folder.description);
    const [listed, setListed] = useState(folder.listed);
    const [busy, setBusy] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [error, setError] = useState("");
    const dirty = name.trim() !== folder.name || description.trim() !== folder.description || listed !== folder.listed;

    async function apply(change: FolderChange) {
        if (busy) return;
        setError("");
        setBusy(true);
        try {
            await onChange(folder.id, change);
        } catch (failure) {
            setError(educatorFormError(failure));
            setConfirmDelete(false);
        } finally {
            setBusy(false);
        }
    }

    return <section aria-label="Folder settings" className="max-w-2xl space-y-5 rounded-2xl border-2 border-black bg-white p-4 sm:p-6">
        <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            void apply({ action: "save", name, description, listed });
        }}>
            <fieldset disabled={busy} className="space-y-4">
                <label className="block text-sm font-bold">Folder name
                    <input className={field} required maxLength={80} value={name} onChange={event => setName(event.target.value)} />
                </label>
                <label className="block text-sm font-bold">Public description <span className="font-normal text-neutral-600">(optional)</span>
                    <textarea className={field} rows={2} maxLength={300} value={description} onChange={event => setDescription(event.target.value)} />
                </label>
                <div className="space-y-1">
                    <NeoCheckbox checked={!listed} label="Unlist the entire folder" onCheckedChange={value => setListed(!value)} />
                    <p className="text-xs text-neutral-600">Hides the folder and its notes from the marketplace. Listing it again restores access to published notes.</p>
                </div>
            </fieldset>
            {error && <p role="alert" className="text-sm font-semibold text-rose-800">{error}</p>}
            <div className="flex flex-wrap items-center justify-end gap-3">
                {folder.listed && <Link to={noteFolderPublicPath(folder.id)} className={`${linkClass} text-sm`} target="_blank" rel="noopener noreferrer">Open public folder</Link>}
                <div className="w-fit"><PrimaryButton type="submit" busy={busy && !confirmDelete} disabled={!dirty || busy}>Save settings</PrimaryButton></div>
            </div>
        </form>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/15 pt-4">
            <div>
                <h3 className="text-sm font-black">Delete folder</h3>
                <p className="text-xs text-neutral-600">Removes the folder and its notes. Existing buyers retain their downloads.</p>
            </div>
            <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)}
                className="rounded-lg border-2 border-rose-800 px-3 py-2 text-sm font-bold text-rose-800 hover:bg-rose-50">Delete folder</button>
        </div>
        <ConfirmationModal isOpen={confirmDelete} title="Delete this folder?"
            description="This removes the folder, its notes and its public link. Existing buyers retain their downloads."
            confirmText="Delete folder permanently" isLoading={busy} onClose={() => setConfirmDelete(false)}
            onConfirm={() => apply({ action: "delete" })} />
    </section>;
}
