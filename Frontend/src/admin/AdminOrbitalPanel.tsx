import { useEffect, useState } from "react";
import { AdminOrbitalModel } from "./AdminOrbitalModel";

const API_BASE = (((import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL) || "/api").replace(/\/$/, "");
const metrics = [
    ["personalAccounts", "Personal accounts"],
    ["verifiedClubs", "Verified clubs"],
    ["creatorAccounts", "Creator accounts"],
    ["publishedEvents", "Published events"],
] as const;
type Counts = Record<typeof metrics[number][0], number>;
const format = new Intl.NumberFormat("en-IN");

export function AdminOrbitalPanel() {
    const [counts, setCounts] = useState<Counts | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 6000);
        void fetch(`${API_BASE}/platform/community-counts`, { signal: controller.signal, credentials: "omit" })
            .then(async (response) => {
                if (!response.ok) return;
                const data = await response.json();
                if (!controller.signal.aborted && data?.counts && metrics.every(([key]) =>
                    Number.isSafeInteger(data.counts[key]) && data.counts[key] >= 0)) {
                    setCounts(data.counts);
                }
            })
            .catch(() => {})
            .finally(() => window.clearTimeout(timeout));
        return () => { controller.abort(); window.clearTimeout(timeout); };
    }, []);

    return (
        <aside className="relative hidden min-w-0 overflow-hidden border-l border-white/[0.06] bg-[#08080c] lg:flex flex-col justify-between px-10 xl:px-16 py-10" aria-label="Orbix community overview">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_85%,#242338_0%,transparent_65%)] opacity-70" />
            <div className="relative z-10 mt-6 xl:mt-10">
                <h2 className="max-w-lg text-[clamp(2rem,3.2vw,3.5rem)] font-medium leading-[1.12] tracking-[-0.045em] text-zinc-200">
                    One ecosystem.<br /><span className="text-zinc-500">Limitless connections.</span>
                </h2>
                {counts ? (
                    <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 max-w-lg">
                        {metrics.map(([key, label]) => (
                            <div key={key} className="flex flex-col border-t border-white/10 pt-3">
                                <dt className="order-2 mt-1 text-xs text-zinc-400">{label}</dt>
                                <dd className="order-1 text-2xl xl:text-3xl font-medium tabular-nums tracking-tight text-white">{format.format(counts[key])}</dd>
                            </div>
                        ))}
                    </dl>
                ) : <p className="mt-6 max-w-sm text-sm leading-relaxed text-zinc-400">Connecting developers, campus communities and independent creators.</p>}
            </div>
            <AdminOrbitalModel />
            <div className="relative z-10 flex justify-between border-t border-white/10 pt-4 text-[10px] tracking-[0.15em] uppercase text-zinc-500">
                <span>Orbix · Administration</span><span>Private access</span>
            </div>
        </aside>
    );
}
