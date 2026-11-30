import { useState, type ReactNode } from "react";
import { BookOpen, Heart, Share2 } from "lucide-react";
import type { NoteDetails } from "../../../../shared/educatorNotes";
import { ClubMarkdownRenderer } from "../Club/Profile/ClubMarkdownRenderer";

export const notePrice = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const action = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border-2 border-black bg-white px-3 text-sm font-bold hover:bg-[#FAF6EE] focus-visible:outline focus-visible:outline-offset-4 disabled:opacity-50";

export function NoteBuyerView({ note, previewPageCount, pageUrl, creatorName, preview, liked, likeCount, liking, onLike, onShare, feedback }: {
    note: Omit<NoteDetails, "pricePaise"> & { pricePaise: number | null };
    previewPageCount: number;
    pageUrl: (page: number) => string;
    creatorName?: string;
    preview?: boolean;
    liked?: boolean;
    likeCount?: number;
    liking?: boolean;
    onLike?: () => void;
    onShare?: () => void;
    feedback?: ReactNode;
}) {
    const Title = preview ? "h3" : "h1";
    const Heading = preview ? "h4" : "h2";
    return <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
        <section className="min-w-0 space-y-5 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0px_#000] sm:p-6 lg:sticky lg:top-5 lg:max-h-[calc(100dvh-2.5rem)] lg:overflow-y-auto">
            <div className="space-y-2">
                <Title className="break-words text-2xl font-black sm:text-3xl">{note.title || "Untitled note"}</Title>
                {creatorName && <p className="break-words text-sm font-semibold text-neutral-700">By {creatorName}</p>}
                <dl className="grid gap-2 text-sm">
                    <div className="break-words"><dt className="inline font-bold">Subject </dt><dd className="inline">{note.subject}</dd></div>
                    {note.course && <div className="break-words"><dt className="inline font-bold">Course </dt><dd className="inline">{note.course}</dd></div>}
                </dl>
            </div>
            <section className="min-w-0 border-t border-black/15 pt-4">
                <Heading className="text-base font-black">About this note</Heading>
                {note.description
                    ? <ClubMarkdownRenderer content={note.description} className="break-words" allowRawHtml={false} />
                    : <p className="mt-2 text-sm text-neutral-600">Add a description to tell buyers what’s covered.</p>}
            </section>
            <div className="space-y-3 border-t border-black/15 pt-4">
                {note.pricePaise !== null && <span className="inline-block rounded-xl border-2 border-black bg-[#a2ff86] px-3 py-1.5 text-lg font-black">{notePrice.format(note.pricePaise / 100)}</span>}
                <p className="text-sm text-neutral-700">Full-note purchases aren’t available yet.</p>
                <div className="flex flex-wrap gap-2">
                    <button type="button" className={action} disabled={preview || liking} aria-pressed={Boolean(liked)} onClick={onLike}>
                        <Heart size={16} aria-hidden="true" fill={liked ? "currentColor" : "none"} /> {liked ? "Liked" : "Like"}{likeCount ? ` · ${likeCount}` : ""}
                    </button>
                    <button type="button" className={action} disabled={preview} onClick={onShare}>
                        <Share2 size={16} aria-hidden="true" /> Share
                    </button>
                </div>
                {feedback}
            </div>
        </section>
        <section className="min-w-0 space-y-4 rounded-2xl border-2 border-black bg-[#FAF6EE] p-4 shadow-[3px_3px_0px_#000] sm:p-6">
            <header className="flex flex-wrap items-center justify-between gap-2">
                <Heading className="inline-flex items-center gap-2 text-lg font-black"><BookOpen size={19} aria-hidden="true" /> Free preview</Heading>
                {previewPageCount > 0 && <span className="text-sm font-semibold">{previewPageCount} {previewPageCount === 1 ? "page" : "pages"}</span>}
            </header>
            {previewPageCount > 0 && <ol className="space-y-4">
                {Array.from({ length: previewPageCount }, (_, index) => <li key={index}>
                    <PreviewPage url={pageUrl(index + 1)} page={index + 1} />
                </li>)}
            </ol>}
            {note.sample && <div className="space-y-1 rounded-xl border border-black/20 bg-white p-3">
                <p className="text-sm font-bold">Sample excerpt</p>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{note.sample}</p>
            </div>}
            {!note.sample && previewPageCount === 0 && <p className="text-sm text-neutral-700">
                {preview ? "Upload a multi-page PDF or add a sample excerpt to show buyers a preview." : "A preview is unavailable."}
            </p>}
        </section>
    </div>;
}

function PreviewPage({ url, page }: { url: string; page: number }) {
    const [failed, setFailed] = useState(false);
    return <figure className="space-y-1">
        {failed
            ? <p className="rounded-xl border bg-white p-3 text-sm">This page could not be loaded.{" "}
                <button className="font-bold underline" type="button" onClick={() => setFailed(false)}>Retry</button>
            </p>
            : <img src={url} alt={`Note preview page ${page}`} loading={page === 1 ? "eager" : "lazy"}
                className="mx-auto block w-full rounded-lg border border-black/15 bg-white" onError={() => setFailed(true)} />}
        <figcaption className="text-center text-xs text-neutral-600">Page {page}</figcaption>
    </figure>;
}
