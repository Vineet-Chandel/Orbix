import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Layers } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
    notePublicPath,
    noteReaderPath,
    type MarketplaceFolderListing,
    type PublicNote,
    type PublicNoteFolder,
    type PublicNoteListing,
} from "../../../../shared/educatorNotes";
import { apiFetch, buildApiUrl } from "../../api/apiClient";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { useNoteCheckout } from "./NoteCheckout";
import { NoteFolderActions, noteFolderApiPath } from "./NoteFolderActions";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { CatalogueTile, DocumentArt, FolderArt } from "./NoteCatalogueTiles";
import { catalogueGrid, formatNoteRupees } from "./noteCatalogueHelpers";
import { useToast } from "../../context/ToastContext";
import { NoteBuyerView } from "./NoteBuyerView";

const notesApi = "/educators/marketplace/notes";
const navigation = "inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-white px-3 text-sm font-bold hover:bg-[#FFF8DB]";

export default function NotesMarketplacePage() {
    const { noteId, folderId } = useParams();
    return <main className={`min-h-dvh bg-[#FAF6EE] px-3 py-4 text-neutral-900 ${noteId ? "dark:bg-neo-darkBg" : ""} sm:px-7 lg:px-8`}>
        {folderId ? <PublicFolderPage key={folderId} id={folderId} /> : noteId ? <NotePage key={noteId} id={noteId} /> : <MarketplaceIndex />}
    </main>;
}

function NotePage({ id }: { id: string }) {
    const endpoint = `${notesApi}/${encodeURIComponent(id)}`;
    const [note, setNote] = useState<PublicNote | null>(null);
    const [loadError, setLoadError] = useState("");
    const [retry, setRetry] = useState(0);
    const [liking, setLiking] = useState(false);
    const toast = useToast();
    const [signIn, setSignIn] = useState(false);
    const [showLink, setShowLink] = useState(false);
    const checkout = useNoteCheckout({ id, endpoint, pricePaise: note?.pricePaise, onPriceChanged: () => setRetry(value => value + 1) });

    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<PublicNote>(endpoint, { signal: controller.signal })
            .then(data => { if (!controller.signal.aborted) setNote(data); })
            .catch(error => {
                if (!controller.signal.aborted) setLoadError(error.status === 404 ? "This note is unavailable." : "Couldn’t load this note. Try again.");
            });
        return () => controller.abort();
    }, [endpoint, retry]);

    async function toggleLike() {
        if (!note || liking) return;
        setLiking(true);
        setSignIn(false);
        try {
            const reaction = await apiFetch<Pick<PublicNote, "liked" | "likeCount">>(`${endpoint}/like`, {
                method: "POST", headers: { "X-Orbix-Educator": "1" }, body: JSON.stringify({ liked: !note.liked }),
            });
            setNote(current => current ? { ...current, ...reaction } : current);
        } catch (error) {
            const status = (error as { status?: number }).status;
            if (status === 401) setSignIn(true);
            else toast.error(status === 403 ? "Likes are available to Personal accounts." : "Couldn’t save your like. Try again.");
        } finally {
            setLiking(false);
        }
    }

    async function share() {
        if (!note) return;
        const url = new URL(notePublicPath(id), window.location.origin).href;
        setShowLink(false);
        if (navigator.share) {
            try {
                await navigator.share({ title: note.title, url });
                return;
            } catch (error) {
                if (error instanceof DOMException && error.name === "AbortError") return;
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            toast.success("Note link copied.");
        } catch {
            setShowLink(true);
        }
    }

    return <div className="mx-auto max-w-[100rem] space-y-4 dark:text-white">
        <nav aria-label="Notes"><Link to="/notes" className={`${navigation} text-neutral-900`}><ArrowLeft size={16} aria-hidden="true" /> Notes Marketplace</Link></nav>
        {note
            ? <NoteBuyerView note={note} previewPageCount={note.previewPageCount}
                    pageUrl={page => buildApiUrl(`${endpoint}/preview/${page}?v=${note.revision}`)}
                    checkout={checkout}
                    liked={note.liked} likeCount={note.likeCount} liking={liking}
                    onLike={() => void toggleLike()} onShare={() => void share()} feedback={<>
                        {signIn && <p className="text-sm" role="status"><Link className="font-bold underline" to={`/auth/signin?redirect=${encodeURIComponent(notePublicPath(id))}`}>Sign in with a Personal account</Link> to like this note.</p>}
                        {showLink && <label className="block text-sm font-bold">Copy this note link
                            <input readOnly className="mt-2 w-full rounded-lg border-2 border-black bg-white p-2 font-normal text-neutral-900"
                                value={new URL(notePublicPath(id), window.location.origin).href} onFocus={event => event.currentTarget.select()} />
                        </label>}
                    </>} />
            : loadError
                ? <div className="space-y-2"><p role="alert">{loadError}</p>
                    {checkout.purchased && <Link to={noteReaderPath(id)} className="block font-black underline">Continue reading</Link>}
                    {checkout.onRecover && <button type="button" className="block min-h-11 font-bold underline" onClick={checkout.onRecover}>{checkout.recoverLabel}</button>}
                    <button className={navigation} type="button" onClick={() => { setLoadError(""); setRetry(value => value + 1); }}>Try again</button>
                </div>
                : <div role="status" className="grid gap-5 lg:grid-cols-[minmax(0,56fr)_minmax(0,44fr)]">
                    <span className="sr-only">Loading note</span>
                    <div className="h-[clamp(16rem,55dvh,38rem)] rounded-2xl border border-black/15 bg-white/60 motion-safe:animate-pulse dark:bg-neo-darkCard" />
                    <div className="space-y-4 rounded-2xl border border-black/15 bg-white p-5 dark:bg-neo-darkCard">
                        <div className="h-5 w-1/3 rounded bg-neutral-200 dark:bg-neutral-700" />
                        <div className="h-9 w-4/5 rounded bg-neutral-200 dark:bg-neutral-700" />
                        <div className="h-9 w-2/5 rounded bg-neutral-200 dark:bg-neutral-700" />
                        <div className="h-12 rounded-xl bg-neutral-200 dark:bg-neutral-700" />
                    </div>
                </div>}
    </div>;
}

