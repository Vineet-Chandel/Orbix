import { useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, BookOpen, Compass, Menu } from "lucide-react";
import { Link, useLocation, useNavigate, useNavigationType, useOutletContext } from "react-router-dom";
import { NotesMobileSidebarContext } from "./marketplaceNavigation";

export type PersonalNotesTab = "marketplace" | "library";
export type MarketplaceViewerMode = "personal" | "creator";

const scrollPositions = new Map<string, number>();
const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";

export function NotesWorkspaceFrame({ ariaLabel, children }: { ariaLabel: string; children: ReactNode }) {
    const location = useLocation();
    const navigation = useNavigationType();
    const scroller = useRef<HTMLElement>(null);
    const content = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const panel = scroller.current;
        const body = content.current;
        if (!panel || !body) return;
        const key = `${location.key}:${location.pathname}`;
        const target = navigation === "POP" ? scrollPositions.get(key) ?? 0 : 0;
        let pending = true;
        const resize = new ResizeObserver(restore);
        function restore() {
            if (!pending || !panel) return;
            panel.scrollTop = target;
            if (panel.scrollTop >= target - 1) {
                pending = false;
                resize.disconnect();
            }
        }
        function remember() {
            if (pending || !panel) return;
            scrollPositions.set(key, panel.scrollTop);
            if (scrollPositions.size > 100) scrollPositions.delete(scrollPositions.keys().next().value!);
        }
        function interrupt() {
            pending = false;
            resize.disconnect();
        }
        restore();
        if (pending) resize.observe(body);
        panel.addEventListener("scroll", remember, { passive: true });
        panel.addEventListener("wheel", interrupt, { passive: true });
        panel.addEventListener("touchstart", interrupt, { passive: true });
        return () => {
            resize.disconnect();
            panel.removeEventListener("scroll", remember);
            panel.removeEventListener("wheel", interrupt);
            panel.removeEventListener("touchstart", interrupt);
        };
    }, [location.key, location.pathname, navigation]);

    return <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:p-3">
        <section ref={scroller} aria-label={ariaLabel}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-[#FAF6EE] text-neutral-950 dark:bg-neo-darkBg dark:text-white lg:rounded-2xl lg:border lg:border-black/15 lg:dark:border-white/15">
            <div ref={content} className="mx-auto max-w-[100rem] space-y-6 px-3 pb-32 pt-3 sm:space-y-8 sm:px-6 sm:pt-5 lg:px-8 lg:pb-10 xl:px-10">
                {children}
            </div>
        </section>
    </div>;
}

export function NotesWorkspaceHeader({ activeTab, onSelectTab, viewerMode = "personal", backHref, backLabel }: {
    activeTab: PersonalNotesTab;
    onSelectTab?: (tab: PersonalNotesTab) => void;
    viewerMode?: MarketplaceViewerMode;
    backHref?: string;
    backLabel?: string;
}) {
    const outletMobileSidebar = useOutletContext<(() => void) | undefined>();
    const contextMobileSidebar = useContext(NotesMobileSidebarContext);
    const openMobileSidebar = outletMobileSidebar ?? contextMobileSidebar;
    const { state } = useLocation();
    const navigate = useNavigate();
    const previous = typeof state?.marketplaceFrom === "string" && /^\/(notes|my-notes|educators)(?:[/?]|$)/.test(state.marketplaceFrom)
        ? state.marketplaceFrom as string : null;
    const detail = Boolean(backHref && backLabel);
    const linkClass = `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold sm:gap-2 sm:px-3.5 sm:text-sm ${focus}`;
    return <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-black/10 pb-3 dark:border-white/15">
        <div className="flex min-w-0 items-center gap-2">
            {viewerMode === "personal" && openMobileSidebar && <button type="button" aria-label="Open sidebar" onClick={openMobileSidebar}
                className={`grid size-10 shrink-0 place-items-center rounded-lg border border-black/15 bg-white dark:border-white/15 dark:bg-neo-darkCard lg:hidden ${focus}`}>
                <Menu size={17} aria-hidden="true" />
            </button>}
            {detail ? <Link to={previous ?? backHref!} className={`${linkClass} hover:bg-black/5 dark:hover:bg-white/10`}
                onClick={event => {
                    if (previous && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                        event.preventDefault();
                        void navigate(-1);
                    }
                }}><ArrowLeft size={16} aria-hidden="true" />{previous ? "Back" : backLabel}</Link>
                : <div className="flex items-center gap-2 text-sm font-black sm:text-base">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#FFE566] text-black"><Compass size={17} aria-hidden="true" /></span>
                    <span>Notes Marketplace</span>
                </div>}
        </div>
        {viewerMode === "personal" ? <nav aria-label="Notes workspace view" className="flex items-center gap-1" {...(onSelectTab ? { role: "tablist" } : {})}
            onKeyDown={event => {
                if (!onSelectTab || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                const tab = event.key === "Home" ? "marketplace" : event.key === "End" ? "library" : activeTab === "marketplace" ? "library" : "marketplace";
                event.preventDefault();
                event.currentTarget.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.focus();
                onSelectTab(tab);
            }}>
            {([{ tab: "marketplace", label: "Explore", href: "/my-notes", Icon: Compass },
                { tab: "library", label: "My Notes", href: "/my-notes?tab=my-notes", Icon: BookOpen }] as const).map(({ tab, label, href, Icon }) => {
                const selected = activeTab === tab;
                const classes = `${linkClass} ${selected ? "bg-black text-white dark:bg-white dark:text-black" : "hover:bg-black/5 dark:hover:bg-white/10"}`;
                const body = <><Icon size={15} aria-hidden="true" className="hidden sm:block" />{label}</>;
                return onSelectTab ? <button key={tab} type="button" role="tab" aria-selected={selected} data-tab={tab} tabIndex={selected ? 0 : -1} className={classes}
                    onClick={() => onSelectTab(tab)}>{body}</button>
                    : <Link key={tab} to={href} aria-current={selected ? "page" : undefined} className={classes}>{body}</Link>;
            })}
        </nav> : <div className="flex items-center gap-2">
            <span className="hidden text-xs font-semibold text-neutral-600 dark:text-neutral-300 sm:inline">Signed in as Creator</span>
            <Link to="/educator/content/notes" className={`${linkClass} bg-[#a2ff86] text-black`}>Back to Creator Notes</Link>
        </div>}
    </header>;
}
