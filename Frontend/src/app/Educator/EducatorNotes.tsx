import { ToastFeedback, useToast } from "../../context/ToastContext";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Download, FileText, Globe, Info, Lock, Plus, RefreshCw, ShieldAlert, Trash2, Users, X } from "lucide-react";
import { Link, useOutletContext } from "react-router-dom";
import { buildApiUrl } from "../../api/apiClient";
import { NOTE_DESCRIPTION_MIN_LENGTH, NOTE_DESCRIPTION_MAX_LENGTH, NOTE_UPLOAD_MAX_BYTES, NOTE_UPLOAD_MAX_MB, NOTE_UPLOAD_MAX_PAGES, NOTE_MAX_PRICE_PAISE, NOTE_MIN_PRICE_PAISE, defaultNoteCatalogue, notePublicPath } from "../../../../shared/educatorNotes";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";
import type { EducatorNote, EducatorNoteFolder, NoteCataloguePreferences, NoteDetails, NoteFormat } from "../../../../shared/educatorNotes";
import { educatorFormError, educatorRequest, uploadEducatorNote } from "../../api/educatorApi";
import { cardClass, linkClass, PrimaryButton } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { OrbixButton } from "../../components/OrbixButton";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import NeoCheckbox from "../../components/NeoCheckbox";
import { ClubMarkdownEditor } from "../Club/Profile/ClubMarkdownEditor";
import { NotesCatalogue } from "./NotesCatalogue";
import { NoteBuyerView } from "./NoteBuyerView";
import { NoteDeleteDialog } from "./NoteDeleteDialog";
import { FolderEditorFields, type FolderOperation } from "./FolderEditorFields";
import { CatalogueEditorSteps, catalogueEditorInput as inputClass } from "./CatalogueEditorSteps";
import { NoteCreationDialog } from "./NoteCreationDialog";
import type { FolderChange } from "./NoteFolderSettings";
import { buildNoteFolders, noteCheckoutStatusLabel, notePrice, noteStatusLabels } from "./noteCatalogue";

const notesPath = "/workspace/notes";
const editorSteps = ["Details", "Upload", "Verification", "Publish"] as const;
const platformCommissionPercent = 5;
const estimatedProcessingFeeBasisPoints = 236; // 2% gateway fee plus 18% GST on the fee.
type EditorStep = typeof editorSteps[number];
type NoteAction = "request-verification" | "publish" | "unlist" | "discard";
type NoteOperation = "save" | "upload" | NoteAction | null;

function parsePrice(value: string): number | null {
    const parts = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(value.trim());
    if (!parts) return null;
    const paise = Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"));
    return paise >= NOTE_MIN_PRICE_PAISE && paise <= NOTE_MAX_PRICE_PAISE ? paise : null;
}

function readFileFormat(file: File): NoteFormat | null {
    const format = /\.(pdf|docx?)$/i.exec(file.name)?.[1]?.toLowerCase();
    return format === "pdf" || format === "doc" || format === "docx" ? format : null;
}

const noteDocumentFormats = ["pdf", "doc", "docx"] as const;
const noteDocumentColors = { pdf: "bg-[#ff9999]", doc: "bg-[#a9c7ff]", docx: "bg-[#a2ff86]" } as const;

function NoteDocumentIcon({ selectedFormat }: { selectedFormat?: NoteFormat }) {
    const reduceMotion = useReducedMotion();
    const [index, setIndex] = useState(0);
    useEffect(() => {
        if (selectedFormat || reduceMotion) return;
        const interval = window.setInterval(() => setIndex(value => (value + 1) % noteDocumentFormats.length), 1000);
        return () => window.clearInterval(interval);
    }, [reduceMotion, selectedFormat]);

    const format = selectedFormat ?? noteDocumentFormats[reduceMotion ? 0 : index] ?? "pdf";
    return <span aria-hidden="true" className="pointer-events-none relative block h-14 w-12">
        <AnimatePresence initial={false} mode="wait">
            <motion.span key={format} initial={{ opacity: 0, y: 5, rotate: -6 }} animate={{ opacity: 1, y: 0, rotate: 0 }}
                exit={{ opacity: 0, y: -5, rotate: 6 }} transition={{ duration: reduceMotion ? 0 : 0.14 }}
                className={`absolute inset-0 flex items-end justify-center rounded-lg border-2 border-black pb-2 text-[11px] font-black tracking-wide shadow-[3px_3px_0px_#000] ${noteDocumentColors[format]}`}>
                <span className="absolute right-0 top-0 h-3.5 w-3.5 rounded-bl border-b-2 border-l-2 border-black bg-white/70" />
                {format.toUpperCase()}
            </motion.span>
        </AnimatePresence>
    </span>;
}

