import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion, useMotionValue, useReducedMotion } from "framer-motion";
import { ArrowLeft, GripVertical, Layers, RefreshCw } from "lucide-react";
import type {
    EducatorNote,
    EducatorNoteFolder,
    NoteCataloguePreferences,
    NoteFolderSort,
} from "../../../../shared/educatorNotes";
import { noteFolderSorts } from "../../../../shared/educatorNotes";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { NeoSelect } from "../../components/NeoSelect";
import { buildNoteFolders, latestPublishedNotes, moveFolderKey, noteStatusLabels, type NoteFolder } from "./noteCatalogue";
import { CatalogueTile, DocumentArt, FolderArt } from "./NoteCatalogueTiles";
import { NoteFolderActions } from "./NoteFolderActions";
import { NoteFolderSettings, type FolderChange } from "./NoteFolderSettings";
import { catalogueGrid, formatNoteRupees } from "./noteCatalogueHelpers";

const sortLabels: Record<NoteFolderSort, string> = {
    "name-asc": "Name A-Z",
    "name-desc": "Name Z-A",
    newest: "Newest first",
    "most-notes": "Most notes",
    manual: "Custom order",
};

function noteVerificationLine(note: EducatorNote, folderUnlisted: boolean): string {
    const priceLabel = formatNoteRupees(note.pricePaise);
    if (folderUnlisted) return `Unlisted · ${priceLabel}`;
    if (note.status === "published") return `Published · ${priceLabel}`;
    if (note.verificationRejectedAt) return `Verification rejected · ${priceLabel}`;
    if (note.verificationRequestedAt) return `Awaiting Orbix review · ${priceLabel}`;
    if (note.verified) return `Verified by Orbix · ${priceLabel}`;
    return `${noteStatusLabels[note.status]} · ${priceLabel}`;
}

function NoteCard({
    note,
    onEdit,
    folderUnlisted = false,
}: {
    note: EducatorNote;
    onEdit: (noteId: string) => void;
    folderUnlisted?: boolean;
}) {
    return (
        <CatalogueTile
            kind="note"
            art={<DocumentArt format={note.format} subject={note.subject} />}
            title={note.title}
            subtitle={[note.subject, note.course].filter(Boolean).join(" · ") || "Notes"}
            status={noteVerificationLine(note, folderUnlisted)}
            actionLabel={`Edit ${note.title}`}
            onAction={() => onEdit(note.id)}
        />
    );
}

function folderSubline(folder: NoteFolder) {
    const countLabel = folder.notes.length ? `${folder.notes.length} note${folder.notes.length === 1 ? "" : "s"}` : "Empty folder";
    if (folder.pricePaise) {
        return `${countLabel} · Bundle ${formatNoteRupees(folder.pricePaise)}`;
    }
    return countLabel;
}

function folderBundleStatus(folder: NoteFolder): string | undefined {
    if (folder.status === "published") return "Bundle published";
    if (folder.verified) return "Bundle verified";
    if (folder.verificationRequestedAt) return "Bundle awaiting review";
    if (folder.verificationRejectedAt) return "Bundle changes needed";
    if (!folder.listed) return "Unlisted folder";
    return undefined;
}

function FolderCard({ folder, grip, onOpen, onManageFolder }: {
    folder: NoteFolder;
    grip?: ReactNode;
    onOpen: () => void;
    onManageFolder?: ((folder: EducatorNoteFolder) => void) | undefined;
}) {
    return <CatalogueTile kind="folder" art={<FolderArt name={folder.label} />}
        title={folder.label} subtitle={folderSubline(folder)} status={folderBundleStatus(folder)}
        badge={grip} actionLabel={`Open ${folder.label}`} onAction={onOpen}
        artworkAction={onManageFolder && <OrbixButton variant="white" size="icon" shadow="none"
            icon={<Layers size={16} aria-hidden="true" />} aria-label={`Manage ${folder.label}`}
            title="Manage folder" onClick={() => onManageFolder(folder)} />} />;
}

interface FolderDrag {
    pointerId: number;
    folder: NoteFolder;
    rect: DOMRect;
    startX: number;
    startY: number;
    slots: DOMRect[];
    index: number;
    order: string[];
}

