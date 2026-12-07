import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { ArrowRight, X } from "lucide-react";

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
    const dialogRef = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    const [truncated, setTruncated] = useState(false);

    useEffect(() => {
        const preview = previewRef.current;
        const text = textRef.current;
        const card = details.current;
        const left = showcase.current;
        const cardContent = card?.firstElementChild;
        if (!preview || !text || !card || !left || !cardContent) return;

        const desktop = window.matchMedia("(min-width: 1024px)");
        const measure = () => {
            if (alignToShowcase && desktop.matches) {
                const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
                const { paddingTop, paddingBottom } = getComputedStyle(card);
                const cardChrome = card.offsetHeight - card.clientHeight + parseFloat(paddingTop) + parseFloat(paddingBottom);
                const otherContent = cardContent.getBoundingClientRect().height - preview.getBoundingClientRect().height;
                const available = left.offsetHeight - cardChrome - otherContent;
                preview.style.maxHeight = `${Math.max(lineHeight * 3, Math.floor(available))}px`;
            } else {
                preview.style.maxHeight = "";
            }
            setTruncated(text.offsetHeight > preview.clientHeight);
        };

        measure();
        const observer = new ResizeObserver(measure);
        for (const element of [left, cardContent, text]) observer.observe(element);
        desktop.addEventListener("change", measure);
        return () => {
            observer.disconnect();
            desktop.removeEventListener("change", measure);
        };
    }, [alignToShowcase, bio, details, showcase]);

    return (
        <>
            <div ref={previewRef} className="relative max-h-[7rem] overflow-hidden">
                <p ref={textRef} className="text-xs font-bold leading-relaxed text-neutral-800 whitespace-pre-wrap break-words">
                    {bio}
                </p>
                {truncated && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-end items-end bg-gradient-to-b from-white/0 via-white/90 to-white pt-4">
                        <button
                            type="button"
                            aria-haspopup="dialog"
                            aria-label="Read more of the biography"
                            onClick={() => dialogRef.current?.showModal()}
                            className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-black bg-white px-2 py-1 text-[11px] font-black text-black hover:bg-[#FAF6EE] focus-visible:outline focus-visible:outline-offset-[-2px] cursor-pointer"
                        >
                            Read more <ArrowRight aria-hidden="true" className="size-3" />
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
