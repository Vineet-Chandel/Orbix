import React, { useState, useEffect, useCallback, useRef } from "react";
import {
    Award,
    Sparkles,
    Palette,
    RefreshCw,
    ShieldCheck,
    CalendarDays,
    Clock,
    AlertCircle,
    UploadCloud,
    Users,
    UserCheck,
    Ban,
    Settings,
    History,
    ExternalLink,
    Eye,
    X,
} from "lucide-react";
import type {
    CertificateDesign,
} from "../../../types/certificateStudio";
import {
    fetchCertificateStats,
    createCertificateTemplate,
    updateCertificateTemplate,
    verifyCertificatePublic,
    type CertificateDashboardStats,
    type PublicVerificationResult,
} from "../../../api/certificateStudioApi";
import { TemplateSelectionView } from "./TemplateSelectionView";
import { CertificateDesignEditor } from "./CertificateDesignEditor";
import { PreviewAndValidationStudio } from "./PreviewAndValidationStudio";
import { IssuanceConsoleView } from "./IssuanceConsoleView";
import { ManualIssuanceView } from "./ManualIssuanceView";
import { IssuanceHistoryView } from "./IssuanceHistoryView";
import { BatchesAndRegistryView } from "./BatchesAndRegistryView";
import { CertificateSettingsView } from "./CertificateSettingsView";

export type StudioWorkspaceTab =
    | "overview"
    | "studio"
    | "upload"
    | "preview-studio"
    | "event-issuance"
    | "manual-issuance"
    | "batches"
    | "history"
    | "verification"
    | "settings";

interface CertificateStudioWorkspaceProps {
    clubId: string;
    clubName?: string;
    clubLogo?: string | null;
    onOpenLegacyModal?: () => void;
}

const defaultDesign: CertificateDesign = {
    page: { width: 842, height: 595, orientation: "landscape", unit: "pt" },
    background: {
        type: "color",
        color: "#FFFFFF",
        borderStyle: "double",
        borderColor: "#000000",
        borderWidth: 4,
    },
    elements: [
        {
            id: "el_title",
            type: "static-text",
            x: 50,
            y: 60,
            width: 742,
            height: 50,
            zIndex: 1,
            text: "CERTIFICATE OF EXCELLENCE",
            style: {
                fontFamily: "Space Grotesk",
                fontSize: 28,
                fontWeight: "900",
                color: "#000000",
                textAlign: "center",
            },
        },
        {
            id: "el_presented",
            type: "static-text",
            x: 50,
            y: 130,
            width: 742,
            height: 25,
            zIndex: 1,
            text: "PROUDLY PRESENTED TO",
            style: {
                fontFamily: "Inter",
                fontSize: 12,
                fontWeight: "700",
                color: "#666666",
                textAlign: "center",
                letterSpacing: 2,
            },
        },
        {
            id: "el_recipient",
            type: "dynamic-text",
            x: 80,
            y: 175,
            width: 682,
            height: 60,
            zIndex: 2,
            fieldKey: "recipient.name",
            fallbackValue: "Participant Name",
            style: {
                fontFamily: "Playfair Display",
                fontSize: 36,
                fontWeight: "bold",
                color: "#000000",
                textAlign: "center",
            },
        },
        {
            id: "el_desc",
            type: "static-text",
            x: 100,
            y: 260,
            width: 642,
            height: 50,
            zIndex: 1,
            text: "For demonstrating exemplary technical prowess and outstanding collaborative spirit.",
            style: {
                fontFamily: "Inter",
                fontSize: 14,
                fontWeight: "500",
                color: "#333333",
                textAlign: "center",
            },
        },
        {
            id: "el_qr",
            type: "qr-code",
            x: 50,
            y: 470,
            width: 70,
            height: 70,
            zIndex: 2,
            fieldKey: "certificate.credentialCode",
        },
        {
            id: "el_sig_line",
            type: "shape",
            x: 590,
            y: 505,
            width: 190,
            height: 2,
            zIndex: 1,
            shapeType: "rectangle",
            fillColor: "#000000",
        },
        {
            id: "el_signer",
            type: "dynamic-text",
            x: 590,
            y: 515,
            width: 190,
            height: 20,
            zIndex: 2,
            fieldKey: "certificate.signerName",
            fallbackValue: "Faculty Advisor",
            style: {
                fontFamily: "Inter",
                fontSize: 13,
                fontWeight: "bold",
                color: "#000000",
                textAlign: "center",
            },
        },
    ],
};