function NoteDocumentPicker({ label, file, format, disabled, onChoose }: {
    label: string;
    file?: File;
    format?: NoteFormat;
    disabled: boolean;
    onChoose: (files: FileList) => void;
}) {
    const input = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const dragActive = dragging && !disabled;

    return <div className="space-y-2">
        <p className="text-sm font-bold">{label}</p>
        <input ref={input} type="file" accept=".pdf,.doc,.docx" hidden disabled={disabled}
            onChange={event => {
                if (event.currentTarget.files) onChoose(event.currentTarget.files);
                event.currentTarget.value = "";
            }} />
        <div onDragOver={event => {
            event.preventDefault();
            if (!event.dataTransfer.types.includes("Files")) return;
            event.dataTransfer.dropEffect = disabled ? "none" : "copy";
            if (!disabled) setDragging(true);
        }} onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                setDragging(false);
            }
        }} onDrop={event => {
            event.preventDefault();
            setDragging(false);
            if (!disabled) onChoose(event.dataTransfer.files);
        }}>
            <button type="button" disabled={disabled} onClick={() => input.current?.click()}
                aria-label={file ? "Choose a different document" : "Browse for a document"}
                aria-describedby="note-upload-selection note-upload-formats note-upload-limits note-upload-preview"
                className={`flex min-h-52 w-full flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed px-5 py-6 text-center transition-colors focus-visible:outline focus-visible:outline-offset-4 enabled:cursor-pointer disabled:opacity-50 ${dragActive
                    ? "border-black bg-[#a2ff86]"
                    : "border-black/40 bg-[#FAF6EE]/65 enabled:hover:border-black enabled:hover:bg-[#FAF6EE]"}`}>
                <NoteDocumentIcon selectedFormat={format} />
                <span id="note-upload-selection" className="pointer-events-none mt-1 max-w-full break-words text-base font-black [overflow-wrap:anywhere]">
                    {file?.name ?? "Drag and drop a document here"}
                </span>
                <span className="pointer-events-none text-sm font-semibold underline underline-offset-4">
                    {file ? "Browse for a different file" : "Browse files"}
                </span>
                <span id="note-upload-formats" className="pointer-events-none rounded-full border border-black bg-[#a2ff86] px-3 py-1 text-xs font-bold">
                    PDF, DOC or DOCX
                </span>
            </button>
        </div>
        <dl id="note-upload-limits" className="divide-y divide-black/10 rounded-xl border border-black/15 bg-white px-3 text-sm sm:px-4">
            <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-neutral-700">Maximum file size</dt><dd className="shrink-0 font-black">{NOTE_UPLOAD_MAX_MB} MB</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-neutral-700">Maximum document length</dt><dd className="shrink-0 font-black">{NOTE_UPLOAD_MAX_PAGES} pages</dd>
            </div>
        </dl>
    </div>;
}

function PlatformCommissionLabel() {
    const tooltipId = useId();
    const labelRef = useRef<HTMLElement>(null);
    const [tooltip, setTooltip] = useState<"preview" | "pinned" | "dismissed" | null>(null);
    const visible = tooltip === "preview" || tooltip === "pinned";

    useEffect(() => {
        if (!visible) return;
        function dismissOutside(event: PointerEvent) {
            if (event.target instanceof Node && !labelRef.current?.contains(event.target)) setTooltip(null);
        }
        function dismissOnEscape(event: KeyboardEvent) {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            event.preventDefault();
            setTooltip("dismissed");
        }
        document.addEventListener("pointerdown", dismissOutside);
        document.addEventListener("keydown", dismissOnEscape);
        return () => {
            document.removeEventListener("pointerdown", dismissOutside);
            document.removeEventListener("keydown", dismissOnEscape);
        };
    }, [visible]);

    return <dt ref={labelRef} className="relative flex min-w-0 items-center gap-1 font-semibold"
        onPointerLeave={() => setTooltip(current => current === "pinned" ? current : null)}>
        <span>Platform commission ({platformCommissionPercent}%)</span>
        <button type="button" aria-label="About platform commission" aria-describedby={tooltipId}
            className="grid size-7 shrink-0 place-items-center rounded-lg text-neutral-600 hover:bg-[#FAF6EE] hover:text-black focus-visible:outline focus-visible:outline-offset-2"
            onPointerEnter={event => {
                if (event.pointerType === "mouse") setTooltip(current => current ?? "preview");
            }}
            onFocus={event => {
                if (event.currentTarget.matches(":focus-visible")) setTooltip(current => current ?? "preview");
            }}
            onBlur={() => setTooltip(null)}
            onClick={() => setTooltip(current => current === "pinned" ? "dismissed" : "pinned")}>
            <Info size={16} aria-hidden="true" />
        </button>
        <span id={tooltipId} role="tooltip" hidden={!visible}
            className="absolute left-0 top-full z-10 w-64 max-w-[calc(100vw-5rem)] pt-1">
            <span className="block rounded-xl border-2 border-black bg-black px-3 py-2 text-xs font-medium leading-relaxed text-white shadow-[3px_3px_0px_#a2ff86]">
                Orbix charges a {platformCommissionPercent}% commission on every successful sale to maintain the platform and provide marketplace services.
            </span>
        </span>
    </dt>;
}

function MissingPdfPreview({ noteId, onRestore }: { noteId: string; onRestore: (note: EducatorNote) => void }) {
    const [attempt, setAttempt] = useState(0);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        queueMicrotask(() => {
            if (controller.signal.aborted) return;
            void educatorRequest<{ note: EducatorNote }>(`${notesPath}/${noteId}/preview`, {}, controller.signal)
                .then(result => { if (!controller.signal.aborted) onRestore(result.note); })
                .catch(failure => { if (!controller.signal.aborted) setError(educatorFormError(failure)); });
        });
        return () => controller.abort();
    }, [noteId, attempt, onRestore]);

    if (!error) return <p role="status" className="text-sm font-semibold">Preparing PDF preview…</p>;
    return <div role="alert" className="rounded-xl border border-black/15 bg-white p-3 text-sm">
        {error}{" "}
        <button type="button" className="font-bold underline" onClick={() => {
            setError("");
            setAttempt(value => value + 1);
        }}>Retry PDF preview</button>
    </div>;
}

