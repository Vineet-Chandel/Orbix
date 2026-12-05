import "../common/sidebarIconMotion.css";
import { Suspense, useState } from "react";
import { preload } from "react-dom";
import { Outlet, useLocation } from "react-router-dom";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { Sidebar } from "./Sidebar";
import { personalWorkspaceFrameClass, personalWorkspaceInsetClass } from "./personalWorkspaceStyles";
import { getWorkspaceTab } from "./workspaceTabs";
import { OfficialAnnouncementsHost } from "../../components/OfficialAnnouncementsHost";

export default function PersonalWorkspaceLayout() {
    const { pathname } = useLocation();
    const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

    preload("/orbix-pixel-loader.svg", { as: "image" });

    return (
        <div className="flex h-screen w-full max-w-full min-w-0 bg-white text-neutral-900 overflow-hidden font-sans">
            <Sidebar
                activeTab={getWorkspaceTab(pathname)}
                isOpen={isMobileSidebarOpen}
                onClose={() => setIsMobileSidebarOpen(false)}
            />

            <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden min-w-0">
                <OfficialAnnouncementsHost audience="personal" />
                <Suspense fallback={
                    <div className={`flex min-h-0 min-w-0 flex-1 ${personalWorkspaceInsetClass}`}>
                        <div className={personalWorkspaceFrameClass}>
                            <WorkspacePanelLoader />
                        </div>
                    </div>
                }>
                    <Outlet context={() => setIsMobileSidebarOpen(true)} />
                </Suspense>
            </div>
        </div>
    );
}
