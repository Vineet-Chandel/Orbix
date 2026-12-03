import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import DOMPurify from "dompurify";
import { ShieldAlert, Lock, RefreshCw } from "lucide-react";

export function BusinessStatusBadge({ status }: { status: string }) {
    const s = String(status || "").toLowerCase();
    let cls = "ob-badge ob-badge-muted";
    if (
        ["captured", "settled", "resolved", "completed", "published", "succeeded", "reconciled", "granted", "approved", "active", "operational"].includes(s)
    ) {
        cls = "ob-badge ob-badge-ok";
    } else if (
        ["open", "waiting_on_user", "waiting_internal", "scheduled", "publishing", "partially_delivered", "requested", "under_review", "pending_provider_confirmation", "paused", "in_progress", "investigating", "queued", "running"].includes(s)
    ) {
        cls = "ob-badge ob-badge-warn";
    } else if (
        ["failed", "rejected", "escalated", "reopened", "critical", "urgent", "breached", "disputed", "requires_investigation", "canceled"].includes(s)
    ) {
        cls = "ob-badge ob-badge-bad";
    } else if (["refunded", "partially_refunded", "archived", "expired"].includes(s)) {
        cls = "ob-badge ob-badge-accent";
    }
    return <span className={cls}>{status.replace(/_/g, " ")}</span>;
}

export function BusinessPageHeader({
    title,
    subtitle,
    demoDataPresent,
    onRefresh,
    actions,
}: {
    title: string;
    subtitle: string;
    demoDataPresent?: boolean;
    onRefresh?: () => void;
    actions?: ReactNode;
}) {
    return (
        <header className="pm-page-heading pm-section-heading">
            <div>
                <div className="flex flex-wrap items-center gap-2.5">
                    <h1>{title}</h1>
                    {demoDataPresent && (
                        <span className="ob-demo-pill" title="Contains clearly labeled [Demo] operational fixtures">
                            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                            Demo data included
                        </span>
                    )}
                </div>
                <p>{subtitle}</p>
            </div>
            <div className="pm-actions">
                {onRefresh && (
                    <button type="button" className="pm-button" onClick={onRefresh}>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Refresh
                    </button>
                )}
                {actions}
            </div>
        </header>
    );
}

/**
 * Native accessible <dialog> for administrator step-up password + TOTP MFA confirmation.
 */
export function AdminMfaConfirmDialog({
    open,
    title,
    description,
    confirmLabel,
    busy,
    error,
    onClose,
    onSubmit,
}: {
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    busy: boolean;
    error: string | null;
    onClose: () => void;
    onSubmit: (password: string, code: string) => void;
}) {
    const dialogRef = useRef<HTMLDialogElement | null>(null);
    const [password, setPassword] = useState("");
    const [code, setCode] = useState("");

    useEffect(() => {
        const el = dialogRef.current;
        if (!el) return;
        if (open && !el.open) {
            el.showModal();
        } else if (!open && el.open) {
            el.close();
        }
    }, [open]);

    return (
        <dialog
            ref={dialogRef}
            className="ob-dialog"
            onClose={onClose}
            onClick={(e) => {
                if (e.target === dialogRef.current) onClose();
            }}
        >
            <form
                method="dialog"
                className="pm-stack"
                onSubmit={(e) => {
                    e.preventDefault();
                    onSubmit(password, code);
                }}
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <Lock className="h-4 w-4 text-amber-500" aria-hidden="true" />
                        <h2 className="text-base font-semibold">{title}</h2>
                    </div>
                    <button type="button" className="pm-button" onClick={onClose} aria-label="Close confirmation dialog">
                        Close
                    </button>
                </div>
                <p className="text-xs opacity-80">{description}</p>
                <label className="ob-field">
                    <span>Administrator password</span>
                    <input
                        type="password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter admin password"
                    />
                </label>
                <label className="ob-field">
                    <span>6-digit authenticator code (TOTP)</span>
                    <input
                        type="text"
                        required
                        pattern="[0-9]{6}"
                        maxLength={6}
                        inputMode="numeric"
                        value={code}
                        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="123456"
                    />
                </label>
                {error && (
                    <div className="ob-note-internal text-xs text-rose-500" role="alert">
                        {error}
                    </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                    <button type="button" className="pm-button" onClick={onClose} disabled={busy}>
                        Cancel
                    </button>
                    <button type="submit" className="pm-button ob-btn-primary" disabled={busy || !password || code.length !== 6}>
                        {busy ? "Verifying…" : confirmLabel}
                    </button>
                </div>
            </form>
        </dialog>
    );
}

/**
 * Sanitized HTML renderer following strict DOMPurify defense-in-depth flags.
 */
export function SafeOfficialHtml({ html, className = "" }: { html: string; className?: string }) {
    const clean = useMemo(() => {
        if (typeof window === "undefined") return html;
        return DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ["p", "h3", "h4", "strong", "em", "code", "ul", "ol", "li", "a", "br", "div"],
            ALLOWED_ATTR: ["href", "target", "rel"],
            ALLOW_ARIA_ATTR: false,
            ALLOW_DATA_ATTR: false,
            KEEP_CONTENT: false,
        });
    }, [html]);

    return (
        <div
            className={`prose prose-sm max-w-none [&_a]:underline [&_a]:font-medium [&_ul]:list-disc [&_ul]:pl-5 ${className}`}
            dangerouslySetInnerHTML={{ __html: clean }}
        />
    );
}
