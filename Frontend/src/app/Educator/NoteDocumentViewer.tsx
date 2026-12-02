import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Maximize, Minus, Plus, ScanLine, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

import { getAuthHeaders } from "../../api/apiClient";

const control = "grid size-11 shrink-0 place-items-center rounded-lg text-neutral-700 hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 disabled:opacity-35 dark:text-neutral-200 dark:hover:bg-white/10";
const stageHeight = "h-[clamp(12rem,40dvh,25rem)] lg:h-[clamp(14rem,49dvh,36rem)]";
const imageHeight = "[--note-image-height:calc(clamp(12rem,40dvh,25rem)-2rem)] lg:[--note-image-height:calc(clamp(14rem,49dvh,36rem)-2rem)]";
type SampleAsset = { url: string } | { failed: true };
type VisibleSample = { page: number; url: string; direction: number };

export function NoteDocumentViewer({ pageCount, pageUrl, sample = false, authenticated = false }: {
    pageCount: number;
    pageUrl: (page: number) => string;
    sample?: boolean;
    authenticated?: boolean;
}) {
    const sampleSources = sample && !authenticated
        ? Array.from({ length: pageCount }, (_, index) => pageUrl(index + 1)).join("\n")
        : "";
    const viewerId = useId();
    const selectedRef = useRef(1);
    const requestSample = useRef<(page: number, retry?: boolean) => void>(() => {});
    const readySamples = useRef(new Map<number, string>());
    const [assets, setAssets] = useState<Record<number, SampleAsset>>({});
    const [visibleSample, setVisibleSample] = useState<VisibleSample | null>(null);
    const [selected, setSelected] = useState(1);
    const [zoom, setZoom] = useState(1);
    const [fitWidth, setFitWidth] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const dialog = useRef<HTMLDialogElement>(null);
    const touch = useRef<{ x: number; y: number } | null>(null);
    const reduced = useReducedMotion();

    useEffect(() => {
        if (!sampleSources) return;
        const sources = sampleSources.split("\n");
        const controller = new AbortController();
        const ready = readySamples.current;
        const inFlight = new Map<number, Promise<void>>();

        function load(number: number, retry = false) {
            const existing = inFlight.get(number);
            if (existing) return existing;
            const url = sources[number - 1];
            if (!url || ready.has(number) || controller.signal.aborted) return;
            const task = (async () => {
                let objectUrl: string | undefined;
                try {
                    const { "Content-Type": _contentType, ...authHeaders } = getAuthHeaders();
                    const response = await fetch(url, {
                        signal: controller.signal,
                        credentials: "include",
                        headers: authHeaders,
                        cache: retry ? "reload" : "default",
                    });
                    if (!response.ok || !response.headers.get("Content-Type")?.startsWith("image/")) throw new Error("Preview unavailable");
                    objectUrl = URL.createObjectURL(await response.blob());
                    const image = new Image();
                    image.src = objectUrl;
                    await image.decode();
                    if (controller.signal.aborted) return;
                    const decoded = objectUrl;
                    ready.set(number, decoded);
                    objectUrl = undefined;
                    setAssets(current => ({ ...current, [number]: { url: decoded } }));
                    if (selectedRef.current === number) {
                        setVisibleSample(current => ({ page: number, url: decoded, direction: number >= (current?.page ?? 1) ? 1 : -1 }));
                    }
                } catch {
                    if (!controller.signal.aborted) setAssets(current => ({ ...current, [number]: { failed: true } }));
                } finally {
                    if (objectUrl) URL.revokeObjectURL(objectUrl);
                    inFlight.delete(number);
                }
            })();
            inFlight.set(number, task);
            return task;
        }

        requestSample.current = (number, retry) => { void load(number, retry); };
        void (async () => {
            await load(1);
            if (!controller.signal.aborted) sources.slice(1).forEach((_, index) => { void load(index + 2); });
        })();
        return () => {
            controller.abort();
            ready.forEach(url => URL.revokeObjectURL(url));
            ready.clear();
        };
    }, [sampleSources]);

    useEffect(() => {
        if (expanded && !dialog.current?.open) dialog.current?.showModal();
    }, [expanded]);
    const page = Math.min(selected, pageCount);
    const displayed = visibleSample?.page ?? 1;
    const completed = sample && visibleSample?.page === pageCount;
    const asset = assets[page];
    const failed = Boolean(asset && "failed" in asset);

    function select(next: number) {
        if (next < 1 || next > pageCount || next === selectedRef.current) return;
        selectedRef.current = next;
        setSelected(next);
        if (!sample) return;
        const url = readySamples.current.get(next);
        if (url) setVisibleSample(current => ({
            page: next, url, direction: next >= (current?.page ?? 1) ? 1 : -1,
        }));
        else requestSample.current(next);
    }

    function retrySelected() {
        const number = selectedRef.current;
        setAssets(current => {
            const next = { ...current };
            delete next[number];
            return next;
        });
        requestSample.current(number, true);
    }

    function magnify(step: number) {
        setFitWidth(false);
        setZoom(value => Math.min(2.5, Math.max(0.75, value + step)));
    }

    function tools(fullscreen: boolean) {
        const useWidth = !fitWidth && zoom === 1;
        const fitLabel = useWidth ? "Fit to width" : "Fit to view";
        return <div className="mx-auto inline-flex max-w-full items-center rounded-xl border border-black/10 bg-white/90 px-0.5 dark:border-white/10 dark:bg-neo-darkCard"
            role="group" aria-label="Page display controls">
            <button type="button" className={control} title="Zoom out" aria-label="Zoom out" disabled={!fitWidth && zoom <= 0.75} onClick={() => magnify(-0.25)}><Minus size={16} /></button>
            <span className="min-w-12 text-center text-xs font-medium tabular-nums" aria-live="polite">{fitWidth ? "Width" : `${zoom * 100}%`}</span>
            <button type="button" className={control} title="Zoom in" aria-label="Zoom in" disabled={!fitWidth && zoom >= 2.5} onClick={() => magnify(0.25)}><Plus size={16} /></button>
            <span aria-hidden="true" className="mx-0.5 h-5 border-l border-black/10 dark:border-white/15" />
            <button type="button" className={control} title={fitLabel} aria-label={fitLabel}
                aria-pressed={fitWidth} onClick={() => { setFitWidth(useWidth); setZoom(1); }}><ScanLine size={16} /></button>
            {fullscreen
                ? <button type="button" autoFocus className={control} title="Close fullscreen" aria-label="Close fullscreen" onClick={() => dialog.current?.close()}><X size={18} /></button>
                : <button type="button" className={control} title="Expand document" aria-label="Expand document" onClick={() => setExpanded(true)}><Maximize size={15} /></button>}
        </div>;
    }

    function navigation(fullscreen = false) {
        const current = sample ? displayed : page;
        return <div role="group" aria-label="Page navigation">
            <div className="flex items-center justify-center gap-2">
                <button type="button" className={control} disabled={page <= 1} aria-label="Previous page" onClick={() => select(page - 1)}><ChevronLeft size={20} /></button>
                {sample && pageCount > 1 && Array.from({ length: pageCount }, (_, index) => {
                    const number = index + 1;
                    const thumbnail = assets[number];
                    return <button key={number} type="button" aria-current={number === page ? "page" : undefined}
                        aria-label={`Go to preview page ${number}`} onClick={() => select(number)}
                        className={`relative grid h-12 w-11 shrink-0 place-items-center overflow-hidden rounded-md border bg-white/60 text-xs tabular-nums focus-visible:outline focus-visible:outline-offset-2 motion-safe:transition-colors dark:bg-white/5 ${number === page ? "border-neutral-500" : "border-black/15 hover:border-neutral-500 dark:border-white/15"}`}>
                        {thumbnail && "url" in thumbnail
                            ? <img src={thumbnail.url} alt="" draggable={false} className="h-9 w-8 object-contain opacity-90" />
                            : thumbnail ? <span>{number}</span> : <span className="h-7 w-5 rounded-sm bg-neutral-200 motion-safe:animate-pulse dark:bg-neutral-700" />}
                        {number === page && <motion.span aria-hidden="true" layoutId={`${viewerId}-sample-selection-${fullscreen ? "fullscreen" : "inline"}`} transition={{ duration: reduced ? 0 : 0.18 }}
                            className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-[#a2ff86]" />}
                    </button>;
                })}
                <button type="button" className={control} disabled={page >= pageCount} aria-label="Next page" onClick={() => select(page + 1)}><ChevronRight size={20} /></button>
            </div>
            <div data-preview-status={sample ? "" : undefined} className="grid h-8 place-items-center text-center text-xs font-medium text-neutral-600 dark:text-neutral-300" role="status">
                <motion.span key={completed ? "complete" : "count"} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }}
                    transition={{ duration: reduced ? 0 : 0.18 }} className="col-start-1 row-start-1 inline-flex items-center gap-1.5">
                    {completed ? <><Check size={14} aria-hidden="true" /> Free preview complete</> : `Page ${current} of ${pageCount}`}
                </motion.span>
            </div>
        </div>;
    }

    function surface(fullscreen: boolean) {
        const current = visibleSample;
        const canvas = fullscreen ? "min-h-0 flex-1 [--note-image-height:72dvh]" : `${stageHeight} ${imageHeight}`;
        const imageStyle = fitWidth ? undefined : { maxWidth: `${zoom * 100}%`, maxHeight: `calc(var(--note-image-height) * ${zoom})` };

        return <div className={`relative isolate min-w-0 overflow-auto overscroll-contain rounded-xl bg-[#f0efea] focus-visible:outline focus-visible:outline-2 dark:bg-[#25262a] ${canvas}`}
            tabIndex={0} aria-label="Document page. Use left and right arrows to change pages."
            aria-busy={sample && !failed && current?.page !== page}
            onKeyDown={event => {
                if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
                if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                    event.preventDefault();
                    select(page + (event.key === "ArrowRight" ? 1 : -1));
                }
            }}
            onTouchStart={event => {
                const point = event.touches[0];
                touch.current = event.touches.length === 1 && point ? { x: point.clientX, y: point.clientY } : null;
            }}
            onTouchEnd={event => {
                const start = touch.current;
                const point = event.changedTouches[0];
                touch.current = null;
                if (!start || !point || zoom !== 1 || fitWidth) return;
                const distance = point.clientX - start.x;
                if (Math.abs(distance) > 45 && Math.abs(distance) > Math.abs(point.clientY - start.y) * 1.5) {
                    select(page + (distance < 0 ? 1 : -1));
                }
            }}>
            {sample ? <>
                <div className={`relative grid min-h-full w-full grid-cols-[minmax(0,1fr)] p-3 sm:p-4 ${fitWidth || zoom > 1 ? "items-start justify-items-start" : "place-items-center"}`}>
                    {!current && !failed && <div className="aspect-[3/4] h-[var(--note-image-height)] max-w-[80%] rounded-sm bg-white/70 motion-safe:animate-pulse dark:bg-white/10" />}
                    <AnimatePresence initial={false}>
                        {current && <motion.img key={current.url} src={current.url} alt={`Document page ${current.page}`}
                            draggable={false} style={imageStyle} initial={reduced ? false : { opacity: 0, x: current.direction * 9 }}
                            animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
                            transition={{ duration: reduced ? 0 : 0.2, ease: "easeOut" }}
                            className={`col-start-1 row-start-1 block h-auto rounded-sm bg-white shadow-sm ${fitWidth ? "w-full" : "w-auto object-contain"}`} />}
                    </AnimatePresence>
                </div>
                {failed && <div className="sticky bottom-2 mx-auto -mt-12 flex w-fit max-w-full items-center gap-2 rounded-lg bg-white px-3 py-1 text-xs text-neutral-800 shadow-sm" role="status">
                    This page couldn’t load.
                    <button type="button" className="min-h-9 font-semibold underline focus-visible:outline" onClick={retrySelected}>Retry page</button>
                </div>}
            </> : <PageImage key={pageUrl(page)} url={pageUrl(page)} page={page} zoom={zoom} fitWidth={fitWidth} fullscreen={fullscreen} authenticated={authenticated} />}
        </div>;
    }

    return <div className="min-w-0 space-y-2">
        <h2 className="text-sm font-medium text-neutral-600 dark:text-neutral-300">{sample ? "Free document preview" : "Document reader"}</h2>
        {expanded && !sample ? <div className={stageHeight} /> : surface(false)}
        <div className="flex justify-center">{tools(false)}</div>
        {navigation()}
        {!sample && pageCount > 1 && <form className="flex items-center justify-center gap-2" onSubmit={event => {
            event.preventDefault();
            select(Number(new FormData(event.currentTarget).get("page")));
        }}>
            <label className="text-sm font-medium">Jump to page <input key={page} name="page" type="number" min={1} max={pageCount} step={1} required
                defaultValue={page} className="min-h-11 w-20 rounded-lg border border-black/25 bg-white px-2 text-black focus-visible:outline" /></label>
            <button type="submit" className="min-h-11 rounded-lg px-3 text-sm font-medium focus-visible:outline">Go</button>
        </form>}
        <dialog ref={dialog} data-toast-host aria-label="Expanded document" onCancel={event => event.stopPropagation()} onClose={() => setExpanded(false)}
            className="m-auto h-[96dvh] max-h-none w-[min(96vw,90rem)] max-w-none rounded-2xl border border-black/15 bg-white text-black backdrop:bg-black/65 dark:bg-neo-darkCard dark:text-white">
            {expanded && <div className="flex h-full flex-col gap-2 p-2 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-1"><h2 className="text-sm font-medium">Document</h2>{tools(true)}</div>
                {surface(true)}
                {navigation(true)}
            </div>}
        </dialog>
    </div>;
}

