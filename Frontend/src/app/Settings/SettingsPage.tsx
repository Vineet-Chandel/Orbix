import { SettingsHeader, SettingsBreadcrumbs, isAccountCenterSubview } from "./SettingsNavigation";
import { beginSignOut } from "../../api/authRequests";
import { useState, useEffect, useRef } from "react";
import { useSearchParams, useNavigate, useOutletContext } from "react-router-dom";
import { useAppDispatch, useAppSelector, updateUserProfile, clearUser } from "../../store";
import { useToast } from "../../context/ToastContext";
import { updateProfile } from "../../utils/profileApi";
import { SectionBottomIllustration } from "../common/SectionBottomIllustration";
import { ConfirmationModal } from "../../components/ConfirmationModal";
import type { SettingsViewKey } from "./types";
import { SettingsHub } from "./SettingsHub";
import { AccountCenterView } from "./AccountCenterView";
import { AccountPrivacyView } from "./AccountPrivacyView";
import { SettingDetailView } from "./SettingDetailView";

export default function SettingsPage() {
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const openMobileSidebar = useOutletContext<() => void>();
    const toast = useToast();
    const { user } = useAppSelector((state) => state.user);

    const [searchParams, setSearchParams] = useSearchParams();
    const contentScrollRef = useRef<HTMLDivElement>(null);

    // Active subview determined by URL ?view= query parameter (defaults to "hub")
    const currentView = (searchParams.get("view") as SettingsViewKey) || "hub";

    const [isUpdating, setIsUpdating] = useState(false);
    const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
    const [isLoggingOut] = useState(false);

    // Controlled public profile state directly from user
    const [isPublic, setIsPublic] = useState<boolean>(() => {
        return user?.isPublic !== false;
    });

    // Synchronize local state if user changes in Redux
    useEffect(() => {
        if (user) {
            setIsPublic(user.isPublic !== false);
        }
    }, [user?.isPublic]);

    // Handle view navigation
    const handleSelectView = (view: SettingsViewKey) => {
        if (view === "hub") {
            setSearchParams({});
        } else {
            setSearchParams({ view });
        }
        // Smoothly scroll back to top of main card content
        contentScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    };

    // Handle instant zero-lag privacy toggle
    const handleTogglePrivacy = async (newIsPublic: boolean) => {
        if (isUpdating) return;

        // 1. Synchronously update local and Redux state immediately (ZERO LAG)
        setIsPublic(newIsPublic);

        if (!newIsPublic) {
            // Turning Private: automatically cascades hire, resume, and open-to-work to false
            dispatch(
                updateUserProfile({
                    isPublic: false,
                    isHireable: false,
                    isOpenToWork: false,
                    isResumePublic: false,
                })
            );
        } else {
            // Turning Public
            dispatch(
                updateUserProfile({
                    isPublic: true,
                })
            );
        }

        // 2. Persist to backend database via PUT /api/profile
        setIsUpdating(true);
        try {
            const payload: any = {
                isPublic: newIsPublic,
            };

            if (!newIsPublic) {
                payload.isHireable = false;
                payload.isOpenToWork = false;
            }

            const updatedUser = await updateProfile(payload);

            if (updatedUser) {
                dispatch(updateUserProfile(updatedUser));
            }

            if (!newIsPublic) {
                toast.success(
                    "Hire, resume, and open to work buttons have been automatically disabled.",
                    { title: "Profile is now Private" }
                );
            } else {
                toast.success(
                    "Your developer showcase and platform analytics are visible to the public.",
                    { title: "Profile is now Public" }
                );
            }
        } catch (err: any) {
            console.error("Failed to update profile privacy:", err);
            // Revert state if request failed
            setIsPublic(!newIsPublic);
            dispatch(
                updateUserProfile({
                    isPublic: !newIsPublic,
                })
            );
            toast.error(
                err?.message || "Could not save your privacy preferences. Please try again.",
                { title: "Failed to update privacy" }
            );
        } finally {
            setIsUpdating(false);
        }
    };

    // Handle logout action
    const handleConfirmLogout = () => {
        const revocation = beginSignOut();
        dispatch(clearUser());
        navigate("/auth/signin", { replace: true });
        void revocation.catch((error) => console.warn("[Auth]", error.message));
    };

    // Render active view based on currentView
    const renderActiveView = () => {
        if (currentView === "hub") {
            return (
                <SettingsHub
                    user={user}
                    isPublic={isPublic}
                    onSelectView={handleSelectView}
                    onRequestLogout={() => setIsLogoutModalOpen(true)}
                />
            );
        }

        if (currentView === "account-center") {
            return (
                <AccountCenterView
                    user={user}
                    isPublic={isPublic}
                    onSelectView={handleSelectView}
                    onBack={() => handleSelectView("hub")}
                />
            );
        }

        if (currentView === "account-privacy") {
            return (
                <AccountPrivacyView
                    user={user}
                    isPublic={isPublic}
                    isUpdating={isUpdating}
                    onTogglePrivacy={handleTogglePrivacy}
                    onBack={() => handleSelectView("account-center")}
                />
            );
        }

        return (
            <SettingDetailView
                viewKey={currentView}
                user={user}
                onBack={() => {
                    if (isAccountCenterSubview(currentView)) {
                        handleSelectView("account-center");
                    } else {
                        handleSelectView("hub");
                    }
                }}
                onSelectView={handleSelectView}
            />
        );
    };

    return (
        <>
            {/* Main Content Area */}
            <div className="flex-1 flex flex-col h-full min-h-0 overflow-y-auto min-w-0 p-2 sm:p-3 lg:p-3">
                <section
                    ref={contentScrollRef}
                    aria-label="Account Settings & Preferences"
                    className="flex-1 w-full min-h-0 bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] overflow-y-auto scrollbar-none flex flex-col justify-between"
                >
                    <div className="p-4 sm:p-6 lg:p-8 pb-24 sm:pb-24 lg:pb-8 flex-1 space-y-6 w-full">
                        {currentView === "hub" ? <SettingsHeader />
                            : <SettingsBreadcrumbs view={currentView} onSelectView={handleSelectView} onOpenSidebar={openMobileSidebar} />}

                        {/* Active View Container */}
                        {renderActiveView()}
                    </div>

                    {/* Bottom Full-Width Desk Illustration (Matching all app sections) */}
                    <SectionBottomIllustration alt="Settings workspace illustration" />
                </section>
            </div>

            {/* Logout Confirmation Modal */}
            <ConfirmationModal
                isOpen={isLogoutModalOpen}
                onClose={() => !isLoggingOut && setIsLogoutModalOpen(false)}
                onConfirm={handleConfirmLogout}
                isLoading={isLoggingOut}
                title="Log out of Orbix?"
                description={
                    <span>
                        Are you sure you want to sign out of{" "}
                        <strong className="text-black font-black">
                            @{user?.username || "your account"}
                        </strong>
                        ? You can log back in at any time with your credentials.
                    </span>
                }
                confirmText={isLoggingOut ? "Signing out..." : "Log Out"}
                cancelText="Cancel"
                variant="danger"
            />
        </>
    );
}
