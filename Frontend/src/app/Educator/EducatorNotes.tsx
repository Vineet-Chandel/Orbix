import { ToastFeedback, useToast } from "../../context/ToastContext";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Download, FileText, Info, Plus, RefreshCw, Upload, X } from "lucide-react";
import { Link, useOutletContext } from "react-router-dom";
import { buildApiUrl } from "../../api/apiClient";
import { NOTE_DESCRIPTION_MIN_LENGTH, NOTE_DESCRIPTION_MAX_LENGTH, NOTE_UPLOAD_MAX_MB, NOTE_MAX_PRICE_PAISE, NOTE_MIN_PRICE_PAISE, defaultNoteCatalogue, notePublicPath, noteUploadMaxBytes } from "../../../../shared/educatorNotes";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";
import type { EducatorNote, EducatorNoteFolder, NoteCataloguePreferences, NoteDetails, NoteFormat } from "../../../../shared/educatorNotes";
import { educatorFormError, educatorRequest, uploadEducatorNote } from "../../api/educatorApi";
import { cardClass, linkClass, PrimaryButton } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import NeoCheckbox from "../../components/NeoCheckbox";
import { ClubMarkdownEditor } from "../Club/Profile/ClubMarkdownEditor";
import { NotesCatalogue } from "./NotesCatalogue";
import { NoteBuyerView, notePrice } from "./NoteBuyerView";
import type { FolderChange } from "./NoteFolderSettings";
import { buildNoteFolders, noteCheckoutStatusLabel, noteStatusLabels } from "./noteCatalogue";

const notesPath = "/workspace/notes";
const inputClass = "mt-1.5 block w-full rounded-lg border border-neutral-400 bg-white px-3 py-2.5 text-sm font-normal focus:border-black focus:outline focus:outline-1";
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

