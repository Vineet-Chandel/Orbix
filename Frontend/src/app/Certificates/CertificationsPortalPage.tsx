import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
    AlertTriangle,
    ArrowRight,
    Award,
    Building2,
    Calendar,
    Check,
    CheckCircle2,
    Clock,
    Copy,
    Download,
    ExternalLink,
    FileCheck,
    Hash,
    QrCode,
    RefreshCw,
    Search,
    Share2,
    ShieldCheck,
    Users,
    X,
    XCircle,
} from "lucide-react";
import {
    downloadPublicCertificatePdf,
    fetchPublicCertification,
    getPublicCertificationAssetUrl,
    type PublicCertificationLookupResult,
    type PublicCertificationRecord,
    type PublicCertificationStatus,
    validateCertificateInput,
} from "../../api/publicCertificationApi";
import { useToast } from "../../context/ToastContext";
import NavBar from "../../LandingPages/NavBar/Landing";

function formatReadableDate(iso: string | null | undefined): string {
    if (!iso) return "—";
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return String(iso);
    return parsed.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "long",
        year: "numeric",
    });
}

function StatusBadge({ status }: { status: PublicCertificationStatus }) {
    if (status === "valid") {
        return (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/30 bg-emerald-500/15 px-3 py-1 text-[11px] font-black tracking-wide text-emerald-900">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                VERIFIED — AUTHENTIC CERTIFICATE
            </span>
        );
    }
    if (status === "revoked") {
        return (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-700/40 bg-red-500/15 px-3 py-1 text-[11px] font-black tracking-wide text-red-900">
                <XCircle className="h-3.5 w-3.5 text-red-700" />
                REVOKED — THIS CERTIFICATE IS NO LONGER VALID
            </span>
        );
    }
    if (status === "expired") {
        return (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-700/40 bg-amber-400/25 px-3 py-1 text-[11px] font-black tracking-wide text-amber-950">
                <Clock className="h-3.5 w-3.5 text-amber-800" />
                EXPIRED — THIS CERTIFICATE IS NO LONGER WITHIN ITS VALIDITY PERIOD
            </span>
        );
    }
    return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-700/40 bg-amber-400/25 px-3 py-1 text-[11px] font-black tracking-wide text-amber-950">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-800" />
            SUPERSEDED — REPLACED BY NEWER VERSION
        </span>
    );
}

