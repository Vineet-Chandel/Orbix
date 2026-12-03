import { useCallback, useEffect, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { Download, MessageSquare, Plus, Shield, UserCheck } from "lucide-react";
import {
    SUPPORT_CATEGORIES,
    type SupportPriority,
    type SupportStatus,
} from "../../../../shared/adminBusiness/contracts";
import { useAdminAuth } from "../adminAuthState";
import { useAdminFilters } from "../adminFilterState";
import { AdminKpiCard } from "../components/AdminKpiCard";
import {
    addSupportInternalNoteAction,
    assignSupportTicketAction,
    claimSupportTicketAction,
    exportSupportTicketsCsvFile,
    fetchSupportIntelligence,
    fetchSupportOverview,
    fetchSupportSettings,
    fetchSupportTicketDetail,
    fetchSupportTicketsList,
    postSupportReplyAction,
    saveCannedResponseSetting,
    saveKbArticleSetting,
    saveSlaPolicySetting,
    saveSupportIncident,
    transitionSupportTicketAction,
    type SupportOverviewDTO,
} from "../adminBusinessApi";
import { BusinessChartCard } from "./BusinessChartCard";
import { BusinessPageHeader, BusinessStatusBadge } from "./BusinessSharedUi";
import "./business.css";

type SupportView = "overview" | "inbox" | "intelligence" | "settings";

export default function AdminSupportPage() {
    const { "*": splat = "" } = useParams();
    const { admin } = useAdminAuth();
    const { filters, resolvedDark, refreshTick } = useAdminFilters();

    const activeView: SupportView =
        splat === "inbox" || splat.startsWith("tickets")
            ? "inbox"
            : splat === "intelligence"
                ? "intelligence"
                : splat === "settings"
                    ? "settings"
                    : "overview";

    const [overview, setOverview] = useState<SupportOverviewDTO | null>(null);
    const [ticketsRes, setTicketsRes] = useState<{ total: number; queueCounts: Record<string, number>; admins: any[]; tickets: any[] } | null>(null);
    const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
    const [ticketDetail, setTicketDetail] = useState<Record<string, any> | null>(null);
    const [intelligence, setIntelligence] = useState<Record<string, any> | null>(null);
    const [settings, setSettings] = useState<{ slaPolicies: any[]; cannedResponses: any[]; kbArticles: any[] } | null>(null);

    const [queue, setQueue] = useState("all_open");
    const [catFilter, setCatFilter] = useState("");
    const [prioFilter, setPrioFilter] = useState("");
    const [accFilter, setAccFilter] = useState("");
    const [search, setSearch] = useState("");

    const [composerMode, setComposerMode] = useState<"public" | "internal">("public");
    const [replyText, setReplyText] = useState("");
    const [replyNextStatus, setReplyNextStatus] = useState<SupportStatus | "">("waiting_on_user");
    const [notifyEmail, setNotifyEmail] = useState(false);
    const [noteText, setNoteText] = useState("");

    const [incForm, setIncForm] = useState({ title: "", affectedService: "auth-gateway", deploymentRef: "", severity: "high" as const, summary: "" });
    const [slaForm, setSlaForm] = useState({ priority: "high" as Exclude<SupportPriority, "low"> | "low", firstResponseMinutes: 240, resolutionMinutes: 1440, clockMode: "business_hours" as "elapsed" | "business_hours" });
    const [cannedForm, setCannedForm] = useState({ slug: "", title: "", category: "general", bodyTemplate: "" });
    const [kbForm, setKbForm] = useState({ slug: "", category: "General", question: "", answer: "" });

    const [error, setError] = useState<string | null>(null);
    const [banner, setBanner] = useState<string | null>(null);

    const loadView = useCallback(async (signal?: AbortSignal) => {
        setError(null);
        try {
            if (activeView === "overview") {
                setOverview(await fetchSupportOverview(filters, signal));
            } else if (activeView === "inbox") {
                const list = await fetchSupportTicketsList(
                    { queue, category: catFilter, priority: prioFilter, accountType: accFilter, search, limit: 50 },
                    signal,
                );
                setTicketsRes(list);
                const idToLoad = selectedTicketId && list.tickets.some((t) => t.id === selectedTicketId)
                    ? selectedTicketId
                    : list.tickets[0]?.id ?? null;
                if (idToLoad) {
                    setSelectedTicketId(idToLoad);
                    setTicketDetail(await fetchSupportTicketDetail(idToLoad, signal));
                } else {
                    setTicketDetail(null);
                }
            } else if (activeView === "intelligence") {
                setIntelligence(await fetchSupportIntelligence(filters, signal));
            } else if (activeView === "settings") {
                setSettings(await fetchSupportSettings(signal));
            }
        } catch (err) {
            if (!signal?.aborted) setError(err instanceof Error ? err.message : "Failed to load support workspace.");
        }
    }, [activeView, filters, queue, catFilter, prioFilter, accFilter, search, selectedTicketId]);

    useEffect(() => {
        const ctrl = new AbortController();
        void loadView(ctrl.signal);
        return () => ctrl.abort();
    }, [loadView, refreshTick]);

    const openTicket = async (id: string) => {
        setSelectedTicketId(id);
        try {
            setTicketDetail(await fetchSupportTicketDetail(id));
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to load ticket detail.");
        }
    };

    const handleClaim = async () => {
        if (!ticketDetail?.ticket) return;
        try {
            await claimSupportTicketAction(ticketDetail.ticket.id, ticketDetail.ticket.version);
            setBanner(`Ticket ${ticketDetail.ticket.ticketNumber} assigned to you.`);
            await loadView();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Claim failed.");
        }
    };

    const handleSendPublicReply = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!ticketDetail?.ticket || !replyText.trim()) return;
        try {
            await postSupportReplyAction(ticketDetail.ticket.id, {
                message: replyText,
                nextStatus: replyNextStatus || undefined,
                notifyEmail,
                expectedVersion: ticketDetail.ticket.version,
            });
            setReplyText("");
            setBanner("Public customer reply posted.");
            await loadView();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Reply failed.");
        }
    };

    const handleAddInternalNote = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!ticketDetail?.ticket || !noteText.trim()) return;
        try {
            await addSupportInternalNoteAction(ticketDetail.ticket.id, noteText);
            setNoteText("");
            setBanner("Internal staff note saved (never exposed to customer).");
            await openTicket(ticketDetail.ticket.id);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to save internal note.");
        }
    };

    return (
        <div className="pm-workspace pm-stack" data-dark={resolvedDark}>
            <BusinessPageHeader
                title="Customer Support"
                subtitle="Unified Orbix helpdesk across Personal, Club and Creator accounts with SLA tracking and incident intelligence."
                demoDataPresent={overview?.demoDataPresent}
                onRefresh={() => void loadView()}
                actions={
                    <button type="button" className="pm-button" onClick={() => void exportSupportTicketsCsvFile()}>
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Export CSV
                    </button>
                }
            />

            <nav className="ob-subnav" aria-label="Support views">
                <NavLink to="/admin/support" end>Overview & Analytics</NavLink>
                <NavLink to="/admin/support/inbox">Ticket Inbox</NavLink>
                <NavLink to="/admin/support/intelligence">Infrastructure Intelligence</NavLink>
                <NavLink to="/admin/support/settings">SLA, Canned Replies & KB</NavLink>
            </nav>

            {banner && (
                <div className="pm-panel ob-badge-ok px-4 py-2.5 text-xs flex justify-between items-center" role="status">
                    <span>{banner}</span>
                    <button type="button" className="pm-button" onClick={() => setBanner(null)}>Dismiss</button>
                </div>
            )}
            {error && <div className="pm-panel pm-message pm-error" role="alert">{error}</div>}

            {/* OVERVIEW & ALL 16 CHARTS */}
            {activeView === "overview" && overview && (
                <>
                    <section className="pm-kpis">
                        {overview.kpis.map((k) => <AdminKpiCard key={k.id} kpi={k} dark={resolvedDark} />)}
                    </section>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <article className="pm-panel pm-stack">
                            <div className="flex items-center justify-between">
                                <h2>Tickets requiring attention</h2>
                                <NavLink to="/admin/support/inbox" className="text-xs underline">Open Inbox</NavLink>
                            </div>
                            <div className="space-y-2 text-xs">
                                {overview.attentionTickets.map((t) => (
                                    <div key={t.id} className="flex items-center justify-between border-b border-[var(--pm-border)] pb-2">
                                        <div>
                                            <div className="font-semibold">{t.subject}</div>
                                            <div className="opacity-65">{t.ticketNumber} · {t.accountType} · {t.category}</div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {t.slaBreached && <BusinessStatusBadge status="breached" />}
                                            <BusinessStatusBadge status={t.priority} />
                                        </div>
                                    </div>
                                ))}
                                {overview.attentionTickets.length === 0 && <p className="opacity-65">No open urgent tickets.</p>}
                            </div>
                        </article>

                        <article className="pm-panel pm-stack">
                            <div className="flex items-center justify-between">
                                <h2>Active Incident Correlations</h2>
                                <NavLink to="/admin/support/intelligence" className="text-xs underline">Investigate</NavLink>
                            </div>
                            <div className="space-y-2 text-xs">
                                {overview.incidentCorrelations.map((inc) => (
                                    <div key={inc.id} className="flex items-center justify-between border-b border-[var(--pm-border)] pb-2">
                                        <div>
                                            <div className="font-semibold">{inc.title}</div>
                                            <div className="opacity-65">{inc.incidentRef} · {inc.affectedService} ({inc.linkedTicketsCount} linked tickets)</div>
                                        </div>
                                        <BusinessStatusBadge status={inc.severity} />
                                    </div>
                                ))}
                                {overview.incidentCorrelations.length === 0 && <p className="opacity-65">No active correlated incidents.</p>}
                            </div>
                        </article>
                    </div>

                    <section className="pm-charts">
                        {overview.charts.map((c) => <BusinessChartCard key={c.id} bundle={c} dark={resolvedDark} />)}
                    </section>
                </>
            )}

            {/* 3-COLUMN HELPDESK INBOX */}
            {activeView === "inbox" && (
                <section className="ob-support-grid">
                    {/* LEFT COLUMN: QUEUE & TICKET LIST */}
                    <aside className="pm-panel pm-stack">
                        <div className="space-y-2">
                            <input
                                type="search"
                                placeholder="Search ticket # or email…"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs"
                            />
                            <div className="grid grid-cols-2 gap-1.5 text-xs">
                                <select value={queue} onChange={(e) => setQueue(e.target.value)} className="px-2 py-1">
                                    <option value="all_open">All Open ({ticketsRes?.queueCounts?.all_open ?? 0})</option>
                                    <option value="unassigned">Unassigned ({ticketsRes?.queueCounts?.unassigned ?? 0})</option>
                                    <option value="my_tickets">Assigned to Me ({ticketsRes?.queueCounts?.my_tickets ?? 0})</option>
                                    <option value="waiting_customer">Waiting User ({ticketsRes?.queueCounts?.waiting_customer ?? 0})</option>
                                    <option value="waiting_internal">Waiting Internal ({ticketsRes?.queueCounts?.waiting_internal ?? 0})</option>
                                    <option value="escalated">Escalated ({ticketsRes?.queueCounts?.escalated ?? 0})</option>
                                    <option value="reopened">Reopened ({ticketsRes?.queueCounts?.reopened ?? 0})</option>
                                    <option value="resolved">Resolved ({ticketsRes?.queueCounts?.resolved ?? 0})</option>
                                </select>
                                <select value={accFilter} onChange={(e) => setAccFilter(e.target.value)} className="px-2 py-1">
                                    <option value="">All accounts</option>
                                    <option value="personal">Personal</option>
                                    <option value="club">Club</option>
                                    <option value="educator">Creator</option>
                                </select>
                                <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="px-2 py-1">
                                    <option value="">All categories</option>
                                    {SUPPORT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                                </select>
                                <select value={prioFilter} onChange={(e) => setPrioFilter(e.target.value)} className="px-2 py-1">
                                    <option value="">All priorities</option>
                                    <option value="critical">Critical</option>
                                    <option value="high">High</option>
                                    <option value="normal">Normal</option>
                                    <option value="low">Low</option>
                                </select>
                            </div>
                        </div>

                        <div className="space-y-1.5 max-h-[65vh] overflow-y-auto">
                            {(ticketsRes?.tickets ?? []).map((t) => (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => void openTicket(t.id)}
                                    className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                                        selectedTicketId === t.id
                                            ? "border-[var(--pm-accent)] bg-[var(--pm-accent-bg)]"
                                            : "border-[var(--pm-border)] hover:bg-[var(--pm-hover)]"
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-1 text-[11px]">
                                        <span className="font-mono opacity-75">{t.ticketNumber}</span>
                                        <div className="flex gap-1">
                                            {t.slaBreached && <BusinessStatusBadge status="breached" />}
                                            <BusinessStatusBadge status={t.priority} />
                                        </div>
                                    </div>
                                    <div className="text-xs font-semibold truncate mt-1">{t.subject}</div>
                                    <div className="text-[11px] opacity-70 flex justify-between mt-1">
                                        <span>{t.accountType} · {t.category}</span>
                                        <span>{t.status.replace(/_/g, " ")}</span>
                                    </div>
                                </button>
                            ))}
                            {(ticketsRes?.tickets ?? []).length === 0 && (
                                <p className="text-xs opacity-65 text-center py-6">No tickets in this queue.</p>
                            )}
                        </div>
                    </aside>

                    {/* CENTER COLUMN: CONVERSATION & COMPOSER */}
                    <main className="pm-panel pm-stack">
                        {ticketDetail?.ticket ? (
                            <>
                                <header className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--pm-border)]">
                                    <div>
                                        <div className="flex flex-wrap items-center gap-2 text-xs">
                                            <span className="font-mono font-semibold">{ticketDetail.ticket.ticketNumber}</span>
                                            <BusinessStatusBadge status={ticketDetail.ticket.status} />
                                            <BusinessStatusBadge status={ticketDetail.ticket.priority} />
                                            <span className="ob-badge ob-badge-muted">{ticketDetail.ticket.accountType}</span>
                                        </div>
                                        <h2 className="text-lg font-bold mt-1">{ticketDetail.ticket.subject}</h2>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        <button type="button" className="pm-button" onClick={() => void handleClaim()}>
                                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                            {ticketDetail.ticket.assignedAdminId === admin?.id ? "Claimed" : "Claim"}
                                        </button>
                                        <select
                                            aria-label="Reassign administrator"
                                            value={ticketDetail.ticket.assignedAdminId || ""}
                                            onChange={(e) => void assignSupportTicketAction(ticketDetail.ticket.id, e.target.value || null, ticketDetail.ticket.version).then(() => loadView())}
                                            className="px-2 py-1 text-xs"
                                        >
                                            <option value="">Unassigned</option>
                                            {(ticketsRes?.admins ?? []).map((a) => (
                                                <option key={a.id} value={a.id}>{a.display_name || a.username}</option>
                                            ))}
                                        </select>
                                        <select
                                            aria-label="Update status"
                                            value=""
                                            onChange={(e) => {
                                                if (!e.target.value) return;
                                                void transitionSupportTicketAction(ticketDetail.ticket.id, {
                                                    nextStatus: e.target.value as SupportStatus,
                                                    expectedVersion: ticketDetail.ticket.version,
                                                }).then(() => loadView());
                                            }}
                                            className="px-2 py-1 text-xs"
                                        >
                                            <option value="">Move status…</option>
                                            {(ticketDetail.allowedNextStatuses ?? []).map((st: string) => (
                                                <option key={st} value={st}>{st.replace(/_/g, " ")}</option>
                                            ))}
                                        </select>
                                    </div>
                                </header>

                                <div className="space-y-3 max-h-[36vh] overflow-y-auto pr-1 text-xs">
                                    {(ticketDetail.publicConversation ?? []).map((m: any) => (
                                        <div key={m.id} className={m.senderType === "support" ? "ob-msg-public" : "ob-msg-user"}>
                                            <div className="flex justify-between font-semibold mb-1">
                                                <span>{m.senderName || m.senderType} ({m.senderType === "support" ? "Public Support Reply" : "Customer"})</span>
                                                <span className="opacity-65">{new Date(m.createdAt).toLocaleString()}</span>
                                            </div>
                                            <p className="whitespace-pre-wrap">{m.message}</p>
                                        </div>
                                    ))}
                                    {(ticketDetail.internalNotes ?? []).map((n: any) => (
                                        <div key={n.id} className="ob-note-internal">
                                            <div className="flex justify-between font-semibold mb-1">
                                                <span>Internal Staff Note · {n.adminName} (Hidden from user)</span>
                                                <span className="opacity-65">{new Date(n.createdAt).toLocaleString()}</span>
                                            </div>
                                            <p className="whitespace-pre-wrap">{n.note}</p>
                                        </div>
                                    ))}
                                </div>

                                <div className="border-t border-[var(--pm-border)] pt-3 pm-stack">
                                    <div className="ob-subnav" role="tablist" aria-label="Reply mode">
                                        <button type="button" role="tab" aria-selected={composerMode === "public"} onClick={() => setComposerMode("public")}>
                                            Public Customer Reply
                                        </button>
                                        <button type="button" role="tab" aria-selected={composerMode === "internal"} onClick={() => setComposerMode("internal")}>
                                            Internal Admin Note (Isolated)
                                        </button>
                                    </div>

                                    {composerMode === "public" ? (
                                        <form className="pm-stack" onSubmit={handleSendPublicReply}>
                                            <div className="flex flex-wrap gap-2 items-center text-xs">
                                                <select
                                                    onChange={(e) => {
                                                        const tpl = (ticketDetail.cannedResponses ?? []).find((c: any) => c.slug === e.target.value);
                                                        if (tpl) {
                                                            setReplyText(
                                                                String(tpl.body_template)
                                                                    .replace(/\{\{ticketNumber\}\}/g, ticketDetail.ticket.ticketNumber)
                                                                    .replace(/\{\{accountName\}\}/g, ticketDetail.ticket.username || "member"),
                                                            );
                                                        }
                                                    }}
                                                    className="px-2 py-1"
                                                    defaultValue=""
                                                >
                                                    <option value="">Insert canned response…</option>
                                                    {(ticketDetail.cannedResponses ?? []).map((c: any) => (
                                                        <option key={c.slug} value={c.slug}>{c.title}</option>
                                                    ))}
                                                </select>
                                                <select value={replyNextStatus} onChange={(e) => setReplyNextStatus(e.target.value as SupportStatus | "")} className="px-2 py-1">
                                                    <option value="waiting_on_user">Set status: Waiting on User</option>
                                                    <option value="in_progress">Keep In Progress</option>
                                                    <option value="resolved">Resolve Ticket</option>
                                                </select>
                                                <label className="flex items-center gap-1.5">
                                                    <input type="checkbox" checked={notifyEmail} onChange={(e) => setNotifyEmail(e.target.checked)} />
                                                    Email customer notification
                                                </label>
                                            </div>
                                            <textarea
                                                rows={4}
                                                required
                                                placeholder="Write public reply visible to the customer…"
                                                value={replyText}
                                                onChange={(e) => setReplyText(e.target.value)}
                                                className="w-full p-2.5 text-xs"
                                            />
                                            <div className="flex justify-end">
                                                <button type="submit" className="pm-button ob-btn-primary">
                                                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                                                    Send Public Reply
                                                </button>
                                            </div>
                                        </form>
                                    ) : (
                                        <form className="pm-stack" onSubmit={handleAddInternalNote}>
                                            <div className="text-[11px] opacity-80 flex items-center gap-1.5">
                                                <Shield className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                                                Saved exclusively in <code>orbix_support.ticket_internal_notes</code>; never sent to customer endpoints.
                                            </div>
                                            <textarea
                                                rows={3}
                                                required
                                                placeholder="Add private investigation note for Orbix administrators…"
                                                value={noteText}
                                                onChange={(e) => setNoteText(e.target.value)}
                                                className="w-full p-2.5 text-xs"
                                            />
                                            <div className="flex justify-end">
                                                <button type="submit" className="pm-button ob-btn-primary">Save Internal Note</button>
                                            </div>
                                        </form>
                                    )}
                                </div>
                            </>
                        ) : (
                            <p className="text-xs opacity-65 py-10 text-center">Select a ticket from the queue to inspect conversation and SLA state.</p>
                        )}
                    </main>

                    {/* RIGHT COLUMN: ACCOUNT CONTEXT, LINKED ENTITY, SLA & TRANSITIONS */}
                    <aside className="pm-panel pm-stack text-xs">
                        {ticketDetail?.ticket ? (
                            <>
                                <div>
                                    <h3 className="font-semibold text-sm mb-1.5">Account Context</h3>
                                    <div className="space-y-1 opacity-85">
                                        <div>Type: <strong className="capitalize">{ticketDetail.ticket.accountType}</strong></div>
                                        <div>Email: <strong>{ticketDetail.ticket.contactEmail}</strong></div>
                                        <div>Handle: <strong>{ticketDetail.ticket.username || "—"}</strong></div>
                                    </div>
                                </div>
                                <div className="pt-2 border-t border-[var(--pm-border)]">
                                    <h3 className="font-semibold text-sm mb-1.5">SLA Clock</h3>
                                    <div className="space-y-1 opacity-85">
                                        <div>First resp due: <strong>{ticketDetail.ticket.firstResponseDueAt ? new Date(ticketDetail.ticket.firstResponseDueAt).toLocaleString() : "—"}</strong></div>
                                        <div>Resolution due: <strong>{ticketDetail.ticket.resolutionDueAt ? new Date(ticketDetail.ticket.resolutionDueAt).toLocaleString() : "—"}</strong></div>
                                        <div>Paused time: <strong>{ticketDetail.ticket.slaPausedSeconds}s</strong></div>
                                    </div>
                                </div>
                                {ticketDetail.linkedEntity && (
                                    <div className="pt-2 border-t border-[var(--pm-border)]">
                                        <h3 className="font-semibold text-sm mb-1">Linked Entity</h3>
                                        <pre className="text-[11px] bg-[var(--pm-hover)] p-2 rounded overflow-x-auto">{JSON.stringify(ticketDetail.linkedEntity, null, 2)}</pre>
                                    </div>
                                )}
                                <div className="pt-2 border-t border-[var(--pm-border)]">
                                    <h3 className="font-semibold text-sm mb-1.5">Transition Audit History</h3>
                                    <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                                        {(ticketDetail.transitions ?? []).map((tr: any) => (
                                            <li key={tr.id} className="border-b border-[var(--pm-border)] pb-1">
                                                <div><strong>{tr.from_status || "new"} → {tr.to_status}</strong> ({tr.actor_type})</div>
                                                {tr.reason && <div className="opacity-70">{tr.reason}</div>}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            </>
                        ) : (
                            <p className="opacity-65">No ticket selected.</p>
                        )}
                    </aside>
                </section>
            )}

            {/* INFRASTRUCTURE INTELLIGENCE & INCIDENTS */}
            {activeView === "intelligence" && intelligence && (
                <section className="pm-stack">
                    <form
                        className="pm-panel pm-stack"
                        onSubmit={(e) => {
                            e.preventDefault();
                            void saveSupportIncident(incForm).then(() => {
                                setBanner("Incident correlation record created.");
                                setIncForm({ title: "", affectedService: "auth-gateway", deploymentRef: "", severity: "high", summary: "" });
                                void loadView();
                            });
                        }}
                    >
                        <h2>Create or Log Deployment Incident Correlation</h2>
                        <div className="ob-form-grid">
                            <label className="ob-field"><span>Title</span><input required value={incForm.title} onChange={(e) => setIncForm({ ...incForm, title: e.target.value })} placeholder="Razorpay webhook signature verification delay" /></label>
                            <label className="ob-field"><span>Affected Service</span><input required value={incForm.affectedService} onChange={(e) => setIncForm({ ...incForm, affectedService: e.target.value })} /></label>
                            <label className="ob-field"><span>Deployment Ref</span><input value={incForm.deploymentRef} onChange={(e) => setIncForm({ ...incForm, deploymentRef: e.target.value })} placeholder="rel-2026-12-03" /></label>
                            <label className="ob-field"><span>Severity</span>
                                <select value={incForm.severity} onChange={(e) => setIncForm({ ...incForm, severity: e.target.value as any })}>
                                    <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option>
                                </select>
                            </label>
                        </div>
                        <div className="flex justify-end"><button type="submit" className="pm-button ob-btn-primary"><Plus className="h-3.5 w-3.5" /> Record Incident</button></div>
                    </form>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <article className="pm-panel pm-stack">
                            <h2>24h Support Spike Signals vs 7-day Baseline</h2>
                            <div className="space-y-2 text-xs">
                                {(intelligence.categorySpikes ?? []).map((sp: any) => (
                                    <div key={sp.category} className="flex items-center justify-between border-b border-[var(--pm-border)] pb-1.5">
                                        <span><strong>{sp.category}</strong> (24h: {sp.last24hCount} vs baseline {sp.baselineDaily}/day)</span>
                                        {sp.isSpike ? <BusinessStatusBadge status="critical" /> : <span className="opacity-65">{sp.spikeRatio}x</span>}
                                    </div>
                                ))}
                            </div>
                        </article>
                        <article className="pm-panel pm-stack">
                            <h2>API 5xx & Dependency Signals</h2>
                            <div className="space-y-2 text-xs">
                                {(intelligence.apiErrorSignals ?? []).map((a: any, i: number) => (
                                    <div key={i} className="flex items-center justify-between border-b border-[var(--pm-border)] pb-1.5">
                                        <span><code>{a.route_group}</code></span>
                                        <span>5xx: <strong>{a.server_errors}</strong> / {a.requests} req</span>
                                    </div>
                                ))}
                                {(intelligence.apiErrorSignals ?? []).length === 0 && <p className="opacity-65">No recent API 5xx histogram anomalies recorded.</p>}
                            </div>
                        </article>
                    </div>
                </section>
            )}

            {/* SLA, CANNED RESPONSES & KB */}
            {activeView === "settings" && settings && (
                <section className="pm-stack">
                    <article className="pm-panel pm-stack">
                        <h2>Active SLA Targets (Snapshotted at Ticket Creation)</h2>
                        <div className="ob-table-scroll">
                            <table className="ob-table">
                                <thead><tr><th>Version</th><th>Priority</th><th>First Response</th><th>Resolution</th><th>Clock Mode</th></tr></thead>
                                <tbody>
                                    {settings.slaPolicies.map((p: any) => (
                                        <tr key={p.id}>
                                            <td>{p.policy_version}</td>
                                            <td className="uppercase">{p.priority}</td>
                                            <td>{p.first_response_minutes} min</td>
                                            <td>{p.resolution_minutes} min</td>
                                            <td>{p.clock_mode}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <form
                            className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-[var(--pm-border)] text-xs items-end"
                            onSubmit={(e) => {
                                e.preventDefault();
                                void saveSlaPolicySetting(slaForm).then(() => {
                                    setBanner(`SLA target updated for ${slaForm.priority}.`);
                                    void loadView();
                                });
                            }}
                        >
                            <label className="ob-field"><span>Priority</span>
                                <select value={slaForm.priority} onChange={(e) => setSlaForm({ ...slaForm, priority: e.target.value as SupportPriority })}>
                                    <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="critical">Critical</option>
                                </select>
                            </label>
                            <label className="ob-field"><span>First Response (min)</span><input type="number" min="1" required value={slaForm.firstResponseMinutes} onChange={(e) => setSlaForm({ ...slaForm, firstResponseMinutes: Number(e.target.value) })} /></label>
                            <label className="ob-field"><span>Resolution (min)</span><input type="number" min="1" required value={slaForm.resolutionMinutes} onChange={(e) => setSlaForm({ ...slaForm, resolutionMinutes: Number(e.target.value) })} /></label>
                            <label className="ob-field"><span>Clock Mode</span>
                                <select value={slaForm.clockMode} onChange={(e) => setSlaForm({ ...slaForm, clockMode: e.target.value as "elapsed" | "business_hours" })}>
                                    <option value="business_hours">Business Hours (IST)</option><option value="elapsed">24x7 Elapsed</option>
                                </select>
                            </label>
                            <button type="submit" className="pm-button ob-btn-primary">Update SLA</button>
                        </form>
                    </article>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <form
                            className="pm-panel pm-stack"
                            onSubmit={(e) => {
                                e.preventDefault();
                                void saveCannedResponseSetting(cannedForm).then(() => {
                                    setBanner("Canned response saved.");
                                    setCannedForm({ slug: "", title: "", category: "general", bodyTemplate: "" });
                                    void loadView();
                                });
                            }}
                        >
                            <h2>Add / Update Canned Response</h2>
                            <input required placeholder="Slug (e.g. score-sync-check)" value={cannedForm.slug} onChange={(e) => setCannedForm({ ...cannedForm, slug: e.target.value })} className="px-2.5 py-1.5 text-xs" />
                            <input required placeholder="Title" value={cannedForm.title} onChange={(e) => setCannedForm({ ...cannedForm, title: e.target.value })} className="px-2.5 py-1.5 text-xs" />
                            <textarea required rows={3} placeholder="Use {{accountName}} and {{ticketNumber}} placeholders…" value={cannedForm.bodyTemplate} onChange={(e) => setCannedForm({ ...cannedForm, bodyTemplate: e.target.value })} className="px-2.5 py-1.5 text-xs" />
                            <button type="submit" className="pm-button ob-btn-primary self-end">Save Template</button>
                        </form>

                        <form
                            className="pm-panel pm-stack"
                            onSubmit={(e) => {
                                e.preventDefault();
                                void saveKbArticleSetting(kbForm).then(() => {
                                    setBanner("Knowledge Base FAQ revision published.");
                                    setKbForm({ slug: "", category: "General", question: "", answer: "" });
                                    void loadView();
                                });
                            }}
                        >
                            <h2>Publish Knowledge Base Article (with Revision Log)</h2>
                            <input required placeholder="Slug" value={kbForm.slug} onChange={(e) => setKbForm({ ...kbForm, slug: e.target.value })} className="px-2.5 py-1.5 text-xs" />
                            <input required placeholder="Question / Article Title" value={kbForm.question} onChange={(e) => setKbForm({ ...kbForm, question: e.target.value })} className="px-2.5 py-1.5 text-xs" />
                            <textarea required rows={3} placeholder="Markdown / clear solution steps…" value={kbForm.answer} onChange={(e) => setKbForm({ ...kbForm, answer: e.target.value })} className="px-2.5 py-1.5 text-xs" />
                            <button type="submit" className="pm-button ob-btn-primary self-end">Publish KB Revision</button>
                        </form>
                    </div>
                </section>
            )}
        </div>
    );
}
