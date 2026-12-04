import React, { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import {
    Search,
    Download,
    ArrowUpDown,
    ArrowUp,
    ArrowDown,
    ChevronLeft,
    ChevronRight,
    Users,
    CheckCircle2,
    Clock,
    FileText,
    ExternalLink,
    AlertCircle,
} from "lucide-react";
import {
    fetchEventRegistrants,
    downloadEventRegistrantsCsv,
    type EventRegistrantRow,
} from "../../../api/clubAnalyticsApi";
import { NeoSelect } from "../../../components/NeoSelect";
import { useToast } from "../../../context/ToastContext";
import {
    formatEventDateInTimezone,
    getRegistrationStatusMeta,
} from "./analyticsFormatters";

interface EventRegistrantsTableProps {
    eventId: string;
    clubId?: string;
    timezone?: string;
    isTeamEvent?: boolean;
}

type SortField = "registeredAt" | "applicantName" | "status" | "checkedInAt";

export const EventRegistrantsTable: React.FC<EventRegistrantsTableProps> = ({
    eventId,
    clubId,
    timezone = "Asia/Kolkata",
    isTeamEvent = false,
}) => {
    const toast = useToast();

    const [rows, setRows] = useState<EventRegistrantRow[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [limit, setLimit] = useState(15);

    const [searchInput, setSearchInput] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [attendanceFilter, setAttendanceFilter] = useState("all");
    const [sortBy, setSortBy] = useState<SortField>("registeredAt");
    const [sortOrder, setSortOrder] = useState<"ASC" | "DESC">("DESC");

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [exporting, setExporting] = useState(false);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchInput);
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [searchInput]);

    useEffect(() => {
        setPage(1);
    }, [eventId, statusFilter, attendanceFilter, limit, sortBy, sortOrder]);

    const loadRegistrants = useCallback(async (signal?: AbortSignal) => {
        if (!eventId) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetchEventRegistrants(
                eventId,
                {
                    clubId,
                    page,
                    limit,
                    search: debouncedSearch,
                    status: statusFilter,
                    attendance: attendanceFilter,
                    sortBy,
                    sortOrder,
                },
                signal
            );
            setRows(res.registrants || []);
            setTotal(res.total || 0);
            setTotalPages(Math.max(1, res.totalPages || 1));
        } catch (err: any) {
            if (err?.name === "AbortError") return;
            setError(err?.message || "Failed to load registrant details.");
        } finally {
            setLoading(false);
        }
    }, [eventId, clubId, page, limit, debouncedSearch, statusFilter, attendanceFilter, sortBy, sortOrder]);

    useEffect(() => {
        const controller = new AbortController();
        void loadRegistrants(controller.signal);
        return () => controller.abort();
    }, [loadRegistrants]);

    const handleToggleSort = (field: SortField) => {
        if (sortBy === field) {
            setSortOrder((prev) => (prev === "DESC" ? "ASC" : "DESC"));
        } else {
            setSortBy(field);
            setSortOrder(field === "applicantName" ? "ASC" : "DESC");
        }
    };

    const handleExportCsv = async () => {
        try {
            setExporting(true);
            await downloadEventRegistrantsCsv(eventId, {
                clubId,
                search: debouncedSearch,
                status: statusFilter,
                attendance: attendanceFilter,
            });
            toast.success("Event registrant CSV exported.");
        } catch (err: any) {
            toast.error(err?.message || "Failed to export registrant CSV.");
        } finally {
            setExporting(false);
        }
    };

    const renderSortIcon = (field: SortField) => {
        if (sortBy !== field) return <ArrowUpDown className="w-3 h-3 text-neutral-400" />;
        return sortOrder === "ASC" ? (
            <ArrowUp className="w-3 h-3 text-black" />
        ) : (
            <ArrowDown className="w-3 h-3 text-black" />
        );
    };

    const showTeamColumn = isTeamEvent || rows.some((r) => Boolean(r.teamName));
    const showAcademicColumn = rows.some((r) => Boolean(r.department || r.yearOfStudy));

    return (
        <section
            aria-label="Registrant Details"
            className="p-5 sm:p-6 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4"
        >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b-2 border-black/10">
                <div>
                    <h3 className="text-base font-semibold text-black">Registrant Details</h3>
                    <p className="text-xs font-medium text-neutral-600">
                        Authorized participant roster showing registration, check-in, and form submission status.
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleExportCsv}
                        disabled={exporting || total === 0}
                        className="px-3.5 py-2 rounded-xl bg-[#a2ff86] hover:bg-[#8ee673] disabled:opacity-50 disabled:cursor-not-allowed text-black text-xs font-black border-2 border-black shadow-[2px_2px_0px_#000] inline-flex items-center gap-1.5 cursor-pointer transition-transform active:translate-x-[1px] active:translate-y-[1px]"
                    >
                        <Download className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>{exporting ? "Exporting..." : "Export CSV"}</span>
                    </button>
                </div>
            </div>

            {/* Search & Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                <div className="relative lg:col-span-5">
                    <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 stroke-[2.5]" />
                    <input
                        type="text"
                        aria-label="Search registrants"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Search by name, @handle, pass code, team..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl border-2 border-black bg-[#FAF6EE] focus:bg-white text-xs font-bold text-black focus:outline-none"
                    />
                </div>

                <div className="lg:col-span-3">
                    <NeoSelect
                        value={statusFilter}
                        onChange={setStatusFilter}
                        size="sm"
                        options={[
                            { value: "all", label: "All Statuses" },
                            { value: "registered", label: "Confirmed" },
                            { value: "attended", label: "Checked-In" },
                            { value: "pending", label: "Pending Review" },
                            { value: "waitlisted", label: "Waitlisted" },
                            { value: "cancelled", label: "Withdrawn" },
                            { value: "rejected", label: "Rejected" },
                        ]}
                    />
                </div>

                <div className="lg:col-span-2">
                    <NeoSelect
                        value={attendanceFilter}
                        onChange={setAttendanceFilter}
                        size="sm"
                        options={[
                            { value: "all", label: "All Attendance" },
                            { value: "checked_in", label: "Checked-In Only" },
                            { value: "not_checked_in", label: "Not Checked-In" },
                        ]}
                    />
                </div>

                <div className="lg:col-span-2">
                    <NeoSelect
                        value={String(limit)}
                        onChange={(val) => setLimit(Number(val) || 15)}
                        size="sm"
                        options={[
                            { value: "10", label: "10 / page" },
                            { value: "15", label: "15 / page" },
                            { value: "25", label: "25 / page" },
                            { value: "50", label: "50 / page" },
                        ]}
                    />
                </div>
            </div>

            {/* Table Content */}
            {error ? (
                <div
                    role="alert"
                    className="p-6 rounded-xl bg-rose-50 border-2 border-black flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-900">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{error}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => void loadRegistrants()}
                        className="px-3 py-1.5 rounded-lg bg-white border-2 border-black text-xs font-black shadow-[1.5px_1.5px_0px_#000] cursor-pointer self-start sm:self-auto"
                    >
                        Retry
                    </button>
                </div>
            ) : loading ? (
                <div className="space-y-2.5 py-2" aria-busy="true" aria-label="Loading registrants">
                    {Array.from({ length: 5 }).map((_, idx) => (
                        <div
                            key={idx}
                            className="h-12 rounded-xl bg-neutral-100 border border-black/15 animate-pulse"
                        />
                    ))}
                </div>
            ) : rows.length === 0 ? (
                <div className="p-10 rounded-xl border-2 border-dashed border-neutral-300 text-center space-y-2">
                    <Users className="w-8 h-8 text-neutral-400 mx-auto" />
                    <h4 className="text-sm font-semibold text-black">No matching registrants</h4>
                    <p className="text-xs font-medium text-neutral-500 max-w-sm mx-auto">
                        {debouncedSearch || statusFilter !== "all" || attendanceFilter !== "all"
                            ? "Try adjusting your search query or filters to view participants."
                            : "Registrants will appear here once participants sign up for this event."}
                    </p>
                </div>
            ) : (
                <>
                    <div className="overflow-x-auto rounded-xl border-2 border-black">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-[#FAF6EE] border-b-2 border-black">
                                    <th className="py-2.5 px-3 font-black text-black">
                                        <button
                                            type="button"
                                            onClick={() => handleToggleSort("applicantName")}
                                            className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                                        >
                                            <span>Participant</span>
                                            {renderSortIcon("applicantName")}
                                        </button>
                                    </th>
                                    <th className="py-2.5 px-3 font-black text-black">
                                        <button
                                            type="button"
                                            onClick={() => handleToggleSort("registeredAt")}
                                            className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                                        >
                                            <span>Registered</span>
                                            {renderSortIcon("registeredAt")}
                                        </button>
                                    </th>
                                    <th className="py-2.5 px-3 font-black text-black">
                                        <button
                                            type="button"
                                            onClick={() => handleToggleSort("status")}
                                            className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                                        >
                                            <span>Status</span>
                                            {renderSortIcon("status")}
                                        </button>
                                    </th>
                                    <th className="py-2.5 px-3 font-black text-black">
                                        <button
                                            type="button"
                                            onClick={() => handleToggleSort("checkedInAt")}
                                            className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                                        >
                                            <span>Check-In</span>
                                            {renderSortIcon("checkedInAt")}
                                        </button>
                                    </th>
                                    <th className="py-2.5 px-3 font-black text-black">Form</th>
                                    {showAcademicColumn && (
                                        <th className="py-2.5 px-3 font-black text-black">Academic</th>
                                    )}
                                    {showTeamColumn && (
                                        <th className="py-2.5 px-3 font-black text-black">Team</th>
                                    )}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-black/10 font-medium">
                                {rows.map((r) => {
                                    const statusMeta = getRegistrationStatusMeta(r.status);
                                    return (
                                        <tr key={r.id} className="hover:bg-[#FAF6EE]/60 transition-colors">
                                            <td className="py-3 px-3">
                                                <div className="font-black text-black">{r.participantName}</div>
                                                <div className="flex items-center gap-2 text-[11px] text-neutral-600 mt-0.5 flex-wrap">
                                                    {r.username && (
                                                        <Link
                                                            to={`/profile/${r.username}`}
                                                            className="font-bold text-sky-800 hover:underline inline-flex items-center gap-0.5"
                                                        >
                                                            <span>@{r.username}</span>
                                                            <ExternalLink className="w-2.5 h-2.5" />
                                                        </Link>
                                                    )}
                                                    {r.institutionName && (
                                                        <span className="truncate max-w-[180px] text-neutral-500">
                                                            · {r.institutionName}
                                                        </span>
                                                    )}
                                                </div>
                                            </td>

                                            <td className="py-3 px-3 whitespace-nowrap text-neutral-700">
                                                {formatEventDateInTimezone(r.registeredAt, timezone, true)}
                                            </td>

                                            <td className="py-3 px-3 whitespace-nowrap">
                                                <span
                                                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border border-black ${statusMeta.bgClass}`}
                                                >
                                                    {statusMeta.label}
                                                </span>
                                            </td>

                                            <td className="py-3 px-3 whitespace-nowrap">
                                                {r.status === "attended" ? (
                                                    <div className="inline-flex items-center gap-1.5 text-emerald-900 font-bold">
                                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                                        <span>
                                                            {r.checkedInAt
                                                                ? formatEventDateInTimezone(r.checkedInAt, timezone, true)
                                                                : "Checked-In"}
                                                        </span>
                                                    </div>
                                                ) : r.status === "cancelled" ? (
                                                    <span className="text-neutral-400">Withdrawn</span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 text-neutral-500">
                                                        <Clock className="w-3 h-3" />
                                                        Pending
                                                    </span>
                                                )}
                                            </td>

                                            <td className="py-3 px-3 whitespace-nowrap">
                                                {r.formSubmitted ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-black/25 text-[10px] font-black">
                                                        <FileText className="w-3 h-3" />
                                                        <span>
                                                            Submitted{r.formVersionNumber ? ` v${r.formVersionNumber}` : ""}
                                                        </span>
                                                    </span>
                                                ) : (
                                                    <span className="text-[11px] text-neutral-400 font-bold">
                                                        No Form Data
                                                    </span>
                                                )}
                                            </td>

                                            {showAcademicColumn && (
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    {r.department || r.yearOfStudy ? (
                                                        <div className="text-[11px] text-neutral-700">
                                                            <span className="font-bold text-black">
                                                                {r.department || "—"}
                                                            </span>
                                                            {r.yearOfStudy && (
                                                                <span className="text-neutral-500 ml-1">
                                                                    · {r.yearOfStudy}
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-neutral-400">—</span>
                                                    )}
                                                </td>
                                            )}

                                            {showTeamColumn && (
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    {r.teamName ? (
                                                        <div>
                                                            <span className="font-black text-black">{r.teamName}</span>
                                                            {r.teamRole && (
                                                                <span className="ml-1.5 text-[10px] font-bold uppercase text-neutral-500">
                                                                    ({r.teamRole})
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-neutral-400">Individual</span>
                                                    )}
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination Footer */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 text-xs font-bold text-neutral-600">
                        <span>
                            Showing {(page - 1) * limit + 1}–{Math.min(page * limit, total)} of {total} registrant
                            {total === 1 ? "" : "s"}
                        </span>

                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                disabled={page <= 1}
                                aria-label="Previous page"
                                className="px-3 py-1.5 rounded-xl bg-white hover:bg-neutral-100 disabled:opacity-40 disabled:cursor-not-allowed border-2 border-black text-black font-black shadow-[1.5px_1.5px_0px_#000] inline-flex items-center gap-1 cursor-pointer"
                            >
                                <ChevronLeft className="w-3.5 h-3.5" />
                                <span>Prev</span>
                            </button>

                            <span className="px-2.5 py-1 rounded-lg bg-[#FAF6EE] border border-black text-black font-black">
                                Page {page} / {totalPages}
                            </span>

                            <button
                                type="button"
                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                disabled={page >= totalPages}
                                aria-label="Next page"
                                className="px-3 py-1.5 rounded-xl bg-white hover:bg-neutral-100 disabled:opacity-40 disabled:cursor-not-allowed border-2 border-black text-black font-black shadow-[1.5px_1.5px_0px_#000] inline-flex items-center gap-1 cursor-pointer"
                            >
                                <span>Next</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>
                </>
            )}
        </section>
    );
};
