import { AccountCenterView } from "../Settings/AccountCenterView";
import { SettingsHeader, SettingsBreadcrumbs, isAccountCenterSubview } from "../Settings/SettingsNavigation";
import { EducatorDataArchive } from "./EducatorDataArchive";
import { PrimaryEmailCard } from "../Settings/PrimaryEmailCard";
import { PrimaryEmailVerificationCard } from "../Settings/PrimaryEmailVerificationCard";
import { EducatorUsernameSettings } from "./EducatorUsernameSettings";
import { useEducatorSignOut } from "./EducatorSignOut";
import { SettingsHub } from "../Settings/SettingsHub";
import { SettingDetailView } from "../Settings/SettingDetailView";
import type { SettingsViewKey } from "../Settings/types";
import { ConfirmationModal } from "../../components/ConfirmationModal";
import { SectionBottomIllustration } from "../common/SectionBottomIllustration";
import EducatorStatusPage from "../../LandingPages/Auth-Pages/Educator/EducatorStatusPage";
import { useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { BadgeCheck, ShieldCheck } from "lucide-react";
import { EDUCATOR_PLATFORM_LIMIT, type EducatorStatus } from "../../../../shared/educatorPlatforms";
import { useAppDispatch } from "../../store";
import { educatorApi, useEducatorPlatformsQuery, useEducatorSavedPreviewQuery, useEducatorVisibilityQuery } from "../../store/educatorApi";
import { educatorRequest } from "../../api/educatorApi";
import { ToastFeedback, useToast } from "../../context/ToastContext";
import { FormInput } from "../../LandingPages/Auth-Pages/FormInput";
import { useFormTask } from "../../LandingPages/Auth-Pages/Educator/EducatorAuthForms";
import { cardClass, linkClass, PrimaryButton } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { EducatorPrivacy } from "./WorkspacePages";

function EmailForm({ account }: { account: EducatorStatus }) {
    const dispatch = useAppDispatch();
    const toast = useToast();
    const { busy, error, run } = useFormTask();
    const [revision, setRevision] = useState("");
    const [email, setEmail] = useState("");
    const [editing, setEditing] = useState(false);
    return (
        <PrimaryEmailCard email={account.email} verified={Boolean(account.emailVerifiedAt)} pending={Boolean(revision)} actions={
            !editing && <button type="button"
                className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-black px-5 py-2.5 text-sm font-black uppercase text-white shadow-[3px_3px_0px_#000]"
                onClick={() => setEditing(true)}>Change Email Address</button>
        }>
        {editing && <form
            className="space-y-3"
            onSubmit={(event) => {
                event.preventDefault();
                const fields = Object.fromEntries(new FormData(event.currentTarget));
                void run(async () => {
                    if (!revision) {
                        const result = await educatorRequest<{ id: string }>("/settings/email/start", { ...fields, email });
                        setRevision(result.id);
                        return;
                    }
                    await educatorRequest("/settings/email/confirm", { ...fields, id: revision });
                    setRevision("");
                    setEmail("");
                    setEditing(false);
                    dispatch(educatorApi.util.invalidateTags(["EducatorAccount"]));
                    toast.success("Sign-in email updated.");
                });
            }}
        >
            <h2 className="text-lg font-semibold">Change sign-in email</h2>
            <fieldset key={revision} disabled={busy} className="space-y-3">
                {revision ? (
                    <>
                        <FormInput
                            label={`Code sent to ${account.email}`}
                            name="oldCode"
                            required
                            inputMode="numeric"
                            pattern="[0-9]{6}"
                            maxLength={6}
                        />
                        <FormInput
                            label={`Code sent to ${email}`}
                            name="newCode"
                            required
                            inputMode="numeric"
                            pattern="[0-9]{6}"
                            maxLength={6}
                        />
                        <button type="button" className={linkClass} onClick={() => setRevision("")}>
                            Start again
                        </button>
                    </>
                ) : (
                    <>
                        <p className="text-sm">
                            We’ll send a code to {account.email} and a second code to your new address.
                        </p>
                        <FormInput
                            label="New email"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            maxLength={254}
                            required
                        />
                        <FormInput
                            label="Current password"
                            name="currentPassword"
                            type="password"
                            autoComplete="current-password"
                            required
                        />
                    </>
                )}
            </fieldset>
            <ToastFeedback message={error} />
            <PrimaryButton busy={busy}>{revision ? "Confirm email change" : "Send verification codes"}</PrimaryButton>
            <button type="button" className={linkClass} disabled={busy} onClick={() => { setRevision(""); setEditing(false); }}>Cancel</button>
        </form>}
        </PrimaryEmailCard>
    );
}

function AccountStanding({ account }: { account: EducatorStatus }) {
    const platforms = useEducatorPlatformsQuery();
    const verified = Boolean(account.platform?.verifiedAt);
    const active = (account.status ?? (verified ? "active" : "verification_required")) === "active";
    return <div className="space-y-5">
        <section className={`${cardClass} space-y-4`}>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-black/10 pb-4">
                <div className="space-y-1">
                    <h3 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
                        Account Standing
                        <span className={`rounded-full border-2 border-black px-3 py-1 text-xs ${active ? "bg-[#a2ff86]" : "bg-[#FFE566]"}`}>
                            {active ? "Good Standing" : "Verification Required"}
                        </span>
                    </h3>
                    <p className="text-sm text-neutral-600">Verification, security, and platform limits for your account.</p>
                </div>
                <p className="break-all text-xs font-bold text-neutral-600">Account ID <span className="block font-mono text-black">{account.id}</span></p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 rounded-xl border-2 border-black bg-[#FAF6EE] p-4">
                    <h4 className="flex items-center gap-2 text-sm font-semibold"><BadgeCheck size={16} /> Email verification</h4>
                    <p className="text-sm">{account.emailVerifiedAt ? "Verified" : "Verification required"}</p>
                </div>
                <div className="space-y-1 rounded-xl border-2 border-black bg-[#FAF6EE] p-4">
                    <h4 className="text-sm font-semibold">Primary platform</h4>
                    <p className="text-sm">{verified ? "Ownership verified" : "Verification required"}</p>
                </div>
                <div className="space-y-1 rounded-xl border-2 border-black bg-[#FAF6EE] p-4">
                    <h4 className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={16} /> Account security</h4>
                    <p className="text-sm">{account.loginOtp ? "Two-step sign-in enabled" : "Password sign-in"}</p>
                </div>
            </div>
        </section>
        <section className={`${cardClass} space-y-3`}>
            <h3 className="text-lg font-semibold">Platform Capabilities &amp; Quotas</h3>
            <p className="text-sm">
                {platforms.data ? `${platforms.data.platforms.length} of ${EDUCATOR_PLATFORM_LIMIT} linked platforms`
                    : platforms.isError ? "Couldn’t load the linked platform count." : "Loading linked platforms…"}
            </p>
            {platforms.isError && <button type="button" className={linkClass} onClick={() => void platforms.refetch()}>Try again</button>}
            <Link className={linkClass} to="/educator/status">Manage verified platforms</Link>
        </section>
    </div>;
}

const views = {
    "account-center": "Account Center",
    "verify-account": "Verify Account",
    "account-privacy": "Account & Privacy",
    "password-security": "Password and Security",
    "manage-account": "Manage Account",
    "help": "Help",
    "privacy-center": "Privacy Center",
    "account-status": "Account Status",
    "about": "About",
} as const;

const legacyViews: Record<string, keyof typeof views> = {
    profile: "account-center", email: "manage-account", platform: "verify-account",
    privacy: "account-privacy", password: "password-security", export: "manage-account", sessions: "password-security",
};

export default function EducatorSettings() {
    const account = useOutletContext<EducatorStatus>();
    const [params, setParams] = useSearchParams();
    const [showLogout, setShowLogout] = useState(false);
    const { signOut, error, busy } = useEducatorSignOut();
    const legacy = params.get("section");
    const requested = params.get("view") ?? (legacy && Object.hasOwn(legacyViews, legacy) ? legacyViews[legacy] : null);
    const view = requested && Object.hasOwn(views, requested) ? requested as keyof typeof views : "hub";
    const visibility = useEducatorVisibilityQuery(undefined, { skip: view !== "hub" && view !== "account-center" });
    const preview = useEducatorSavedPreviewQuery(account.platform?.id ?? "", { skip: (view !== "hub" && view !== "account-center") || !account.platform?.verifiedAt || account.platform.platform === "x" });
    const selectView = (next: SettingsViewKey) => setParams(next === "hub" ? {} : { view: next });
    const back = () => selectView(isAccountCenterSubview(view) ? "account-center" : "hub");
    const user = { ...account, avatarUrl: preview.currentData?.profile?.avatar ?? account.avatarUrl, isEmailVerified: Boolean(account.emailVerifiedAt) };
    const content = view === "verify-account" ? (
        <div className="flex flex-col gap-4">
            <PrimaryEmailVerificationCard
                email={account.email}
                verified={user.isEmailVerified}
                onManageEmail={() => selectView("manage-account")}
            />
            <EducatorStatusPage showAccount={false} />
        </div>
    )
        : view === "manage-account" ? <><EmailForm account={account} /><EducatorUsernameSettings account={account} /><EducatorDataArchive email={account.email} /></>
        : view === "account-status" ? <AccountStanding account={account} />
        : undefined;

    return <>
        <div className="w-full flex-1 space-y-6 p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8">
            {view === "hub" ? <>
                <SettingsHeader description="Manage your Creator account, privacy controls, security, and platform preferences." />
                <SettingsHub educator user={user} isPublic={visibility.data?.visible}
                    onSelectView={selectView} onRequestLogout={() => setShowLogout(true)} />
            </> : <>
                <SettingsBreadcrumbs view={view} label={views[view]} onSelectView={selectView} />
                {view === "account-center" ? <AccountCenterView educator user={user} isPublic={visibility.data?.visible}
                    onBack={back} onSelectView={selectView} />
                    : view === "account-privacy" ? <EducatorPrivacy onBack={back} />
                    : <SettingDetailView key={view} educator viewKey={view} user={user} onBack={back} onSelectView={selectView} content={content} />}
            </>}
        </div>
        <SectionBottomIllustration alt="Settings workspace illustration" />
        {showLogout && <ToastFeedback message={error} />}
        <ConfirmationModal isOpen={showLogout} title="Log out of Orbix?" description={`Sign out of ${account.email} on this device?`}
            isLoading={busy} onClose={() => setShowLogout(false)} onConfirm={signOut} confirmText="Log Out" variant="danger" />
    </>;
}
