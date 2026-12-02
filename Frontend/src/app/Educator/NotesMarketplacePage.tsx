import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, FileText, Layers, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
    collectionSavings,
    notePublicPath,
    noteFolderPublicPath,
    noteReaderPath,
    type MarketplaceCreatorStorefront,
    type PublicNote,
    type PublicNoteFolder,
} from "../../../../shared/educatorNotes";
import { apiFetch, buildApiUrl } from "../../api/apiClient";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { useNoteCheckout } from "./NoteCheckout";
import { NoteFolderActions, noteFolderApiPath } from "./NoteFolderActions";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { useToast } from "../../context/ToastContext";
import { useAppSelector } from "../../store";
import { useMarketplaceLikeMutation } from "./marketplaceQueries";
import { MarketplacePurchaseAction, NoteBuyerView } from "./NoteBuyerView";
import { MarketplaceCatalogueContent } from "./MarketplaceDiscovery";
import { CollectionCover, IncludedNotes, MarketplaceEmpty, MarketplaceFolderCards, MarketplaceNoteCards } from "./MarketplaceProducts";
import { marketplaceFocus, marketplacePrice } from "./noteCatalogueHelpers";
import { useProductNavigationState } from "./marketplaceNavigation";
import {
    CreatorStorefrontBanner,
    MarketplaceFilterToolbar,
} from "./MarketplaceCreatorsSection";
import {
    NotesWorkspaceFrame,
    NotesWorkspaceHeader,
    type MarketplaceViewerMode,
} from "./NotesWorkspaceFrame";

const notesApi = "/educators/marketplace/notes";
const navigation =
    "inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-white px-3 text-sm font-bold shadow-[2px_2px_0_#000] hover:bg-[#FFF8DB]";

type CreatorStorefrontFilter = "all" | "folders" | "notes";

export default function NotesMarketplacePage({
    viewerMode = "personal",
}: {
    viewerMode?: MarketplaceViewerMode;
}) {
    const { noteId, folderId } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();
    const creatorId = searchParams.get("creator");
    const requested = searchParams.get("page") ?? "";
    const page = /^\d{1,4}$/.test(requested) ? Math.min(1000, Math.max(1, Number(requested))) : 1;
    const backHref = viewerMode === "personal" ? "/my-notes" : "/notes";

    return (
        <NotesWorkspaceFrame ariaLabel="Orbix Notes Marketplace">
            <NotesWorkspaceHeader
                activeTab="marketplace"
                viewerMode={viewerMode}
                backHref={folderId || noteId || creatorId ? backHref : undefined}
                backLabel={folderId || noteId || creatorId ? "Marketplace" : undefined}
            />
            {folderId ? (
                <PublicFolderPage key={folderId} id={folderId} personal={viewerMode === "personal"} />
            ) : noteId ? (
                <NotePage key={noteId} id={noteId} personal={viewerMode === "personal"} />
            ) : creatorId ? (
                <CreatorMarketplaceStorefront key={creatorId} publicId={creatorId} basePath="/notes" />
            ) : (
                <MarketplaceCatalogueContent
                    page={page}
                    onPageChange={(nextPage) => {
                        const next = new URLSearchParams(searchParams);
                        if (nextPage <= 1) next.delete("page");
                        else next.set("page", String(nextPage));
                        setSearchParams(next);
                    }}
                />
            )}
        </NotesWorkspaceFrame>
    );
}

