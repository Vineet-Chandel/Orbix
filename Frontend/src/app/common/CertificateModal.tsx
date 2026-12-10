import React, { useEffect, useId, useState } from "react";
import { motion, MotionConfig } from "framer-motion";
import {
    Award,
    Check,
    Download,
    ExternalLink,
    FileCheck,
    RefreshCw,
    Share2,
    X,
} from "lucide-react";
import type { CertificateItem } from "../../api/clubCertificatesApi";
import {
    downloadPublicCertificatePdf,
    getPublicCertificationAssetUrl,
} from "../../api/publicCertificationApi";
import { CopyCodeButton } from "../../components/CopyCodeButton";
import { OrbixLoader } from "../../components/ui/loader";
import { useToast } from "../../context/ToastContext";

interface CertificateModalProps {
    certificate: CertificateItem | null;
    isOpen: boolean;
    onClose: () => void;
}

export function resolveCertificateVerificationIdentifier(certificate: Pick<CertificateItem, "credentialCode" | "publicVerificationId">): string {
    return String(certificate.publicVerificationId || certificate.credentialCode || "").trim();
}

export function buildCertificateSharePath(certificate: Pick<CertificateItem, "credentialCode" | "publicVerificationId">): string {
    const identifier = resolveCertificateVerificationIdentifier(certificate);
    return `/certifications/verify/${encodeURIComponent(identifier)}`;
}

export function resolveCertificatePreviewUrls(certificate: Pick<CertificateItem, "id" | "credentialCode" | "publicVerificationId">): {
    primaryPreviewUrl: string;
    fallbackPreviewUrl: string;
    primaryDownloadPath: string;
    fallbackDownloadPath: string;
} {
    const identifier = resolveCertificateVerificationIdentifier(certificate);
    const clubIdentifier = String(certificate.id || certificate.credentialCode || identifier).trim();
    const encodedPublic = encodeURIComponent(identifier);
    const encodedClub = encodeURIComponent(clubIdentifier);

    return {
        primaryPreviewUrl: getPublicCertificationAssetUrl(`/api/public/certifications/${encodedPublic}/preview`),
        fallbackPreviewUrl: getPublicCertificationAssetUrl(`/api/club/certificates/${encodedClub}/preview`),
        primaryDownloadPath: `/api/public/certifications/${encodedPublic}/download`,
        fallbackDownloadPath: `/api/club/certificates/${encodedClub}/download`,
    };
}

function getCertTypeBadge(type: string) {
    switch (type?.toLowerCase()) {
        case "winner":
        case "excellence":
        case "best_innovation":
        case "best_project":
        case "best_performer":
            return { label: type.replace(/_/g, " "), bg: "bg-[#FFE566]", text: "text-black" };
        case "merit":
        case "finalist":
            return { label: type.replace(/_/g, " "), bg: "bg-[#a2ff86]", text: "text-black" };
        case "organizer":
        case "coordinator":
        case "speaker":
        case "mentor":
        case "judge":
            return { label: type.replace(/_/g, " "), bg: "bg-[#bae6fd]", text: "text-black" };
        case "appreciation":
            return { label: "Appreciation", bg: "bg-[#fbcfe8]", text: "text-black" };
        default:
            return {
                label: type ? type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g, " ") : "Participation",
                bg: "bg-[#E9D5FF]",
                text: "text-black",
            };
    }
}

