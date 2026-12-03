import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, ShieldCheck } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import type { Cell, Detail } from "../../../../shared/platformManagement/contracts";
import {
    executeManagementAction, getManagementPreviewUrl, loadManagementDetail, reauthenticateManagementAction,
} from "../adminManagementApi";
import { useAdminFilters } from "../adminFilterState";
import type { ManagementModule, ManagementWorkspace } from "../managementWorkspaces";
import { ManagementCharts } from "./ManagementCharts";
import { cellText, columnLabel, statusTone } from "./managementPresentation";
import { useManagementRequest } from "./useManagementRequest";

type Action = Detail["actions"][number];

export function ManagementRecord({ workspace, id }: { workspace: ManagementWorkspace; id: string }) {
    const { refreshTick, resolvedDark } = useAdminFilters();
    const location = useLocation();
    const base = `/admin/${workspace.id}`;
    const previous = (location.state as { directoryPath?: string } | null)?.directoryPath;
    const backTo = previous?.startsWith(base) ? previous : base;
    const fetchDetail = useCallback((signal: AbortSignal) => {
        void refreshTick;
        return loadManagementDetail(workspace.id, id, signal);
    }, [workspace.id, id, refreshTick]);
    const { data, error, reload } = useManagementRequest(fetchDetail);
    const [result, setResult] = useState("");
    const [selectedTab, setSelectedTab] = useState<string | null>(null);
    const [selectedAction, setSelectedAction] = useState<Action | null>(null);
    const tab = data?.tabs.find(({ title }) => title === selectedTab) ?? data?.tabs[0];

    return (
        <div className="pm-stack">
            <Link to={backTo} className="pm-back"><ArrowLeft size={15} aria-hidden="true" /> Back to {workspace.label}</Link>
            {result && <div role="status" className="pm-panel pm-result">{result}</div>}
            {!data && !error && <div role="status" className="pm-panel pm-message">Loading record…</div>}
            {error && <div role="alert" className="pm-panel pm-message pm-error">{error} <button type="button" className="pm-button" onClick={reload}>Retry</button></div>}
            {data && (
                <>
                    <header className="pm-panel pm-record-header">
                        <div className="pm-page-heading">
                            <h1>{data.title || id}</h1>
                            <p className="pm-record-id">{id}</p>
                        </div>
                        {data.status && <span className="pm-status" data-tone={statusTone(data.status)}>{data.status}</span>}
                    </header>
                    {(data.links.length > 0 || data.actions.length > 0) && (
                        <div className="pm-record-tools">
                            {data.links.length > 0 && (
                                <section className="pm-panel" aria-label="Related records">
                                    <h2>Related records</h2>
                                    <div className="pm-actions">
                                        {data.links.filter(({ path }) => /^\/admin(?:\/|$)/.test(path)).map(({ label, path }) => (
                                            <Link key={`${label}-${path}`} to={path} className="pm-button">
                                                {label} <ArrowUpRight size={13} aria-hidden="true" />
                                            </Link>
                                        ))}
                                    </div>
                                </section>
                            )}
                            {data.actions.length > 0 && (
                                <section className="pm-panel" aria-label="Administrative actions">
                                    <h2>Administrative actions</h2>
                                    <div className="pm-actions">
                                        {data.actions.map((action) => (
                                            <button key={action.id} type="button" className="pm-button" onClick={() => setSelectedAction(action)}>{action.label}</button>
                                        ))}
                                    </div>
                                </section>
                            )}
                        </div>
                    )}
                    {data.preview && <DocumentPreview key={data.version} module={workspace.id} id={id} version={data.version} pages={data.preview.pages} />}
                    {Boolean(data.charts?.length) && <ManagementCharts summary={{ kpis: [], charts: data.charts ?? [] }} dark={resolvedDark} compare={false} />}
                    {tab && (
                        <section className="pm-panel pm-record-tab">
                            <div className="pm-view-nav" role="group" aria-label="Record sections">
                                {data.tabs.map(({ title }) => (
                                    <button type="button" key={title} aria-pressed={tab.title === title} onClick={() => setSelectedTab(title)}>{title}</button>
                                ))}
                            </div>
                            <div className="pm-tab-body">
                                <h2>{tab.title}</h2>
                                <RecordRows rows={tab.rows} title={tab.title} />
                            </div>
                        </section>
                    )}
                    {selectedAction && (
                        <ManagementActionDialog
                            key={`${id}:${data.version}:${selectedAction.id}`}
                            module={workspace.id}
                            action={selectedAction}
                            record={data}
                            id={id}
                            onClose={() => setSelectedAction(null)}
                            onChanged={(message) => {
                                setSelectedAction(null);
                                setResult(message);
                                reload();
                            }}
                        />
                    )}
                </>
            )}
        </div>
    );
}

function RecordRows({ rows, title }: { rows: Record<string, Cell>[]; title: string }) {
    if (!rows.length) return <p className="pm-help">No records available.</p>;
    const row = rows[0];
    if (rows.length === 1) return <dl className="pm-record-fields">{Object.entries(row).map(([key, value]) => (
        <div key={key}><dt>{columnLabel(key)}</dt><dd>{cellText(value)}</dd></div>
    ))}</dl>;

    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    return (
        <div className="pm-table-scroll" tabIndex={0} aria-label={title} role="region">
            <table className="pm-table">
                <thead><tr>{columns.map((key) => <th scope="col" key={key}>{columnLabel(key)}</th>)}</tr></thead>
                <tbody>{rows.map((row, index) => (
                    <tr key={index}>{columns.map((key) => <td key={key}>{cellText(row[key])}</td>)}</tr>
                ))}</tbody>
            </table>
        </div>
    );
}

