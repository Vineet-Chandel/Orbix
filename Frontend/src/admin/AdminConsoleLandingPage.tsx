import { useRef, useState } from "react";
import { LogOut, ShieldCheck, UserCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { OrbixLogo } from "../components/OrbixLogo";
import { useAdminAuth } from "./adminAuthState";
import { AdminBusySpinner } from "./AdminConsoleShell";

export default function AdminConsoleLandingPage() {
    const navigate = useNavigate();
    const { admin, session, signout } = useAdminAuth();
    const [signingOut, setSigningOut] = useState(false);
    const signoutLockRef = useRef(false);

    if (!admin || !session) {
        return null;
    }

    const handleSignout = async () => {
        if (signoutLockRef.current || signingOut) return;
        signoutLockRef.current = true;
        setSigningOut(true);
        try {
            await signout();
            navigate("/admin/signin", { replace: true });
        } finally {
            signoutLockRef.current = false;
            setSigningOut(false);
        }
    };

    const expiresFormatted = new Date(session.expiresAt).toLocaleString();
    const idleMinutes = Math.round(session.idleTimeoutSeconds / 60);

    return (
        <div className="min-h-dvh bg-[#09090B] text-zinc-100 flex flex-col">
            <header className="border-b border-zinc-800/80 bg-[#111114]/90">
                <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                        <OrbixLogo className="w-7 h-7 text-white shrink-0" color="#FFFFFF" strokeColor="#FFFFFF" />
                        <div className="min-w-0">
                            <div className="text-sm font-semibold tracking-[0.18em] text-white uppercase truncate">
                                ORBIX
                            </div>
                            <div className="text-[11px] font-medium tracking-[0.14em] text-zinc-400 uppercase truncate">
                                Administration Console
                            </div>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => void handleSignout()}
                        disabled={signingOut}
                        aria-busy={signingOut}
                        className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:opacity-60 cursor-pointer shrink-0"
                    >
                        {signingOut ? (
                            <AdminBusySpinner label="Signing out..." />
                        ) : (
                            <>
                                <LogOut aria-hidden="true" className="w-3.5 h-3.5" />
                                <span>Sign out</span>
                            </>
                        )}
                    </button>
                </div>
            </header>

            <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-10">
                <section className="rounded-2xl border border-zinc-800 bg-[#111114] p-6 sm:p-8 space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                        <div>
                            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-950/35 px-3 py-1 text-xs font-medium text-emerald-300 mb-3">
                                <ShieldCheck aria-hidden="true" className="w-3.5 h-3.5" />
                                <span>Secure Administrator Session Active</span>
                            </div>
                            <h1 className="text-2xl font-semibold tracking-tight text-white">
                                Administration Console
                            </h1>
                            <p className="mt-1.5 text-sm text-zinc-400">
                                Authenticated administrative workspace is ready.
                            </p>
                        </div>

                        <div className="rounded-xl border border-zinc-800 bg-[#16161A] px-4 py-3 text-xs space-y-1 sm:text-right">
                            <div className="inline-flex items-center gap-1.5 font-medium text-zinc-200 sm:justify-end">
                                <UserCheck aria-hidden="true" className="w-3.5 h-3.5 text-zinc-400" />
                                <span>{admin.firstName} {admin.lastName}</span>
                            </div>
                            <div className="font-mono text-zinc-400">@{admin.username}</div>
                        </div>
                    </div>

                    <div className="border-t border-zinc-800/80 pt-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                        <div className="rounded-xl border border-zinc-800/80 bg-[#0D0D10] p-4">
                            <div className="text-zinc-500">Administrator Identity</div>
                            <div className="mt-1 font-medium text-zinc-200">
                                {admin.firstName} {admin.lastName}
                            </div>
                            <div className="mt-0.5 text-zinc-400 truncate">{admin.email}</div>
                        </div>

                        <div className="rounded-xl border border-zinc-800/80 bg-[#0D0D10] p-4">
                            <div className="text-zinc-500">Session Policy</div>
                            <div className="mt-1 font-medium text-zinc-200">MFA Verified · Isolated Cookie</div>
                            <div className="mt-0.5 text-zinc-400">Idle timeout: {idleMinutes} minutes</div>
                        </div>

                        <div className="rounded-xl border border-zinc-800/80 bg-[#0D0D10] p-4">
                            <div className="text-zinc-500">Session Expiration</div>
                            <div className="mt-1 font-medium text-zinc-200">{expiresFormatted}</div>
                            <div className="mt-0.5 text-zinc-400">Revoked on sign-out or reset</div>
                        </div>
                    </div>
                </section>
            </main>
        </div>
    );
}
