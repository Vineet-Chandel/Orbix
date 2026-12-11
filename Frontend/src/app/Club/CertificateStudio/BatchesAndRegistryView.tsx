import React, { useState, useEffect } from "react";
import {
    Search,
    Copy,
    Download,
    Share2,
    Trash2,
    Eye,
    AlertTriangle,
    Filter,
    X,
    FileText,
    FileSpreadsheet,
    XCircle,
    RotateCcw,
    MoreVertical,
} from "lucide-react";
import { useToast } from "../../../context/ToastContext";
import { NeoSelect } from "../../../components/NeoSelect";
import {
    fetchClubEventsForCertificates,
    type CertificateEventItem,
} from "../../../api/clubCertificatesApi";
import {
    ALL_EVENTS_FILTER_VALUE,
    GENERAL_NO_EVENT_FILTER_VALUE,
    buildCertificateHistoryEventOptions,
    filterBatchesByEvent,
    filterCertificatesByEvent,
    formatEventCertificatesLabel,
} from "./certificateHistoryFilter";
import {
    downloadBatchesCsv,
    downloadBatchesPdf,
    downloadCertificatesCsv,
    downloadCertificatesPdf,
} from "./certificateHistoryExport";
import {
    fetchIssuedClubCertificates,
    type CertificateItem,
} from "../../../api/clubCertificatesApi";
import {
    fetchCertificateBatches,
    revokeCertificate,
    retryFailedBatch,
    cancelBatch,
    fetchBatchErrors,
    downloadBatchReportCsv,
    type CertificateBatchRecord,
} from "../../../api/certificateStudioApi";
import { CertificateModal } from "../../common/CertificateModal";

