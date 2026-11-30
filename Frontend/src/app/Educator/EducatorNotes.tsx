import { ToastFeedback, useToast } from "../../context/ToastContext";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { Link, useOutletContext } from "react-router-dom";
import { buildApiUrl } from "../../api/apiClient";
import { NOTE_DESCRIPTION_MIN_LENGTH, NOTE_DESCRIPTION_MAX_LENGTH, NOTE_MAX_BYTES, NOTE_MAX_PRICE_PAISE, NOTE_MIN_PRICE_PAISE, defaultNoteCatalogue, noteFolderKey, notePublicPath } from "../../../../shared/educatorNotes";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";
import type { EducatorNote, NoteCataloguePreferences, NoteDetails, NoteFormat } from "../../../../shared/educatorNotes";
import { educatorFormError, educatorRequest, uploadEducatorNote } from "../../api/educatorApi";
import { cardClass, linkClass, PrimaryButton } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import NeoCheckbox from "../../components/NeoCheckbox";
import { ClubMarkdownEditor } from "../Club/Profile/ClubMarkdownEditor";
import { NotesCatalogue } from "./NotesCatalogue";
import { NoteBuyerView } from "./NoteBuyerView";
import { buildNoteFolders, noteStatusLabels, othersKey } from "./noteCatalogue";

const notesPath = "/workspace/notes";
const inputClass = "mt-1 block w-full rounded-xl border-2 border-black bg-white p-2.5 text-sm font-normal";
type NoteAction = "publish" | "unlist" | "discard";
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

