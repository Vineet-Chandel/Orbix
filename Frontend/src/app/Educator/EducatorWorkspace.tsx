import "../common/sidebarIconMotion.css";
import { ToastFeedback } from "../../context/ToastContext";
import { EducatorNavigation, educatorDestinations } from "./EducatorNavigation";
import { Suspense, useEffect, useRef } from "react";
import { matchPath, Navigate, Outlet, useLocation } from "react-router-dom";
import OrbixErrorBoundary from "../../components/ui/error/OrbixErrorBoundary";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { useEducatorStatusQuery } from "../../store/educatorApi";
import { cardClass, PrimaryButton } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { OfficialAnnouncementsHost } from "../../components/OfficialAnnouncementsHost";

const surface =
    "rounded-2xl border-2 border-black bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] shadow-[4px_4px_0px_#000]";
export default function EducatorWorkspace() {
    const { pathname, search } = useLocation();
    const route = pathname + search;
    const main = useRef<HTMLElement>(null);
    const initialPath = useRef(route);
    const status = useEducatorStatusQuery(undefined, { refetchOnMountOrArgChange: true, pollingInterval: 120_000 });
    useEffect(() => {
        if (initialPath.current !== route) {
            initialPath.current = route;
            main.current?.scrollTo(0, 0);
            main.current?.focus();
        }
    }, [route]);

    if (status.error && "status" in status.error && status.error.status === 401)
        return <Navigate to="/auth/signin?tab=educator" replace />;
    const section = educatorDestinations.find(({ to }) => matchPath({ path: to, end: to === "/educator" }, pathname))
        ?? (matchPath({ path: "/educator/content", end: false }, pathname)
            ? { to: "/educator/content", label: "My Content" }
            : { to: "/educator", label: "Overview" });
    const isNotes = section.to === "/educator/content/notes";
    const isSettings = section.to === "/educator/settings";
    const settingsHasContent = isSettings && Boolean(status.data);
    if (status.data && !status.data.platform?.verifiedAt && pathname !== "/educator/status")
        return <Navigate to="/educator/status" replace />;
    return (
        <div className="flex h-dvh w-full min-w-0 overflow-hidden bg-white p-2 text-neutral-900 sm:p-3">
            <a
                href="#educator-main"
                className="sr-only focus:not-sr-only focus:absolute focus:z-[70] focus:bg-white focus:p-3"
            >
                Skip to content
            </a>
            <EducatorNavigation account={status.data} currentPath={section.to} />
            <main
                ref={main}
                id="educator-main"
                tabIndex={-1}
                className={`${surface} min-h-0 min-w-0 flex-1 overflow-y-auto focus:outline-none`}
            >
                <OfficialAnnouncementsHost audience="educator" />
                <div className={`mx-auto flex min-h-full w-full flex-col ${settingsHasContent ? "" : `gap-5 p-4 sm:p-6 ${isNotes ? "" : "pb-[var(--mobile-dock-clearance)] sm:pb-[var(--mobile-dock-clearance)] lg:pb-6"}`} ${isSettings || isNotes ? "" : "max-w-6xl"}`}>
                    {!isSettings && (!isNotes || !status.data) && <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                        {isNotes ? "Notes Catalog" : section.label}
                    </h1>}
                    {status.error && status.data && <div className={isSettings ? "px-4 pt-4 sm:px-6 lg:px-8" : "contents"}>
                        <ToastFeedback message="Couldn’t refresh account details." />
                        <button className="self-start font-bold underline" onClick={() => void status.refetch()}>Try again</button>
                    </div>}
                    {status.isLoading ? (
                        <div className="flex min-h-52 flex-1">
                            <WorkspacePanelLoader label="Opening educator workspace…" />
                        </div>
                    ) : !status.data ? (
                        <section className={`${cardClass} space-y-3`}>
                            <ToastFeedback message="Your educator workspace is temporarily unavailable." />
                            <PrimaryButton type="button" onClick={() => void status.refetch()}>
                                Try again
                            </PrimaryButton>
                        </section>
                    ) : (
                        <Suspense
                            fallback={
                                <div className="flex min-h-40 flex-1">
                                    <WorkspacePanelLoader />
                                </div>
                            }
                        >
                            <OrbixErrorBoundary level="section" key={route}>
                                <Outlet context={status.data} />
                            </OrbixErrorBoundary>
                        </Suspense>
                    )}
                </div>
            </main>
        </div>
    );
}