export const BatchesAndRegistryView: React.FC = () => {
    const toast = useToast();

    const [activeSubTab, setActiveSubTab] = useState<"registry" | "batches">("registry");

    // Issued credentials
    const [certificates, setCertificates] = useState<CertificateItem[]>([]);
    const [loadingCerts, setLoadingCerts] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [exportingPdf, setExportingPdf] = useState(false);

    // Batches
    const [batches, setBatches] = useState<CertificateBatchRecord[]>([]);
    const [clubEvents, setClubEvents] = useState<CertificateEventItem[]>([]);
    const [selectedEventFilter, setSelectedEventFilter] = useState<string>(ALL_EVENTS_FILTER_VALUE);

    // Modal
    const [inspectCert, setInspectCert] = useState<CertificateItem | null>(null);

    useEffect(() => {
        let active = true;
        fetchClubEventsForCertificates()
            .then((events) => {
                if (active && Array.isArray(events)) {
                    setClubEvents(events);
                }
            })
            .catch(() => {
                // Non-blocking fallback: certificate and batch event fields remain available
            });
        return () => {
            active = false;
        };
    }, []);

    // Revocation Modal
    const [revokingCert, setRevokingCert] = useState<CertificateItem | null>(null);
    const [revocationReason, setRevocationReason] = useState("");
    const [isRevoking, setIsRevoking] = useState(false);

    // Error inspection modal (Phase 14)
    const [inspectingErrorsBatch, setInspectingErrorsBatch] = useState<{
        batchId: string;
        title: string;
        errors: any[];
    } | null>(null);
    const [loadingErrorsBatchId, setLoadingErrorsBatchId] = useState<string | null>(null);

    const handleDownloadReport = async (batchId: string) => {
        try {
            await downloadBatchReportCsv(batchId);
            toast.success("Generation audit report downloaded!");
        } catch (err: any) {
            toast.error(err.message || "Failed to download batch report.");
        }
    };

    const handleInspectErrors = async (batchId: string, title: string) => {
        setLoadingErrorsBatchId(batchId);
        try {
            const data = await fetchBatchErrors(batchId);
            setInspectingErrorsBatch({
                batchId,
                title,
                errors: data.errors || [],
            });
        } catch (err: any) {
            toast.error(err.message || "Failed to load error details.");
        } finally {
            setLoadingErrorsBatchId(null);
        }
    };

    const handleRetryBatch = async (batchId: string) => {
        try {
            const res = await retryFailedBatch(batchId);
            toast.success(res.message || "Retrying failed recipients in background queue.");
            await loadData();
        } catch (err: any) {
            toast.error(err.message || "Failed to retry batch.");
        }
    };

    const [batchToCancel, setBatchToCancel] = useState<string | null>(null);
    const [isCancellingBatch, setIsCancellingBatch] = useState(false);

    const handleCancelBatch = (batchId: string) => {
        setBatchToCancel(batchId);
    };

    const handleConfirmCancelBatch = async () => {
        if (!batchToCancel) return;
        setIsCancellingBatch(true);
        try {
            const res = await cancelBatch(batchToCancel);
            toast.warning(res.message);
            await loadData();
            setBatchToCancel(null);
        } catch (err: any) {
            toast.error(err.message || "Failed to cancel batch.");
        } finally {
            setIsCancellingBatch(false);
        }
    };

    const loadData = async () => {
        setLoadingCerts(true);
        try {
            const list = await fetchIssuedClubCertificates();
            setCertificates(list);
        } catch (err: any) {
            console.error("Failed to load certificates:", err);
            toast.error(err.message || "Failed to load certificates.");
        } finally {
            setLoadingCerts(false);
        }

        try {
            const batchList = await fetchCertificateBatches();
            setBatches(batchList);
        } catch (err) {
            console.error("Failed to load batches:", err);
        }
    };

    useEffect(() => {
        loadData();
    }, []);

    const eventOptions = React.useMemo(
        () => buildCertificateHistoryEventOptions({ certificates, batches, events: clubEvents }),
        [certificates, batches, clubEvents]
    );

    const hasGeneralRecords = React.useMemo(
        () =>
            certificates.some((c) => !c.eventId && !c.eventTitle?.trim()) ||
            batches.some((b) => !b.eventId && !b.eventTitle?.trim()),
        [certificates, batches]
    );

    const selectedEventOption = React.useMemo(
        () => eventOptions.find((opt) => opt.filterValue === selectedEventFilter) || null,
        [eventOptions, selectedEventFilter]
    );

    const selectedEventLabel =
        selectedEventFilter === GENERAL_NO_EVENT_FILTER_VALUE
            ? "General"
            : selectedEventOption?.title || null;

    const eventScopedCerts = React.useMemo(
        () => filterCertificatesByEvent(certificates, selectedEventFilter, selectedEventOption),
        [certificates, selectedEventFilter, selectedEventOption]
    );

    const eventScopedBatches = React.useMemo(
        () => filterBatchesByEvent(batches, selectedEventFilter, selectedEventOption),
        [batches, selectedEventFilter, selectedEventOption]
    );

    const filterDropdownOptions = React.useMemo(() => {
        const opts = [
            {
                value: ALL_EVENTS_FILTER_VALUE,
                label: "All Certificates",
                description: `All events & direct awards (${certificates.length})`,
            },
            ...eventOptions.map((ev) => ({
                value: ev.filterValue,
                label: ev.title,
                description: [
                    ev.eventDate
                        ? new Date(ev.eventDate).toLocaleDateString(undefined, {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                          })
                        : null,
                    `${ev.certificateCount} cert${ev.certificateCount === 1 ? "" : "s"}`,
                    ev.batchCount > 0 ? `${ev.batchCount} batch${ev.batchCount === 1 ? "" : "es"}` : null,
                ]
                    .filter(Boolean)
                    .join(" · "),
            })),
        ];

        if (hasGeneralRecords) {
            const generalCount = certificates.filter((c) => !c.eventId && !c.eventTitle?.trim()).length;
            opts.push({
                value: GENERAL_NO_EVENT_FILTER_VALUE,
                label: "General / Direct Awards",
                description: `${generalCount} non-event certificate${generalCount === 1 ? "" : "s"}`,
            });
        }

        return opts;
    }, [eventOptions, hasGeneralRecords, certificates]);

    // Filtered certificates
    const filteredCerts = eventScopedCerts.filter((c) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
            c.recipientName.toLowerCase().includes(q) ||
            c.title.toLowerCase().includes(q) ||
            c.credentialCode.toLowerCase().includes(q) ||
            (c.eventTitle && c.eventTitle.toLowerCase().includes(q))
        );
    });

    const handleCopyVerifyLink = (code: string) => {
        const url = `${window.location.origin}/certifications/verify/${encodeURIComponent(code)}`;
        navigator.clipboard.writeText(url);
        toast.success("Public verification URL copied to clipboard!");
    };

    const handleDownloadSingleCert = (certId: string) => {
        const link = document.createElement("a");
        link.href = `/api/club/certificates/${encodeURIComponent(certId)}/download`;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const activeRowCount = activeSubTab === "registry" ? filteredCerts.length : eventScopedBatches.length;

    const handleExportDataCsv = () => {
        if (activeSubTab === "registry") {
            if (filteredCerts.length === 0) return;
            downloadCertificatesCsv(filteredCerts, selectedEventLabel);
            toast.success(
                selectedEventLabel
                    ? `${formatEventCertificatesLabel(selectedEventLabel)} CSV downloaded!`
                    : "Certificates CSV downloaded!"
            );
            return;
        }
        if (eventScopedBatches.length === 0) return;
        downloadBatchesCsv(eventScopedBatches, selectedEventLabel);
        toast.success("Batches CSV downloaded!");
    };

    const handleExportDataPdf = async () => {
        if (activeRowCount === 0 || exportingPdf) return;
        setExportingPdf(true);
        try {
            if (activeSubTab === "registry") {
                await downloadCertificatesPdf(filteredCerts, searchQuery, selectedEventLabel);
                toast.success(
                    selectedEventLabel
                        ? `${formatEventCertificatesLabel(selectedEventLabel)} PDF downloaded!`
                        : "Certificates PDF downloaded!"
                );
            } else {
                await downloadBatchesPdf(eventScopedBatches, selectedEventLabel);
                toast.success("Batches PDF downloaded!");
            }
        } catch (err: unknown) {
            console.error("Failed to generate certificate history PDF:", err);
            toast.error(err instanceof Error ? err.message : "Failed to generate PDF export.");
        } finally {
            setExportingPdf(false);
        }
    };

    const handleConfirmRevoke = async () => {
        if (!revokingCert) return;
        setIsRevoking(true);
        try {
            await revokeCertificate(revokingCert.id, revocationReason.trim() || "Administrative revocation");
            toast.success(`Revoked credential ${revokingCert.credentialCode}.`);
            setRevokingCert(null);
            setRevocationReason("");
            await loadData();
        } catch (err: any) {
            toast.error(err.message || "Failed to revoke certificate.");
        } finally {
            setIsRevoking(false);
        }
    };

    const batchActions = (b: CertificateBatchRecord) => (
        <div className="flex items-center justify-end gap-1.5">
            {/* Download CSV Generation Report */}
            <button
                type="button"
                onClick={() => handleDownloadReport(b.id)}
                className="p-1.5 rounded-lg border border-black bg-white hover:bg-neutral-100 text-neutral-800 shadow-[1px_1px_0px_#000] cursor-pointer"
                title="Download Audit Report (CSV)"
            >
                <Download className="w-3.5 h-3.5" />
            </button>

            {/* View Item Errors */}
            {b.failedCount > 0 && (
                <button
                    type="button"
                    onClick={() => handleInspectErrors(b.id, b.title)}
                    disabled={loadingErrorsBatchId === b.id}
                    className="p-1.5 rounded-lg border border-black bg-red-50 hover:bg-red-100 text-red-700 shadow-[1px_1px_0px_#000] cursor-pointer"
                    title="Inspect Generation Errors"
                >
                    <FileText className="w-3.5 h-3.5" />
                </button>
            )}

            {/* Retry Failed */}
            {b.failedCount > 0 && (
                <button
                    type="button"
                    onClick={() => handleRetryBatch(b.id)}
                    className="p-1.5 rounded-lg border border-black bg-[#FDE047] hover:bg-[#ebd04e] text-black shadow-[1px_1px_0px_#000] cursor-pointer"
                    title="Retry Failed Recipients"
                >
                    <RotateCcw className="w-3.5 h-3.5" />
                </button>
            )}

            {/* Cancel active batch */}
            {(b.status === "processing" || b.status === "queued") && (
                <button
                    type="button"
                    onClick={() => handleCancelBatch(b.id)}
                    className="p-1.5 rounded-lg border border-black bg-red-100 hover:bg-red-200 text-red-800 shadow-[1px_1px_0px_#000] cursor-pointer"
                    title="Cancel Batch Processing"
                >
                    <XCircle className="w-3.5 h-3.5" />
                </button>
            )}
        </div>
    );
    const credentialActions = (c: CertificateItem) => (
        <NeoSelect
            variant="menu"
            triggerClassName="w-8 h-8 rounded-lg border-[1.5px] border-black"
            align="right"
            portal
            dropdownWidth={190}
            aria-label={`Actions for ${c.recipientName}`}
            triggerContent={<MoreVertical className="w-4 h-4 text-black" />}
            onChange={(action) => {
                if (action === "preview") setInspectCert(c);
                else if (action === "download") handleDownloadSingleCert(c.id);
                else if (action === "share") handleCopyVerifyLink(c.credentialCode);
                else if (action === "delete") setRevokingCert(c);
            }}
            options={[
                {
                    value: "preview",
                    label: "Preview",
                    icon: <Eye className="w-4 h-4 text-black" />,
                },
                {
                    value: "download",
                    label: "Download",
                    icon: <Download className="w-4 h-4 text-black" />,
                },
                {
                    value: "share",
                    label: "Share",
                    icon: <Share2 className="w-4 h-4 text-black" />,
                },
                {
                    value: "delete",
                    label: "Delete",
                    icon: <Trash2 className="w-4 h-4 text-red-600" />,
                    destructive: true,
                },
            ]}
        />
    );
    const email = (c: CertificateItem) => c.recipientEmail?.replace(/^@+/, "") || "student";
    const date = (value: string) => new Date(value).toLocaleDateString("en-GB");
    const copyCode = async (code: string) => {
        try {
            await navigator.clipboard.writeText(code);
            toast.success("Credential ID copied!");
        } catch {
            toast.error("Could not copy credential ID.");
        }
    };

    return (
        <div className="flex flex-col flex-1 min-h-0 min-w-0">
            {/* Sub-tabs header */}
            <div className="mx-3 mt-3 sm:mx-6 sm:mt-5 p-3 sm:p-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] shrink-0">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                <div className="grid grid-cols-2 lg:inline-flex gap-2">
                    <button
                        type="button"
                        onClick={() => setActiveSubTab("registry")}
                        className={`h-10 px-2 sm:px-4 rounded-xl border-2 border-black text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                            activeSubTab === "registry"
                                ? "bg-[#86EFAC] text-black shadow-[2px_2px_0px_#000]"
                                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                        }`}
                        title={
                            selectedEventLabel
                                ? `${formatEventCertificatesLabel(selectedEventLabel)} (${eventScopedCerts.length})`
                                : `All Certificates (${certificates.length})`
                        }
                    >
                        <span className="sm:hidden">All ({eventScopedCerts.length})</span>
                        <span className="hidden sm:inline">All Certificates ({eventScopedCerts.length})</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveSubTab("batches")}
                        className={`h-10 px-2 sm:px-4 rounded-xl border-2 border-black text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                            activeSubTab === "batches"
                                ? "bg-[#86EFAC] text-black shadow-[2px_2px_0px_#000]"
                                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                        }`}
                    >
                        <span className="sm:hidden">Batches ({eventScopedBatches.length})</span>
                        <span className="hidden sm:inline">Sent Batches ({eventScopedBatches.length})</span>
                    </button>
                </div>

                <div className="grid grid-cols-[1fr_1fr_auto] lg:flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleExportDataCsv}
                        disabled={activeRowCount === 0}
                        className="h-9 px-3 rounded-xl border-[1.5px] border-black bg-[#FAF8F5] hover:bg-[#FDE047] disabled:opacity-40 text-xs font-black text-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
                        title="Download current table data as CSV"
                    >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-black stroke-[2.3]" />
                        <span className="sm:hidden">CSV</span><span className="hidden sm:inline">Download CSV</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => void handleExportDataPdf()}
                        disabled={activeRowCount === 0 || exportingPdf}
                        className="h-9 px-3 rounded-xl border-[1.5px] border-black bg-[#FDE047] hover:bg-[#FDD835] disabled:opacity-40 text-xs font-black text-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
                        title="Download current table data as PDF"
                    >
                        <FileText className="w-3.5 h-3.5 text-black stroke-[2.3]" />
                        <span className="sm:hidden">{exportingPdf ? "Wait…" : "PDF"}</span><span className="hidden sm:inline">{exportingPdf ? "Generating PDF..." : "Download PDF"}</span>
                    </button>

                    <NeoSelect
                        value={selectedEventFilter}
                        onChange={setSelectedEventFilter}
                        options={filterDropdownOptions}
                        portal
                        align="right"
                        dropdownWidth={300}
                        aria-label="Filter certificates by event"
                        triggerClassName={`h-9 px-3 rounded-xl border-[1.5px] border-black text-xs font-black gap-1.5 shadow-[2px_2px_0px_#000] transition-colors ${
                            selectedEventLabel
                                ? "bg-[#E9D5FF] text-black hover:bg-[#DEC0FF]"
                                : "bg-white text-black hover:bg-neutral-100"
                        }`}
                        triggerContent={
                            <span
                                className="inline-flex items-center gap-1.5 max-w-[160px]"
                                title={selectedEventLabel ? `Filtered by: ${selectedEventLabel}` : "Filter by event"}
                            >
                                <Filter className="w-3.5 h-3.5 text-black shrink-0" />
                                <span className="whitespace-nowrap">Filter</span>
                            </span>
                        }
                    />
                </div>
                </div>
                {selectedEventLabel && <p className="mt-2 text-xs text-neutral-600 break-words">Filtered by: {selectedEventLabel}</p>}
                {activeSubTab === "registry" && (
                    <div className="mt-2.5 pt-2.5 border-t border-black/10 flex items-center gap-3">
                        <label className="h-10 w-full md:max-w-md rounded-xl bg-[#FAF8F5] border border-black/20 focus-within:border-black focus-within:bg-white px-3 flex items-center gap-2">
                            <Search className="w-4 h-4 text-neutral-500 shrink-0" />
                            <input type="search" aria-label="Search certificates" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search name, ID, or award..." className="min-w-0 w-full bg-transparent text-xs outline-none" />
                        </label>
                    </div>
                )}
            </div>

            {/* SUB-TAB 1: ISSUED CREDENTIALS REGISTRY */}
            {activeSubTab === "registry" && (
                <div className="mx-3 my-3 sm:mx-6 sm:my-5 flex-1 min-h-0 overflow-auto rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                    {loadingCerts ? (
                        <div className="p-12 text-center text-xs font-bold text-neutral-500">
                            Loading issued credentials...
                        </div>
                    ) : filteredCerts.length === 0 ? (
                        <div className="p-12 text-center text-xs font-bold text-neutral-500 border-2 border-dashed border-neutral-300 rounded-2xl">
                            No credentials found. Issue certificates from an event roster or template to populate this registry.
                        </div>
                    ) : (
                        <>
                        <div className="hidden md:block">
                            <table className="w-full text-left text-xs">
                                <thead className="sticky top-0 z-10">
                                    <tr className="border-b-2 border-black bg-[#FAF8F5] text-black">
                                        <th className="p-3 font-black">Credential ID</th>
                                        <th className="p-3 font-black">Recipient</th>
                                        <th className="p-3 font-black">Award Title</th>
                                        <th className="p-3 font-black">Event / Session</th>
                                        <th className="p-3 font-black">Date</th>
                                        <th className="p-3 font-black text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-neutral-200">
                                    {filteredCerts.map((c) => (
                                        <tr key={c.id} className="hover:bg-[#FAF8F5]/80 transition-colors">
                                            <td className="p-3 font-mono text-xs font-bold whitespace-nowrap text-black">
                                                <button type="button" onClick={() => void copyCode(c.credentialCode)} className="inline-flex items-center gap-1" title="Copy credential ID">{c.credentialCode}<Copy className="w-3 h-3 opacity-50" /></button>
                                            </td>
                                            <td className="p-3">
                                                <div className="font-black text-black">{c.recipientName}</div>
                                                <div className="text-[10px] text-neutral-500">{email(c)}</div>
                                            </td>
                                            <td className="p-3">
                                                <div className="font-bold text-black">{c.title}</div>
                                                <span className="px-1.5 py-0.5 text-[9px] font-black rounded uppercase bg-[#FAF8F5] border border-black/20">
                                                    {c.certificateType}
                                                </span>
                                            </td>
                                            <td className="p-3 font-medium text-neutral-700">
                                                {c.eventTitle || "Direct Issue"}
                                            </td>
                                            <td className="p-3 text-neutral-500 whitespace-nowrap">
                                                {date(c.issueDate)}
                                            </td>
                                            <td className="p-3 text-right">
                                                {credentialActions(c)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="md:hidden divide-y divide-black/10">
                            {filteredCerts.map((c) => (
                                <article key={c.id} className="p-3.5 min-w-0">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <button type="button" onClick={() => void copyCode(c.credentialCode)} title="Copy credential ID" className="px-2 py-0.5 rounded-md bg-[#FAF8F5] border border-black/20 font-mono text-[11px] font-bold whitespace-nowrap">{c.credentialCode}</button>
                                        <div className="flex items-center gap-2 ml-auto">
                                            <span className="text-xs text-neutral-500 whitespace-nowrap">{date(c.issueDate)}</span>
                                            {credentialActions(c)}
                                        </div>
                                    </div>
                                    <div className="mt-2 min-w-0">
                                        <div className="text-sm font-extrabold text-neutral-950 break-words">{c.recipientName}</div>
                                        <div className="text-xs text-neutral-500 truncate" title={email(c)}>{email(c)}</div>
                                    </div>
                                    <div className="mt-2.5 pt-2 border-t border-black/5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                        <span className="px-2 py-1 rounded-md bg-[#FAF8F5] border border-black/20 font-bold break-words max-w-full">{c.title}</span>
                                        <span className="px-2 py-1 rounded-md bg-[#86EFAC] border border-black/20 font-bold uppercase">{c.certificateType}</span>
                                        <span className="px-2 py-1 rounded-md bg-[#FAF8F5] border border-black/20 break-words max-w-full">{c.eventTitle || "Direct Issue"}</span>
                                    </div>
                                </article>
                            ))}
                        </div>
                        </>
                    )}
                </div>
            )}

            {/* SUB-TAB 2: BATCH ISSUANCE HISTORY */}
            {activeSubTab === "batches" && (
                <div className="mx-3 my-3 sm:mx-6 sm:my-5 flex-1 min-h-0 overflow-auto rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000]">
                    {eventScopedBatches.length === 0 ? (
                        <div className="p-12 text-center text-xs font-bold text-neutral-500 border-2 border-dashed border-neutral-300 rounded-2xl">
                            {selectedEventLabel
                                ? `No batches recorded for ${selectedEventLabel}.`
                                : "No batches recorded. When you issue event or bulk certificates, batch progress logs appear here."}
                        </div>
                    ) : (
                        <>
                        <div className="hidden md:block">
                            <table className="w-full text-left text-xs">
                                <thead className="sticky top-0 z-10">
                                    <tr className="border-b-2 border-black bg-[#FAF8F5] text-black">
                                        <th className="p-3 font-black">Batch Title</th>
                                        <th className="p-3 font-black">Event / Source</th>
                                        <th className="p-3 font-black">Template</th>
                                        <th className="p-3 font-black">Recipients</th>
                                        <th className="p-3 font-black">Status</th>
                                        <th className="p-3 font-black">Date</th>
                                        <th className="p-3 font-black text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-neutral-200">
                                    {eventScopedBatches.map((b) => (
                                        <tr key={b.id} className="hover:bg-[#FAF8F5]/80">
                                            <td className="p-3 font-black text-black">
                                                {b.title}
                                            </td>
                                            <td className="p-3 text-neutral-700">
                                                {b.eventTitle || b.issuanceSource.toUpperCase()}
                                            </td>
                                            <td className="p-3 text-neutral-600">
                                                {b.templateName || "Standard Design"} (v{b.templateVersion})
                                            </td>
                                            <td className="p-3 font-bold text-black">
                                                {b.successfulCount} / {b.totalRecipients} Issued
                                            </td>
                                            <td className="p-3">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border ${
                                                        b.status === "completed"
                                                            ? "bg-[#86EFAC] border-emerald-800 text-black"
                                                            : b.status === "processing"
                                                            ? "bg-blue-100 border-blue-400 text-blue-800"
                                                            : b.status === "cancelled"
                                                            ? "bg-neutral-200 border-neutral-400 text-neutral-700"
                                                            : "bg-red-100 border-red-400 text-red-800"
                                                    }`}
                                                >
                                                    {b.status}
                                                </span>
                                            </td>
                                            <td className="p-3 text-neutral-500 whitespace-nowrap">
                                                {new Date(b.createdAt).toLocaleDateString()}
                                            </td>
                                            <td className="p-3 text-right">
                                                {batchActions(b)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="md:hidden divide-y divide-black/10">
                            {eventScopedBatches.map((b) => (
                                <article key={b.id} className="p-3.5 text-xs space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <strong className="text-sm break-words">{b.title}</strong>
                                        <span className={`rounded-md border border-black/20 px-2 py-1 font-bold uppercase ${b.status === "completed" ? "bg-[#86EFAC]" : "bg-[#FAF8F5]"}`}>{b.status}</span>
                                    </div>
                                    <p className="break-words">{b.eventTitle || b.issuanceSource.toUpperCase()} · {b.templateName || "Standard Design"} (v{b.templateVersion})</p>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span>{b.successfulCount} / {b.totalRecipients} Issued · {date(b.createdAt)}</span>
                                        {batchActions(b)}
                                    </div>
                                </article>
                            ))}
                        </div>
                        </>
                    )}
                </div>
            )}

            {/* Inspect Certificate Modal */}
            <CertificateModal
                certificate={inspectCert}
                isOpen={Boolean(inspectCert)}
                onClose={() => setInspectCert(null)}
            />

            {/* Revoke Confirmation Modal */}
            {revokingCert && (
                <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
                    <div className="w-full max-w-md bg-white border-3 border-black rounded-2xl shadow-[6px_6px_0px_#000] p-6 space-y-4">
                        <div className="flex items-center justify-between border-b-2 border-black/10 pb-3">
                            <div className="flex items-center gap-2 text-red-600 font-black">
                                <AlertTriangle className="w-5 h-5" />
                                <span>Revoke Digital Credential</span>
                            </div>
                            <button
                                onClick={() => setRevokingCert(null)}
                                className="p-1 hover:bg-neutral-100 rounded-lg"
                            >
                                <X className="w-4 h-4 text-black" />
                            </button>
                        </div>

                        <p className="text-xs text-neutral-600 font-medium">
                            Are you sure you want to revoke credential{" "}
                            <strong className="text-black font-mono">{revokingCert.credentialCode}</strong> conferred to{" "}
                            <strong className="text-black">{revokingCert.recipientName}</strong>? Once revoked, public
                            verification will state the credential is void.
                        </p>

                        <div>
                            <label className="text-xs font-black text-black block mb-1">
                                Revocation Audit Reason
                            </label>
                            <input
                                type="text"
                                value={revocationReason}
                                onChange={(e) => setRevocationReason(e.target.value)}
                                placeholder="e.g. Administrative error, Attendance falsification"
                                className="w-full p-2 text-xs font-bold border-2 border-black rounded-xl bg-[#FAF8F5]"
                            />
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2">
                            <button
                                onClick={() => setRevokingCert(null)}
                                className="px-3 py-1.5 rounded-xl border-2 border-black bg-white text-xs font-bold"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleConfirmRevoke}
                                disabled={isRevoking}
                                className="px-4 py-1.5 rounded-xl border-2 border-black bg-red-500 hover:bg-red-600 text-white text-xs font-black shadow-[2px_2px_0px_#000]"
                            >
                                {isRevoking ? "Revoking..." : "Confirm Revocation"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Phase 14: Inspect Batch Errors Modal */}
            {inspectingErrorsBatch && (
                <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
                    <div className="w-full max-w-lg bg-white border-3 border-black rounded-2xl shadow-[6px_6px_0px_#000] p-6 space-y-4">
                        <div className="flex items-center justify-between border-b-2 border-black/10 pb-3">
                            <div className="flex items-center gap-2 text-red-600 font-black">
                                <AlertTriangle className="w-5 h-5" />
                                <span>Batch Generation Errors ({inspectingErrorsBatch.errors.length})</span>
                            </div>
                            <button
                                onClick={() => setInspectingErrorsBatch(null)}
                                className="p-1 hover:bg-neutral-100 rounded-lg cursor-pointer"
                            >
                                <X className="w-4 h-4 text-black" />
                            </button>
                        </div>

                        <div>
                            <p className="text-xs font-black text-black">
                                Batch: <span className="font-bold text-neutral-600">{inspectingErrorsBatch.title}</span>
                            </p>
                        </div>

                        <div className="max-h-60 overflow-y-auto space-y-2 divide-y divide-neutral-200">
                            {inspectingErrorsBatch.errors.length === 0 ? (
                                <p className="text-xs text-neutral-500 font-medium py-4 text-center">No individual error details recorded.</p>
                            ) : (
                                inspectingErrorsBatch.errors.map((err, idx) => (
                                    <div key={idx} className="pt-2 text-xs">
                                        <div className="flex items-center justify-between font-black text-black">
                                            <span>{err.recipientName || "Recipient"}</span>
                                            {err.email && <span className="text-[10px] text-neutral-500 font-mono">{err.email}</span>}
                                        </div>
                                        <p className="text-red-600 font-mono text-[11px] mt-0.5">{err.error || "Unknown render error"}</p>
                                        {err.timestamp && (
                                            <p className="text-[9px] text-neutral-400 mt-0.5">{new Date(err.timestamp).toLocaleString()}</p>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="flex items-center justify-between pt-3 border-t-2 border-black/10">
                            <button
                                type="button"
                                onClick={() => handleDownloadReport(inspectingErrorsBatch.batchId)}
                                className="px-3 py-1.5 rounded-xl border-2 border-black bg-white hover:bg-neutral-100 text-xs font-black flex items-center gap-1.5 shadow-[1px_1px_0px_#000] cursor-pointer"
                            >
                                <Download className="w-3.5 h-3.5" />
                                <span>Download CSV Report</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setInspectingErrorsBatch(null)}
                                className="px-4 py-1.5 rounded-xl border-2 border-black bg-[#FDE047] text-black text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* Cancel Batch Confirmation Modal */}
            {batchToCancel && (
                <div role="alertdialog" aria-modal="true" aria-label="Cancel Generation Batch" className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/70">
                    <div className="w-full max-w-md bg-white border-2 border-black rounded-2xl shadow-[6px_6px_0px_#000] p-5 space-y-4">
                        <h3 className="font-black text-black">Cancel Generation Batch</h3>
                        <p className="text-sm text-neutral-700">Are you sure you want to cancel this certificate issuance batch? Any pending or unprocessed certificates in this batch will be aborted.</p>
                        <div className="flex justify-end gap-2">
                            <button type="button" disabled={isCancellingBatch} onClick={() => setBatchToCancel(null)} className="px-3 py-2 rounded-xl border-2 border-black font-bold text-xs">Close</button>
                            <button type="button" disabled={isCancellingBatch} onClick={() => void handleConfirmCancelBatch()} className="px-3 py-2 rounded-xl border-2 border-black bg-red-500 text-white font-bold text-xs">{isCancellingBatch ? "Aborting…" : "Abort Batch"}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
