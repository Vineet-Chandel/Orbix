import { evaluateUsername, UsernameRulesIndicator } from "../UsernameRulesIndicator";
import { ToastFeedback, useToast } from "../../../context/ToastContext";
import { CopyCodeButton } from "../../../components/CopyCodeButton";
import { NeoSelect } from "../../../components/NeoSelect";
import { NeoCheckbox } from "../../../components/NeoCheckbox";
import { EducatorPlatformLogo } from "./EducatorPlatformLogo";
import { EDUCATOR_WORKSPACE_PATH } from "../../../../../shared/educatorWorkspace";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { educatorPlatforms, registrationPlatforms } from "../../../../../shared/educatorPlatforms";
import type { AlreadyLinkedEducatorPlatform, EducatorPlatformAccount, RegistrationPlatform, EducatorPlatformPreview, FacebookSignupPage } from "../../../../../shared/educatorPlatforms";
import { educatorApi, useEducatorCapabilitiesQuery } from "../../../store/educatorApi";
import { useAppDispatch } from "../../../store";
import { EducatorApiError, educatorFormError, educatorRequest } from "../../../api/educatorApi";
import OtpSegmentedInput from "../OtpSegmentedInput";
import { FormInput } from "../FormInput";
import { PasswordStrengthIndicator } from "../PasswordStrengthIndicator";
import { evaluatePassword } from "../passwordValidator";
import { OrbixButton } from "../../../components/ui/button/OrbixButton";
import { debounceProfileLookup } from "../../../utils/debounceProfileLookup";
import { cardClass, linkClass, ProfilePreview, PrimaryButton, VerificationActions, VerificationPrimaryButton } from "./EducatorFields";

