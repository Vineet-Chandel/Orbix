import { useEffect, useRef, useState } from "react";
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

function AnimatedCount({ value }: { value: number }) {
    const ref = useRef<HTMLSpanElement>(null);
    const previous = useRef(0);
    useEffect(() => {
        const node = ref.current;
        if (!node) return;
        const start = previous.current;
        previous.current = value;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            node.textContent = format.format(value); return;
        }
        let frame = 0;
        const began = performance.now();
        const animate = (now: number) => {
            const t = Math.min(1, (now-began)/500);
            node.textContent = format.format(Math.round(start+(value-start)*(1-Math.pow(1-t,3))));
            if (t < 1) frame = requestAnimationFrame(animate);
        };
        frame = requestAnimationFrame(animate);
        return () => cancelAnimationFrame(frame);
    }, [value]);
    return <><span className="sr-only">{format.format(value)}</span><span ref={ref} aria-hidden="true">{format.format(value)}</span></>;
}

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
        <aside className="admin-orbit-panel" aria-label="Orbix community overview">
            <div className="admin-orbit-copy">
                <h2 className="admin-orbit-headline">
                    One ecosystem.<br /><span className="admin-orbit-secondary">Limitless connections.</span>
                </h2>
                {counts ? (
                    <dl className="admin-orbit-metrics">
                        {metrics.map(([key, label]) => (
                            <div key={key} className="admin-orbit-metric">
                                <dt className="admin-orbit-metric-label">{label}</dt>
                                <dd className="admin-orbit-metric-value"><AnimatedCount value={counts[key]} /></dd>
                            </div>
                        ))}
                    </dl>
                ) : <p className="mt-6 max-w-sm text-sm leading-relaxed text-zinc-400">Connecting developers, campus communities and independent creators.</p>}
            </div>
            <AdminOrbitalModel />
            <div className="admin-orbit-footer">
                <span>Orbix · Administration</span><span>Private access</span>
            </div>
        </aside>
    );
}