function PublicFolderPage({ id }: { id: string }) {
    const [folder, setFolder] = useState<PublicNoteFolder | null>(null);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    const checkout = useNoteCheckout({
        id,
        endpoint: noteFolderApiPath(id),
        pricePaise: folder?.pricePaise ?? undefined,
        onPriceChanged: () => setRetry(attempt => attempt + 1),
    });

    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<PublicNoteFolder>(noteFolderApiPath(id), { signal: controller.signal })
            .then(result => { if (!controller.signal.aborted) setFolder(result); })
            .catch(failure => {
                if (!controller.signal.aborted) {
                    setError(failure.status === 404 ? "This notes folder is unavailable." : "Could not load the folder.");
                }
            });
        return () => controller.abort();
    }, [id, retry]);

    const ownedIds = folder
        ? new Set(checkout.purchased ? folder.notes.map(note => note.id) : folder.ownedNoteIds)
        : new Set<string>();
    const ownsAll = Boolean(folder && folder.notes.length > 0 && ownedIds.size >= folder.notes.length);

    return <section className="mx-auto max-w-screen-xl space-y-5">
        <nav aria-label="Notes" className="flex flex-wrap items-center justify-between gap-3">
            <Link to="/notes" className={navigation}><ArrowLeft size={16} aria-hidden="true" /> Notes Marketplace</Link>
            <Link to="/my-notes" className={navigation}>My Notes Library</Link>
        </nav>
        {folder ? <>
            <header className="rounded-2xl border-2 border-black bg-white p-5 shadow-[4px_4px_0_#000] space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-black bg-[#F3F1FB] px-2.5 py-0.5 text-xs font-black">
                                <Layers size={13} aria-hidden="true" /> Subject Folder
                            </span>
                            {folder.creatorPublicId && (
                                <Link to={`/educators/${folder.creatorPublicId}`} className="text-xs font-black underline underline-offset-4">
                                    Creator profile
                                </Link>
                            )}
                        </div>
                        <h1 className="break-words text-3xl font-black">{folder.name}</h1>
                        <p className="text-sm font-bold text-neutral-700">By {folder.creatorName}</p>
                        {folder.description && <p className="max-w-2xl whitespace-pre-wrap break-words text-sm">{folder.description}</p>}
                    </div>

                    {folder.bundleAvailable && folder.pricePaise !== null && (
                        <div className="min-w-[240px] rounded-2xl border-2 border-black bg-[#FCFBF7] p-4 shadow-[3px_3px_0_#000]">
                            <p className="text-[11px] font-black uppercase tracking-wider text-neutral-600">Full Folder Bundle</p>
                            <p className="mt-1 text-2xl font-black text-neutral-950">{formatNoteRupees(folder.pricePaise)}</p>
                            <p className="text-xs font-medium text-neutral-600">
                                Includes all {folder.notes.length} note{folder.notes.length === 1 ? "" : "s"} in this folder
                            </p>
                            <div className="mt-3 space-y-2">
                                {checkout.purchased ? (
                                    <div className="space-y-2">
                                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-black bg-[#a2ff86] px-3 py-1.5 text-xs font-black">
                                            <CheckCircle2 size={14} aria-hidden="true" /> Owned via folder bundle
                                        </span>
                                        <div>
                                            <Link to="/my-notes" className={navigation}>Open in My Notes</Link>
                                        </div>
                                    </div>
                                ) : ownsAll ? (
                                    <div className="space-y-2">
                                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-black bg-[#a2ff86] px-3 py-1.5 text-xs font-black">
                                            <CheckCircle2 size={14} aria-hidden="true" /> You already own all notes
                                        </span>
                                        <div>
                                            <Link to="/my-notes" className={navigation}>Open in My Notes</Link>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        {ownedIds.size > 0 && (
                                            <p className="text-[11px] font-semibold text-neutral-700">
                                                You own {ownedIds.size} of {folder.notes.length} notes individually. Buying this folder unlocks the remaining notes and groups everything together.
                                            </p>
                                        )}
                                        <OrbixButton
                                            type="button"
                                            variant="black"
                                            size="md"
                                            fullWidth
                                            loading={Boolean(checkout.busy)}
                                            disabled={Boolean(checkout.disabled) || !checkout.ready}
                                            onClick={checkout.onPurchase}
                                        >
                                            {checkout.label}
                                        </OrbixButton>
                                        {checkout.notice && (
                                            <p className="text-[11px] font-bold text-neutral-700">{checkout.notice}</p>
                                        )}
                                        {checkout.onRecover && (
                                            <OrbixButton type="button" variant="white" size="sm" onClick={checkout.onRecover}>
                                                {checkout.recoverLabel ?? "Verify payment"}
                                            </OrbixButton>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                </div>
                <NoteFolderActions folder={folder} initialLiked={folder.liked} />
            </header>
            {folder.notes.length > 0 ? <MarketplaceNoteCards notes={folder.notes} ownedIds={ownedIds} /> : <p className="text-sm">This folder has no published notes yet.</p>}
        </> : error ? <div className="space-y-2"><p role="alert">{error}</p>
            <button type="button" className={navigation} onClick={() => { setError(""); setRetry(attempt => attempt + 1); }}>Try again</button>
        </div> : <div className="flex min-h-48"><WorkspacePanelLoader label="Loading folder…" /></div>}
    </section>;
}

function MarketplaceIndex() {
    const [params] = useSearchParams();
    const requested = params.get("page") ?? "";
    const page = /^\d{1,4}$/.test(requested) ? Math.min(1000, Math.max(1, Number(requested))) : 1;
    return <section className="mx-auto max-w-screen-xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl font-black">Notes Marketplace</h1>
            <Link to="/my-notes" className={navigation}>My Notes Library</Link>
        </div>
        <MarketplaceListings key={page} page={page} />
    </section>;
}

function MarketplaceListings({ page }: { page: number }) {
    const [result, setResult] = useState<{ notes: PublicNoteListing[]; hasMore: boolean; folders: MarketplaceFolderListing[] } | null>(null);
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        void Promise.all([
            apiFetch<{ notes: PublicNoteListing[]; hasMore: boolean }>(notesApi, { params: { page }, signal: controller.signal }),
            page === 1
                ? apiFetch<{ folders: MarketplaceFolderListing[] }>("/educators/marketplace/folders", { signal: controller.signal }).catch(() => ({ folders: [] as MarketplaceFolderListing[] }))
                : Promise.resolve({ folders: [] as MarketplaceFolderListing[] }),
        ])
            .then(([notesData, folderData]) => {
                if (!controller.signal.aborted) {
                    setResult({ notes: notesData.notes, hasMore: notesData.hasMore, folders: folderData.folders ?? [] });
                }
            })
            .catch(() => { if (!controller.signal.aborted) setError(true); });
        return () => controller.abort();
    }, [page, retry]);

    if (error) return <div className="space-y-2" role="alert"><p>Couldn’t load the marketplace. Try again.</p>
        <button type="button" className={navigation} onClick={() => { setError(false); setRetry(value => value + 1); }}>Try again</button>
    </div>;
    if (!result) return <div className="flex min-h-48"><WorkspacePanelLoader label="Loading notes…" /></div>;

    return <div className="space-y-8">
        {result.folders.length > 0 && (
            <section className="space-y-3" aria-label="Published folder bundles">
                <h2 className="text-xl font-black">Subject Folder Bundles</h2>
                <div className={catalogueGrid}>
                    {result.folders.map(folder => (
                        <CatalogueTile
                            key={folder.id}
                            kind="folder"
                            art={<FolderArt name={folder.name} />}
                            title={folder.name}
                            subtitle={`${folder.noteCount} note${folder.noteCount === 1 ? "" : "s"} · ${folder.creatorName}`}
                            status={`Bundle ${formatNoteRupees(folder.pricePaise)}`}
                            actionLabel={`Open bundle ${folder.name}`}
                            to={`/notes/folders/${folder.id}`}
                        />
                    ))}
                </div>
            </section>
        )}
        <section className="space-y-3" aria-label="Published individual notes">
            {result.folders.length > 0 && <h2 className="text-xl font-black">Individual Notes</h2>}
            {result.notes.length > 0 ? <MarketplaceNoteCards notes={result.notes} /> : <p className="text-sm">There are no published notes on this page.</p>}
        </section>
        {(page > 1 || (result.hasMore && page < 1000)) && <nav className="flex flex-wrap gap-3" aria-label="Marketplace pages">
            {page > 1 && <Link to={page === 2 ? "/notes" : `/notes?page=${page - 1}`} className={navigation}><ArrowLeft size={16} aria-hidden="true" /> Previous</Link>}
            {result.hasMore && page < 1000 && <Link to={`/notes?page=${page + 1}`} className={navigation}>Next <ArrowRight size={16} aria-hidden="true" /></Link>}
        </nav>}
    </div>;
}

function MarketplaceNoteCards({ notes, ownedIds }: { notes: PublicNoteListing[]; ownedIds?: Set<string> }) {
    return <div className={catalogueGrid}>
        {notes.map(note => {
            const isOwned = Boolean(ownedIds?.has(note.id));
            const status = isOwned ? "Owned · Read now" : formatNoteRupees(note.pricePaise);
            return <CatalogueTile key={note.id} art={<DocumentArt format={null} subject={note.subject} />}
                title={note.title} subtitle={[note.subject, note.course, `By ${note.creatorName}`].filter(Boolean).join(" · ")}
                status={note.previewPageCount > 0 ? `${status} · ${note.previewPageCount}-page preview` : status}
                actionLabel={`${isOwned ? "Read" : "Open"} ${note.title}`}
                to={isOwned ? noteReaderPath(note.id) : notePublicPath(note.id)} />;
        })}
    </div>;
}
