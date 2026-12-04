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

export function AdminConsoleLoader({ label = "Verifying administrative session..." }: { label?: string }) {
    return (
        <div
            className="min-h-dvh bg-[#09090B] text-zinc-100 flex items-center justify-center px-4"
            role="status"
            aria-live="polite"
            aria-busy="true"
        >
            <div className="flex flex-col items-center gap-4 text-center">
                <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-800 bg-[#111114]">
                    <OrbixLogo className="w-6 h-6 text-white" color="#FFFFFF" strokeColor="#FFFFFF" />
                    <span
                        aria-hidden="true"
                        className="absolute inset-0 rounded-2xl border border-white/25 motion-safe:animate-pulse motion-reduce:animate-none"
                    />
                </div>
                <p className="text-sm font-medium text-zinc-400 tracking-tight">{label}</p>
            </div>
        </div>
    );
}

export function AdminConsoleShell({
    heading,
    subtitle,
    children,
    footerNote = "Authorized personnel only",
    maxWidthClass = "max-w-[440px]",
}: AdminConsoleShellProps) {
    return (
        <div className="min-h-dvh bg-[#09090B] text-zinc-100 grid lg:grid-cols-[1fr_1fr] selection:bg-white selection:text-black">
            <section className="min-w-0 flex flex-col min-h-dvh px-6 sm:px-10 lg:px-14 py-8">
                <header className="flex items-center gap-3">
                    <OrbixLogo className="w-9 h-9 text-white" color="#FFFFFF" strokeColor="#FFFFFF" />
                    <div>
                        <div className="text-xl font-semibold tracking-[0.2em] text-white leading-none">ORBIX</div>
                        <p className="mt-2 text-[10px] font-medium tracking-[0.16em] text-zinc-400">ADMINISTRATION CONSOLE</p>
                    </div>
                </header>
                <div className="flex flex-1 items-center justify-center py-12 sm:py-16">
                    <main className={`w-full ${maxWidthClass}`}>
                        <div className="mb-9">
                            <h1 className="text-3xl sm:text-[36px] font-semibold tracking-tight text-white leading-tight">
                                {heading}
                            </h1>
                            <p className="mt-1.5 text-sm text-zinc-400 leading-relaxed">
                                {subtitle}
                            </p>
                        </div>

                        {children}

                        <footer className="mt-7 pt-5 border-t border-zinc-800/80 flex flex-col items-center gap-2 text-center">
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
