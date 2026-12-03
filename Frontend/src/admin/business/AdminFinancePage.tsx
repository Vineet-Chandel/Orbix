import { useCallback, useEffect, useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Download, Play, PlusCircle, ShieldCheck } from "lucide-react";
import { formatPaiseToInr } from "../../../../shared/adminAnalytics/contracts";
import {
    EXPENSE_CATEGORY_LABELS,
    type ExpenseCategory,
    type ExpenseSourceType,
    type FinanceOverviewDTO,
    type FinanceSectionView,
} from "../../../../shared/adminBusiness/contracts";
import { useAdminAuth } from "../adminAuthState";
import { useAdminFilters } from "../adminFilterState";
import { AdminKpiCard } from "../components/AdminKpiCard";
import {
    adjustOperatingExpenseRecord,
    createFinanceRefundCase,
    createOperatingExpenseRecord,
    decideFinanceRefundCase,
    exportFinanceTransactionsCsvFile,
    fetchFinanceCreators,
    fetchFinanceExpenses,
    fetchFinanceLedger,
    fetchFinanceOverview,
    fetchFinanceReconciliation,
    fetchFinanceRefunds,
    fetchFinanceSettlements,
    fetchFinanceTransactionDetail,
    fetchFinanceTransactions,
    reauthenticateRefundAction,
    runFinanceReconciliationJob,
    submitFinanceRefundProvider,
} from "../adminBusinessApi";
import { BusinessChartCard } from "./BusinessChartCard";
import { AdminMfaConfirmDialog, BusinessPageHeader, BusinessStatusBadge } from "./BusinessSharedUi";
import "./business.css";

const FINANCE_VIEWS: Array<{ id: FinanceSectionView; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "transactions", label: "Transactions" },
    { id: "payments", label: "Payments" },
    { id: "orders", label: "Orders" },
    { id: "creator-earnings", label: "Creator Earnings" },
    { id: "settlements", label: "Settlements" },
    { id: "refunds", label: "Refunds" },
    { id: "disputes", label: "Disputes" },
    { id: "reconciliation", label: "Reconciliation" },
    { id: "expenses", label: "Expenses" },
    { id: "ledger", label: "Financial Ledger" },
];

