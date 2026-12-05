import { lazyWithRetry } from "../../utils/lazyWithRetry";
import { Suspense, useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Code2, GitBranch, GraduationCap, Sparkles } from "lucide-react";
import { useAppSelector } from "../../store";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { personalWorkspaceFrameClass, personalWorkspaceInsetClass } from "./personalWorkspaceStyles";
import { getWorkspaceTab } from "./workspaceTabs";
const CodingSubmissionsTable = lazyWithRetry(() => import("./CodingSubmissionsTable").then((m) => ({ default: m.CodingSubmissionsTable })));
const DevelopmentContributionsTable = lazyWithRetry(() => import("./DevelopmentContributionsTable").then((m) => ({ default: m.DevelopmentContributionsTable })));
const ContestPerformanceSection = lazyWithRetry(() => import("./ContestPerformanceSection").then((m) => ({ default: m.ContestPerformanceSection })));
const PracticeAnalyticsSection = lazyWithRetry(() => import("./PracticeAnalytics/PracticeAnalyticsSection").then((m) => ({ default: m.PracticeAnalyticsSection })));
const DevelopmentAnalyticsSection = lazyWithRetry(() => import("./DevelopmentAnalytics/DevelopmentAnalyticsSection").then((m) => ({ default: m.DevelopmentAnalyticsSection })));
const NotificationsView = lazyWithRetry(() => import("../Notifications/NotificationsView").then((m) => ({ default: m.NotificationsView })));
const TrendsView = lazyWithRetry(() => import("../Trends/TrendsView").then((m) => ({ default: m.TrendsView })));
const ResumeManager = lazyWithRetry(() => import("../Resume/ResumeManager").then((m) => ({ default: m.ResumeManager })));
const ExploreView = lazyWithRetry(() => import("../Explore/ExploreView").then((m) => ({ default: m.ExploreView })));
const StudentCampusClubsView = lazyWithRetry(() => import("../Club/CollegeClubs/StudentCampusClubsView").then((m) => ({ default: m.StudentCampusClubsView })));
const CollegeEventsView = lazyWithRetry(() => import("../Events/CollegeEventsView").then((m) => ({ default: m.CollegeEventsView })));
const StudentActivityView = lazyWithRetry(() => import("../Events/StudentActivityView").then((m) => ({ default: m.StudentActivityView })));
const ProjectsManagementView = lazyWithRetry(() => import("../Projects/ProjectsManagementView").then((m) => ({ default: m.ProjectsManagementView })));
const MemberWorkspaceView = lazyWithRetry(() => import("../Club/TeamWorkspace/MemberWorkspaceView").then((m) => ({ default: m.MemberWorkspaceView })));
import { SectionBottomIllustration } from "../common/SectionBottomIllustration";

