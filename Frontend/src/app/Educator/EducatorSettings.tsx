import { useEducatorSignOut } from "./EducatorSignOut";
import { SettingsHub } from "../Settings/SettingsHub";
import { SettingDetailView } from "../Settings/SettingDetailView";
import type { SettingsViewKey } from "../Settings/types";
import { ConfirmationModal } from "../../components/ConfirmationModal";
import { SectionBottomIllustration } from "../common/SectionBottomIllustration";
import EducatorStatusPage from "../../LandingPages/Auth-Pages/Educator/EducatorStatusPage";
import { useState } from "react";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { ArrowLeft, BadgeCheck, Settings, ShieldCheck } from "lucide-react";
import { EDUCATOR_PLATFORM_LIMIT, teachingCategories, type EducatorStatus } from "../../../../shared/educatorPlatforms";
import { useAppDispatch } from "../../store";
import { educatorApi, useEducatorPlatformsQuery, useEducatorSavedPreviewQuery, useEducatorSessionsQuery, useEducatorVisibilityQuery } from "../../store/educatorApi";
import { educatorRequest } from "../../api/educatorApi";
import { ToastFeedback, useToast } from "../../context/ToastContext";
import { NeoSelect } from "../../components/NeoSelect";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { FormInput } from "../../LandingPages/Auth-Pages/FormInput";
import { PasswordFields, useFormTask } from "../../LandingPages/Auth-Pages/Educator/EducatorAuthForms";
import { cardClass, linkClass, PrimaryButton } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { EducatorPrivacy } from "./WorkspacePages";

function ProfileForm({ account }: { account: EducatorStatus }) {
    const dispatch = useAppDispatch();
    const toast = useToast();
    const { busy, error, run } = useFormTask();
    const [category, setCategory] = useState(account.category || "");
    return (
        <form
            className={`${cardClass} space-y-4`}
            onSubmit={(e) => {
                e.preventDefault();
                const body = { ...Object.fromEntries(new FormData(e.currentTarget)), category };
                void run(async () => {
                    await educatorRequest("/settings/profile", body);
                    dispatch(educatorApi.util.invalidateTags(["EducatorAccount"]));
                    toast.success("Account details saved.");
                });
            }}
        >
            <h3 className="text-lg font-black">Account details</h3>
            <p className="text-sm">Verified email · {account.email}</p>
            <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
                <FormInput name="firstName" label="First name" required maxLength={50} defaultValue={account.firstName} />
                <FormInput name="lastName" label="Last name" required maxLength={50} defaultValue={account.lastName} />
                <FormInput
                    name="creatorName"
                    label="Creator or channel name"
                    required
                    maxLength={100}
                    defaultValue={account.creatorName}
                />
                <NeoSelect
                    label="Teaching category"
                    value={category}
                    onChange={setCategory}
                    options={[
                        { value: "", label: "Choose a category" },
                        ...teachingCategories.map((value) => ({ value, label: value })),
                    ]}
                />
            </fieldset>
            <ToastFeedback message={error} />
            <PrimaryButton busy={busy}>Save account details</PrimaryButton>
        </form>
    );
}

function EmailForm({ account }: { account: EducatorStatus }) {
    const dispatch = useAppDispatch();
    const toast = useToast();
    const { busy, error, run } = useFormTask();
    const [revision, setRevision] = useState("");
    const [email, setEmail] = useState("");
    return (
        <form
            className={`${cardClass} space-y-3`}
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
                    dispatch(educatorApi.util.invalidateTags(["EducatorAccount"]));
                    toast.success("Sign-in email updated.");
                });
            }}
        >
            <h2 className="text-lg font-black">Change sign-in email</h2>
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
        </form>
    );
}

function PasswordForm() {
    const [current, setCurrent] = useState("");
    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const toast = useToast();
    const { busy, error, run } = useFormTask();
    return (
        <form
            className={`${cardClass} space-y-4`}
            onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                    await educatorRequest("/settings/password", {
                        currentPassword: current,
                        password,
                        passwordConfirm: confirm,
                    });
                    setCurrent("");
                    setPassword("");
                    setConfirm("");
                    toast.success("Password updated. Other educator sessions signed out.");
                });
            }}
        >
            <h3 className="text-lg font-black">Change password</h3>
            <fieldset disabled={busy} className="space-y-3">
                <FormInput
                    label="Current password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={current}
                    onChange={(e) => setCurrent(e.target.value)}
                />
                <PasswordFields password={password} confirmation={confirm} onPassword={setPassword} onConfirm={setConfirm} />
            </fieldset>
            <ToastFeedback message={error} />
            <PrimaryButton busy={busy}>Change password</PrimaryButton>
            <Link className={linkClass} to="/auth/signin?tab=educator&view=forgot-password">
                Forgot your password?
            </Link>
        </form>
    );
}

