import { Suspense, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAppSelector } from "../../store";
import { useEducatorStatusQuery } from "../../store/educatorApi";
import { AuthRouteLoader, DashboardRouteSkeleton } from "../../components/ui/loader";
import { Sidebar } from "../Dashboard/Sidebar";
import { EducatorNavigation } from "./EducatorNavigation";
import NotesMarketplacePage from "./NotesMarketplacePage";
import NoteReaderPage from "./NoteReaderPage";
import PersonalNotesView from "./PersonalNotesView";
import { NotesMobileSidebarContext } from "./marketplaceNavigation";

type MarketplaceRouteMode = "index" | "folder" | "note" | "reader";

export default function NotesMarketplaceRoute({ mode }: { mode: MarketplaceRouteMode }) {
    const location = useLocation();
    const { user, loading, isAuthenticated } = useAppSelector((state) => state.user);
    const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

    const isPersonal = Boolean(isAuthenticated && user && user.accountType !== "club");
    const isClub = Boolean(isAuthenticated && user && user.accountType === "club");
    const shouldCheckEducator = !loading && !isPersonal && !isClub;
    const educatorStatus = useEducatorStatusQuery(undefined, {
        skip: !shouldCheckEducator,
        refetchOnMountOrArgChange: true,
    });

    if (loading && (!user || !isAuthenticated)) {
        return <DashboardRouteSkeleton showSidebar />;
    }

    if (isPersonal) {
        return (
            <NotesMobileSidebarContext.Provider value={() => setIsMobileSidebarOpen(true)}>
                <div className="flex h-screen w-full max-w-full min-w-0 bg-white text-neutral-900 overflow-hidden font-sans">
                    <Sidebar
                        activeTab="my-notes"
                        isOpen={isMobileSidebarOpen}
                        onClose={() => setIsMobileSidebarOpen(false)}
                    />
                    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden min-w-0">
                        <Suspense fallback={<DashboardRouteSkeleton />}>
                            {mode === "reader" ? (
                                <NoteReaderPage />
                            ) : mode === "index" ? (
                                <PersonalNotesView defaultTab="marketplace" />
                            ) : (
                                <NotesMarketplacePage viewerMode="personal" />
                            )}
                        </Suspense>
                    </div>
                </div>
            </NotesMobileSidebarContext.Provider>
        );
    }

    if (isClub) {
        if (user?.clubStatus === "approved" || user?.verifiedClub) {
            return <Navigate to="/club/dashboard" replace />;
        }
        return <Navigate to="/club/status" replace />;
    }

    if (shouldCheckEducator && (educatorStatus.isLoading || educatorStatus.isFetching)) {
        return <AuthRouteLoader label="Verifying Notes Marketplace access…" />;
    }

    if (educatorStatus.data && mode !== "reader") {
        return (
            <div className="flex h-dvh w-full min-w-0 overflow-hidden bg-white text-neutral-900">
                <div className="flex shrink-0 lg:py-3 lg:pl-3">
                    <EducatorNavigation account={educatorStatus.data} currentPath="/educator/content/notes" />
                </div>
                <div className="flex flex-1 flex-col h-full min-h-0 overflow-hidden min-w-0">
                    <Suspense fallback={<DashboardRouteSkeleton />}>
                        <NotesMarketplacePage viewerMode="creator" />
                    </Suspense>
                </div>
            </div>
        );
    }

    const redirectParam = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/auth/signin?tab=personal&redirect=${redirectParam}`} replace />;
}