function PageImage({ url, page, zoom, fitWidth, fullscreen, authenticated }: {
    url: string; page: number; zoom: number; fitWidth: boolean; fullscreen: boolean; authenticated: boolean;
}) {
    const [state, setState] = useState<"loading" | "ready" | "error">("loading");
    const [attempt, setAttempt] = useState(0);
    const reduced = useReducedMotion();

    const [protectedUrl, setProtectedUrl] = useState<string>();
    const requestUrl = attempt ? `${url}${url.includes("?") ? "&" : "?"}retry=${attempt}` : url;

    useEffect(() => {
        if (!authenticated) return;
        const controller = new AbortController();
        let objectUrl: string | undefined;
        void fetch(requestUrl, { credentials: "include", headers: getAuthHeaders(), signal: controller.signal })
            .then(response => {
                if (!response.ok || !response.headers.get("Content-Type")?.startsWith("image/jpeg")) throw new Error("Page unavailable");
                return response.blob();
            })
            .then(blob => {
                if (controller.signal.aborted) return;
                objectUrl = URL.createObjectURL(blob);
                setProtectedUrl(objectUrl);
            })
            .catch(() => { if (!controller.signal.aborted) setState("error"); });
        return () => {
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [authenticated, requestUrl]);

    if (state === "error") return <div className="grid h-full place-content-center gap-3 p-4 text-center" role="status">
        <p className="text-sm font-semibold">This page couldn’t load.</p>
        <button type="button" className="min-h-11 font-bold underline focus-visible:outline" onClick={() => {
            setProtectedUrl(undefined);
            setState("loading");
            setAttempt(value => value + 1);
        }}>Retry page</button>
    </div>;

    const fitHeight = fullscreen ? "72dvh" : "var(--note-image-height)";
    return <div className="grid min-h-full w-full grid-cols-[minmax(0,1fr)] place-items-center p-2 sm:p-3">
        {state === "loading" && <div className="pointer-events-none absolute inset-3 grid place-items-center" role="status">
            <div className="aspect-[3/4] h-full max-w-[80%] rounded bg-white/70 motion-safe:animate-pulse" /><span className="sr-only">Loading page {page}</span>
        </div>}
        {(!authenticated || protectedUrl) && <motion.img src={authenticated ? protectedUrl : requestUrl} alt={`Document page ${page}`}
            draggable={false} decoding="async" onLoad={() => setState("ready")} onError={() => setState("error")}
            animate={{ opacity: state === "ready" ? 1 : 0 }} transition={{ duration: reduced ? 0 : 0.17 }}
            style={fitWidth ? undefined : {
                maxWidth: `${zoom * 100}%`,
                maxHeight: `calc(${fitHeight} * ${zoom})`,
                justifySelf: zoom > 1 ? "start" : "center",
                alignSelf: zoom > 1 ? "start" : "center",
            }}
            className={`block h-auto bg-white ${fitWidth ? "w-full" : "w-auto object-contain"}`} />}
    </div>;
}
