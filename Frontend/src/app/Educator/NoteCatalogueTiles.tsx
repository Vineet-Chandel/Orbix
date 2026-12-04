import type { CSSProperties, ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { NoteFormat } from "../../../../shared/educatorNotes";
import { artworkPanelClass, folderColor } from "./noteCatalogueHelpers";

const folderSheets = [
    { color: "#FFD985", x: -24, y: -32, rotate: -15 },
    { color: "#D4BFFF", x: 24, y: -33, rotate: 15 },
    { color: "#FFFCF8", x: 0, y: -44, rotate: 0 },
];

function FolderIllustration({ color, open }: { color: string; open?: boolean }) {
    return <svg viewBox="0 -17 164 115" fill="none" className="note-folder-art mx-auto h-full w-full max-w-40" data-open={open || undefined} aria-hidden="true">
        <g transform="translate(82 0) scale(0.88 1) translate(-82 0)">
            <path d="M13 85V20a8 8 0 0 1 8-8h37l14 12h70a8 8 0 0 1 8 8v53a8 8 0 0 1-8 8H21a8 8 0 0 1-8-8Z" fill="#151515" />
            <path d="M9 81V17a8 8 0 0 1 8-8h37l14 12h72a7 7 0 0 1 7 7v53a8 8 0 0 1-8 8H17a8 8 0 0 1-8-8Z" fill={color} stroke="#151515" strokeWidth="2.6" />
            <path d="M17 25h122a5 5 0 0 1 5 5v30H12V30a5 5 0 0 1 5-5Z" fill="#151515" fillOpacity=".13" />
            {folderSheets.map(({ color: paperColor, x, y, rotate }) => <g key={paperColor} className="note-folder-sheet" style={{
                "--note-sheet-x": `${x}px`,
                "--note-sheet-y": `${y}px`,
                "--note-sheet-angle": `${rotate}deg`,
            } as CSSProperties}>
                <rect x="52" y="41" width="58" height="43" rx="5" fill={paperColor} stroke="#151515" strokeWidth="2.6" />
                <path d="M61 50h27m-27 7h36m-36 7h28" stroke="#151515" strokeOpacity=".35" strokeWidth="2.4" strokeLinecap="round" />
            </g>)}
            <g className="note-folder-front">
                <path d="M9 81 L9 32 Q9 24 17 24 L139 24 Q147 24 147 32 L147 81 Q147 89 139 89 L17 89 Q9 89 9 81Z" fill={color} stroke="#151515" strokeWidth="2.6" />
                <path d="M24 38h49" stroke="white" strokeOpacity=".7" strokeWidth="3.2" strokeLinecap="round" />
            </g>
        </g>
    </svg>;
}

function DocumentIllustration({ color }: { color: string }) {
    return <svg viewBox="0 -17 164 115" fill="none" className="mx-auto h-full w-full max-w-40" aria-hidden="true">
        <g transform="translate(12 -23) scale(4)" stroke="#151515" strokeWidth="0.72" strokeLinejoin="round">
            <g className="note-card-back-page">
                <rect x="11.8" y="8.8" width="15" height="21" rx="2" fill="#151515" />
                <rect x="11" y="8" width="15" height="21" rx="2" fill={color} />
            </g>
            <g className="note-card-front-page">
                <path d="M12 7.5h8l5 5v14a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2v-17a2 2 0 0 1 2-2Z" fill="#FFFCF8" />
                <path d="M20 7.5v5h5" fill={color} />
                <path d="M14 17h7m-7 4h7m-7 4h5" strokeLinecap="round" />
            </g>
        </g>
    </svg>;
}

export function FolderArt({ name, open, headerOnly, className }: {
    name: string; open?: boolean; headerOnly?: boolean; className?: string;
}) {
    const color = folderColor(name);
    return <span className={className ?? (headerOnly ? "block h-14 w-20 shrink-0 rounded-xl p-1" : artworkPanelClass)}
        style={{ backgroundColor: color.bg }}>
        <FolderIllustration color={color.fill} open={open ?? false} />
    </span>;
}

export function DocumentArt({ format, subject }: { format: NoteFormat | null; subject: string }) {
    const color = folderColor(subject);
    return <>
        <span className={artworkPanelClass} style={{ backgroundColor: color.bg }}>
            <DocumentIllustration color={color.fill} />
        </span>
        {format && <span
            className={`absolute -top-0.5 right-4 inline-flex items-center gap-1.5 rounded-b-lg border-2 border-black px-2 py-[3px] text-[11px] font-black leading-none sm:right-[18px] ${format === "pdf" ? "bg-rose-100 text-rose-900" : "bg-blue-100 text-blue-900"}`}>
            <svg viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" aria-hidden="true">
                {format === "pdf"
                    ? <path d="M3 12.5c-1.7.1.6-2.7 5.2-3.8 3.1-.8 5.8-.3 5.2.9-.5 1.1-3.4-.2-5-2.4C6.7 5 6.2 2.4 7.4 2.5c1.2.2.9 3.6-.8 6.5-1.3 2.3-2.7 3.5-3.6 3.5Z"
                        stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                    : <><rect x="1" y="1" width="14" height="14" rx="2.5" fill="currentColor" />
                        <path d="m3.5 5 1.4 6 3.1-4.5 3.1 4.5 1.4-6" stroke="white" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></>}
            </svg>
            {format.toUpperCase()}
        </span>}
    </>;
}

type TileAction = { to: string; onAction?: never } | { to?: never; onAction: () => void };

export function CatalogueTile({
    art,
    kind = "note",
    title,
    subtitle,
    status,
    badge,
    artworkAction,
    actionLabel,
    to,
    onAction,
}: TileAction & {
    art: ReactNode;
    kind?: "note" | "folder";
    title: string;
    subtitle: string;
    status?: string;
    badge?: ReactNode;
    artworkAction?: ReactNode;
    actionLabel: string;
}) {
    const tileClass = kind === "folder" ? "note-folder-tile" : "note-catalogue-card";
    const actionClass = "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-black bg-white group-hover:bg-[#FAF6EE] focus-visible:outline-2 focus-visible:outline-offset-2 after:absolute after:inset-0 after:rounded-2xl";
    const arrow = <ArrowRight size={16} aria-hidden="true" className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />;

    return <article className={`${tileClass} group relative h-full min-w-0 rounded-2xl border-2 border-black bg-white p-2 shadow-[3px_3px_0px_#000] sm:p-2.5`}>
        <div className={kind === "folder" ? "relative" : undefined}>
            {art}
            {badge && <span className="pointer-events-none absolute left-2 top-2 z-10">{badge}</span>}
            {artworkAction && <div className="absolute right-2 top-2 z-10">{artworkAction}</div>}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 px-1 pt-2">
            <h3 className="col-start-1 row-start-1 truncate text-sm font-semibold leading-5 text-neutral-950 sm:text-base" title={title}>{title}</h3>
            <div className="col-start-2 row-span-2 row-start-1">
                {to === undefined
                    ? <button type="button" aria-label={actionLabel} className={actionClass} onClick={onAction}>{arrow}</button>
                    : <Link to={to} aria-label={actionLabel} className={actionClass}>{arrow}</Link>}
            </div>
            <p className="col-start-1 row-start-2 h-4 truncate text-xs font-semibold leading-4 text-neutral-700" title={subtitle}>{subtitle}</p>
            <div className="col-span-2 h-8">
                {status && <p className="line-clamp-2 break-words text-xs font-semibold leading-4 text-neutral-700" title={status}>{status}</p>}
            </div>
        </div>
    </article>;
}
