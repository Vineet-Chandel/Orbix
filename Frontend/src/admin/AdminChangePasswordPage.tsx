import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { AdminApiRequestError, changeAdminInitialPassword } from "./adminAuthApi";
import { pathForPendingStep, useAdminAuth } from "./adminAuthState";
import { AdminBusySpinner, AdminConsoleShell } from "./AdminConsoleShell";

const MIN_ADMIN_PASSWORD_LENGTH = 15;

export default function AdminChangePasswordPage() {
    const navigate = useNavigate();
    const { state } = useLocation();
    const { applyChallengeStep, resetToUnauthenticated } = useAdminAuth();

    const newPwdId = useId();
    const confirmPwdId = useId();
    const hintId = useId();
    const newPwdErrorId = useId();
    const confirmPwdErrorId = useId();

    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showNew, setShowNew] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);

    const [touched, setTouched] = useState({ newPassword: false, confirmPassword: false });
    const [errors, setErrors] = useState<{ newPassword?: string; confirmPassword?: string }>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const newPwdRef = useRef<HTMLInputElement | null>(null);
    const confirmPwdRef = useRef<HTMLInputElement | null>(null);
    const inFlightRef = useRef(false);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => () => abortRef.current?.abort(), []);

    const validateNew = (val: string) => {
        if (Array.from(val).length < MIN_ADMIN_PASSWORD_LENGTH) {
            return `Password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters long.`;
        }
        return undefined;
    };

    const validateConfirm = (val: string, base: string) => {
        if (!val) return "Confirm your new password.";
        if (val !== base) return "Passwords do not match.";
        return undefined;
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (inFlightRef.current || submitting) return;

        const errNew = validateNew(newPassword);
        const errConfirm = validateConfirm(confirmPassword, newPassword);
        setTouched({ newPassword: true, confirmPassword: true });
        setErrors({
            ...(errNew ? { newPassword: errNew } : {}),
            ...(errConfirm ? { confirmPassword: errConfirm } : {}),
        });
        setFormError(null);

        if (errNew) {
            newPwdRef.current?.focus();
            return;
        }
        if (errConfirm) {
            confirmPwdRef.current?.focus();
            return;
        }

        inFlightRef.current = true;
        setSubmitting(true);
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        try {
            const result = await changeAdminInitialPassword(newPassword, confirmPassword, controller.signal);
            setNewPassword("");
            setConfirmPassword("");
            applyChallengeStep(result.nextStep, result.challengeExpiresAt);
            navigate(pathForPendingStep(result.nextStep), { replace: true, state });
        } catch (err) {
            if (err instanceof AdminApiRequestError) {
                if (err.status === 401 && (err.code === "CHALLENGE_REQUIRED" || err.code === "CHALLENGE_EXPIRED")) {
                    resetToUnauthenticated();
                    navigate("/admin/signin", { replace: true, state });
                    return;
                }
                setFormError(err.message);
            } else {
                setFormError("Unable to rotate initial administrator password.");
            }
        } finally {
            inFlightRef.current = false;
            setSubmitting(false);
        }
    };

    return (
        <AdminConsoleShell
            heading="Rotate initial password"
            subtitle="First-login security onboarding requires replacing your temporary password before configuring MFA."
        >
            <form noValidate onSubmit={handleSubmit} className="space-y-4">
                {formError && (
                    <div
                        role="alert"
                        aria-live="assertive"
                        className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-200"
                    >
                        {formError}
                    </div>
                )}

                <div
                    id={hintId}
                    className="rounded-xl border border-zinc-800 bg-[#16161A] px-3.5 py-3 text-xs text-zinc-400 space-y-1"
                >
                    <div className="flex items-center gap-2 text-zinc-200 font-medium">
                        <KeyRound aria-hidden="true" className="w-3.5 h-3.5" />
                        <span>Password requirements</span>
                    </div>
                    <p>Minimum 15 characters (supports passphrases up to 256 characters with spaces and symbols). Must differ from your initial password.</p>
                </div>

                <div>
                    <label htmlFor={newPwdId} className="block text-xs font-medium text-zinc-200 mb-1.5">
                        New password
                    </label>
                    <div className="relative">
                        <input
                            ref={newPwdRef}
                            id={newPwdId}
                            name="newPassword"
                            type={showNew ? "text" : "password"}
                            value={newPassword}
                            onChange={(e) => {
                                const next = e.target.value;
                                setNewPassword(next);
                                if (errors.newPassword && !validateNew(next)) {
                                    setErrors((prev) => ({ ...prev, newPassword: undefined }));
                                }
                                if (formError) setFormError(null);
                            }}
                            onBlur={() => {
                                if (!newPassword && !touched.newPassword) return;
                                setTouched((prev) => ({ ...prev, newPassword: true }));
                                const err = validateNew(newPassword);
                                setErrors((prev) => ({ ...prev, newPassword: err }));
                            }}
                            autoComplete="new-password"
                            minLength={MIN_ADMIN_PASSWORD_LENGTH}
                            maxLength={256}
                            required
                            enterKeyHint="next"
                            aria-invalid={touched.newPassword && Boolean(errors.newPassword)}
                            aria-describedby={[hintId, touched.newPassword && errors.newPassword ? newPwdErrorId : null].filter(Boolean).join(" ")}
                            placeholder="At least 15 characters"
                            className="w-full rounded-xl border border-zinc-800 bg-[#16161A] pl-3.5 pr-11 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 focus:ring-2 focus:ring-white/15 aria-[invalid=true]:border-red-500/70"
                        />
                        <button
                            type="button"
                            onClick={() => setShowNew((prev) => !prev)}
                            aria-label={showNew ? "Hide new password" : "Show new password"}
                            aria-pressed={showNew}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 cursor-pointer"
                        >
                            {showNew ? <EyeOff aria-hidden="true" className="w-4 h-4" /> : <Eye aria-hidden="true" className="w-4 h-4" />}
                        </button>
                    </div>
                    {touched.newPassword && errors.newPassword && (
                        <p id={newPwdErrorId} className="mt-1.5 text-xs text-red-400">
                            {errors.newPassword}
                        </p>
                    )}
                </div>

                <div>
                    <label htmlFor={confirmPwdId} className="block text-xs font-medium text-zinc-200 mb-1.5">
                        Confirm new password
                    </label>
                    <div className="relative">
                        <input
                            ref={confirmPwdRef}
                            id={confirmPwdId}
                            name="confirmPassword"
                            type={showConfirm ? "text" : "password"}
                            value={confirmPassword}
                            onChange={(e) => {
                                const next = e.target.value;
                                setConfirmPassword(next);
                                if (errors.confirmPassword && !validateConfirm(next, newPassword)) {
                                    setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                                }
                                if (formError) setFormError(null);
                            }}
                            onBlur={() => {
                                if (!confirmPassword && !touched.confirmPassword) return;
                                setTouched((prev) => ({ ...prev, confirmPassword: true }));
                                const err = validateConfirm(confirmPassword, newPassword);
                                setErrors((prev) => ({ ...prev, confirmPassword: err }));
                            }}
                            autoComplete="new-password"
                            maxLength={256}
                            required
                            enterKeyHint="done"
                            aria-invalid={touched.confirmPassword && Boolean(errors.confirmPassword)}
                            aria-describedby={touched.confirmPassword && errors.confirmPassword ? confirmPwdErrorId : undefined}
                            placeholder="Re-enter your new password"
                            className="w-full rounded-xl border border-zinc-800 bg-[#16161A] pl-3.5 pr-11 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 focus:ring-2 focus:ring-white/15 aria-[invalid=true]:border-red-500/70"
                        />
                        <button
                            type="button"
                            onClick={() => setShowConfirm((prev) => !prev)}
                            aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                            aria-pressed={showConfirm}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 cursor-pointer"
                        >
                            {showConfirm ? <EyeOff aria-hidden="true" className="w-4 h-4" /> : <Eye aria-hidden="true" className="w-4 h-4" />}
                        </button>
                    </div>
                    {touched.confirmPassword && errors.confirmPassword && (
                        <p id={confirmPwdErrorId} className="mt-1.5 text-xs text-red-400">
                            {errors.confirmPassword}
                        </p>
                    )}
                </div>

                <button
                    type="submit"
                    disabled={submitting}
                    aria-busy={submitting}
                    className="w-full rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#111114] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                    {submitting ? <AdminBusySpinner label="Updating password..." /> : "Save new password & continue"}
                </button>
            </form>
        </AdminConsoleShell>
    );
}
