import React, { useMemo, useRef, useState } from "react";
import {
    Award,
    Sparkles,
    CalendarDays,
    Clock,
    AlertCircle,
    Users,
    UserCheck,
    Ban,
    ArrowRight,
    ShieldCheck,
    TrendingUp,
    Layers,
    CheckCircle2,
} from "lucide-react";
import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import type { ClubCertificateAnalyticsData } from "../../../store/clubCertificatesApi";

interface CertificateAnalyticsViewProps {
    data?: ClubCertificateAnalyticsData;
    isLoading: boolean;
    isFetching: boolean;
    errorMessage?: string | null;
    onRetry: () => void;
    onOpenIssuance: () => void;
    onPrefetchIssuance: () => void;
}

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

function formatTypeLabel(rawType: string): string {
    return rawType
        .replace(/_/g, " ")
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function pct(part: number, total: number): number {
    if (total <= 0) return 0;
    return Math.round((part / total) * 100);
}

interface IssueCertificatesShaderButtonProps {
    onClick: () => void;
    onPrefetch: () => void;
}

const IssueCertificatesShaderButton: React.FC<IssueCertificatesShaderButtonProps> = ({
    onClick,
    onPrefetch,
}) => {
    const prefersReducedMotion = useReducedMotion();
    const buttonRef = useRef<HTMLButtonElement>(null);
    const [hovered, setHovered] = useState(false);

    const rawX = useMotionValue(180);
    const rawY = useMotionValue(56);
    const smoothX = useSpring(rawX, { stiffness: 280, damping: 28 });
    const smoothY = useSpring(rawY, { stiffness: 280, damping: 28 });

    const shaderBackground = useMotionTemplate`radial-gradient(210px circle at ${smoothX}px ${smoothY}px, #eaff7b 0%, #FFE566 38%, rgba(162, 255, 134, 0) 74%)`;

    const handlePointerMove = (e: React.MouseEvent<HTMLButtonElement>) => {
        if (prefersReducedMotion || !buttonRef.current) return;
        const rect = buttonRef.current.getBoundingClientRect();
        rawX.set(e.clientX - rect.left);
        rawY.set(e.clientY - rect.top);
    };

    return (
        <motion.button
            ref={buttonRef}
            type="button"
            onClick={onClick}
            onMouseEnter={() => {
                setHovered(true);
                onPrefetch();
            }}
            onMouseLeave={() => setHovered(false)}
            onMouseMove={handlePointerMove}
            onFocus={() => {
                setHovered(true);
                onPrefetch();
            }}
            onBlur={() => setHovered(false)}
            whileHover={
                prefersReducedMotion
                    ? undefined
                    : { x: -2, y: -2, boxShadow: "7px 7px 0px #000000" }
            }
            whileTap={
                prefersReducedMotion
                    ? undefined
                    : { x: 2, y: 2, boxShadow: "2px 2px 0px #000000" }
            }
            transition={{ type: "spring", stiffness: 420, damping: 26 }}
            style={{ boxShadow: "4px 4px 0px #000000" }}
            className="group relative w-full overflow-hidden rounded-2xl border-3 border-black bg-[#a2ff86] p-5 text-left cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
        >
            {/* Interactive Crisp Shader Spotlight (no blur/backdrop) */}
            {!prefersReducedMotion && (
                <motion.span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                    style={{
                        background: shaderBackground,
                        opacity: hovered ? 0.95 : 0,
                    }}
                />
            )}

            {/* Diagonal Crisp Shader Ribbon Sweep on Hover */}
            {!prefersReducedMotion && (
                <motion.span
                    aria-hidden="true"
                    initial={false}
                    animate={
                        hovered
                            ? { x: ["-130%", "230%"], opacity: [0, 0.75, 0] }
                            : { x: "-130%", opacity: 0 }
                    }
                    transition={{
                        duration: 0.85,
                        ease: EASE_OUT,
                    }}
                    className="pointer-events-none absolute inset-y-0 w-24 -skew-x-18 bg-gradient-to-r from-transparent via-white/75 to-transparent"
                />
            )}

            {/* Subtle Geometric Dot Matrix Corner Accent */}
            <span
                aria-hidden="true"
                className="pointer-events-none absolute right-0 top-0 h-20 w-28 opacity-20 bg-[radial-gradient(#000_1.35px,transparent_1.35px)] [background-size:10px_10px]"
            />

            <div className="relative z-10 flex items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                    <motion.div
                        animate={
                            prefersReducedMotion
                                ? undefined
                                : hovered
                                    ? { rotate: -6, scale: 1.06 }
                                    : { rotate: 0, scale: 1 }
                        }
                        transition={{ type: "spring", stiffness: 380, damping: 22 }}
                        className="w-12 h-12 rounded-xl bg-black text-[#a2ff86] border-2 border-black shadow-[2px_2px_0px_#fff] flex items-center justify-center shrink-0"
                    >
                        <Award className="w-6 h-6 stroke-[2.3]" />
                    </motion.div>

                    <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-base sm:text-lg font-black text-black tracking-tight leading-tight">
                                Issue Certificates
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border-2 border-black text-[10px] font-black text-black shadow-[1px_1px_0px_#000]">
                                <Sparkles className="w-3 h-3 stroke-[2.5]" />
                                <span>Studio</span>
                            </span>
                        </div>
                        <p className="text-xs font-bold text-black/80 leading-snug">
                            Design templates, run event batches &amp; dispatch credentials
                        </p>

                    </div>
                </div>

                <motion.div
                    animate={
                        prefersReducedMotion
                            ? undefined
                            : hovered
                                ? { x: 3, scale: 1.08 }
                                : { x: 0, scale: 1 }
                    }
                    transition={{ type: "spring", stiffness: 420, damping: 22 }}
                    className="w-11 h-11 rounded-xl bg-black text-[#a2ff86] border-2 border-black flex items-center justify-center shrink-0 shadow-[2px_2px_0px_rgba(255,255,255,0.65)]"
                >
                    <ArrowRight className="w-5 h-5 stroke-[2.8]" />
                </motion.div>
            </div>
        </motion.button>
    );
};

export const CertificateAnalyticsView: React.FC<CertificateAnalyticsViewProps> = ({
    data,
    isLoading,
    isFetching,
    errorMessage,
    onRetry,
    onOpenIssuance,
    onPrefetchIssuance,
}) => {
    const prefersReducedMotion = useReducedMotion();

    const stats = data?.stats ?? {
        totalCertificatesIssued: 0,
        eventCertificates: 0,
        manualCertificates: 0,
        individualCertificates: 0,
        teamCertificates: 0,
        pendingIssuance: 0,
        failedGenerations: 0,
        revokedCertificates: 0,
    };

    const batches = useMemo(() => data?.batches ?? [], [data?.batches]);
    const recentCertificates = useMemo(
        () => data?.recentCertificates ?? [],
        [data?.recentCertificates]
    );

    const totalVerifications = useMemo(
        () => recentCertificates.reduce((sum, c) => sum + (Number(c.verificationCount) || 0), 0),
        [recentCertificates]
    );

    const monthlySeries = useMemo(() => {
        const now = new Date();
        const buckets: Array<{
            key: string;
            label: string;
            year: number;
            issued: number;
            verifications: number;
        }> = [];

        for (let i = 5; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            buckets.push({
                key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
                label: d.toLocaleString("default", { month: "short" }).toUpperCase(),
                year: d.getFullYear(),
                issued: 0,
                verifications: 0,
            });
        }

        const bucketMap = new Map(buckets.map((b) => [b.key, b]));
        for (const cert of recentCertificates) {
            const rawDate = cert.issueDate || cert.createdAt;
            if (!rawDate) continue;
            const parsed = new Date(rawDate);
            if (Number.isNaN(parsed.getTime())) continue;
            const key = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}`;
            const target = bucketMap.get(key);
            if (!target) continue;
            if (!cert.isRevoked) target.issued += 1;
            target.verifications += Number(cert.verificationCount) || 0;
        }

        const maxVal = Math.max(
            1,
            ...buckets.map((b) => Math.max(b.issued, b.verifications))
        );

        return { buckets, maxVal, hasAnyData: buckets.some((b) => b.issued > 0 || b.verifications > 0) };
    }, [recentCertificates]);

    const categoryBreakdown = useMemo(() => {
        const counts = new Map<string, number>();
        for (const cert of recentCertificates) {
            if (cert.isRevoked) continue;
            const key = cert.certificateType || "participation";
            counts.set(key, (counts.get(key) || 0) + 1);
        }
        const total = Array.from(counts.values()).reduce((a, b) => a + b, 0);
        const palette = ["#a2ff86", "#FFE566", "#70D6FF", "#FF90E8", "#A6E3E9"];
        return Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([type, count], idx) => ({
                type,
                label: formatTypeLabel(type),
                count,
                share: pct(count, total),
                color: palette[idx % palette.length],
            }));
    }, [recentCertificates]);

    const channelTotal = stats.eventCertificates + stats.manualCertificates;
    const eventPct = pct(stats.eventCertificates, channelTotal);
    const manualPct = channelTotal > 0 ? 100 - eventPct : 0;

    const recipientTotal = stats.individualCertificates + stats.teamCertificates;
    const individualPct = pct(stats.individualCertificates, recipientTotal);
    const teamPct = recipientTotal > 0 ? 100 - individualPct : 0;

    const totalAttempts = stats.totalCertificatesIssued + stats.failedGenerations;
    const deliveryRate = totalAttempts > 0 ? pct(stats.totalCertificatesIssued, totalAttempts) : 100;
    const activeTotal = stats.totalCertificatesIssued + stats.revokedCertificates;
    const activeValidityRate = activeTotal > 0 ? pct(stats.totalCertificatesIssued, activeTotal) : 100;

    const metricCards = [
        {
            label: "Total Issued",
            value: stats.totalCertificatesIssued,
            icon: Award,
            bg: "bg-[#a2ff86]",
            iconColor: "text-black",
        },
        {
            label: "Event Certificates",
            value: stats.eventCertificates,
            icon: CalendarDays,
            bg: "bg-[#FFE566]",
            iconColor: "text-black",
        },
        {
            label: "Manual Certificates",
            value: stats.manualCertificates,
            icon: UserCheck,
            bg: "bg-[#70D6FF]",
            iconColor: "text-black",
        },
        {
            label: "Individual Certs",
            value: stats.individualCertificates,
            icon: Sparkles,
            bg: "bg-[#FF90E8]",
            iconColor: "text-black",
        },
        {
            label: "Team Certificates",
            value: stats.teamCertificates,
            icon: Users,
            bg: "bg-[#FFDE59]",
            iconColor: "text-black",
        },
        {
            label: "Pending Issuance",
            value: stats.pendingIssuance,
            icon: Clock,
            bg: "bg-neutral-100",
            iconColor: "text-neutral-700",
        },
        {
            label: "Failed Generations",
            value: stats.failedGenerations,
            icon: AlertCircle,
            bg: "bg-rose-100",
            iconColor: "text-rose-700",
        },
        {
            label: "Revoked Certs",
            value: stats.revokedCertificates,
            icon: Ban,
            bg: "bg-neutral-200",
            iconColor: "text-neutral-700",
        },
    ];

    return (
        <div className="space-y-6">
            {errorMessage && (
                <div
                    role="alert"
                    className="p-4 rounded-2xl bg-rose-50 border-2 border-black shadow-[3px_3px_0px_#000] flex items-center justify-between gap-3"
                >
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-900">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-700" />
                        <span>{errorMessage}</span>
                    </div>
                    <button
                        type="button"
                        onClick={onRetry}
                        className="px-3 py-1.5 rounded-xl bg-white border-2 border-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer"
                    >
                        Retry
                    </button>
                </div>
            )}

            {/* 8 Core Issuance & Credential Ledger Metrics */}
            <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-black uppercase tracking-wider text-neutral-500">
                        Issuance &amp; Credential Ledger Metrics
                    </h2>
                    {isFetching && !isLoading && (
                        <span className="text-[11px] font-bold text-neutral-500">Syncing…</span>
                    )}
                </div>

                {isLoading && !data ? (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4" aria-busy="true">
                        {Array.from({ length: 8 }).map((_, idx) => (
                            <div
                                key={idx}
                                className="h-20 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] animate-pulse"
                            />
                        ))}
                    </div>
                ) : (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {metricCards.map((card, index) => {
                            const Icon = card.icon;
                            return (
                                <motion.div
                                    key={card.label}
                                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={
                                        prefersReducedMotion
                                            ? { duration: 0 }
                                            : { duration: 0.25, delay: index * 0.03, ease: EASE_OUT }
                                    }
                                    className="p-4 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3"
                                >
                                    <div
                                        className={`w-10 h-10 rounded-lg ${card.bg} border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000]`}
                                    >
                                        <Icon className={`w-5 h-5 ${card.iconColor} stroke-[2.5]`} />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-xl sm:text-2xl font-black text-black leading-none">
                                            {card.value.toLocaleString()}
                                        </div>
                                        <div className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider mt-1 truncate">
                                            {card.label}
                                        </div>
                                    </div>
                                </motion.div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Row A: Velocity Chart (Left) + Big Animated Issue CTA stacked above Channel & Split Card (Right) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                {/* 6-Month Issuance & Verification Velocity */}
                <div className="lg:col-span-7 p-5 rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000] flex flex-col justify-between space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                            <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#a2ff86] border border-black" />
                                <h3 className="text-sm font-black text-black">
                                    6-Month Issuance &amp; Verification Velocity
                                </h3>
                            </div>
                            <p className="text-[11px] font-semibold text-neutral-600 mt-0.5">
                                Credentials awarded vs. public authenticity verifications by month.
                            </p>
                        </div>

                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAF6EE] border-2 border-black text-[11px] font-black text-black">
                            <TrendingUp className="w-3.5 h-3.5 text-emerald-700 stroke-[2.5]" />
                            <span>{totalVerifications} lookups</span>
                        </div>
                    </div>

                    {!monthlySeries.hasAnyData ? (
                        <div className="flex-1 min-h-[220px] rounded-xl border-2 border-dashed border-black/20 bg-[#FAF6EE]/60 flex flex-col items-center justify-center text-center p-4 space-y-2">
                            <Award className="w-8 h-8 text-neutral-400" />
                            <p className="text-xs font-black text-neutral-700">
                                No issuance timeline recorded yet
                            </p>
                            <p className="text-[11px] font-semibold text-neutral-500 max-w-xs">
                                Monthly issuance and recruiter verification trends appear automatically after your first batch is issued.
                            </p>
                        </div>
                    ) : (
                        <div className="flex-1 flex flex-col justify-end pt-3 pb-1">
                            <div className="grid grid-cols-6 gap-2 sm:gap-3 items-end h-56 sm:h-64 border-b-2 border-black px-1 sm:px-3">
                                {monthlySeries.buckets.map((m) => {
                                    const issuedPct = Math.max(
                                        (m.issued / monthlySeries.maxVal) * 100,
                                        m.issued > 0 ? 12 : 4
                                    );
                                    const verifyPct = Math.max(
                                        (m.verifications / monthlySeries.maxVal) * 100,
                                        m.verifications > 0 ? 12 : 4
                                    );
                                    return (
                                        <div
                                            key={m.key}
                                            className="flex flex-col items-center justify-end h-full group relative"
                                        >
                                            <div className="opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none absolute -top-12 z-20 bg-black text-white text-[10px] font-bold px-2.5 py-1 rounded-lg shadow-lg whitespace-nowrap">
                                                <div>
                                                    {m.label} {m.year}
                                                </div>
                                                <div className="text-[#a2ff86]">Issued: {m.issued}</div>
                                                <div className="text-[#38BDF8]">Verified: {m.verifications}</div>
                                            </div>

                                            <div className="w-full flex items-end justify-center gap-1 h-full pb-1">
                                                <div className="flex-1 max-w-[22px] flex flex-col items-center justify-end h-full">
                                                    <motion.div
                                                        initial={prefersReducedMotion ? false : { height: 0 }}
                                                        animate={{ height: `${issuedPct}%` }}
                                                        transition={
                                                            prefersReducedMotion
                                                                ? { duration: 0 }
                                                                : { duration: 0.45, ease: EASE_OUT }
                                                        }
                                                        className="w-full bg-[#a2ff86] border-2 border-black rounded-t-md shadow-[1px_1px_0px_#000]"
                                                    />
                                                </div>
                                                <div className="flex-1 max-w-[22px] flex flex-col items-center justify-end h-full">
                                                    <motion.div
                                                        initial={prefersReducedMotion ? false : { height: 0 }}
                                                        animate={{ height: `${verifyPct}%` }}
                                                        transition={
                                                            prefersReducedMotion
                                                                ? { duration: 0 }
                                                                : { duration: 0.45, delay: 0.05, ease: EASE_OUT }
                                                        }
                                                        className="w-full bg-[#38BDF8] border-2 border-black rounded-t-md shadow-[1px_1px_0px_#000]"
                                                    />
                                                </div>
                                            </div>

                                            <span className="mt-2 text-[10px] font-black text-black">
                                                {m.label}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-[11px] font-bold border-t border-black/10">
                        <div className="flex items-center gap-4">
                            <span className="inline-flex items-center gap-1.5 text-neutral-700">
                                <span className="w-3 h-3 rounded-xs bg-[#a2ff86] border border-black" />
                                Issued Credentials
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-neutral-700">
                                <span className="w-3 h-3 rounded-xs bg-[#38BDF8] border border-black" />
                                Public Verifications
                            </span>
                        </div>
                        <span className="text-neutral-500">
                            {monthlySeries.buckets[0]?.label} – {monthlySeries.buckets[5]?.label}{" "}
                            {monthlySeries.buckets[5]?.year}
                        </span>
                    </div>
                </div>

                {/* Right Column: Hero Shader Issue Certificates Card + Channel & Credential Split Below */}
                <div className="lg:col-span-5 flex flex-col gap-5">
                    <IssueCertificatesShaderButton
                        onClick={onOpenIssuance}
                        onPrefetch={onPrefetchIssuance}
                    />

                    {/* Channel, Recipient Mode & Ledger Health */}
                    <div className="flex-1 p-5 rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000] flex flex-col justify-between space-y-4">
                        <div>
                            <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#FFE566] border border-black" />
                                <h3 className="text-sm font-black text-black">
                                    Channel &amp; Credential Split
                                </h3>
                            </div>
                            <p className="text-[11px] font-semibold text-neutral-600 mt-0.5">
                                Issuance source mix, recipient mode, and ledger reliability.
                            </p>
                        </div>

                        <div className="space-y-4">
                            {/* Event vs Manual Split */}
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-xs font-black text-black">
                                    <span>Event vs. Manual Issuance</span>
                                    <span className="text-[11px] font-bold text-neutral-600">
                                        {stats.eventCertificates} / {stats.manualCertificates}
                                    </span>
                                </div>
                                <div className="h-4 w-full rounded-full border-2 border-black bg-[#FAF6EE] overflow-hidden flex">
                                    {channelTotal > 0 ? (
                                        <>
                                            <motion.div
                                                initial={prefersReducedMotion ? false : { width: 0 }}
                                                animate={{ width: `${eventPct}%` }}
                                                transition={{ duration: 0.45, ease: EASE_OUT }}
                                                className="h-full bg-[#FFE566] border-r border-black"
                                            />
                                            <motion.div
                                                initial={prefersReducedMotion ? false : { width: 0 }}
                                                animate={{ width: `${manualPct}%` }}
                                                transition={{ duration: 0.45, ease: EASE_OUT }}
                                                className="h-full bg-[#70D6FF]"
                                            />
                                        </>
                                    ) : null}
                                </div>
                                <div className="flex items-center justify-between text-[10px] font-bold text-neutral-600">
                                    <span>Event ({eventPct}%)</span>
                                    <span>Manual ({manualPct}%)</span>
                                </div>
                            </div>

                            {/* Individual vs Team Split */}
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-xs font-black text-black">
                                    <span>Individual vs. Team Awards</span>
                                    <span className="text-[11px] font-bold text-neutral-600">
                                        {stats.individualCertificates} / {stats.teamCertificates}
                                    </span>
                                </div>
                                <div className="h-4 w-full rounded-full border-2 border-black bg-[#FAF6EE] overflow-hidden flex">
                                    {recipientTotal > 0 ? (
                                        <>
                                            <motion.div
                                                initial={prefersReducedMotion ? false : { width: 0 }}
                                                animate={{ width: `${individualPct}%` }}
                                                transition={{ duration: 0.45, ease: EASE_OUT }}
                                                className="h-full bg-[#FF90E8] border-r border-black"
                                            />
                                            <motion.div
                                                initial={prefersReducedMotion ? false : { width: 0 }}
                                                animate={{ width: `${teamPct}%` }}
                                                transition={{ duration: 0.45, ease: EASE_OUT }}
                                                className="h-full bg-[#FFDE59]"
                                            />
                                        </>
                                    ) : null}
                                </div>
                                <div className="flex items-center justify-between text-[10px] font-bold text-neutral-600">
                                    <span>Individual ({individualPct}%)</span>
                                    <span>Team ({teamPct}%)</span>
                                </div>
                            </div>
                        </div>

                        {/* Ledger Health Pills */}
                        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-black/10">
                            <div className="p-3 rounded-xl bg-[#FAF6EE] border-2 border-black">
                                <div className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                                    Delivery Rate
                                </div>
                                <div className="text-lg font-black text-black mt-0.5 flex items-center gap-1.5">
                                    <span>{deliveryRate}%</span>
                                    <CheckCircle2 className="w-4 h-4 text-emerald-700 stroke-[2.5]" />
                                </div>
                            </div>
                            <div className="p-3 rounded-xl bg-[#FAF6EE] border-2 border-black">
                                <div className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                                    Active Validity
                                </div>
                                <div className="text-lg font-black text-black mt-0.5 flex items-center gap-1.5">
                                    <span>{activeValidityRate}%</span>
                                    <ShieldCheck className="w-4 h-4 text-emerald-700 stroke-[2.5]" />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Row B: Credential Categories Breakdown + Recent Batches */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Awarded Credential Categories */}
                <div className="lg:col-span-6 p-5 rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="text-sm font-black text-black">
                                Credential Types Distribution
                            </h3>
                            <p className="text-[11px] font-semibold text-neutral-600 mt-0.5">
                                Breakdown by award category across issued certificates.
                            </p>
                        </div>
                        <Layers className="w-4 h-4 text-neutral-500" />
                    </div>

                    {categoryBreakdown.length === 0 ? (
                        <div className="py-8 rounded-xl border-2 border-dashed border-black/20 bg-[#FAF6EE]/60 text-center space-y-1.5">
                            <p className="text-xs font-black text-neutral-700">
                                No categories awarded yet
                            </p>
                            <p className="text-[11px] font-semibold text-neutral-500">
                                Participation, merit, winner, and organizer splits will appear here.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {categoryBreakdown.map((cat) => (
                                <div key={cat.type} className="space-y-1">
                                    <div className="flex items-center justify-between text-xs font-black text-black">
                                        <span>{cat.label}</span>
                                        <span className="text-neutral-600 font-bold">
                                            {cat.count} ({cat.share}%)
                                        </span>
                                    </div>
                                    <div className="h-3 w-full rounded-full border-2 border-black bg-[#FAF6EE] overflow-hidden">
                                        <motion.div
                                            initial={prefersReducedMotion ? false : { width: 0 }}
                                            animate={{ width: `${Math.max(cat.share, 6)}%` }}
                                            transition={{ duration: 0.4, ease: EASE_OUT }}
                                            className="h-full border-r border-black"
                                            style={{ backgroundColor: cat.color }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Recent Issuance Batches */}
                <div className="lg:col-span-6 p-5 rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000] space-y-4">
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="text-sm font-black text-black">
                                Recent Issuance Batches
                            </h3>
                            <p className="text-[11px] font-semibold text-neutral-600 mt-0.5">
                                Latest batch executions across event, team, and manual runs.
                            </p>
                        </div>
                        <span className="text-[11px] font-black px-2 py-0.5 rounded-full bg-[#FAF6EE] border border-black">
                            {batches.length} total
                        </span>
                    </div>

                    {batches.length === 0 ? (
                        <div className="py-8 rounded-xl border-2 border-dashed border-black/20 bg-[#FAF6EE]/60 text-center space-y-2 px-4">
                            <p className="text-xs font-black text-neutral-700">
                                No certificate batches run yet
                            </p>
                            <p className="text-[11px] font-semibold text-neutral-500">
                                Use the Issue Certificates studio to design templates and dispatch your first batch.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {batches.slice(0, 4).map((batch) => {
                                const statusColor =
                                    batch.status === "completed"
                                        ? "bg-[#a2ff86] text-black"
                                        : batch.status === "failed"
                                            ? "bg-rose-200 text-rose-950"
                                            : "bg-[#FFE566] text-black";
                                return (
                                    <div
                                        key={batch.id}
                                        className="p-3 rounded-xl bg-[#FAF6EE] border-2 border-black flex items-center justify-between gap-3"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-xs font-black text-black truncate">
                                                {batch.title}
                                            </p>
                                            <p className="text-[10px] font-bold text-neutral-600 uppercase tracking-wider mt-0.5">
                                                {batch.issuanceSource} · {batch.successfulCount}/{batch.totalRecipients} issued
                                            </p>
                                        </div>
                                        <span
                                            className={`shrink-0 px-2.5 py-0.5 rounded-full border-2 border-black text-[10px] font-black uppercase ${statusColor}`}
                                        >
                                            {batch.status}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default CertificateAnalyticsView;
