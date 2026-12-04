import { useState, type FormEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useOutletContext } from "react-router-dom";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";
import { ClubMarkdownEditor } from "../Club/Profile/ClubMarkdownEditor";
import { PrimaryButton } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { CatalogueEditorSteps, catalogueEditorInput } from "./CatalogueEditorSteps";
import { NoteBuyerView } from "./NoteBuyerView";
import { ArrowRight, CheckCircle2, Clock, Globe, Lock, Plus, ShieldAlert, Trash2, Users } from "lucide-react";
import { NOTE_FOLDER_MAX_PRICE_PAISE, type EducatorNote, type EducatorNoteFolder, type NoteCataloguePreferences } from "../../../../shared/educatorNotes";
import { educatorRequest } from "../../api/educatorApi";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { useToast } from "../../context/ToastContext";
import { noteStatusLabels } from "./noteCatalogue";
import { formatNoteRupees } from "./noteCatalogueHelpers";
import { NoteDeleteDialog } from "./NoteDeleteDialog";
import { PricingBreakdownCard } from "./PricingBreakdownCard";

const folderSteps = ["Details", "Notes", "Verification", "Publish"] as const;
type FolderStep = typeof folderSteps[number];

function paiseInputValue(pricePaise: number | null) {
    if (pricePaise === null || pricePaise <= 0) return "";
    return String(Math.round(pricePaise / 100));
}

function parsePricePaise(rupeesText: string): number | null {
    const trimmed = rupeesText.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || !Number.isInteger(num)) return null;
    const paise = num * 100;
    if (paise < 100 || paise > NOTE_FOLDER_MAX_PRICE_PAISE) return null;
    return paise;
}

function apiErrorMessage(err: unknown, fallback: string) {
    if (err instanceof Error && err.message) return err.message;
    if (typeof err === "object" && err !== null && "message" in err && typeof (err as { message?: unknown }).message === "string") {
        return (err as { message: string }).message;
    }
    return fallback;
}

export type FolderOperation = "save" | "delete" | null;

interface FolderEditorFieldsProps {
    showPreview: boolean;
    operation: FolderOperation;
    setOperation: (value: FolderOperation) => void;
    folder: EducatorNoteFolder | null;
    notesInFolder: EducatorNote[];
    onClose: () => void;
    onSyncSnapshot: (payload: {
        folder?: EducatorNoteFolder | null;
        notes?: EducatorNote[];
        folders?: EducatorNoteFolder[];
        catalogue?: NoteCataloguePreferences;
    }) => void;
    onEditNote: (note: EducatorNote) => void;
    onCreateNoteInFolder: (subject: string) => void;
}

