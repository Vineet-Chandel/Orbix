import { OrbixLogo } from "../components/OrbixLogo";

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