function NoteEditor({ note, initialSubject, subjects, onChange, onSync, onDiscard, working, setWorking, showPreview, previewOpened, step, direction, onStep, checkoutEnabled, folderListed }: {
    note: EducatorNote | null;
    initialSubject: string;
    subjects: string[];
    onChange: (note: EducatorNote, message: string, folders?: EducatorNoteFolder[]) => void;
    onSync: (note: EducatorNote) => void;
    onDiscard: (id: string) => void;
    working: NoteOperation;
    setWorking: (operation: NoteOperation) => void;
    showPreview: boolean;
    previewOpened: boolean;
    checkoutEnabled: boolean;
    folderListed: boolean;
    step: EditorStep;
    direction: number;
    onStep: (step: EditorStep) => void;
}) {
    const account = useOutletContext<EducatorStatus>();
    const [title, setTitle] = useState(note?.title ?? "");
    const [subject, setSubject] = useState(note?.subject ?? initialSubject);
    const [course, setCourse] = useState(note?.course ?? "");
    const subjectList = useId();
    const reducedMotion = useReducedMotion();
    const [description, setDescription] = useState(note?.description ?? "");
    const [sample, setSample] = useState(note?.sample ?? "");
    const [price, setPrice] = useState(note ? (note.pricePaise / 100).toFixed(2) : "");
    const [draftId, setDraftId] = useState("");
    const [selectedDocument, setSelectedDocument] = useState<{ file: File; format: NoteFormat } | null>(null);
    const file = selectedDocument?.file;
    const selectedFormat = selectedDocument?.format;
    const [rights, setRights] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [reviewRefresh, setReviewRefresh] = useState(0);
    const [reviewRefreshError, setReviewRefreshError] = useState(false);
    const toast = useToast();
    const contentDirty = note !== null && (title.trim() !== note.title || (subject.trim() || "Others") !== note.subject
        || course.trim() !== note.course || description.trim() !== note.description || sample.trim() !== note.sample);
    const dirty = contentDirty || (note !== null && parsePrice(price) !== note.pricePaise);
    const listingPricePaise = note?.pricePaise ?? 0;
    const commissionPaise = Math.round(listingPricePaise * platformCommissionPercent / 100);
    const processingFeePaise = Math.round(listingPricePaise * estimatedProcessingFeeBasisPoints / 10_000);
    const estimatedEarningsPaise = listingPricePaise - commissionPaise - processingFeePaise;
    const hasSample = Boolean(note && (note.previewPageCount > 0 || [...note.sample].length >= 30));
    const readyForReview = Boolean(note?.format && hasSample && !dirty);
    const publishable = Boolean(note?.verified && readyForReview);
    const noteId = note?.id;
    const pending = Boolean(note?.verificationRequestedAt && !note.verified);
    const rejected = Boolean(note?.verificationRejectedAt);
    const checkoutStatus = note ? noteCheckoutStatusLabel(note, folderListed) : "Unlisted";

    useEffect(() => {
        if (!noteId || dirty || working || confirmDelete || (!pending && (showPreview || step !== "Verification"))) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        async function syncReview() {
            try {
                const result = await educatorRequest<{ note: EducatorNote }>(`${notesPath}/${noteId}`, undefined, controller.signal);
                if (!controller.signal.aborted) {
                    setReviewRefreshError(false);
                    onSync(result.note);
                }
            } catch {
                if (!controller.signal.aborted) setReviewRefreshError(true);
            } finally {
                if (!controller.signal.aborted && pending) timer = setTimeout(syncReview, 15_000);
            }
        }
        void syncReview();
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [noteId, pending, showPreview, step, dirty, working, confirmDelete, reviewRefresh, onSync]);

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (working) return;
        if (note && !dirty) {
            onStep("Upload");
            return;
        }
        const pricePaise = parsePrice(price);
        if (pricePaise === null) {
            toast.error("Enter a price from ₹1 to ₹10,000 with up to two decimal places.");
            return;
        }
        if ([...description.trim()].length < NOTE_DESCRIPTION_MIN_LENGTH) {
            toast.error(`Write at least ${NOTE_DESCRIPTION_MIN_LENGTH} characters in About this note.`);
            return;
        }
        const id = note?.id ?? (draftId || crypto.randomUUID());
        setDraftId(id);
        const details: NoteDetails = { title, subject, course, description, sample, pricePaise };
        setWorking("save");
        try {
            const data = await educatorRequest<{ note: EducatorNote; folders: EducatorNoteFolder[] }>(note ? `${notesPath}/${id}/details` : notesPath,
                { id, ...details, revision: note?.revision });
            onChange(data.note, note ? "Details saved." : "Unlisted note created.", data.folders);
            onStep("Upload");
        } catch (failure) {
            toast.error(educatorFormError(failure));
        } finally {
            setWorking(null);
        }
    }

    function chooseDocument(files: FileList) {
        if (working || dirty || files.length === 0) return;
        if (files.length > 1) {
            toast.error("Choose one document at a time.");
            return;
        }
        const file = files.item(0);
        if (!file) return;
        const format = readFileFormat(file);
        if (!format) {
            toast.error("Choose a PDF, DOC, or DOCX file.");
            return;
        }
        if (file.size === 0 || file.size > NOTE_UPLOAD_MAX_BYTES) {
            toast.error(`Choose a non-empty ${format.toUpperCase()} file up to ${NOTE_UPLOAD_MAX_MB} MB.`);
            return;
        }
        setSelectedDocument({ file, format });
    }

    async function upload(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!note || !selectedDocument || working || dirty) return;
        const { file, format } = selectedDocument;
        setWorking("upload");
        try {
            const response = await uploadEducatorNote(note, file, format);
            setSelectedDocument(null);
            onChange(response.note, note.format
                ? "Document replaced. Your note is unlisted. Submit it for verification again."
                : "Document uploaded. Your note is unlisted. Submit it for verification.");
            onStep("Verification");
        } catch (failure) {
            toast.error(educatorFormError(failure));
        } finally {
            setWorking(null);
        }
    }

    async function updateStatus(action: NoteAction, currentPassword?: string) {
        if (!note || working) return;
        setWorking(action);
        if (action === "discard") setDeleteError(null);
        try {
            const response = await educatorRequest<{ note: EducatorNote | null }>(`${notesPath}/${note.id}/status`,
                { revision: note.revision, action, rights, ...(currentPassword ? { currentPassword } : {}) });
            if (response.note) {
                const message = action === "request-verification" ? "Submitted for Orbix verification."
                    : action === "publish" ? "Listing published in the Notes Marketplace." : "Listing unlisted.";
                onChange(response.note, message);
            } else {
                setConfirmDelete(false);
                onDiscard(note.id);
            }
        } catch (failure) {
            const message = educatorFormError(failure);
            if (action === "discard") {
                setDeleteError(message);
            } else {
                toast.error(message);
            }
        } finally {
            setWorking(null);
        }
    }

    const buyerPreview = previewOpened && <div className="orbix-note-preview-mode" hidden={!showPreview}><NoteBuyerView preview note={{ title: title.trim(), subject: subject.trim() || "Others", course: course.trim(),
        description: description.trim(), sample: sample.trim(), pricePaise: parsePrice(price),
        format: selectedFormat ?? note?.format, pageCount: file ? null : note?.pageCount, updatedAt: note?.updatedAt,
        creatorName: account?.creatorName, creatorAvatar: account?.avatarUrl, creatorVerified: Boolean(account?.platform?.verifiedAt) }}
        previewPageCount={file ? 0 : note?.previewPageCount ?? 0}
        sampleFeedback={file ? <p className="text-sm font-semibold">{file.name} · Scan and upload to preview this document.</p>
            : note?.format === "pdf" && (note.previewPageCount ?? 0) === 0
                ? <MissingPdfPreview key={note.id} noteId={note.id} onRestore={onSync} /> : undefined}
        pageUrl={page => buildApiUrl(`/educators${notesPath}/${note?.id}/preview/${page}?v=${note?.revision}`)} /></div>;

    if (showPreview) return <>{buyerPreview}</>;
    return <>
        {buyerPreview}
        <CatalogueEditorSteps steps={editorSteps} step={step} busy={Boolean(working)} onStep={onStep}
            canOpen={item => item === "Details" || Boolean(note)}
            completed={item => Boolean(
                (item === "Details" && note && !dirty) || (item === "Upload" && note?.format)
                || (item === "Verification" && note?.verified) || (item === "Publish" && note?.status === "published"),
            )} />

        <motion.div key={step} initial={reducedMotion ? false : { x: 12 * direction, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }} transition={{ duration: reducedMotion ? 0 : 0.22, ease: "easeOut" }}>
            {step === "Details" && <form className="space-y-5" onSubmit={save}>
                <fieldset className="space-y-4" disabled={Boolean(working)}>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <label className="text-sm font-bold">Title
                            <input className={inputClass} value={title} onChange={event => setTitle(event.target.value)} required minLength={3} maxLength={120} />
                        </label>
                        <label className="text-sm font-bold">Subject
                            <input className={inputClass} value={subject} onChange={event => setSubject(event.target.value)}
                                list={subjectList} placeholder="Others" maxLength={80} />
                            <datalist id={subjectList}>{subjects.map(label => <option key={label} value={label} />)}</datalist>
                        </label>
                        <label className="text-sm font-bold">Course <span className="font-normal text-neutral-600">(optional)</span>
                            <input className={inputClass} value={course} onChange={event => setCourse(event.target.value)} maxLength={120} />
                        </label>
                        <label className="text-sm font-bold">Listing price (₹)
                            <input className={inputClass} inputMode="decimal" value={price} onChange={event => setPrice(event.target.value)}
                                placeholder="₹1–₹10,000" maxLength={8} required />
                        </label>
                    </div>
                    <div className="min-w-0 space-y-1.5">
                        <h3 className="text-sm font-bold">About this note</h3>
                        <ClubMarkdownEditor label="About this note" value={description} onChange={setDescription}
                            maxLength={NOTE_DESCRIPTION_MAX_LENGTH} allowRawHtml={false} showPreviewToggle={false} rows={5} minHeight="min-h-32"
                            placeholder="What topics does this note cover?" />
                    </div>
                    <label className="block text-sm font-bold">Sample excerpt
                        <textarea aria-describedby="note-sample-hint" className={inputClass} rows={2} value={sample}
                            onChange={event => setSample(event.target.value)} maxLength={1200} />
                        <span id="note-sample-hint" className="mt-1 block text-xs font-normal text-neutral-600">At least 30 characters when the document has no sample pages.</span>
                    </label>
                </fieldset>
                {contentDirty && (note?.verified || pending) && <p className="text-sm">Changes to note content require a new review. A published listing will be unlisted.</p>}
                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-black/10 pt-4">
                    <div className="w-fit"><PrimaryButton type="submit" busy={working === "save"} disabled={Boolean(working)}>
                        {note ? dirty ? "Save changes" : "Continue to upload" : "Create unlisted note"}
                    </PrimaryButton></div>
                </div>
            </form>}

            {note && step === "Upload" && <form className="space-y-4" onSubmit={upload}>
                {note.format && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 pb-4">
                    <div className="flex items-center gap-3">
                        <FileText size={20} aria-hidden="true" />
                        <div><h3 className="text-sm font-bold">Original document</h3>
                            <p className="text-xs text-neutral-600">{note.format.toUpperCase()} · {((note.fileSize ?? 0) / (1024 * 1024)).toFixed(2)} MB</p></div>
                    </div>
                    <a href={buildApiUrl(`/educators${notesPath}/${note.id}/source`)} aria-label="Download original document" download
                        className="grid size-10 shrink-0 place-items-center rounded-xl border-2 border-black bg-white hover:bg-neutral-100 focus-visible:outline focus-visible:outline-offset-2">
                        <Download size={18} aria-hidden="true" />
                    </a>
                </div>}
                <NoteDocumentPicker label={note.format ? "Replace original" : "Upload original"} file={file} format={selectedFormat}
                    disabled={Boolean(working) || dirty} onChoose={chooseDocument} />
                <div className="space-y-1 text-xs text-neutral-600">
                    <p>Upload one non-empty, unprotected document.</p>
                    <p id="note-upload-preview">When you publish, buyers can see the first three pages of your PDF. If it’s shorter, they can see every page. Use those opening pages to show how your notes are organized and give buyers a sense of what they’ll learn.</p>
                </div>
                {dirty && <p className="text-sm">Save your changes before uploading.</p>}
                {file && note.format && <p className="text-sm">Replacing the document sets the note to Unlisted. Submit the replacement for verification before publishing.</p>}
                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-black/10 pt-4">
                    <div className="w-fit">{note.format && !file
                        ? <PrimaryButton type="button" disabled={Boolean(working) || dirty} onClick={() => onStep("Verification")}>Continue to verification</PrimaryButton>
                        : <PrimaryButton type="submit" busy={working === "upload"} disabled={!file || Boolean(working) || dirty}>
                            {note.format ? "Replace document" : "Upload document"}
                        </PrimaryButton>}
                    </div>
                </div>
            </form>}

            {note && step === "Verification" && <section aria-label="Orbix verification" className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                    <div role="status" className="min-w-0">
                        <h3 className="font-black">
                            {note.verified ? "Verified by Orbix" : pending ? "Awaiting Orbix review" : rejected ? "Verification rejected" : "Request verification"}
                            {pending && <span aria-hidden="true" className="inline-flex">
                                {[0, 1, 2].map(dot => <motion.span key={dot}
                                    animate={reducedMotion ? undefined : { opacity: [0.3, 1, 0.3] }}
                                    transition={{ duration: 1.2, delay: dot * 0.16, repeat: Infinity }}>.</motion.span>)}
                            </span>}
                        </h3>
                        <p className="mt-1 text-sm text-neutral-600">
                            {dirty ? "Save your changes before requesting review."
                                : note.status === "published" ? "This note is published. You can manage it in Publish."
                                : note.verified ? "You can publish this note when you’re ready."
                                : pending ? "Your note stays unlisted during review."
                                : !note.format ? "Upload the original document to request review."
                                : !hasSample ? "Add a sample excerpt of at least 30 characters or upload a PDF with preview pages."
                                : rejected ? "Review your note and resubmit it for verification."
                                : "Submit this note for Orbix to review."}
                        </p>
                    </div>
                    {(pending || reviewRefreshError) && <button type="button" aria-label="Refresh verification status" title="Refresh verification status"
                        className="grid size-10 shrink-0 place-items-center rounded-xl border-2 border-black bg-white hover:bg-neutral-100 focus-visible:outline focus-visible:outline-offset-2 disabled:opacity-50"
                        disabled={Boolean(working) || dirty} onClick={() => setReviewRefresh(value => value + 1)}>
                        <RefreshCw size={18} aria-hidden="true" />
                    </button>}
                </div>
                {reviewRefreshError && <p role="alert" className="text-sm text-red-800">Could not refresh verification status.</p>}
                {!pending && <div className="flex flex-wrap items-center justify-end gap-3 border-t border-black/10 pt-4">
                    {note.verified
                        ? <div className="w-fit"><PrimaryButton type="button" disabled={Boolean(working)} onClick={() => onStep("Publish")}>
                            {note.status === "published" ? "Manage publication" : "Continue to publish"}
                        </PrimaryButton></div>
                        : <div className="w-fit"><PrimaryButton type="button" busy={working === "request-verification"}
                            disabled={Boolean(working) || !readyForReview} onClick={() => void updateStatus("request-verification")}>
                            {rejected ? "Resubmit for verification" : "Submit for verification"}
                        </PrimaryButton></div>}
                </div>}
                <div className="rounded-2xl border-2 border-black bg-[#FFF8F9] p-5 shadow-[4px_4px_0_#000]" aria-label="Delete note danger zone">
                    <div className="flex items-start gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-black bg-[#FF3D68] text-white shadow-[2px_2px_0_#000]">
                            <ShieldAlert size={20} aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-2.5">
                            <span className="inline-block rounded-full border border-black/20 bg-white px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#B41439]">
                                Danger Zone · Note Deletion
                            </span>
                            <h4 className="text-base font-black text-neutral-950">Remove this note from your catalog</h4>
                            <ul className="space-y-1.5 text-xs font-medium text-neutral-700">
                                <li className="flex items-start gap-2">
                                    <Globe size={14} className="mt-0.5 shrink-0 text-neutral-900" aria-hidden="true" />
                                    <span>Public marketplace listing, preview pages, and share links stop working immediately (404).</span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <Trash2 size={14} className="mt-0.5 shrink-0 text-neutral-900" aria-hidden="true" />
                                    <span>Removed from your Creator Catalog; any unpurchased files are permanently erased.</span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <Users size={14} className="mt-0.5 shrink-0 text-neutral-900" aria-hidden="true" />
                                    <span>Existing buyers retain permanent read access inside their Personal Library.</span>
                                </li>
                            </ul>
                            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/10 pt-3">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-neutral-700">
                                    <Lock size={14} aria-hidden="true" />
                                    Creator password confirmation required
                                </span>
                                <OrbixButton
                                    variant="danger-solid"
                                    size="sm"
                                    icon={<Trash2 size={15} aria-hidden="true" />}
                                    aria-haspopup="dialog"
                                    disabled={Boolean(working)}
                                    onClick={() => {
                                        setDeleteError(null);
                                        setConfirmDelete(true);
                                    }}
                                >
                                    Delete note
                                </OrbixButton>
                            </div>
                        </div>
                    </div>
                </div>
            </section>}

            {note && step === "Publish" && <section className="space-y-4" aria-label="Publish settings">
                <dl className="divide-y divide-black/10 text-sm">
                    <div className="flex items-center justify-between gap-3 py-2.5"><dt className="text-neutral-600">Visibility</dt><dd className="font-bold">{noteStatusLabels[note.status]}</dd></div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                        <dt className="text-neutral-600">Checkout status</dt>
                        <dd className="text-right font-bold" role="status">
                            {checkoutStatus}
                            {checkoutStatus === "Published" && !checkoutEnabled && <span className="block text-xs font-normal text-neutral-600">Payments unavailable</span>}
                        </dd>
                    </div>
                </dl>
                <div className="rounded-xl border border-black/10 p-4 sm:p-5">
                    <h3 className="font-black">Pricing breakdown</h3>
                    <dl className="mt-2 text-sm">
                        <div className="flex items-start justify-between gap-3 border-b border-black/10 py-2.5">
                            <dt className="font-bold">Listing price
                                <span className="mt-0.5 block text-xs font-normal text-neutral-600">Price paid by the buyer</span>
                            </dt>
                            <dd className="shrink-0 font-bold tabular-nums">{notePrice.format(listingPricePaise / 100)}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-3 pt-2.5">
                            <PlatformCommissionLabel />
                            <dd className="shrink-0 font-semibold tabular-nums text-red-700">{notePrice.format(-commissionPaise / 100)}</dd>
                        </div>
                        <div className="flex items-start justify-between gap-3 py-2.5">
                            <dt className="font-semibold">Payment processing fee
                                <span className="mt-0.5 block text-xs font-normal text-neutral-600">Estimated gateway charges</span>
                            </dt>
                            <dd className="shrink-0 font-semibold tabular-nums text-red-700">{notePrice.format(-processingFeePaise / 100)}</dd>
                        </div>
                        <div className="mt-1 rounded-lg bg-green-50 px-3 py-2.5">
                            <dt className="font-bold">Your estimated earnings
                                <span className="mt-0.5 block text-xs font-normal text-neutral-600">After estimated deductions</span>
                            </dt>
                            <dd className="mt-1 text-xl font-black tabular-nums text-green-800">{notePrice.format(estimatedEarningsPaise / 100)}</dd>
                        </div>
                    </dl>
                    <p className="mt-3 text-xs text-neutral-600">Processing fees may vary by payment method and applicable taxes. This estimate assumes you cover the processing fee.</p>
                </div>
                {dirty && <p className="text-sm">Save your changes in Details first.</p>}
                {note.status !== "published" && <>
                    {!note.verified ? <p className="text-sm">Orbix verification is required before publishing.</p>
                        : !hasSample && <p className="text-sm">Add a sample excerpt of at least 30 characters or upload a PDF with preview pages.</p>}
                    {note.verified && <fieldset disabled={Boolean(working)}>
                        <NeoCheckbox checked={rights} onCheckedChange={setRights}
                            label="I confirm that I own this document or have the necessary rights and permissions to distribute and sell it commercially."
                            description="I understand that uploading or selling copyrighted material without authorization may result in removal of the document and suspension of my account." />
                    </fieldset>}
                </>}
                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-black/10 pt-4">
                    {note.status === "published" ? <>
                        <Link to={notePublicPath(note.id)} className={`${linkClass} text-sm`} target="_blank" rel="noopener noreferrer">View listing</Link>
                        <div className="w-fit"><PrimaryButton type="button" busy={working === "unlist"} disabled={Boolean(working) || dirty}
                            onClick={() => void updateStatus("unlist")}>Unlist note</PrimaryButton></div>
                    </> : <div className="w-fit"><PrimaryButton type="button" busy={working === "publish"} disabled={Boolean(working) || !publishable || !rights}
                        onClick={() => void updateStatus("publish")}>Publish note</PrimaryButton></div>}
                </div>
            </section>}
        </motion.div>
        {note && step === "Verification" && confirmDelete && <NoteDeleteDialog title={note.title} busy={working === "discard"}
            error={deleteError}
            onCancel={() => { setDeleteError(null); setConfirmDelete(false); }}
            onConfirm={(password) => void updateStatus("discard", password)} />}
    </>;
}

