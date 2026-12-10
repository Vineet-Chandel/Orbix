import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { X } from "lucide-react";

/**
 * Formats a platform/social URL into a concise display handle.
 */
export const getCleanDisplayHandle = (url: string, label?: string, platform?: string): string => {
    try {
        const clean = url.replace(/^https?:\/\//, "").replace(/\/$/, "");
        const lower = (platform || label || "").toLowerCase();

        if (lower.includes("github") || clean.includes("github.com/")) {
            const parts = clean.split("/");
            if (parts.length >= 2 && parts[1]) return `@${parts[1]}`;
        }
        if (lower.includes("leetcode") || clean.includes("leetcode.com/")) {
            const match = clean.match(/leetcode\.com\/(?:u\/)?([^\/?#]+)/);
            if (match && match[1]) return `@${match[1]}`;
        }
        if (lower.includes("linkedin") || clean.includes("linkedin.com/")) {
            const match = clean.match(/linkedin\.com\/in\/([^\/?#]+)/);
            if (match && match[1]) return `in/${match[1]}`;
        }
        if (lower.includes("codeforces") || clean.includes("codeforces.com/")) {
            const match = clean.match(/codeforces\.com\/profile\/([^\/?#]+)/);
            if (match && match[1]) return `@${match[1]}`;
        }
        if (lower.includes("twitter") || lower.includes("x.com") || clean.includes("twitter.com/") || clean.includes("x.com/")) {
            const parts = clean.split("/");
            if (parts.length >= 2 && parts[1]) return `@${parts[1]}`;
        }
        const host = clean.split("/")[0] || clean;
        return host.replace(/^www\./, "");
    } catch {
        return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
    }
};

/**
 * Shared bio clamp + centered bottom "read more" trigger and full biography dialog.
 */
export function BioPreviewBody({
    bio,
    truncated,
    previewRef,
    textRef,
}: {
    bio: string;
    truncated: boolean;
    previewRef?: RefObject<HTMLDivElement | null>;
    textRef?: RefObject<HTMLParagraphElement | null>;
}) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const titleId = useId();

    return (
        <>
            <div ref={previewRef} className="relative max-h-[7rem] overflow-hidden">
                <p
                    ref={textRef}
                    className={`text-xs font-bold leading-relaxed text-neutral-800 whitespace-pre-wrap break-words ${truncated ? "pb-5" : ""
                        }`}
                >
                    {bio}
                </p>
                {truncated && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center items-end bg-gradient-to-b from-white/0 via-white/90 to-white pt-6 pb-0.5">
                        <button
                            type="button"
                            aria-haspopup="dialog"
                            aria-label="Read more of the biography"
                            onClick={() => dialogRef.current?.showModal()}
                            className="pointer-events-auto text-[11px] font-semibold tracking-wide text-neutral-500 hover:text-black transition-colors underline underline-offset-4 decoration-black/25 hover:decoration-black cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black rounded"
                        >
                            Read More
                        </button>
                    </div>
                )}
            </div>
            <dialog
                ref={dialogRef}
                aria-labelledby={titleId}
                className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto overscroll-contain rounded-2xl border-2 border-black bg-white p-0 text-neutral-900"
                onClick={(event) => {
                    if (event.target === event.currentTarget) dialogRef.current?.close();
                }}
            >
                <div>
                    <header className="sticky top-0 flex items-center justify-between gap-3 border-b border-black/15 bg-white px-5 py-3 sm:px-6">
                        <h2 id={titleId} className="text-lg font-semibold">
                            Biography
                        </h2>
                        <button
                            type="button"
                            aria-label="Close biography"
                            onClick={() => dialogRef.current?.close()}
                            className="grid size-9 place-items-center rounded-lg border-2 border-black bg-white hover:bg-[#FAF6EE] cursor-pointer"
                        >
                            <X aria-hidden="true" className="size-4" />
                        </button>
                    </header>
                    <p className="whitespace-pre-wrap break-words px-5 py-4 text-sm leading-relaxed sm:px-6">{bio}</p>
                </div>
            </dialog>
        </>
    );
}

/**
 * Truncates the biography to align with the adjacent card and opens a modal dialog on demand.
 */
export function ProfileBioPreview({
    bio,
    showcase,
    details,
    alignToShowcase,
}: {
    bio: string;
    showcase: RefObject<HTMLDivElement | null>;
    details: RefObject<HTMLDivElement | null>;
    alignToShowcase: boolean;
}) {
    const previewRef = useRef<HTMLDivElement>(null);
    const textRef = useRef<HTMLParagraphElement>(null);
    const [truncated, setTruncated] = useState(false);

    useEffect(() => {
        const preview = previewRef.current;
        const text = textRef.current;
        const card = details.current;
        const left = showcase.current;
        const cardChildren = card ? Array.from(card.children) : [];
        if (!preview || !text || !card || !left || cardChildren.length === 0) return;

        const desktop = window.matchMedia("(min-width: 1024px)");
        const measure = () => {
            if (alignToShowcase && desktop.matches) {
                const styles = getComputedStyle(card);
                const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
                const { paddingTop, paddingBottom, rowGap } = styles;
                const parsedGap = Number.isFinite(parseFloat(rowGap)) ? parseFloat(rowGap) : 0;
                const childrenHeight = cardChildren.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0);
                const totalGapHeight = parsedGap * Math.max(0, cardChildren.length - 1);
                const cardChrome = card.offsetHeight - card.clientHeight + parseFloat(paddingTop) + parseFloat(paddingBottom);
                const otherContent = childrenHeight + totalGapHeight - preview.getBoundingClientRect().height;
                const available = left.offsetHeight - cardChrome - otherContent;
                preview.style.maxHeight = `${Math.max(lineHeight * 3, Math.floor(available))}px`;
            } else {
                preview.style.maxHeight = "";
            }
            setTruncated(text.offsetHeight > preview.clientHeight);
        };

        measure();
        const observer = new ResizeObserver(measure);
        for (const element of [left, ...cardChildren, text]) observer.observe(element);
        desktop.addEventListener("change", measure);
        return () => {
            observer.disconnect();
            desktop.removeEventListener("change", measure);
        };
    }, [alignToShowcase, bio, details, showcase]);

    return <BioPreviewBody bio={bio} truncated={truncated} previewRef={previewRef} textRef={textRef} />;
}

/**
 * Responsive bio preview for mobile/standalone cards where height isn't synchronized to a side card.
 */
export function MobileBioPreview({ bio }: { bio: string }) {
    const previewRef = useRef<HTMLDivElement>(null);
    const textRef = useRef<HTMLParagraphElement>(null);
    const [truncated, setTruncated] = useState(false);

    useEffect(() => {
        const preview = previewRef.current;
        const text = textRef.current;
        if (!preview || !text) return;

        const measure = () => {
            setTruncated(text.offsetHeight > preview.clientHeight);
        };

        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(preview);
        observer.observe(text);
        return () => observer.disconnect();
    }, [bio]);

    return <BioPreviewBody bio={bio} truncated={truncated} previewRef={previewRef} textRef={textRef} />;
}