const CertificationsPortalPage: React.FC = () => {
    const { verificationId } = useParams<{ verificationId?: string }>();
    const navigate = useNavigate();
    const toast = useToast();

    const activeRouteId = verificationId ? decodeURIComponent(verificationId).trim() : "";

    const [syncedRouteId, setSyncedRouteId] = useState(activeRouteId);
    const [lookupInput, setLookupInput] = useState(activeRouteId);
    const [inputError, setInputError] = useState<string | null>(null);
    const [loading, setLoading] = useState(Boolean(activeRouteId));
    const [lookupResult, setLookupResult] = useState<PublicCertificationLookupResult | null>(null);
    const [retryNonce, setRetryNonce] = useState(0);
    const [copiedField, setCopiedField] = useState<"id" | "link" | "hash" | null>(null);
    const [downloading, setDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState<string | null>(null);
    const [previewError, setPreviewError] = useState(false);

    const inputRef = useRef<HTMLInputElement>(null);

    if (syncedRouteId !== activeRouteId) {
        setSyncedRouteId(activeRouteId);
        setLookupInput(activeRouteId);
        setInputError(null);
        setDownloadError(null);
        setPreviewError(false);
        setLoading(Boolean(activeRouteId));
        setLookupResult(null);
    }

    useEffect(() => {
        if (!activeRouteId) {
            return;
        }

        const controller = new AbortController();

        fetchPublicCertification(activeRouteId, controller.signal)
            .then((res) => {
                if (!controller.signal.aborted) {
                    setLookupResult(res);
                }
            })
            .catch((err) => {
                if (err?.name !== "AbortError" && !controller.signal.aborted) {
                    setLookupResult({
                        kind: "network_error",
                        message: "Unable to verify this certificate right now. Please try again.",
                    });
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });

        return () => controller.abort();
    }, [activeRouteId, retryNonce]);

    const handleVerifySubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const validated = validateCertificateInput(lookupInput);
        if (!validated.valid) {
            setInputError(validated.reason || "Please enter a valid Certificate ID.");
            return;
        }
        setInputError(null);

        if (validated.value === activeRouteId) {
            setDownloadError(null);
            setPreviewError(false);
            setLoading(true);
            setLookupResult(null);
            setRetryNonce((n) => n + 1);
            return;
        }

        navigate(`/certifications/verify/${encodeURIComponent(validated.value)}`);
    };

    const handleCopy = useCallback(
        (field: "id" | "link" | "hash", value: string, label: string) => {
            if (!value) return;
            navigator.clipboard?.writeText(value);
            setCopiedField(field);
            toast.success(`${label} copied to clipboard`);
            setTimeout(() => {
                setCopiedField((cur) => (cur === field ? null : cur));
            }, 2200);
        },
        [toast]
    );

    const handleDownload = async (cert: PublicCertificationRecord) => {
        if (!cert.downloadAvailable || !cert.downloadPath || downloading) return;
        setDownloading(true);
        setDownloadError(null);
        const result = await downloadPublicCertificatePdf(cert.downloadPath, cert.credentialCode);
        setDownloading(false);
        if (!result.ok) {
            setDownloadError(result.error || "Unable to download certificate PDF.");
        }
    };

    const cert = lookupResult?.kind === "found" ? lookupResult.certificate : null;
    const shareUrl =
        cert && typeof window !== "undefined"
            ? `${window.location.origin}/certifications/verify/${encodeURIComponent(cert.verificationId)}`
            : "";

    return (
        <div className="bg-[#FAF6EE] text-slate-900 selection:bg-[#FFE44D] selection:text-black relative overflow-x-clip font-sans min-h-screen flex flex-col">
            {/* Landing Page canvas dot grid background */}
            <div className="fixed inset-0 bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:20px_20px] pointer-events-none z-0 opacity-70" />

            <NavBar />

            <main className="relative z-10 flex w-full flex-1 flex-col gap-6 px-4 pt-24 pb-12 sm:px-6 sm:pt-28 sm:pb-16 lg:px-8">
                {/* Manual Certificate Lookup Form */}
                <section
                    aria-label="Certificate Verification Lookup"
                    className="rounded-2xl border-2 border-black bg-white p-5 sm:p-7 shadow-[4px_4px_0px_#000]"
                >
                    <div className="mb-4 flex flex-col gap-1.5">
                        <span className="text-[11px] font-black uppercase tracking-[0.14em] text-neutral-500">
                            Orbix Official Certificate Lookup
                        </span>
                        <h1 className="text-xl font-black tracking-tight text-black sm:text-2xl">
                            Verify an Orbix Certificate
                        </h1>
                        <p className="text-sm font-medium text-neutral-600">
                            Enter a Certificate ID, Credential Code, or paste a verification URL from a certificate QR code.
                        </p>
                    </div>

                    <form onSubmit={handleVerifySubmit} noValidate className="flex flex-col gap-3 sm:flex-row">
                        <div className="relative flex-1">
                            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
                            <input
                                ref={inputRef}
                                type="text"
                                value={lookupInput}
                                onChange={(e) => {
                                    setLookupInput(e.target.value);
                                    if (inputError) setInputError(null);
                                }}
                                placeholder="e.g. ORB-AWSSBG-2026-A1B2C3 or verification ID"
                                aria-label="Certificate ID or verification code"
                                aria-invalid={Boolean(inputError)}
                                autoComplete="off"
                                spellCheck={false}
                                className="h-11 w-full rounded-xl border-2 border-black bg-[#FAF6EE] pl-10 pr-10 font-mono text-sm font-bold text-black placeholder:font-sans placeholder:font-medium placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFE44D]"
                            />
                            {lookupInput && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setLookupInput("");
                                        setInputError(null);
                                        inputRef.current?.focus();
                                    }}
                                    aria-label="Clear certificate ID"
                                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-neutral-500 hover:bg-neutral-200 hover:text-black"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>
                        <button
                            type="submit"
                            disabled={loading}
                            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border-2 border-black bg-[#FFE44D] px-5 text-sm font-black text-black shadow-[2px_2px_0px_#000] transition-all hover:-translate-y-0.5 hover:bg-[#FFD91A] disabled:opacity-60"
                        >
                            <span>{loading ? "Verifying..." : "Verify Certificate"}</span>
                            <ArrowRight className="h-4 w-4" />
                        </button>
                    </form>

                    {inputError && (
                        <p role="alert" className="mt-2.5 text-xs font-bold text-red-700">
                            {inputError}
                        </p>
                    )}
                </section>

                {/* Landing Explainer when visiting /certifications without an ID */}
                {!activeRouteId && !loading && (
                    <section className="grid gap-4 sm:grid-cols-3">
                        <div className="rounded-xl border-2 border-black bg-white p-4">
                            <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg border border-black bg-[#FAF6EE]">
                                <QrCode className="h-4 w-4 text-black" />
                            </div>
                            <h2 className="text-sm font-black text-black">1. Scan or Paste ID</h2>
                            <p className="mt-1 text-xs font-medium leading-relaxed text-neutral-600">
                                Scan the QR code printed on any Orbix certificate or enter its Credential ID above.
                            </p>
                        </div>
                        <div className="rounded-xl border-2 border-black bg-white p-4">
                            <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg border border-black bg-[#FAF6EE]">
                                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                            </div>
                            <h2 className="text-sm font-black text-black">2. Live Registry Check</h2>
                            <p className="mt-1 text-xs font-medium leading-relaxed text-neutral-600">
                                Verified directly against Orbix issuance records for active, revoked, expired, or reissued states.
                            </p>
                        </div>
                        <div className="rounded-xl border-2 border-black bg-white p-4">
                            <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg border border-black bg-[#FAF6EE]">
                                <Download className="h-4 w-4 text-black" />
                            </div>
                            <h2 className="text-sm font-black text-black">3. Inspect & Download</h2>
                            <p className="mt-1 text-xs font-medium leading-relaxed text-neutral-600">
                                Inspect official recipient details, issuing organization, and download the original signed PDF.
                            </p>
                        </div>
                    </section>
                )}

                {/* Loading State */}
                {activeRouteId && loading && (
                    <section
                        aria-busy="true"
                        aria-label="Verifying certificate"
                        className="rounded-2xl border-2 border-black bg-white p-8 shadow-[4px_4px_0px_#000]"
                    >
                        <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
                            <RefreshCw className="h-7 w-7 animate-spin text-black" />
                            <p className="text-base font-black text-black">
                                Checking official Orbix issuance records…
                            </p>
                            <p className="font-mono text-xs font-semibold text-neutral-500 break-all">
                                {activeRouteId}
                            </p>
                        </div>
                    </section>
                )}

                {/* Not Found / Invalid Input / Rate Limited / Network Error States */}
                {!loading && lookupResult && lookupResult.kind !== "found" && (
                    <section
                        role="status"
                        className="rounded-2xl border-2 border-black bg-white p-6 sm:p-8 shadow-[4px_4px_0px_#000]"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
                            <span className="font-mono text-xs font-bold tracking-[0.12em] text-neutral-600">
                                ORBIX · CREDENTIAL VERIFICATION
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-700/35 bg-red-500/10 px-3 py-1 text-[11px] font-black tracking-wide text-red-900">
                                <XCircle className="h-3.5 w-3.5 text-red-700" />
                                {lookupResult.kind === "not_found"
                                    ? "CERTIFICATE NOT FOUND"
                                    : lookupResult.kind === "rate_limited"
                                    ? "RATE LIMIT EXCEEDED"
                                    : lookupResult.kind === "invalid_input"
                                    ? "INVALID IDENTIFIER"
                                    : "VERIFICATION UNAVAILABLE"}
                            </span>
                        </div>

                        <div className="py-5">
                            <h2 className="text-lg font-black text-black">
                                {lookupResult.kind === "not_found"
                                    ? "No matching certificate record found"
                                    : lookupResult.kind === "rate_limited"
                                    ? "Verification temporarily throttled"
                                    : lookupResult.kind === "invalid_input"
                                    ? "Malformed certificate identifier"
                                    : "Could not complete verification"}
                            </h2>
                            <p className="mt-1.5 text-sm font-medium text-neutral-700">
                                {lookupResult.message}
                            </p>
                            {activeRouteId && (
                                <p className="mt-3 inline-block rounded-lg border border-neutral-300 bg-[#FAF6EE] px-3 py-1.5 font-mono text-xs font-bold text-neutral-700 break-all">
                                    Checked ID: {activeRouteId}
                                </p>
                            )}
                        </div>

                        {(lookupResult.kind === "network_error" || lookupResult.kind === "rate_limited") && (
                            <div className="flex flex-wrap items-center gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setDownloadError(null);
                                        setPreviewError(false);
                                        setLoading(true);
                                        setLookupResult(null);
                                        setRetryNonce((n) => n + 1);
                                    }}
                                    className="inline-flex items-center gap-2 rounded-xl border-2 border-black bg-[#FFE44D] px-4 py-2 text-xs font-black text-black shadow-[2px_2px_0px_#000]"
                                >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    Retry Verification
                                </button>
                            </div>
                        )}
                    </section>
                )}

                {/* Official Credential Verification Card */}
                {!loading && cert && (
                    <article
                        aria-label="Official Certificate Record"
                        className="rounded-2xl border-2 border-black bg-white p-5 sm:p-8 shadow-[5px_5px_0px_#000]"
                    >
                        {/* Header Strip matching reference layout */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-5">
                            <span className="font-mono text-xs font-bold tracking-[0.12em] text-neutral-600">
                                ORBIX · CREDENTIAL VERIFICATION
                            </span>
                            <StatusBadge status={cert.status} />
                        </div>

                        {/* Status Alerts for Revoked / Superseded / Expired */}
                        {cert.status === "revoked" && (
                            <div
                                role="alert"
                                className="mt-5 rounded-xl border-2 border-red-800 bg-red-50 p-4 text-sm text-red-950"
                            >
                                <p className="font-black">Official Revocation Notice</p>
                                <p className="mt-1 font-medium">
                                    {cert.revocationReason || "This credential was revoked by its issuing organization."}
                                </p>
                                {cert.revokedAt && (
                                    <p className="mt-1 text-xs font-bold text-red-800">
                                        Revoked on {formatReadableDate(cert.revokedAt)}
                                    </p>
                                )}
                            </div>
                        )}

                        {cert.status === "expired" && (
                            <div
                                role="status"
                                className="mt-5 rounded-xl border-2 border-amber-700 bg-amber-50 p-4 text-sm text-amber-950"
                            >
                                <p className="font-black">Validity Expired</p>
                                <p className="mt-1 font-medium">
                                    This credential expired on {formatReadableDate(cert.expiryDate)} and is shown for historical provenance only.
                                </p>
                            </div>
                        )}

                        {cert.status === "superseded" && cert.supersededBy && (
                            <div
                                role="status"
                                className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-amber-700 bg-amber-50 p-4 text-sm text-amber-950"
                            >
                                <div>
                                    <p className="font-black">Newer Version Available</p>
                                    <p className="mt-0.5 font-medium">
                                        This version was superseded by {cert.supersededBy.credentialCode} (v{cert.supersededBy.version}).
                                    </p>
                                </div>
                                <Link
                                    to={`/certifications/verify/${encodeURIComponent(cert.supersededBy.verificationId)}`}
                                    className="inline-flex items-center gap-1.5 rounded-lg border-2 border-black bg-[#FFE44D] px-3 py-1.5 text-xs font-black text-black"
                                >
                                    <span>View Latest Certificate</span>
                                    <ExternalLink className="h-3.5 w-3.5" />
                                </Link>
                            </div>
                        )}

                        {/* Responsive Content Split: certificate preview + download first on mobile, textual details left / certificate right on laptop */}
                        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-8">
                            {/* Textual Credential Details — Left on laptop, after certificate preview on mobile */}
                            <div className="order-2 min-w-0 lg:order-1 lg:col-span-6">
                                {/* Certificate Identity */}
                                <div className="border-b border-neutral-200 pb-5">
                                    <div className="mb-2 flex flex-wrap items-center gap-2">
                                        <span className="inline-flex items-center gap-1 rounded-md border border-black/20 bg-[#FAF6EE] px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-neutral-800">
                                            <Award className="h-3 w-3" />
                                            {cert.certificateType}
                                        </span>
                                        {cert.version > 1 && (
                                            <span className="inline-flex items-center rounded-md border border-black/20 bg-[#FFE44D]/50 px-2 py-0.5 font-mono text-[11px] font-bold text-black">
                                                v{cert.version}
                                            </span>
                                        )}
                                    </div>
                                    <h2 className="text-2xl font-black tracking-tight text-black sm:text-3xl">
                                        {cert.title}
                                    </h2>
                                    <p className="mt-1.5 text-sm font-medium text-neutral-600">
                                        {lookupResult?.kind === "found" ? lookupResult.message : ""}
                                    </p>
                                    {cert.description && (
                                        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-neutral-700">
                                            {cert.description}
                                        </p>
                                    )}
                                </div>

                                {/* Core Credential Fields */}
                                <div className="mt-5 space-y-5">
                                    <div>
                                        <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                                            Awarded To
                                        </div>
                                        <div className="mt-1 flex flex-wrap items-center gap-2 text-lg font-black text-black">
                                            <span>{cert.recipient.displayName}</span>
                                            {cert.recipient.isTeam && (
                                                <span className="inline-flex items-center gap-1 rounded-full border border-black bg-[#FAF6EE] px-2.5 py-0.5 text-[11px] font-extrabold">
                                                    <Users className="h-3 w-3" />
                                                    Team Award
                                                </span>
                                            )}
                                        </div>
                                        {cert.recipient.isTeam && cert.recipient.teamMembers && cert.recipient.teamMembers.length > 0 && (
                                            <div className="mt-2 flex flex-wrap gap-1.5">
                                                {cert.recipient.teamMembers.map((member, idx) => (
                                                    <span
                                                        key={`${member.name}-${idx}`}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 bg-[#FAF6EE] px-2.5 py-1 text-xs font-bold text-neutral-800"
                                                    >
                                                        <span>{member.name}</span>
                                                        {(member.customPosition || member.role) && (
                                                            <span className="text-neutral-500">
                                                                · {member.customPosition || member.role}
                                                            </span>
                                                        )}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div>
                                        <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                                            Issued By
                                        </div>
                                        <div className="mt-1.5 flex items-center gap-3">
                                            {cert.issuer.logoUrl ? (
                                                <img
                                                    src={cert.issuer.logoUrl}
                                                    alt={cert.issuer.name}
                                                    className="h-9 w-9 shrink-0 rounded-lg border border-black bg-white object-cover"
                                                />
                                            ) : (
                                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-black bg-[#FAF6EE]">
                                                    <Building2 className="h-4 w-4 text-neutral-700" />
                                                </span>
                                            )}
                                            <div className="min-w-0">
                                                <Link
                                                    to={`/clubs/${encodeURIComponent(cert.issuer.slug)}`}
                                                    className="text-base font-black text-black hover:underline"
                                                >
                                                    {cert.issuer.name}
                                                </Link>
                                                <div className="text-xs font-semibold text-neutral-600">
                                                    {cert.issuer.collegeName}
                                                    {cert.issuer.signerName ? ` · Signed by ${cert.issuer.signerName}` : ""}
                                                    {cert.issuer.signerRole ? ` (${cert.issuer.signerRole})` : ""}
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
                                        <div>
                                            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                                                <Calendar className="h-3 w-3" />
                                                Issue Date
                                            </div>
                                            <div className="mt-1 text-base font-black text-black">
                                                {formatReadableDate(cert.issueDate)}
                                            </div>
                                        </div>

                                        {cert.expiryDate && (
                                            <div>
                                                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                                                    <Clock className="h-3 w-3" />
                                                    Expiry Date
                                                </div>
                                                <div className="mt-1 text-base font-black text-black">
                                                    {formatReadableDate(cert.expiryDate)}
                                                </div>
                                            </div>
                                        )}

                                        <div>
                                            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                                                <Hash className="h-3 w-3" />
                                                Credential ID
                                            </div>
                                            <div className="mt-1 flex items-center gap-2">
                                                <span className="font-mono text-sm font-black text-black break-all">
                                                    {cert.credentialCode}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopy("id", cert.credentialCode, "Credential ID")}
                                                    aria-label="Copy Credential ID"
                                                    className="shrink-0 rounded-md border border-neutral-300 p-1 text-neutral-600 hover:border-black hover:text-black"
                                                >
                                                    {copiedField === "id" ? (
                                                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                                                    ) : (
                                                        <Copy className="h-3.5 w-3.5" />
                                                    )}
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    {cert.event && (
                                        <div className="rounded-xl border border-neutral-200 bg-[#FAF6EE] px-4 py-3 text-xs">
                                            <span className="font-bold uppercase tracking-wider text-neutral-500">
                                                Associated Event:{" "}
                                            </span>
                                            <span className="font-black text-black">{cert.event.title}</span>
                                            {cert.event.date && (
                                                <span className="font-semibold text-neutral-600">
                                                    {" "}
                                                    · {formatReadableDate(cert.event.date)}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {/* Cryptographic Seal Row */}
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-[#FAF6EE] px-4 py-3 text-xs text-neutral-700">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
                                            <span className="font-bold text-black">
                                                {cert.signingMetadata.infrastructure}
                                            </span>
                                            {cert.sha256Hash && (
                                                <span className="font-mono text-[11px] text-neutral-600">
                                                    SHA-256: {cert.sha256Hash.slice(0, 12)}…{cert.sha256Hash.slice(-8)}
                                                </span>
                                            )}
                                        </div>
                                        {cert.sha256Hash && (
                                            <button
                                                type="button"
                                                onClick={() => handleCopy("hash", cert.sha256Hash!, "SHA-256 Fingerprint")}
                                                className="font-bold text-black underline underline-offset-2 hover:text-neutral-700"
                                            >
                                                {copiedField === "hash" ? "Fingerprint Copied" : "Copy SHA-256"}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Original Certificate Preview & Download Panel — First on mobile, Right on laptop */}
                            <div className="order-1 rounded-xl border-2 border-black bg-[#FAF6EE] p-4 sm:p-5 lg:sticky lg:top-24 lg:order-2 lg:col-span-6">
                                <div className="flex flex-col items-center text-center">
                                    <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl border-2 border-black bg-white">
                                        <FileCheck className="h-5 w-5 text-black" />
                                    </div>
                                    <h3 className="text-base font-black text-black">Original Certificate</h3>
                                    <p className="text-xs font-semibold text-neutral-600">
                                        Official issued document · {cert.issuer.name}
                                    </p>

                                    {cert.previewAvailable && cert.previewPath && !previewError && (
                                        <div className="mt-4 w-full overflow-hidden rounded-xl border-2 border-black bg-white shadow-[3px_3px_0px_#000]">
                                            <img
                                                src={getPublicCertificationAssetUrl(cert.previewPath)}
                                                alt={`${cert.title} certificate preview`}
                                                onError={() => setPreviewError(true)}
                                                className="h-auto max-h-[520px] w-full bg-white object-contain"
                                            />
                                        </div>
                                    )}

                                    <div className="mt-4 flex w-full flex-wrap items-center justify-center gap-3">
                                        {cert.downloadAvailable && cert.downloadPath ? (
                                            <button
                                                type="button"
                                                disabled={downloading}
                                                onClick={() => handleDownload(cert)}
                                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 border-black bg-[#FFE44D] px-5 py-2.5 text-sm font-black text-black shadow-[3px_3px_0px_#000] transition-all hover:-translate-y-0.5 hover:bg-[#FFD91A] disabled:opacity-60 sm:w-auto"
                                            >
                                                <Download className="h-4 w-4" />
                                                <span>{downloading ? "Preparing PDF..." : "Download Certificate (PDF)"}</span>
                                            </button>
                                        ) : (
                                            <span className="inline-flex items-center gap-2 rounded-xl border-2 border-neutral-300 bg-neutral-100 px-4 py-2 text-xs font-bold text-neutral-600">
                                                <XCircle className="h-4 w-4 text-red-600" />
                                                {cert.status === "revoked"
                                                    ? "Download disabled — certificate revoked"
                                                    : cert.status === "superseded"
                                                    ? "Download superseded — open latest version"
                                                    : "Download unavailable for expired certificate"}
                                            </span>
                                        )}
                                    </div>

                                    {downloadError && (
                                        <p role="alert" className="mt-2.5 text-xs font-bold text-red-700">
                                            {downloadError}
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Utility Actions */}
                        <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-neutral-200 pt-5">
                            <button
                                type="button"
                                onClick={() => handleCopy("link", shareUrl, "Verification link")}
                                className="inline-flex items-center gap-1.5 rounded-xl border-2 border-black bg-white px-3.5 py-2 text-xs font-extrabold text-black hover:bg-[#FAF6EE]"
                            >
                                {copiedField === "link" ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                                ) : (
                                    <Share2 className="h-3.5 w-3.5" />
                                )}
                                <span>{copiedField === "link" ? "Link Copied" : "Share Verification Link"}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleCopy("id", cert.credentialCode, "Credential ID")}
                                className="inline-flex items-center gap-1.5 rounded-xl border-2 border-black bg-white px-3.5 py-2 text-xs font-extrabold text-black hover:bg-[#FAF6EE]"
                            >
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy ID</span>
                            </button>
                        </div>
                    </article>
                )}
            </main>
        </div>
    );
};

export default CertificationsPortalPage;