function DocumentPreview({ module, id, version, pages }: { module: ManagementModule; id: string; version: string; pages: number }) {
    const [page, setPage] = useState(1);
    const [failedPage, setFailedPage] = useState<number | null>(null);
    const [loadedPage, setLoadedPage] = useState<number | null>(null);

    if (pages < 1) return null;
    return (
        <section className="pm-panel pm-preview" aria-label="Document preview">
            <div className="pm-section-heading">
                <h2>Document preview</h2>
                <div className="pm-actions">
                    <button type="button" className="pm-button" aria-label="Previous preview page" disabled={page === 1}
                        onClick={() => setPage((current) => current - 1)}><ChevronLeft aria-hidden="true" size={15} /></button>
                    <span>{page} of {pages}</span>
                    <button type="button" className="pm-button" aria-label="Next preview page" disabled={page === pages}
                        onClick={() => setPage((current) => current + 1)}><ChevronRight aria-hidden="true" size={15} /></button>
                </div>
            </div>
            {failedPage !== page && loadedPage !== page && <p className="pm-help" role="status">Loading preview page…</p>}
            {failedPage === page && <p className="pm-error" role="alert">This preview page is unavailable.</p>}
            <img
                key={page}
                hidden={failedPage === page || loadedPage !== page}
                src={getManagementPreviewUrl(module, id, version, page)}
                alt={`Rendered document preview page ${page}`}
                referrerPolicy="no-referrer"
                onLoad={() => setLoadedPage(page)}
                onError={() => setFailedPage(page)}
            />
        </section>
    );
}

interface DialogProps {
    module: ManagementModule;
    action: Action;
    record: Detail;
    id: string;
    onClose: () => void;
    onChanged: (message: string) => void;
}

function ManagementActionDialog({ module, action, record, id, onClose, onChanged }: DialogProps) {
    const dialog = useRef<HTMLDialogElement>(null);
    const busy = useRef(false);
    const [working, setWorking] = useState(false);
    const [error, setError] = useState("");
    const [checklist, setChecklist] = useState<string[]>([]);

    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => element?.close();
    }, []);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy.current) return;
        const form = event.currentTarget;
        const fields = new FormData(form);
        const version = record.version;
        const confirmation = String(fields.get("confirmation") ?? "");
        const reason = String(fields.get("reason") ?? "").trim();
        if (confirmation !== id || reason.length < 5 || checklist.length !== (action.checklist?.length ?? 0)) {
            setError("Enter the matching record ID, provide a reason and complete the review checklist.");
            return;
        }

        busy.current = true;
        setWorking(true);
        setError("");
        try {
            const auth = reauthenticateManagementAction(module, id, {
                action: action.id,
                version,
                password: String(fields.get("password") ?? ""),
                code: String(fields.get("code") ?? ""),
            });
            (form.elements.namedItem("password") as HTMLInputElement).value = "";
            (form.elements.namedItem("code") as HTMLInputElement).value = "";
            const { proof } = await auth;
            const outcome = await executeManagementAction(module, id, action.id, { version, reason, checklist, confirmation, proof });
            onChanged(outcome?.message ?? "Administrative action completed.");
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to complete this action.");
        } finally {
            busy.current = false;
            setWorking(false);
        }
    }

    return (
        <dialog ref={dialog} aria-labelledby="pm-action-title" className="pm-dialog" onCancel={(event) => {
            event.preventDefault();
            if (!busy.current) onClose();
        }}>
            <form onSubmit={(event) => void submit(event)}>
                <div className="pm-section-heading">
                    <h2 id="pm-action-title">{action.label}</h2>
                    <ShieldCheck size={19} aria-hidden="true" />
                </div>
                <dl className="pm-record-fields">
                    <div><dt>Target record</dt><dd>{record.title}</dd></div>
                    <div><dt>Current status</dt><dd>{cellText(record.status)}</dd></div>
                </dl>
                <p className="pm-impact">{action.impact}</p>
                {Boolean(action.checklist?.length) && (
                    <fieldset className="pm-checklist" disabled={working}>
                        <legend>Review checklist</legend>
                        {action.checklist?.map((item) => (
                            <label key={item}><input type="checkbox" checked={checklist.includes(item)} onChange={({ target }) => {
                                setChecklist((before) => target.checked ? [...before, item] : before.filter((value) => value !== item));
                            }} required /> {item}</label>
                        ))}
                    </fieldset>
                )}
                <label>Reason<input name="reason" required minLength={5} maxLength={240} disabled={working} /></label>
                <label>Confirm record ID <code>{id}</code><input name="confirmation" autoComplete="off" required disabled={working} /></label>
                <label>Administrator password<input type="password" name="password" autoComplete="current-password" required disabled={working} /></label>
                <label>Authenticator code<input name="code" type="text" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required disabled={working} /></label>
                {error && <p role="alert" className="pm-error">{error}</p>}
                <div className="pm-actions pm-confirm-actions">
                    <button type="button" className="pm-button" disabled={working} onClick={onClose}>Cancel</button>
                    <button type="submit" className="pm-button pm-primary" disabled={working}>{working ? "Applying…" : "Confirm action"}</button>
                </div>
            </form>
        </dialog>
    );
}
