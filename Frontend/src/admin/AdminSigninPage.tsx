import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, Lock, User } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { AdminApiRequestError, ensureAdminCsrfToken, signinAdminAccount } from "./adminAuthApi";
import { pathForPendingStep, useAdminAuth } from "./adminAuthState";
import { AdminBusySpinner, AdminConsoleShell } from "./AdminConsoleShell";

export default function AdminSigninPage() {
    const navigate = useNavigate();
    const { state } = useLocation();
    const { applyChallengeStep } = useAdminAuth();

    const identifierId = useId();
    const passwordId = useId();
    const identifierErrorId = useId();
    const passwordErrorId = useId();
    const formErrorId = useId();

    const [identifier, setIdentifier] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);

    const [touched, setTouched] = useState<{ identifier: boolean; password: boolean }>({
        identifier: false,
        password: false,
    });
    const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [slowNetwork, setSlowNetwork] = useState(false);

    const identifierInputRef = useRef<HTMLInputElement | null>(null);
    const passwordInputRef = useRef<HTMLInputElement | null>(null);
    const inFlightRef = useRef(false);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        void ensureAdminCsrfToken().catch(() => {});
        return () => {
            abortRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        if (!submitting) {
            return;
        }
        const timer = window.setTimeout(() => setSlowNetwork(true), 5000);
        return () => window.clearTimeout(timer);
    }, [submitting]);

    const validateField = (field: "identifier" | "password", val: string): string | undefined => {
        if (field === "identifier") {
            return val.trim() ? undefined : "Enter your administrator email or username.";
        }
        return val ? undefined : "Enter your password.";
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (inFlightRef.current || submitting) return;

        const idErr = validateField("identifier", identifier);
        const pwErr = validateField("password", password);
        setTouched({ identifier: true, password: true });
        setFieldErrors({
            ...(idErr ? { identifier: idErr } : {}),
            ...(pwErr ? { password: pwErr } : {}),
        });
        setFormError(null);

        if (idErr) {
            identifierInputRef.current?.focus();
            return;
        }
        if (pwErr) {
            passwordInputRef.current?.focus();
            return;
        }

        inFlightRef.current = true;
        setSubmitting(true);
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        try {
            const result = await signinAdminAccount(identifier.trim(), password, controller.signal);
            setPassword("");
            applyChallengeStep(result.nextStep, result.challengeExpiresAt);
            navigate(pathForPendingStep(result.nextStep), { replace: true, state });
        } catch (err) {
            if (err instanceof AdminApiRequestError) {
                setFormError(err.message);
            } else {
                setFormError("Unable to verify administrator credentials.");
            }
            setPassword("");
            passwordInputRef.current?.focus();
        } finally {
            inFlightRef.current = false;
            setSubmitting(false);
            setSlowNetwork(false);
        }
    };

    return (
        <AdminConsoleShell
            heading="Administrator sign in"
            subtitle="Restricted to authorized Orbix administrators."
        >
            <form noValidate onSubmit={handleSubmit} className="admin-signin-form">
                {formError && (
                    <div
                        id={formErrorId}
                        role="alert"
                        aria-live="assertive"
                        className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-200"
                    >
                        {formError}
                    </div>
                )}

                <div>
                    <label htmlFor={identifierId} className="admin-signin-label">
                        Email or username
                    </label>
                    <div className="admin-signin-field relative">
                        <User
                            aria-hidden="true"
                            className="admin-signin-icon pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4"
                        />
                        <input
                            ref={identifierInputRef}
                            id={identifierId}
                            name="identifier"
                            type="text"
                            value={identifier}
                            onChange={(e) => {
                                const next = e.target.value;
                                setIdentifier(next);
                                if (fieldErrors.identifier && next.trim()) {
                                    setFieldErrors((prev) => {
                                        const copy = { ...prev };
                                        delete copy.identifier;
                                        return copy;
                                    });
                                }
                                if (formError) setFormError(null);
                            }}
                            onBlur={() => {
                                if (!identifier && !touched.identifier) return;
                                setTouched((prev) => ({ ...prev, identifier: true }));
                                const err = validateField("identifier", identifier);
                                setFieldErrors((prev) => ({
                                    ...prev,
                                    ...(err ? { identifier: err } : { identifier: undefined }),
                                }));
                            }}
                            autoComplete="username"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            enterKeyHint="next"
                            required
                            maxLength={254}
                            aria-invalid={touched.identifier && Boolean(fieldErrors.identifier)}
                            aria-describedby={touched.identifier && fieldErrors.identifier ? identifierErrorId : undefined}
                            placeholder="Enter your credentials"
                            className="admin-signin-input"
                        />
                    </div>
                    {touched.identifier && fieldErrors.identifier && (
                        <p id={identifierErrorId} className="mt-1.5 text-xs text-red-400">
                            {fieldErrors.identifier}
                        </p>
                    )}
                </div>

                <div>
                    <label htmlFor={passwordId} className="admin-signin-label">
                        Password
                    </label>
                    <div className="admin-signin-field relative">
                        <Lock
                            aria-hidden="true"
                            className="admin-signin-icon pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4"
                        />
                        <input
                            ref={passwordInputRef}
                            id={passwordId}
                            name="password"
                            type={showPassword ? "text" : "password"}
                            value={password}
                            onChange={(e) => {
                                const next = e.target.value;
                                setPassword(next);
                                if (fieldErrors.password && next) {
                                    setFieldErrors((prev) => {
                                        const copy = { ...prev };
                                        delete copy.password;
                                        return copy;
                                    });
                                }
                                if (formError) setFormError(null);
                            }}
                            onBlur={() => {
                                if (!password && !touched.password) return;
                                setTouched((prev) => ({ ...prev, password: true }));
                                const err = validateField("password", password);
                                setFieldErrors((prev) => ({
                                    ...prev,
                                    ...(err ? { password: err } : { password: undefined }),
                                }));
                            }}
                            autoComplete="current-password"
                            enterKeyHint="done"
                            required
                            maxLength={256}
                            aria-invalid={touched.password && Boolean(fieldErrors.password)}
                            aria-describedby={touched.password && fieldErrors.password ? passwordErrorId : undefined}
                            placeholder="Enter your password"
                            className="admin-signin-input admin-signin-password"
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            aria-pressed={showPassword}
                            className="admin-signin-visibility"
                        >
                            {showPassword ? <EyeOff aria-hidden="true" className="w-4 h-4" /> : <Eye aria-hidden="true" className="w-4 h-4" />}
                        </button>
                    </div>
                    {touched.password && fieldErrors.password && (
                        <p id={passwordErrorId} className="mt-1.5 text-xs text-red-400">
                            {fieldErrors.password}
                        </p>
                    )}
                </div>

                {slowNetwork && (
                    <p role="status" className="text-xs text-zinc-400">
                        Verification is taking longer than usual. Waiting on server response...
                    </p>
                )}

                <button
                    type="submit"
                    disabled={submitting}
                    aria-busy={submitting}
                    className="admin-signin-submit"
                >
                    {submitting ? <AdminBusySpinner label="Verifying credentials..." /> : "Sign in securely"}
                </button>
            </form>
        </AdminConsoleShell>
    );
}