function SignInVerification({ enabled }: { enabled: boolean }) {
    const dispatch = useAppDispatch();
    const toast = useToast();
    const [challengeId, setChallengeId] = useState("");
    const [password, setPassword] = useState("");
    const { run, busy, error } = useFormTask();
    return (
        <form
            className={`${cardClass} space-y-3`}
            onSubmit={(event) => {
                event.preventDefault();
                const fields = Object.fromEntries(new FormData(event.currentTarget));
                void run(async () => {
                    const result = await educatorRequest<{ challengeId?: string }>("/settings/login-otp", {
                        ...fields,
                        enabled: !enabled,
                        currentPassword: password,
                        challengeId,
                    });
                    if (result.challengeId) {
                        setChallengeId(result.challengeId);
                        return;
                    }
                    setChallengeId("");
                    setPassword("");
                    dispatch(educatorApi.util.invalidateTags(["EducatorAccount"]));
                    toast.success("Sign-in verification updated.");
                });
            }}
        >
            <h2 className="font-black">Two-step sign-in</h2>
            <p className="text-sm">Email codes at sign-in are {enabled ? "enabled" : "disabled"}.</p>
            <FormInput
                id="otp-password"
                label="Current password"
                type="password"
                autoComplete="current-password"
                required
                disabled={Boolean(challengeId)}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
            />
            {challengeId && (
                <FormInput
                    label="Email verification code"
                    name="code"
                    required
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                />
            )}
            <ToastFeedback message={error} />
            <PrimaryButton busy={busy}>
                {challengeId ? "Confirm change" : enabled ? "Disable sign-in codes" : "Enable sign-in codes"}
            </PrimaryButton>
            {challengeId && (
                <button type="button" disabled={busy} className={linkClass} onClick={() => setChallengeId("")}>
                    Start again
                </button>
            )}
        </form>
    );
}

function Sessions() {
    const sessions = useEducatorSessionsQuery();
    const { busy, error, run } = useFormTask();
    return (
        <section className={`${cardClass} space-y-4`}>
            <h2 className="text-lg font-black">Where you’re logged in</h2>
            {sessions.isLoading ? (
                <WorkspacePanelLoader />
            ) : sessions.error ? (
                <>
                    <ToastFeedback message="Couldn’t load educator sessions." />
                    <button className={linkClass} onClick={() => void sessions.refetch()}>
                        Try again
                    </button>
                </>
            ) : (
                <ul className="divide-y">
                    {sessions.data?.sessions.map((session, i) => (
                        <li key={i} className="py-2">
                            <strong>{session.current ? "This session" : "Other session"}</strong>
                            <p className="text-sm">
                                Signed in {new Date(session.createdAt).toLocaleString()} · Expires{" "}
                                {new Date(session.expiresAt).toLocaleDateString()}
                            </p>
                        </li>
                    ))}
                </ul>
            )}
            {sessions.data?.sessions.some((session) => !session.current) && (
                <PrimaryButton
                    busy={busy}
                    onClick={() =>
                        void run(async () => {
                            await educatorRequest("/settings/sessions/revoke-others", {});
                            await sessions.refetch();
                        })
                    }
                >
                    Sign out other sessions
                </PrimaryButton>
            )}
            <ToastFeedback message={error} />
        </section>
    );
}

function AccountExport() {
    const { busy, error, run } = useFormTask();
    return (
        <form
            className={`${cardClass} space-y-3`}
            onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const fields = Object.fromEntries(new FormData(form));
                void run(async () => {
                    const archive = await educatorRequest("/settings/export", fields);
                    const url = URL.createObjectURL(
                        new Blob([JSON.stringify(archive, null, 2)], { type: "application/json" }),
                    );
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "orbix-educator-account.json";
                    link.click();
                    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                    form.reset();
                });
            }}
        >
            <h2 className="font-black">Download account data</h2>
            <p className="text-sm">
                Download your educator profile, platform verification details, privacy choices, profile visits, and Help tickets as JSON.
            </p>
            <FormInput
                name="currentPassword"
                label="Current password"
                type="password"
                required
                autoComplete="current-password"
            />
            <ToastFeedback message={error} />
            <PrimaryButton busy={busy}>Download account data</PrimaryButton>
        </form>
    );
}

function DeactivateAccount() {
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const { busy, error, run, setError } = useFormTask();
    const [confirming, setConfirming] = useState(false);
    return <section className={`${cardClass} space-y-3`}>
        <h3 className="text-lg font-black">Deactivate account</h3>
        <p className="text-sm">Hide your public profile and sign out on every device. Sign in again to reactivate your account.</p>
        {confirming ? <form className="space-y-3" onSubmit={event => {
            event.preventDefault();
            const fields = Object.fromEntries(new FormData(event.currentTarget));
            void run(async () => {
                await educatorRequest("/settings/deactivate", fields);
                dispatch(educatorApi.util.resetApiState());
                navigate("/auth/signin?tab=educator", { replace: true });
            });
        }}>
            <FormInput id="deactivate-current-password" label="Current password" name="currentPassword"
                type="password" autoComplete="current-password" required readOnly={busy} />
            <ToastFeedback message={error} />
            <PrimaryButton busy={busy}>Confirm deactivation</PrimaryButton>
            <button type="button" className={linkClass} disabled={busy} onClick={() => { setError(""); setConfirming(false); }}>Cancel</button>
        </form> : <button type="button" className={linkClass} onClick={() => setConfirming(true)}>Deactivate account</button>}
    </section>;
}

