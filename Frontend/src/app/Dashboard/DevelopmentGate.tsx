import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Activity, GitBranch, Flame, BarChart3, ArrowRight } from "lucide-react";
import { apiFetch } from "../../api/apiClient";
import { useAppDispatch, useAppSelector, fetchUnifiedDevelopment, fetchDevelopmentAnalytics, clearDevelopmentCache, clearDevelopmentAnalyticsCache } from "../../store";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { getPortalIcon } from "../../utils/portalIcons";
import { OwnershipVerificationModal } from "../../components/verification/OwnershipVerificationModal";
import { ConnectedPlatformsSection } from "./ConnectedPlatformsSection";
import { getGithubConnection, normalizeGithubHandle } from "./githubConnection";
import { DevelopmentContributionsTable } from "./DevelopmentContributionsTable";
import { DevelopmentAnalyticsSection } from "./DevelopmentAnalytics/DevelopmentAnalyticsSection";

export function DevelopmentGate({ username, onPractice }: { username: string; onPractice: () => void }) {
    const dispatch = useAppDispatch();
    const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
    const [connection, setConnection] = useState<ReturnType<typeof getGithubConnection>>(null);
    const [portals, setPortals] = useState<Record<string, any>>({});
    const [revision, setRevision] = useState(0);
    const [connecting, setConnecting] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const [analyticsReady, setAnalyticsReady] = useState(false);
    const [analyticsError, setAnalyticsError] = useState(false);
    const previous = useRef<string | null>(null);
    const overlay = useRef<HTMLDivElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const reduce = useReducedMotion();
    const retry = () => { setStatus("loading"); setRevision(v => v + 1); };
    useEffect(() => {
        const update = () => {
            try {
                const cached = JSON.parse(localStorage.getItem("orbix_connected_portals") || "{}");
                const github = cached.github;
                const key = github ? normalizeGithubHandle(github.username).toLowerCase() + ":" + (github.ownershipStatus || "CONNECTED_UNVERIFIED") : "";
                // Health-only refreshes must not interrupt an open connection dialog.
                if (previous.current === "" && key === "") return;
            } catch { /* Refresh from the server if local data is malformed. */ }
            retry();
        };
        const storageUpdate = (e: StorageEvent) => { if (e.key === "orbix_connected_portals") update(); };
        window.addEventListener("orbix_portals_updated", update);
        window.addEventListener("storage", storageUpdate);
        return () => { window.removeEventListener("orbix_portals_updated", update); window.removeEventListener("storage", storageUpdate); };
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        setStatus("loading");
        apiFetch<{user: { platforms: unknown }}>("/api/profile/me", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) }).then(({user}) => {
            if (controller.signal.aborted) return;
            const github = getGithubConnection(user.platforms);
            const key = github ? github.username.toLowerCase() + ":" + github.ownershipStatus : "";
            if ((previous.current !== null && previous.current !== key) || !github) {
                dispatch(clearDevelopmentCache(username));
                dispatch(clearDevelopmentAnalyticsCache(username));
            }
            previous.current = key;
            setConnection(github);
            if (github) setConnecting(false);
            setAnalyticsReady(false);
            setAnalyticsError(false);
            setPortals(Object.fromEntries((user.platforms as any[]).map(p => [String(p.portal).toLowerCase(), { ...p, username: p.portalUsername || p.portal_username || p.username, profileUrl: p.link || p.profileUrl }])));
            setStatus("ready");
        }).catch(() => { if (!controller.signal.aborted) setStatus("error"); });
        return () => controller.abort();
    }, [username, revision, dispatch]);
    const handle = connection?.username;
    const ownership = connection?.ownershipStatus;
    useEffect(() => {
        if (!handle || status !== "ready") return;
        let active = true;
        setAnalyticsReady(false);
        setAnalyticsError(false);
        const unified = dispatch(fetchUnifiedDevelopment({ username, replacePending: true, portals: { github: { username: handle } } }));
        const analytics = dispatch(fetchDevelopmentAnalytics({ username, githubHandle: handle }));
        Promise.all([unified.unwrap(), analytics.unwrap()]).then(() => { if (active) setAnalyticsReady(true); }).catch(() => { if (active) setAnalyticsError(true); });
        return () => { active = false; unified.abort(); analytics.abort(); };
    }, [handle, ownership, status, username, dispatch]);
    useEffect(() => { if (status === "ready" && !connection && !connecting) heading.current?.focus(); }, [status, connection, connecting]);
    useEffect(() => {
        if (status !== "ready" || connection) return;
        const previousFocus = document.activeElement as HTMLElement | null;
        const root = document.getElementById("root");
        const previousInert = root?.inert ?? false;
        if (root) root.inert = true;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const handleTab = (event: KeyboardEvent) => {
            if (event.key !== "Tab") return;
            const scope = overlay.current?.querySelector('[role="dialog"]') || overlay.current;
            const items = Array.from(scope?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href], [tabindex="0"]') || []).filter(el => el.getClientRects().length);
            if (!items.length) return;
            if (!items.includes(document.activeElement as HTMLElement) || (event.shiftKey && document.activeElement === items[0]) || (!event.shiftKey && document.activeElement === items[items.length-1])) { event.preventDefault(); (event.shiftKey ? items[items.length-1] : items[0]).focus(); }
        };
        document.addEventListener("keydown", handleTab);
        return () => { document.removeEventListener("keydown", handleTab); if (root) root.inert = previousInert; document.body.style.overflow = previousOverflow; previousFocus?.focus(); };
    }, [status, connection]);
    const currentData = useAppSelector(s => s.developmentAnalytics.dataByUser[username]);
    if (status === "error" || (status === "ready" && analyticsError && connection)) return <div role="alert" className="min-h-[65vh] grid place-content-center text-center gap-4"><h2 className="text-xl font-semibold">Could not load {status === "error" ? "GitHub connection" : "GitHub analytics"}</h2><button className="bg-black text-white rounded-xl min-h-11 px-5" onClick={retry}>Retry</button><button onClick={onPractice} className="min-h-11 underline">Continue with Practice instead</button></div>;
    if (status === "loading" || (connection && (!analyticsReady || currentData?.githubHandle?.toLowerCase() !== handle?.toLowerCase()))) return <div className="min-h-[65vh] grid place-items-center"><WorkspacePanelLoader /></div>;
    if (connection) return <div className="space-y-6 motion-safe:animate-in motion-safe:fade-in">{connection.ownershipStatus !== "VERIFIED" && <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-600"><span>GitHub connected · Ownership not verified</span><button className="min-h-11 underline underline-offset-4 font-medium text-black" onClick={() => setVerifying(true)}>Verify ownership</button></div>}{verifying && <OwnershipVerificationModal isOpen portalId="github" username={handle!} onClose={() => setVerifying(false)} onVerifiedSuccess={() => { setVerifying(false); retry(); }} />}<DevelopmentContributionsTable connectedPortals={{github: connection}} username={username} managed /><DevelopmentAnalyticsSection connectedPortals={{github: connection}} username={username} managed /></div>;
    return createPortal(<div ref={overlay} role="region" aria-label="GitHub onboarding" className="fixed inset-0 z-[100] overflow-y-auto bg-[#FAF6EE] p-3 sm:p-8 text-black" style={{paddingBottom:"max(12px, env(safe-area-inset-bottom))", paddingTop:"max(12px, env(safe-area-inset-top))"}}>
        <div className="min-h-full flex flex-col justify-center items-center rounded-2xl border-2 border-black bg-white p-5 sm:p-12 shadow-[4px_4px_0px_#000]">
            <div className="w-full max-w-2xl text-center space-y-7">
                <div aria-hidden="true" className="relative flex items-center justify-center gap-3 sm:gap-12 h-32">
                    <motion.div className="absolute w-[85%] h-24 rounded-[100%] border border-dashed border-neutral-400" initial={{rotate:-12}} animate={reduce ? {rotate:-12} : {rotate:[-12,12,-12]}} transition={{duration:8,repeat:reduce?0:Infinity}} />
                    <span className="relative grid place-items-center bg-white border-2 border-black rounded-2xl w-16 h-16 sm:w-20 sm:h-20 shadow-[3px_3px_0px_#000]">{getPortalIcon("github","w-12 h-12")}</span>
                    <span className="relative w-8 sm:w-12 border-t-2 border-dashed border-black" />
                    <span className="relative grid place-items-center bg-[#a2ff86] border-2 border-black rounded-2xl w-16 h-16 sm:w-20 sm:h-20 shadow-[3px_3px_0px_#000]"><img src="/favicon.svg" alt="" className="w-12 h-12" /></span>
                </div>
                <h1 ref={heading} tabIndex={-1} className="text-3xl sm:text-5xl font-semibold tracking-tight outline-none">Your code. Your journey.</h1>
                <p className="text-base sm:text-lg text-neutral-600">Connect your GitHub profile to bring your development activity to life.</p>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left max-w-lg mx-auto">{[[Activity,"Contribution activity"],[GitBranch,"Repository insights"],[Flame,"Coding streaks"],[BarChart3,"Development trends"]].map(([Icon,label]) => { const Feature = Icon as typeof Activity; return <li key={String(label)} className="flex items-center gap-3 font-medium"><Feature className="w-5 h-5 shrink-0"/>{String(label)}</li>; })}</ul>
                <button disabled={connecting} onClick={() => setConnecting(true)} className="w-full flex items-center justify-center gap-3 min-h-14 rounded-xl bg-black text-[#a2ff86] font-semibold border-2 border-black shadow-[3px_3px_0px_#000] focus-visible:outline focus-visible:outline-2 outline-offset-4">{getPortalIcon("github","w-5 h-5 invert")} Connect GitHub account <ArrowRight className="w-5 h-5 shrink-0"/></button>
                <p className="text-sm text-neutral-600">Connect a public profile. Verify ownership any time.</p>
                <button onClick={onPractice} className="min-h-11 underline underline-offset-4 text-neutral-700">Continue with Practice instead →</button>
            </div>
        </div>
        {connecting && <ConnectedPlatformsSection connectionOnly connectedPortals={portals} onConnectionClose={() => setConnecting(false)} />}
    </div>, document.body);
}