function NoteEditor({ note, initialSubject, subjects, onChange, onDiscard, working, setWorking, showPreview }: {
    note: EducatorNote | null;
    initialSubject: string;
    subjects: string[];
    onChange: (note: EducatorNote, message: string) => void;
    onDiscard: (id: string) => void;
    working: NoteOperation;
    setWorking: (operation: NoteOperation) => void;
    showPreview: boolean;
}) {
    const account = useOutletContext<EducatorStatus>();
    const [title, setTitle] = useState(note?.title ?? "");
    const [subject, setSubject] = useState(note?.subject ?? initialSubject);
    const [course, setCourse] = useState(note?.course ?? "");
    const subjectList = useId();
    const [description, setDescription] = useState(note?.description ?? "");
    const [sample, setSample] = useState(note?.sample ?? "");
    const [price, setPrice] = useState(note ? (note.pricePaise / 100).toFixed(2) : "");
    const [draftId, setDraftId] = useState("");
    const [file, setFile] = useState<File | null>(null);
    const [rights, setRights] = useState(false);
    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const toast = useToast();
    const dirty = note !== null && (title.trim() !== note.title || subject.trim() !== note.subject
        || course.trim() !== note.course || description.trim() !== note.description || sample.trim() !== note.sample || parsePrice(price) !== note.pricePaise);
    const publishable = Boolean(note?.format && (note.previewPageCount > 0 || [...note.sample].length >= 30) && !dirty);

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (working) return;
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
            const data = await educatorRequest<{ note: EducatorNote }>(note ? `${notesPath}/${id}/details` : notesPath,
                { id, ...details, revision: note?.revision });
            onChange(data.note, note ? "Listing details saved." : "Draft saved. Upload your document to continue.");
        } catch (failure) {
            toast.error(educatorFormError(failure));
        } finally {
            setWorking(null);
        }
    }

    async function upload(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!note || !file || working) return;
        const format = readFileFormat(file);
        if (!format || file.size === 0 || file.size > NOTE_MAX_BYTES) {
            toast.error("Choose a non-empty PDF, DOC, or DOCX file up to 10 MB.");
            return;
        }
        setWorking("upload");
        try {
            const response = await uploadEducatorNote(note, file, format);
            onChange(response.note, response.note.previewPageCount
                ? "Document saved privately. Your PDF preview is ready." : "Document scanned and stored privately.");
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
            if (response.note) onChange(response.note, action === "publish" ? "Listing published in the Notes Marketplace." : "Listing unlisted.");
            else onDiscard(note.id);
        } catch (failure) {
            toast.error(educatorFormError(failure));
        } finally {
            setWorking(null);
        }
    }

    return <>
        {showPreview && file && <p className="text-sm">Upload the selected document to update the buyer preview.</p>}
        {showPreview && <NoteBuyerView preview note={{ title: title.trim(), subject: subject.trim() || "Others", course: course.trim(),
            description: description.trim(), sample: sample.trim(), pricePaise: parsePrice(price) }}
            creatorName={account?.creatorName}
            previewPageCount={note?.previewPageCount ?? 0}
            pageUrl={page => buildApiUrl(`/educators${notesPath}/${note?.id}/preview/${page}?v=${note?.revision}`)} />}
        <div hidden={showPreview} className="space-y-5">
            <form className="space-y-4" onSubmit={save}>
                <fieldset className="grid gap-5 lg:grid-cols-2" disabled={Boolean(working)}>
                    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                        <label className="text-sm font-bold">Title
                            <input className={inputClass} value={title} onChange={event => setTitle(event.target.value)} required minLength={3} maxLength={120} />
                        </label>
                        <label className="text-sm font-bold">Subject
                            <input className={inputClass} value={subject} onChange={event => setSubject(event.target.value)}
                                list={subjectList} placeholder="Others" maxLength={80} />
                            <datalist id={subjectList}>{subjects.map(label => <option key={label} value={label} />)}</datalist>
                            <span className="mt-1 block text-xs font-normal text-neutral-700">Choose or type a subject to place this note in its folder. Leave blank for Others.</span>
                        </label>
                        <label className="text-sm font-bold">Course <span className="font-normal text-neutral-600">(optional)</span>
                            <input className={inputClass} value={course} onChange={event => setCourse(event.target.value)} maxLength={120}
                                placeholder="e.g. B.Tech Computer Science" />
                        </label>
                        <label className="text-sm font-bold">Price (₹)
                            <input className={inputClass} inputMode="decimal" value={price} onChange={event => setPrice(event.target.value)} maxLength={8} required />
                        </label>
                        <label className="text-sm font-bold sm:col-span-2">Sample excerpt
                            <textarea aria-describedby="note-sample-hint" className={inputClass} rows={3} value={sample} onChange={event => setSample(event.target.value)} maxLength={1200} />
                            <span id="note-sample-hint" className="mt-1 block text-xs font-normal text-neutral-700">Optional with PDF preview pages. Otherwise, share at least 30 characters.</span>
                        </label>
                    </div>
                    <div className="min-w-0 space-y-2">
                        <h3 className="text-sm font-bold">About this note</h3>
                        <ClubMarkdownEditor label="About this note" value={description} onChange={setDescription}
                            maxLength={NOTE_DESCRIPTION_MAX_LENGTH} allowRawHtml={false} showPreviewToggle={false} rows={9} minHeight="min-h-48"
                            placeholder="Describe the topics covered and who these notes are for." />
                    </div>
                </fieldset>
                <div className="flex flex-wrap items-center gap-3">
                    <PrimaryButton type="submit" busy={working === "save"} disabled={Boolean(working) || Boolean(note && !dirty)}>
                        {note ? "Save details" : "Save draft"}
                    </PrimaryButton>
                </div>
            </form>
            {note && <form className="space-y-3 border-t border-black/15 pt-5 lg:w-[calc(50%-0.625rem)]" onSubmit={upload}>
                <h3 className="font-black">Original document</h3>
                {note.format && <p className="text-sm font-bold">{note.format.toUpperCase()} · {((note.fileSize ?? 0) / (1024 * 1024)).toFixed(2)} MB · Security scan passed</p>}
                {note.firstPublishedAt ? <p className="text-sm">The original is locked after first publication. Create a new listing for a new edition.</p>
                    : <>
                        <label className="block text-sm font-bold">{note.format ? "Replace document" : "Choose document"}
                            <input className={inputClass} type="file" accept=".pdf,.doc,.docx" disabled={Boolean(working) || dirty}
                                onChange={event => setFile(event.target.files?.[0] ?? null)} />
                        </label>
                        <p className="text-sm text-neutral-700">PDF, DOC, or DOCX up to 10 MB. Orbix scans each upload and stores the original privately. Multi-page PDFs get up to four preview pages.</p>
                        {dirty && <p className="text-sm">Save your listing changes before uploading.</p>}
                        <PrimaryButton type="submit" busy={working === "upload"} disabled={!file || Boolean(working) || dirty}>
                            {note.format ? "Scan and replace" : "Scan and upload"}
                        </PrimaryButton>
                    </>}
            </form>}
            {note && <section className="space-y-3 border-t border-black/15 pt-5 lg:w-[calc(50%-0.625rem)]">
                <h3 className="font-black">Visibility · {noteStatusLabels[note.status]}</h3>
                {note.status === "published"
                    ? <>
                        {dirty && <p className="text-sm">Save your listing changes before unlisting.</p>}
                        <PrimaryButton type="button" busy={working === "unlist"} disabled={Boolean(working) || dirty}
                            onClick={() => void updateStatus("unlist")}>Unlist note</PrimaryButton>
                        <Link to={notePublicPath(note.id)} className={`${linkClass} inline-block text-sm`} target="_blank" rel="noopener noreferrer">View public listing</Link>
                    </>
                    : <>
                        <p className="text-sm text-neutral-700">Publishing makes the listing and its preview available in the Notes Marketplace.</p>
                        {!publishable && <p className="text-sm">Save your details and upload a document. Add an excerpt if the file has no preview pages.</p>}
                        <fieldset disabled={Boolean(working)}>
                            <NeoCheckbox checked={rights} label="I have permission to sell the entire document." onCheckedChange={setRights} />
                        </fieldset>
                        <PrimaryButton type="button" busy={working === "publish"} disabled={Boolean(working) || !publishable || !rights}
                            onClick={() => void updateStatus("publish")}>Publish note</PrimaryButton>
                    </>}
                {note.status === "draft" && (confirmDiscard
                    ? <div className="space-y-2 rounded-xl border p-3 text-sm">
                        <p>Discard this draft and its uploaded document?</p>
                        <div className="flex flex-wrap gap-4">
                            <button type="button" className={linkClass} disabled={Boolean(working)} onClick={() => setConfirmDiscard(false)}>Keep draft</button>
                            <button type="button" className={`${linkClass} text-red-800`} disabled={Boolean(working)}
                                onClick={() => void updateStatus("discard")}>{working === "discard" ? "Discarding…" : "Discard permanently"}</button>
                        </div>
                    </div>
                    : <button type="button" className={`${linkClass} ml-3 text-sm`} disabled={Boolean(working)}
                        onClick={() => setConfirmDiscard(true)}>Discard draft</button>)}
            </section>}
        </div>
    </>;
}