function NotePage({ id, personal }: { id: string; personal: boolean }) {
    const state = useProductNavigationState();
    const endpoint = `${notesApi}/${encodeURIComponent(id)}`;
    const [note, setNote] = useState<PublicNote | null>(null);
    const [loadError, setLoadError] = useState("");
    const [retry, setRetry] = useState(0);
    const [likeNote, reactionState] = useMarketplaceLikeMutation();
    const viewer = useAppSelector(state => state.user.user?.id);
    const toast = useToast();
    const [signIn, setSignIn] = useState(false);
    const [showLink, setShowLink] = useState(false);
    const checkout = useNoteCheckout({
        id,
        endpoint,
        pricePaise: note?.pricePaise,
        onPriceChanged: () => setRetry((value) => value + 1),
    });

    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<PublicNote>(endpoint, { signal: controller.signal })
            .then((data) => {
                if (!controller.signal.aborted) setNote(data);
            })
            .catch((error) => {
                if (!controller.signal.aborted) {
                    setLoadError(error.status === 404 ? "This note is unavailable." : "Couldn’t load this note. Try again.");
                }
            });
        return () => controller.abort();
    }, [endpoint, retry]);

    async function toggleLike() {
        if (!note || !viewer || reactionState.isLoading) return;
        setSignIn(false);
        try {
            const reaction = await likeNote({ id, liked: !note.liked, viewer }).unwrap();
            setNote((current) => (current ? { ...current, ...reaction } : current));
        } catch (error) {
            const status = (error as { status?: number }).status;
            if (status === 401) setSignIn(true);
            else toast.error(status === 403 ? "Likes are available to Personal accounts." : "Couldn’t save your like. Try again.");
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

    return (
        <div className="space-y-5 rounded-2xl border border-black/10 bg-white p-3 dark:border-white/15 dark:bg-neo-darkCard dark:text-white sm:p-6 xl:p-8">
            {note ? (
                <NoteBuyerView
                    note={note}
                    marketplace={personal}
                    previewPageCount={note.previewPageCount}
                    pageUrl={(page) => buildApiUrl(`${endpoint}/preview/${page}?v=${note.revision}`)}
                    checkout={checkout}
                    liked={note.liked}
                    likeCount={note.likeCount}
                    liking={reactionState.isLoading}
                    onLike={personal && viewer ? () => void toggleLike() : undefined}
                    onShare={() => void share()}
                    feedback={
                        <>
                            {signIn && (
                                <p className="text-sm" role="status">
                                    <Link
                                        className="font-bold underline"
                                        to={`/auth/signin?tab=personal&redirect=${encodeURIComponent(notePublicPath(id))}`}
                                    >
                                        Sign in with a Personal account
                                    </Link>{" "}
                                    to like this note.
                                </p>
                            )}
                            {showLink && (
                                <label className="block text-sm font-bold">
                                    Copy this note link
                                    <input
                                        readOnly
                                        className="mt-2 w-full rounded-lg border-2 border-black bg-white p-2 font-normal text-neutral-900"
                                        value={new URL(notePublicPath(id), window.location.origin).href}
                                        onFocus={(event) => event.currentTarget.select()}
                                    />
                                </label>
                            )}
                        </>
                    }
                />
            ) : loadError ? (
                <div className="space-y-3">
                    <p role="alert" className="text-sm font-bold text-[#B41439]">
                        {loadError}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                        {checkout.purchased && (
                            <Link to={noteReaderPath(id)} className={navigation}>
                                Continue reading
                            </Link>
                        )}
                        {checkout.onRecover && (
                            <OrbixButton type="button" variant="white" size="sm" onClick={checkout.onRecover}>
                                {checkout.recoverLabel ?? "Try again"}
                            </OrbixButton>
                        )}
                        <OrbixButton
                            type="button"
                            variant="white"
                            size="sm"
                            icon={RefreshCw}
                            onClick={() => {
                                setLoadError("");
                                setRetry((value) => value + 1);
                            }}
                        >
                            Try again
                        </OrbixButton>
                    </div>
                </div>
            ) : (
                <div role="status" className="grid gap-5 lg:grid-cols-[minmax(0,56fr)_minmax(0,44fr)]">
                    <span className="sr-only">Loading note</span>
                    <div className="h-[clamp(16rem,55dvh,38rem)] rounded-2xl border border-black/15 bg-[#FAF6EE] motion-safe:animate-pulse" />
                    <div className="space-y-4 rounded-2xl border border-black/15 bg-[#FAF6EE] p-5">
                        <div className="h-5 w-1/3 rounded bg-neutral-200" />
                        <div className="h-9 w-4/5 rounded bg-neutral-200" />
                        <div className="h-9 w-2/5 rounded bg-neutral-200" />
                        <div className="h-12 rounded-xl bg-neutral-200" />
                    </div>
                </div>
            )}
            {note?.collectionName && note.folderId && !checkout.purchased && <Link
                to={noteFolderPublicPath(note.folderId)} state={state}
                className={`flex items-center justify-between gap-3 rounded-xl border border-black/10 p-3 text-sm font-semibold hover:bg-[#fff6d6] hover:text-black dark:border-white/15 ${marketplaceFocus}`}>
                <span>Also in {note.collectionName}</span><ArrowRight size={16} className="shrink-0" aria-hidden="true" />
            </Link>}
        </div>
    );
}

function PublicFolderPage({ id, personal }: { id: string; personal: boolean }) {
    const [folder, setFolder] = useState<PublicNoteFolder | null>(null);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    const libraryPath = `/my-notes?folder=${encodeURIComponent(id)}`;
    const navigate = useNavigate();
    const state = useProductNavigationState();
    const checkout = useNoteCheckout({
        id, endpoint: noteFolderApiPath(id), pricePaise: folder?.pricePaise ?? undefined,
        openPath: libraryPath, returnUrl: noteFolderPublicPath(id), purchaseLabel: "Get the collection",
        ...(folder ? { expectedNoteIds: folder.notes.map(note => note.id), expectedOwnedNoteCount: folder.ownedNoteIds?.length ?? 0 } : {}),
        onPriceChanged: () => setRetry(attempt => attempt + 1),
    });

    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<PublicNoteFolder>(noteFolderApiPath(id), { signal: controller.signal })
            .then(result => { if (!controller.signal.aborted) setFolder(result); })
            .catch((failure: { status?: number }) => {
                if (!controller.signal.aborted) setError(failure.status === 404 ? "This collection is unavailable." : "Couldn’t load this collection.");
            });
        return () => controller.abort();
    }, [id, retry]);

    if (error) return <MarketplaceEmpty title={error}>
        <OrbixButton variant="white" shadow="none" size="sm" icon={RefreshCw} onClick={() => { setError(""); setRetry(attempt => attempt + 1); }}>Try again</OrbixButton>
    </MarketplaceEmpty>;
    if (!folder) return <div role="status" className="grid gap-5 motion-safe:animate-pulse lg:grid-cols-2">
        <span className="sr-only">Loading collection</span><div className="h-64 rounded-2xl bg-neutral-200/70 dark:bg-neo-darkCard" />
        <div className="h-64 rounded-2xl bg-neutral-200/70 dark:bg-neo-darkCard" />
    </div>;

    const folderOwned = Boolean(checkout.purchased || folder.purchased);
    const ownedIds = new Set(folder.ownedNoteIds ?? []);
    const noteCount = folder.noteCount ?? folder.notes.length;
    const ownsAll = noteCount > 0 && ownedIds.size >= noteCount;
    const partial = !folderOwned && !ownsAll && ownedIds.size > 0;
    const compare = folder.bundleAvailable && !folderOwned && !ownsAll && checkout.pricePaise === folder.pricePaise;
    const separateTotal = partial && noteCount === folder.notes.length
        ? folder.notes.filter(note => !ownedIds.has(note.id)).reduce((total, note) => total + note.pricePaise, 0)
        : partial ? undefined : folder.individualTotalPaise;
    const discount = compare ? collectionSavings(folder.pricePaise, separateTotal) : null;
    const purchase = folderOwned || ownsAll ? {
        label: "Open in My Notes", purchased: true, ready: true, pricePaise: null, onPurchase: () => void navigate(libraryPath),
    } : folder.bundleAvailable && folder.pricePaise !== null ? checkout : null;

    return <article className="space-y-7 rounded-2xl border border-black/10 bg-white p-3 dark:border-white/15 dark:bg-neo-darkCard sm:space-y-9 sm:p-7 xl:p-9">
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-10 xl:gap-12">
            <div className="order-2 lg:order-1"><CollectionCover name={folder.name} notes={folder.notes} detail /></div>
            <header className="order-1 min-w-0 space-y-3 lg:order-2">
                <p className="flex items-center gap-2 text-sm font-semibold text-neutral-600 dark:text-neutral-300"><Layers size={16} aria-hidden="true" /> Study collection</p>
                <h1 className="break-words text-2xl font-black leading-[1.1] tracking-tight sm:text-4xl">{folder.name}</h1>
                {folder.creatorName && <p className="text-sm">
                    {folder.creatorPublicId ? <Link to={`/educators/${folder.creatorPublicId}`} state={state} className={`font-semibold underline-offset-4 hover:underline ${marketplaceFocus}`}>{folder.creatorName}</Link>
                        : folder.creatorName}
                    {folder.creatorVerified && <span className="ml-2 text-xs text-neutral-600 dark:text-neutral-300"> · Platform ownership verified</span>}
                </p>}
                {folder.description && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-200 sm:text-base">{folder.description}</p>}
                <p className="flex items-center gap-2 text-sm font-medium"><BookOpen size={16} aria-hidden="true" /> {noteCount} {noteCount === 1 ? "note" : "notes"} included</p>
                {partial && <p className="rounded-lg bg-[#fff6d6] p-3 text-sm text-neutral-950">
                    You already own {ownedIds.size} of {noteCount} notes. The collection price is charged in full. You can buy the remaining notes individually below.
                </p>}
                {purchase && <MarketplacePurchaseAction purchase={purchase} mobileDock={personal} comparison={discount &&
                    <span className="inline-flex flex-wrap items-baseline gap-x-2">
                        <span className="sr-only">{partial ? "Remaining notes separately" : "Notes purchased separately"}</span>
                        <s>{marketplacePrice(separateTotal!)}</s>
                        <span className="font-semibold text-green-800 dark:text-[#a2ff86]">Save {marketplacePrice(discount.amount)}{discount.percent > 0 ? ` (${discount.percent}%)` : ""}</span>
                    </span>} />}
                <NoteFolderActions key={id} folder={folder} initialLiked={folder.liked} />
            </header>
        </div>
        {folder.notes.length > 0 && <section aria-labelledby="collection-content" className="space-y-3 border-t border-black/10 pt-5 dark:border-white/15">
            <h2 id="collection-content" className="text-xl font-black tracking-tight sm:text-2xl">Inside this collection</h2>
            <IncludedNotes notes={folder.notes} ownedIds={ownedIds} />
            {compare && separateTotal !== undefined && <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-black/10 pt-4 text-sm tabular-nums dark:border-white/15">
                <dt>{partial ? "Remaining notes purchased individually" : "All notes purchased individually"}</dt><dd>{marketplacePrice(separateTotal)}</dd>
                <dt className="font-bold">Collection price</dt><dd className="font-bold">{marketplacePrice(folder.pricePaise!)}</dd>
            </dl>}
        </section>}
    </article>;
}

