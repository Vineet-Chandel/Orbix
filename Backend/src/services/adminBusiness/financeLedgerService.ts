import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { query } from "../../database/client.js";
import {
    computeMonetarySnapshot,
    UNCONFIGURED_PRICING_POLICY,
    type MonetarySnapshot,
    type PricingPolicySpec,
} from "../../../../shared/adminBusiness/pricing.js";
import { recordAnalyticsEvent } from "../adminAnalytics/analyticsEventService.js";

export interface LedgerPostingLine {
    accountCode: string;
    direction: "debit" | "credit";
    amountMinor: number;
    creatorId?: string | null | undefined;
    memo?: string | null | undefined;
}

export interface PostBalancedJournalInput {
    idempotencyKey: string;
    eventType: string;
    sourceTable: string;
    sourceId: string;
    transactionId?: string | null | undefined;
    currency?: "INR";
    accountingPeriod?: string | undefined;
    policyVersion?: string | undefined;
    actorType?: "system" | "admin" | "webhook";
    actorRef?: string | null | undefined;
    correlationId?: string | null | undefined;
    reversesEntryId?: string | null | undefined;
    description: string;
    isDemo?: boolean;
    lines: LedgerPostingLine[];
}

export function currentAccountingPeriod(at: Date = new Date()): string {
    return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function normalizePaymentMethod(raw: unknown): "upi" | "card" | "netbanking" | "wallet" | "emi" | "bank_transfer" | "unknown" {
    const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (val === "upi" || val === "card" || val === "netbanking" || val === "wallet" || val === "emi" || val === "bank_transfer") {
        return val;
    }
    return "unknown";
}

export async function hasFinanceSchema(client?: PoolClient): Promise<boolean> {
    const run = client ? client.query.bind(client) : query;
    try {
        const res = await run(
            `SELECT to_regclass('orbix_finance.financial_transactions')::text AS tbl`,
        );
        return Boolean(res.rows[0]?.tbl);
    } catch {
        return false;
    }
}

export async function getActivePricingPolicy(client?: PoolClient): Promise<PricingPolicySpec> {
    const run = client ? client.query.bind(client) : query;
    try {
        const { rows } = await run(`
            SELECT version, name, configured, listing_discount_bps, platform_commission_bps,
                   processing_fee_bps, tax_on_commission_bps, fee_bearer
            FROM orbix_finance.pricing_policies
            WHERE is_active = true
            ORDER BY effective_from DESC
            LIMIT 1
        `);
        const row = rows[0];
        if (!row) return UNCONFIGURED_PRICING_POLICY;
        return {
            version: row.version,
            name: row.name,
            configured: row.configured,
            listingDiscountBps: Number(row.listing_discount_bps),
            platformCommissionBps: Number(row.platform_commission_bps),
            processingFeeBps: Number(row.processing_fee_bps),
            taxOnCommissionBps: Number(row.tax_on_commission_bps),
            feeBearer: row.fee_bearer,
            roundingStrategy: "half_even_paise",
            currency: "INR",
        };
    } catch {
        return UNCONFIGURED_PRICING_POLICY;
    }
}

export function validateBalancedLines(lines: LedgerPostingLine[]): void {
    if (lines.length < 2) {
        throw new Error("A double-entry journal entry requires at least 2 posting lines.");
    }
    let debits = 0n;
    let credits = 0n;
    for (const line of lines) {
        if (!Number.isSafeInteger(line.amountMinor) || line.amountMinor <= 0) {
            throw new RangeError(`Ledger line amountMinor must be a positive safe integer (got ${line.amountMinor}).`);
        }
        if (line.direction === "debit") debits += BigInt(line.amountMinor);
        else credits += BigInt(line.amountMinor);
    }
    if (debits !== credits) {
        throw new Error(`Unbalanced journal entry: debits (${debits}) !== credits (${credits}).`);
    }
}

export async function postBalancedJournalEntry(
    db: PoolClient,
    input: PostBalancedJournalInput,
): Promise<{ entryId: string; repeated: boolean }> {
    validateBalancedLines(input.lines);

    const period = input.accountingPeriod || currentAccountingPeriod();
    const currency = input.currency || "INR";

    const inserted = await db.query<{ id: string }>(
        `INSERT INTO orbix_finance.ledger_journal_entries (
            idempotency_key, event_type, source_table, source_id, transaction_id,
            currency, accounting_period, policy_version, actor_type, actor_ref,
            correlation_id, reverses_entry_id, description, is_demo
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id`,
        [
            input.idempotencyKey,
            input.eventType,
            input.sourceTable,
            input.sourceId,
            input.transactionId ?? null,
            currency,
            period,
            input.policyVersion ?? UNCONFIGURED_PRICING_POLICY.version,
            input.actorType ?? "system",
            input.actorRef ?? null,
            input.correlationId ?? null,
            input.reversesEntryId ?? null,
            input.description.slice(0, 300),
            Boolean(input.isDemo),
        ],
    );

    if (!inserted.rows[0]) {
        const existing = await db.query<{ id: string }>(
            `SELECT id FROM orbix_finance.ledger_journal_entries WHERE idempotency_key = $1`,
            [input.idempotencyKey],
        );
        return { entryId: existing.rows[0]!.id, repeated: true };
    }

    const entryId = inserted.rows[0].id;
    for (const line of input.lines) {
        await db.query(
            `INSERT INTO orbix_finance.ledger_postings (
                journal_entry_id, account_code, direction, amount_minor, currency, creator_id, memo
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
                entryId,
                line.accountCode,
                line.direction,
                line.amountMinor,
                currency,
                line.creatorId ?? null,
                line.memo ? line.memo.slice(0, 240) : null,
            ],
        );
    }
    return { entryId, repeated: false };
}

export async function reverseJournalEntry(
    db: PoolClient,
    originalEntryId: string,
    reason: string,
    adminId: string,
    correlationId: string,
): Promise<string> {
    const origRes = await db.query<{
        id: string;
        event_type: string;
        source_table: string;
        source_id: string;
        transaction_id: string | null;
        currency: "INR";
        policy_version: string;
        is_demo: boolean;
    }>(
        `SELECT id, event_type, source_table, source_id, transaction_id, currency, policy_version, is_demo
         FROM orbix_finance.ledger_journal_entries WHERE id = $1`,
        [originalEntryId],
    );
    const orig = origRes.rows[0];
    if (!orig) throw new Error("Original journal entry not found.");

    const postings = await db.query<{
        account_code: string;
        direction: "debit" | "credit";
        amount_minor: string;
        creator_id: string | null;
        memo: string | null;
    }>(
        `SELECT account_code, direction, amount_minor::text, creator_id, memo
         FROM orbix_finance.ledger_postings WHERE journal_entry_id = $1 ORDER BY created_at ASC`,
        [originalEntryId],
    );
    const reversedLines: LedgerPostingLine[] = postings.rows.map((p) => ({
        accountCode: p.account_code,
        direction: p.direction === "debit" ? "credit" : "debit",
        amountMinor: Number(p.amount_minor),
        creatorId: p.creator_id,
        memo: `Reversal: ${reason}`.slice(0, 240),
    }));
    const { entryId } = await postBalancedJournalEntry(db, {
        idempotencyKey: `reverse:${originalEntryId}`,
        eventType: `${orig.event_type}.reversal`,
        sourceTable: orig.source_table,
        sourceId: orig.source_id,
        transactionId: orig.transaction_id,
        currency: orig.currency,
        policyVersion: orig.policy_version,
        actorType: "admin",
        actorRef: `adm:${adminId.slice(0, 8)}`,
        correlationId,
        reversesEntryId: originalEntryId,
        description: `Reversing entry for ${originalEntryId.slice(0, 8)}: ${reason}`,
        isDemo: orig.is_demo,
        lines: reversedLines,
    });
    return entryId;
}

export async function recordWebhookEventIdempotent(params: {
    providerEventId?: string | null;
    eventType: string;
    razorpayOrderId?: string | null;
    razorpayPaymentId?: string | null;
    razorpayRefundId?: string | null;
    signatureVerified: boolean;
    rawBuffer: Buffer;
    sanitizedSummary: Record<string, unknown>;
}): Promise<{ id: string | null; duplicate: boolean }> {
    if (!(await hasFinanceSchema())) return { id: null, duplicate: false };
    const payloadSha256 = crypto.createHash("sha256").update(params.rawBuffer).digest("hex");
    const providerEventId =
        params.providerEventId && params.providerEventId.trim()
            ? params.providerEventId.trim().slice(0, 128)
            : `sha256:${payloadSha256}`;

    const res = await query(
        `INSERT INTO orbix_finance.payment_webhook_events (
            provider, provider_event_id, event_type, razorpay_order_id, razorpay_payment_id,
            razorpay_refund_id, signature_verified, payload_sha256, sanitized_summary, processing_status
        ) VALUES ('razorpay', $1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'received')
        ON CONFLICT (provider, provider_event_id) DO NOTHING
        RETURNING id`,
        [
            providerEventId,
            params.eventType.slice(0, 80),
            params.razorpayOrderId ?? null,
            params.razorpayPaymentId ?? null,
            params.razorpayRefundId ?? null,
            params.signatureVerified,
            payloadSha256,
            JSON.stringify(params.sanitizedSummary),
        ],
    );
    if (!res.rows[0]) {
        return { id: null, duplicate: true };
    }
    return { id: res.rows[0].id, duplicate: false };
}

export async function markWebhookEventResult(
    id: string | null,
    status: "processed" | "ignored" | "failed",
    errorMessage?: string | null,
): Promise<void> {
    if (!id) return;
    await query(
        `UPDATE orbix_finance.payment_webhook_events
         SET processing_status = $2, error_message = $3, processed_at = NOW()
         WHERE id = $1`,
        [id, status, errorMessage ? errorMessage.slice(0, 300) : null],
    ).catch(() => {});
}

export async function recordPaymentAttempt(params: {
    providerOrderId: string;
    providerPaymentId?: string | null;
    paymentMethod?: string | null;
    status: "initiated" | "authorized" | "captured" | "failed" | "timeout" | "signature_rejected";
    sanitizedErrorCode?: string | null;
    sanitizedErrorReason?: string | null;
    durationMs?: number | null;
}): Promise<void> {
    if (!(await hasFinanceSchema())) return;
    try {
        await query(
            `INSERT INTO orbix_finance.payment_attempt_logs (
                transaction_id, provider_order_id, provider_payment_id, attempt_number,
                payment_method, status, sanitized_error_code, sanitized_error_reason, duration_ms
            ) VALUES (
                (SELECT id FROM orbix_finance.financial_transactions WHERE provider_order_id = $1 LIMIT 1),
                $1, $2,
                COALESCE((SELECT MAX(attempt_number) + 1 FROM orbix_finance.payment_attempt_logs WHERE provider_order_id = $1), 1),
                $3, $4, $5, $6, $7
            )`,
            [
                params.providerOrderId,
                params.providerPaymentId ?? null,
                normalizePaymentMethod(params.paymentMethod),
                params.status,
                params.sanitizedErrorCode ?? null,
                params.sanitizedErrorReason ? params.sanitizedErrorReason.slice(0, 240) : null,
                params.durationMs ?? null,
            ],
        );
    } catch {
        // Non-blocking audit log
    }
}

export async function syncMarketplaceOrderToFinance(
    db: PoolClient,
    params: {
        kind: "note" | "folder";
        sourceId: string;
        orderId: string;
        paymentId: string | null;
        buyerId: string;
        creatorId: string;
        productId: string;
        productTitle: string;
        subject: string | null;
        pricePaise: number;
        paymentMethod?: unknown;
        providerFeePaise?: number | null;
        capturedAt: Date | null;
        refundedAt: Date | null;
        entitlementGranted: boolean;
    },
): Promise<{ transactionId: string; snapshot: MonetarySnapshot } | null> {
    if (!(await hasFinanceSchema(db))) return null;
    const policy = await getActivePricingPolicy(db);
    const snapshot = computeMonetarySnapshot(params.pricePaise, policy, params.providerFeePaise ?? null, 0);
    const sourceTable = params.kind === "note" ? "public.educator_note_purchases" : "public.educator_note_folder_purchases";
    const txnType = params.kind === "note" ? "note_purchase" : "folder_purchase";
    const status = params.refundedAt ? "refunded" : params.capturedAt ? "captured" : "created";
    const entitlementState = params.refundedAt
        ? "revoked"
        : params.capturedAt
            ? params.entitlementGranted
                ? "granted"
                : "missing"
            : "pending";
    const txnRef = `TXN-${params.orderId.replace(/^order_/, "").slice(0, 14).toUpperCase()}`;
    const orderRef = `ORD-${params.orderId.replace(/^order_/, "").slice(0, 12).toUpperCase()}`;

    const existingSnap = await db.query<{
        id: string;
        policy_version: string;
        commission_bps: number;
        commission_paise: string;
        processing_fee_paise: string;
        tax_paise: string;
        creator_earnings_paise: string;
        captured_at: Date | null;
        refunded_at: Date | null;
    }>(
        `SELECT id, policy_version, commission_bps, commission_paise::text, processing_fee_paise::text,
                tax_paise::text, creator_earnings_paise::text, captured_at, refunded_at
         FROM orbix_finance.financial_transactions
         WHERE source_table = $1 AND source_id = $2
         FOR UPDATE`,
        [sourceTable, params.sourceId],
    );

    let transactionId: string;
    let effectiveSnapshot = snapshot;

    if (existingSnap.rows[0]) {
        const row = existingSnap.rows[0];
        transactionId = row.id;
        // Preserve transaction-time snapshot once captured; never recalculate past sales with new commission rates!
        if (row.captured_at) {
            effectiveSnapshot = {
                originalPricePaise: params.pricePaise,
                listingPricePaise: params.pricePaise,
                discountPaise: 0,
                netSalesPaise: params.pricePaise,
                commissionBps: Number(row.commission_bps),
                commissionPaise: Number(row.commission_paise),
                processingFeePaise: Number(row.processing_fee_paise),
                taxPaise: Number(row.tax_paise),
                creatorEarningsPaise: Number(row.creator_earnings_paise),
                currency: "INR",
                policyVersion: row.policy_version,
                policyConfigured: row.policy_version !== "unconfigured-v1",
            };
        }
        await db.query(
            `UPDATE orbix_finance.financial_transactions
             SET provider_payment_id = COALESCE($2, provider_payment_id),
                 payment_method = CASE WHEN $3 <> 'unknown' THEN $3 ELSE payment_method END,
                 status = $4,
                 entitlement_state = $5,
                 captured_at = COALESCE(captured_at, $6),
                 refunded_at = COALESCE(refunded_at, $7),
                 completed_at = COALESCE($7, $6, completed_at),
                 reconciliation_status = CASE WHEN $4 = 'captured' AND $5 = 'granted' AND provider_payment_id IS NOT NULL THEN 'reconciled' ELSE reconciliation_status END,
                 updated_at = NOW()
             WHERE id = $1`,
            [
                transactionId,
                params.paymentId,
                normalizePaymentMethod(params.paymentMethod),
                status,
                entitlementState,
                params.capturedAt,
                params.refundedAt,
            ],
        );
    } else {
        const inserted = await db.query<{ id: string }>(
            `INSERT INTO orbix_finance.financial_transactions (
                transaction_ref, transaction_type, source_table, source_id, order_ref,
                provider, provider_order_id, provider_payment_id, buyer_id, creator_id,
                product_type, product_id, product_title, subject, payment_method, status,
                reconciliation_status, currency, original_price_paise, listing_price_paise,
                discount_paise, gross_amount_paise, commission_bps, commission_paise,
                processing_fee_paise, tax_paise, creator_earnings_paise, policy_version,
                entitlement_state, captured_at, refunded_at, completed_at, created_at
            ) VALUES (
                $1, $2, $3, $4, $5, 'razorpay', $6, $7, $8, $9,
                $10, $11, $12, $13, $14, $15, $16, 'INR', $17, $18,
                $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, COALESCE($29, $28), NOW()
            ) RETURNING id`,
            [
                txnRef,
                txnType,
                sourceTable,
                params.sourceId,
                orderRef,
                params.orderId,
                params.paymentId,
                params.buyerId,
                params.creatorId,
                params.kind,
                params.productId,
                params.productTitle.slice(0, 255),
                params.subject ? params.subject.slice(0, 120) : null,
                normalizePaymentMethod(params.paymentMethod),
                status,
                status === "captured" && entitlementState === "granted" && params.paymentId ? "reconciled" : "unreconciled",
                snapshot.originalPricePaise,
                snapshot.listingPricePaise,
                snapshot.discountPaise,
                snapshot.netSalesPaise,
                snapshot.commissionBps,
                snapshot.commissionPaise,
                snapshot.processingFeePaise,
                snapshot.taxPaise,
                snapshot.creatorEarningsPaise,
                snapshot.policyVersion,
                entitlementState,
                params.capturedAt,
                params.refundedAt,
            ],
        );
        transactionId = inserted.rows[0]!.id;
    }

    if (params.capturedAt && effectiveSnapshot.netSalesPaise > 0) {
        const lines: LedgerPostingLine[] = [
            {
                accountCode: "1010_GATEWAY_CLEARING",
                direction: "debit",
                amountMinor: effectiveSnapshot.netSalesPaise,
                memo: `${params.kind} capture ${params.orderId}`,
            },
        ];
        if (effectiveSnapshot.creatorEarningsPaise > 0) {
            lines.push({
                accountCode: "2010_CREATOR_PAYABLE",
                direction: "credit",
                amountMinor: effectiveSnapshot.creatorEarningsPaise,
                creatorId: params.creatorId,
                memo: `Creator proceeds (${effectiveSnapshot.policyVersion})`,
            });
        }
        if (effectiveSnapshot.commissionPaise > 0) {
            lines.push({
                accountCode: "4010_PLATFORM_COMMISSION",
                direction: "credit",
                amountMinor: effectiveSnapshot.commissionPaise,
                memo: `Platform commission (${effectiveSnapshot.commissionBps} bps)`,
            });
        }
        if (effectiveSnapshot.processingFeePaise > 0) {
            lines.push({
                accountCode: "5010_PROCESSING_FEES",
                direction: "credit",
                amountMinor: effectiveSnapshot.processingFeePaise,
                memo: "Gateway processing fee allocation",
            });
        }
        if (effectiveSnapshot.taxPaise > 0) {
            lines.push({
                accountCode: "2030_TAX_PAYABLE",
                direction: "credit",
                amountMinor: effectiveSnapshot.taxPaise,
                memo: "Recorded tax allocation",
            });
        }

        await postBalancedJournalEntry(db, {
            idempotencyKey: `capture:${params.orderId}`,
            eventType: "payment.captured",
            sourceTable,
            sourceId: params.sourceId,
            transactionId,
            policyVersion: effectiveSnapshot.policyVersion,
            accountingPeriod: currentAccountingPeriod(params.capturedAt),
            description: `Captured ${params.kind} order ${params.orderId}`,
            lines,
        });
    }

    if (params.refundedAt && effectiveSnapshot.netSalesPaise > 0) {
        const refundLines: LedgerPostingLine[] = [
            {
                accountCode: "1010_GATEWAY_CLEARING",
                direction: "credit",
                amountMinor: effectiveSnapshot.netSalesPaise,
                memo: `Refund out ${params.orderId}`,
            },
        ];
        if (effectiveSnapshot.creatorEarningsPaise > 0) {
            refundLines.push({
                accountCode: "2010_CREATOR_PAYABLE",
                direction: "debit",
                amountMinor: effectiveSnapshot.creatorEarningsPaise,
                creatorId: params.creatorId,
                memo: "Creator payable reversed on refund",
            });
        }
        if (effectiveSnapshot.commissionPaise > 0) {
            refundLines.push({
                accountCode: "4010_PLATFORM_COMMISSION",
                direction: "debit",
                amountMinor: effectiveSnapshot.commissionPaise,
                memo: "Commission reversed on refund",
            });
        }
        if (effectiveSnapshot.processingFeePaise > 0) {
            refundLines.push({
                accountCode: "5010_PROCESSING_FEES",
                direction: "debit",
                amountMinor: effectiveSnapshot.processingFeePaise,
                memo: "Fee reversal on refund",
            });
        }
        if (effectiveSnapshot.taxPaise > 0) {
            refundLines.push({
                accountCode: "2030_TAX_PAYABLE",
                direction: "debit",
                amountMinor: effectiveSnapshot.taxPaise,
                memo: "Tax reversal on refund",
            });
        }
        await postBalancedJournalEntry(db, {
            idempotencyKey: `refund:${params.orderId}`,
            eventType: "payment.refunded",
            sourceTable,
            sourceId: params.sourceId,
            transactionId,
            policyVersion: effectiveSnapshot.policyVersion,
            accountingPeriod: currentAccountingPeriod(params.refundedAt),
            description: `Refunded ${params.kind} order ${params.orderId}`,
            lines: refundLines,
        });
    }

    if (params.capturedAt && !params.refundedAt && !params.entitlementGranted) {
        await db.query(
            `INSERT INTO orbix_finance.reconciliation_cases (
                case_ref, transaction_id, provider_order_id, provider_payment_id,
                discrepancy_type, severity, status, expected_amount_paise, actual_amount_paise,
                difference_paise, recommended_steps
            ) VALUES ($1, $2, $3, $4, 'missing_entitlement', 'critical', 'requires_investigation', $5, $5, 0,
                'Payment is captured in PostgreSQL without an accessible note/folder source or purchase items. Inspect listing sources and buyer entitlement.')
            ON CONFLICT DO NOTHING`,
            [`REC-${params.orderId.slice(-8).toUpperCase()}`, transactionId, params.orderId, params.paymentId, params.pricePaise],
        ).catch(() => {});
        void recordAnalyticsEvent({
            eventName: "finance.reconciliation.discrepancy",
            subtitle: `Missing entitlement on ${params.orderId}`,
            severity: "warning",
            entityType: "reconciliation_case",
            entityRef: params.orderId.slice(-8),
            metadata: { caseType: "missing_entitlement", differencePaise: 0, currency: "INR", source: "order_sync" },
        });
    }

    return { transactionId, snapshot: effectiveSnapshot };
}
