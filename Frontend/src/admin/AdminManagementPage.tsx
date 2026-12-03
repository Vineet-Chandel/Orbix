import { useCallback } from "react";
import { NavLink, useParams } from "react-router-dom";
import { loadManagementSummary } from "./adminManagementApi";
import { useAdminFilters } from "./adminFilterState";
import { formatAdminTimestamp } from "./adminTheme";
import { resolveManagementPage, type ManagementWorkspace } from "./managementWorkspaces";
import { ManagementCharts } from "./management/ManagementCharts";
import { ManagementDirectory } from "./management/ManagementDirectory";
import { ManagementRecord } from "./management/ManagementRecord";
import { useManagementRequest } from "./management/useManagementRequest";
import "./management/management.css";

export default function AdminManagementPage({ workspace }: { workspace: ManagementWorkspace }) {
    const { "*": route = "" } = useParams();
    const { resolvedDark } = useAdminFilters();
    const page = resolveManagementPage(workspace, route);
    const base = `/admin/${workspace.id}`;

    return (
        <div className="pm-workspace pm-stack" data-dark={resolvedDark}>
            {page.kind === "detail" && <ManagementRecord key={page.id} workspace={workspace} id={page.id} />}
            {page.kind === "directory" && (
                <>
                    <DirectoryHeading workspace={workspace} showSummary={!page.view} />
                    {Object.keys(workspace.views).length > 0 && (
                        <nav className="pm-view-nav" aria-label={`${workspace.label} views`}>
                            <NavLink to={base} end>Overview</NavLink>
                            {Object.entries(workspace.views).map(([name, label]) => <NavLink key={name} to={`${base}/${name}`} end>{label}</NavLink>)}
                        </nav>
                    )}
                    <ManagementDirectory key={page.view} workspace={workspace} view={page.view} title={page.title} />
                </>
            )}
            {page.kind === "unavailable" && (
                <section className="pm-panel pm-message">
                    <h1>Management page unavailable</h1>
                    <NavLink to={base}>Go to {workspace.label}</NavLink>
                </section>
            )}
        </div>
    );
}

function DirectoryHeading({ workspace, showSummary }: { workspace: ManagementWorkspace; showSummary: boolean }) {
    const { filters, refreshTick, resolvedDark } = useAdminFilters();
    const load = useCallback((signal: AbortSignal) => {
        void refreshTick;
        return showSummary ? loadManagementSummary(workspace.id, filters, signal) : Promise.resolve(null);
    }, [workspace.id, showSummary, filters, refreshTick]);
    const { data, error, reload } = useManagementRequest(load);

    return (
        <>
            <header className="pm-page-heading pm-section-heading">
                <div><h1>{workspace.label}</h1><p>{workspace.description}</p></div>
                {data?.asOf && <p className="pm-freshness">Analytics refreshed <time dateTime={data.asOf}>{formatAdminTimestamp(data.asOf, filters.timezone)}</time></p>}
            </header>
            {showSummary && error && <div className="pm-panel pm-message pm-error" role="alert">{error} <button type="button" className="pm-button" onClick={reload}>Retry analytics</button></div>}
            {showSummary && !data && !error && <div className="pm-panel pm-message" role="status">Loading analytics…</div>}
            {data && <ManagementCharts summary={data} dark={resolvedDark} compare={filters.compare} />}
        </>
    );
}