export function EducatorNotes() {
    const [notes, setNotes] = useState<EducatorNote[]>([]);
    const [folders, setFolders] = useState<EducatorNoteFolder[]>([]);
    const [checkoutEnabled, setCheckoutEnabled] = useState(false);
    const [catalogue, setCatalogue] = useState(defaultNoteCatalogue);
    const [savingCatalogue, setSavingCatalogue] = useState(false);
    const [choosingCreation, setChoosingCreation] = useState(false);
    const [folderKey, setFolderKey] = useState<string | null>(null);
    const [initialSubject, setInitialSubject] = useState("");
    const [selection, setSelection] = useState<string | "new" | null>(null);
    const [reload, setReload] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const toast = useToast();
    const [working, setWorking] = useState<NoteOperation>(null);
    const [folderWorking, setFolderWorking] = useState<FolderOperation>(null);
    const [folderSelection, setFolderSelection] = useState<string | null>(null);
    const [showPreview, setShowPreview] = useState(false);
    const [previewOpened, setPreviewOpened] = useState(false);
    const [step, setStep] = useState<EditorStep>("Details");
    const [direction, setDirection] = useState(1);
    const editorDialog = useRef<HTMLDialogElement>(null);
    const editorPanel = useRef<HTMLDivElement>(null);
    const modeScroll = useRef({ editor: 0, preview: 0 });
    const pressedBackdrop = useRef(false);
    const active = notes.find(note => note.id === selection);
    const inFolder = folders.some(folder => folder.id === folderKey);
    const folderMode = folderSelection !== null;
    const editedFolder = folders.find(folder => folder.id === folderSelection);
    const editorStatus = folderMode ? editedFolder && (editedFolder.status === "published" ? "Published" : editedFolder.listed ? "Listed" : "Unlisted")
        : active && noteStatusLabels[active.status];
    const editorBusy = Boolean(working || folderWorking);
    const isEditing = folderMode || selection === "new" || Boolean(active);
    useEffect(() => {
        if (!isEditing) return;
        const dialog = editorDialog.current;
        dialog?.showModal();
        const root = document.documentElement;
        const previousOverflow = root.style.overflow;
        root.style.overflow = "hidden";
        return () => {
            dialog?.close();
            root.style.overflow = previousOverflow;
        };
    }, [isEditing]);

    useLayoutEffect(() => {
        if (editorPanel.current) editorPanel.current.scrollTop = modeScroll.current[showPreview ? "preview" : "editor"];
    }, [isEditing, showPreview]);

    function selectMode(preview: boolean) {
        if (preview === showPreview) return;
        modeScroll.current[showPreview ? "preview" : "editor"] = editorPanel.current?.scrollTop ?? 0;
        if (preview) setPreviewOpened(true);
        setShowPreview(preview);
    }

    function resetEditorView() {
        setShowPreview(false);
        setPreviewOpened(false);
        modeScroll.current = { editor: 0, preview: 0 };
        setStep("Details");
        setDirection(1);
        if (editorPanel.current) editorPanel.current.scrollTop = 0;
    }

    function closeEditor() {
        editorDialog.current?.close();
        resetEditorView();
        setSelection(null);
        setFolderSelection(null);
    }

    function addNote(subject = "") {
        setInitialSubject(subject);
        setSelection("new");
    }
    function refresh() {
        setError("");
        setLoading(true);
        setReload(value => value + 1);
    }
    useEffect(() => {
        const controller = new AbortController();
        void educatorRequest<{ notes: EducatorNote[]; folders: EducatorNoteFolder[]; catalogue?: NoteCataloguePreferences; checkoutEnabled?: boolean }>(notesPath, undefined, controller.signal)
            .then(result => {
                if (controller.signal.aborted) return;
                setNotes(result.notes);
                setFolders(result.folders);
                setCatalogue(result.catalogue ?? defaultNoteCatalogue);
                setCheckoutEnabled(Boolean(result.checkoutEnabled));
            })
            .catch(failure => { if (!controller.signal.aborted) setError(educatorFormError(failure)); })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [reload]);

    const onSync = useCallback((note: EducatorNote) => {
        setNotes(current => current.map(item => {
            if (item.id !== note.id) return item;
            if (note.revision > item.revision) return note;
            if (note.revision === item.revision && note.previewPageCount > item.previewPageCount) {
                return { ...item, previewPageCount: note.previewPageCount };
            }
            return item;
        }));
    }, []);

    function onChange(note: EducatorNote, feedback: string, updatedFolders?: EducatorNoteFolder[]) {
        if (updatedFolders) setFolders(updatedFolders);
        setNotes(current => [note, ...current.filter(item => item.id !== note.id)]);
        setSelection(note.id);
        toast.success(feedback);
    }

    async function saveCatalogue(next: NoteCataloguePreferences) {
        if (savingCatalogue) return;
        setSavingCatalogue(true);
        setCatalogue(next);
        try {
            const result = await educatorRequest<{ catalogue: NoteCataloguePreferences }>(`${notesPath}/catalogue`, next);
            setCatalogue(result.catalogue);
        } catch (failure) {
            setCatalogue(catalogue);
            toast.error(educatorFormError(failure));
        } finally {
            setSavingCatalogue(false);
        }
    }

    async function onFolderChange(id: string, change: FolderChange) {
        const result = await educatorRequest<{
            notes: EducatorNote[]; folders: EducatorNoteFolder[]; catalogue?: NoteCataloguePreferences;
        }>(`${notesPath}/folders/${id}`, change);
        setNotes(result.notes);
        setFolders(result.folders);
        if (result.catalogue) setCatalogue(result.catalogue);
        if (change.action === "delete") setFolderKey(current => current === id ? null : current);
        toast.success(change.action === "delete" ? "Folder deleted." : "Folder settings saved.");
        return true;
    }

    return <section className="space-y-4" aria-labelledby="notes-catalog-title">
        <header className="flex items-center justify-between gap-3">
            <h1 id="notes-catalog-title" className="text-2xl font-black tracking-tight sm:text-3xl">Notes Catalog</h1>
            {!inFolder && <OrbixButton variant="lime" aria-haspopup="dialog" icon={<Plus size={16} aria-hidden="true" />}
                onClick={() => setChoosingCreation(true)} disabled={loading || Boolean(error)}>New</OrbixButton>}
        </header>
        {loading ? <div className="flex min-h-32"><WorkspacePanelLoader label="Loading notes…" /></div>
            : error ? <div className={`${cardClass} space-y-2`}><ToastFeedback message={error} />
                <OrbixButton variant="white" shadow="none" onClick={refresh}>Try again</OrbixButton></div>
            : <NotesCatalogue notes={notes} folderRecords={folders} onFolderChange={onFolderChange} preferences={catalogue} onPreferences={saveCatalogue}
                savingPreferences={savingCatalogue}
                folderKey={folderKey} onFolder={setFolderKey} onNew={addNote} onRefresh={refresh}
                onEdit={setSelection} onManageFolder={folder => setFolderSelection(folder.id)} />}
        {choosingCreation && <NoteCreationDialog onClose={() => setChoosingCreation(false)} onNote={() => addNote()}
            onFolder={() => setFolderSelection("new")} />}
        {isEditing && <dialog data-toast-host="viewport" ref={editorDialog} aria-labelledby="note-editor-title" aria-busy={editorBusy}
            className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none place-items-center overflow-hidden border-0 bg-transparent p-2 text-neutral-900 backdrop:bg-black/60 open:grid"
            onCancel={event => {
                event.preventDefault();
                if (!editorBusy) closeEditor();
            }}
            onPointerDown={event => { pressedBackdrop.current = event.target === event.currentTarget; }}
            onClick={event => {
                if (pressedBackdrop.current && event.target === event.currentTarget && !editorBusy) closeEditor();
                pressedBackdrop.current = false;
            }}>
            <div className={`orbix-note-editor-panel flex h-[calc(100dvh-1rem)] w-full max-w-[100rem] flex-col overflow-hidden rounded-2xl border-2 border-black bg-white shadow-[5px_5px_0px_#000] sm:h-[90dvh] sm:w-[90vw] ${showPreview ? "dark:border-neo-darkBorder dark:bg-neo-darkBg dark:text-white" : ""}`}>
                <header className="z-10 grid shrink-0 grid-cols-[1fr_auto] items-center gap-2 border-b border-black/10 px-4 py-3 dark:border-white/15 sm:grid-cols-[1fr_auto_1fr] sm:px-6">
                    <div className="min-w-0">
                        <h2 id="note-editor-title" className="text-xl font-black">{folderMode ? editedFolder ? "Edit folder" : "New folder" : active ? "Edit note" : "New note"}</h2>
                        {editorStatus && <p className={`text-xs font-medium text-neutral-600 ${showPreview ? "dark:text-neutral-300" : ""}`}>{editorStatus}</p>}
                    </div>
                    <div className="col-span-2 row-start-2 inline-flex justify-self-start rounded-xl bg-[#f0efea] p-1 text-black sm:col-span-1 sm:row-start-auto sm:justify-self-center" role="group" aria-label={folderMode ? "Folder editor view" : "Note editor view"}>
                        {(["Editor", "Buyer preview"] as const).map((label, index) => <button key={label} type="button"
                            aria-pressed={showPreview === Boolean(index)} disabled={editorBusy}
                            onClick={() => selectMode(Boolean(index))}
                            className={`rounded-lg px-3 py-1.5 text-sm font-bold focus-visible:outline ${showPreview === Boolean(index) ? "bg-[#a2ff86]" : "hover:bg-white"}`}>{label}</button>)}
                    </div>
                    <button type="button" aria-label={folderMode ? "Close folder editor" : "Close note editor"} disabled={editorBusy} onClick={closeEditor}
                        className="col-start-2 row-start-1 grid size-11 shrink-0 place-items-center justify-self-end rounded-xl hover:bg-black/5 focus-visible:outline focus-visible:outline-offset-2 disabled:opacity-50 dark:hover:bg-neutral-500/15 sm:col-start-3">
                        <X size={18} aria-hidden="true" />
                    </button>
                </header>
                <div ref={editorPanel} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${showPreview
                    ? "p-3 sm:p-6 lg:p-8 [--note-buyer-height:calc(90dvh-8rem)]"
                    : "space-y-3 p-4 sm:p-6"}`}>
                    {folderMode ? <FolderEditorFields
                        folder={editedFolder ?? null}
                        notesInFolder={editedFolder ? notes.filter(note => note.folderId === editedFolder.id) : []}
                        showPreview={showPreview} operation={folderWorking} setOperation={setFolderWorking}
                        onClose={closeEditor}
                        onSyncSnapshot={payload => {
                            if (payload.notes) setNotes(payload.notes);
                            if (payload.folders) setFolders(payload.folders);
                            if (payload.catalogue) setCatalogue(payload.catalogue);
                            if (payload.folder) setFolderSelection(payload.folder.id);
                            else if (payload.folder === null) setFolderKey(current => current === folderSelection ? null : current);
                        }}
                        onEditNote={note => {
                            resetEditorView();
                            setFolderSelection(null);
                            setSelection(note.id);
                        }}
                        onCreateNoteInFolder={subject => {
                            resetEditorView();
                            setFolderSelection(null);
                            addNote(subject);
                        }}
                    /> : <NoteEditor key={active ? `${active.id}:${active.revision}` : "new"} note={active ?? null}
                        initialSubject={initialSubject} subjects={buildNoteFolders(notes, defaultNoteCatalogue, folders).map(folder => folder.label)}
                        onChange={onChange} onSync={onSync} working={working} setWorking={setWorking} showPreview={showPreview} previewOpened={previewOpened}
                        checkoutEnabled={checkoutEnabled} folderListed={folders.some(folder => folder.id === active?.folderId && folder.listed)}
                        step={step} direction={direction} onStep={next => {
                            setDirection(Math.sign(editorSteps.indexOf(next) - editorSteps.indexOf(step)));
                            setStep(next);
                            editorPanel.current?.scrollTo({ top: 0 });
                        }}
                        onDiscard={id => {
                            setNotes(current => current.filter(note => note.id !== id));
                            toast.success("Note deleted.");
                            closeEditor();
                        }} />}
                </div>
            </div>
        </dialog>}
    </section>;
}
