import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, FileText } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { notePublicPath, type PublicNote, type PublicNoteListing } from "../../../../shared/educatorNotes";
import { apiFetch, buildApiUrl } from "../../api/apiClient";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { NoteCheckout } from "./NoteCheckout";
import { NoteBuyerView, notePrice } from "./NoteBuyerView";

const notesApi = "/educators/marketplace/notes";
const navigation = "inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-white px-3 text-sm font-bold hover:bg-[#FFF8DB]";

export default function NotesMarketplacePage() {
    const { noteId } = useParams();
    return <main className="min-h-dvh bg-[#FAF6EE] px-4 py-5 text-neutral-900 sm:px-7 lg:px-10">
        {noteId ? <NotePage key={noteId} id={noteId} /> : <MarketplaceIndex />}
    </main>;
}

function NotePage({ id }: { id: string }) {
    const endpoint = `${notesApi}/${encodeURIComponent(id)}`;
    const [note, setNote] = useState<PublicNote | null>(null);
    const [loadError, setLoadError] = useState("");
    const [retry, setRetry] = useState(0);
    const [liking, setLiking] = useState(false);
    const [feedback, setFeedback] = useState("");
    const [signIn, setSignIn] = useState(false);
    const [showLink, setShowLink] = useState(false);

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
        setFeedback("");
        setSignIn(false);
        try {
            const reaction = await apiFetch<Pick<PublicNote, "liked" | "likeCount">>(`${endpoint}/like`, {
                method: "POST", headers: { "X-Orbix-Educator": "1" }, body: JSON.stringify({ liked: !note.liked }),
            });
            setNote(current => current ? { ...current, ...reaction } : current);
        } catch (error) {
            const status = (error as { status?: number }).status;
            if (status === 401) setSignIn(true);
            else setFeedback(status === 403 ? "Likes are available to Personal accounts." : "Couldn’t save your like. Try again.");
        } finally {
            setLiking(false);
        }
    }

    async function share() {
        if (!note) return;
        const url = new URL(notePublicPath(id), window.location.origin).href;
        setFeedback("");
        setShowLink(false);
        try {
            if (navigator.share) await navigator.share({ title: note.title, url });
            else {
                await navigator.clipboard.writeText(url);
                setFeedback("Note link copied.");
            }
        } catch (error) {
            if (!(error instanceof DOMException && error.name === "AbortError")) setShowLink(true);
        }
    }

    return <div className="space-y-5">
        <nav aria-label="Notes"><Link to="/notes" className={navigation}><ArrowLeft size={16} aria-hidden="true" /> Notes Marketplace</Link></nav>
        {note
            ? <>
                <NoteBuyerView note={note} creatorName={note.creatorName} previewPageCount={note.previewPageCount}
                    pageUrl={page => buildApiUrl(`${endpoint}/preview/${page}`)}
                    checkout={<NoteCheckout id={id} endpoint={endpoint} pricePaise={note.pricePaise} />}
                    liked={note.liked} likeCount={note.likeCount} liking={liking}
                    onLike={() => void toggleLike()} onShare={() => void share()} feedback={<>
                        {feedback && <p role="status" className="text-sm">{feedback}</p>}
                        {signIn && <p className="text-sm" role="status"><Link className="font-bold underline" to={`/auth/signin?redirect=${encodeURIComponent(notePublicPath(id))}`}>Sign in with a Personal account</Link> to like this note.</p>}
                        {showLink && <label className="block text-sm font-bold">Copy this note link
                            <input readOnly className="mt-2 w-full rounded-lg border-2 border-black bg-white p-2 font-normal"
                                value={new URL(notePublicPath(id), window.location.origin).href} onFocus={event => event.currentTarget.select()} />
                        </label>}
                    </>} />
            </>
            : loadError
                ? <div className="space-y-2"><p role="alert">{loadError}</p>
                    <NoteCheckout id={id} endpoint={endpoint} />
                    <button className={navigation} type="button" onClick={() => { setLoadError(""); setRetry(value => value + 1); }}>Try again</button>
                </div>
                : <div className="flex min-h-48"><WorkspacePanelLoader label="Loading note…" /></div>}
    </div>;
}

function MarketplaceIndex() {
    const [params] = useSearchParams();
    const requested = params.get("page") ?? "";
    const page = /^\d{1,4}$/.test(requested) ? Math.min(1000, Math.max(1, Number(requested))) : 1;
    return <section className="mx-auto max-w-screen-xl space-y-5">
        <h1 className="text-3xl font-black">Notes Marketplace</h1>
        <MarketplaceListings key={page} page={page} />
    </section>;
}

function MarketplaceListings({ page }: { page: number }) {
    const [result, setResult] = useState<{ notes: PublicNoteListing[]; hasMore: boolean } | null>(null);
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<{ notes: PublicNoteListing[]; hasMore: boolean }>(notesApi, { params: { page }, signal: controller.signal })
            .then(data => { if (!controller.signal.aborted) setResult(data); })
            .catch(() => { if (!controller.signal.aborted) setError(true); });
        return () => controller.abort();
    }, [page, retry]);

    if (error) return <div className="space-y-2" role="alert"><p>Couldn’t load the marketplace. Try again.</p>
        <button type="button" className={navigation} onClick={() => { setError(false); setRetry(value => value + 1); }}>Try again</button>
    </div>;
    if (!result) return <div className="flex min-h-48"><WorkspacePanelLoader label="Loading notes…" /></div>;

    return <>
        {result.notes.length > 0 ? <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {result.notes.map(note => <li key={note.id} className="min-w-0">
                <Link to={notePublicPath(note.id)} className="flex h-full flex-col items-start gap-2 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0px_#000] hover:bg-[#FFF8DB]">
                    <FileText size={22} aria-hidden="true" />
                    <h2 className="break-words text-lg font-black">{note.title}</h2>
                    <p className="break-words text-sm">{[note.subject, note.course].filter(Boolean).join(" · ")}</p>
                    <p className="break-words text-sm text-neutral-700">By {note.creatorName}</p>
                    <div className="mt-auto flex flex-wrap gap-2 pt-2 text-sm font-bold">
                        <span className="rounded-lg border border-black bg-[#a2ff86] px-2 py-1">{notePrice.format(note.pricePaise / 100)}</span>
                        {note.previewPageCount > 0 && <span className="rounded-lg border border-black px-2 py-1">{note.previewPageCount}-page preview</span>}
                    </div>
                </Link>
            </li>)}
        </ul> : <p className="text-sm">There are no published notes on this page.</p>}
        {(page > 1 || (result.hasMore && page < 1000)) && <nav className="flex flex-wrap gap-3" aria-label="Marketplace pages">
            {page > 1 && <Link to={page === 2 ? "/notes" : `/notes?page=${page - 1}`} className={navigation}><ArrowLeft size={16} aria-hidden="true" /> Previous</Link>}
            {result.hasMore && page < 1000 && <Link to={`/notes?page=${page + 1}`} className={navigation}>Next <ArrowRight size={16} aria-hidden="true" /></Link>}
        </nav>}
    </>;
}
