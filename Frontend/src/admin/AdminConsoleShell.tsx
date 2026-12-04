import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { AdminOrbitalPanel } from "./AdminOrbitalPanel";
import { OrbixLogo } from "../components/OrbixLogo";

interface AdminConsoleShellProps {
    heading: string;
    subtitle: string;
    children: ReactNode;
    footerNote?: string;
    maxWidthClass?: string;
}

export function AdminConsoleLoader({
    label = "Verifying administrative session...",
    scope = "screen",
    dark = true,
}: { label?: string; scope?: "screen" | "content"; dark?: boolean }) {
    return (
        <div
            className={`flex items-center justify-center px-4 ${scope === "screen" ? "min-h-dvh bg-[#09090B] text-zinc-100" : "flex-1 min-h-48 w-full"}`}
            role="status"
            aria-live="polite"
            aria-busy="true"
        >
            <div className="flex flex-col items-center gap-4 text-center">
                <div className={`relative flex h-12 w-12 items-center justify-center rounded-2xl border ${dark ? "border-zinc-800 bg-[#111114]" : "border-zinc-200 bg-white"}`}>
                    <OrbixLogo className="w-6 h-6" color={dark ? "#FFFFFF" : "#18181B"} strokeColor={dark ? "#FFFFFF" : "#18181B"} />
                    <span
                        aria-hidden="true"
                        className={`absolute inset-0 rounded-2xl border ${dark ? "border-white/25" : "border-zinc-400/50"} motion-safe:animate-pulse motion-reduce:animate-none`}
                    />
                </div>
                <p className={`text-sm font-medium tracking-tight ${dark ? "text-zinc-400" : "text-zinc-600"}`}>{label}</p>
            </div>
        </div>
    );
}

export function AdminConsoleShell({
    heading,
    subtitle,
    children,
    footerNote = "Authorized personnel only",
    maxWidthClass = "max-w-[460px]",
}: AdminConsoleShellProps) {
    return (
        <div className="admin-auth-shell selection:bg-white selection:text-black">
            <section className="admin-auth-left">
                <header className="admin-auth-brand">
                    <OrbixLogo className="admin-auth-brand-logo text-white" color="#FFFFFF" strokeColor="#FFFFFF" />
                    <div>
                        <div className="admin-auth-wordmark">ORBIX</div>
                        <p className="admin-auth-brand-caption">ADMINISTRATION CONSOLE</p>
                    </div>
                </header>
                <div className="admin-auth-body">
                    <main className={`admin-auth-main w-full ${maxWidthClass}`}>
                        <div className="admin-auth-intro">
                            <h1 className="admin-auth-heading">
                                {heading}
                            </h1>
                            <p className="admin-auth-subtitle">
                                {subtitle}
                            </p>
                        </div>

                        {children}

                        <footer className="admin-auth-footer">
                            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                                <ShieldCheck aria-hidden="true" className="w-3.5 h-3.5 text-zinc-400" />
                                <span>{footerNote}</span>
                            </div>
                            <p className="text-xs text-zinc-500">
                                © {new Date().getFullYear()} Orbix · Internal Systems
                            </p>
                        </footer>
                    </main>
                </div>
            </section>
            <AdminOrbitalPanel />
        </div>
    );
}

export function AdminBusySpinner({ label }: { label: string }) {
    return (
        <span className="inline-flex items-center justify-center gap-2" aria-live="polite">
            <span
                aria-hidden="true"
                className="inline-block h-4 w-4 rounded-full border-2 border-zinc-400 border-t-zinc-950 motion-safe:animate-spin motion-reduce:animate-none"
            />
            <span>{label}</span>
        </span>
    );
}
