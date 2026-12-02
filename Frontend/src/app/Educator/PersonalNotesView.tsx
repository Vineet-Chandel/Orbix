import { useMemo } from "react";
import { ArrowLeft, Compass, RefreshCw, Search } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import type { PublicNoteListing, PurchasedLibraryFolder } from "../../../../shared/educatorNotes";
import { useAppSelector } from "../../store";
import { useMarketplaceLibraryQuery } from "./marketplaceQueries";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { CreatorMarketplaceStorefront } from "./NotesMarketplacePage";
import { MarketplaceCatalogueContent } from "./MarketplaceDiscovery";
import { CollectionCover, MarketplaceEmpty, MarketplaceNoteCards, MarketplaceProductCard } from "./MarketplaceProducts";
import { collectionGrid, marketplaceFocus, marketplaceSectionTitle } from "./noteCatalogueHelpers";
import {
    NotesWorkspaceFrame,
    NotesWorkspaceHeader,
    type PersonalNotesTab,
} from "./NotesWorkspaceFrame";

const emptyLibrary: PurchasedLibraryFolder[] = [];

export default function PersonalNotesView({
    defaultTab = "marketplace",
}: {
    defaultTab?: PersonalNotesTab;
}) {
    const [searchParams, setSearchParams] = useSearchParams();
    const openedFolderId = searchParams.get("folder");
    const creatorPublicId = searchParams.get("creator");
    const explicitTab = searchParams.get("tab") ?? searchParams.get("view");
    const requestedPage = searchParams.get("page") ?? "";
    const page = /^\d{1,4}$/.test(requestedPage) ? Math.min(1000, Math.max(1, Number(requestedPage))) : 1;

    const activeTab: PersonalNotesTab =
        openedFolderId || explicitTab === "my-notes" || explicitTab === "library"
            ? "library"
            : explicitTab === "marketplace"
                ? "marketplace"
                : defaultTab;

    const viewer = useAppSelector(state => {
        const user = state.user.user;
        return state.user.isAuthenticated && user?.accountType !== "club" ? user?.id ?? user?.username : undefined;
    });
    const library = useMarketplaceLibraryQuery(viewer ?? "", { skip: !viewer, refetchOnMountOrArgChange: 15 });
    const folders = library.currentData?.folders ?? emptyLibrary;
    const libraryQuery = searchParams.get("libraryQuery") ?? "";

    function switchTab(nextTab: PersonalNotesTab) {
        const next = new URLSearchParams(searchParams);
        next.delete("view");
        next.delete("folder");
        next.delete("creator");
        if (nextTab === "library") {
            next.delete("page");
            next.set("tab", "my-notes");
        } else {
            next.delete("tab");
        }
        setSearchParams(next, { replace: true });
    }

    const { ownedFolderIds, ownedNoteIds } = useMemo(() => {
        const folderSet = new Set<string>();
        const noteSet = new Set<string>();
        for (const folder of folders) {
            if (folder.purchasedAsFolder) folderSet.add(folder.folderId);
            for (const note of folder.notes) {
                noteSet.add(note.id);
            }
        }
        return { ownedFolderIds: folderSet, ownedNoteIds: noteSet };
    }, [folders]);

    const activeFolder = openedFolderId
        ? folders.find((item) => item.folderId === openedFolderId) ?? null
        : null;

    return (
        <NotesWorkspaceFrame ariaLabel="Orbix Notes Marketplace & Personal Library">
            <NotesWorkspaceHeader
                activeTab={activeTab}
                onSelectTab={switchTab}
                viewerMode="personal"
                backHref={activeTab === "marketplace" && creatorPublicId ? "/my-notes" : undefined}
                backLabel={activeTab === "marketplace" && creatorPublicId ? "Marketplace" : undefined}
            />

            {activeTab === "marketplace" ? (
                creatorPublicId ? (
                    <CreatorMarketplaceStorefront
                        key={creatorPublicId}
                        publicId={creatorPublicId}
                        basePath="/my-notes"
                        ownedFolderIds={ownedFolderIds}
                        ownedNoteIds={ownedNoteIds}
                    />
                ) : (
                    <MarketplaceCatalogueContent
                        page={page}
                        ownedFolderIds={ownedFolderIds}
                        ownedNoteIds={ownedNoteIds}
                        onPageChange={(nextPage) => {
                            const next = new URLSearchParams(searchParams);
                            if (nextPage <= 1) next.delete("page");
                            else next.set("page", String(nextPage));
                            setSearchParams(next);
                        }}
                    />
                )
            ) : (library.isLoading || library.isUninitialized) ? (
                <div className="grid min-h-44 place-items-center rounded-2xl bg-white dark:bg-neo-darkCard">
                    <WorkspacePanelLoader label="Loading your notes library…" />
                </div>
            ) : library.isError ? (
                <MarketplaceEmpty title="Couldn’t load your purchased notes">
                    <OrbixButton variant="white" size="sm" shadow="none" icon={RefreshCw} onClick={() => void library.refetch()}>Try again</OrbixButton>
                </MarketplaceEmpty>
            ) : folders.length === 0 ? (
                <MarketplaceEmpty title="Your study library starts here">
                    <p className="text-sm text-neutral-600 dark:text-neutral-300">Your purchased notes and collections will appear here.</p>
                    <OrbixButton variant="lime" size="md" shadow="none" icon={Compass} onClick={() => switchTab("marketplace")}>Explore the Marketplace</OrbixButton>
                </MarketplaceEmpty>
            ) : (
                <LibraryCatalogue folders={folders} activeFolder={activeFolder} ownedIds={ownedNoteIds} query={libraryQuery}
                    onSearch={value => setSearchParams(previous => {
                        const next = new URLSearchParams(previous);
                        if (value) next.set("libraryQuery", value);
                        else next.delete("libraryQuery");
                        return next;
                    }, { replace: true })} />
            )}
        </NotesWorkspaceFrame>
    );
}

