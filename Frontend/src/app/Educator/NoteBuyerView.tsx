import { lazy, Suspense, useId, useState, type ReactNode } from "react";
import { ArrowRight, BadgeCheck, ChevronDown, FileText, Heart, Share2, ShieldCheck, UserRound } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { Link } from "react-router-dom";
import { NOTE_PREVIEW_MAX_PAGES, type EducatorNote, type NoteDetails, type NoteFormat } from "../../../../shared/educatorNotes";
import { useToast } from "../../context/ToastContext";
import { NoteDocumentViewer } from "./NoteDocumentViewer";
import { notePrice } from "./noteCatalogue";

const Markdown = lazy(() => import("../Club/Profile/ClubMarkdownRenderer").then(module => ({ default: module.ClubMarkdownRenderer })));

const muted = "text-neutral-600 dark:text-neutral-300";
const secondary = "grid size-11 shrink-0 place-items-center rounded-lg text-neutral-600 hover:bg-black/5 hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 disabled:opacity-50 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white";
const primary = "group inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-black/25 bg-[#a2ff86] px-3 py-2 text-center text-sm font-semibold leading-tight text-black hover:bg-neo-limeHover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:border-transparent disabled:bg-neutral-200 disabled:text-neutral-600 dark:disabled:bg-white/10 dark:disabled:text-neutral-300 motion-safe:transition-colors sm:text-base";
const noteDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

export type BuyerCheckout = {
    label: string;
    pricePaise: number | null;
    onPurchase: () => void;
    disabled?: boolean;
    busy?: boolean;
    purchased?: boolean;
    ready: boolean;
    notice?: string;
    onRecover?: () => void;
    recoverLabel?: string;
};

type BuyerNote = Omit<NoteDetails, "pricePaise"> & {
    pricePaise: number | null;
    format?: NoteFormat | null;
    pageCount?: number | null;
    updatedAt?: string;
    creatorName?: string;
    creatorAvatar?: string | null;
    creatorSubscriberCount?: number | null;
    creatorPublicId?: string | null;
    creatorVerified?: boolean;
};

