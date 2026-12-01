import { useEffect, useState } from "react";
import { ArrowLeft, BookOpen, Compass, ExternalLink, Layers, RefreshCw, Sparkles } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import type { PurchasedLibraryFolder } from "../../../../shared/educatorNotes";
import { apiFetch } from "../../api/apiClient";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { CatalogueTile, DocumentArt, FolderArt } from "./NoteCatalogueTiles";
import { catalogueGrid, formatNoteRupees } from "./noteCatalogueHelpers";

function folderBadgeText(folder: PurchasedLibraryFolder) {
    if (folder.purchasedAsFolder) return "Full folder bundle";
    return `${folder.notes.length} purchased note${folder.notes.length === 1 ? "" : "s"}`;
}

export default function PersonalNotesView() {
    const navigate = useNavigate();
    const [folders, setFolders] = useState<PurchasedLibraryFolder[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [openedFolderId, setOpenedFolderId] = useState<string | null>(null);
    const [reloadTick, setReloadTick] = useState(0);

    function triggerReload() {
        setLoading(true);
        setError(null);
        setReloadTick((value) => value + 1);
    }

    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<{ folders: PurchasedLibraryFolder[] }>("/educators/marketplace/library", {
            credentials: "include",
            signal: controller.signal,
        })
            .then((data) => {
                if (controller.signal.aborted) return;
                setFolders(data.folders ?? []);
                setError(null);
            })
            .catch((err) => {
                if (controller.signal.aborted) return;
                setError(err instanceof Error && err.message ? err.message : "Could not load your purchased notes.");
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });
        return () => controller.abort();
    }, [reloadTick]);

    const activeFolder = openedFolderId
        ? folders.find((item) => item.folderId === openedFolderId) ?? null
        : null;

    return (
        <section className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8" aria-labelledby="personal-notes-heading">
            <header className="flex flex-wrap items-center justify-between gap-4 rounded-[24px] border-2 border-black bg-white p-5 shadow-[5px_5px_0_#000]">
                <div>
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-black bg-[#E4FF8F] px-3 py-0.5 text-[11px] font-black uppercase tracking-wider">
                        <BookOpen className="h-3.5 w-3.5" />
                        Personal Library &amp; Marketplace
                    </div>
                    <h1 id="personal-notes-heading" className="mt-2 text-2xl font-black tracking-tight text-neutral-950 sm:text-3xl">
                        My Notes
                    </h1>
                    <p className="mt-1 text-sm font-medium text-neutral-600">
                        Individual note purchases and full folder bundles stay neatly grouped by creator subject folder, even if a creator updates their storefront.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    <Link to="/notes">
                        <OrbixButton type="button" variant="black" size="md" icon={Compass}>
                            Browse &amp; Buy Notes
                        </OrbixButton>
                    </Link>
                    <Link to="/educator/content/notes">
                        <OrbixButton type="button" variant="white" size="md" icon={Sparkles}>
                            Sell Your Notes
                        </OrbixButton>
                    </Link>
                </div>
            </header>

            {loading ? (
                <div className="flex min-h-40 items-center justify-center rounded-[22px] border-2 border-black bg-white p-8 shadow-[4px_4px_0_#000]">
                    <WorkspacePanelLoader label="Loading your notes library…" />
                </div>
            ) : error ? (
                <div className="space-y-3 rounded-[22px] border-2 border-black bg-white p-6 shadow-[4px_4px_0_#000]">
                    <p role="alert" className="text-sm font-bold text-[#B41439]">{error}</p>
                    <OrbixButton type="button" variant="white" size="sm" icon={RefreshCw} onClick={triggerReload}>
                        Try again
                    </OrbixButton>
                </div>
            ) : activeFolder ? (
                <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <OrbixButton
                            type="button"
                            variant="white"
                            size="sm"
                            icon={ArrowLeft}
                            onClick={() => setOpenedFolderId(null)}
                        >
                            Back to folders
                        </OrbixButton>

                        {activeFolder.stillListed && (
                            <Link to={`/notes/folders/${activeFolder.folderId}`}>
                                <OrbixButton type="button" variant="lime" size="sm" icon={ExternalLink}>
                                    {activeFolder.purchasedAsFolder ? "Open folder store page" : "Buy more from this folder"}
                                </OrbixButton>
                            </Link>
                        )}
                    </div>

                    <div className="rounded-[22px] border-2 border-black bg-white p-5 shadow-[4px_4px_0_#000]">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="text-xl font-black text-neutral-950">{activeFolder.name}</h2>
                                    <span className="rounded-full border border-black bg-[#E4FF8F] px-2.5 py-0.5 text-[11px] font-black">
                                        {folderBadgeText(activeFolder)}
                                    </span>
                                    {!activeFolder.stillListed && (
                                        <span className="rounded-full border border-black bg-[#FFF5CC] px-2.5 py-0.5 text-[11px] font-black">
                                            Unlisted by creator · Saved in library
                                        </span>
                                    )}
                                </div>
                                <p className="mt-1.5 text-sm font-medium text-neutral-700">
                                    By{" "}
                                    {activeFolder.creatorPublicId ? (
                                        <Link
                                            to={`/educators/${activeFolder.creatorPublicId}`}
                                            className="font-bold underline underline-offset-4 hover:text-black"
                                        >
                                            {activeFolder.creatorName || "Educator"}
                                        </Link>
                                    ) : (
                                        <span className="font-bold">{activeFolder.creatorName || "Educator"}</span>
                                    )}
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className={catalogueGrid}>
                        {activeFolder.notes.map((note) => (
                            <CatalogueTile
                                key={note.id}
                                kind="note"
                                art={<DocumentArt format={note.format} subject={note.subject} />}
                                title={note.title}
                                subtitle={[note.subject, note.course, formatNoteRupees(note.pricePaise)].filter(Boolean).join(" · ")}
                                status={note.stillListed ? "Ready to read" : "Archived listing · Saved copy"}
                                actionLabel={`Read ${note.title}`}
                                onAction={() => navigate(`/notes/${note.id}/read`)}
                            />
                        ))}
                    </div>
                </div>
            ) : folders.length === 0 ? (
                <div className="rounded-[24px] border-2 border-black bg-white p-10 text-center shadow-[5px_5px_0_#000]">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-black bg-[#FFF5CC] shadow-[3px_3px_0_#000]">
                        <Layers className="h-6 w-6" />
                    </div>
                    <h2 className="mt-4 text-xl font-black text-neutral-950">No purchased notes yet</h2>
                    <p className="mx-auto mt-2 max-w-md text-sm font-medium text-neutral-600">
                        Purchase a single note or an entire subject folder bundle in the Notes Marketplace. Each purchase creates and updates its matching folder right here.
                    </p>
                    <div className="mt-5 flex flex-wrap justify-center gap-3">
                        <Link to="/notes">
                            <OrbixButton type="button" variant="black" size="md" icon={Compass}>
                                Explore Notes Marketplace
                            </OrbixButton>
                        </Link>
                        <Link to="/educator/content/notes">
                            <OrbixButton type="button" variant="white" size="md" icon={Sparkles}>
                                Open Creator Portal
                            </OrbixButton>
                        </Link>
                    </div>
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                        <h2 className="text-lg font-black text-neutral-950">
                            Purchased folders ({folders.length})
                        </h2>
                        <OrbixButton type="button" variant="white" size="sm" icon={RefreshCw} onClick={triggerReload}>
                            Refresh
                        </OrbixButton>
                    </div>

                    <div className={catalogueGrid}>
                        {folders.map((folder) => (
                            <CatalogueTile
                                key={folder.folderId}
                                kind="folder"
                                art={<FolderArt name={folder.name} />}
                                title={folder.name}
                                subtitle={`${folder.notes.length} note${folder.notes.length === 1 ? "" : "s"} · ${folder.creatorName || "Educator"}`}
                                status={
                                    folder.purchasedAsFolder
                                        ? "Purchased full folder"
                                        : !folder.stillListed
                                            ? "Unlisted · Saved copy"
                                            : "Saved in library"
                                }
                                badge={
                                    folder.purchasedAsFolder ? (
                                        <span className="rounded-full border border-black bg-[#E4FF8F] px-2 py-0.5 text-[10px] font-black">
                                            Bundle
                                        </span>
                                    ) : undefined
                                }
                                actionLabel={`Open ${folder.name}`}
                                onAction={() => setOpenedFolderId(folder.folderId)}
                            />
                        ))}
                    </div>
                </div>
            )}
        </section>
    );
}