function NoteDocumentPicker({ label, file, disabled, onChoose }: {
    label: string;
    file?: File;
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
                aria-describedby="note-upload-selection note-upload-formats note-upload-preview"
                className={`flex min-h-32 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors focus-visible:outline focus-visible:outline-offset-4 enabled:cursor-pointer disabled:opacity-50 ${dragActive
                    ? "border-black bg-[#a2ff86]"
                    : "border-neutral-400 bg-[#FAF6EE]/50 enabled:hover:border-black enabled:hover:bg-[#FAF6EE]"}`}>
                <Upload size={22} aria-hidden="true" className="pointer-events-none shrink-0" />
                <span id="note-upload-selection" className="pointer-events-none max-w-full break-all text-sm font-bold">
                    {file?.name ?? "Drag and drop a document here"}
                </span>
                <span className="pointer-events-none text-xs font-semibold underline underline-offset-2">
                    {file ? "Browse for a different file" : "Browse files"}
                </span>
            </button>
        </div>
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

function NoteEditor({ note, initialSubject, subjects, onChange, onSync, onDiscard, working, setWorking, showPreview, step, direction, onStep, checkoutEnabled, folderListed }: {
    note: EducatorNote | null;
    initialSubject: string;
    subjects: string[];
    onChange: (note: EducatorNote, message: string, folders?: EducatorNoteFolder[]) => void;
    onSync: (note: EducatorNote) => void;
    onDiscard: (id: string) => void;
    working: NoteOperation;
    setWorking: (operation: NoteOperation) => void;
    showPreview: boolean;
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
    const stepIndicator = useId();
    const reducedMotion = useReducedMotion();
    const [description, setDescription] = useState(note?.description ?? "");
    const [sample, setSample] = useState(note?.sample ?? "");
    const [price, setPrice] = useState(note ? (note.pricePaise / 100).toFixed(2) : "");
    const [draftId, setDraftId] = useState("");
    const [selectedDocument, setSelectedDocument] = useState<{ file: File; format: NoteFormat } | null>(null);
    const file = selectedDocument?.file;
    const selectedFormat = selectedDocument?.format;
    const [rights, setRights] = useState(false);
    const [confirmDiscard, setConfirmDiscard] = useState(false);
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
        if (showPreview || step !== "Upload") setSelectedDocument(null);
    }, [showPreview, step]);

    useEffect(() => {
        if (!noteId || dirty || working || (!pending && (showPreview || step !== "Verification"))) return;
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
    }, [noteId, pending, showPreview, step, dirty, working, reviewRefresh, onSync]);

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
        if (file.size === 0 || file.size > noteUploadMaxBytes(format)) {
            toast.error(`Choose a non-empty ${format.toUpperCase()} file up to ${NOTE_UPLOAD_MAX_MB[format]} MB.`);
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

    async function updateStatus(action: NoteAction) {
        if (!note || working) return;
        setWorking(action);
        try {
            const response = await educatorRequest<{ note: EducatorNote | null }>(`${notesPath}/${note.id}/status`,
                { revision: note.revision, action, rights });
            if (response.note) {
                const message = action === "request-verification" ? "Submitted for Orbix verification."
                    : action === "publish" ? "Listing published in the Notes Marketplace." : "Listing unlisted.";
                onChange(response.note, message);
            } else onDiscard(note.id);
        } catch (failure) {
            toast.error(educatorFormError(failure));
        } finally {
            setWorking(null);
        }
    }

    if (showPreview) return <NoteBuyerView preview note={{ title: title.trim(), subject: subject.trim() || "Others", course: course.trim(),
        description: description.trim(), sample: sample.trim(), pricePaise: parsePrice(price) }}
        creatorName={account?.creatorName}
        previewPageCount={note?.previewPageCount ?? 0}
        sampleFeedback={note?.format === "pdf" && (note.previewPageCount ?? 0) === 0
            ? <MissingPdfPreview key={note.id} noteId={note.id} onRestore={onSync} /> : undefined}
        pageUrl={page => buildApiUrl(`/educators${notesPath}/${note?.id}/preview/${page}?v=${note?.revision}`)} />;

    return <>
        <ol aria-label="Publishing steps" className="mb-6 grid grid-cols-4 border-b border-black/10">
            {editorSteps.map((item, index) => <li key={item} className="min-w-0">
                <button type="button" aria-current={step === item ? "step" : undefined}
                    disabled={Boolean(working) || (item === "Upload" && !note)
                        || (item === "Verification" && !note?.format) || (item === "Publish" && !note)}
                    onClick={() => onStep(item)}
                    className={`relative flex min-h-12 w-full flex-col items-center justify-center gap-1 px-1 py-1 text-center text-[11px] font-bold leading-tight focus-visible:outline focus-visible:outline-offset-2 disabled:opacity-50 sm:flex-row sm:gap-2 sm:text-sm ${step === item ? "text-black" : "text-neutral-600 hover:text-black"}`}>
                    <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-[#FAF6EE]">
                        {(item === "Details" && note && !dirty) || (item === "Upload" && note?.format) || (item === "Verification" && note?.verified) || (item === "Publish" && note?.status === "published")
                            ? <Check size={13} /> : index + 1}
                    </span>
                    {item}
                    {step === item && <motion.span aria-hidden="true" layoutId={stepIndicator}
                        transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
                        className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 bg-black" />}
                </button>
            </li>)}
        </ol>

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
                <NoteDocumentPicker label={note.format ? "Replace original" : "Upload original"} file={file}
                    disabled={Boolean(working) || dirty} onChoose={chooseDocument} />
                <div className="space-y-1 text-xs text-neutral-600">
                    <p id="note-upload-formats" aria-live="polite">{selectedFormat
                        ? `${selectedFormat.toUpperCase()} up to ${NOTE_UPLOAD_MAX_MB[selectedFormat]} MB`
                        : `Choose a PDF, DOC, or DOCX. PDFs can be up to ${NOTE_UPLOAD_MAX_MB.pdf} MB.`}</p>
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
                        ? <div className="w-fit"><PrimaryButton type="button" disabled={Boolean(working)} onClick={() => onStep("Publish")}>Continue to publish</PrimaryButton></div>
                        : <div className="w-fit"><PrimaryButton type="button" busy={working === "request-verification"}
                            disabled={Boolean(working) || !readyForReview} onClick={() => void updateStatus("request-verification")}>
                            {rejected ? "Resubmit for verification" : "Submit for verification"}
                        </PrimaryButton></div>}
                </div>}
                {!note.firstPublishedAt && (confirmDiscard
                    ? <div className="space-y-2 text-sm">
                        <p>Delete this unlisted note and its document?</p>
                        <div className="flex flex-wrap gap-4">
                            <button type="button" className={linkClass} disabled={Boolean(working)} onClick={() => setConfirmDiscard(false)}>Keep note</button>
                            <button type="button" className={`${linkClass} text-red-800`} disabled={Boolean(working)}
                                onClick={() => void updateStatus("discard")}>{working === "discard" ? "Deleting…" : "Delete permanently"}</button>
                        </div>
                    </div>
                    : <button type="button" className="text-sm font-semibold text-red-800 underline underline-offset-4" disabled={Boolean(working)}
                        onClick={() => setConfirmDiscard(true)}>Delete unlisted note</button>)}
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
    </>;
}

export function EducatorNotes() {
    const [notes, setNotes] = useState<EducatorNote[]>([]);
    const [folders, setFolders] = useState<EducatorNoteFolder[]>([]);
    const [checkoutEnabled, setCheckoutEnabled] = useState(false);
    const [catalogue, setCatalogue] = useState(defaultNoteCatalogue);
    const [folderKey, setFolderKey] = useState<string | null>(null);
    const [initialSubject, setInitialSubject] = useState("");
    const [selection, setSelection] = useState<string | "new" | null>(null);
    const [reload, setReload] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const toast = useToast();
    const [working, setWorking] = useState<NoteOperation>(null);
    const [showPreview, setShowPreview] = useState(false);
    const [step, setStep] = useState<EditorStep>("Details");
    const [direction, setDirection] = useState(1);
    const editorDialog = useRef<HTMLDialogElement>(null);
    const editorPanel = useRef<HTMLDivElement>(null);
    const pressedBackdrop = useRef(false);
    const active = notes.find(note => note.id === selection);
    const inFolder = folders.some(folder => folder.id === folderKey);
    const isEditing = selection === "new" || Boolean(active);
    useEffect(() => {
        if (!isEditing) return;
        const dialog = editorDialog.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, [isEditing]);

    function closeEditor() {
        editorDialog.current?.close();
        setSelection(null);
        setShowPreview(false);
        setStep("Details");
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

    async function onFolderChange(id: string, change: FolderChange) {
        const result = await educatorRequest<{
            notes: EducatorNote[]; folders: EducatorNoteFolder[]; catalogue?: NoteCataloguePreferences;
        }>(`${notesPath}/folders/${id}`, change);
        setNotes(result.notes);
        setFolders(result.folders);
        if (result.catalogue) setCatalogue(result.catalogue);
        if (change.action === "delete") setFolderKey(current => current === id ? null : current);
        toast.success(change.action === "delete" ? "Folder deleted." : "Folder settings saved.");
    }

    return <section className="space-y-4" aria-labelledby="notes-catalog-title">
        <header className="flex items-center justify-between gap-3">
            <h1 id="notes-catalog-title" className="text-2xl font-black tracking-tight sm:text-3xl">Notes Catalog</h1>
            {!inFolder && <div className="shrink-0">
                <PrimaryButton type="button" aria-haspopup="dialog" showArrow={false} onClick={() => addNote()} disabled={loading || Boolean(error)}>
                    <Plus size={16} aria-hidden="true" /> New Note
                </PrimaryButton>
            </div>}
        </header>
        {loading ? <div className="flex min-h-32"><WorkspacePanelLoader label="Loading notes…" /></div>
            : error ? <div className={`${cardClass} space-y-2`}><ToastFeedback message={error} />
                <button type="button" className={linkClass} onClick={refresh}>Try again</button></div>
            : <NotesCatalogue notes={notes} folderRecords={folders} onFolderChange={onFolderChange} preferences={catalogue} onPreferences={setCatalogue}
                folderKey={folderKey} onFolder={setFolderKey} onNew={addNote} onRefresh={refresh}
                onEdit={setSelection} />}
        {isEditing && <dialog data-toast-host="viewport" ref={editorDialog} aria-labelledby="note-editor-title" aria-busy={Boolean(working)}
            className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none place-items-center overflow-hidden border-0 bg-transparent p-2 text-neutral-900 backdrop:bg-black/60 open:grid"
            onCancel={event => {
                event.preventDefault();
                if (!working) closeEditor();
            }}
            onPointerDown={event => { pressedBackdrop.current = event.target === event.currentTarget; }}
            onClick={event => {
                if (pressedBackdrop.current && event.target === event.currentTarget && !working) closeEditor();
                pressedBackdrop.current = false;
            }}>
            <div ref={editorPanel}
                className="max-h-[calc(100dvh-1rem)] w-[90vw] max-w-full overflow-y-auto overscroll-contain rounded-2xl border-2 border-black bg-white shadow-[5px_5px_0px_#000] sm:max-h-[90dvh]">
                <header className="sticky top-0 z-10 grid grid-cols-[1fr_auto] items-center gap-2 border-b border-black/15 bg-white px-4 py-3 sm:grid-cols-[1fr_auto_1fr] sm:px-6">
                    <div className="min-w-0">
                        <h2 id="note-editor-title" className="text-xl font-black">{active ? "Edit note" : "New note"}</h2>
                        {active && <p className="text-xs font-semibold text-neutral-600">{noteStatusLabels[active.status]}</p>}
                    </div>
                    <div className="col-span-2 row-start-2 inline-flex justify-self-start rounded-xl border-2 border-black bg-[#FAF6EE] p-0.5 sm:col-span-1 sm:row-start-auto sm:justify-self-center" role="group" aria-label="Note editor view">
                        {(["Editor", "Buyer preview"] as const).map((label, index) => <button key={label} type="button"
                            aria-pressed={showPreview === Boolean(index)} disabled={Boolean(working)}
                            onClick={() => { setShowPreview(Boolean(index)); editorPanel.current?.scrollTo({ top: 0 }); }}
                            className={`rounded-lg px-3 py-1.5 text-sm font-bold focus-visible:outline ${showPreview === Boolean(index) ? "bg-[#a2ff86]" : "hover:bg-white"}`}>{label}</button>)}
                    </div>
                    <button type="button" aria-label="Close note editor" disabled={Boolean(working)} onClick={closeEditor}
                        className="col-start-2 row-start-1 grid size-10 shrink-0 place-items-center justify-self-end rounded-xl border-2 border-black bg-white hover:bg-neutral-100 focus-visible:outline focus-visible:outline-offset-2 disabled:opacity-50 sm:col-start-3">
                        <X size={18} aria-hidden="true" />
                    </button>
                </header>
                <div className="space-y-3 p-4 sm:p-6">
                    <NoteEditor key={active ? `${active.id}:${active.revision}` : "new"} note={active ?? null}
                        initialSubject={initialSubject} subjects={buildNoteFolders(notes, defaultNoteCatalogue, folders).map(folder => folder.label)}
                        onChange={onChange} onSync={onSync} working={working} setWorking={setWorking} showPreview={showPreview}
                        checkoutEnabled={checkoutEnabled} folderListed={folders.some(folder => folder.id === active?.folderId && folder.listed)}
                        step={step} direction={direction} onStep={next => {
                            setDirection(Math.sign(editorSteps.indexOf(next) - editorSteps.indexOf(step)));
                            setStep(next);
                            editorPanel.current?.scrollTo({ top: 0 });
                        }}
                        onDiscard={id => {
                            setNotes(current => current.filter(note => note.id !== id));
                            toast.success("Unlisted note deleted.");
                            closeEditor();
                        }} />
                </div>
            </div>
        </dialog>}
    </section>;
}