function SortableFolders({ folders, disabled, onReorder, onOpen, onManageFolder }: {
    folders: NoteFolder[];
    disabled: boolean;
    onReorder: (order: string[]) => void;
    onOpen: (id: string) => void;
    onManageFolder?: ((folder: EducatorNoteFolder) => void) | undefined;
}) {
    const grid = useRef<HTMLDivElement>(null);
    const drag = useRef<FolderDrag | null>(null);
    const [pickedUp, setPickedUp] = useState<FolderDrag | null>(null);
    const [draft, setDraft] = useState<string[] | null>(null);
    const x = useMotionValue(0);
    const y = useMotionValue(0);
    const reducedMotion = useReducedMotion();
    const keys = folders.map(folder => folder.key);
    const foldersByKey = new Map(folders.map(folder => [folder.key, folder]));

    function pickUp(event: PointerEvent<HTMLButtonElement>, folder: NoteFolder) {
        const element = grid.current;
        if (!element || drag.current || !event.isPrimary || event.button !== 0) return;
        const tile = event.currentTarget.closest("[data-folder-slot]");
        if (!tile) return;
        const slots = [...element.querySelectorAll(":scope > [data-folder-slot]")].map(slot => slot.getBoundingClientRect());
        const bounds = element.getBoundingClientRect();
        const session = {
            pointerId: event.pointerId, folder, rect: tile.getBoundingClientRect(),
            startX: event.clientX, startY: event.clientY, index: keys.indexOf(folder.key), order: keys,
            slots: slots.map(slot => new DOMRect(slot.left - bounds.left, slot.top - bounds.top, slot.width, slot.height)),
        };
        x.set(0);
        y.set(0);
        drag.current = session;
        element.setPointerCapture(event.pointerId);
        setPickedUp(session);
    }

    function move(event: PointerEvent<HTMLDivElement>) {
        const session = drag.current;
        if (!session || event.pointerId !== session.pointerId) return;
        x.set(event.clientX - session.startX);
        y.set(event.clientY - session.startY);
        const bounds = event.currentTarget.getBoundingClientRect();
        const targetX = event.clientX - bounds.left;
        const targetY = event.clientY - bounds.top;
        const index = session.slots.findIndex(slot => targetX >= slot.left && targetX <= slot.right
            && targetY >= slot.top && targetY <= slot.bottom);
        if (index === -1 || index === session.index) return;
        session.index = index;
        setDraft(moveFolderKey(session.order, session.folder.key, index));
    }

    function finish(event: PointerEvent<HTMLDivElement>, save: boolean) {
        const session = drag.current;
        if (!session || event.pointerId !== session.pointerId) return;
        drag.current = null;
        setPickedUp(null);
        setDraft(null);
        const rect = event.currentTarget.getBoundingClientRect();
        if (save && session.index !== session.order.indexOf(session.folder.key)
            && event.clientX >= rect.left && event.clientX <= rect.right
            && event.clientY >= rect.top && event.clientY <= rect.bottom) {
            onReorder(moveFolderKey(session.order, session.folder.key, session.index));
        }
    }

    return <div className={catalogueGrid} ref={grid} onPointerMove={move} onPointerUp={event => finish(event, true)}
        onPointerCancel={event => finish(event, false)}
        onLostPointerCapture={event => { if (event.target === event.currentTarget) finish(event, false); }}>
        {(draft ?? keys).map((key, index) => {
            const folder = foldersByKey.get(key);
            if (!folder) return null;
            return <motion.div key={folder.id} data-folder-slot layout={reducedMotion ? false : "position"}
                transition={{ layout: { type: "spring", stiffness: 420, damping: 40 } }}
                className={`min-w-0 ${pickedUp?.folder.id === folder.id ? "opacity-25" : ""}`}>
                <FolderCard folder={folder} onOpen={() => onOpen(folder.id)} onManageFolder={onManageFolder}
                    grip={folders.length > 1 && <button type="button" disabled={disabled}
                        aria-label={`Reorder ${folder.label}`} title="Drag or use the arrow keys to reorder"
                        className="pointer-events-auto grid size-7 touch-none cursor-grab select-none place-items-center rounded-lg border border-black/30 bg-white text-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 active:cursor-grabbing disabled:cursor-wait disabled:opacity-50"
                        onPointerDown={event => pickUp(event, folder)} onKeyDown={event => {
                            const offset = ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1
                                : ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : 0;
                            if (!offset || pickedUp) return;
                            event.preventDefault();
                            const order = moveFolderKey(keys, key, index + offset);
                            if (order !== keys) onReorder(order);
                        }}>
                        <GripVertical size={15} aria-hidden="true" />
                    </button>} />
            </motion.div>;
        })}
        {pickedUp && createPortal(<motion.div inert aria-hidden="true"
            className="pointer-events-none fixed z-[1000] select-none"
            style={{ left: pickedUp.rect.left, top: pickedUp.rect.top, width: pickedUp.rect.width, height: pickedUp.rect.height, x, y }}>
            <FolderCard folder={pickedUp.folder} onOpen={() => {}} />
        </motion.div>, document.body)}
    </div>;
}

