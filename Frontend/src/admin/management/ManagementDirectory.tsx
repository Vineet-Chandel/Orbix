import { useCallback, useEffect, useState } from "react";
import { ArrowDownToLine, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import type { Filters } from "../../../../shared/platformManagement/contracts";
import { exportManagementRecords, loadManagementRecords } from "../adminManagementApi";
import { useAdminFilters } from "../adminFilterState";
import { formatAdminTimestamp } from "../adminTheme";
import { managementRecordPath, type ManagementWorkspace } from "../managementWorkspaces";
import { cellText, columnLabel, statusTone } from "./managementPresentation";
import { useManagementRequest } from "./useManagementRequest";

interface Props {
    workspace: ManagementWorkspace;
    view: string;
    title: string;
}

export function ManagementDirectory({ workspace, view, title }: Props) {
    const { filters: { timezone }, refreshTick } = useAdminFilters();
    const [params, setParams] = useSearchParams();
    const location = useLocation();
    const directoryPath = `${location.pathname}${location.search}`;
    const query = params.get("search") ?? "";
    const [searchDraft, setSearchDraft] = useState({ origin: query, value: query });
    const draft = searchDraft.origin === query ? searchDraft.value : query;
    const [hidden, setHidden] = useState<string[]>([]);
    const [exportState, setExportState] = useState<"idle" | "working" | "done" | "failed">("idle");
    const [exportMessage, setExportMessage] = useState("");
    const page = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
    const limit = [25, 50, 100].includes(Number(params.get("limit"))) ? Number(params.get("limit")) : 25;
    const canSortRank = workspace.id === "leaderboards" && view !== "excluded";
    const requestedSort = params.get("sort");
    const sort: Filters["sort"] = requestedSort === "title" || requestedSort === "status" || requestedSort === "created"
        ? requestedSort
        : canSortRank ? "rank" : "created";
    const requestedDirection = params.get("direction");
    const direction = requestedDirection === "asc" || requestedDirection === "desc" ? requestedDirection : sort === "rank" ? "asc" : "desc";
    const status = params.get("status") ?? "";
    const group = params.get("group") ?? "";
    const from = params.get("from");
    const to = params.get("to");
    const currentFilters: Filters = {
        search: query, status, group, view, from, to,
        sort, direction, page, limit,
    };

    useEffect(() => {
        if (draft.trim() === query) return;
        const timer = setTimeout(() => {
            setParams((previous) => {
                const next = new URLSearchParams(previous);
                if (draft.trim()) next.set("search", draft.trim());
                else next.delete("search");
                next.delete("page");
                return next;
            }, { replace: true });
        }, 300);
        return () => clearTimeout(timer);
    }, [draft, query, setParams]);

    const fetchRows = useCallback((signal: AbortSignal) => {
        void refreshTick;
        return loadManagementRecords(workspace.id, {
            search: query, status, group, view, from, to,
            sort, direction, page, limit,
        }, signal);
    }, [workspace.id, query, status, group, view, from, to, sort, direction, page, limit, refreshTick]);
    const { data, error, reload } = useManagementRequest(fetchRows);
    const columns = [...new Set(data?.rows.flatMap(({ fields }) => Object.keys(fields)) ?? [])];
    const visible = columns.filter((key) => !hidden.includes(key));
    const groups = [...new Set(data?.rows.map((row) => row.group).filter(Boolean) ?? [])];
    const statuses = [...new Set(data?.rows.map((row) => row.status).filter(Boolean) ?? [])];

    function setFilter(key: string, value: string) {
        setParams((previous) => {
            const next = new URLSearchParams(previous);
            if (value) next.set(key, value);
            else next.delete(key);
            if (key !== "page") next.delete("page");
            return next;
        });
    }

    function sortBy(column: Filters["sort"]) {
        setParams((previous) => {
            const next = new URLSearchParams(previous);
            next.set("sort", column);
            next.set("direction", sort === column ? (direction === "asc" ? "desc" : "asc") : column === "rank" ? "asc" : "desc");
            next.delete("page");
            return next;
        });
    }

    async function exportRecords() {
        setExportState("working");
        try {
            const truncated = await exportManagementRecords(workspace.id, currentFilters);
            setExportMessage(truncated ? "CSV download started with the first 500 matching records." : "CSV download started.");
            setExportState("done");
        } catch (caught) {
            setExportMessage(caught instanceof Error ? caught.message : "Unable to export this directory.");
            setExportState("failed");
        }
    }

    const sortLabel = (column: Filters["sort"]) => {
        if (sort !== column) return "none";
        return direction === "asc" ? "ascending" : "descending";
    };

    const rankKey = view === "institutions" ? "Institution rank" : "Global rank";
    return (
        <section className="pm-panel pm-directory" aria-labelledby="pm-directory-title">
            <div className="pm-section-heading">
                <h2 id="pm-directory-title">{title}</h2>
                <div className="pm-actions">
                    {columns.length > 0 && (
                        <details className="pm-column-picker">
                            <summary className="pm-button">Columns</summary>
                            <div className="pm-panel">
                                {columns.map((key) => (
                                    <label key={key}>
                                        <input type="checkbox" checked={!hidden.includes(key)} onChange={({ target }) => {
                                            setHidden((current) => target.checked ? current.filter((name) => name !== key) : [...current, key]);
                                        }} />
                                        {columnLabel(key)}
                                    </label>
                                ))}
                            </div>
                        </details>
                    )}
                    <button className="pm-button" type="button" disabled={exportState === "working" || !data || draft.trim() !== query} onClick={() => void exportRecords()}>
                        <ArrowDownToLine aria-hidden="true" size={14} />
                        {exportState === "working" ? "Exporting…" : "Export CSV"}
                    </button>
                </div>
            </div>
            {exportState === "done" && <p className="pm-help" role="status">{exportMessage}</p>}
            {exportState === "failed" && <p className="pm-error" role="alert">{exportMessage}</p>}
            <div className="pm-filters">
                <label className="pm-search">
                    <span>Search records</span>
                    <span>
                        <Search aria-hidden="true" size={15} />
                        <input value={draft} type="search" maxLength={100} placeholder="Name or identifier" onChange={({ target }) => setSearchDraft({ origin: query, value: target.value })} />
                    </span>
                </label>
                <label>Status<input key={status} defaultValue={status} list="pm-status-options" placeholder="Any status"
                    maxLength={64} onBlur={({ target }) => { if (target.value.trim() !== status) setFilter("status", target.value.trim()); }} /></label>
                <datalist id="pm-status-options">{statuses.map((value) => <option key={value} value={value} />)}</datalist>
                <label>Group<input key={group} defaultValue={group} list="pm-group-options" placeholder="Any group"
                    maxLength={120} onBlur={({ target }) => { if (target.value.trim() !== group) setFilter("group", target.value.trim()); }} /></label>
                <datalist id="pm-group-options">{groups.map((value) => <option key={value} value={value} />)}</datalist>
                <label>From (UTC)<input type="date" value={from ?? ""} max={to ?? undefined} onChange={({ target }) => setFilter("from", target.value)} /></label>
                <label>Through (UTC)<input type="date" value={to ?? ""} min={from ?? undefined} onChange={({ target }) => setFilter("to", target.value)} /></label>
            </div>
            {error && <p className="pm-message pm-error" role="alert">{error} <button className="pm-button" type="button" onClick={reload}>Retry</button></p>}
            {!data && !error && <div className="pm-message" role="status">Loading records…</div>}
            {data?.rows.length === 0 && (
                <p className="pm-message">No records match these filters. <Link to={location.pathname}>Clear filters</Link></p>
            )}
            {Boolean(data?.rows.length) && (
                <div className="pm-table-scroll" tabIndex={0} role="region" aria-label={title}>
                    <table className="pm-table">
                        <thead>
                            <tr>
                                <th scope="col" aria-sort={sortLabel("title")}><button type="button" onClick={() => sortBy("title")}>Record</button></th>
                                <th scope="col">Group</th>
                                <th scope="col" aria-sort={sortLabel("status")}><button type="button" onClick={() => sortBy("status")}>Status</button></th>
                                {visible.map((key) => canSortRank && key === rankKey
                                    ? <th scope="col" key={key} aria-sort={sortLabel("rank")}><button type="button" onClick={() => sortBy("rank")}>{columnLabel(key)}</button></th>
                                    : <th scope="col" key={key}>{columnLabel(key)}</th>)}
                                <th scope="col" aria-sort={sortLabel("created")}><button type="button" onClick={() => sortBy("created")}>Recorded</button></th>
                            </tr>
                        </thead>
                        <tbody>
                            {data?.rows.map((row) => (
                                <tr key={row.id}>
                                    <th scope="row">
                                        <Link to={managementRecordPath(workspace.id, row.id)} state={{ directoryPath }}>
                                            {row.title || row.id}
                                        </Link>
                                        {row.title && <small>{row.id}</small>}
                                    </th>
                                    <td>{cellText(row.group)}</td>
                                    <td><span className="pm-status" data-tone={statusTone(row.status)}>{cellText(row.status)}</span></td>
                                    {visible.map((key) => <td key={key}>{cellText(row.fields[key])}</td>)}
                                    <td>{row.created ? <time dateTime={row.created}>{formatAdminTimestamp(row.created, timezone)}</time> : "—"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <footer className="pm-directory-footer">
                <div className="pm-help">{data ? `${data.rows.length} records on this page` : ""}</div>
                <div className="pm-actions" aria-label="Pagination">
                    <label>Rows <select value={limit} onChange={({ target }) => setFilter("limit", target.value)}>
                        <option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
                    </select></label>
                    <button type="button" className="pm-button" title="Previous page" aria-label="Previous page" disabled={page <= 1}
                        onClick={() => setFilter("page", String(page - 1))}><ChevronLeft aria-hidden="true" size={15} /></button>
                    <span>Page {page}</span>
                    <button type="button" className="pm-button" title="Next page" aria-label="Next page" disabled={!data?.hasMore || page >= 1000}
                        onClick={() => setFilter("page", String(page + 1))}><ChevronRight aria-hidden="true" size={15} /></button>
                </div>
            </footer>
        </section>
    );
}