export default function AdminFinancePage() {
    const { "*": splat = "", transactionId } = useParams();
    const navigate = useNavigate();
    const { admin } = useAdminAuth();
    const { filters, resolvedDark, refreshTick } = useAdminFilters();

    const activeView: FinanceSectionView = transactionId
        ? "transactions"
        : (FINANCE_VIEWS.find((v) => v.id === splat)?.id ?? "overview");

    const [overview, setOverview] = useState<FinanceOverviewDTO | null>(null);
    const [txData, setTxData] = useState<{ rows: any[]; hasMore: boolean } | null>(null);
    const [txDetail, setTxDetail] = useState<Record<string, any> | null>(null);
    const [creators, setCreators] = useState<any[]>([]);
    const [settlementsData, setSettlementsData] = useState<{ settlements: any[]; disputes: any[]; razorpayCapabilities: any } | null>(null);
    const [reconData, setReconData] = useState<any>(null);
    const [refundsData, setRefundsData] = useState<{ cases: any[]; razorpayRefundsEnabled: boolean } | null>(null);
    const [expensesData, setExpensesData] = useState<{ expenses: any[]; exchangeRates: any[] } | null>(null);
    const [ledgerData, setLedgerData] = useState<{ accounts: any[]; entries: any[] } | null>(null);

    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [methodFilter, setMethodFilter] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [actionBanner, setActionBanner] = useState<string | null>(null);

    // Refund & MFA dialogs
    const [refundModalOpen, setRefundModalOpen] = useState(false);
    const [refundForm, setRefundForm] = useState({ transactionId: "", amountRupees: "", reasonCategory: "content_inaccessible", reasonDetail: "" });
    const [mfaTarget, setMfaTarget] = useState<{ refundId: string; mode: "approve" | "submit"; note: string } | null>(null);
    const [mfaBusy, setMfaBusy] = useState(false);
    const [mfaError, setMfaError] = useState<string | null>(null);

    // Expense creation form
    const [expForm, setExpForm] = useState({
        category: "aws_ec2" as ExpenseCategory,
        vendor: "",
        invoiceRef: "",
        sourceType: "provider_invoice" as ExpenseSourceType,
        originalCurrency: "INR",
        amountMajor: "",
        periodStart: new Date().toISOString().slice(0, 7) + "-01",
        periodEnd: new Date().toISOString().slice(0, 10),
        recurrence: "monthly" as "one_time" | "monthly" | "quarterly" | "annual",
        notes: "",
        exchangeRateId: "",
    });

    const loadCurrentView = useCallback(async (signal?: AbortSignal) => {
        setLoading(true);
        setError(null);
        try {
            if (transactionId) {
                const detail = await fetchFinanceTransactionDetail(transactionId, signal);
                setTxDetail(detail);
            } else if (activeView === "overview") {
                const data = await fetchFinanceOverview(filters, signal);
                setOverview(data);
            } else if (activeView === "transactions" || activeView === "payments" || activeView === "orders") {
                const typeParam = activeView === "orders" ? "note_purchase" : undefined;
                const data = await fetchFinanceTransactions(
                    { search, status: statusFilter, paymentMethod: methodFilter, type: typeParam, limit: 50 },
                    signal,
                );
                setTxData(data);
            } else if (activeView === "creator-earnings") {
                const data = await fetchFinanceCreators(signal);
                setCreators(Array.isArray(data.creators) ? data.creators : []);
            } else if (activeView === "settlements" || activeView === "disputes") {
                const data = await fetchFinanceSettlements(signal);
                setSettlementsData(data);
            } else if (activeView === "reconciliation") {
                const data = await fetchFinanceReconciliation(undefined, signal);
                setReconData(data);
            } else if (activeView === "refunds") {
                const data = await fetchFinanceRefunds(undefined, signal);
                setRefundsData(data);
            } else if (activeView === "expenses") {
                const data = await fetchFinanceExpenses(signal);
                setExpensesData(data);
            } else if (activeView === "ledger") {
                const data = await fetchFinanceLedger(1, signal);
                setLedgerData(data);
            }
        } catch (err) {
            if (!signal?.aborted) {
                setError(err instanceof Error ? err.message : "Failed to load financial workspace.");
            }
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, [transactionId, activeView, filters, search, statusFilter, methodFilter]);

    useEffect(() => {
        const ctrl = new AbortController();
        void loadCurrentView(ctrl.signal);
        return () => ctrl.abort();
    }, [loadCurrentView, refreshTick]);

    const handleRunReconciliation = async () => {
        try {
            setError(null);
            const res = await runFinanceReconciliationJob(false);
            setActionBanner(`Reconciliation completed: ${res.syncedOrders ?? 0} orders synced, ${res.openCases ?? 0} mismatches flagged.`);
            await loadCurrentView();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Reconciliation failed.");
        }
    };

    const handleCreateRefund = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            const paise = Math.round(Number(refundForm.amountRupees) * 100);
            const created = await createFinanceRefundCase({
                transactionId: refundForm.transactionId,
                requestedAmountPaise: paise,
                reasonCategory: refundForm.reasonCategory,
                reasonDetail: refundForm.reasonDetail,
                revokeEntitlement: true,
            });
            setActionBanner(`Refund case ${created.refundRef} opened for peer review.`);
            setRefundModalOpen(false);
            setRefundForm({ transactionId: "", amountRupees: "", reasonCategory: "content_inaccessible", reasonDetail: "" });
            navigate("/admin/finance/refunds");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to submit refund request.");
        }
    };

    const handleMfaRefundSubmit = async (password: string, code: string) => {
        if (!mfaTarget) return;
        setMfaBusy(true);
        setMfaError(null);
        try {
            const proof = await reauthenticateRefundAction(
                mfaTarget.refundId,
                mfaTarget.mode === "approve" ? "decide_refund" : "submit_refund",
                password,
                code,
            );
            if (mfaTarget.mode === "approve") {
                await decideFinanceRefundCase(mfaTarget.refundId, {
                    decision: "approve",
                    decisionNote: mfaTarget.note || "Verified and approved by peer administrator",
                    proof,
                });
                setActionBanner("Refund approved via four-eyes confirmation.");
            } else {
                await submitFinanceRefundProvider(mfaTarget.refundId, proof);
                setActionBanner("Refund submitted to Razorpay.");
            }
            setMfaTarget(null);
            await loadCurrentView();
        } catch (err) {
            setMfaError(err instanceof Error ? err.message : "Authentication failed.");
        } finally {
            setMfaBusy(false);
        }
    };

    const handleRecordExpense = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            const minor = Math.round(Number(expForm.amountMajor) * 100);
            const res = await createOperatingExpenseRecord({
                category: expForm.category,
                vendor: expForm.vendor,
                invoiceRef: expForm.invoiceRef,
                sourceType: expForm.sourceType,
                originalCurrency: expForm.originalCurrency,
                originalAmountMinor: minor,
                periodStart: expForm.periodStart,
                periodEnd: expForm.periodEnd,
                recurrence: expForm.recurrence,
                notes: expForm.notes || undefined,
                exchangeRateId: expForm.exchangeRateId || null,
            });
            setActionBanner(`Expense ${res.expenseRef} recorded.`);
            setExpForm((p) => ({ ...p, vendor: "", invoiceRef: "", amountMajor: "", notes: "" }));
            await loadCurrentView();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to record operating expense.");
        }
    };

    return (
        <div className="pm-workspace pm-stack" data-dark={resolvedDark}>
            <BusinessPageHeader
                title="Finance & Transactions"
                subtitle="Orbix financial command center: Razorpay captures, double-entry ledger, refunds, reconciliation and operating expenses."
                demoDataPresent={overview?.demoDataPresent}
                onRefresh={() => void loadCurrentView()}
                actions={
                    <>
                        <button type="button" className="pm-button" onClick={() => void handleRunReconciliation()}>
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            Run Reconciliation
                        </button>
                        <button
                            type="button"
                            className="pm-button"
                            onClick={() => void exportFinanceTransactionsCsvFile({ search, status: statusFilter })}
                        >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            Export CSV
                        </button>
                    </>
                }
            />

            <nav className="ob-subnav" aria-label="Finance workspaces">
                {FINANCE_VIEWS.map((v) => (
                    <NavLink
                        key={v.id}
                        to={v.id === "overview" ? "/admin/finance" : `/admin/finance/${v.id}`}
                        end={v.id === "overview"}
                    >
                        {v.label}
                    </NavLink>
                ))}
            </nav>

            {actionBanner && (
                <div className="pm-panel ob-badge-ok px-4 py-2.5 text-xs flex items-center justify-between" role="status">
                    <span>{actionBanner}</span>
                    <button type="button" className="pm-button" onClick={() => setActionBanner(null)}>Dismiss</button>
                </div>
            )}
            {error && (
                <div className="pm-panel pm-message pm-error" role="alert">
                    {error}
                </div>
            )}
            {loading && !overview && !txData && !txDetail && (
                <div className="pm-panel pm-message" role="status">Loading financial records…</div>
            )}

            {/* INDIVIDUAL TRANSACTION INSPECTION */}
            {transactionId && txDetail && (
                <section className="pm-stack">
                    <div className="flex items-center justify-between gap-2">
                        <NavLink to="/admin/finance/transactions" className="pm-button">
                            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                            Back to Transactions
                        </NavLink>
                        {["captured", "partially_refunded"].includes(txDetail.transaction?.status) && (
                            <button
                                type="button"
                                className="pm-button ob-btn-primary"
                                onClick={() => {
                                    setRefundForm({
                                        transactionId: txDetail.transaction.id,
                                        amountRupees: String((Number(txDetail.transaction.gross_amount_paise) / 100).toFixed(2)),
                                        reasonCategory: "content_inaccessible",
                                        reasonDetail: "",
                                    });
                                    setRefundModalOpen(true);
                                }}
                            >
                                Open Refund Review
                            </button>
                        )}
                    </div>

                    <article className="pm-panel pm-stack">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <div className="text-xs opacity-70">Transaction {txDetail.transaction?.transactionRef}</div>
                                <h2 className="text-2xl font-bold mt-1">{formatPaiseToInr(txDetail.transaction?.grossAmountPaise ?? 0)}</h2>
                            </div>
                            <BusinessStatusBadge status={txDetail.transaction?.status ?? "unknown"} />
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs pt-2 border-t border-[var(--pm-border)]">
                            <div><span className="opacity-65 block">Order Ref</span><strong>{txDetail.transaction?.orderRef ?? "—"}</strong></div>
                            <div><span className="opacity-65 block">Buyer</span><strong>{txDetail.transaction?.buyerRef ?? "—"}</strong></div>
                            <div><span className="opacity-65 block">Creator</span><strong>{txDetail.transaction?.creatorRef ?? "—"}</strong></div>
                            <div><span className="opacity-65 block">Product</span><strong>{txDetail.transaction?.productTitle ?? "—"}</strong></div>
                            <div><span className="opacity-65 block">Method</span><strong>{String(txDetail.transaction?.paymentMethod || "unknown").toUpperCase()}</strong></div>
                            <div><span className="opacity-65 block">Commission</span><strong>{formatPaiseToInr(txDetail.transaction?.commissionPaise ?? 0)}</strong></div>
                            <div><span className="opacity-65 block">Processing Fee</span><strong>{formatPaiseToInr(txDetail.transaction?.processingFeePaise ?? 0)}</strong></div>
                            <div><span className="opacity-65 block">Creator Proceeds</span><strong>{formatPaiseToInr(txDetail.transaction?.creatorEarningsPaise ?? 0)}</strong></div>
                        </div>
                    </article>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <article className="pm-panel pm-stack">
                            <h2>Payment & Order Lifecycle</h2>
                            <ul className="space-y-2 text-xs">
                                {(txDetail.lifecycle ?? []).map((step: any, i: number) => (
                                    <li key={i} className="flex items-center justify-between border-b border-[var(--pm-border)] pb-1.5">
                                        <span>{step.label}</span>
                                        <span className="opacity-70">{step.timestamp ? new Date(step.timestamp).toLocaleString() : "—"}</span>
                                    </li>
                                ))}
                            </ul>
                        </article>
                        <article className="pm-panel pm-stack">
                            <h2>Immutable Ledger Postings</h2>
                            <div className="ob-table-scroll">
                                <table className="ob-table">
                                    <thead>
                                        <tr><th>Entry</th><th>Account</th><th>Side</th><th className="num">Amount</th></tr>
                                    </thead>
                                    <tbody>
                                        {(txDetail.ledgerPostings ?? []).map((p: any, idx: number) => (
                                            <tr key={idx}>
                                                <td>{p.entryNumber}</td>
                                                <td>{p.accountCode}</td>
                                                <td>{p.direction}</td>
                                                <td className="num">{formatPaiseToInr(p.amountMinor)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </article>
                    </div>
                </section>
            )}

            {/* OVERVIEW + ALL 18 CHARTS + EXPENSES SUMMARY */}
            {activeView === "overview" && !transactionId && overview && (
                <>
                    {!overview.policySummary.commissionConfigured && (
                        <section className="pm-panel ob-note-internal text-xs flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />
                                <span>
                                    <strong>Pricing policy note:</strong> {overview.policySummary.feePolicyNote}{" "}
                                    Razorpay Route payouts: {overview.policySummary.razorpayRouteEnabled ? "enabled" : "not configured (manual/read-only)"}.
                                </span>
                            </div>
                        </section>
                    )}

                    <section className="pm-kpis">
                        {overview.kpis.map((k) => (
                            <AdminKpiCard key={k.id} kpi={k} dark={resolvedDark} />
                        ))}
                    </section>

                    <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                        <article className="pm-panel pm-stack lg:col-span-2">
                            <h2>Financial items requiring attention</h2>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                <div className="p-3 rounded-lg border border-[var(--pm-border)]">
                                    <span className="opacity-70 block">Unreconciled</span>
                                    <strong className="text-lg">{overview.attentionCounts.unreconciledTransactions}</strong>
                                </div>
                                <div className="p-3 rounded-lg border border-[var(--pm-border)]">
                                    <span className="opacity-70 block">Creator Liability</span>
                                    <strong className="text-lg">{formatPaiseToInr(overview.attentionCounts.pendingCreatorSettlementsPaise)}</strong>
                                </div>
                                <div className="p-3 rounded-lg border border-[var(--pm-border)]">
                                    <span className="opacity-70 block">Open Refunds</span>
                                    <strong className="text-lg">{overview.attentionCounts.openRefundCases}</strong>
                                </div>
                                <div className="p-3 rounded-lg border border-[var(--pm-border)]">
                                    <span className="opacity-70 block">Payment Gateway</span>
                                    <strong className="text-lg capitalize">{overview.attentionCounts.gatewayState.replace(/_/g, " ")}</strong>
                                </div>
                            </div>
                        </article>
                        <article className="pm-panel pm-stack">
                            <h2>Monetary & Accounting Rules</h2>
                            <ul className="text-xs space-y-1.5 opacity-80 list-disc pl-4">
                                {overview.metricCaveats.slice(0, 3).map((c, idx) => (
                                    <li key={idx}>{c}</li>
                                ))}
                            </ul>
                        </article>
                    </section>

                    <section className="pm-charts">
                        {overview.charts.map((chart) => (
                            <BusinessChartCard key={chart.id} bundle={chart} dark={resolvedDark} />
                        ))}
                    </section>
                </>
            )}

            {/* TRANSACTIONS / PAYMENTS / ORDERS DIRECTORY */}
            {["transactions", "payments", "orders"].includes(activeView) && !transactionId && (
                <section className="pm-stack">
                    <div className="pm-panel flex flex-wrap gap-2 items-center justify-between">
                        <div className="flex flex-wrap gap-2 flex-1">
                            <input
                                type="search"
                                placeholder="Search TXN, order, Razorpay ID, product…"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="min-w-[14rem] px-3 py-1.5 text-xs"
                            />
                            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-1.5 text-xs">
                                <option value="">All statuses</option>
                                <option value="captured">Captured</option>
                                <option value="failed">Failed</option>
                                <option value="refunded">Refunded</option>
                                <option value="created">Created</option>
                            </select>
                            <select value={methodFilter} onChange={(e) => setMethodFilter(e.target.value)} className="px-2.5 py-1.5 text-xs">
                                <option value="">All methods</option>
                                <option value="upi">UPI</option>
                                <option value="card">Card</option>
                                <option value="netbanking">Netbanking</option>
                                <option value="wallet">Wallet</option>
                            </select>
                        </div>
                    </div>

                    <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Transactions table">
                        <table className="ob-table">
                            <thead>
                                <tr>
                                    <th>Transaction</th>
                                    <th>Type / Product</th>
                                    <th>Buyer / Creator</th>
                                    <th>Method</th>
                                    <th className="num">Amount</th>
                                    <th className="num">Commission</th>
                                    <th>Status</th>
                                    <th>Reconciliation</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(txData?.rows ?? []).map((tx) => (
                                    <tr key={tx.id}>
                                        <td>
                                            <NavLink to={`/admin/finance/transactions/${tx.transactionRef}`} className="font-semibold underline">
                                                {tx.transactionRef}
                                            </NavLink>
                                            {tx.isDemo && <span className="ml-1.5 text-[10px] ob-demo-pill">Demo</span>}
                                            <div className="text-[11px] opacity-65">{tx.providerPaymentMasked || tx.providerOrderMasked || tx.orderRef}</div>
                                        </td>
                                        <td>
                                            <div className="font-medium">{tx.productTitle || tx.transactionType}</div>
                                            <div className="text-[11px] opacity-65">{tx.subject || tx.transactionType}</div>
                                        </td>
                                        <td>
                                            <div>{tx.buyerRef || "—"}</div>
                                            <div className="text-[11px] opacity-65">{tx.creatorRef || "—"}</div>
                                        </td>
                                        <td className="uppercase text-xs">{tx.paymentMethod}</td>
                                        <td className="num font-semibold">{formatPaiseToInr(tx.amountPaise)}</td>
                                        <td className="num">{formatPaiseToInr(tx.commissionPaise)}</td>
                                        <td><BusinessStatusBadge status={tx.status} /></td>
                                        <td><BusinessStatusBadge status={tx.reconciliationStatus} /></td>
                                        <td>
                                            <div className="flex gap-1.5">
                                                <NavLink to={`/admin/finance/transactions/${tx.transactionRef}`} className="pm-button">
                                                    Inspect
                                                </NavLink>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {(txData?.rows ?? []).length === 0 && (
                                    <tr><td colSpan={9} className="text-center py-6 opacity-65">No transactions match current filters.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            {/* CREATOR EARNINGS & LIABILITIES */}
            {activeView === "creator-earnings" && (
                <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Creator financial statements">
                    <table className="ob-table">
                        <thead>
                            <tr>
                                <th>Creator</th>
                                <th className="num">Orders</th>
                                <th className="num">Gross Sales</th>
                                <th className="num">Commission</th>
                                <th className="num">Creator Earned</th>
                                <th className="num">Payable Balance</th>
                            </tr>
                        </thead>
                        <tbody>
                            {creators.map((c) => (
                                <tr key={c.creatorId || c.creatorRef}>
                                    <td><strong>{c.creatorName || c.creatorRef}</strong><div className="text-[11px] opacity-65">{c.creatorRef}</div></td>
                                    <td className="num">{c.capturedOrders}</td>
                                    <td className="num">{formatPaiseToInr(c.grossSalesPaise)}</td>
                                    <td className="num">{formatPaiseToInr(c.commissionPaise)}</td>
                                    <td className="num">{formatPaiseToInr(c.earnedPaise)}</td>
                                    <td className="num font-semibold">{formatPaiseToInr(c.payableLiabilityPaise)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* SETTLEMENTS & DISPUTES */}
            {(activeView === "settlements" || activeView === "disputes") && settlementsData && (
                <section className="pm-stack">
                    <article className="pm-panel text-xs opacity-85">
                        <strong>Gateway capability disclosure:</strong>{" "}
                        {settlementsData.razorpayCapabilities?.routeTransfersEnabled
                            ? "Razorpay Route enabled."
                            : "Razorpay Route automated creator payouts are NOT enabled on this account. Settlements below are synced read-only gateway settlement records (never manually forged)."}
                    </article>
                    <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Gateway settlements and disputes">
                        <table className="ob-table">
                            <thead>
                                <tr>
                                    <th>Reference</th>
                                    <th>Entity Type</th>
                                    <th className="num">Amount</th>
                                    <th>Status</th>
                                    <th>Observed / Due</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(activeView === "settlements" ? settlementsData.settlements : settlementsData.disputes).map((item: any) => (
                                    <tr key={item.id}>
                                        <td><strong>{item.provider_settlement_id || item.provider_dispute_id}</strong></td>
                                        <td>{activeView === "settlements" ? "Gateway Settlement" : item.reason_code || "Dispute"}</td>
                                        <td className="num">{formatPaiseToInr(Number(item.amount_paise || 0))}</td>
                                        <td><BusinessStatusBadge status={item.status} /></td>
                                        <td>{new Date(item.created_at).toLocaleString()}</td>
                                    </tr>
                                ))}
                                {(activeView === "settlements" ? settlementsData.settlements : settlementsData.disputes).length === 0 && (
                                    <tr><td colSpan={5} className="text-center py-6 opacity-65">No records synced from Razorpay yet.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            {/* RECONCILIATION */}
            {activeView === "reconciliation" && (
                <section className="pm-stack">
                    <div className="pm-panel flex items-center justify-between gap-2">
                        <div className="text-xs opacity-80">Compare Orbix marketplace purchase & entitlement rows against financial ledger & Razorpay records.</div>
                        <button type="button" className="pm-button ob-btn-primary" onClick={() => void handleRunReconciliation()}>
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            Run Reconciliation Scan
                        </button>
                    </div>
                    <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Reconciliation discrepancy queue">
                        <table className="ob-table">
                            <thead>
                                <tr><th>Case ID</th><th>Issue Type</th><th>Status</th><th>Detail</th><th>Detected</th></tr>
                            </thead>
                            <tbody>
                                {(reconData?.cases ?? []).map((rc: any) => (
                                    <tr key={rc.id}>
                                        <td><strong>{rc.case_ref}</strong></td>
                                        <td>{rc.discrepancy_type}</td>
                                        <td><BusinessStatusBadge status={rc.status} /></td>
                                        <td>{rc.summary}</td>
                                        <td>{new Date(rc.created_at).toLocaleString()}</td>
                                    </tr>
                                ))}
                                {(reconData?.cases ?? []).length === 0 && (
                                    <tr><td colSpan={5} className="text-center py-6 opacity-65">Zero open reconciliation discrepancies.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            {/* REFUNDS (FOUR-EYES + MFA + PROVIDER POLICY GATED) */}
            {activeView === "refunds" && (
                <section className="pm-stack">
                    <article className="pm-panel flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                            <strong>Four-Eyes Refund Governance:</strong> No administrator may approve their own refund request. Submitting approved refunds to Razorpay requires MFA reauthentication and{" "}
                            <code>RAZORPAY_REFUNDS_ENABLED=true</code> ({refundsData?.razorpayRefundsEnabled ? "ENABLED" : "disabled in this environment"}).
                        </div>
                        <button type="button" className="pm-button ob-btn-primary" onClick={() => setRefundModalOpen(true)}>
                            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            New Refund Case
                        </button>
                    </article>

                    <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Refund cases">
                        <table className="ob-table">
                            <thead>
                                <tr>
                                    <th>Refund Ref</th>
                                    <th>Transaction</th>
                                    <th className="num">Amount</th>
                                    <th>Reason</th>
                                    <th>Status</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(refundsData?.cases ?? []).map((rc: any) => {
                                    const isCreatorSelf = admin?.id && rc.requestedByAdminId === admin.id;
                                    return (
                                        <tr key={rc.id}>
                                            <td><strong>{rc.refundRef}</strong></td>
                                            <td>{rc.transactionRef}</td>
                                            <td className="num font-semibold">{formatPaiseToInr(Number(rc.requestedAmountPaise))}</td>
                                            <td>{rc.reasonCategory} — <span className="opacity-70">{rc.reasonDetail}</span></td>
                                            <td><BusinessStatusBadge status={rc.status} /></td>
                                            <td>
                                                <div className="flex flex-wrap gap-1.5">
                                                    {["requested", "under_review"].includes(rc.status) && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                className="pm-button ob-btn-primary"
                                                                disabled={Boolean(isCreatorSelf)}
                                                                title={isCreatorSelf ? "Four-eyes: another administrator must approve your request" : "Approve with MFA"}
                                                                onClick={() => setMfaTarget({ refundId: rc.id, mode: "approve", note: "Approved after peer check" })}
                                                            >
                                                                {isCreatorSelf ? "Awaiting Peer Admin" : "Peer Approve (MFA)"}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="pm-button ob-btn-danger"
                                                                onClick={() => void decideFinanceRefundCase(rc.id, { decision: "reject", decisionNote: "Rejected upon review" }).then(() => loadCurrentView())}
                                                            >
                                                                Reject
                                                            </button>
                                                        </>
                                                    )}
                                                    {rc.status === "approved" && (
                                                        <button
                                                            type="button"
                                                            className="pm-button ob-btn-primary"
                                                            onClick={() => setMfaTarget({ refundId: rc.id, mode: "submit", note: "" })}
                                                        >
                                                            Submit to Razorpay (MFA)
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                                {(refundsData?.cases ?? []).length === 0 && (
                                    <tr><td colSpan={6} className="text-center py-6 opacity-65">No refund cases created yet.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            {/* INFRASTRUCTURE & OPERATING EXPENSES */}
            {activeView === "expenses" && (
                <section className="pm-stack">
                    <form className="pm-panel pm-stack" onSubmit={handleRecordExpense}>
                        <h2>Record Infrastructure or Operating Expense</h2>
                        <div className="ob-form-grid">
                            <label className="ob-field">
                                <span>Category</span>
                                <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value as ExpenseCategory })}>
                                    {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, lbl]) => (
                                        <option key={k} value={k}>{lbl}</option>
                                    ))}
                                </select>
                            </label>
                            <label className="ob-field">
                                <span>Record Source</span>
                                <select value={expForm.sourceType} onChange={(e) => setExpForm({ ...expForm, sourceType: e.target.value as ExpenseSourceType })}>
                                    <option value="provider_invoice">Provider Invoice (Actual)</option>
                                    <option value="approved_manual">Approved Manual Expense</option>
                                    <option value="estimate">Estimated Expense (Accrual)</option>
                                </select>
                            </label>
                            <label className="ob-field">
                                <span>Vendor</span>
                                <input required value={expForm.vendor} onChange={(e) => setExpForm({ ...expForm, vendor: e.target.value })} placeholder="AWS / Cloudinary / Resend" />
                            </label>
                            <label className="ob-field">
                                <span>Invoice Reference</span>
                                <input required value={expForm.invoiceRef} onChange={(e) => setExpForm({ ...expForm, invoiceRef: e.target.value })} placeholder="INV-2026-12-001" />
                            </label>
                            <label className="ob-field">
                                <span>Currency</span>
                                <select value={expForm.originalCurrency} onChange={(e) => setExpForm({ ...expForm, originalCurrency: e.target.value })}>
                                    <option value="INR">INR (₹)</option>
                                    <option value="USD">USD ($)</option>
                                </select>
                            </label>
                            <label className="ob-field">
                                <span>Amount (Major units)</span>
                                <input type="number" step="0.01" min="0.01" required value={expForm.amountMajor} onChange={(e) => setExpForm({ ...expForm, amountMajor: e.target.value })} placeholder="2800.00" />
                            </label>
                        </div>
                        {expForm.originalCurrency !== "INR" && (
                            <label className="ob-field">
                                <span>Recorded Exchange Rate (USD → INR)</span>
                                <select value={expForm.exchangeRateId} onChange={(e) => setExpForm({ ...expForm, exchangeRateId: e.target.value })}>
                                    <option value="">Leave unconverted until FX rate set</option>
                                    {(expensesData?.exchangeRates ?? []).map((fx: any) => (
                                        <option key={fx.id} value={fx.id}>
                                            {fx.from_currency} → {fx.to_currency} ({(fx.rateMicros / 1_000_000).toFixed(4)} as of {fx.effective_date})
                                        </option>
                                    ))}
                                </select>
                            </label>
                        )}
                        <div className="flex justify-end">
                            <button type="submit" className="pm-button ob-btn-primary">Save Expense Record</button>
                        </div>
                    </form>

                    <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Operating expenses list">
                        <table className="ob-table">
                            <thead>
                                <tr>
                                    <th>Expense Ref</th>
                                    <th>Vendor / Invoice</th>
                                    <th>Category</th>
                                    <th>Source Class</th>
                                    <th>Period</th>
                                    <th className="num">Original</th>
                                    <th className="num">Effective INR</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(expensesData?.expenses ?? []).map((ex: any) => (
                                    <tr key={ex.id}>
                                        <td><strong>{ex.expenseRef}</strong></td>
                                        <td>{ex.vendor}<div className="text-[11px] opacity-65">{ex.invoiceRef}</div></td>
                                        <td>{EXPENSE_CATEGORY_LABELS[ex.category as ExpenseCategory] ?? ex.category}</td>
                                        <td><BusinessStatusBadge status={ex.sourceType} /></td>
                                        <td className="text-xs">{ex.periodStart} → {ex.periodEnd}</td>
                                        <td className="num">{ex.originalCurrency} {(Number(ex.originalAmountMinor) / 100).toFixed(2)}</td>
                                        <td className="num font-semibold">{ex.effectiveInrPaise != null ? formatPaiseToInr(ex.effectiveInrPaise) : "Unconverted FX"}</td>
                                        <td>
                                            <button
                                                type="button"
                                                className="pm-button"
                                                onClick={() => {
                                                    const delta = Number(window.prompt("Append adjustment in INR (e.g. -150 for credit note or 250 for surcharge):", "0"));
                                                    if (delta && Number.isFinite(delta)) {
                                                        void adjustOperatingExpenseRecord(ex.id, Math.round(delta * 100), "Admin verified billing adjustment").then(() => loadCurrentView());
                                                    }
                                                }}
                                            >
                                                Adjust
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            {/* IMMUTABLE DOUBLE-ENTRY LEDGER */}
            {activeView === "ledger" && ledgerData && (
                <section className="pm-stack">
                    <div className="ob-table-scroll" tabIndex={0} role="region" aria-label="Chart of accounts balances">
                        <table className="ob-table">
                            <thead>
                                <tr><th>Code</th><th>Account Name</th><th>Type</th><th className="num">Debits</th><th className="num">Credits</th></tr>
                            </thead>
                            <tbody>
                                {ledgerData.accounts.map((acc) => (
                                    <tr key={acc.code}>
                                        <td><code>{acc.code}</code></td>
                                        <td>{acc.name}</td>
                                        <td>{acc.accountType}</td>
                                        <td className="num">{formatPaiseToInr(Number(acc.debitsPaise))}</td>
                                        <td className="num">{formatPaiseToInr(Number(acc.creditsPaise))}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            {/* REFUND REQUEST MODAL */}
            {refundModalOpen && (
                <dialog open className="ob-dialog">
                    <form className="pm-stack" onSubmit={handleCreateRefund}>
                        <div className="flex justify-between items-center">
                            <h2>Open Refund Eligibility Review</h2>
                            <button type="button" className="pm-button" onClick={() => setRefundModalOpen(false)}>Close</button>
                        </div>
                        <label className="ob-field">
                            <span>Transaction ID (UUID)</span>
                            <input required value={refundForm.transactionId} onChange={(e) => setRefundForm({ ...refundForm, transactionId: e.target.value })} />
                        </label>
                        <label className="ob-field">
                            <span>Refund Amount (INR)</span>
                            <input type="number" step="0.01" min="1" required value={refundForm.amountRupees} onChange={(e) => setRefundForm({ ...refundForm, amountRupees: e.target.value })} />
                        </label>
                        <label className="ob-field">
                            <span>Reason Category</span>
                            <select value={refundForm.reasonCategory} onChange={(e) => setRefundForm({ ...refundForm, reasonCategory: e.target.value })}>
                                <option value="content_inaccessible">Content inaccessible after capture</option>
                                <option value="duplicate_charge">Duplicate payment charge</option>
                                <option value="quality_defect">Material quality mismatch</option>
                                <option value="creator_request">Approved creator cancellation</option>
                            </select>
                        </label>
                        <label className="ob-field">
                            <span>Investigation Notes</span>
                            <textarea required rows={3} value={refundForm.reasonDetail} onChange={(e) => setRefundForm({ ...refundForm, reasonDetail: e.target.value })} />
                        </label>
                        <div className="flex justify-end gap-2">
                            <button type="button" className="pm-button" onClick={() => setRefundModalOpen(false)}>Cancel</button>
                            <button type="submit" className="pm-button ob-btn-primary">Create Refund Case</button>
                        </div>
                    </form>
                </dialog>
            )}

            <AdminMfaConfirmDialog
                open={Boolean(mfaTarget)}
                title={mfaTarget?.mode === "approve" ? "Confirm Four-Eyes Refund Approval" : "Authorize Razorpay Refund Submission"}
                description="High-impact financial operations require password + 6-digit TOTP authenticator confirmation."
                confirmLabel={mfaTarget?.mode === "approve" ? "Approve Refund" : "Submit to Razorpay"}
                busy={mfaBusy}
                error={mfaError}
                onClose={() => { setMfaTarget(null); setMfaError(null); }}
                onSubmit={(pw, code) => void handleMfaRefundSubmit(pw, code)}
            />
        </div>
    );
}