export function useFormTask(errorToastTitle?: string) {
    const navigate = useNavigate();
    const dispatch = useAppDispatch();
    const toast = useToast();
    const busyRef = useRef(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    function reportError(message: string) {
        if (errorToastTitle) toast.error(message, { title: errorToastTitle });
        else setError(message);
    }

    async function run(work: () => Promise<void>) {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        setError("");
        try { await work(); }
        catch (error) {
            if (error instanceof EducatorApiError && error.code === "EDUCATOR_SESSION_REQUIRED") {
                navigate("/auth/signin?tab=educator", { replace: true });
                dispatch(educatorApi.util.resetApiState());
            } else reportError(educatorFormError(error));
        }
        finally { setBusy(false); busyRef.current = false; }
    }
    return { busy, error, setError, reportError, run };
}

function useEducatorLanding() {
    const navigate = useNavigate();
    const dispatch = useAppDispatch();
    return (source: "signup" | "signin") => {
        dispatch(educatorApi.util.resetApiState());
        if (source === "signup") {
            navigate(`${EDUCATOR_WORKSPACE_PATH}/status`, { replace: true });
            return;
        }
        navigate(EDUCATOR_WORKSPACE_PATH, { replace: true });
    };
}

function passwordError(password: string, confirmation: string) {
    if (!evaluatePassword(password).isValid) return "Check the password requirements.";
    if (new TextEncoder().encode(password).length > 72) return "Use a password within the 72-byte limit.";
    return password === confirmation ? "" : "The passwords must match.";
}

export function PasswordFields({ password, confirmation, onPassword, onConfirm }: {
    password: string; confirmation: string; onPassword: (value: string) => void; onConfirm: (value: string) => void;
}) {
    return <>
        <FormInput name="password" label="Password" type="password" required maxLength={72} autoComplete="new-password"
            value={password} onChange={event => onPassword(event.target.value)} />
        <PasswordStrengthIndicator result={evaluatePassword(password)} hasInput={Boolean(password)} />
        <FormInput name="passwordConfirm" label="Confirm password" type="password" required maxLength={72} autoComplete="new-password"
            value={confirmation} onChange={event => onConfirm(event.target.value)} />
    </>;
}

function CodeInput({ code, onCode }: { code: string; onCode: (value: string) => void }) {
    return <FormInput name="code" label="6-digit verification code" autoFocus autoComplete="one-time-code" inputMode="numeric"
        pattern="[0-9]{6}" maxLength={6} value={code} onChange={event => onCode(event.target.value)} required />;
}

const signupPlaceholders = { youtube: "@YourChannel", instagram: "@yourusername", twitch: "YourChannel" };
type SignupChallenge = { challengeId: string; code: string; expiresAt: string; profile: EducatorPlatformPreview; alreadyAttached?: boolean };

export function EducatorPlatformProof({ onComplete, submitLabel, isAdditional = false, initialAccount, dialog }: {
    onComplete: (platform: RegistrationPlatform, reference: string) => Promise<void>;
    submitLabel: string;
    isAdditional?: boolean;
    initialAccount?: EducatorPlatformAccount;
    dialog?: { titleId: string; task: ReturnType<typeof useFormTask>; onCancel: () => void; onAlreadyLinked: () => Promise<void> };
}) {
    const capabilities = useEducatorCapabilitiesQuery(undefined, { refetchOnMountOrArgChange: true });
    const initialPlatform = registrationPlatforms.find(value => value === initialAccount?.platform);
    const [platform, setPlatform] = useState<RegistrationPlatform | "">(initialPlatform ?? "");
    const [reference, setReference] = useState(initialPlatform ? initialAccount?.reference ?? "" : "");
    const [lookup, setLookup] = useState<{
        platform: RegistrationPlatform;
        reference: string;
        profile: EducatorPlatformPreview | null;
        error: string;
        retryable: boolean;
    } | null>(null);
    const [lookupRetry, setLookupRetry] = useState(0);
    const [challenge, setChallenge] = useState<SignupChallenge | null>(null);
    const [verified, setVerified] = useState<EducatorPlatformPreview | null>(null);
    const [alreadyLinked, setAlreadyLinked] = useState<EducatorPlatformPreview | null>(null);
    const [facebookUrl, setFacebookUrl] = useState("");
    const [pages, setPages] = useState<FacebookSignupPage[] | null>(null);
    const [pageId, setPageId] = useState("");
    const [message, setMessage] = useState("");
    const localTask = useFormTask("Platform Verification Failed");
    const { busy, error, setError, run } = dialog?.task ?? localTask;
    const selectPlacement = dialog ? "inline" : "auto";
    const option = platform ? educatorPlatforms[platform] : null;
    const enabled = platform && capabilities.data?.[platform];
    const lookupReference = reference.trim();
    const canLookUp = Boolean(enabled && platform !== "facebook" && lookupReference);
    const currentLookup = canLookUp && lookup?.platform === platform && lookup.reference === lookupReference ? lookup : null;
    const profileFound = Boolean(dialog && (challenge || verified || alreadyLinked));
    const ActionButton = dialog ? VerificationPrimaryButton : PrimaryButton;
    const proofField = option && "proofField" in option ? option.proofField : "";
    useEffect(() => {
        if (!canLookUp || !platform) return;

        return debounceProfileLookup(async signal => {
            try {
                const { profile } = await educatorRequest<{ profile: EducatorPlatformPreview | null }>(
                    "/preview", { platform, reference: lookupReference }, signal,
                );
                if (!signal.aborted) setLookup({
                    platform, reference: lookupReference, profile,
                    error: profile ? "" : "Profile lookup is unavailable. Try again in a moment.",
                    retryable: !profile,
                });
            } catch (error) {
                const retryable = !(error instanceof EducatorApiError)
                    || (error.code !== "PROVIDER_ACCESS_REQUIRED" && error.code !== "PROVIDER_NOT_CONFIGURED"
                        && (error.status >= 500 || error.status === 429));
                if (!signal.aborted) setLookup({
                    platform, reference: lookupReference, profile: null, error: educatorFormError(error),
                    retryable,
                });
            }
        });
    }, [canLookUp, platform, lookupReference, lookupRetry]);

    function clearProof() {
        setChallenge(null); setVerified(null); setAlreadyLinked(null); setFacebookUrl(""); setPages(null); setPageId(""); setMessage("");
    }
    function editPlatform() {
        void run(async () => {
            await educatorRequest("/signup/platform/reset", {});
            clearProof();
        });
    }
    function generateCode() {
        void run(async () => {
            await educatorRequest("/signup/platform/reset", {});
            clearProof();
            const result = await educatorRequest<SignupChallenge | AlreadyLinkedEducatorPlatform>("/signup/platform/challenge", { platform, reference });
            if ("alreadyLinked" in result) setAlreadyLinked(result.profile);
            else setChallenge(result);
        });
    }
    function prepareFacebook() {
        void run(async () => {
            const result = await educatorRequest<{ url: string }>("/signup/facebook/start", {});
            clearProof(); setFacebookUrl(result.url);
        });
    }
    function checkFacebookPages() {
        void run(async () => {
            const result = await educatorRequest<{ pages: FacebookSignupPage[] | null }>("/signup/facebook/pages");
            setPages(result.pages);
            setMessage(result.pages === null ? "Finish authorization in the Facebook tab, then check again."
                : result.pages.length === 0 ? "Facebook returned no Pages you manage. Check that you granted the Page and have management access, then restart the connection." : "");
        });
    }

    let primaryAction;
    if (alreadyLinked && dialog) {
        primaryAction = <ActionButton type="button" busy={busy} onClick={() => void run(dialog.onAlreadyLinked)}>Continue</ActionButton>;
    } else if (verified && platform) {
        primaryAction = <ActionButton type="button" busy={busy} onClick={() => void run(() => onComplete(platform, reference))}>{submitLabel}</ActionButton>;
    } else if (platform === "facebook" && enabled) {
        if (pages?.length) {
            primaryAction = <ActionButton type="button" busy={busy} disabled={!pageId} onClick={() => void run(async () => {
                const result = await educatorRequest<{ profile: EducatorPlatformPreview; reference: string } | AlreadyLinkedEducatorPlatform>("/signup/facebook/select", { id: pageId });
                if ("alreadyLinked" in result) { setAlreadyLinked(result.profile); return; }
                setReference(result.reference); setVerified(result.profile);
            })}>Verify Profile</ActionButton>;
        } else if (facebookUrl) {
            primaryAction = <ActionButton type="button" busy={busy} onClick={checkFacebookPages}>Check for authorized Pages</ActionButton>;
        } else {
            primaryAction = <ActionButton type="button" busy={busy} onClick={prepareFacebook}>Prepare Facebook connection</ActionButton>;
        }
    } else if (challenge) {
        primaryAction = <ActionButton type="button" busy={busy} onClick={() => void run(async () => {
            const result = await educatorRequest<{ profile: EducatorPlatformPreview }>("/signup/platform/verify", { challengeId: challenge.challengeId });
            setVerified(result.profile); setMessage("Ownership verified. You can remove the temporary code.");
        })}>Verify ownership</ActionButton>;
    } else if (platform && platform !== "facebook") {
        primaryAction = <ActionButton type="button" busy={busy} disabled={!currentLookup?.profile} onClick={generateCode}>Verify Profile</ActionButton>;
    }

    return <fieldset disabled={busy} className={dialog ? "min-w-0 space-y-4" : "min-w-0 space-y-3"}>
            <section className={dialog ? "space-y-4" : `${cardClass} space-y-3`}>
                <h2 id={dialog?.titleId} tabIndex={-1} className="text-lg font-semibold">{profileFound && option
                    ? `${option.label} ownership`
                    : initialAccount
                    ? `Edit linked ${educatorPlatforms[initialAccount.platform].label} account`
                    : isAdditional ? "Add a platform" : "Verify your primary platform"}</h2>
                {!profileFound && <NeoSelect label={isAdditional ? "Platform" : "Primary platform"} value={platform} disabled={Boolean(challenge || facebookUrl || verified || alreadyLinked) || busy} placement={selectPlacement}
                    placeholder="Choose a platform" options={registrationPlatforms.map(value => ({
                        value, label: educatorPlatforms[value].label, icon: <EducatorPlatformLogo platform={value} className="size-4" />,
                    }))}
                    onChange={value => { clearProof(); setLookup(null); setError(""); setPlatform(value as RegistrationPlatform); setReference(""); }} />}
                {!profileFound && platform && !enabled && <div className="space-y-2 text-sm">
                    {capabilities.isFetching ? <p role="status">Checking {option?.label} connection…</p>
                        : capabilities.isError ? <button type="button" className={linkClass} onClick={() => void capabilities.refetch()}>Couldn’t reach Orbix. Retry connection check</button>
                        : <p>{option?.label} verification needs to be enabled by Orbix. Choose another platform or contact support.</p>}
                </div>}
                {platform && platform !== "facebook" && <>
                    {!profileFound && <FormInput name="reference" label={educatorPlatforms[platform].input} value={reference} maxLength={500}
                        placeholder={signupPlaceholders[platform]} disabled={Boolean(challenge || verified || alreadyLinked)}
                        autoCapitalize="none" spellCheck={false} onChange={event => {
                            const value = event.target.value;
                            if (value.trim() !== lookupReference) { setLookup(null); setError(""); }
                            setReference(value);
                        }} />}
                    {!profileFound && platform === "instagram" && <p className="text-sm">Use a public Instagram Creator or Business account.</p>}
                    {!challenge && !verified && !alreadyLinked && canLookUp && <>
                        {!currentLookup && <p role="status" className="text-sm">Finding {option?.label} profile…</p>}
                        {currentLookup?.profile && <ProfilePreview profile={currentLookup.profile} compact={Boolean(dialog)} />}
                        <ToastFeedback message={currentLookup?.error ?? ""} />
                        {currentLookup?.retryable && <button type="button" className={linkClass} onClick={() => {
                            setLookup(null);
                            setLookupRetry(previous => previous + 1);
                        }}>Retry profile lookup</button>}
                    </>}
                    {challenge && !verified && <>
                        {challenge.alreadyAttached && (dialog
                            ? <ToastFeedback type="info" message="This account is already linked. Verify ownership to finish setup." />
                            : <p role="status">This account is already linked. Verify ownership to finish setup.</p>)}
                        <ProfilePreview profile={challenge.profile} compact={Boolean(dialog)} />
                        <p className="text-sm text-neutral-700">Add this code on its own line in your {proofField}, save it, then verify before <strong>{new Date(challenge.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</strong>.</p>
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <code className="min-w-0 flex-[1_1_13rem] select-all break-all rounded-xl border border-black/30 bg-[#FAF6EE] px-3 py-2.5 text-sm">{challenge.code}</code>
                            <CopyCodeButton
                                text={challenge.code}
                                label="Copy verification code"
                                standard={Boolean(dialog)}
                            />
                        </div>
                    </>}
                </>}
                {platform === "facebook" && !verified && !alreadyLinked && enabled && <>
                    <p className="text-sm">Connect the Facebook account that manages your Page. Orbix will ask you to select an eligible Page.</p>
                    {facebookUrl && <div className="flex flex-wrap gap-4 text-sm">
                        <a href={facebookUrl} target="_blank" rel="noreferrer" className={linkClass}>Authorize on Facebook (new tab)</a>
                        <button type="button" className={linkClass} onClick={prepareFacebook}>Restart Facebook connection</button>
                        {Boolean(pages?.length) && <button type="button" className={linkClass} onClick={checkFacebookPages}>Check for authorized Pages</button>}
                    </div>}
                    {pages && pages.length > 0 && <NeoSelect label="Facebook Page" value={pageId} onChange={setPageId} placement={selectPlacement}
                        options={pages.map(page => ({ value: page.id, label: page.name }))} />}
                </>}
                {verified && <ProfilePreview profile={verified} verified compact={Boolean(dialog)} />}
                {alreadyLinked && <>
                    {dialog
                        ? <ToastFeedback type="info" message="This account is already linked and verified." />
                        : <p role="status" className="text-sm font-bold">This account is already linked and verified.</p>}
                    <ProfilePreview profile={alreadyLinked} verified compact={Boolean(dialog)} />
                </>}
                {(challenge || facebookUrl || verified || alreadyLinked) && <div className="flex flex-wrap gap-2">
                    {challenge && !verified && enabled && (dialog
                        ? <OrbixButton variant="white" size="sm" onClick={generateCode}>Generate a new code</OrbixButton>
                        : <button type="button" className={linkClass} onClick={generateCode}>Generate a new code</button>)}
                    {dialog ? <OrbixButton variant="white" size="sm" onClick={editPlatform}>Choose another platform</OrbixButton>
                        : <button type="button" className={linkClass} onClick={editPlatform}>Choose another platform</button>}
                </div>}
            </section>
        {dialog ? <>
            <ToastFeedback message={message} type="info" />
            <ToastFeedback message={error} />
        </> : message && <p role="status">{message}</p>}
        <VerificationActions busy={busy} onCancel={dialog?.onCancel}>{primaryAction}</VerificationActions>
    </fieldset>;
}

export function EducatorSignup() {
    const landing = useEducatorLanding();
    const [draft, setDraft] = useState({ firstName: "", lastName: "", email: "", username: "",
        password: "", passwordConfirm: "", termsAccepted: false, privacyPolicyAccepted: false, isAgeConfirmed: false });
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [code, setCode] = useState("");
    const { busy, reportError, run } = useFormTask("Registration Failed");
    const hasAcceptedRequirements = draft.termsAccepted && draft.privacyPolicyAccepted && draft.isAgeConfirmed;
    const hasCompleteCode = /^\d{6}$/.test(code);
    function set<K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) {
        setDraft(previous => ({ ...previous, [key]: value }));
    }
    function sendCode() {
        void run(async () => {
            if (!evaluateUsername(draft.username).isValid) throw new EducatorApiError(400, "INVALID_USERNAME", "Choose a valid Creator username.");
            const { available } = await educatorRequest<{ available: boolean }>("/signup/username", { username: draft.username });
            if (!available) throw new EducatorApiError(409, "USERNAME_TAKEN", "That Creator username is already taken.");
            await educatorRequest("/signup/code", { email: draft.email });
            setCode("");
            setStep(2);
        });
    }
    function submit(event: FormEvent) {
        event.preventDefault();
        if (step === 1) {
            if (!hasAcceptedRequirements) return;
            const validation = passwordError(draft.password, draft.passwordConfirm);
            if (validation) { reportError(validation); return; }
            sendCode();
        } else if (step === 2) {
            if (!hasCompleteCode) return;
            void run(async () => {
                await educatorRequest("/signup/email", { code });
                setCode(""); setStep(3);
            });

        }
    }
    const emailParts = draft.email.split("@");
    const maskedEmail = `${emailParts[0]?.slice(0, 1)}•••@${emailParts[1] ?? ""}`;
    return <form onSubmit={submit} className="space-y-4" aria-busy={busy}>
        <ol aria-label="Registration progress" className="flex flex-wrap gap-2 text-xs font-bold">
            {["Account details", "Email", "Primary platform"].map((name, index) =>
                <li key={name} aria-current={step === index + 1 ? "step" : undefined}
                    className={`rounded-full border-2 border-black px-3 py-1 ${step === index + 1 ? "bg-black text-white" : step > index + 1 ? "bg-[#a2ff86]" : "bg-white"}`}>
                    {index + 1}. {name}{step > index + 1 && <span className="sr-only"> (complete)</span>}
                </li>)}
        </ol>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
            {step === 1 && <>
                <div className="grid gap-3 sm:grid-cols-2">
                    <FormInput name="firstName" label="First name" required autoComplete="given-name" maxLength={50} value={draft.firstName}
                        onChange={event => set("firstName", event.target.value)} />
                    <FormInput name="lastName" label="Last name" required autoComplete="family-name" maxLength={50} value={draft.lastName}
                        onChange={event => set("lastName", event.target.value)} />
                </div>
                <FormInput name="email" label="Email address" type="email" required maxLength={254} autoComplete="email" value={draft.email}
                    onChange={event => set("email", event.target.value)} />
                <FormInput name="username" label="Creator username" required maxLength={20} autoComplete="username"
                    placeholder="Unique Creator username" value={draft.username} onChange={event => set("username", event.target.value.toLowerCase())} />
                <UsernameRulesIndicator username={draft.username} hasInput={Boolean(draft.username)} />
                <PasswordFields password={draft.password} confirmation={draft.passwordConfirm}
                    onPassword={value => set("password", value)} onConfirm={value => set("passwordConfirm", value)} />
                <div className="flex flex-col gap-3.5 pt-2">
                    <NeoCheckbox required size="sm" className="w-full flex"
                        checked={draft.termsAccepted} onCheckedChange={value => set("termsAccepted", value)}
                        label={<span className="leading-snug font-medium text-xs text-neutral-700">
                            I accept the{" "}
                            <Link to="/terms" target="_blank" rel="noopener noreferrer" className="font-bold text-black underline underline-offset-2 hover:text-emerald-700">
                                Terms &amp; Conditions
                            </Link>.
                        </span>} />
                    <NeoCheckbox required size="sm" className="w-full flex"
                        checked={draft.privacyPolicyAccepted} onCheckedChange={value => set("privacyPolicyAccepted", value)}
                        label={<span className="leading-snug font-medium text-xs text-neutral-700">
                            I acknowledge and agree to the{" "}
                            <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="font-bold text-black underline underline-offset-2 hover:text-emerald-700">
                                Privacy Policy
                            </Link>.
                        </span>} />
                    <NeoCheckbox required size="sm" className="w-full flex"
                        checked={draft.isAgeConfirmed} onCheckedChange={value => set("isAgeConfirmed", value)}
                        label={<span className="leading-snug font-medium text-xs text-neutral-700">
                            I confirm that I am at least <strong>18 years of age</strong> and legally eligible to create an individual Orbix account.
                        </span>} />
                </div>
            </>}
            {step === 2 && <section className={`${cardClass} space-y-3`}>
                <h2 className="text-lg font-semibold">Verify your email</h2>
                <p className="break-words text-sm">Enter the code sent to <strong>{maskedEmail}</strong>.</p>
                <OtpSegmentedInput value={code} onChange={setCode} disabled={busy} autoFocus />
                <button type="button" className={linkClass} onClick={sendCode}>Send a new code</button>
            </section>}
            {step === 3 && <EducatorPlatformProof submitLabel="Create educator account" onComplete={async (platform, reference) => {
                await educatorRequest("/signup", { ...draft, platform, reference });
                landing("signup");
            }} />}
            {step > 1 && <button type="button" className={linkClass} onClick={() => {
                void run(async () => {
                    await educatorRequest("/signup/cancel", {});
                    setCode(""); setStep(1);
                });
            }}>Back to account details</button>}
        </fieldset>
        {step < 3 && <PrimaryButton busy={busy} disabled={step === 1 ? !hasAcceptedRequirements : step === 2 && !hasCompleteCode}>{step === 1 ? "Send email verification code" : "Verify email"}</PrimaryButton>}
    </form>;
}

export function EducatorSignin({ initialEmail, onForgotPassword }: { initialEmail: string; onForgotPassword: (email: string) => void }) {
    const landing = useEducatorLanding();
    const [email, setEmail] = useState(initialEmail);
    const [password, setPassword] = useState("");
    const [challengeId,setChallengeId] = useState("");
    const [code,setCode] = useState("");
    const { busy, run } = useFormTask("Sign-in Failed");
    return <form className="space-y-4" aria-busy={busy} onSubmit={event => {
        event.preventDefault();
        void run(async () => {
            const response = await educatorRequest<{challengeId?:string}>("/signin", { identifier: email, password, challengeId, code });
            if (response.challengeId) { setChallengeId(response.challengeId); setCode(""); }
            else landing("signin");
        });
    }}>
        <FormInput disabled={Boolean(challengeId)} name="identifier" label="Creator email or username" required autoComplete="username" maxLength={254}
            value={email} onChange={event => setEmail(event.target.value)} />
        <FormInput disabled={Boolean(challengeId)} name="password" label="Password" type="password" required autoComplete="current-password" maxLength={72}
            value={password} onChange={event => setPassword(event.target.value)} />
        {challengeId && <>
            <p className="text-sm">Enter the sign-in code sent to your verified email.</p>
            <CodeInput code={code} onCode={setCode} />
            <button type="button" disabled={busy} className={linkClass} onClick={() => { setChallengeId(""); setCode(""); }}>Restart sign-in</button>
        </>}
        <div className="text-right"><button type="button" className={`${linkClass} text-xs`} disabled={busy}
            onClick={() => onForgotPassword(email.includes("@") ? email : "")}>Forgot password?</button></div>
        <PrimaryButton busy={busy}>{busy ? "Signing in…" : "Sign in as educator"}</PrimaryButton>
    </form>;
}

export function EducatorRecovery({ initialEmail, onBack, onSuccess }: { initialEmail: string; onBack: () => void; onSuccess: (email: string) => void }) {
    const [email, setEmail] = useState(initialEmail);
    const [password, setPassword] = useState("");
    const [passwordConfirm, setConfirm] = useState("");
    const [challengeId, setChallengeId] = useState("");
    const [code, setCode] = useState("");
    const { busy, reportError, run } = useFormTask("Password Recovery Failed");
    function sendCode() {
        void run(async () => {
            const result = await educatorRequest<{ challengeId: string }>("/recovery/code", { email });
            setChallengeId(result.challengeId);
            setCode("");
        });
    }
    return <form className="space-y-4" aria-busy={busy} onSubmit={event => {
        event.preventDefault();
        if (!challengeId) { sendCode(); return; }
        const validation = passwordError(password, passwordConfirm);
        if (validation) { reportError(validation); return; }
        void run(async () => {
            await educatorRequest("/recovery/reset", { email, password, passwordConfirm, challengeId, code });
            onSuccess(email);
        });
    }}>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
            {!challengeId ? <FormInput name="email" label="Educator email" type="email" required maxLength={254} autoComplete="email"
                value={email} onChange={event => setEmail(event.target.value)} /> : <>
                <p role="status" className="break-words text-sm">If an educator account uses <strong>{email}</strong>, a recovery code will arrive shortly.</p>
                <CodeInput code={code} onCode={setCode} />
                <div className="flex flex-wrap justify-between gap-3 text-xs">
                    <button type="button" className={linkClass} onClick={() => { setChallengeId(""); setCode(""); }}>Change email</button>
                    <button type="button" className={linkClass} onClick={sendCode}>Send a new code</button>
                </div>
                <PasswordFields password={password} confirmation={passwordConfirm} onPassword={setPassword} onConfirm={setConfirm} />
            </>}
        </fieldset>
        <PrimaryButton busy={busy}>{busy ? "Please wait…" : challengeId ? "Reset password" : "Send recovery code"}</PrimaryButton>
        <button type="button" className={`${linkClass} text-xs`} disabled={busy} onClick={onBack}>Back to educator sign-in</button>
    </form>;
}