export const CertificateStudioWorkspace: React.FC<CertificateStudioWorkspaceProps> = ({
    clubId,
    clubName,
}) => {
    const [activeTab, setActiveTab] = useState<StudioWorkspaceTab>("overview");
    const [loadingData, setLoadingData] = useState(false);
    const [recordsModalTab, setRecordsModalTab] = useState<"batches" | "history" | null>(null);

    useEffect(() => {
        if (!recordsModalTab) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setRecordsModalTab(null);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [recordsModalTab]);

    // Active design document and template reference
    const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
    const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "error">("saved");
    const designSession = useRef<{
        id: string | null;
        initialSave?: { name: string; design: CertificateDesign; creationKey: string };
        queued?: { design: CertificateDesign; name: string; keepalive?: boolean };
        pending?: Promise<void>;
    }>({ id: null });
    const [activeDesign, setActiveDesign] = useState<CertificateDesign>(defaultDesign);
    const [templateName, setTemplateName] = useState<string>("Orbix Standard Certificate");
    const [templateInitialTab, setTemplateInitialTab] = useState<"library" | "scratch">("library");

    // 8 Dashboard Metrics
    const [metrics, setMetrics] = useState<CertificateDashboardStats>({
        totalCertificatesIssued: 0,
        eventCertificates: 0,
        manualCertificates: 0,
        individualCertificates: 0,
        teamCertificates: 0,
        pendingIssuance: 0,
        failedGenerations: 0,
        revokedCertificates: 0,
    });

    // In-dashboard verification tester
    const [verifyTestCode, setVerifyTestCode] = useState("");
    const [verifying, setVerifying] = useState(false);
    const [verifyResult, setVerifyResult] = useState<PublicVerificationResult | null>(null);

    const loadWorkspaceData = useCallback(async () => {
        setLoadingData(true);
        try {
            const stats = await fetchCertificateStats();
            if (stats) {
                setMetrics(stats);
            }
        } catch (err) {
            console.error("Failed to load certificate workspace data:", err);
        } finally {
            setLoadingData(false);
        }
    }, [clubId]);

    useEffect(() => {
        loadWorkspaceData();
    }, [loadWorkspaceData]);

    const saveDesign = useCallback(
        (design: CertificateDesign, name: string, options?: { keepalive?: boolean }) => {
            const session = designSession.current;
            setSaveStatus("saving");

            if (session.pending) {
                session.queued = { design, name, keepalive: options?.keepalive };
                return session.pending;
            }

            const runPersist = async () => {
                let current: { design: CertificateDesign; name: string; keepalive?: boolean } | undefined = {
                    design,
                    name,
                    keepalive: options?.keepalive,
                };

                while (current) {
                    const safeName =
                        current.name.trim().length >= 2 ? current.name.trim() : "Untitled Certificate";
                    const bgUrl = current.design.background?.imageUrl ?? null;
                    const bgFit = current.design.background?.fit || "cover";

                    if (session.id) {
                        await updateCertificateTemplate(
                            session.id,
                            {
                                name: safeName,
                                design: current.design,
                                backgroundAssetUrl: bgUrl,
                                backgroundFit: bgFit,
                            },
                            clubId,
                            { keepalive: current.keepalive }
                        );
                    } else {
                        const initial = (session.initialSave ??= {
                            name: safeName,
                            design: current.design,
                            creationKey: crypto.randomUUID(),
                        });
                        const saved = await createCertificateTemplate(
                            {
                                name: initial.name,
                                design: initial.design,
                                backgroundAssetUrl: initial.design.background?.imageUrl ?? null,
                                backgroundFit: initial.design.background?.fit || "cover",
                                orientation: initial.design.page?.orientation,
                                pageWidth: initial.design.page?.width,
                                pageHeight: initial.design.page?.height,
                                creationKey: initial.creationKey,
                            },
                            clubId,
                            { keepalive: current.keepalive }
                        );
                        session.id = saved.id;
                        if (initial.name !== safeName || initial.design !== current.design) {
                            await updateCertificateTemplate(
                                saved.id,
                                {
                                    name: safeName,
                                    design: current.design,
                                    backgroundAssetUrl: bgUrl,
                                    backgroundFit: bgFit,
                                },
                                clubId,
                                { keepalive: current.keepalive }
                            );
                        }
                    }

                    if (designSession.current === session) {
                        setActiveTemplateId(session.id);
                        setActiveDesign(current.design);
                        setTemplateName(safeName);
                    }

                    current = session.queued;
                    session.queued = undefined;
                }

                if (designSession.current === session) {
                    setSaveStatus("saved");
                }
            };

            session.pending = runPersist()
                .catch((err) => {
                    if (designSession.current === session) {
                        setSaveStatus("error");
                    }
                    throw err;
                })
                .finally(() => {
                    delete session.pending;
                });

            return session.pending;
        },
        [clubId]
    );

    // Quick Action: Create Certificate Design -> Opens professional template selection experience
    const handleActionCreateDesign = () => {
        setTemplateInitialTab("scratch");
        setActiveTab("overview");
    };

    // Quick Action: Choose Template -> Opens library option
    const handleActionChooseTemplate = () => {
        setTemplateInitialTab("library");
        setActiveTab("overview");
        requestAnimationFrame(() => document.getElementById("certificate-template-overview")?.scrollIntoView({ block: "start" }));
    };

    // Quick Action: Test Code Verification
    const handleTestVerification = async (e: React.FormEvent) => {
        e.preventDefault();
        const code = verifyTestCode.trim();
        if (!code) return;
        setVerifying(true);
        try {
            const res = await verifyCertificatePublic(code);
            setVerifyResult(res);
        } catch (err: any) {
            setVerifyResult({
                success: false,
                verified: false,
                message: err.message || "Failed to query verification service.",
            });
        } finally {
            setVerifying(false);
        }
    };

    // Navigation Tab Items Definition
    const navItems: Array<{ id: StudioWorkspaceTab; label: string; icon: any }> = [
        { id: "overview", label: "Overview", icon: Award },
        { id: "studio", label: "Certificate Studio", icon: Palette },
        { id: "upload", label: "Upload Certificate Design", icon: UploadCloud },
        ...(activeTab === "preview-studio"
            ? [{ id: "preview-studio" as StudioWorkspaceTab, label: "Preview & Validation", icon: Eye }]
            : []),
        { id: "event-issuance", label: "Event Issuance", icon: CalendarDays },
        { id: "manual-issuance", label: "Manual Issuance", icon: UserCheck },
        { id: "settings", label: "Settings & Verification", icon: Settings },
    ];

    return (
        <div className="space-y-6">
            {/* DASHBOARD METRICS: Issuance & Credential Ledger Metrics moved above the workspace navigation bar */}
            <div className="space-y-3">
                <div className="flex items-center justify-between">
                    <div className="text-xs font-black uppercase tracking-wider text-neutral-500">
                        Issuance & Credential Ledger Metrics
                    </div>
                    <button
                        type="button"
                        onClick={loadWorkspaceData}
                        disabled={loadingData}
                        className="px-2.5 py-1 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 text-xs font-bold text-black flex items-center gap-1.5 shadow-[1.5px_1.5px_0px_#000] cursor-pointer"
                        title="Refresh metrics"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? "animate-spin" : ""}`} />
                        <span>Refresh</span>
                    </button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {/* 1. Total Certificates Issued */}
                    <div className="p-4 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-[#a2ff86] border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000]">
                            <Award className="w-5 h-5 text-black stroke-[2.5]" />
                        </div>
                        <div>
                            <div className="text-xl sm:text-2xl font-black text-black leading-none">
                                {metrics.totalCertificatesIssued}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider mt-1">
                                Total Issued
                            </div>
                        </div>
                    </div>

                    {/* 2. Event Certificates */}
                    <div className="p-4 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-[#FFE566] border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000]">
                            <CalendarDays className="w-5 h-5 text-black stroke-[2.5]" />
                        </div>
                        <div>
                            <div className="text-xl sm:text-2xl font-black text-black leading-none">
                                {metrics.eventCertificates}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider mt-1">
                                Event Certificates
                            </div>
                        </div>
                    </div>

                    {/* 3. Manual Certificates */}
                    <div className="p-4 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-[#70D6FF] border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000]">
                            <UserCheck className="w-5 h-5 text-black stroke-[2.5]" />
                        </div>
                        <div>
                            <div className="text-xl sm:text-2xl font-black text-black leading-none">
                                {metrics.manualCertificates}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider mt-1">
                                Manual Certificates
                            </div>
                        </div>
                    </div>

                    {/* 4. Individual Certificates */}
                    <div className="p-4 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-[#FF90E8] border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000]">
                            <Sparkles className="w-5 h-5 text-black stroke-[2.5]" />
                        </div>
                        <div>
                            <div className="text-xl sm:text-2xl font-black text-black leading-none">
                                {metrics.individualCertificates}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider mt-1">
                                Individual Certs
                            </div>
                        </div>
                    </div>

                    {/* 5. Team Certificates */}
                    <div className="p-4 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-[#FFDE59] border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000]">
                            <Users className="w-5 h-5 text-black stroke-[2.5]" />
                        </div>
                        <div>
                            <div className="text-xl sm:text-2xl font-black text-black leading-none">
                                {metrics.teamCertificates}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider mt-1">
                                Team Certificates
                            </div>
                        </div>
                    </div>

                    {/* 6. Pending Issuance */}
                    <div className="p-4 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-neutral-100 border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000]">
                            <Clock className="w-5 h-5 text-neutral-700 stroke-[2.5]" />
                        </div>
                        <div>
                            <div className="text-xl sm:text-2xl font-black text-black leading-none">
                                {metrics.pendingIssuance}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider mt-1">
                                Pending Issuance
                            </div>
                        </div>
                    </div>

                    {/* 7. Failed Generations */}
                    <div className="p-4 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-rose-100 border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000]">
                            <AlertCircle className="w-5 h-5 text-rose-700 stroke-[2.5]" />
                        </div>
                        <div>
                            <div className="text-xl sm:text-2xl font-black text-black leading-none">
                                {metrics.failedGenerations}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider mt-1">
                                Failed Generations
                            </div>
                        </div>
                    </div>

                    {/* 8. Revoked Certificates */}
                    <div className="p-4 rounded-xl bg-white border-3 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-neutral-200 border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000]">
                            <Ban className="w-5 h-5 text-neutral-700 stroke-[2.5]" />
                        </div>
                        <div>
                            <div className="text-xl sm:text-2xl font-black text-black leading-none">
                                {metrics.revokedCertificates}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-bold text-neutral-500 uppercase tracking-wider mt-1">
                                Revoked Certs
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Top Minimal Neo-brutalist Workspace Navigation Bar */}
            <div className="p-3 bg-white rounded-2xl border-3 border-black shadow-[4px_4px_0px_#000] overflow-x-auto">
                <nav className="flex items-center gap-1.5 min-w-max">
                    {navItems.map((item) => {
                        const Icon = item.icon;
                        const isActive =
                            activeTab === item.id ||
                            (item.id === "settings" && activeTab === "verification");
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                    if (item.id === "overview") setTemplateInitialTab("library");
                                    setActiveTab(item.id);
                                }}
                                className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                                    isActive
                                        ? "bg-[#FFE566] text-black border-2 border-black shadow-[2px_2px_0px_#000]"
                                        : "text-neutral-700 hover:text-black hover:bg-neutral-100 border-2 border-transparent"
                                }`}
                            >
                                <Icon className="w-3.5 h-3.5 stroke-[2.5]" />
                                <span>{item.label}</span>
                            </button>
                        );
                    })}
                </nav>
            </div>

            {/* TAB: CERTIFICATE STUDIO (VISUAL BUILDER) */}
            {activeTab === "studio" && (
                <div className="space-y-4">
                    <button
                        type="button"
                        onClick={handleActionCreateDesign}
                        className="cursor-pointer rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-black shadow-[2px_2px_0px_#000] hover:bg-[#FFE566]"
                    >
                        Blank canvas
                    </button>
                    <CertificateDesignEditor
                        initialDesign={activeDesign}
                        templateName={templateName}
                        saveStatus={saveStatus}
                        onDirty={() => setSaveStatus("saving")}
                        onSave={saveDesign}
                        onProceedToIssuance={(design) => {
                            setActiveDesign(design);
                            setActiveTab("preview-studio");
                        }}
                        onBack={() => { setTemplateInitialTab("library"); setActiveTab("overview"); }}
                    />
                </div>
            )}

            {/* TAB: PREVIEW AND VALIDATION STUDIO (PHASE 7 - MANDATORY PRE-ISSUANCE STAGE) */}
            {activeTab === "preview-studio" && (
                <div className="space-y-4">
                    <PreviewAndValidationStudio
                        design={activeDesign}
                        templateName={templateName}
                        clubName={clubName || "Orbix Developer Society"}
                        clubCollege="Delhi Technological University"
                        onBackToEditor={() => setActiveTab("studio")}
                        onApproveAndProceed={(validatedDesign) => {
                            setActiveDesign(validatedDesign);
                            setActiveTab("event-issuance");
                        }}
                    />
                </div>
            )}

            {(activeTab === "overview" || activeTab === "upload") && (
                <TemplateSelectionView
                    clubId={clubId}
                    key={`${clubId}:${activeTab === "upload" ? "upload" : templateInitialTab}`}
                    initialTab={activeTab === "upload" ? "upload" : templateInitialTab}
                    onBackToLibrary={() => {
                        setTemplateInitialTab("library");
                        setActiveTab("overview");
                    }}
                    onSelectTemplate={(design, name, id) => {
                        setActiveDesign(design);
                        setTemplateName(name);
                        designSession.current = { id: id || null };
                        setActiveTemplateId(id || null);
                        setActiveTab("studio");
                        if (!id) {
                            void saveDesign(design, name).catch((err) =>
                                console.error("Background template auto-save failed:", err)
                            );
                        } else {
                            setSaveStatus("saved");
                        }
                    }}
                    onIssueWithTemplate={(design, name, id) => {
                        setActiveDesign(design);
                        setTemplateName(name);
                        designSession.current = { id: id || null };
                        setActiveTemplateId(id || null);
                        setActiveTab("event-issuance");
                        if (!id) {
                            void saveDesign(design, name).catch((err) =>
                                console.error("Background template auto-save failed:", err)
                            );
                        } else {
                            setSaveStatus("saved");
                        }
                    }}
                />
            )}

            {/* TAB: EVENT ISSUANCE */}
            {activeTab === "event-issuance" && (
                <div className="space-y-4">
                    <IssuanceConsoleView
                        design={activeDesign}
                        templateId={activeTemplateId}
                        templateName={templateName}
                        onBatchIssued={(_batchId) => {
                            loadWorkspaceData();
                            setActiveTab("settings");
                            setRecordsModalTab("history");
                        }}
                        onBackToEditor={() => setActiveTab("studio")}
                        onOpenPreview={() => setActiveTab("preview-studio")}
                    />
                </div>
            )}

            {/* TAB: MANUAL ISSUANCE */}
            {activeTab === "manual-issuance" && (
                <div className="space-y-4">
                    <ManualIssuanceView
                        clubId={clubId}
                        design={activeDesign}
                        templateId={activeTemplateId}
                        templateName={templateName}
                        onBatchIssued={(_batchId) => {
                            loadWorkspaceData();
                            setActiveTab("settings");
                            setRecordsModalTab("history");
                        }}
                        onNavigateToTemplates={handleActionChooseTemplate}
                        onOpenPreview={() => setActiveTab("preview-studio")}
                    />
                </div>
            )}

            {/* TAB: SETTINGS & VERIFICATION */}
            {(activeTab === "settings" || activeTab === "verification") && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* LEFT COLUMN: Club Credential & Issuance Defaults */}
                    <div className="lg:col-span-7">
                        <CertificateSettingsView clubId={clubId} />
                    </div>

                    {/* RIGHT COLUMN: Credential Verification Tester */}
                    <div className="lg:col-span-5 space-y-6">
                        <div className="p-6 rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000] space-y-3">
                            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FAF6EE] border-2 border-black text-xs font-black">
                                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                                <span>Credential Verification Tester</span>
                            </div>
                            <h3 className="text-lg sm:text-xl font-black text-black">
                                Look Up & Test Credential Authenticity
                            </h3>
                            <p className="text-xs font-semibold text-neutral-600 leading-relaxed">
                                Test any credential code issued by your club or campus chapters. Validates cryptographic signatures, issue dates, and revocation statuses.
                            </p>

                            <form onSubmit={handleTestVerification} className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                <input
                                    type="text"
                                    placeholder="Enter Credential Code (e.g. ORB-2026-X89J)"
                                    value={verifyTestCode}
                                    onChange={(e) => setVerifyTestCode(e.target.value)}
                                    className="flex-1 p-2.5 text-xs sm:text-sm font-mono font-bold border-2 border-black rounded-xl bg-[#FAF6EE] focus:bg-white focus:outline-none"
                                />
                                <button
                                    type="submit"
                                    disabled={verifying || !verifyTestCode.trim()}
                                    className="px-5 py-2.5 rounded-xl bg-[#a2ff86] hover:bg-[#8ee673] text-black border-2 border-black font-black text-xs shadow-[2px_2px_0px_#000] disabled:opacity-50 cursor-pointer shrink-0"
                                >
                                    {verifying ? "Checking..." : "Verify Code"}
                                </button>
                            </form>
                        </div>

                        {verifyResult && (
                            <div className="p-6 rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000] space-y-4">
                                {verifyResult.verified && verifyResult.certificate ? (
                                    <div className="space-y-3">
                                        <div className="flex items-center justify-between pb-3 border-b-2 border-black/10">
                                            <div className="flex items-center gap-2">
                                                <span className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-400 flex items-center justify-center text-emerald-800">
                                                    <ShieldCheck className="w-5 h-5 stroke-[2.5]" />
                                                </span>
                                                <div>
                                                    <div className="text-xs font-black text-emerald-800 uppercase tracking-wider">
                                                        Authentic Credential Verified
                                                    </div>
                                                    <div className="text-[11px] font-mono text-neutral-500">
                                                        ID: {verifyResult.certificate.credentialCode}
                                                    </div>
                                                </div>
                                            </div>

                                            <a
                                                href={`/certifications/verify/${encodeURIComponent(verifyResult.certificate.credentialCode)}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-xs font-black text-blue-700 hover:underline flex items-center gap-1"
                                            >
                                                <span>Open Public View</span>
                                                <ExternalLink className="w-3.5 h-3.5" />
                                            </a>
                                        </div>

                                        <div className="grid grid-cols-2 gap-3 text-xs">
                                            <div>
                                                <span className="text-neutral-500 font-bold block">Recipient:</span>
                                                <span className="font-black text-black">{verifyResult.certificate.recipientName}</span>
                                            </div>
                                            <div>
                                                <span className="text-neutral-500 font-bold block">Title:</span>
                                                <span className="font-bold text-black">{verifyResult.certificate.title}</span>
                                            </div>
                                            <div>
                                                <span className="text-neutral-500 font-bold block">Authority:</span>
                                                <span className="font-bold text-black">{verifyResult.certificate.clubName}</span>
                                            </div>
                                            <div>
                                                <span className="text-neutral-500 font-bold block">Verifications:</span>
                                                <span className="font-black text-black">{verifyResult.certificate.verificationCount} lookups</span>
                                            </div>
                                        </div>

                                        {verifyResult.certificate.sha256Hash && (
                                            <div className="p-3 bg-neutral-900 text-[#a2ff86] font-mono text-[10px] rounded-lg break-all">
                                                SHA-256: {verifyResult.certificate.sha256Hash}
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="p-4 rounded-xl bg-red-50 border-2 border-red-300 text-red-900 text-xs font-bold flex items-center gap-2">
                                        <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
                                        <span>{verifyResult.message || "Invalid or unrecognized credential code."}</span>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="p-5 rounded-2xl bg-[#FAF6EE] border-3 border-black shadow-[3px_3px_0px_#000] space-y-3">
                            <div className="flex items-center gap-2">
                                <span className="w-7 h-7 rounded-lg bg-black text-[#FFE566] flex items-center justify-center">
                                    <ShieldCheck className="w-4 h-4 stroke-[2.5]" />
                                </span>
                                <h4 className="text-xs font-black uppercase tracking-wider text-black">
                                    Public Verification Architecture
                                </h4>
                            </div>
                            <p className="text-xs text-neutral-600 font-semibold leading-relaxed">
                                Every issued certificate is cryptographically anchored with an immutable SHA-256 fingerprint. External institutions and LinkedIn recruiters can verify validity instantly without requiring student login.
                            </p>
                            <div className="pt-1 flex items-center justify-between text-[11px] font-bold text-neutral-500 border-t border-black/10">
                                <span>Status: Registry Online</span>
                                <span className="text-emerald-700 font-black flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
                                    Tamper-Proof Protected
                                </span>
                            </div>
                        </div>

                        {/* Certificate Batches & Issuance History Section inside Settings */}
                        <div className="p-5 rounded-2xl bg-white border-3 border-black shadow-[4px_4px_0px_#000] space-y-3">
                            <div className="space-y-1">
                                <h4 className="text-sm font-black text-black">
                                    Issuance Ledger &amp; Batches
                                </h4>
                                <p className="text-xs font-semibold text-neutral-600">
                                    Inspect certificate batches, issued credentials registry, and historical issuance records.
                                </p>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setRecordsModalTab("batches")}
                                    className="px-4 py-2.5 rounded-xl border-2 border-black bg-[#FFE566] hover:bg-[#FDD835] text-xs font-black text-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-2 cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5"
                                >
                                    <Clock className="w-4 h-4 text-black stroke-[2.5]" />
                                    <span>Certificate Batches</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setRecordsModalTab("history")}
                                    className="px-4 py-2.5 rounded-xl border-2 border-black bg-[#a2ff86] hover:bg-[#8ee673] text-xs font-black text-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-2 cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5"
                                >
                                    <History className="w-4 h-4 text-black stroke-[2.5]" />
                                    <span>Issuance History</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Full-screen modal displaying Certificate Batches / Issuance History centered */}
            {recordsModalTab && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={recordsModalTab === "batches" ? "Certificate Batches" : "Issuance History"}
                    className="fixed inset-0 z-[9990] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 md:p-10"
                    onClick={() => setRecordsModalTab(null)}
                >
                    <div
                        className="w-full max-w-6xl max-h-[88vh] flex flex-col rounded-2xl border-4 border-black bg-[#FAF6EE] shadow-[8px_8px_0px_#000] overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="bg-white border-b-3 border-black px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <button
                                    type="button"
                                    onClick={() => setRecordsModalTab("batches")}
                                    className={`px-3.5 py-1.5 rounded-xl border-2 border-black text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                                        recordsModalTab === "batches"
                                            ? "bg-[#FFE566] shadow-[2px_2px_0px_#000]"
                                            : "bg-white hover:bg-neutral-100"
                                    }`}
                                >
                                    <Clock className="w-3.5 h-3.5 stroke-[2.5]" />
                                    <span>Certificate Batches</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setRecordsModalTab("history")}
                                    className={`px-3.5 py-1.5 rounded-xl border-2 border-black text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                                        recordsModalTab === "history"
                                            ? "bg-[#a2ff86] shadow-[2px_2px_0px_#000]"
                                            : "bg-white hover:bg-neutral-100"
                                    }`}
                                >
                                    <History className="w-3.5 h-3.5 stroke-[2.5]" />
                                    <span>Issuance History</span>
                                </button>
                            </div>

                            <button
                                type="button"
                                onClick={() => setRecordsModalTab(null)}
                                aria-label="Close modal"
                                className="px-3 py-1.5 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer"
                            >
                                <X className="w-4 h-4 stroke-[2.5]" />
                                <span>Close</span>
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                            {recordsModalTab === "batches" ? (
                                <BatchesAndRegistryView />
                            ) : (
                                <IssuanceHistoryView
                                    clubId={clubId}
                                    onNavigateToIssue={() => {
                                        setRecordsModalTab(null);
                                        setActiveTab("event-issuance");
                                    }}
                                />
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CertificateStudioWorkspace;
