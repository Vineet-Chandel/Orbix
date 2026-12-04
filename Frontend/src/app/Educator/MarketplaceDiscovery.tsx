import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Search, SlidersHorizontal, X } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { useNavigate, useSearchParams } from "react-router-dom";
import { noteFolderPublicPath, notePublicPath, type MarketplaceNotesPage } from "../../../../shared/educatorNotes";
import { educatorPublicPath } from "../../../../shared/educatorWorkspace";
import { useAppSelector } from "../../store";
import { NeoSelect } from "../../components/NeoSelect";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { MarketplaceCreatorCards } from "./MarketplaceCreatorsSection";
import {
    MarketplaceEmpty, MarketplaceFolderCards, MarketplaceNoteCards,
} from "./MarketplaceProducts";
import { collectionGrid, marketplaceFocus, marketplaceGrid, marketplaceSectionTitle } from "./noteCatalogueHelpers";
import { useProductNavigationState } from "./marketplaceNavigation";
import {
    useLazyMarketplaceNotesQuery, useMarketplaceCreatorsQuery, useLazyMarketplaceFoldersQuery, useMarketplaceFoldersQuery, useMarketplaceNotesQuery,
} from "./marketplaceQueries";

const emptyPage: MarketplaceNotesPage = { notes: [], hasMore: false };
const filters = ["q", "subject", "course", "format", "sort", "minPrice", "maxPrice", "kind"] as const;
type Filter = typeof filters[number];
type Suggestion = { label: string; type: string } & ({ href: string } | { subject: string });

const filterClass = `min-h-11 rounded-xl border border-black/15 bg-white px-3.5 text-sm font-semibold text-neutral-900 hover:bg-[#fff6d6] dark:border-white/20 dark:bg-neo-darkCard dark:text-white dark:hover:bg-white/10 ${marketplaceFocus}`;