export function FolderEditorFields({
    showPreview,
    operation,
    setOperation,
    folder,
    notesInFolder,
    onClose,
    onSyncSnapshot,
    onEditNote,
    onCreateNoteInFolder,
}: FolderEditorFieldsProps) {
    const toast = useToast();
    const account = useOutletContext<EducatorStatus>();
    const reducedMotion = useReducedMotion();
    const [step, setCurrentStep] = useState<FolderStep>("Details");
    const [direction, setDirection] = useState(1);
    function setStep(next: FolderStep) {
        setDirection(Math.sign(folderSteps.indexOf(next) - folderSteps.indexOf(step)));
        setError(null);
        setCurrentStep(next);
    }
    const [name, setName] = useState(folder?.name ?? "");
    const [description, setDescription] = useState(folder?.description ?? "");
    const [priceRupees, setPriceRupees] = useState(paiseInputValue(folder?.pricePaise ?? null));
    const [rightsConfirmed, setRightsConfirmed] = useState(Boolean(folder?.status === "published"));
    const busy = operation === "save";
    const [error, setError] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const deleteBusy = operation === "delete";
    const [deleteError, setDeleteError] = useState<string | null>(null);

    const parsedPricePaise = parsePricePaise(priceRupees);
    const verifiedNotes = notesInFolder.filter((n) => n.verified);
    const publishedNotes = notesInFolder.filter((n) => n.verified && n.status === "published");
    const maxStepIndex = !folder ? 0 : folder.verified ? 3 : 2;

    async function handleSaveDetails(event?: FormEvent) {
        event?.preventDefault();
        setError(null);
        const trimmedName = name.trim();
        if (trimmedName.length < 2 || trimmedName.length > 80) {
            setError("Enter a folder name between 2 and 80 characters.");
            return;
        }
        if (parsedPricePaise === null) {
            setError("Enter a whole-rupee folder listing price between ₹1 and ₹1,00,000.");
            return;
        }
        setOperation("save");
        try {
            if (!folder) {
                const res = await educatorRequest<{
                    folder: EducatorNoteFolder;
                    notes: EducatorNote[];
                    folders: EducatorNoteFolder[];
                }>("/workspace/notes/folders", {
                    name: trimmedName,
                    description: description.trim(),
                    pricePaise: parsedPricePaise,
                });
                onSyncSnapshot(res);
                toast.success("Unlisted folder created. Add verified notes in step 2.");
                setStep("Notes");
            } else {
                const res = await educatorRequest<{
                    folder: EducatorNoteFolder;
                    notes: EducatorNote[];
                    folders: EducatorNoteFolder[];
                    catalogue?: NoteCataloguePreferences;
                }>(`/workspace/notes/folders/${folder.id}/details`, {
                    revision: folder.revision,
                    name: trimmedName,
                    description: description.trim(),
                    pricePaise: parsedPricePaise,
                });
                onSyncSnapshot(res);
                toast.success("Folder details updated.");
                setStep("Notes");
            }
        } catch (err) {
            setError(apiErrorMessage(err, "Could not save folder details."));
        } finally {
            setOperation(null);
        }
    }

    async function handleQuickPriceSave() {
        if (!folder) return;
        setError(null);
        if (parsedPricePaise === null) {
            setError("Enter a whole-rupee folder listing price between ₹1 and ₹1,00,000.");
            return;
        }
        setOperation("save");
        try {
            const res = await educatorRequest<{
                folder: EducatorNoteFolder;
                notes: EducatorNote[];
                folders: EducatorNoteFolder[];
            }>(`/workspace/notes/folders/${folder.id}/details`, {
                revision: folder.revision,
                pricePaise: parsedPricePaise,
            });
            onSyncSnapshot(res);
            toast.success("Folder listing price updated.");
        } catch (err) {
            setError(apiErrorMessage(err, "Could not update folder price."));
        } finally {
            setOperation(null);
        }
    }

    async function handleStatusAction(action: "submit" | "publish" | "unlist") {
        if (!folder) return;
        setError(null);
        if (action === "publish" && !rightsConfirmed) {
            setError("Confirm you hold full rights to publish this folder bundle.");
            return;
        }
        setOperation("save");
        try {
            const res = await educatorRequest<{
                folder: EducatorNoteFolder | null;
                notes: EducatorNote[];
                folders: EducatorNoteFolder[];
            }>(`/workspace/notes/folders/${folder.id}/status`, {
                revision: folder.revision,
                action,
                ...(action === "publish" ? { rights: rightsConfirmed } : {}),
            });
            onSyncSnapshot(res);
            if (action === "submit") toast.success("Folder submitted for Orbix verification.");
            if (action === "publish") toast.success("Folder bundle published to Notes Marketplace!");
            if (action === "unlist") toast.success("Folder and its notes were moved back to unlisted.");
        } catch (err) {
            setError(apiErrorMessage(err, "Could not update folder publication status."));
        } finally {
            setOperation(null);
        }
    }

    async function handleDeleteFolder(currentPassword: string) {
        if (!folder) return;
        setDeleteError(null);
        setOperation("delete");
        try {
            const res = await educatorRequest<{
                folder: null;
                deleted: true;
                notes: EducatorNote[];
                folders: EducatorNoteFolder[];
                catalogue?: NoteCataloguePreferences;
            }>(`/workspace/notes/folders/${folder.id}/status`, {
                revision: folder.revision,
                action: "discard",
                currentPassword,
            });
            setConfirmDelete(false);
            onSyncSnapshot({ ...res, folder: null });
            toast.success("Folder deleted from your catalog.");
            onClose();
        } catch (err) {
            setDeleteError(apiErrorMessage(err, "Incorrect password or deletion failed."));
        } finally {
            setOperation(null);
        }
    }

    if (showPreview) return <div className="orbix-note-preview-mode">
        <NoteBuyerView preview folderNotes={publishedNotes}
            note={{ title: name.trim(), subject: "Folder bundle", course: "", description: description.trim(),
                sample: "", pricePaise: parsedPricePaise, creatorName: account?.creatorName,
                creatorAvatar: account?.avatarUrl, creatorVerified: Boolean(account?.platform?.verifiedAt) }} />
    </div>;

    return <>
        <CatalogueEditorSteps steps={folderSteps} step={step} busy={Boolean(operation)} onStep={setStep}
            canOpen={item => folderSteps.indexOf(item) <= maxStepIndex}
            completed={item => Boolean(
                (item === "Details" && folder) || (item === "Notes" && verifiedNotes.length)
                || (item === "Verification" && folder?.verified) || (item === "Publish" && folder?.status === "published"),
            )} />
        {error && <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800">{error}</div>}
        <motion.div key={step} initial={reducedMotion ? false : { x: 12 * direction, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }} transition={{ duration: reducedMotion ? 0 : 0.22, ease: "easeOut" }}>
            {step === "Details" ? (
                <form id="folder-details-form" onSubmit={(event) => void handleSaveDetails(event)} className="space-y-5">
                    <fieldset className="space-y-4" disabled={busy}>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <label className="text-sm font-bold">Folder name
                                <input className={catalogueEditorInput} value={name} onChange={event => setName(event.target.value)}
                                    placeholder="e.g. Data Structures & Algorithms" minLength={2} maxLength={80} required />
                            </label>
                            <label className="text-sm font-bold">Folder bundle price (₹)
                                <input className={catalogueEditorInput} inputMode="numeric" type="number" min={1} max={NOTE_FOLDER_MAX_PRICE_PAISE / 100}
                                    step={1} value={priceRupees} onChange={event => setPriceRupees(event.target.value)}
                                    placeholder="₹1–₹1,00,000" required />
                            </label>
                        </div>
                        <div className="min-w-0 space-y-1.5">
                            <h3 className="text-sm font-bold">About this folder</h3>
                            <ClubMarkdownEditor label="About this folder" value={description} onChange={setDescription}
                                maxLength={600} allowRawHtml={false} showPreviewToggle={false} rows={5} minHeight="min-h-32"
                                placeholder="What topics do the notes in this folder cover?" />
                        </div>
                    </fieldset>
                    <div className="flex justify-end border-t border-black/10 pt-4">
                        <div className="w-fit"><PrimaryButton type="submit" busy={busy} disabled={busy}>
                            {folder ? "Save & continue" : "Create unlisted folder"}
                        </PrimaryButton></div>
                    </div>
                </form>
            ) : step === "Notes" ? (
                <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-black bg-[#FCFBF7] p-4">
                        <div>
                            <h3 className="text-sm font-semibold text-neutral-950">Upload & organize folder notes</h3>
                            <p className="mt-0.5 text-xs font-medium text-neutral-700">
                                A folder bundle requires at least one uploaded and Orbix-verified note before folder verification.
                            </p>
                        </div>
                        <OrbixButton
                            type="button"
                            variant="black"
                            size="sm"
                            icon={Plus}
                            onClick={() => onCreateNoteInFolder(folder?.name ?? name)}
                        >
                            Add note to folder
                        </OrbixButton>
                    </div>

                    {notesInFolder.length === 0 ? (
                        <div className="rounded-2xl border-2 border-dashed border-black/25 bg-white p-8 text-center">
                            <p className="text-sm font-bold text-neutral-700">This folder has no notes yet.</p>
                            <p className="mt-1 text-xs font-medium text-neutral-600">
                                Add your first study note to unlock folder verification in step 3.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {notesInFolder.map((item) => (
                                <div
                                    key={item.id}
                                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-black bg-white p-3.5 shadow-[3px_3px_0_#000]"
                                >
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="truncate text-sm font-black text-neutral-950">{item.title}</span>
                                            <span
                                                className={`rounded-full border px-2 py-0.5 text-[10px] font-black ${
                                                    item.verified
                                                        ? "border-black bg-[#E4FF8F] text-neutral-950"
                                                        : "border-black/20 bg-[#FFF5CC] text-neutral-800"
                                                }`}
                                            >
                                                {item.verified ? "Verified" : noteStatusLabels[item.status]}
                                            </span>
                                        </div>
                                        <p className="mt-0.5 text-xs font-medium text-neutral-600">
                                            {item.format?.toUpperCase() ?? "No file"} · Individual price {formatNoteRupees(item.pricePaise)}
                                        </p>
                                    </div>
                                    <OrbixButton type="button" variant="white" size="sm" onClick={() => onEditNote(item)}>
                                        Open note
                                    </OrbixButton>
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="flex justify-end pt-2">
                        <OrbixButton
                            type="button"
                            variant="black"
                            size="md"
                            iconRight={ArrowRight}
                            onClick={() => setStep("Verification")}
                        >
                            Continue to verification
                        </OrbixButton>
                    </div>
                </div>
            ) : step === "Verification" ? (
                <div className="space-y-6">
                    <div className="rounded-2xl border-2 border-black bg-[#FCFBF7] p-5 shadow-[4px_4px_0_#000]">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    {folder?.verified ? (
                                        <CheckCircle2 className="h-5 w-5 text-[#2F6F18]" />
                                    ) : (
                                        <Clock className="h-5 w-5 text-neutral-800" />
                                    )}
                                    <h3 className="text-base font-semibold text-neutral-950">
                                        {folder?.verified
                                            ? "Folder verified by Orbix"
                                            : folder?.verificationRequestedAt
                                                ? "Awaiting Orbix folder review"
                                                : folder?.verificationRejectedAt
                                                    ? "Folder review needs updates"
                                                    : "Verify this folder to unlock publishing"}
                                    </h3>
                                </div>
                                <p className="text-xs font-medium leading-relaxed text-neutral-700">
                                    {folder?.verified
                                        ? "Your folder metadata and included notes passed review. You can now publish this folder bundle."
                                        : folder?.verificationRequestedAt
                                            ? "Our team is checking your folder details and included notes."
                                            : `Verified notes in folder: ${verifiedNotes.length}. At least 1 verified note is required before submitting.`}
                                </p>
                            </div>

                            {folder?.verified ? (
                                <OrbixButton
                                    type="button"
                                    variant="black"
                                    size="md"
                                    iconRight={ArrowRight}
                                    onClick={() => setStep("Publish")}
                                >
                                    Continue to publish
                                </OrbixButton>
                            ) : (
                                <OrbixButton
                                    type="button"
                                    variant="black"
                                    size="md"
                                    loading={busy}
                                    loadingLabel="Submitting..."
                                    disabled={busy || Boolean(folder?.verificationRequestedAt) || verifiedNotes.length === 0}
                                    onClick={() => void handleStatusAction("submit")}
                                >
                                    {folder?.verificationRequestedAt ? "In review" : "Request verification"}
                                </OrbixButton>
                            )}
                        </div>
                    </div>

                    {folder && (
                        <div className="rounded-2xl border-2 border-black bg-[#FFF8F9] p-5 shadow-[4px_4px_0_#000]">
                            <div className="flex items-start gap-3">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-black bg-[#FF3D68] text-white shadow-[2px_2px_0_#000]">
                                    <ShieldAlert className="h-5 w-5" />
                                </div>
                                <div className="min-w-0 flex-1 space-y-2">
                                    <span className="inline-block rounded-full border border-black/20 bg-white px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#B41439]">
                                        Danger Zone · Folder Deletion
                                    </span>
                                    <h4 className="text-base font-semibold text-neutral-950">
                                        Delete this folder permanently
                                    </h4>
                                    <ul className="space-y-1.5 text-xs font-medium text-neutral-700">
                                        <li className="flex items-start gap-2">
                                            <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-900" />
                                            <span>The public folder link stops working immediately (404).</span>
                                        </li>
                                        <li className="flex items-start gap-2">
                                            <Trash2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-900" />
                                            <span>Removes this folder and permanently deletes unpurchased notes inside it.</span>
                                        </li>
                                        <li className="flex items-start gap-2">
                                            <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-900" />
                                            <span>Any buyer who purchased this folder or its notes retains permanent access in their Personal Library.</span>
                                        </li>
                                    </ul>
                                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-neutral-600">
                                            <Lock className="h-3.5 w-3.5" />
                                            Creator password confirmation required
                                        </span>
                                        <OrbixButton
                                            type="button"
                                            variant="danger-solid"
                                            size="sm"
                                            icon={Trash2}
                                            onClick={() => {
                                                setDeleteError(null);
                                                setConfirmDelete(true);
                                            }}
                                        >
                                            Delete folder
                                        </OrbixButton>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                <div className="space-y-5">
                    <div className="rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000]">
                        <div className="flex flex-wrap items-end gap-3">
                            <label className="min-w-[200px] flex-1 space-y-1">
                                <span className="text-xs font-black text-neutral-900">Folder listing price (₹)</span>
                                <input
                                    type="number"
                                    min={1}
                                    max={100000}
                                    step={1}
                                    value={priceRupees}
                                    onChange={(event) => setPriceRupees(event.target.value)}
                                    className="w-full rounded-xl border-2 border-black bg-white px-3.5 py-2 text-sm font-medium outline-none"
                                />
                            </label>
                            <OrbixButton
                                type="button"
                                variant="white"
                                size="md"
                                loading={busy}
                                onClick={() => void handleQuickPriceSave()}
                            >
                                Update price
                            </OrbixButton>
                        </div>
                    </div>

                    <PricingBreakdownCard
                        pricePaise={parsedPricePaise}
                        subjectLabel="Whole folder marketplace price"
                    />

                    {publishedNotes.length === 0 && (
                        <div className="rounded-xl border-2 border-black bg-[#FFF5CC] px-4 py-3 text-xs font-bold text-neutral-900">
                            Publish at least one verified note inside this folder before making the whole folder bundle live.
                        </div>
                    )}

                    <label className="flex cursor-pointer items-start gap-3 rounded-2xl border-2 border-black/15 bg-[#FCFBF7] p-4 text-xs font-medium text-neutral-800">
                        <input
                            type="checkbox"
                            checked={rightsConfirmed}
                            onChange={(event) => setRightsConfirmed(event.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-2 border-black accent-black"
                        />
                        <span>
                            I confirm that I own full rights to bundle and sell all notes inside this folder on Orbix and agree to the 5% platform fee.
                        </span>
                    </label>

                    <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                        {folder?.status === "published" && (
                            <OrbixButton
                                type="button"
                                variant="white"
                                size="md"
                                loading={busy}
                                onClick={() => void handleStatusAction("unlist")}
                            >
                                Unlist entire folder
                            </OrbixButton>
                        )}
                        <OrbixButton
                            type="button"
                            variant="black"
                            size="md"
                            loading={busy}
                            loadingLabel="Publishing..."
                            disabled={busy || !folder?.verified || parsedPricePaise === null || publishedNotes.length === 0 || !rightsConfirmed}
                            onClick={() => void handleStatusAction("publish")}
                        >
                            {folder?.status === "published" ? "Keep folder published" : "Publish folder bundle"}
                        </OrbixButton>
                    </div>
                </div>
            )}
        </motion.div>
        {folder && confirmDelete && (
            <NoteDeleteDialog
                itemKind="folder"
                title={folder.name}
                busy={deleteBusy}
                error={deleteError}
                onCancel={() => {
                    if (!deleteBusy) setConfirmDelete(false);
                }}
                onConfirm={handleDeleteFolder}
            />
        )}
    </>;
}