function Section({
    id,
    title,
    action,
    children,
}: {
    id: string;
    title: string;
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="space-y-3" aria-labelledby={id}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id={id} className="text-lg font-semibold tracking-tight text-neutral-950">{title}</h2>
                {action}
            </div>
            {children}
        </section>
    );
}

export function NotesCatalogue({
    notes,
    folderRecords,
    onFolderChange,
    preferences,
    onPreferences,
    savingPreferences = false,
    folderKey,
    onFolder,
    onEdit,
    onNew,
    onRefresh,
    onManageFolder,
}: {
    notes: EducatorNote[];
    folderRecords: EducatorNoteFolder[];
    onFolderChange: (folderId: string, change: FolderChange) => Promise<boolean | void>;
    preferences: NoteCataloguePreferences;
    onPreferences: (next: NoteCataloguePreferences) => void;
    savingPreferences?: boolean;
    folderKey: string | null;
    onFolder: (key: string | null) => void;
    onEdit: (noteId: string) => void;
    onNew: (subject?: string) => void;
    onRefresh: () => void;
    onManageFolder?: (folder: EducatorNoteFolder) => void;
}) {
    const [folderView, setFolderView] = useState<"Notes" | "Settings">("Notes");

    const folders = buildNoteFolders(notes, preferences, folderRecords);
    const listedFolders = folders.filter((item) => item.listed !== false);
    const unlistedFolders = folders.filter((item) => item.listed === false);
    const listedFolderIds = new Set(listedFolders.map((item) => item.id));
    const unlistedNotes = notes.filter(
        (note) =>
            note.status !== "published"
            && listedFolderIds.has(note.folderId)
            && Boolean(note.verified || note.verificationRequestedAt || note.verificationRejectedAt),
    );
    const latestNotes = latestPublishedNotes(notes.filter((note) => listedFolderIds.has(note.folderId)));

    const sortControl = (
        <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-neutral-600">
            <span>Sort folders</span>
            <NeoSelect aria-label="Sort folders" size="sm" className="w-40 normal-case tracking-normal" placement="auto"
                value={preferences.sort}
                disabled={savingPreferences}
                options={noteFolderSorts.map(sort => ({ value: sort, label: sortLabels[sort] }))}
                onChange={value => {
                    const sort = noteFolderSorts.find(option => option === value);
                    if (!sort) return;
                    const ordered = sort === "manual" && preferences.folderOrder.length > 0
                        ? buildNoteFolders(notes, { ...preferences, sort }, folderRecords)
                        : folders;
                    onPreferences({
                        sort,
                        folderOrder: sort === "manual" ? ordered.map(folder => folder.key) : preferences.folderOrder,
                    });
                }}
            />
        </div>
    );

    function folderGrid(group: NoteFolder[]) {
        return <SortableFolders folders={group} disabled={savingPreferences}
            onOpen={id => { setFolderView("Notes"); onFolder(id); }} onManageFolder={onManageFolder}
            onReorder={order => {
                const groupKeys = new Set(order);
                let nextIndex = 0;
                const folderOrder = folders.map(folder => groupKeys.has(folder.key) ? order[nextIndex++]! : folder.key);
                onPreferences({ sort: "manual", folderOrder });
            }} />;
    }

    if (folderKey) {
        const opened = folders.find((item) => item.id === folderKey) ?? folders.find((item) => item.key === folderKey);
        const folderNotes = opened?.notes ?? [];
        const isUnlistedFolder = opened?.listed === false;

        return (
            <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <OrbixButton
                        type="button"
                        variant="white"
                        size="sm"
                        icon={ArrowLeft}
                        onClick={() => {
                            setFolderView("Notes");
                            onFolder(null);
                        }}
                    >
                        Back to folders
                    </OrbixButton>
                    <div className="flex flex-wrap items-center gap-2">
                        {opened && onManageFolder && (
                            <OrbixButton
                                type="button"
                                variant="lime"
                                size="sm"
                                icon={Layers}
                                onClick={() => onManageFolder(opened)}
                            >
                                {opened.status === "published" ? "Publish & pricing" : "Publish folder"}
                            </OrbixButton>
                        )}
                        <div
                            role="tablist"
                            aria-label="Folder view"
                            className="flex items-center gap-1 rounded-xl border-2 border-black bg-[#F7F6F1] p-1"
                        >
                            {(["Notes", "Settings"] as const).map((tab) => (
                                <button
                                    key={tab}
                                    type="button"
                                    role="tab"
                                    aria-selected={folderView === tab}
                                    onClick={() => setFolderView(tab)}
                                    className={`rounded-lg px-3 py-1 text-xs font-black transition ${
                                        folderView === tab ? "border border-black bg-white shadow-[2px_2px_0_#000]" : "text-neutral-600"
                                    }`}
                                >
                                    {tab}
                                </button>
                            ))}
                        </div>
                        <OrbixButton
                            type="button"
                            variant="black"
                            size="sm"
                            onClick={() => onNew(opened?.label)}
                        >
                            + Add note here
                        </OrbixButton>
                    </div>
                </div>

                <div className="rounded-[22px] border-2 border-black bg-white p-5 shadow-[4px_4px_0_#000]">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3.5">
                            <FolderArt
                                name={opened?.label ?? folderKey}
                                open={folderNotes.length > 0}
                                headerOnly
                            />
                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="text-xl font-semibold text-neutral-950">{opened?.label ?? folderKey}</h2>
                                    {isUnlistedFolder && (
                                        <span className="rounded-full border border-black bg-[#FFF5CC] px-2.5 py-0.5 text-[11px] font-black">
                                            Unlisted folder
                                        </span>
                                    )}
                                    {opened?.pricePaise && (
                                        <span className="rounded-full border border-black bg-[#E4FF8F] px-2.5 py-0.5 text-[11px] font-black">
                                            Bundle {formatNoteRupees(opened.pricePaise)}
                                        </span>
                                    )}
                                </div>
                                {opened?.description && (
                                    <p className="mt-1.5 text-sm font-medium text-neutral-700">{opened.description}</p>
                                )}
                            </div>
                        </div>
                        {opened && <NoteFolderActions key={opened.id} folder={opened} listed={opened.listed} trackShares={false} />}
                    </div>
                </div>

                {folderView === "Settings" && opened ? (
                    <NoteFolderSettings key={opened.id} folder={opened} onChange={onFolderChange} />
                ) : folderNotes.length === 0 ? (
                    <div className="rounded-2xl border-2 border-dashed border-black/25 bg-white p-8 text-center">
                        <p className="text-sm font-bold text-neutral-700">No notes in this folder yet.</p>
                        <div className="mt-3 flex justify-center">
                            <OrbixButton
                                type="button"
                                variant="black"
                                size="sm"
                                onClick={() => onNew(opened?.label)}
                            >
                                + Add first note to folder
                            </OrbixButton>
                        </div>
                    </div>
                ) : (
                    <div className={catalogueGrid}>
                        {folderNotes.map((note) => (
                            <NoteCard key={note.id} note={note} onEdit={onEdit} folderUnlisted={isUnlistedFolder} />
                        ))}
                    </div>
                )}
            </div>
        );
    }

    if (notes.length === 0 && folders.length === 0) {
        return (
            <div className="rounded-[22px] border-2 border-black bg-white p-10 text-center shadow-[5px_5px_0_#000]">
                <h2 className="text-xl font-semibold text-neutral-950">Start your Notes Catalog</h2>
                <p className="mx-auto mt-2 max-w-md text-sm font-medium text-neutral-600">
                    Upload individual study notes or group subjects into curated folders to publish and earn on Orbix.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <OrbixButton type="button" variant="black" size="md" onClick={() => onNew()}>
                        + New Note
                    </OrbixButton>
                    <OrbixButton type="button" variant="white" size="md" icon={RefreshCw} onClick={onRefresh}>
                        Refresh
                    </OrbixButton>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-8">
            {latestNotes.length > 0 && (
                <Section id="latest-notes" title="Latest Published">
                    <div className={catalogueGrid}>
                        {latestNotes.map((note) => (
                            <NoteCard key={note.id} note={note} onEdit={onEdit} />
                        ))}
                    </div>
                </Section>
            )}

            {unlistedNotes.length > 0 && (
                <Section id="unlisted-notes" title="Unlisted notes">
                    <div className={catalogueGrid}>
                        {unlistedNotes.map((note) => (
                            <NoteCard key={note.id} note={note} onEdit={onEdit} />
                        ))}
                    </div>
                </Section>
            )}

            {unlistedFolders.length > 0 && (
                <Section
                    id="unlisted-folders"
                    title="Unlisted folders"
                    action={listedFolders.length === 0 ? sortControl : undefined}
                >
                    {folderGrid(unlistedFolders)}
                </Section>
            )}

            {listedFolders.length > 0 && (
                <Section id="note-folder-grid" title="Subject folders" action={sortControl}>
                    {folderGrid(listedFolders)}
                </Section>
            )}
        </div>
    );
}