export function CreatorMarketplaceStorefront({
    publicId,
    basePath = "/notes",
    ownedNoteIds,
    ownedFolderIds,
}: {
    publicId: string;
    basePath?: string;
    ownedNoteIds?: Set<string>;
    ownedFolderIds?: Set<string>;
}) {
    const [storefront, setStorefront] = useState<MarketplaceCreatorStorefront | null>(null);
    const [errorStatus, setErrorStatus] = useState<number | null>(null);
    const [retry, setRetry] = useState(0);
    const [queryText, setQueryText] = useState("");
    const [kindFilter, setKindFilter] = useState<CreatorStorefrontFilter>("all");

    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<MarketplaceCreatorStorefront>(`/educators/marketplace/creators/${encodeURIComponent(publicId)}`, {
            signal: controller.signal,
        })
            .then((data) => {
                if (!controller.signal.aborted) setStorefront(data);
            })
            .catch((failure: { status?: number }) => {
                if (!controller.signal.aborted) setErrorStatus(failure?.status ?? 500);
            });
        return () => controller.abort();
    }, [publicId, retry]);

    const normalizedQuery = queryText.trim().toLowerCase();

    const filteredFolders = useMemo(() => {
        const items = storefront?.folders ?? [];
        if (!normalizedQuery) return items;
        return items.filter(
            (folder) =>
                folder.name.toLowerCase().includes(normalizedQuery) ||
                folder.description.toLowerCase().includes(normalizedQuery),
        );
    }, [storefront?.folders, normalizedQuery]);

    const filteredNotes = useMemo(() => {
        const items = storefront?.notes ?? [];
        if (!normalizedQuery) return items;
        return items.filter(
            (note) =>
                note.title.toLowerCase().includes(normalizedQuery) ||
                note.subject.toLowerCase().includes(normalizedQuery) ||
                note.course.toLowerCase().includes(normalizedQuery),
        );
    }, [storefront?.notes, normalizedQuery]);

    const mergedOwnedFolderIds = useMemo(() => {
        const next = new Set(ownedFolderIds);
        for (const id of storefront?.ownedFolderIds ?? []) next.add(id);
        return next;
    }, [ownedFolderIds, storefront?.ownedFolderIds]);

    const mergedOwnedNoteIds = useMemo(() => {
        const next = new Set(ownedNoteIds);
        for (const id of storefront?.ownedNoteIds ?? []) next.add(id);
        return next;
    }, [ownedNoteIds, storefront?.ownedNoteIds]);

    if (errorStatus !== null) {
        return (
            <div className="space-y-3 rounded-2xl border-2 border-black bg-white p-6 shadow-[4px_4px_0_#000]" role="alert">
                <p className="text-sm font-bold text-[#B41439]">
                    {errorStatus === 404
                        ? "This creator storefront is unavailable."
                        : "Couldn’t load this creator’s study material. Try again."}
                </p>
                <div className="flex flex-wrap gap-2">
                    <Link to={basePath}>
                        <OrbixButton type="button" variant="black" size="sm" icon={ArrowLeft}>
                            Back to Marketplace
                        </OrbixButton>
                    </Link>
                    {errorStatus !== 404 && (
                        <OrbixButton
                            type="button"
                            variant="white"
                            size="sm"
                            icon={RefreshCw}
                            onClick={() => { setErrorStatus(null); setRetry((value) => value + 1); }}
                        >
                            Try again
                        </OrbixButton>
                    )}
                </div>
            </div>
        );
    }

    if (!storefront) {
        return (
            <div className="flex min-h-48 items-center justify-center rounded-2xl border-2 border-black bg-white p-8 shadow-[4px_4px_0_#000]">
                <WorkspacePanelLoader label="Loading creator notes and folders…" />
            </div>
        );
    }

    const showFolders = (kindFilter === "all" || kindFilter === "folders") && filteredFolders.length > 0;
    const showNotes = (kindFilter === "all" || kindFilter === "notes") && filteredNotes.length > 0;

    return (
        <div className="space-y-6">
            <CreatorStorefrontBanner creator={storefront.creator} />

            <MarketplaceFilterToolbar
                queryText={queryText}
                onQueryChange={setQueryText}
                searchAriaLabel={`Search ${storefront.creator.creatorName}'s notes and folders`}
                searchPlaceholder={`Search ${storefront.creator.creatorName}'s folders or notes...`}
                groupAriaLabel="Filter creator materials"
                activeFilter={kindFilter}
                onFilterChange={setKindFilter}
                options={[
                    {
                        value: "all",
                        label: `All (${filteredFolders.length + filteredNotes.length})`,
                        icon: <SlidersHorizontal size={14} aria-hidden="true" />,
                    },
                    {
                        value: "folders",
                        label: `Folder Bundles (${filteredFolders.length})`,
                        icon: <Layers size={14} aria-hidden="true" />,
                    },
                    {
                        value: "notes",
                        label: `Individual Notes (${filteredNotes.length})`,
                        icon: <FileText size={14} aria-hidden="true" />,
                    },
                ]}
            />

            {showFolders && (
                <section className="space-y-3" aria-label="Creator subject folders">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-xl font-black text-neutral-950">Subject Folders</h3>
                        <span className="text-xs font-bold text-neutral-600">
                            {filteredFolders.length} {filteredFolders.length === 1 ? "folder" : "folders"}
                        </span>
                    </div>
                    <MarketplaceFolderCards
                        folders={filteredFolders}
                        notes={storefront.notes}
                        ownedIds={mergedOwnedFolderIds}
                        showCreator={false}
                    />
                </section>
            )}

            {showNotes && (
                <section className="space-y-3" aria-label="Creator individual notes">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-xl font-black text-neutral-950">Individual Notes</h3>
                        <span className="text-xs font-bold text-neutral-600">
                            {filteredNotes.length} published {filteredNotes.length === 1 ? "note" : "notes"}
                        </span>
                    </div>
                    <MarketplaceNoteCards
                        notes={filteredNotes}
                        ownedIds={mergedOwnedNoteIds}
                        showCreator={false}
                    />
                </section>
            )}

            {!showFolders && !showNotes && (
                <div className="rounded-2xl border-2 border-black bg-white p-6 text-sm font-bold text-neutral-700 shadow-[3px_3px_0_#000]">
                    {normalizedQuery
                        ? "No folders or notes by this creator match your search."
                        : "This creator hasn’t published any study material yet."}
                </div>
            )}
        </div>
    );
}