function descriptionExcerpt(markdown: string) {
    const paragraph = markdown.split(/\n\s*\n/).find(block => /^[\p{L}\p{N}]/u.test(block.trim()));
    const clean = (paragraph ?? markdown).replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/^[\s#>*_-]+/gm, "").replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim();
    return clean.length > 160 ? `${clean.slice(0, 160).trimEnd().replace(/\s+\S*$/, "")}…` : clean;
}

export function NoteBuyerView({ note, previewPageCount = 0, pageUrl, folderNotes, preview = false, liked, likeCount, liking, onLike, onShare, feedback, sampleFeedback, checkout, marketplace = false }: {
    note: BuyerNote;
    previewPageCount?: number;
    pageUrl?: (page: number) => string;
    folderNotes?: Pick<EducatorNote, "id" | "title" | "format">[];
    preview?: boolean;
    liked?: boolean;
    likeCount?: number;
    liking?: boolean;
    onLike?: () => void;
    onShare?: () => void;
    feedback?: ReactNode;
    sampleFeedback?: ReactNode;
    checkout?: BuyerCheckout;
    marketplace?: boolean;
}) {
    const toast = useToast();
    const reduced = useReducedMotion();
    const Title = preview ? "h3" : "h1";
    const pageCount = Math.min(previewPageCount, NOTE_PREVIEW_MAX_PAGES);
    const totalPages = note.pageCount ?? 0;
    const item = folderNotes ? "folder" : "note";
    const purchase: BuyerCheckout | undefined = preview ? {
        label: folderNotes ? "Buy full folder" : "Get full access", pricePaise: note.pricePaise, ready: true,
        onPurchase: () => toast.info("Checkout is disabled in Buyer Preview."),
    } : checkout;
    const identity = [note.subject, note.course].filter(Boolean).join(" · ");
    const format = [note.format?.toUpperCase(), totalPages > 0 ? `${totalPages} ${totalPages === 1 ? "page" : "pages"}` : null].filter(Boolean).join(" · ");
    const date = note.updatedAt ? new Date(note.updatedAt) : undefined;
    const updated = date && Number.isFinite(date.getTime()) ? noteDate.format(date) : null;
    const saveLabel = liked ? `Unlike ${item}` : `Like ${item}`;
    const intro = note.description ? descriptionExcerpt(note.description) : "";

    return <div className="orbix-note-buyer mx-auto grid min-w-0 max-w-[96rem] gap-5 pb-16 text-neutral-900 dark:text-white lg:grid-cols-[minmax(0,54fr)_minmax(0,46fr)] lg:items-start lg:gap-8 lg:pb-0 xl:gap-12">
        <div className="orbix-note-details contents min-w-0 lg:col-start-2 lg:row-start-1 lg:block">
            <header className="order-1 min-w-0 space-y-2 sm:space-y-3">
                {identity && <p className={`break-words text-sm ${muted}`}>{identity}</p>}
                <Title className="break-words text-2xl font-black leading-[1.17] tracking-tight sm:text-3xl xl:text-[2.15rem]">{note.title || `Untitled ${item}`}</Title>
                <div className="flex min-h-11 min-w-0 items-center justify-between gap-1 sm:gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                        {note.creatorName && <>
                            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-[#f0efea] text-neutral-700 dark:bg-neo-darkBorder dark:text-neutral-200">
                                <UserRound className="col-start-1 row-start-1" size={17} aria-hidden="true" />
                                {note.creatorAvatar && <img className="col-start-1 row-start-1 size-full object-cover" src={note.creatorAvatar} alt=""
                                    referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} />}
                            </span>
                            <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                    {note.creatorPublicId && !preview
                                        ? <Link to={`/educators/${encodeURIComponent(note.creatorPublicId)}`}
                                            className="min-w-0 break-words text-sm font-medium underline-offset-4 hover:underline focus-visible:outline">{note.creatorName}</Link>
                                        : <span className="min-w-0 break-words text-sm font-medium">{note.creatorName}</span>}
                                    {note.creatorVerified && <span title="Verified creator platform" className={`inline-flex shrink-0 ${muted}`}><BadgeCheck aria-label="Verified creator platform" size={16} /></span>}
                                </div>
                                {Boolean(note.creatorSubscriberCount) && <p className={`text-xs ${muted}`}>
                                    {note.creatorSubscriberCount?.toLocaleString("en-IN")} Orbix {note.creatorSubscriberCount === 1 ? "subscriber" : "subscribers"}
                                </p>}
                            </div>
                        </>}
                    </div>
                    <div className="flex shrink-0 items-center" role="group" aria-label={folderNotes ? "Folder actions" : "Note actions"}>
                        <motion.button type="button" className={secondary} aria-label={saveLabel} title={likeCount ? `${saveLabel} · ${likeCount} likes` : saveLabel}
                            disabled={liking || (!preview && !onLike)} aria-pressed={Boolean(liked)} whileTap={reduced ? undefined : { scale: 0.95 }}
                            onClick={preview ? () => toast.info("Likes are disabled in Buyer Preview.") : onLike}>
                            <Heart size={18} aria-hidden="true" fill={liked ? "currentColor" : "none"} />
                        </motion.button>
                        <motion.button type="button" className={secondary} aria-label={`Share ${item}`} title={`Share ${item}`} disabled={!preview && !onShare}
                            whileTap={reduced ? undefined : { scale: 0.95 }} onClick={preview ? () => toast.info("Sharing is disabled in Buyer Preview.") : onShare}>
                            <Share2 size={17} aria-hidden="true" />
                        </motion.button>
                    </div>
                </div>
                {feedback}
            </header>
            {(intro || format) && <div className="order-3 min-w-0 space-y-2.5 lg:mt-3">
                {intro && <p className={`line-clamp-3 break-words text-sm leading-relaxed ${muted}`}>{intro}</p>}
                {format && <p className={`flex items-center gap-1.5 text-xs ${muted}`}><FileText size={15} aria-hidden="true" />{format}</p>}
            </div>}
            {purchase && <div className="order-4 min-w-0 lg:mt-5">
                <MarketplacePurchaseAction purchase={purchase} mobileDock={marketplace} />
            </div>}
            <div className="orbix-note-disclosures order-5 min-w-0 divide-y divide-black/10 border-t border-black/10 dark:divide-white/15 dark:border-white/15 lg:mt-4">
                {note.description && <NoteDisclosure title={folderNotes ? "About this folder" : "About these notes"} showReadLabel>
                    <div className="min-w-0 overflow-x-auto break-words dark:rounded-xl dark:bg-white dark:px-3 dark:text-black [&_h3]:!text-base [&_h3]:!font-semibold [&_h4]:!text-sm [&_h4]:!font-medium [&_h5]:!text-sm [&_h6]:!text-sm [&_h5]:!normal-case [&_h6]:!normal-case">
                        <Suspense fallback={<p role="status" className="py-2 text-sm">Loading description…</p>}>
                            <Markdown content={note.description} allowRawHtml={false} headingOffset={2} headingAnchors={false} />
                        </Suspense>
                    </div>
                    {updated && <p className={`pt-2 text-xs ${muted}`}>Updated <time dateTime={note.updatedAt}>{updated}</time></p>}
                </NoteDisclosure>}
                {purchase && <NoteDisclosure title="Purchase & access details">
                    <div className={`space-y-2 text-sm leading-relaxed ${muted}`}>
                        <p>{purchase.purchased ? "Choose Continue reading to open your notes." : "The displayed price is the total Orbix charges for this one-time purchase. Once payment is verified, open the listing to continue reading."}</p>
                        <Link to="/terms" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center font-medium underline underline-offset-2 focus-visible:outline">Orbix Terms &amp; Conditions</Link>
                    </div>
                </NoteDisclosure>}
            </div>
        </div>
        <section aria-label={folderNotes ? "Included notes" : "Document sample"} className="order-2 min-w-0 space-y-3 lg:col-start-1 lg:row-start-1">
            {sampleFeedback}
            {folderNotes ? <div className="min-w-0 rounded-xl bg-[#f0efea] p-4 dark:bg-neo-darkCard sm:p-5">
                <h3 className="text-sm font-semibold">Included notes ({folderNotes.length})</h3>
                {folderNotes.length > 0 ? <ul className="mt-3 divide-y divide-black/10 dark:divide-white/15">
                    {folderNotes.map(entry => <li key={entry.id} className="flex items-start gap-3 py-3 text-sm">
                        <FileText size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1 break-words font-medium">{entry.title}</span>
                        {entry.format && <span className={`shrink-0 text-xs ${muted}`}>{entry.format.toUpperCase()}</span>}
                    </li>)}
                </ul> : <p className={`mt-2 text-sm ${muted}`}>No published notes in this folder yet.</p>}
            </div> : pageCount > 0 && pageUrl
                ? <NoteDocumentViewer key={pageUrl(1)} sample pageCount={pageCount} pageUrl={pageUrl} />
                : <div className="min-w-0 rounded-xl bg-[#f0efea] p-4 dark:bg-neo-darkCard">
                    <h2 className="text-sm font-medium">{note.sample ? "Free sample excerpt" : "Document preview"}</h2>
                    {note.sample
                        ? <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">{note.sample}</p>
                        : !sampleFeedback && <p className={`mt-2 text-sm ${muted}`}>{preview ? "Scan and upload a document to preview its pages." : "Sample pages are unavailable."}</p>}
                </div>}
        </section>
    </div>;
}