function LibraryCatalogue({ folders, activeFolder, ownedIds, query, onSearch }: {
    folders: PurchasedLibraryFolder[]; activeFolder: PurchasedLibraryFolder | null;
    ownedIds: Set<string>; query: string; onSearch: (value: string) => void;
}) {
    const search = query.trim().toLowerCase();
    const allNotes: PublicNoteListing[] = (activeFolder ? [activeFolder] : folders).flatMap(folder => folder.notes.map(note => ({
        ...note, creatorName: folder.creatorName, previewPageCount: 0,
    })));
    const notes = allNotes.filter(note => [note.title, note.subject, note.course, note.creatorName, note.format].join(" ").toLowerCase().includes(search));
    const matchingIds = new Set(notes.map(note => note.id));
    const collections = activeFolder ? [] : folders.filter(folder => folder.name.toLowerCase().includes(search) || folder.notes.some(note => matchingIds.has(note.id)));

    return <div className="space-y-8">
        {activeFolder && <Link to="/my-notes?tab=my-notes" className={`inline-flex min-h-10 items-center gap-2 rounded-lg border border-black/15 bg-white px-3 text-sm font-semibold dark:border-white/15 dark:bg-neo-darkCard ${marketplaceFocus}`}>
            <ArrowLeft size={16} aria-hidden="true" /> My Notes
        </Link>}
        <section aria-labelledby="library-heading" className="space-y-3">
            <h1 id="library-heading" className="break-words text-3xl font-black tracking-tight sm:text-4xl">{activeFolder?.name ?? "My Notes"}</h1>
            {activeFolder && !activeFolder.stillListed && <p className="text-sm text-neutral-600 dark:text-neutral-300">Archived collection · Available in your library</p>}
            {!activeFolder && <p className="text-sm text-neutral-600 dark:text-neutral-300">Your notes and collections, ready to read.</p>}
            <label className="relative block max-w-lg">
                <Search size={17} className="pointer-events-none absolute left-3 top-3.5 text-neutral-600 dark:text-neutral-300" aria-hidden="true" />
                <input type="search" aria-label="Search My Notes" value={query} onChange={event => onSearch(event.target.value)}
                    placeholder="Search your library" className="h-11 w-full rounded-xl border border-black/15 bg-white pl-9 pr-3 text-sm focus:outline-[#89c880] dark:border-white/15 dark:bg-neo-darkCard" />
            </label>
        </section>
        {collections.length > 0 && <section className="space-y-4">
            <h2 className={marketplaceSectionTitle}>My collections</h2>
            <div className={collectionGrid}>
                {collections.map(folder => <MarketplaceProductCard key={folder.folderId}
                    title={folder.name} description={`${folder.notes.length} ${folder.notes.length === 1 ? "note" : "notes"} · ${folder.creatorName}`}
                    action="Open collection" to={`/my-notes?tab=my-notes&folder=${encodeURIComponent(folder.folderId)}`}
                    visual={<CollectionCover name={folder.name} notes={folder.notes.map(note => ({ ...note, previewPageCount: 0 }))} allowPreview={false} />} />)}
            </div>
        </section>}
        {notes.length > 0 && <section className="space-y-4">
            <h2 className={marketplaceSectionTitle}>{activeFolder ? "Notes in this collection" : "All purchased notes"}</h2>
            <MarketplaceNoteCards notes={notes} ownedIds={ownedIds} allowPreview={false} />
        </section>}
        {!collections.length && !notes.length && <MarketplaceEmpty title="No matching purchased notes" />}
    </div>;
}
