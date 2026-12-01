import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { notePublicPath, noteReaderPath } from "../../../../shared/educatorNotes";
import { apiFetch, buildApiUrl } from "../../api/apiClient";
import { NoteDocumentViewer } from "./NoteDocumentViewer";

type DocumentDetails = { title: string; pageCount: number };

export default function NoteReaderPage() {
    const { noteId } = useParams();
    return noteId ? <NoteReader key={noteId} id={noteId} /> : null;
}

function NoteReader({ id }: { id: string }) {
    const [details, setDetails] = useState<DocumentDetails | null>(null);
    const [error, setError] = useState<{ status?: number } | null>(null);
    const [attempt, setAttempt] = useState(0);
    const endpoint = `/educators/marketplace/notes/${encodeURIComponent(id)}/read`;

    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<DocumentDetails>(endpoint, { signal: controller.signal })
            .then(result => { if (!controller.signal.aborted) setDetails(result); })
            .catch(failure => { if (!controller.signal.aborted) setError(failure); });
        return () => controller.abort();
    }, [endpoint, attempt]);

    return <main className="min-h-dvh bg-[#FAF6EE] p-3 text-neutral-900 dark:bg-neo-darkBg dark:text-white sm:p-6">
        <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex flex-wrap items-center gap-4">
                <Link className="inline-flex min-h-11 items-center gap-2 font-bold underline-offset-4 hover:underline focus-visible:outline" to={notePublicPath(id)}>
                    <ArrowLeft size={17} aria-hidden="true" /> Back to note
                </Link>
                <Link className="inline-flex min-h-11 items-center gap-2 font-bold text-neutral-700 underline-offset-4 hover:text-black hover:underline focus-visible:outline" to="/my-notes">
                    My Notes Library
                </Link>
            </div>
            {details ? <>
                <h1 className="break-words text-xl font-black sm:text-3xl">{details.title}</h1>
                <section className="min-w-0 rounded-2xl border-2 border-black bg-white p-2.5 shadow-[3px_3px_0px_#000] dark:border-neo-darkBorder dark:bg-neo-darkCard sm:p-4">
                    <NoteDocumentViewer authenticated pageCount={details.pageCount} pageUrl={page => buildApiUrl(`${endpoint}/${page}`)} />
                </section>
            </> : error ? <div className="space-y-2" role="status">
                <p>{error.status === 404 ? "This document is unavailable for this account." : "Couldn’t open the reader."}</p>
                {error.status === 401 || error.status === 403
                    ? <Link className="font-bold underline" to={`/auth/signin?tab=personal&redirect=${encodeURIComponent(noteReaderPath(id))}`}>Sign in with a Personal account</Link>
                    : error.status !== 404 && <button type="button" className="min-h-11 font-bold underline" onClick={() => { setError(null); setAttempt(value => value + 1); }}>Retry reader</button>}
            </div> : <div role="status" className="h-80 rounded-2xl border border-black/15 bg-white motion-safe:animate-pulse dark:bg-neo-darkCard"><span className="sr-only">Opening reader</span></div>}
        </div>
    </main>;
}