export const CertificateModal: React.FC<CertificateModalProps> = ({
    certificate,
    isOpen,
    onClose,
}) => {
    const toast = useToast();
    const headingId = useId();
    const [isDownloading, setIsDownloading] = useState(false);
    const [copiedLink, setCopiedLink] = useState(false);
    const [previewTier, setPreviewTier] = useState<"public" | "club" | "failed">("public");
    const [isImageLoading, setIsImageLoading] = useState(true);
    const [retryNonce, setRetryNonce] = useState(0);

    const previewKey = certificate ? `${certificate.id}:${certificate.credentialCode}` : "";

    useEffect(() => {
        if (!isOpen || !previewKey) return;
        setPreviewTier("public");
        setIsImageLoading(true);
    }, [isOpen, previewKey]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                onClose();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isOpen, onClose]);

    useEffect(() => {
        if (!isOpen || typeof document === "undefined") return;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, [isOpen]);

    if (!isOpen || !certificate) return null;

    const sharePath = buildCertificateSharePath(certificate);
    const {
        primaryPreviewUrl,
        fallbackPreviewUrl,
        primaryDownloadPath,
        fallbackDownloadPath,
    } = resolveCertificatePreviewUrls(certificate);

    const basePreviewUrl = previewTier === "public" ? primaryPreviewUrl : fallbackPreviewUrl;
    const activePreviewUrl = retryNonce > 0 ? `${basePreviewUrl}?t=${retryNonce}` : basePreviewUrl;

    const handleCopyVerificationLink = () => {
        if (typeof window === "undefined") return;
        const url = `${window.location.origin}${sharePath}`;
        navigator.clipboard?.writeText(url);
        setCopiedLink(true);
        toast.success("Verification link copied to clipboard!");
        setTimeout(() => setCopiedLink(false), 2000);
    };

    const handleDownloadCertificatePdf = async () => {
        if (isDownloading) return;
        setIsDownloading(true);
        const safeTitle = (certificate.title || certificate.eventTitle || certificate.credentialCode || "certificate")
            .replace(/[^a-zA-Z0-9_-]+/g, "-");
        try {
            const publicRes = await downloadPublicCertificatePdf(primaryDownloadPath, `orbix-${safeTitle}`);
            if (publicRes.ok) {
                toast.success("Certificate PDF downloaded!");
                return;
            }

            // Fallback to authenticated club endpoint (supports revoked or club-restricted views)
            const authRes = await fetch(getPublicCertificationAssetUrl(fallbackDownloadPath), {
                method: "GET",
                credentials: "include",
            });
            if (!authRes.ok) {
                throw new Error(publicRes.error || "Could not download certificate PDF.");
            }
            const blob = await authRes.blob();
            const objectUrl = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = objectUrl;
            anchor.download = `orbix-${safeTitle}.pdf`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
            toast.success("Certificate PDF downloaded!");
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Could not download certificate PDF.";
            toast.error(msg);
        } finally {
            setIsDownloading(false);
        }
    };

    const handlePreviewError = () => {
        if (previewTier === "public" && fallbackPreviewUrl !== primaryPreviewUrl) {
            setPreviewTier("club");
            setIsImageLoading(true);
            return;
        }
        setPreviewTier("failed");
        setIsImageLoading(false);
    };

    const handleRetryPreview = () => {
        setPreviewTier("public");
        setIsImageLoading(true);
        setRetryNonce((n) => n + 1);
    };

    const badge = getCertTypeBadge(certificate.certificateType);
    const clubDisplayName = certificate.clubName || "Verified Club";

    return (
        <MotionConfig reducedMotion="user">
            <div
                className="fixed inset-0 z-[10001] flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm overflow-y-auto overscroll-contain"
                onClick={onClose}
                role="dialog"
                aria-modal="true"
                aria-labelledby={headingId}
            >
                <motion.div
                    initial={{ opacity: 0, scale: 0.97, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="relative w-full max-w-4xl bg-white rounded-2xl sm:rounded-3xl border-3 border-black shadow-[10px_10px_0px_#000] overflow-hidden my-auto"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header Actions Bar */}
                    <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 bg-[#FAF6EE] border-b-3 border-black">
                        <div className="flex items-center gap-2 min-w-0">
                            <Award className="w-5 h-5 text-black shrink-0" />
                            <h2
                                id={headingId}
                                className="text-xs sm:text-sm font-black uppercase tracking-wider text-black truncate"
                            >
                                Official Verified Certificate
                            </h2>
                            <span
                                className={`hidden xs:inline-block px-2 py-0.5 rounded-md border border-black text-[10px] font-black shrink-0 ${badge.bg} ${badge.text}`}
                            >
                                {badge.label}
                            </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={handleCopyVerificationLink}
                                title="Copy Verification Link"
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-black bg-white hover:bg-neutral-100 text-black text-xs font-black transition-all shadow-[2px_2px_0px_#000] active:translate-x-0.5 active:translate-y-0.5 cursor-pointer"
                            >
                                {copiedLink ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                                ) : (
                                    <Share2 className="w-3.5 h-3.5" />
                                )}
                                <span className="hidden sm:inline">{copiedLink ? "Copied" : "Share Link"}</span>
                            </button>

                            <button
                                type="button"
                                onClick={handleDownloadCertificatePdf}
                                disabled={isDownloading}
                                title="Download Official Certificate PDF"
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-black bg-[#a2ff86] hover:bg-[#8de673] text-black text-xs font-black transition-all shadow-[2px_2px_0px_#000] active:translate-x-0.5 active:translate-y-0.5 cursor-pointer disabled:opacity-60"
                            >
                                <Download className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">{isDownloading ? "Downloading..." : "Download PDF"}</span>
                            </button>

                            <button
                                type="button"
                                onClick={onClose}
                                className="p-1.5 rounded-lg border-2 border-black bg-white hover:bg-neutral-100 text-black transition-colors cursor-pointer"
                                aria-label="Close certificate modal"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    {/* Body: Original Certificate Preview (matches Verify Portal's Original Certificate) */}
                    <div className="p-4 sm:p-6 bg-[#FAF6EE] space-y-4">
                        <div className="rounded-xl border-2 border-black bg-white/70 p-3 sm:p-5 space-y-4">
                            <div className="flex flex-col items-center text-center gap-1">
                                <div className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-black bg-white shadow-[2px_2px_0px_#000]">
                                    <FileCheck className="h-4.5 w-4.5 text-black" />
                                </div>
                                <h3 className="text-sm sm:text-base font-black text-black">Original Certificate</h3>
                                <p className="text-xs font-semibold text-neutral-600">
                                    Official issued document · {clubDisplayName}
                                    {certificate.recipientName ? ` · ${certificate.recipientName}` : ""}
                                </p>
                            </div>

                            {previewTier !== "failed" ? (
                                <div className="relative w-full overflow-hidden rounded-xl border-2 border-black bg-white shadow-[3px_3px_0px_#000] min-h-[240px] flex items-center justify-center">
                                    {isImageLoading && (
                                        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#FAF6EE]/80">
                                            <OrbixLoader size="md" />
                                            <span className="text-xs font-black text-neutral-700">
                                                Loading original certificate...
                                            </span>
                                        </div>
                                    )}
                                    <img
                                        src={activePreviewUrl}
                                        alt={`${certificate.title} original certificate preview for ${certificate.recipientName}`}
                                        onLoad={() => setIsImageLoading(false)}
                                        onError={handlePreviewError}
                                        className="w-full h-auto max-h-[60vh] bg-white object-contain block"
                                    />
                                </div>
                            ) : (
                                <div className="p-8 rounded-xl border-2 border-dashed border-black/30 bg-white text-center space-y-3">
                                    <p className="text-xs sm:text-sm font-bold text-neutral-700">
                                        Could not render the original certificate artwork preview.
                                    </p>
                                    <div className="flex items-center justify-center gap-2 flex-wrap">
                                        <button
                                            type="button"
                                            onClick={handleRetryPreview}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-black bg-white hover:bg-neutral-100 text-xs font-black text-black shadow-[2px_2px_0px_#000] cursor-pointer"
                                        >
                                            <RefreshCw className="w-3.5 h-3.5" />
                                            <span>Retry Preview</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleDownloadCertificatePdf}
                                            disabled={isDownloading}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-black bg-[#FFE566] hover:bg-[#FFD91A] text-xs font-black text-black shadow-[2px_2px_0px_#000] cursor-pointer"
                                        >
                                            <Download className="w-3.5 h-3.5" />
                                            <span>Download Official PDF</span>
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Credential Footer & Verification Link */}
                        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white border-2 border-black shadow-[2px_2px_0px_#000]">
                            <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-mono font-bold text-neutral-600 truncate">
                                    Credential ID:{" "}
                                    <span className="text-black font-black">{certificate.credentialCode}</span>
                                </span>
                                <CopyCodeButton
                                    text={certificate.credentialCode}
                                    label="Copy credential code"
                                />
                            </div>

                            <div className="flex items-center gap-3 flex-wrap">
                                {certificate.eventTitle && (
                                    <span className="px-2.5 py-1 rounded-md bg-[#FAF6EE] border border-black/30 text-[11px] font-bold text-neutral-700">
                                        {certificate.eventTitle}
                                    </span>
                                )}
                                <a
                                    href={sharePath}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-black bg-[#FFE566] hover:bg-[#FFD91A] text-xs font-black text-black shadow-[2px_2px_0px_#000]"
                                >
                                    <span>Verify Online</span>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                            </div>
                        </div>
                    </div>
                </motion.div>
            </div>
        </MotionConfig>
    );
};
