import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Heart } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { Link } from "react-router-dom";
import {
    collectionSavings, noteFolderPublicPath, notePublicPath, noteReaderPath,
    type CreatorFolderListing, type NoteCoverMetadata, type PublicNoteListing,
} from "../../../../shared/educatorNotes";
import { buildApiUrl } from "../../api/apiClient";
import { useToast } from "../../context/ToastContext";
import { FolderArt } from "./NoteCatalogueTiles";
import { useMarketplaceLikeMutation } from "./marketplaceQueries";
import { collectionGrid, folderColor, marketplaceFocus, marketplaceGrid, marketplacePrice } from "./noteCatalogueHelpers";
import { useProductNavigationState } from "./marketplaceNavigation";

function PreviewThumbnail({ src, alt }: { src: string; alt: string }) {
    const [failed, setFailed] = useState(false);
    return failed ? null : <img src={src} alt={alt} loading="lazy" decoding="async" width={595} height={842}
        className="absolute inset-0 size-full bg-[#faf8f0] object-contain"
        onError={() => setFailed(true)} />;
}

export function NoteCover({ note, allowPreview = true, className = "", compact = false, stacked = false }: {
    note: Pick<NoteCoverMetadata, "title" | "subject"> & Partial<NoteCoverMetadata>;
    allowPreview?: boolean;
    className?: string;
    compact?: boolean;
    stacked?: boolean;
}) {
    const palette = folderColor(note.subject);
    const src = allowPreview && note.id && note.previewPageCount && note.previewPageCount > 0
        ? buildApiUrl(`/educators/marketplace/notes/${encodeURIComponent(note.id)}/preview/1${note.revision ? `?v=${note.revision}` : ""}`)
        : null;
    return <div className={`${stacked ? "absolute" : "relative"} isolate overflow-hidden bg-[#ebe9e3] text-[#20221d] ${className}`}>
        <div aria-hidden="true" className={`absolute inset-0 flex flex-col justify-between overflow-hidden border-t-[5px] bg-[#fbfaf5] ${compact ? "p-[10%]" : "p-[12%]"}`}
            style={{ borderColor: palette.fill }}>
            <span className={`line-clamp-1 text-[0.55rem] font-semibold tracking-wide ${compact ? "hidden sm:block" : ""}`}>{note.subject}</span>
            <span className="line-clamp-3 break-words text-[clamp(0.6rem,2.5cqi,1.05rem)] font-black leading-[1.14] tracking-tight">{note.title}</span>
            <span className="relative block h-[29%] min-h-2" style={{ "--cover-ink": palette.fill } as CSSProperties}>
                <span className="absolute bottom-0 left-0 aspect-square h-full rounded-full bg-[var(--cover-ink)]" />
                <span className="absolute bottom-0 left-[14%] aspect-square h-full rounded-full border border-current" />
                <span className="absolute bottom-1/3 left-[46%] h-px w-[50%] bg-current opacity-40" />
            </span>
        </div>
        {src && <PreviewThumbnail key={src} src={src} alt={`First sample page of ${note.title}`} />}
    </div>;
}

export function CollectionCardArt({ name }: { name: string }) {
    return <FolderArt name={name} className="block h-36 w-full overflow-hidden rounded-2xl pt-1 sm:h-44 [&>svg]:max-w-48 sm:[&>svg]:max-w-56" />;
}

