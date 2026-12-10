import React, { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "framer-motion";
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Download,
    RefreshCw,
    Send,
    X,
    XCircle,
    Zap,
} from "lucide-react";
import type { BatchProgressInfo, BatchProgressStage } from "../../../types/certificateStudio";

const MODAL_EASE = [0.22, 1, 0.36, 1] as const;

export interface BatchDisplayMetrics {
    status: BatchProgressInfo["status"];
    stage: BatchProgressStage;
    total: number;
    sent: number;
    failed: number;
    processed: number;
    remaining: number;
    notifiedCount: number;
    notificationsTargetCount: number;
    percentage: number;
    throughput: number;
    throughputLabel: string;
    elapsedLabel: string;
    etaLabel: string | null;
    isTerminal: boolean;
    isActive: boolean;
}

export function formatDurationCompact(ms?: number | null): string {
    if (ms === undefined || ms === null || !Number.isFinite(ms) || ms < 0) return "";
    const totalSec = Math.round(ms / 1000);
    if (totalSec < 60) return `${totalSec}s`;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function computeBatchDisplayMetrics(
    progress: BatchProgressInfo | null,
    fallbackTotal = 0
): BatchDisplayMetrics {
    const status = progress?.status ?? "queued";
    const total = Math.max(0, Math.floor(progress?.totalRecipients ?? fallbackTotal ?? 0));
    const sent = Math.max(0, Math.floor(progress?.successfulCount ?? 0));
    const failed = Math.max(0, Math.floor(progress?.failedCount ?? 0));
    const rawProcessed = Math.max(progress?.processedCount ?? 0, sent + failed);
    const processed = total > 0 ? Math.min(total, rawProcessed) : rawProcessed;
    const remaining = Math.max(0, progress?.remainingCount ?? (total - processed));
    const notifiedCount = Math.max(0, Math.floor(progress?.notifiedCount ?? 0));
    const notificationsTargetCount = Math.max(0, Math.floor(progress?.notificationsTargetCount ?? 0));

    const isTerminal =
        status === "completed" ||
        status === "partially_failed" ||
        status === "partially_completed" ||
        status === "failed" ||
        status === "cancelled";

    const stage: BatchProgressStage =
        progress?.stage ??
        (status === "completed" || status === "partially_completed"
            ? "completed"
            : status === "partially_failed"
            ? "partially_failed"
            : status === "failed"
            ? "failed"
            : status === "cancelled"
            ? "cancelled"
            : status === "processing"
            ? (total > 0 && processed >= total ? "notifying" : "issuing")
            : "queued");

    let percentage = progress?.progressPercentage;
    if (percentage === undefined || !Number.isFinite(percentage)) {
        if (total <= 0) {
            percentage = status === "completed" ? 100 : 0;
        } else if (status === "completed" || status === "partially_failed" || status === "partially_completed") {
            percentage = 100;
        } else if (status === "failed" || status === "cancelled") {
            percentage = Math.min(100, Math.round((processed / total) * 100));
        } else if (processed <= 0) {
            percentage = 0;
        } else if (processed >= total) {
            percentage = 99;
        } else {
            percentage = Math.min(99, Math.round((processed / total) * 100));
        }
    }
    percentage = Math.max(0, Math.min(100, Math.round(percentage)));

    const throughput = Math.max(0, Number(progress?.currentThroughput ?? 0) || 0);
    const throughputLabel = throughput > 0 ? throughput.toFixed(1) : "0";

    const elapsedLabel = formatDurationCompact(progress?.elapsedMs);
    const etaCompact = formatDurationCompact(progress?.estimatedRemainingMs);
    const etaLabel = !isTerminal && etaCompact ? `~${etaCompact} left` : null;

    return {
        status,
        stage,
        total,
        sent,
        failed,
        processed,
        remaining,
        notifiedCount,
        notificationsTargetCount,
        percentage,
        throughput,
        throughputLabel,
        elapsedLabel,
        etaLabel,
        isTerminal,
        isActive: !isTerminal,
    };
}

interface StatusPresentation {
    key: string;
    label: string;
    pillClass: string;
    barClass: string;
    Icon: React.ComponentType<{ className?: string }>;
}

function getStatusPresentation(metrics: BatchDisplayMetrics): StatusPresentation {
    if (metrics.status === "completed" || metrics.status === "partially_completed") {
        return {
            key: "completed",
            label: "All Certificates Sent",
            pillClass: "bg-[#a2ff86] text-black",
            barClass: "bg-[#a2ff86]",
            Icon: CheckCircle2,
        };
    }
    if (metrics.status === "partially_failed") {
        return {
            key: "partially_failed",
            label: "Completed with Failures",
            pillClass: "bg-[#FFE566] text-black",
            barClass: "bg-amber-400",
            Icon: AlertTriangle,
        };
    }
    if (metrics.status === "failed") {
        return {
            key: "failed",
            label: "Batch Failed",
            pillClass: "bg-red-200 text-red-950",
            barClass: "bg-red-400",
            Icon: XCircle,
        };
    }
    if (metrics.status === "cancelled") {
        return {
            key: "cancelled",
            label: "Batch Cancelled",
            pillClass: "bg-neutral-200 text-neutral-900",
            barClass: "bg-neutral-400",
            Icon: XCircle,
        };
    }
    if (metrics.status === "processing" && metrics.stage === "notifying") {
        return {
            key: "notifying",
            label: "Delivering Notifications",
            pillClass: "bg-[#70D6FF] text-black",
            barClass: "bg-[#70D6FF]",
            Icon: Send,
        };
    }
    if (metrics.status === "processing") {
        return {
            key: "processing",
            label: "Sending Certificates...",
            pillClass: "bg-[#FFE566] text-black",
            barClass: "bg-[#FFE566]",
            Icon: Zap,
        };
    }
    return {
        key: "queued",
        label: "Queued in Worker Pool",
        pillClass: "bg-[#FAF6EE] text-black",
        barClass: "bg-[#FFE566]",
        Icon: Clock,
    };
}

interface AnimatedCounterProps {
    value: number;
    suffix?: string;
}

const AnimatedCounter: React.FC<AnimatedCounterProps> = ({ value, suffix = "" }) => {
    const prefersReducedMotion = useReducedMotion();
    const [displayValue, setDisplayValue] = useState<number>(value);
    const prevRef = useRef<number>(value);

    useEffect(() => {
        if (prefersReducedMotion) {
            prevRef.current = value;
            setDisplayValue(value);
            return;
        }
        const from = prevRef.current;
        if (from === value) return;
        const controls = animate(from, value, {
            duration: 0.35,
            ease: MODAL_EASE,
            onUpdate: (latest) => {
                setDisplayValue(Math.round(latest));
            },
            onComplete: () => {
                prevRef.current = value;
                setDisplayValue(value);
            },
        });
        prevRef.current = value;
        return () => controls.stop();
    }, [value, prefersReducedMotion]);

    return (
        <span className="tabular-nums">
            {displayValue}
            {suffix}
        </span>
    );
};

interface ModalActionButtonProps {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    toneClass: string;
    icon?: React.ReactNode;
    reducedMotion: boolean;
}

const ModalActionButton: React.FC<ModalActionButtonProps> = ({
    label,
    onClick,
    disabled = false,
    toneClass,
    icon,
    reducedMotion,
}) => (
    <motion.button
        type="button"
        disabled={disabled}
        onClick={onClick}
        whileHover={reducedMotion || disabled ? undefined : { x: -1, y: -1, boxShadow: "3px 3px 0px #000" }}
        whileTap={reducedMotion || disabled ? undefined : { x: 1, y: 1, boxShadow: "1px 1px 0px #000" }}
        transition={{ type: "spring", stiffness: 420, damping: 26 }}
        className={`px-4 py-2 rounded-xl border-2 border-black text-xs font-bold shadow-[2px_2px_0px_#000] cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 ${toneClass}`}
    >
        {icon}
        <span>{label}</span>
    </motion.button>
);

export interface BatchIssuanceProgressModalProps {
    isOpen: boolean;
    batchProgress: BatchProgressInfo | null;
    fallbackTotal?: number;
    pollError?: string | null;
    isCancellingBatch?: boolean;
    isRetryingBatch?: boolean;
    disableEscape?: boolean;
    onClose: () => void;
    onCancelBatch: () => void;
    onRetryFailed: () => void;
    onDownloadReport: () => void;
    onViewHistory?: () => void;
}

export const BatchIssuanceProgressModal: React.FC<BatchIssuanceProgressModalProps> = ({
    isOpen,
    batchProgress,
    fallbackTotal = 0,
    pollError = null,
    isCancellingBatch = false,
    isRetryingBatch = false,
    disableEscape = false,
    onClose,
    onCancelBatch,
    onRetryFailed,
    onDownloadReport,
    onViewHistory,
}) => {
    const titleId = useId();
    const prefersReducedMotion = useReducedMotion();
    const metrics = computeBatchDisplayMetrics(batchProgress, fallbackTotal);
    const statusMeta = getStatusPresentation(metrics);
    const StatusIcon = statusMeta.Icon;

    useEffect(() => {
        if (!isOpen || disableEscape) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, disableEscape, onClose]);

    const footerMessage =
        metrics.status === "completed" || metrics.status === "partially_completed"
            ? `All ${metrics.sent} certificate${metrics.sent === 1 ? "" : "s"} issued and dispatched to recipients.`
            : metrics.status === "partially_failed"
            ? `${metrics.sent} sent, ${metrics.failed} failed. Review failures or retry missing recipients.`
            : metrics.status === "failed"
            ? "Batch stopped due to errors. Review the error log and retry."
            : metrics.status === "cancelled"
            ? `Batch cancelled. ${metrics.sent} already issued certificate${metrics.sent === 1 ? "" : "s"} remain valid.`
            : "You can safely close this modal; generation runs in the background.";

    const showRetryAction = Boolean(
        batchProgress && (batchProgress.isRecoverable || batchProgress.canRetry || batchProgress.isStalled)
    );

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    key="batch-progress-backdrop"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={titleId}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: prefersReducedMotion ? 0.05 : 0.18, ease: "easeOut" }}
                    onClick={onClose}
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overscroll-contain"
                >
                    <motion.div
                        key="batch-progress-card"
                        initial={
                            prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, scale: 0.94, y: 14 }
                        }
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={
                            prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, scale: 0.96, y: 10 }
                        }
                        transition={
                            prefersReducedMotion
                                ? { duration: 0.08 }
                                : { type: "spring", stiffness: 360, damping: 28, mass: 0.9 }
                        }
                        onClick={(e) => e.stopPropagation()}
                        className="relative w-full max-w-xl bg-white border-3 border-black rounded-3xl p-5 sm:p-6 shadow-[8px_8px_0px_#000] space-y-5 z-10 overscroll-contain max-h-[90vh] overflow-y-auto"
                    >
                        {/* Screen-reader polite status announcement */}
                        <div className="sr-only" aria-live="polite">
                            {statusMeta.label}. {metrics.sent} of {metrics.total} certificates sent. {metrics.percentage}%.
                        </div>

                        {/* Header */}
                        <div className="flex items-start justify-between gap-3 pb-3.5 border-b-2 border-black/10">
                            <div className="flex items-start gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-xl bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center shrink-0">
                                    <Zap className="w-5 h-5 text-black" />
                                </div>
                                <div className="min-w-0">
                                    <h3
                                        id={titleId}
                                        className="text-base font-black text-black leading-snug tracking-tight"
                                    >
                                        Batch Certificate Issuance
                                    </h3>
                                    <p className="text-xs text-neutral-600 mt-0.5 font-medium leading-relaxed truncate">
                                        {batchProgress?.title
                                            ? `${batchProgress.title} · Signed PDF credentials & verification links`
                                            : "Generating signed PDF credentials and delivering them to recipients."}
                                    </p>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Close monitor"
                                className="p-1.5 rounded-lg border-2 border-black bg-white hover:bg-neutral-100 shadow-[2px_2px_0px_#000] cursor-pointer shrink-0 transition-colors"
                            >
                                <X className="w-4 h-4 text-black" />
                            </button>
                        </div>

                        {/* Status Row & Live Progress Bar */}
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2.5">
                                <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-xs font-bold text-neutral-600 shrink-0">
                                        Status:
                                    </span>
                                    <AnimatePresence mode="wait" initial={false}>
                                        <motion.span
                                            key={statusMeta.key}
                                            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                                            transition={{ duration: prefersReducedMotion ? 0.01 : 0.18, ease: MODAL_EASE }}
                                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border-2 border-black text-xs font-black leading-none whitespace-nowrap shadow-[2px_2px_0px_#000] ${statusMeta.pillClass}`}
                                        >
                                            {metrics.isActive && !prefersReducedMotion ? (
                                                <motion.span
                                                    aria-hidden="true"
                                                    className="w-2 h-2 rounded-full bg-black shrink-0"
                                                    animate={{ scale: [1, 1.35, 1], opacity: [1, 0.45, 1] }}
                                                    transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
                                                />
                                            ) : (
                                                <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                                            )}
                                            <span>{statusMeta.label}</span>
                                        </motion.span>
                                    </AnimatePresence>
                                </div>

                                <div className="flex items-baseline gap-2 shrink-0 tabular-nums">
                                    <span className="text-xs font-bold text-neutral-600">
                                        <AnimatedCounter value={metrics.sent} /> of {metrics.total} sent
                                    </span>
                                    <span className="text-sm font-black font-mono text-black">
                                        <AnimatedCounter value={metrics.percentage} suffix="%" />
                                    </span>
                                </div>
                            </div>

                            {/* Neo-Brutalist Progress Track */}
                            <div
                                role="progressbar"
                                aria-label="Certificate batch issuance progress"
                                aria-valuenow={metrics.percentage}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                className="relative w-full h-4 bg-[#FAF6EE] border-2 border-black rounded-full shadow-[2px_2px_0px_#000] overflow-hidden"
                            >
                                {metrics.isActive && metrics.percentage === 0 && !prefersReducedMotion && (
                                    <motion.div
                                        aria-hidden="true"
                                        className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-[#FFE566] to-transparent"
                                        animate={{ x: ["-120%", "320%"] }}
                                        transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }}
                                    />
                                )}
                                <motion.div
                                    initial={{ width: "0%" }}
                                    animate={{ width: `${metrics.percentage}%` }}
                                    transition={
                                        prefersReducedMotion
                                            ? { duration: 0 }
                                            : { type: "spring", stiffness: 160, damping: 24 }
                                    }
                                    className={`relative h-full overflow-hidden rounded-full ${
                                        metrics.percentage > 0 && metrics.percentage < 100 ? "border-r-2 border-black" : ""
                                    } ${statusMeta.barClass}`}
                                >
                                    {metrics.isActive && metrics.percentage > 0 && !prefersReducedMotion && (
                                        <motion.div
                                            aria-hidden="true"
                                            className="absolute inset-y-0 w-24 -skew-x-12 bg-gradient-to-r from-transparent via-white/55 to-transparent"
                                            animate={{ x: ["-120%", "420%"] }}
                                            transition={{ duration: 1.6, repeat: Infinity, ease: "linear" }}
                                        />
                                    )}
                                </motion.div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 tabular-nums">
                                <span>
                                    {metrics.isActive
                                        ? `${metrics.remaining} recipient${metrics.remaining === 1 ? "" : "s"} remaining`
                                        : `${metrics.processed} of ${metrics.total} processed`}
                                </span>
                                <span>
                                    {[
                                        metrics.elapsedLabel ? `Elapsed ${metrics.elapsedLabel}` : "",
                                        metrics.etaLabel || "",
                                    ]
                                        .filter(Boolean)
                                        .join(" · ") || "Real-time worker telemetry"}
                                </span>
                            </div>
                        </div>

                        {/* Real Data Metrics Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                            {[
                                {
                                    key: "total",
                                    label: "Total",
                                    cardClass: "bg-[#FAF6EE]",
                                    labelClass: "text-neutral-500",
                                    valueClass: "text-black",
                                    subClass: "text-neutral-500",
                                    content: <AnimatedCounter value={metrics.total} />,
                                    subLabel: "Recipients",
                                    delay: 0.02,
                                },
                                {
                                    key: "sent",
                                    label: "Sent",
                                    cardClass: "bg-[#a2ff86]/35",
                                    labelClass: "text-emerald-950",
                                    valueClass: "text-emerald-950",
                                    subClass: "text-emerald-900",
                                    content: <AnimatedCounter value={metrics.sent} />,
                                    subLabel:
                                        metrics.notifiedCount > 0
                                            ? `${metrics.notifiedCount} notified`
                                            : metrics.isActive
                                            ? "Issued so far"
                                            : "Issued",
                                    delay: 0.05,
                                },
                                {
                                    key: "failed",
                                    label: "Failed",
                                    cardClass: metrics.failed > 0 ? "bg-red-100" : "bg-red-50/70",
                                    labelClass: "text-red-900",
                                    valueClass: "text-red-800",
                                    subClass: "text-red-800/80",
                                    content: <AnimatedCounter value={metrics.failed} />,
                                    subLabel: metrics.failed > 0 ? "Needs retry" : "No errors",
                                    delay: 0.08,
                                },
                                {
                                    key: "speed",
                                    label: "Speed",
                                    cardClass: "bg-white",
                                    labelClass: "text-neutral-500",
                                    valueClass: "text-black tabular-nums",
                                    subClass: "text-neutral-500",
                                    content: (
                                        <>
                                            {metrics.throughputLabel} <span className="text-[10px] font-bold">c/s</span>
                                        </>
                                    ),
                                    subLabel:
                                        metrics.etaLabel || (metrics.elapsedLabel ? `In ${metrics.elapsedLabel}` : "Throughput"),
                                    delay: 0.11,
                                },
                            ].map((card) => (
                                <motion.div
                                    key={card.key}
                                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.2, delay: card.delay, ease: MODAL_EASE }}
                                    className={`p-3 border-2 border-black rounded-xl shadow-[2px_2px_0px_#000] ${card.cardClass}`}
                                >
                                    <div className={`text-[10px] font-black uppercase tracking-wide ${card.labelClass}`}>
                                        {card.label}
                                    </div>
                                    <div className={`text-lg font-black mt-0.5 ${card.valueClass}`}>
                                        {card.content}
                                    </div>
                                    <div className={`text-[10px] font-semibold ${card.subClass}`}>{card.subLabel}</div>
                                </motion.div>
                            ))}
                        </div>

                        {/* Connection / Stall Warning */}
                        {(pollError || batchProgress?.isStalled) && (
                            <div className="p-3 rounded-xl border-2 border-black bg-amber-50 flex items-center justify-between gap-3 text-xs">
                                <div className="flex items-center gap-2 text-amber-950 font-semibold">
                                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                                    <span>
                                        {batchProgress?.isStalled
                                            ? "Worker checkpoint paused. Click Retry Failed to resume remaining recipients."
                                            : pollError}
                                    </span>
                                </div>
                            </div>
                        )}

                        {/* Error Log Drawer (if failed items exist) */}
                        {batchProgress && (batchProgress.failedCount > 0 || batchProgress.errorLog.length > 0) && (
                            <div className="p-3 bg-red-50 rounded-xl border-2 border-black space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-black text-red-950">
                                    <span className="flex items-center gap-1.5">
                                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                                        <span>Issuance Failures ({batchProgress.errorLog.length})</span>
                                    </span>
                                    {showRetryAction && (
                                        <button
                                            type="button"
                                            disabled={isRetryingBatch}
                                            onClick={onRetryFailed}
                                            className="px-3 py-1 bg-[#FFE566] text-black border-2 border-black rounded-lg text-xs font-bold shadow-[2px_2px_0px_#000] hover:bg-[#ebd04e] cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                                        >
                                            <RefreshCw className={`w-3.5 h-3.5 ${isRetryingBatch ? "animate-spin" : ""}`} />
                                            <span>{isRetryingBatch ? "Retrying..." : "Retry Failed"}</span>
                                        </button>
                                    )}
                                </div>
                                <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] font-mono text-red-900 divide-y divide-red-200">
                                    {batchProgress.errorLog.map((err, i) => (
                                        <div key={i} className="pt-1 flex items-start justify-between gap-2">
                                            <span>
                                                {err.recipientName || err.email || "Unknown"}: {err.error}
                                            </span>
                                            <span className="text-[9px] text-neutral-500 shrink-0">
                                                {new Date(err.timestamp).toLocaleTimeString()}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Regular Modal Footer */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3.5 border-t-2 border-black/10">
                            <p className="text-xs font-normal text-neutral-600 leading-snug">
                                {footerMessage}
                            </p>

                            <div className="flex items-center justify-end gap-2.5 flex-wrap shrink-0">
                                {metrics.isActive && (
                                    <ModalActionButton
                                        label={isCancellingBatch ? "Cancelling..." : "Cancel Batch"}
                                        onClick={onCancelBatch}
                                        disabled={isCancellingBatch}
                                        toneClass="bg-red-100 hover:bg-red-200 text-red-950"
                                        icon={<XCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />}
                                        reducedMotion={Boolean(prefersReducedMotion)}
                                    />
                                )}

                                {metrics.isTerminal && (
                                    <ModalActionButton
                                        label="Report (CSV)"
                                        onClick={onDownloadReport}
                                        toneClass="bg-[#a2ff86] hover:bg-[#8ee875] text-black"
                                        icon={<Download className="w-3.5 h-3.5 text-black shrink-0" />}
                                        reducedMotion={Boolean(prefersReducedMotion)}
                                    />
                                )}

                                {showRetryAction && (
                                    <ModalActionButton
                                        label={isRetryingBatch ? "Retrying..." : "Retry Failed"}
                                        onClick={onRetryFailed}
                                        disabled={isRetryingBatch}
                                        toneClass="bg-[#FFE566] hover:bg-[#ebd04e] text-black"
                                        icon={<RefreshCw className={`w-3.5 h-3.5 text-black shrink-0 ${isRetryingBatch ? "animate-spin" : ""}`} />}
                                        reducedMotion={Boolean(prefersReducedMotion)}
                                    />
                                )}

                                {metrics.isTerminal && onViewHistory && (
                                    <ModalActionButton
                                        label="View History"
                                        onClick={onViewHistory}
                                        toneClass="bg-[#FFE566] hover:bg-[#ebd04e] text-black"
                                        reducedMotion={Boolean(prefersReducedMotion)}
                                    />
                                )}

                                <ModalActionButton
                                    label="Close Monitor"
                                    onClick={onClose}
                                    toneClass="bg-white hover:bg-neutral-100 text-black"
                                    reducedMotion={Boolean(prefersReducedMotion)}
                                />
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