function AccountStanding({ account }: { account: EducatorStatus }) {
    const platforms = useEducatorPlatformsQuery();
    const verified = Boolean(account.platform?.verifiedAt);
    const active = (account.status ?? (verified ? "active" : "verification_required")) === "active";
    return <div className="space-y-5">
        <section className={`${cardClass} space-y-4`}>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-black/10 pb-4">
                <div className="space-y-1">
                    <h3 className="flex flex-wrap items-center gap-2 text-xl font-black">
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
                    <h4 className="flex items-center gap-2 text-sm font-black"><BadgeCheck size={16} /> Email verification</h4>
                    <p className="text-sm">{account.emailVerifiedAt ? "Verified" : "Verification required"}</p>
                </div>
                <div className="space-y-1 rounded-xl border-2 border-black bg-[#FAF6EE] p-4">
                    <h4 className="text-sm font-black">Primary platform</h4>
                    <p className="text-sm">{verified ? "Ownership verified" : "Verification required"}</p>
                </div>
                <div className="space-y-1 rounded-xl border-2 border-black bg-[#FAF6EE] p-4">
                    <h4 className="flex items-center gap-2 text-sm font-black"><ShieldCheck size={16} /> Account security</h4>
                    <p className="text-sm">{account.loginOtp ? "Two-step sign-in enabled" : "Password sign-in"}</p>
                </div>
            </div>
        </section>
        <section className={`${cardClass} space-y-3`}>
            <h3 className="text-lg font-black">Platform Capabilities &amp; Quotas</h3>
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
    const visibility = useEducatorVisibilityQuery(undefined, { skip: view !== "hub" });
    const preview = useEducatorSavedPreviewQuery(account.platform?.id ?? "", { skip: view !== "hub" || !account.platform?.verifiedAt || account.platform.platform === "x" });
    const selectView = (next: SettingsViewKey) => setParams(next === "hub" ? {} : { view: next });
    const back = () => selectView("hub");
    const content = view === "account-center" ? <ProfileForm account={account} />
        : view === "verify-account" ? <EducatorStatusPage />
        : view === "password-security" ? <><PasswordForm /><SignInVerification enabled={Boolean(account.loginOtp)} /><Sessions /></>
        : view === "manage-account" ? <><EmailForm account={account} /><AccountExport /><DeactivateAccount /></>
        : view === "account-status" ? <AccountStanding account={account} />
        : undefined;

    return <>
        {view === "hub" ? <>
            <header className="space-y-1 border-b-2 border-black/15 pb-6">
                <span className="inline-flex items-center gap-2 rounded-full border-2 border-black bg-[#FFE566] px-3 py-1 text-xs font-black uppercase tracking-wider shadow-[2px_2px_0px_#000]">
                    <Settings size={14} aria-hidden="true" /> Settings &amp; Preferences
                </span>
                <h1 className="pt-1 text-2xl font-black tracking-tight sm:text-3xl lg:text-4xl">Settings</h1>
                <p className="text-xs font-bold text-neutral-600 sm:text-sm">Manage your account, privacy, security, and support requests.</p>
            </header>
            <SettingsHub educator user={{ ...account, avatarUrl: preview.currentData?.profile?.avatar }} isPublic={visibility.data?.visible}
                onSelectView={selectView} onRequestLogout={() => setShowLogout(true)} />
            <SectionBottomIllustration alt="Settings workspace illustration" />
        </> : <>
            <nav aria-label="Settings breadcrumb" className="flex flex-wrap items-center gap-2 text-xs font-black">
                <button type="button" onClick={back} className="flex items-center gap-1 hover:underline"><ArrowLeft size={14} /> Settings</button>
                <span aria-hidden="true">/</span><span aria-current="page">{views[view]}</span>
            </nav>
            {view === "account-privacy" ? <EducatorPrivacy onBack={back} />
                : <SettingDetailView key={view} educator viewKey={view} user={account} onBack={back} onSelectView={selectView} content={content} />}
        </>}
        {showLogout && <ToastFeedback message={error} />}
        <ConfirmationModal isOpen={showLogout} title="Log out of Orbix?" description={`Sign out of ${account.email} on this device?`}
            isLoading={busy} onClose={() => setShowLogout(false)} onConfirm={signOut} confirmText="Log Out" variant="danger" />
    </>;
}
