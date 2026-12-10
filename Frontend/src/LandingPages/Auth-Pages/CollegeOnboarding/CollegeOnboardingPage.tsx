import "../authShowcase.css";
import React, { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Building, Clock, PlusCircle, ShieldCheck } from "lucide-react";
import { AuthLayout } from "../AuthLayout";
import { CollegeAutocomplete } from "../../../components/CollegeAutocomplete";
import { updateProfile, type InstitutionItem } from "../../../utils/profileApi";
import { useToast } from "../../../context/ToastContext";
import { useAppDispatch, useAppSelector, updateUserProfile, fetchUserProfile } from "../../../store";
import { OrbixLoader } from "../../../components/ui/loader";

export default function CollegeOnboardingPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const toast = useToast();
    const dispatch = useAppDispatch();
    const { user, isAuthenticated, loading: userLoading } = useAppSelector((state) => state.user);

    const [selectedCollege, setSelectedCollege] = useState<InstitutionItem | null>(null);
    const [saving, setSaving] = useState(false);

    const rawReturnTo = searchParams.get("redirect") || searchParams.get("returnTo");
    const redirectTarget = (rawReturnTo && rawReturnTo !== "/dashboard") ? rawReturnTo : "/onboarding";

    // Pre-populate if user already has an affiliated college
    useEffect(() => {
        if (user?.collegeId && !selectedCollege) {
            const officialName = typeof user.college === "object" && user.college?.officialName
                ? user.college.officialName
                : (typeof user.college === "string" ? user.college : "Affiliated Institution");
            setSelectedCollege({
                id: user.collegeId,
                officialName,
            });
        }
    }, [user, selectedCollege]);

    // Check if user is authenticated
    useEffect(() => {
        const token = localStorage.getItem("orbix_token");
        if (!userLoading && !isAuthenticated && !token) {
            navigate(`/auth/signin?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`, { replace: true });
        }
    }, [userLoading, isAuthenticated, navigate]);

    const handleSaveAndContinue = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!selectedCollege?.id) {
            toast.error("Please search and select your college/university from the verified directory.", {
                title: "College Required",
            });
            return;
        }

        setSaving(true);
        try {
            await updateProfile({ collegeId: selectedCollege.id });
            dispatch(updateUserProfile({
                collegeId: selectedCollege.id,
                college: selectedCollege,
            }));
            // Also refresh in background to ensure all calculated fields (campus rank, lock dates) are synced
            dispatch(fetchUserProfile({ force: true })).catch(() => {});

            toast.success(`Successfully affiliated with ${selectedCollege.officialName}!`, {
                title: "Campus Linked",
            });

            navigate(redirectTarget, { replace: true });
        } catch (err: any) {
            console.error("Failed to save college affiliation:", err);
            toast.error(err?.message || "Failed to save college selection. Please try again.", {
                title: "Update Failed",
            });
        } finally {
            setSaving(false);
        }
    };

    const handleSkip = () => {
        toast.info("You can link or change your college anytime from your Profile settings.", {
            title: "Affiliation Skipped",
        });
        navigate(redirectTarget, { replace: true });
    };

    return (
        <AuthLayout
            title="Link your college"
            subtitle="Connect your campus to join university leaderboards, official student chapters, and campus hackathons."
            mode="signup"
            switchText=""
            switchLinkText=""
            switchLinkHref={redirectTarget}
            showSocialAuth={false}
            showSwitchLink={false}
            compactHeader={true}
            headerSlot={
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#FFE566] border-2 border-black text-[11px] font-black uppercase tracking-wider text-black shadow-[1.5px_1.5px_0px_#000]">
                        <Building className="w-3.5 h-3.5 stroke-[2.5]" />
                        Step 1 of 2
                    </span>
                    <span className="text-xs font-bold text-neutral-600">
                        Campus setup • Optional
                    </span>
                </div>
            }
        >
            <form onSubmit={handleSaveAndContinue} className="space-y-4">
                <div className="rounded-2xl border-2 border-black bg-white p-4 sm:p-5 shadow-[4px_4px_0px_#000] space-y-3.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label
                            htmlFor="onboarding-college-search"
                            className="text-xs sm:text-[13px] font-black uppercase tracking-wide text-black"
                        >
                            {selectedCollege?.id ? "Selected institution" : "Find your college"}
                        </label>
                        {selectedCollege?.id ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#a2ff86] border border-black text-[10px] font-black uppercase tracking-wide text-black">
                                Ready to link
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF6EE] border border-black/30 text-[10px] font-bold text-neutral-700">
                                Verified directory
                            </span>
                        )}
                    </div>

                    <CollegeAutocomplete
                        inputId="onboarding-college-search"
                        value={selectedCollege?.id || null}
                        selectedCollege={selectedCollege}
                        onChange={(college) => setSelectedCollege(college)}
                        disabled={saving}
                        canChangeCollege={user?.canChangeCollege}
                        showChangeWarningModal={user?.canChangeCollege === false}
                        collegeUpdatedAt={user?.collegeUpdatedAt}
                        collegeLockRemainingMs={user?.collegeLockRemainingMs}
                        nextAllowedCollegeChangeAt={user?.nextAllowedCollegeChangeAt}
                        hideFooterNote={true}
                        selectedCardVariant="inline"
                        renderUnselectedFooter={(openRequestModal) => (
                            <div className="mt-2.5 space-y-2.5">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs text-neutral-600 font-medium leading-relaxed">
                                    <span>Type at least 2 characters (name, IIT/NIT, or city).</span>
                                    <button
                                        type="button"
                                        onClick={openRequestModal}
                                        className="inline-flex items-center gap-1 text-black font-black underline underline-offset-2 hover:text-emerald-700 transition-colors cursor-pointer self-start sm:self-auto shrink-0 py-0.5"
                                    >
                                        <PlusCircle className="w-3.5 h-3.5 stroke-[2.5]" />
                                        <span>College not listed?</span>
                                    </button>
                                </div>
                            </div>
                        )}
                    />

                    {/* Verification & 3-day lock context (always clear before and after selection) */}
                    <div className="pt-3 border-t border-black/15 space-y-2 text-xs text-neutral-700 leading-relaxed">
                        <div className="flex items-start gap-2">
                            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5 stroke-[2.5]" />
                            <span className="font-medium">
                                {selectedCollege?.id
                                    ? `Cross-checked with official AISHE & UGC registers. Saving links your profile and campus rank to ${selectedCollege.officialName}.`
                                    : "Orbix matches against official AISHE & UGC directories so campus leaderboards and chapters stay authentic."}
                            </span>
                        </div>
                        <div className="flex items-start gap-2 text-neutral-600">
                            <Clock className="w-4 h-4 text-neutral-700 shrink-0 mt-0.5 stroke-[2.25]" />
                            <span className="font-medium">
                                <strong className="font-bold text-black">3-day identity lock:</strong> Once saved, you can switch or remove your college again after 72 hours.
                            </span>
                        </div>
                    </div>
                </div>

                {/* Primary & Secondary Actions */}
                <div className="space-y-2.5 pt-1">
                    <button
                        type="submit"
                        disabled={saving}
                        className={`w-full min-h-[48px] font-black rounded-xl py-3 px-4 flex items-center justify-center gap-2 border-2 border-black shadow-[3px_3px_0px_#000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            selectedCollege?.id
                                ? "bg-black text-white hover:bg-neutral-800"
                                : "bg-neutral-900 text-white hover:bg-black"
                        }`}
                    >
                        {saving ? (
                            <>
                                <OrbixLoader size="sm" variant="inline" />
                                <span>Linking your college…</span>
                            </>
                        ) : (
                            <>
                                <span>Save & Continue</span>
                                <ArrowRight className="w-4 h-4 stroke-[3]" />
                            </>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={handleSkip}
                        disabled={saving}
                        className="w-full min-h-[44px] bg-white hover:bg-neutral-100 text-black font-bold text-xs sm:text-sm py-2.5 px-4 rounded-xl border-2 border-black shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-center cursor-pointer disabled:opacity-50"
                    >
                        Skip for now — go to coding profiles
                    </button>

                    <p className="text-[11px] text-center font-medium text-neutral-600 pt-0.5">
                        You can link or update your college later in Profile settings.
                    </p>
                </div>
            </form>
        </AuthLayout>
    );
}