export function MarketplacePurchaseAction({ purchase, mobileDock = false, comparison }: {
    purchase: BuyerCheckout; mobileDock?: boolean; comparison?: ReactNode;
}) {
    const reduced = useReducedMotion();
    const priceLabel = purchase.pricePaise == null ? null : notePrice.format(purchase.pricePaise / 100).replace(/\.00$/, "");
    const fixed = mobileDock ? "bottom-[var(--mobile-dock-clearance)] rounded-xl mx-3 border shadow-sm" : "bottom-0 border-t pb-[env(safe-area-inset-bottom)]";
    return <section aria-label="Purchase options" data-note-purchase>
        <div className={`fixed inset-x-0 z-30 flex items-center gap-3 border-black/15 bg-white p-2 dark:border-white/15 dark:bg-neo-darkCard sm:px-4 lg:static lg:m-0 lg:block lg:space-y-2.5 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:dark:bg-transparent ${fixed}`}>
            {priceLabel && !purchase.purchased && <div className="shrink-0">
                <p className={`hidden text-xs lg:block ${muted}`}>One-time purchase</p>
                <div className="flex flex-wrap items-baseline gap-x-3">
                    <p className="whitespace-nowrap text-lg font-black leading-tight tracking-tight tabular-nums lg:mt-1 lg:text-3xl">{priceLabel}</p>
                    {comparison && <div className="hidden text-sm lg:block">{comparison}</div>}
                </div>
            </div>}
            <motion.button type="button" className={primary} disabled={purchase.disabled || purchase.busy} aria-busy={purchase.busy}
                onClick={purchase.onPurchase} whileTap={reduced ? undefined : { scale: 0.98 }} transition={{ duration: reduced ? 0 : 0.15 }}>
                <span aria-live="polite">{purchase.label}</span>
                {!purchase.disabled && <ArrowRight aria-hidden="true" className="size-4 shrink-0" />}
            </motion.button>
        </div>
        <div className={`space-y-1.5 text-xs leading-relaxed ${muted} lg:mt-3`}>
            {!purchase.purchased && comparison && <div className="lg:hidden">{comparison}</div>}
            {!purchase.purchased && purchase.ready && !purchase.disabled && <p className="flex items-center gap-1.5">
                <ShieldCheck size={15} className="shrink-0" aria-hidden="true" /> Razorpay checkout · Access after verification
            </p>}
            <p>Read in Orbix · No downloads</p>
            {purchase.notice && <p role="status" className="font-medium">{purchase.notice}</p>}
            {purchase.onRecover && <button type="button" className="min-h-9 rounded-lg border border-current/25 px-3 font-medium hover:bg-black/5 focus-visible:outline dark:hover:bg-white/10"
                onClick={purchase.onRecover} disabled={purchase.busy}>{purchase.recoverLabel ?? "Try again"}</button>}
        </div>
    </section>;
}