export default function Dashboard() {
    const location = useLocation();
    const { user } = useAppSelector((state) => state.user);
    const activeTab = getWorkspaceTab(location.pathname);
    const [activeDashboardField, setActiveDashboardField] = useState<"practice" | "development">("practice");

    const displayName = user?.firstName
        ? `${user.firstName} ${user.lastName || ""}`.trim()
        : user?.username || "Developer";

    const [connectedPortals, setConnectedPortals] = useState<Record<string, any>>(() => {
        try {
            const raw = localStorage.getItem("orbix_connected_portals");
            if (raw) return JSON.parse(raw);
        } catch { }
        return {};
    });

    // Synchronize connectedPortals from user.platforms when loaded from server
    useEffect(() => {
        if (user?.platforms && Array.isArray(user.platforms) && user.platforms.length > 0) {
            setConnectedPortals((prev) => {
                const next = { ...prev };
                let hasChanges = false;
                for (const p of user.platforms!) {
                    const k = (p.portal || "").toLowerCase().trim();
                    if (!k) continue;
                    const handle = (p.portalUsername || p.portal_username || p.username || "").trim();
                    const ownershipStatus = p.ownershipStatus || p.ownership_status || "CONNECTED_UNVERIFIED";
                    if (!next[k] || !next[k].username || next[k].username !== handle || next[k].ownershipStatus !== ownershipStatus || next[k].verificationMethod !== (p.verificationMethod || p.verification_method || null)) {
                        next[k] = {
                            ...(prev[k] || {}),
                            portal: k,
                            username: handle,
                            profileUrl: p.link || p.profileUrl || prev[k]?.profileUrl || "",
                            verified: ownershipStatus === "VERIFIED",
                            ownershipStatus,
                            verificationMethod: p.verificationMethod || p.verification_method || null,
                            verifiedAt: p.verifiedAt || p.verified_at || null,
                            displayName: p.displayName || p.display_name || handle,
                            avatarUrl: p.avatarUrl || p.avatar_url || prev[k]?.avatarUrl,
                            stats: p.stats || prev[k]?.stats,
                            syncStatus: p.lastSyncStatus || p.syncStatus || prev[k]?.syncStatus || "valid",
                            lastSyncAt: p.lastSyncAt || p.last_sync_at || prev[k]?.lastSyncAt,
                        };
                        hasChanges = true;
                    }
                }
                if (hasChanges) {
                    try {
                        localStorage.setItem("orbix_connected_portals", JSON.stringify(next));
                    } catch { }
                    return next;
                }
                return prev;
            });
        }
    }, [user?.platforms]);

    useEffect(() => {
        const handleSync = () => {
            try {
                const raw = localStorage.getItem("orbix_connected_portals");
                setConnectedPortals(raw ? JSON.parse(raw) : {});
            } catch {
                setConnectedPortals({});
            }
        };

        window.addEventListener("orbix_portals_updated", handleSync);
        window.addEventListener("storage", handleSync);
        return () => {
            window.removeEventListener("orbix_portals_updated", handleSync);
            window.removeEventListener("storage", handleSync);
        };
    }, []);

    // Formatting date matching the Prodexa screenshot ("Today, 20 January 2029")
    const formattedDate = new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        day: "numeric",
        month: "long",
    }).format(new Date());

    return (
        <div className={`flex-1 flex flex-col h-full min-h-0 overflow-hidden min-w-0 w-full max-w-full ${personalWorkspaceInsetClass}`}>
            {activeTab === "college-events" ? (
                <div className="flex-1 w-full min-h-0 flex flex-col animate-in fade-in duration-200">
                    <CollegeEventsView />
                </div>
            ) : activeTab === "activity" || activeTab === "applications" ? (
                <div className="flex-1 w-full min-h-0 flex flex-col animate-in fade-in duration-200">
                    <StudentActivityView />
                </div>
            ) : activeTab === "clubs" ? (
                <div className="flex-1 w-full min-h-0 flex flex-col animate-in fade-in duration-200">
                    <StudentCampusClubsView />
                </div>
            ) : activeTab === "explore" ? (
                <div className="flex-1 w-full min-h-0 flex flex-col animate-in fade-in duration-200">
                    <ExploreView />
                </div>
            ) : activeTab === "resume" ? (
                <div className="flex-1 w-full min-h-0 flex flex-col animate-in fade-in duration-200">
                    <ResumeManager />
                </div>
            ) : activeTab === "notifications" ? (
                <section
                    aria-label="Orbix Inbox"
                    className={personalWorkspaceFrameClass}
                >
                    <div className="p-4 sm:p-6 lg:p-8 pb-32 sm:pb-32 lg:pb-8 flex-1 space-y-6">
                        <NotificationsView />
                    </div>
                    <SectionBottomIllustration alt="Notifications illustration" />
                </section>
            ) : activeTab === "trends" ? (
                <section
                    aria-label="Orbix Trends"
                    className={personalWorkspaceFrameClass}
                >
                    <div className="p-4 sm:p-6 lg:p-8 pb-32 sm:pb-32 lg:pb-8 flex-1 space-y-6">
                        <TrendsView
                            connectedPortals={connectedPortals}
                            username={user?.username || ""}
                        />
                    </div>
                    <SectionBottomIllustration alt="Trends illustration" />
                </section>
            ) : activeTab === "projects" ? (
                <div className="flex-1 w-full min-h-0 flex flex-col animate-in fade-in duration-200">
                    <ProjectsManagementView />
                </div>
            ) : activeTab === "workspace" ? (
                <div className="flex-1 w-full min-h-0 flex flex-col animate-in fade-in duration-200">
                    <MemberWorkspaceView />
                </div>
            ) : (
                /* Default Dashboard View (Practice vs Development) */
                <section
                    aria-label="Orbix Developer Dashboard"
                    className={personalWorkspaceFrameClass}
                >
                    <div className="min-w-0 px-3 sm:px-5 lg:px-6 pt-4 sm:pt-6 pb-[calc(var(--mobile-dock-clearance)+24px)] flex-1 space-y-5 sm:space-y-6 w-full max-w-[1800px] mx-auto">
                        {/* Dashboard Header Bar */}
                        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 min-w-0">
                            {/* Left: Welcome Greeting */}
                            <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                                    <div className="orbix-page-heading-icon p-2 rounded-xl bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center shrink-0">
                                        <Sparkles className="w-5 h-5 text-black stroke-[2.5]" />
                                    </div>
                                    <h1 className="text-xl sm:text-3xl font-semibold text-black tracking-tight break-words min-w-0">
                                        Welcome, {displayName}!
                                    </h1>
                                </div>
                                <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                                    <span className="text-xs sm:text-sm font-medium text-neutral-600">
                                        {formattedDate}
                                    </span>
                                    {user?.college?.officialName && (
                                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 min-w-0 break-words">
                                            <GraduationCap className="w-3.5 h-3.5 text-black stroke-[2.5]" />
                                            <span>{user.college.officialName}</span>
                                        </span>
                                    )}
                                    <span className="text-xs font-medium text-neutral-600 hidden sm:inline">
                                        · Developer Workspace
                                    </span>
                                </div>
                            </div>

                            {/* Right: Practice/Development Switcher + Search + Profile/Bell */}
                            <div className="w-full xl:w-auto shrink-0">
                                {/* Practice & Development Segmented Switcher */}
                                <div className="grid grid-cols-2 w-full xl:w-auto p-1 rounded-xl bg-white border-2 border-black shadow-[2px_2px_0px_#000]">
                                    <button
                                        type="button"
                                        onClick={() => setActiveDashboardField("practice")}
                                        aria-pressed={activeDashboardField === "practice"}
                                        className={`inline-flex justify-center items-center gap-1.5 sm:gap-2 px-2 sm:px-5 min-h-11 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                                            activeDashboardField === "practice"
                                                ? "bg-black text-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000]"
                                                : "text-neutral-700 hover:text-black hover:bg-[#FAF6EE] border-2 border-transparent"
                                        }`}
                                    >
                                        <Code2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                                        <span>Practice</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setActiveDashboardField("development")}
                                        aria-pressed={activeDashboardField === "development"}
                                        className={`inline-flex justify-center items-center gap-1.5 sm:gap-2 px-2 sm:px-5 min-h-11 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                                            activeDashboardField === "development"
                                                ? "bg-black text-[#a2ff86] border-2 border-black shadow-[2px_2px_0px_#000]"
                                                : "text-neutral-700 hover:text-black hover:bg-[#FAF6EE] border-2 border-transparent"
                                        }`}
                                    >
                                        <GitBranch className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                                        <span>Development</span>
                                    </button>
                                </div>

                            </div>
                        </div>

                        <Suspense fallback={<div className="min-h-[360px] rounded-2xl bg-white border-2 border-black flex items-center justify-center"><WorkspacePanelLoader /></div>}>
                        {/* PRACTICE VIEW */}
                        {activeDashboardField === "practice" && (
                            <div className="w-full space-y-6 animate-in fade-in duration-200">
                                <CodingSubmissionsTable
                                    connectedPortals={connectedPortals}
                                    username={user?.username || ""}
                                />
                                <PracticeAnalyticsSection
                                    connectedPortals={connectedPortals}
                                    username={user?.username || ""}
                                />
                                <ContestPerformanceSection
                                    connectedPortals={connectedPortals}
                                    username={user?.username || ""}
                                />
                            </div>
                        )}

                        {/* DEVELOPMENT VIEW */}
                        {activeDashboardField === "development" && (
                            <div className="w-full space-y-6 animate-in fade-in duration-200">
                                <DevelopmentContributionsTable
                                    connectedPortals={connectedPortals}
                                    username={user?.username || ""}
                                />
                                <DevelopmentAnalyticsSection
                                    connectedPortals={connectedPortals}
                                    username={user?.username || ""}
                                />
                            </div>
                        )}
                        </Suspense>
                    </div>

                    {/* Bottom Illustration Banner */}
                    <SectionBottomIllustration alt="Dashboard workspace illustration" />
                </section>
            )}
        </div>
    );
}