export function EducatorNotes() {
    const [notes, setNotes] = useState<EducatorNote[]>([]);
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
    const editorDialog = useRef<HTMLDialogElement>(null);
    const pressedBackdrop = useRef(false);
    const active = notes.find(note => note.id === selection);
    const inFolder = folderKey !== null && (folderKey === othersKey || notes.some(note => noteFolderKey(note.subject) === folderKey));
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
        void educatorRequest<{ notes: EducatorNote[]; catalogue?: NoteCataloguePreferences }>(notesPath, undefined, controller.signal)
            .then(result => {
                if (controller.signal.aborted) return;
                setNotes(result.notes);
                setCatalogue(result.catalogue ?? defaultNoteCatalogue);
            })
            .catch(failure => { if (!controller.signal.aborted) setError(educatorFormError(failure)); })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [reload]);

    function onChange(note: EducatorNote, feedback: string) {
        setNotes(current => [note, ...current.filter(item => item.id !== note.id)]);
        setSelection(note.id);
        toast.success(feedback);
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
            : <NotesCatalogue notes={notes} preferences={catalogue} onPreferences={setCatalogue}
                folderKey={folderKey} onFolder={setFolderKey} onNew={addNote} onRefresh={refresh}
                onEdit={setSelection} />}
        {isEditing && <dialog data-toast-host ref={editorDialog} aria-labelledby="note-editor-title" aria-busy={Boolean(working)}
            className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-none overflow-y-auto overscroll-contain rounded-2xl border-2 border-black bg-white p-0 text-neutral-900 shadow-[5px_5px_0px_#000] backdrop:bg-black/60 sm:max-h-[90dvh] sm:w-[90vw]"
            onCancel={event => {
                event.preventDefault();
                if (!working) closeEditor();
            }}
            onPointerDown={event => { pressedBackdrop.current = event.target === event.currentTarget; }}
            onClick={event => {
                if (pressedBackdrop.current && event.target === event.currentTarget && !working) closeEditor();
                pressedBackdrop.current = false;
            }}>
            <div>
                <header className="sticky top-0 z-10 grid grid-cols-[1fr_auto] items-center gap-2 border-b border-black/15 bg-white px-4 py-3 sm:grid-cols-[1fr_auto_1fr] sm:px-6">
                    <h2 id="note-editor-title" className="text-xl font-black">{active ? "Edit note" : "New note"}</h2>
                    <div className="col-span-2 row-start-2 inline-flex justify-self-start rounded-xl border-2 border-black bg-[#FAF6EE] p-0.5 sm:col-span-1 sm:row-start-auto sm:justify-self-center" role="group" aria-label="Note editor view">
                        {(["Edit details", "Buyer preview"] as const).map((label, index) => <button key={label} type="button"
                            aria-pressed={showPreview === Boolean(index)} disabled={Boolean(working)}
                            onClick={() => { setShowPreview(Boolean(index)); editorDialog.current?.scrollTo({ top: 0 }); }}
                            className={`rounded-lg px-3 py-1.5 text-sm font-bold focus-visible:outline ${showPreview === Boolean(index) ? "bg-[#a2ff86]" : "hover:bg-white"}`}>{label}</button>)}
                    </div>
                    <button type="button" aria-label="Close note editor" disabled={Boolean(working)} onClick={closeEditor}
                        className="col-start-2 row-start-1 grid size-10 shrink-0 place-items-center justify-self-end rounded-xl border-2 border-black bg-white hover:bg-neutral-100 focus-visible:outline focus-visible:outline-offset-2 disabled:opacity-50 sm:col-start-3">
                        <X size={18} aria-hidden="true" />
                    </button>
                </header>
                <div className="space-y-3 p-4 sm:p-6">
                    <NoteEditor key={active ? `${active.id}:${active.revision}` : "new"} note={active ?? null}
                        initialSubject={initialSubject} subjects={buildNoteFolders(notes, defaultNoteCatalogue).map(folder => folder.label)}
                        onChange={onChange} working={working} setWorking={setWorking} showPreview={showPreview}
                        onDiscard={id => {
                            setNotes(current => current.filter(note => note.id !== id));
                            toast.success("Draft discarded.");
                            closeEditor();
                        }} />
                </div>
            </div>
        </dialog>}
    </section>;
}
