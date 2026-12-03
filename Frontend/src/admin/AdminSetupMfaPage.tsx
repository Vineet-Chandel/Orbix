import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, Copy, Download, RefreshCw, ShieldAlert } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import {
    acknowledgeAdminRecoveryCodes,
    AdminApiRequestError,
    confirmAdminMfaSetup,
    requestAdminMfaSetup,
    type AdminMfaSetupPayload,
} from "./adminAuthApi";
import { adminReturnDestination, useAdminAuth } from "./adminAuthState";
import { AdminBusySpinner, AdminConsoleShell } from "./AdminConsoleShell";

export default function AdminSetupMfaPage() {
    const navigate = useNavigate();
    const { state } = useLocation();
    const {
        pendingStep,
        recoveryCodesOnce,
        applyChallengeStep,
        applyAuthenticatedSession,
        resetToUnauthenticated,
    } = useAdminAuth();

    const codeInputId = useId();
    const codeErrorId = useId();
    const ackCheckboxId = useId();

    const [setupData, setSetupData] = useState<AdminMfaSetupPayload | null>(null);
    const [loadingSetup, setLoadingSetup] = useState(true);
    const [setupError, setSetupError] = useState<string | null>(null);
    const [copiedKey, setCopiedKey] = useState(false);

    const [code, setCode] = useState("");
    const [codeError, setCodeError] = useState<string | null>(null);
    const [confirming, setConfirming] = useState(false);

    const [acknowledged, setAcknowledged] = useState(false);
    const [ackError, setAckError] = useState<string | null>(null);
    const [completingAck, setCompletingAck] = useState(false);
    const [copiedRecovery, setCopiedRecovery] = useState(false);

    const codeInputRef = useRef<HTMLInputElement | null>(null);
    const inFlightRef = useRef(false);

    const isAckStep = pendingStep === "acknowledge_recovery_codes";

    const loadMfaSetup = useCallback(
        async (regenerate = false, signal?: AbortSignal) => {
            setLoadingSetup(true);
            setSetupError(null);
            try {
                const data = await requestAdminMfaSetup(regenerate, signal);
                if (!signal?.aborted) {
                    setSetupData(data);
                }
            } catch (err) {
                if (signal?.aborted) return;
                if (
                    err instanceof AdminApiRequestError &&
                    err.status === 401 &&
                    (err.code === "CHALLENGE_REQUIRED" || err.code === "CHALLENGE_EXPIRED")
                ) {
                    resetToUnauthenticated();
                    navigate("/admin/signin", { replace: true, state });
                    return;
                }
                setSetupError(err instanceof AdminApiRequestError ? err.message : "Unable to load authenticator setup.");
            } finally {
                if (!signal?.aborted) {
                    setLoadingSetup(false);
                }
            }
        },
        [navigate, resetToUnauthenticated],
    );

    useEffect(() => {
        if (isAckStep) {
            return;
        }
        const controller = new AbortController();
        void Promise.resolve().then(() => {
            if (!controller.signal.aborted) {
                return loadMfaSetup(false, controller.signal);
            }
            return undefined;
        });
        return () => controller.abort();
    }, [isAckStep, loadMfaSetup]);

    const handleCopySecret = async () => {
        if (!setupData?.manualEntryKey || typeof navigator === "undefined" || !navigator.clipboard) return;
        await navigator.clipboard.writeText(setupData.manualEntryKey);
        setCopiedKey(true);
        window.setTimeout(() => setCopiedKey(false), 2000);
    };

    const handleConfirmCode = async (e: FormEvent) => {
        e.preventDefault();
        if (inFlightRef.current || confirming) return;

        const cleanCode = code.replace(/\s+/g, "");
        if (!/^\d{6}$/.test(cleanCode)) {
            setCodeError("Enter the 6-digit code from your authenticator app.");
            codeInputRef.current?.focus();
            return;
        }

        inFlightRef.current = true;
        setConfirming(true);
        setCodeError(null);

        try {
            const result = await confirmAdminMfaSetup(cleanCode);
            setSetupData(null);
            setCode("");
            applyChallengeStep(result.nextStep, result.challengeExpiresAt, result.recoveryCodes);
        } catch (err) {
            if (err instanceof AdminApiRequestError && err.status === 401 && (err.code === "CHALLENGE_REQUIRED" || err.code === "CHALLENGE_EXPIRED")) {
                resetToUnauthenticated();
                navigate("/admin/signin", { replace: true, state });
                return;
            }
            setCodeError(err instanceof AdminApiRequestError ? err.message : "Unable to verify authenticator code.");
            codeInputRef.current?.focus();
        } finally {
            inFlightRef.current = false;
            setConfirming(false);
        }
    };

    const handleCopyRecoveryCodes = async () => {
        if (!recoveryCodesOnce?.length || typeof navigator === "undefined" || !navigator.clipboard) return;
        await navigator.clipboard.writeText(recoveryCodesOnce.join("\n"));
        setCopiedRecovery(true);
        window.setTimeout(() => setCopiedRecovery(false), 2500);
    };

    const handleDownloadRecoveryCodes = () => {
        if (!recoveryCodesOnce?.length) return;
        const text = [
            "ORBIX ADMINISTRATION CONSOLE — ONE-TIME RECOVERY CODES",
            "Store these codes securely offline. Each code can only be used once.",
            "",
            ...recoveryCodesOnce,
            "",
        ].join("\n");
        const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "orbix-admin-recovery-codes.txt";
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    };

    const handleCompleteOnboarding = async (e: FormEvent) => {
        e.preventDefault();
        if (inFlightRef.current || completingAck) return;

        if (!acknowledged) {
            setAckError("Confirm that you have saved your recovery codes before opening the console.");
            return;
        }

        inFlightRef.current = true;
        setCompletingAck(true);
        setAckError(null);

        try {
            const res = await acknowledgeAdminRecoveryCodes(true);
            applyAuthenticatedSession(res.admin, res.session);
            navigate(adminReturnDestination(state), { replace: true, state });
        } catch (err) {
            if (err instanceof AdminApiRequestError && err.status === 401) {
                resetToUnauthenticated();
                navigate("/admin/signin", { replace: true, state });
                return;
            }
            setAckError(err instanceof AdminApiRequestError ? err.message : "Unable to finalize administrative session.");
        } finally {
            inFlightRef.current = false;
            setCompletingAck(false);
        }
    };

    if (isAckStep) {
        return (
            <AdminConsoleShell
                heading="Save one-time recovery codes"
                subtitle="These codes allow emergency recovery if you lose access to your authenticator. They are displayed only once."
                maxWidthClass="max-w-[500px]"
            >
                <form onSubmit={handleCompleteOnboarding} className="space-y-4">
                    {ackError && (
                        <div
                            role="alert"
                            aria-live="assertive"
                            className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-200"
                        >
                            {ackError}
                        </div>
                    )}

                    {recoveryCodesOnce && recoveryCodesOnce.length > 0 ? (
                        <div className="rounded-xl border border-zinc-800 bg-[#16161A] p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-zinc-300">Single-use backup codes</span>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handleCopyRecoveryCodes}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                                    >
                                        {copiedRecovery ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                                        <span>{copiedRecovery ? "Copied" : "Copy"}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleDownloadRecoveryCodes}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        <span>Download</span>
                                    </button>
                                </div>
                            </div>
                            <ul className="grid grid-cols-2 gap-2 font-mono text-xs text-zinc-100">
                                {recoveryCodesOnce.map((rc) => (
                                    <li
                                        key={rc}
                                        className="rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2 text-center tracking-wider select-all"
                                    >
                                        {rc}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ) : (
                        <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-3.5 text-xs text-amber-200 flex items-start gap-2.5">
                            <ShieldAlert aria-hidden="true" className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>
                                Your one-time recovery codes were already shown when authenticator enrollment was confirmed and cannot be re-displayed after a reload. Confirm only if you saved them safely, or contact a server operator to run <code className="font-mono">admin:reset-mfa</code>.
                            </span>
                        </div>
                    )}

                    <label htmlFor={ackCheckboxId} className="flex items-start gap-2.5 rounded-xl border border-zinc-800 bg-[#16161A] p-3.5 text-xs text-zinc-200 cursor-pointer select-none">
                        <input
                            id={ackCheckboxId}
                            type="checkbox"
                            checked={acknowledged}
                            onChange={(e) => {
                                setAcknowledged(e.target.checked);
                                if (e.target.checked && ackError) setAckError(null);
                            }}
                            className="mt-0.5 h-4 w-4 rounded border-zinc-600 bg-zinc-900 accent-white"
                        />
                        <span>I have saved these one-time recovery codes in a secure offline location.</span>
                    </label>

                    <button
                        type="submit"
                        disabled={completingAck}
                        aria-busy={completingAck}
                        className="w-full rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60 cursor-pointer"
                    >
                        {completingAck ? <AdminBusySpinner label="Creating administrative session..." /> : "Continue to Administration Console"}
                    </button>
                </form>
            </AdminConsoleShell>
        );
    }

    return (
        <AdminConsoleShell
            heading="Configure authenticator app"
            subtitle="Two-factor authentication is mandatory for every Orbix administrator."
            maxWidthClass="max-w-[480px]"
        >
            {loadingSetup ? (
                <div className="py-10 text-center text-sm text-zinc-400" role="status" aria-busy="true">
                    Generating secure authenticator enrollment...
                </div>
            ) : setupError ? (
                <div className="space-y-4">
                    <div role="alert" className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
                        {setupError}
                    </div>
                    <button
                        type="button"
                        onClick={() => void loadMfaSetup(false)}
                        className="w-full rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 cursor-pointer"
                    >
                        Retry setup
                    </button>
                </div>
            ) : setupData ? (
                <form noValidate onSubmit={handleConfirmCode} className="space-y-5">
                    <div className="flex flex-col items-center gap-3 rounded-xl border border-zinc-800 bg-[#16161A] p-4">
                        <div className="rounded-xl bg-white p-2.5">
                            <img
                                src={setupData.qrCodeDataUrl}
                                alt="Scan this QR code in your TOTP authenticator application"
                                width={180}
                                height={180}
                                className="block"
                            />
                        </div>
                        <div className="w-full space-y-1.5">
                            <div className="flex items-center justify-between text-xs text-zinc-400">
                                <span>Manual setup key</span>
                                <button
                                    type="button"
                                    onClick={() => void loadMfaSetup(true)}
                                    className="inline-flex items-center gap-1 text-zinc-400 hover:text-white cursor-pointer"
                                >
                                    <RefreshCw aria-hidden="true" className="w-3 h-3" />
                                    <span>Rotate key</span>
                                </button>
                            </div>
                            <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2">
                                <code className="flex-1 text-xs font-mono text-zinc-100 break-all select-all">
                                    {setupData.manualEntryKey}
                                </code>
                                <button
                                    type="button"
                                    onClick={handleCopySecret}
                                    aria-label="Copy manual authenticator key"
                                    className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                                >
                                    {copiedKey ? <Check aria-hidden="true" className="w-3.5 h-3.5 text-emerald-400" /> : <Copy aria-hidden="true" className="w-3.5 h-3.5" />}
                                </button>
                            </div>
                        </div>
                    </div>

                    <div>
                        <label htmlFor={codeInputId} className="block text-xs font-medium text-zinc-200 mb-1.5">
                            6-digit authenticator verification code
                        </label>
                        <input
                            ref={codeInputRef}
                            id={codeInputId}
                            name="totpCode"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]{6}"
                            maxLength={6}
                            autoComplete="one-time-code"
                            autoCorrect="off"
                            spellCheck={false}
                            enterKeyHint="done"
                            value={code}
                            onChange={(e) => {
                                const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                                setCode(digits);
                                if (codeError && digits.length === 6) setCodeError(null);
                            }}
                            aria-invalid={Boolean(codeError)}
                            aria-describedby={codeError ? codeErrorId : undefined}
                            placeholder="000000"
                            className="w-full rounded-xl border border-zinc-800 bg-[#16161A] px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.45em] text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400 focus:ring-2 focus:ring-white/15 aria-[invalid=true]:border-red-500/70"
                        />
                        {codeError && (
                            <p id={codeErrorId} role="alert" className="mt-1.5 text-xs text-red-400">
                                {codeError}
                            </p>
                        )}
                    </div>

                    <button
                        type="submit"
                        disabled={confirming}
                        aria-busy={confirming}
                        className="w-full rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60 cursor-pointer"
                    >
                        {confirming ? <AdminBusySpinner label="Confirming authenticator..." /> : "Verify & enable MFA"}
                    </button>
                </form>
            ) : null}
        </AdminConsoleShell>
    );
}