function NoteDisclosure({ title, children, showReadLabel }: { title: string; children: ReactNode; showReadLabel?: boolean }) {
    const [opened, setOpened] = useState(false);
    const [visited, setVisited] = useState(false);
    const reduced = useReducedMotion();
    const content = useId();
    return <section className="min-w-0">
        <button type="button" aria-expanded={opened} aria-controls={content}
            onClick={() => { setVisited(true); setOpened(!opened); }}
            className="flex min-h-12 w-full items-center justify-between gap-2 text-left text-sm font-medium focus-visible:-outline-offset-2 focus-visible:outline sm:text-base">
            {title}
            <span className="flex shrink-0 items-center gap-1.5">
                {showReadLabel && <span className={`text-xs font-normal ${muted}`}>{opened ? "Read less" : "Read more"}</span>}
                <motion.span animate={{ rotate: opened ? 180 : 0 }} transition={{ duration: reduced ? 0 : 0.16 }}><ChevronDown size={16} aria-hidden="true" /></motion.span>
            </span>
        </button>
        <motion.div id={content} initial={false} animate={{ gridTemplateRows: opened ? "1fr" : "0fr", opacity: opened ? 1 : 0 }}
            transition={{ duration: reduced ? 0 : 0.24, ease: "easeOut" }} inert={!opened} className="grid min-w-0">
            <div className="min-h-0 min-w-0 overflow-hidden">
                {visited && <div className="min-w-0 pb-3">{children}</div>}
            </div>
        </motion.div>
    </section>;
}
