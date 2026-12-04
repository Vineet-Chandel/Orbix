import { useEffect, useState } from "react";
import { ArrowLeft, BookOpen, RefreshCw } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { notePublicPath, noteReaderPath } from "../../../../shared/educatorNotes";
import { apiFetch, buildApiUrl } from "../../api/apiClient";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { NoteDocumentViewer } from "./NoteDocumentViewer";
import { NotesWorkspaceFrame, NotesWorkspaceHeader } from "./NotesWorkspaceFrame";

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
            .then((result) => {
                if (!controller.signal.aborted) setDetails(result);
            })
            .catch((failure) => {
                if (!controller.signal.aborted) setError(failure);
            });
        return () => controller.abort();
    }, [endpoint, attempt]);

    return (
        <NotesWorkspaceFrame ariaLabel="Orbix Purchased Note Reader">
            <NotesWorkspaceHeader
                activeTab="library"
                viewerMode="personal"
                backHref={notePublicPath(id)}
                backLabel="Back to note"
            />
            <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Link to="/my-notes?tab=my-notes">
                        <OrbixButton type="button" variant="white" size="sm" icon={BookOpen}>
                            My Notes Library
                        </OrbixButton>
                    </Link>
                    <Link to={notePublicPath(id)}>
                        <OrbixButton type="button" variant="white" size="sm" icon={ArrowLeft}>
                            Listing Details
                        </OrbixButton>
                    </Link>
                </div>

                {details ? (
                    <div className="space-y-4">
                        <h2 className="break-words text-xl font-semibold sm:text-3xl">{details.title}</h2>
                        <section className="min-w-0 rounded-2xl border-2 border-black bg-white p-2.5 shadow-[3px_3px_0px_#000] dark:border-neo-darkBorder dark:bg-neo-darkCard sm:p-4">
                            <NoteDocumentViewer
                                authenticated
                                pageCount={details.pageCount}
                                pageUrl={(page) => buildApiUrl(`${endpoint}/${page}`)}
                            />
                        </section>
                    </div>
                ) : error ? (
                    <div className="space-y-3 rounded-2xl border-2 border-black bg-white p-6 shadow-[4px_4px_0_#000]" role="status">
                        <p className="text-sm font-bold text-[#B41439]">
                            {error.status === 404
                                ? "This document is unavailable for this account."
                                : "Couldn’t open the reader."}
                        </p>
                        {error.status === 401 || error.status === 403 ? (
                            <Link
                                className="inline-block font-bold underline"
                                to={`/auth/signin?tab=personal&redirect=${encodeURIComponent(noteReaderPath(id))}`}
                            >
                                Sign in with a Personal account
                            </Link>
                        ) : (
                            error.status !== 404 && (
                                <OrbixButton
                                    type="button"
                                    variant="white"
                                    size="sm"
                                    icon={RefreshCw}
                                    onClick={() => {
                                        setError(null);
                                        setAttempt((value) => value + 1);
                                    }}
                                >
                                    Retry reader
                                </OrbixButton>
                            )
                        )}
                    </div>
                ) : (
                    <div
                        role="status"
                        className="h-80 rounded-2xl border-2 border-black bg-white shadow-[4px_4px_0_#000] motion-safe:animate-pulse"
                    >
                        <span className="sr-only">Opening reader</span>
                    </div>
                )}
            </div>
        </NotesWorkspaceFrame>
    );
}
