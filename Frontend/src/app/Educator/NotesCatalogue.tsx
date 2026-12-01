import { ToastFeedback } from "../../context/ToastContext";
import { useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { NeoSelect } from "../../components/NeoSelect";
import { cardClass, linkClass } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { educatorFormError, educatorRequest } from "../../api/educatorApi";
import { noteFolderKey } from "../../../../shared/educatorNotes";
import type { EducatorNote, EducatorNoteFolder, NoteCataloguePreferences, NoteFolderSort, NoteFormat } from "../../../../shared/educatorNotes";
import { buildNoteFolders, latestPublishedNotes, noteStatusLabels } from "./noteCatalogue";

import { NoteFolderActions } from "./NoteFolderActions";
import { NoteFolderSettings, type FolderChange } from "./NoteFolderSettings";

const price = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const buttonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border-2 border-black px-3 py-1.5 text-sm font-bold focus-visible:outline focus-visible:outline-offset-4 disabled:opacity-50";
const catalogueGrid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5";
const tileFeedback = "cursor-pointer active:translate-x-px active:translate-y-px active:shadow-[1px_1px_0px_#000] focus-visible:outline focus-visible:outline-offset-4 motion-safe:transition-[transform,box-shadow,background-color] motion-safe:duration-150";
const folderColors = ["#FFE18A", "#C8BAFF", "#AFF1C0", "#B3E1FF", "#FFC6DF", "#FFD2AD"];
const sortOptions: { value: NoteFolderSort; label: string }[] = [
    { value: "name-asc", label: "Name A–Z" },
    { value: "name-desc", label: "Name Z–A" },
    { value: "newest", label: "Newest publication" },
    { value: "most-notes", label: "Most notes" },
    { value: "manual", label: "Manual order" },
];

const folderSheets = [
    { color: "#FFD985", x: -24, y: -32, rotate: -15 },
    { color: "#D4BFFF", x: 24, y: -33, rotate: 15 },
    { color: "#FFFCF8", x: 0, y: -44, rotate: 0 },
];

function folderColor(key: string) {
    return folderColors[(key.codePointAt(0) ?? 0) % folderColors.length] ?? folderColors[0];
}

function FolderArt({ color, open }: { color: string; open?: boolean }) {
    return <svg viewBox="0 -17 164 115" fill="none" className="note-folder-art mx-auto h-full w-full max-w-40" data-open={open || undefined} aria-hidden="true">
        <g transform="translate(82 0) scale(0.88 1) translate(-82 0)">
            <path d="M13 85V20a8 8 0 0 1 8-8h37l14 12h70a8 8 0 0 1 8 8v53a8 8 0 0 1-8 8H21a8 8 0 0 1-8-8Z" fill="#151515" />
            <path d="M9 81V17a8 8 0 0 1 8-8h37l14 12h72a7 7 0 0 1 7 7v53a8 8 0 0 1-8 8H17a8 8 0 0 1-8-8Z" fill={color} stroke="#151515" strokeWidth="2.6" />
            <path d="M17 25h122a5 5 0 0 1 5 5v30H12V30a5 5 0 0 1 5-5Z" fill="#151515" fillOpacity=".13" />
            {folderSheets.map(({ color: paperColor, x, y, rotate }) => <g key={paperColor} className="note-folder-sheet" style={{
                "--note-sheet-x": `${x}px`,
                "--note-sheet-y": `${y}px`,
                "--note-sheet-angle": `${rotate}deg`,
            } as CSSProperties}>
                <rect x="52" y="41" width="58" height="43" rx="5" fill={paperColor} stroke="#151515" strokeWidth="2.6" />
                <path d="M61 50h27m-27 7h36m-36 7h28" stroke="#151515" strokeOpacity=".35" strokeWidth="2.4" strokeLinecap="round" />
            </g>)}
            <g className="note-folder-front">
                <path d="M9 81 L9 32 Q9 24 17 24 L139 24 Q147 24 147 32 L147 81 Q147 89 139 89 L17 89 Q9 89 9 81Z" fill={color} stroke="#151515" strokeWidth="2.6" />
                <path d="M24 38h49" stroke="white" strokeOpacity=".7" strokeWidth="3.2" strokeLinecap="round" />
            </g>
        </g>
    </svg>;
}

function DocumentArt({ color }: { color: string }) {
    return <svg viewBox="0 -17 164 115" fill="none" className="mx-auto h-full w-full max-w-40" aria-hidden="true">
        <g transform="translate(12 -23) scale(4)" stroke="#151515" strokeWidth="0.72" strokeLinejoin="round">
            <g className="note-card-back-page">
                <rect x="11.8" y="8.8" width="15" height="21" rx="2" fill="#151515" />
                <rect x="11" y="8" width="15" height="21" rx="2" fill={color} />
            </g>
            <g className="note-card-front-page">
                <path d="M12 7.5h8l5 5v14a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2v-17a2 2 0 0 1 2-2Z" fill="#FFFCF8" />
                <path d="M20 7.5v5h5" fill={color} />
                <path d="M14 17h7m-7 4h7m-7 4h5" strokeLinecap="round" />
            </g>
        </g>
    </svg>;
}

function CatalogueTile({ kind, title, details, color, label, format, onClick }: {
    kind: "folder" | "file";
    title: string;
    details: ReactNode;
    color: string;
    label: string;
    format?: NoteFormat | null;
    onClick: () => void;
}) {
    const formatId = useId();
    return <li className="min-w-0">
        <button type="button" onClick={onClick} aria-label={label} aria-describedby={format ? formatId : undefined}
            className={`${tileFeedback} ${kind === "folder" ? "note-folder-tile" : "note-catalogue-card"} group relative flex h-full w-full min-w-0 flex-col gap-2 rounded-2xl border-2 border-black bg-white p-2 text-left shadow-[3px_3px_0px_#000] sm:p-2.5`}>
            {format && <span id={formatId}
                className={`absolute -top-0.5 right-3 z-10 inline-flex items-center gap-1.5 rounded-b-lg border-2 border-black px-2 py-[3px] text-xs font-black leading-none ${format === "pdf" ? "bg-rose-100 text-rose-900" : "bg-blue-100 text-blue-900"}`}>
                <svg viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" aria-hidden="true">
                    {format === "pdf"
                        ? <path d="M3 12.5c-1.7.1.6-2.7 5.2-3.8 3.1-.8 5.8-.3 5.2.9-.5 1.1-3.4-.2-5-2.4C6.7 5 6.2 2.4 7.4 2.5c1.2.2.9 3.6-.8 6.5-1.3 2.3-2.7 3.5-3.6 3.5Z"
                            stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                        : <><rect x="1" y="1" width="14" height="14" rx="2.5" fill="currentColor" />
                            <path d="m3.5 5 1.4 6 3.1-4.5 3.1 4.5 1.4-6" stroke="white" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></>}
                </svg>
                {format.toUpperCase()}
            </span>}
            <span className="block h-24 w-full overflow-hidden rounded-xl pt-1 sm:h-28" style={{ backgroundColor: `${color}40` }}>
                {kind === "folder" ? <FolderArt color={color} /> : <DocumentArt color={color} />}
            </span>
            <span className="flex flex-1 items-center justify-between gap-2 px-1 pb-1">
                <span className="min-w-0">
                    <span className="block break-words text-sm font-black leading-tight sm:text-base">{title}</span>
                    <span className="mt-1 block break-words text-xs font-semibold text-neutral-700">{details}</span>
                </span>
                <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-black bg-white group-hover:bg-[#FAF6EE] group-focus-visible:bg-[#FAF6EE] group-active:bg-[#FAF6EE] sm:size-8" aria-hidden="true">
                    <ArrowRight size={16} className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 motion-safe:group-focus-visible:translate-x-0.5 motion-safe:group-active:translate-x-0.5" />
                </span>
            </span>
        </button>
    </li>;
}

function NoteCard({ note, showSubject, reviewStatus, onEdit }: {
    note: EducatorNote;
    showSubject?: boolean;
    reviewStatus?: string;
    onEdit: (id: string) => void;
}) {
    return <CatalogueTile
        kind="file"
        format={note.format}
        title={note.title}
        color={folderColor(noteFolderKey(note.subject))}
        label={`Edit ${note.title}`}
        onClick={() => onEdit(note.id)}
        details={<>
            {showSubject ? note.subject : noteStatusLabels[note.status]} · {price.format(note.pricePaise / 100)}
            {reviewStatus && <span className="mt-1 block text-black">{reviewStatus}</span>}
        </>}
    />;
}

export function NotesCatalogue({ notes, folderRecords, onFolderChange, preferences, onPreferences, folderKey, onFolder, onEdit, onNew, onRefresh }: {
    notes: EducatorNote[];
    folderRecords: EducatorNoteFolder[];
    onFolderChange: (id: string, change: FolderChange) => Promise<void>;
    preferences: NoteCataloguePreferences;
    onPreferences: (value: NoteCataloguePreferences) => void;
    folderKey: string | null;
    onFolder: (key: string | null) => void;
    onEdit: (id: string) => void;
    onNew: (subject: string) => void;
    onRefresh: () => void;
}) {
    const [manualOrder, setManualOrder] = useState<string[] | null>(null);
    const [saving, setSaving] = useState(false);
    const [folderView, setFolderView] = useState<"Files" | "Settings">("Files");
    const [error, setError] = useState("");
    const folderTitle = useRef<HTMLHeadingElement>(null);
    const folderGrid = useRef<HTMLHeadingElement>(null);
    const folders = buildNoteFolders(notes, manualOrder ? { sort: "manual", folderOrder: manualOrder } : preferences, folderRecords);
    const active = folders.find(folder => folder.id === folderKey);
    const listedIds = new Set(folderRecords.filter(folder => folder.listed).map(folder => folder.id));
    const latest = latestPublishedNotes(notes.filter(note => listedIds.has(note.folderId)));
    const unlisted = notes.filter(note => note.status === "unlisted" && (note.verified || note.verificationRequestedAt || note.verificationRejectedAt));

    async function saveSort(sort: NoteFolderSort, folderOrder?: string[]) {
        if (saving) return;
        setSaving(true);
        setError("");
        try {
            const result = await educatorRequest<{ catalogue: NoteCataloguePreferences }>("/workspace/notes/catalogue", { sort, folderOrder });
            onPreferences(result.catalogue);
            setManualOrder(null);
        } catch (failure) {
            setError(educatorFormError(failure));
        } finally {
            setSaving(false);
        }
    }

    function startManual() {
        setError("");
        const ordered = preferences.folderOrder.length
            ? buildNoteFolders(notes, { ...preferences, sort: "manual" }, folderRecords) : folders;
        setManualOrder(ordered.map(folder => folder.key));
    }

    function move(index: number, offset: -1 | 1) {
        const order = folders.map(folder => folder.key);
        const next = index + offset;
        const folder = order[index];
        const neighbor = order[next];
        if (folder === undefined || neighbor === undefined) return;
        order[index] = neighbor;
        order[next] = folder;
        setManualOrder(order);
    }

    function openFolder(key: string | null) {
        setFolderView("Files");
        onFolder(key);
        requestAnimationFrame(() => (key ? folderTitle : folderGrid).current?.focus());
    }

    if (active) return <section className="space-y-4" aria-labelledby="note-folder-title">
        <header className={`${cardClass} flex flex-wrap items-end justify-between gap-3`}>
            <div className="min-w-0 space-y-2">
                <button type="button" className={`${linkClass} inline-flex items-center gap-1.5 text-sm`} onClick={() => openFolder(null)}>
                    <ArrowLeft size={15} aria-hidden="true" /> All folders
                </button>
                <div className="flex items-center gap-2">
                    <div className="h-16 w-24 shrink-0 rounded-xl sm:h-20 sm:w-28" style={{ backgroundColor: `${folderColor(active.key)}40` }}>
                        <FolderArt color={folderColor(active.key)} open />
                    </div>
                    <div className="min-w-0">
                        <h2 id="note-folder-title" ref={folderTitle} tabIndex={-1} className="break-words text-xl font-black">{active.label}</h2>
                        <p className="text-sm text-neutral-600">
                            {active.notes.length} {active.notes.length === 1 ? "note" : "notes"}
                            {!active.listed && " · Unlisted folder"}
                        </p>
                    </div>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-4">
                <NoteFolderActions key={active.id} folder={active} listed={active.listed} trackShares={false} />
                {folderView === "Files" && <button type="button" className={`${buttonClass} bg-[#a2ff86]`} onClick={() => onNew(active.label)}>Add note to folder</button>}
            </div>
        </header>
        <div role="group" aria-label="Folder view" className="inline-flex gap-1 rounded-xl border-2 border-black bg-[#FAF6EE] p-1">
            {(["Files", "Settings"] as const).map(view => <button key={view} type="button" aria-pressed={folderView === view}
                onClick={() => setFolderView(view)}
                className={`min-h-9 rounded-lg px-4 text-sm font-bold focus-visible:outline ${folderView === view ? "bg-[#a2ff86]" : "hover:bg-white"}`}>{view}</button>)}
        </div>
        {folderView === "Settings" ? <NoteFolderSettings key={active.id} folder={active} onChange={onFolderChange} />
            : active.notes.length ? <ul className={catalogueGrid}>
            {active.notes.map(note => <NoteCard key={note.id} note={note} onEdit={onEdit} />)}
        </ul> : <p className={`${cardClass} text-sm`}>This folder is empty.</p>}
    </section>;

    return <>
        {latest.length > 0 && <section className="space-y-3" aria-labelledby="latest-published-notes">
            <h2 id="latest-published-notes" className="text-lg font-black">Latest Published</h2>
            <ul className={catalogueGrid}>
                {latest.map(note => <NoteCard key={note.id} note={note} onEdit={onEdit} showSubject />)}
            </ul>
        </section>}
        {unlisted.length > 0 && <section className="space-y-3" aria-labelledby="unlisted-notes">
            <h2 id="unlisted-notes" className="text-lg font-black">Unlisted notes</h2>
            <ul className={catalogueGrid}>
                {unlisted.map(note => <NoteCard key={note.id} note={note} onEdit={onEdit} showSubject
                    reviewStatus={note.verified ? "Verified by Orbix" : note.verificationRejectedAt ? "Verification rejected" : "Awaiting Orbix review"} />)}
            </ul>
        </section>}
        <section className="space-y-3" aria-labelledby="note-folder-grid">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <h2 id="note-folder-grid" ref={folderGrid} tabIndex={-1} className="text-lg font-black">Subject folders</h2>
                <div className="flex flex-wrap items-end gap-2">
                    <NeoSelect label="Sort folders" value={manualOrder ? "manual" : preferences.sort} options={sortOptions}
                        disabled={saving || manualOrder !== null}
                        onChange={value => {
                            const option = sortOptions.find(option => option.value === value);
                            if (option?.value === "manual") startManual();
                            else if (option && option.value !== preferences.sort) void saveSort(option.value);
                        }} />
                    {preferences.sort === "manual" && !manualOrder && <button type="button" disabled={saving}
                        className={`${buttonClass} bg-white`} onClick={startManual}>Reorder folders</button>}
                </div>
            </div>
            {error && <div className="space-y-1"><ToastFeedback message={error} />
                <button type="button" className={`${linkClass} text-sm`} onClick={onRefresh}>Refresh catalogue</button>
            </div>}
            {manualOrder ? <>
                <ol className="space-y-2">
                    {folders.map((folder, index) => <li key={folder.key} className="flex items-center justify-between gap-3 rounded-xl border-2 border-black bg-white px-3 py-2">
                        <span className="min-w-0 break-words text-sm font-bold">{index + 1}. {folder.label}</span>
                        <span className="flex shrink-0 gap-2">
                            <button type="button" aria-label={`Move ${folder.label} up`} disabled={saving || index === 0}
                                className={buttonClass} onClick={() => move(index, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
                            <button type="button" aria-label={`Move ${folder.label} down`} disabled={saving || index === folders.length - 1}
                                className={buttonClass} onClick={() => move(index, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
                        </span>
                    </li>)}
                </ol>
                <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={saving} className={`${buttonClass} bg-[#a2ff86]`}
                        onClick={() => void saveSort("manual", folders.map(folder => folder.key))}>Save order</button>
                    <button type="button" disabled={saving} className={`${buttonClass} bg-white`}
                        onClick={() => { setManualOrder(null); setError(""); }}>Cancel</button>
                </div>
            </> : <ul className={catalogueGrid}>
                {folders.map(folder => {
                    const count = folder.notes.length;
                    const noteCount = `${count} ${count === 1 ? "note" : "notes"}`;
                    return <CatalogueTile
                        key={folder.id}
                        kind="folder"
                        title={folder.label}
                        color={folderColor(folder.key)}
                        label={`Open ${folder.label} folder, ${noteCount}`}
                        onClick={() => openFolder(folder.id)}
                        details={count === 0 ? "Empty folder" : noteCount}
                    />;
                })}
            </ul>}
        </section>
    </>;
}