function DiscoverySearch({ query, suggestions, busy, onSearch, onSubject, filterOpen, setFilterOpen }: {
    query: string; suggestions: Suggestion[]; busy: boolean; onSearch: (next: string) => void; onSubject: (subject: string) => void;
    filterOpen: boolean; setFilterOpen: (value: boolean) => void;
}) {
    const [draft, setDraft] = useState(query);
    const [previousQuery, setPreviousQuery] = useState(query);
    const [index, setIndex] = useState(-1);
    const [focused, setFocused] = useState(false);
    const list = useId();
    const navigate = useNavigate();
    const state = useProductNavigationState();
    if (query !== previousQuery) {
        setPreviousQuery(query);
        setDraft(query);
        setIndex(-1);
    }

    useEffect(() => {
        if (draft.trim() === query) return;
        const timer = window.setTimeout(() => onSearch(draft.trim()), 280);
        return () => window.clearTimeout(timer);
    }, [draft, onSearch, query]);

    const show = focused && draft.trim().length >= 2 && draft.trim() === query && (busy || suggestions.length > 0);
    const selected = index >= 0 && index < suggestions.length ? index : -1;

    function choose(item: Suggestion) {
        setFocused(false);
        setIndex(-1);
        if ("href" in item) void navigate(item.href, { state });
        else onSubject(item.subject);
    }

    return <div className="flex min-w-0 gap-2 sm:gap-3">
        <form role="search" className="relative min-w-0 flex-1" onSubmit={event => {
            event.preventDefault();
            if (show && selected >= 0) choose(suggestions[selected]!);
            else {
                onSearch(draft.trim());
                setFocused(false);
            }
        }}>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-neutral-500 sm:left-4" aria-hidden="true" />
            <input role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={show} aria-controls={show ? list : undefined}
                aria-activedescendant={show && selected >= 0 ? `${list}-${selected}` : undefined}
                aria-label="Search Notes Marketplace" placeholder="Search topics, notes or creators" value={draft} maxLength={120}
                className="h-12 w-full rounded-xl border border-black/15 bg-white pl-10 pr-11 text-sm text-neutral-950 outline-none placeholder:text-neutral-500 focus:border-black focus:ring-2 focus:ring-[#a2ff86] dark:border-white/20 dark:bg-neo-darkCard dark:text-white dark:placeholder:text-neutral-300 sm:h-14 sm:pl-12 sm:text-base"
                onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setIndex(-1); }}
                onChange={event => { setDraft(event.target.value); setIndex(-1); setFocused(true); }}
                onKeyDown={event => {
                    if (event.key === "Escape") { setFocused(false); setIndex(-1); }
                    if (!suggestions.length || draft.trim() !== query || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
                    event.preventDefault();
                    setFocused(true);
                    setIndex(event.key === "ArrowDown"
                        ? (selected + 1) % suggestions.length
                        : (selected <= 0 ? suggestions.length - 1 : selected - 1));
                }} />
            {draft && <button type="button" aria-label="Clear search" className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg hover:bg-black/5 focus-visible:outline dark:hover:bg-white/10"
                onClick={() => { setDraft(""); onSearch(""); }}><X size={16} aria-hidden="true" /></button>}
            {show && <ul id={list} role="listbox" aria-label="Search suggestions" aria-busy={busy}
                className="absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-xl border border-black/15 bg-white p-1.5 shadow-lg dark:border-white/20 dark:bg-neo-darkCard">
                {busy ? <li role="presentation" className="p-2 text-sm" aria-hidden="true">Finding matches…</li> : suggestions.map((item, position) => <li
                    id={`${list}-${position}`} role="option" aria-selected={position === selected} key={`${item.type}:${item.label}:${position}`}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm hover:bg-[#efffdf] hover:text-black ${position === selected ? "bg-[#efffdf] text-black" : ""}`}
                    onPointerDown={event => event.preventDefault()} onClick={() => choose(item)}>
                    <span className="truncate">{item.label}</span><span className="shrink-0 text-xs opacity-75">{item.type}</span>
                </li>)}
            </ul>}
        </form>
        <button type="button" aria-label="Advanced filters" aria-expanded={filterOpen} aria-controls="marketplace-filters"
            className={`inline-flex shrink-0 items-center gap-2 ${filterClass}`} onClick={() => setFilterOpen(!filterOpen)}>
            <SlidersHorizontal size={17} aria-hidden="true" /><span className="hidden sm:inline">Filters</span>
        </button>
    </div>;
}

const selectOptions = (first: string, values: string[]) => [{ value: "", label: first }, ...values.map(value => ({ value, label: value }))];
function FilterPanel({ params, courses, onChange, onReset }: {
    params: URLSearchParams; courses: string[]; onChange: (key: Filter, value: string) => void; onReset: () => void;
}) {
    return <div id="marketplace-filters" className="grid gap-3 rounded-2xl border border-black/10 bg-white p-3 sm:grid-cols-2 sm:p-4 dark:border-white/15 dark:bg-neo-darkCard lg:grid-cols-3">
        {([
            ["kind", "Product type", [{ value: "", label: "All products" }, { value: "notes", label: "Notes" }, { value: "folders", label: "Collections" }]],
            ["course", "Course", selectOptions("Any course", [...new Set([...courses, params.get("course") ?? ""].filter(Boolean))])],
            ["format", "Document format", [{ value: "", label: "Any document format" }, ...["pdf", "doc", "docx"].map(value => ({ value, label: value.toUpperCase() }))]],
            ["sort", "Sort products", [{ value: "", label: "Recently published" }, { value: "price-asc", label: "Price low to high" }, { value: "price-desc", label: "Price high to low" }]],
        ] as const).map(([key, label, options]) => <NeoSelect key={key} aria-label={label} value={params.get(key) ?? ""}
            options={[...options]} onChange={value => onChange(key, value)} placement="bottom" portal size="sm"
            triggerClassName="!min-h-11 !border !border-black/15 !bg-white !shadow-none"
            dropdownClassName="!border !border-black/15 !shadow-lg" />)}
        <div className="flex min-w-0 gap-2">
            {(["minPrice", "maxPrice"] as const).map((key, index) => <label key={key} className="min-w-0 flex-1">
                <span className="sr-only">{index ? "Maximum price in rupees" : "Minimum price in rupees"}</span>
                <input type="number" min={0} max={100000} step={1} placeholder={index ? "Max ₹" : "Min ₹"}
                    value={params.get(key) ?? ""} onChange={event => onChange(key, event.target.value)}
                    className={`w-full appearance-none ${filterClass}`} />
            </label>)}
        </div>
        <button type="button" className={filterClass} onClick={onReset}>Reset filters</button>
    </div>;
}

export function MarketplaceCatalogueContent({ page, onPageChange, ownedNoteIds, ownedFolderIds }: {
    page: number; onPageChange: (nextPage: number) => void; ownedNoteIds?: Set<string>; ownedFolderIds?: Set<string>;
}) {
    const [params, setParams] = useSearchParams();
    const viewer = useAppSelector(state => state.user.user?.accountType === "personal" ? state.user.user.id : undefined);
    const reduced = useReducedMotion();
    const category = useId();
    const [filterOpen, setFilterOpen] = useState(false);
    const [query, subject, course, format, sort, min, max, rawKind] = filters.map(key => params.get(key)?.slice(0, 120) ?? "") as
        [string, string, string, string, string, string, string, string];
    const kind = rawKind === "folders" || rawKind === "notes" ? rawKind : "";
    const minPrice = /^\d{1,6}$/.test(min) ? Number(min) * 100 : undefined;
    const maxPrice = /^\d{1,6}$/.test(max) ? Number(max) * 100 : undefined;
    const filtered = Boolean(query || subject || course || format || sort || min || max);
    const initial = page === 1 && !filtered;
    const identity = viewer ?? "creator";
    const { data: first, isError: initialError, refetch: refetchFirst } = useMarketplaceNotesQuery({ page: 1, facets: true, viewer: identity },
        { refetchOnMountOrArgChange: 45 });
    const [loadNotes, notesQuery] = useLazyMarketplaceNotesQuery();
    const showCollections = page === 1 && kind !== "notes";
    const defaultBundles = useMarketplaceFoldersQuery(undefined, { skip: !showCollections || filtered, refetchOnMountOrArgChange: 45 });
    const [loadBundles, filteredBundles] = useLazyMarketplaceFoldersQuery();
    const bundleRequest = useMemo(() => ({ q: query || undefined, subject: subject || undefined, course: course || undefined,
        format: format || undefined, sort: sort || undefined, minPrice, maxPrice }), [query, subject, course, format, sort, minPrice, maxPrice]);
    useEffect(() => {
        if (!showCollections || !filtered) return;
        const pending = loadBundles(bundleRequest, true);
        return () => pending.abort();
    }, [bundleRequest, filtered, loadBundles, showCollections]);
    const bundleArgs = filteredBundles.originalArgs;
    const isBundleCurrent = bundleArgs && Object.entries(bundleRequest).every(([key, value]) => bundleArgs[key as keyof typeof bundleArgs] === value);
    const bundles = filtered ? isBundleCurrent ? filteredBundles.currentData : undefined : defaultBundles.data;
    const bundlesError = showCollections && (filtered ? isBundleCurrent && filteredBundles.isError : defaultBundles.isError);
    const bundlesLoading = showCollections && (filtered ? !isBundleCurrent || filteredBundles.isFetching : defaultBundles.isLoading);
    const { data: directory, isError: directoryError, refetch: refetchCreators, isLoading: creatorsLoading } = useMarketplaceCreatorsQuery(undefined, { refetchOnMountOrArgChange: 45 });
    const request = useMemo(() => ({ page, q: query || undefined, subject: subject || undefined, course: course || undefined,
        format: format || undefined, sort: sort || undefined, minPrice, maxPrice, viewer: identity }),
        [page, query, subject, course, format, sort, minPrice, maxPrice, identity]);
    const requested = notesQuery.originalArgs;
    const isCurrent = requested && Object.entries(request).every(([key, value]) => requested[key as keyof typeof requested] === value);

    useEffect(() => {
        if (initial || kind === "folders") return;
        const pending = loadNotes(request, true);
        return () => pending.abort();
    }, [initial, kind, loadNotes, request]);

    const setFilter = useCallback((key: Filter, value: string) => {
        setParams(previous => {
            const next = new URLSearchParams(previous);
            if (value === (previous.get(key) ?? "")) return previous;
            if (value) next.set(key, value);
            else next.delete(key);
            next.delete("page");
            return next;
        }, { replace: true, preventScrollReset: true });
    }, [setParams]);
    const commitSearch = useCallback((value: string) => setFilter("q", value), [setFilter]);

    function reset() {
        const next = new URLSearchParams(params);
        filters.forEach(key => next.delete(key));
        next.delete("page");
        setParams(next, { replace: true });
    }

    const notePage = (initial ? first : isCurrent ? notesQuery.currentData : undefined) ?? emptyPage;
    const notesBusy = kind !== "folders" && (initial ? !first && !initialError : !isCurrent || notesQuery.isFetching);
    const notesError = kind !== "folders" && (initial ? initialError : Boolean(isCurrent && notesQuery.isError));
    const terms = query.toLowerCase().trim().split(/\s+/u).filter(Boolean);
    const matches = (...fields: Array<string | undefined>) => terms.every(term => fields.join(" ").toLowerCase().includes(term));
    const subjects = first?.subjects ?? [...new Set(first?.notes.map(note => note.subject))];
    const categories = [...new Set([...subjects, subject].filter(Boolean))];
    const collections = showCollections ? bundles?.folders ?? [] : [];
    const creators = kind || page > 1 || subject || course || format || min || max ? [] : (directory?.creators ?? [])
        .filter(creator => matches(creator.creatorName, creator.username, creator.bio)).slice(0, query ? 8 : 4);
    const visibleBundles = kind === "folders" || filtered ? collections : collections.slice(0, 3);
    const visibleNotes = kind === "folders" ? [] : notePage.notes;
    const suggestions: Suggestion[] = [
        ...categories.filter(label => query && label !== subject && matches(label)).slice(0, 2).map(label => ({ type: "Subject", label, subject: label })),
        ...visibleNotes.slice(0, 3).map(note => ({ type: "Note", label: note.title, href: ownedNoteIds?.has(note.id) ? `${notePublicPath(note.id)}/read` : notePublicPath(note.id) })),
        ...collections.slice(0, 2).map(folder => ({ type: "Collection", label: folder.name, href: noteFolderPublicPath(folder.id) })),
        ...creators.slice(0, 2).map(creator => ({ type: "Creator", label: creator.creatorName, href: educatorPublicPath(creator.publicId) })),
    ];
    const pending = notesBusy || (!kind && (bundlesLoading || creatorsLoading)) || (kind === "folders" && bundlesLoading);
    const failed = notesError || (kind !== "notes" && bundlesError) || (!kind && directoryError);
    const empty = !visibleNotes.length && !visibleBundles.length && !creators.length;

    return <div className="space-y-8 sm:space-y-10">
        <section aria-labelledby="marketplace-discovery" className="space-y-4">
            <div className="space-y-2">
                <h1 id="marketplace-discovery" className="max-w-3xl text-[1.8rem] font-semibold leading-[1.08] tracking-[-0.05em] sm:text-4xl lg:text-[2.75rem]">Find your next study companion.</h1>
                <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-300 sm:text-base">Explore study notes and collections from creators.</p>
            </div>
            <DiscoverySearch query={query} onSearch={commitSearch} suggestions={suggestions} busy={notesBusy || bundlesLoading}
                onSubject={value => {
                    setParams(previous => {
                        const next = new URLSearchParams(previous);
                        next.delete("q");
                        next.delete("page");
                        next.set("subject", value);
                        return next;
                    }, { replace: true });
                }}
                filterOpen={filterOpen} setFilterOpen={setFilterOpen} />
            {filterOpen && <FilterPanel params={params} courses={first?.courses ?? []} onChange={setFilter} onReset={reset} />}
            {categories.length > 0 && <nav aria-label="Browse subjects" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2 pt-1">
                {["", ...categories].map(label => <button type="button" key={label} aria-pressed={label === subject}
                    onClick={() => setFilter("subject", label)} title={label || undefined}
                    className={`relative isolate min-h-10 max-w-[72vw] shrink-0 truncate rounded-full border border-black/10 px-3.5 text-sm font-semibold dark:border-white/15 ${marketplaceFocus} ${label === subject ? "text-black" : "bg-white hover:bg-[#fff6d6] dark:bg-neo-darkCard dark:hover:bg-white/10"}`}>
                    {label === subject && <motion.span layoutId={category} transition={{ duration: reduced ? 0 : 0.2 }}
                        className="absolute inset-0 -z-10 rounded-full bg-[#a2ff86]" aria-hidden="true" />}
                    {label || "Explore all"}
                </button>)}
            </nav>}
        </section>
        <p className="sr-only" role="status">{pending ? "Loading notes marketplace" : `${visibleNotes.length} notes and ${visibleBundles.length} collections shown`}</p>
        {failed && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/10 bg-white p-4 text-sm dark:border-white/20 dark:bg-neo-darkCard">
            <p>Some study resources couldn’t load.</p>
            <OrbixButton variant="white" size="sm" shadow="none" onClick={() => {
                if (notesError) { if (initial) void refetchFirst(); else void loadNotes(request); }
                if (bundlesError) { if (filtered) void loadBundles(bundleRequest); else void defaultBundles.refetch(); }
                if (directoryError) void refetchCreators();
            }}>Try again</OrbixButton>
        </div>}
        {bundlesLoading && !filtered && page === 1 && <div aria-hidden="true" className={collectionGrid}>
            {[0, 1, 2].map(index => <div key={index} className="h-48 rounded-2xl bg-neutral-200/70 motion-safe:animate-pulse dark:bg-neo-darkCard" />)}
        </div>}
        {visibleBundles.length > 0 && <section aria-labelledby="marketplace-collections" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="marketplace-collections" className={marketplaceSectionTitle}>Explore collections</h2>
                {collections.length > visibleBundles.length && <button type="button" className={filterClass} onClick={() => setFilter("kind", "folders")}>View all collections</button>}
                {kind === "folders" && <button type="button" className={filterClass} onClick={() => setFilter("kind", "")}>All products</button>}
            </div>
            <MarketplaceFolderCards folders={visibleBundles} ownedIds={ownedFolderIds} shelf={!filtered && !kind} />
        </section>}
        {notesBusy && (empty || query) && <div aria-hidden="true" className={marketplaceGrid}>
            {[0, 1, 2, 3].map(index => <div key={index} className="h-52 rounded-2xl bg-neutral-200/60 motion-safe:animate-pulse dark:bg-neo-darkCard" />)}
        </div>}
        {visibleNotes.length > 0 && <section aria-labelledby="marketplace-notes" className="space-y-4" aria-busy={notesBusy}>
            <h2 id="marketplace-notes" className={marketplaceSectionTitle}>{filtered ? "Study notes" : "Discover study notes"}</h2>
            <MarketplaceNoteCards notes={visibleNotes} ownedIds={ownedNoteIds} viewer={viewer} />
        </section>}
        {kind !== "folders" && (page > 1 || notePage.hasMore) && <nav aria-label="Study note pages" className="flex flex-wrap items-center gap-2">
            {page > 1 && <OrbixButton size="sm" variant="white" shadow="none" icon={ArrowLeft} onClick={() => onPageChange(page - 1)}>Previous</OrbixButton>}
            <span className="px-2 text-sm tabular-nums">Page {page}</span>
            {notePage.hasMore && page < 1000 && <OrbixButton size="sm" variant="white" shadow="none" iconRight={ArrowRight} onClick={() => onPageChange(page + 1)}>More notes</OrbixButton>}
        </nav>}
        {creators.length > 0 && <section aria-labelledby="marketplace-creators" className="space-y-4 border-t border-black/10 pt-6 dark:border-white/15">
            <h2 id="marketplace-creators" className={marketplaceSectionTitle}>Meet the creators</h2>
            <MarketplaceCreatorCards creators={creators} creatorHref={educatorPublicPath} />
        </section>}
        {empty && !pending && !failed && <MarketplaceEmpty title={filtered || kind ? "No matching study resources" : "Study resources are coming soon"}>
            {(filtered || kind) && <button type="button" className={filterClass} onClick={reset}>Clear search and filters</button>}
        </MarketplaceEmpty>}
    </div>;
}