export function CollectionDetailCover({ name, notes }: {
    name: string; notes: readonly NoteCoverMetadata[];
}) {
    const palette = folderColor(name);
    const covers = notes.slice(0, 3);
    const front = covers[0] ?? { title: name, subject: "Study collection" };
    const back = covers.slice(1).length ? covers.slice(1) : [{ title: name, subject: "Study collection" }];
    return <div aria-label={`Covers for ${name}`} className="relative isolate grid min-h-56 place-items-center overflow-hidden rounded-2xl sm:min-h-80 lg:min-h-[26rem]"
        style={{ backgroundColor: palette.bg }}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-45 [background-image:radial-gradient(#696453_0.65px,transparent_0.65px)] [background-size:12px_12px] [mask-image:linear-gradient(125deg,black,transparent_65%)]" />
        {back.map((entry, index) => <NoteCover key={index} note={entry} stacked
            className={`aspect-[3/4] h-[74%] rounded-[4px] ring-1 ring-black/15 shadow-[2px_3px_0_#0002] [container-type:inline-size] motion-safe:transition-transform motion-safe:duration-200 ${index === 0
                ? "-translate-x-[30%] -rotate-[11deg] motion-safe:group-hover:-translate-x-[36%]"
                : "translate-x-[4%] -rotate-2"}`} />)}
        <NoteCover note={front} stacked
            className="aspect-[3/4] h-[77%] translate-x-[27%] rotate-[9deg] rounded-[4px] ring-1 ring-black/20 shadow-[2px_3px_0_#0002] [container-type:inline-size] motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:translate-x-[34%]" />
    </div>;
}

type ProductCardProps = {
    to: string;
    title: string;
    description: string;
    visual: ReactNode;
    kind?: "note" | "collection";
    price?: number | null;
    comparison?: string;
    action: string;
    metadata?: string;
    reaction?: ReactNode;
};

export function MarketplaceProductCard({ to, title, description, visual, kind = "note", price, comparison, action, metadata, reaction }: ProductCardProps) {
    const state = useProductNavigationState();
    const reduced = useReducedMotion();
    return <motion.article whileHover={reduced ? undefined : { y: -3 }} transition={{ duration: 0.16 }}
        className={`group relative flex min-w-0 flex-col rounded-2xl border border-black/10 bg-white p-1.5 text-neutral-950 motion-safe:transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-black/30 dark:border-white/15 dark:bg-neo-darkCard dark:text-white sm:p-2.5${kind === "collection" ? " note-folder-tile" : ""}`}>
        <Link to={to} state={state} aria-label={`${action}: ${title}`}
            className="flex min-w-0 flex-1 flex-col rounded-xl focus-visible:outline-none">
            {visual}
            <div className="flex flex-1 flex-col gap-1 px-1.5 pb-2 pt-2.5 sm:px-2.5 sm:pt-3">
                <p className="truncate text-[11px] font-medium text-neutral-600 dark:text-neutral-300 sm:text-xs" title={description}>{description}</p>
                <h3 className="line-clamp-2 min-h-[2.55em] break-words text-[0.82rem] font-bold leading-[1.3] sm:text-base" title={title}>{title}</h3>
                <div className="mt-auto flex min-h-8 flex-wrap items-baseline gap-x-2 gap-y-0.5 pt-1 tabular-nums">
                    {price != null ? <span className="text-base font-black sm:text-lg">{marketplacePrice(price)}</span> : <span className="text-xs font-semibold">{action}</span>}
                    {comparison && <span className="text-[11px] font-semibold text-green-800 dark:text-[#a2ff86]">{comparison}</span>}
                </div>
                {metadata && <p className="truncate text-[10px] text-neutral-600 dark:text-neutral-300 sm:text-xs">{metadata}</p>}
            </div>
        </Link>
        {reaction}
    </motion.article>;
}

function ProductLike({ note, viewer }: { note: PublicNoteListing; viewer: string }) {
    const [toggleLike, result] = useMarketplaceLikeMutation();
    const toast = useToast();
    const reduced = useReducedMotion();
    const liked = Boolean(note.liked);
    return <motion.button type="button" aria-pressed={liked} aria-label={`${liked ? "Unlike" : "Like"} ${note.title}`}
        title={liked ? "Unlike note" : "Like note"} whileTap={reduced ? undefined : { scale: 0.9 }}
        disabled={result.isLoading} className={`absolute right-2 top-2 grid size-11 place-items-center rounded-full border border-black/10 bg-white text-neutral-800 hover:bg-[#fff6d6] ${marketplaceFocus}`}
        onClick={() => void toggleLike({ id: note.id, liked: !liked, viewer }).unwrap().catch(() => toast.error("Couldn’t update your like. Try again."))}>
        <Heart size={16} fill={liked ? "currentColor" : "none"} className={liked ? "text-rose-700" : undefined} aria-hidden="true" />
    </motion.button>;
}

export function MarketplaceNoteCards({ notes, ownedIds, showCreator, viewer, allowPreview = true }: {
    notes: PublicNoteListing[]; ownedIds?: Set<string>; showCreator?: boolean; viewer?: string; allowPreview?: boolean;
}) {
    return <div className={marketplaceGrid}>
        {notes.map(note => {
            const owned = Boolean(ownedIds?.has(note.id));
            return <MarketplaceProductCard key={note.id} title={note.title}
                description={showCreator ? [note.subject, note.creatorName].filter(Boolean).join(" · ") : note.subject}
                price={owned ? null : note.pricePaise} action={owned ? "Continue reading" : "Preview notes"}
                metadata={owned ? undefined : [note.format?.toUpperCase(), note.previewPageCount > 0 && `${note.previewPageCount}-page preview`].filter(Boolean).join(" · ")}
                to={owned ? noteReaderPath(note.id) : notePublicPath(note.id)}
                reaction={viewer && !owned && typeof note.liked === "boolean" ? <ProductLike note={note} viewer={viewer} /> : undefined}
                visual={<div className="relative grid h-32 place-items-center overflow-hidden rounded-xl sm:h-44"
                    style={{ backgroundColor: folderColor(note.subject).bg }}>
                    <NoteCover note={note} allowPreview={allowPreview} className="aspect-[3/4] h-[86%] rounded-sm border border-black/10 shadow-[2px_3px_0_#0002] [container-type:inline-size] motion-safe:transition-transform motion-safe:group-hover:scale-[1.03] motion-safe:group-focus-within:scale-[1.03]" />
                    {!owned && <span aria-hidden="true" className="pointer-events-none absolute bottom-2 left-2 hidden rounded-md bg-white px-2 py-1 text-[11px] font-bold text-neutral-950 opacity-0 shadow-sm motion-safe:transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 sm:inline">
                        Preview notes
                    </span>}
                </div>} />;
        })}
    </div>;
}

export function MarketplaceFolderCards({ folders, ownedIds, showCreator = true, shelf = false }: {
    folders: CreatorFolderListing[]; ownedIds?: Set<string>; showCreator?: boolean; shelf?: boolean;
}) {
    const scroller = useRef<HTMLDivElement>(null);
    const reduced = useReducedMotion();
    const scrollable = shelf && folders.length > 1;
    const grid = folders.length < 3 ? "grid gap-4 sm:max-w-5xl sm:grid-cols-2 sm:gap-5" : collectionGrid;

    function scroll(direction: -1 | 1) {
        const row = scroller.current;
        if (!row) return;
        row.scrollBy({ left: direction * row.clientWidth * 0.82, behavior: reduced ? "instant" : "smooth" });
    }

    return <div>
        <div ref={scroller} className={`${grid} ${scrollable ? "max-sm:auto-cols-[min(78vw,22rem)] max-sm:grid-flow-col max-sm:grid-cols-none max-sm:snap-x max-sm:snap-mandatory max-sm:overflow-x-auto max-sm:px-1 max-sm:pb-2 max-sm:pt-1 max-sm:[&>article]:snap-start" : ""}`}>
            {folders.map(folder => {
                const owned = Boolean(ownedIds?.has(folder.id));
                const savings = owned ? null : collectionSavings(folder.pricePaise, folder.individualTotalPaise);
                return <MarketplaceProductCard key={folder.id} kind="collection" title={folder.name} to={noteFolderPublicPath(folder.id)}
                    description={[`${folder.noteCount} ${folder.noteCount === 1 ? "note" : "notes"}`, showCreator && folder.creatorName].filter(Boolean).join(" · ")}
                    price={owned ? null : folder.pricePaise} action={owned ? "Open owned collection" : folder.pricePaise == null ? "Browse notes" : "Explore collection"}
                    comparison={savings ? `Save ${marketplacePrice(savings.amount)} vs. buying separately` : undefined}
                    visual={<CollectionCardArt name={folder.name} />} />;
            })}
        </div>
        {scrollable && <div className="flex justify-end gap-2 pt-1 sm:hidden">
            {([-1, 1] as const).map(direction => {
                const Icon = direction < 0 ? ArrowLeft : ArrowRight;
                return <button key={direction} type="button" aria-label={direction < 0 ? "Previous collections" : "Next collections"}
                    className={`grid size-11 place-items-center rounded-lg border border-black/15 bg-white text-neutral-900 hover:bg-[#fff6d6] dark:border-white/15 dark:bg-neo-darkCard dark:text-white ${marketplaceFocus}`}
                    onClick={() => scroll(direction)}><Icon size={16} aria-hidden="true" /></button>;
            })}
        </div>}
    </div>;
}

export function IncludedNotes({ notes, ownedIds }: { notes: PublicNoteListing[]; ownedIds: Set<string> }) {
    const state = useProductNavigationState();
    return <ul className="divide-y divide-black/10 dark:divide-white/15">
        {notes.map(note => {
            const owned = ownedIds.has(note.id);
            return <li key={note.id}><Link to={owned ? noteReaderPath(note.id) : notePublicPath(note.id)} state={state}
                className={`grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-lg py-3 hover:bg-black/5 dark:hover:bg-white/10 sm:grid-cols-[3.25rem_minmax(0,1fr)_auto] sm:gap-4 ${marketplaceFocus}`}>
                <NoteCover note={note} compact className="aspect-[3/4] w-full rounded-md ring-1 ring-black/10" />
                <div className="min-w-0">
                    <h3 className="break-words text-sm font-bold sm:text-base">{note.title}</h3>
                    <p className="text-xs text-neutral-600 dark:text-neutral-300">{[note.pageCount && `${note.pageCount} ${note.pageCount === 1 ? "page" : "pages"}`, owned && "Owned"].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="flex items-center gap-1.5 pr-1 text-right sm:gap-4">
                    <span><span className="block text-sm font-black">{!owned && marketplacePrice(note.pricePaise)}</span>
                        <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-300">{owned ? "Read" : "Preview"}</span></span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                </div>
            </Link></li>;
        })}
    </ul>;
}

export function MarketplaceEmpty({ title, children }: { title: string; children?: ReactNode }) {
    return <div className="grid justify-items-center gap-2 rounded-2xl border border-dashed border-black/15 bg-white/70 px-5 py-10 text-center dark:border-white/20 dark:bg-neo-darkCard">
        <BookOpen size={23} className="mb-1 text-neutral-600 dark:text-neutral-300" aria-hidden="true" />
        <p className="text-base font-bold">{title}</p>
        {children}
    </div>;
}
