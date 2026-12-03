import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { pool, query } from "../../database/client.js";
import type { NoteFormat } from "../../../../shared/educatorNotes.js";
import { EducatorError } from "./errors.js";
import { applyFolderPaymentWebhookEvent, buyerOwnsNoteViaFolder } from "./noteFolderPayments.js";
import { marketplaceNote } from "./noteMarketplace.js";
import { razorpayConfig, razorpayOrderId, razorpayPaymentId, razorpayRequest, requireRazorpay, validRazorpaySignature } from "./notePaymentProvider.js";
import type { RazorpayPayment } from "./notePaymentProvider.js";
import { recordAnalyticsEvent } from "../adminAnalytics/analyticsEventService.js";
import {
    markWebhookEventResult,
    recordPaymentAttempt,
    recordWebhookEventIdempotent,
    syncMarketplaceOrderToFinance,
} from "../adminBusiness/financeLedgerService.js";

type Purchase = {
    razorpay_order_id: string;
    price_paise: number;
    captured_at: Date | null;
    refunded_at: Date | null;
};

const missing = () => new EducatorError(404, "NOTE_PURCHASE_NOT_FOUND", "This purchase is unavailable.");
const invalidPayment = () => new EducatorError(400, "NOTE_PAYMENT_INVALID", "The payment could not be verified.");

async function findPurchase(note: string, buyer: string): Promise<Purchase | undefined> {
    return (await query("SELECT razorpay_order_id, price_paise, captured_at, refunded_at FROM public.educator_note_purchases WHERE note_id=$1 AND buyer_id=$2", [note, buyer])).rows[0];
}

export async function noteCheckoutStatus(note: string, buyer: string | null) {
    const [purchase, folderOwned] = await Promise.all([
        buyer ? findPurchase(note, buyer) : undefined,
        buyer ? buyerOwnsNoteViaFolder(note, buyer) : false,
    ]);
    const purchased = Boolean((purchase?.captured_at && !purchase.refunded_at) || folderOwned);
    const pending = Boolean(purchase && !purchase.captured_at && !purchased);
    return {
        enabled: Boolean(razorpayConfig()),
        purchased,
        pending,
        ...(pending && purchase ? { pendingPricePaise: purchase.price_paise } : {}),
        refunded: Boolean(purchase?.refunded_at && !folderOwned),
    };
}

async function syncNoteRowToFinance(orderId: string, payment?: RazorpayPayment, client?: PoolClient) {
    try {
        const runner = client ?? await pool.connect();
        try {
            if (!client) await runner.query("BEGIN");
            const { rows: [row] } = await runner.query<{
                note_id: string;
                buyer_id: string;
                price_paise: number;
                razorpay_payment_id: string | null;
                captured_at: Date | null;
                refunded_at: Date | null;
                educator_id: string;
                title: string;
                subject: string;
                has_source: boolean;
            }>(
                `SELECT p.note_id, p.buyer_id, p.price_paise, p.razorpay_payment_id,
                        p.captured_at, p.refunded_at, n.educator_id, n.title, n.subject,
                        (EXISTS (SELECT 1 FROM public.educator_note_sources s WHERE s.note_id = n.id)
                         OR EXISTS (SELECT 1 FROM public.educator_note_approved_sources a WHERE a.note_id = n.id)) AS has_source
                 FROM public.educator_note_purchases p
                 JOIN public.educator_notes n ON n.id = p.note_id
                 WHERE p.razorpay_order_id = $1`,
                [orderId],
            );
            if (row) {
                const feePaise = typeof payment?.fee === "number" && Number.isSafeInteger(payment.fee) ? payment.fee : null;
                await syncMarketplaceOrderToFinance(runner, {
                    kind: "note",
                    sourceId: `${row.buyer_id}:${row.note_id}`,
                    orderId,
                    paymentId: row.razorpay_payment_id,
                    buyerId: row.buyer_id,
                    creatorId: row.educator_id,
                    productId: row.note_id,
                    productTitle: row.title,
                    subject: row.subject,
                    pricePaise: Number(row.price_paise),
                    paymentMethod: payment?.method,
                    providerFeePaise: feePaise,
                    capturedAt: row.captured_at,
                    refundedAt: row.refunded_at,
                    entitlementGranted: Boolean(row.has_source && row.captured_at && !row.refunded_at),
                });
            }
            if (!client) await runner.query("COMMIT");
        } catch (err) {
            if (!client) await runner.query("ROLLBACK").catch(() => {});
            throw err;
        } finally {
            if (!client) runner.release();
        }
    } catch {
        // Non-blocking when orbix_finance migration is not yet applied in isolated unit runs
    }
}

async function recordCaptured(payment: RazorpayPayment, orderId: string, pricePaise: number, client?: PoolClient) {
    if (!razorpayPaymentId(payment.id) || payment.order_id !== orderId
        || payment.amount !== pricePaise || payment.currency !== "INR") throw invalidPayment();
    if (payment.status !== "captured" || payment.amount_refunded === pricePaise) return false;
    const run = client ? client.query.bind(client) : query;
    const result = await run(`UPDATE public.educator_note_purchases SET razorpay_payment_id=$2,
        captured_at=coalesce(captured_at, now()) WHERE razorpay_order_id=$1 AND price_paise=$3
        AND refunded_at IS NULL AND (razorpay_payment_id IS NULL OR razorpay_payment_id=$2)`,
    [orderId, payment.id, pricePaise]);
    if (result.rowCount) {
        await syncNoteRowToFinance(orderId, payment, client);
        void recordPaymentAttempt({
            providerOrderId: orderId,
            providerPaymentId: payment.id,
            paymentMethod: typeof payment.method === "string" ? payment.method : null,
            status: "captured",
        });
        void recordAnalyticsEvent({
            eventName: "payment.razorpay.captured",
            subtitle: `Note order · ₹${(pricePaise / 100).toFixed(0)}`,
            actorType: "system",
            entityType: "note_order",
            entityRef: orderId.slice(-8),
            metadata: { itemType: "note", pricePaise, currency: "INR" },
        });
    }
    return Boolean(result.rowCount);
}

async function orderPayments(orderId: string, config: ReturnType<typeof requireRazorpay>) {
    if (!razorpayOrderId(orderId)) throw invalidPayment();
    const payments = await razorpayRequest<{ items?: RazorpayPayment[] }>(`/orders/${orderId}/payments`, config);
    return payments.items ?? [];
}

export async function confirmNotePayment(note: string, buyer: string, proof?: Record<string, unknown>) {
    const purchase = await findPurchase(note, buyer);
    if (!purchase) throw missing();
    if (purchase.captured_at) return { purchased: !purchase.refunded_at };
    const config = requireRazorpay();
    let payment: RazorpayPayment | undefined;
    if (proof) {
        const paymentId = proof.razorpay_payment_id;
        if (proof.razorpay_order_id !== purchase.razorpay_order_id || !razorpayPaymentId(paymentId)
            || !validRazorpaySignature(`${purchase.razorpay_order_id}|${paymentId}`, proof.razorpay_signature, config.secret)) {
            throw invalidPayment();
        }
        payment = await razorpayRequest<RazorpayPayment>(`/payments/${paymentId}`, config);
        if (payment.id !== paymentId) throw invalidPayment();
    } else {
        payment = (await orderPayments(purchase.razorpay_order_id, config)).find(item => item.status === "captured");
    }
    return { purchased: payment ? await recordCaptured(payment, purchase.razorpay_order_id, purchase.price_paise) : false };
}

export async function startNoteCheckout(client: PoolClient, note: string, buyer: string, expectedPrice: unknown) {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`note-checkout:${buyer}:${note}`]);
    const existing = await client.query<Purchase>(`SELECT razorpay_order_id, price_paise, captured_at, refunded_at
        FROM public.educator_note_purchases WHERE note_id=$1 AND buyer_id=$2`, [note, buyer]);
    const purchase = existing.rows[0];
    if (purchase?.refunded_at) throw new EducatorError(409, "NOTE_PAYMENT_REFUNDED", "This purchase was refunded.");
    if (purchase?.captured_at || await buyerOwnsNoteViaFolder(note, buyer)) return { purchased: true } as const;
    const config = requireRazorpay();
    if (purchase) {
        const payment = (await orderPayments(purchase.razorpay_order_id, config)).find(item => item.status === "captured");
        if (payment && await recordCaptured(payment, purchase.razorpay_order_id, purchase.price_paise, client)) {
            return { purchased: true } as const;
        }
    }
    const listing = await marketplaceNote(note, buyer, client);
    const pricePaise = purchase?.price_paise ?? listing.pricePaise;
    if (expectedPrice !== pricePaise) {
        throw new EducatorError(409, "NOTE_PRICE_CHANGED", "The checkout price changed. Reload the listing to see the current price.");
    }
    if (purchase) {
        return { purchased: false, orderId: purchase.razorpay_order_id, key: config.key, amount: purchase.price_paise } as const;
    }
    const order = await razorpayRequest<{ id?: unknown; amount?: unknown; currency?: unknown }>("/orders", config, {
        amount: listing.pricePaise, currency: "INR", receipt: randomUUID(), partial_payment: false,
    });
    if (!razorpayOrderId(order.id) || order.amount !== listing.pricePaise || order.currency !== "INR") {
        throw new EducatorError(502, "NOTE_CHECKOUT_PROVIDER", "Razorpay returned an invalid order. Try again.");
    }
    const { rows: [noteMeta] } = await client.query(`SELECT folder_id FROM public.educator_notes WHERE id=$1`, [note]);
    await client.query(`INSERT INTO public.educator_note_purchases (note_id, folder_id, buyer_id, razorpay_order_id, price_paise)
        VALUES ($1,$2,$3,$4,$5)`, [note, noteMeta?.folder_id ?? null, buyer, order.id, listing.pricePaise]);
    return { purchased: false, orderId: order.id, key: config.key, amount: listing.pricePaise } as const;
}

export async function applyNotePaymentWebhook(raw: unknown, signature: unknown, providerEventId?: unknown) {
    const config = requireRazorpay();
    if (!Buffer.isBuffer(raw) || !validRazorpaySignature(raw, signature, config.webhookSecret)) throw invalidPayment();
    let event: {
        event?: string;
        payload?: {
            payment?: { entity?: RazorpayPayment };
            refund?: { entity?: { id?: unknown; payment_id?: unknown } };
            dispute?: { entity?: { id?: unknown; payment_id?: unknown; amount?: unknown; reason_code?: unknown } };
        };
    };
    try { event = JSON.parse(raw.toString("utf8")); } catch { throw invalidPayment(); }
    if (!event || typeof event !== "object") throw invalidPayment();

    const eventName = typeof event.event === "string" ? event.event : "unknown";
    const paymentEntity = event.payload?.payment?.entity;
    const refundEntity = event.payload?.refund?.entity;
    const webhookRecord = await recordWebhookEventIdempotent({
        providerEventId: typeof providerEventId === "string" ? providerEventId : null,
        eventType: eventName,
        razorpayOrderId: typeof paymentEntity?.order_id === "string" ? paymentEntity.order_id : null,
        razorpayPaymentId:
            typeof paymentEntity?.id === "string"
                ? paymentEntity.id
                : typeof refundEntity?.payment_id === "string"
                    ? refundEntity.payment_id
                    : null,
        razorpayRefundId: typeof refundEntity?.id === "string" ? refundEntity.id : null,
        signatureVerified: true,
        rawBuffer: raw,
        sanitizedSummary: {
            event: eventName,
            status: typeof paymentEntity?.status === "string" ? paymentEntity.status : null,
            method: typeof paymentEntity?.method === "string" ? paymentEntity.method : null,
            currency: typeof paymentEntity?.currency === "string" ? paymentEntity.currency : null,
        },
    });
    if (webhookRecord.duplicate) {
        return;
    }

    try {
        if (eventName === "payment.captured") {
            const payment = paymentEntity;
            if (!payment || !razorpayOrderId(payment.order_id)) throw invalidPayment();
            const { rows: [purchase] } = await query("SELECT price_paise FROM public.educator_note_purchases WHERE razorpay_order_id=$1", [payment.order_id]);
            if (purchase) {
                await recordCaptured(payment, payment.order_id, purchase.price_paise);
            } else {
                const { rows: [folderPurchase] } = await query(
                    "SELECT price_paise FROM public.educator_note_folder_purchases WHERE razorpay_order_id=$1",
                    [payment.order_id],
                );
                if (folderPurchase
                    && razorpayPaymentId(payment.id)
                    && payment.currency === "INR"
                    && payment.status === "captured"
                    && payment.amount === folderPurchase.price_paise) {
                    await applyFolderPaymentWebhookEvent("payment.captured", payment.order_id, payment.id, folderPurchase.price_paise, payment);
                }
            }
            await markWebhookEventResult(webhookRecord.id, "processed");
            return;
        }
        if (eventName === "payment.failed" && paymentEntity && razorpayOrderId(paymentEntity.order_id)) {
            await recordPaymentAttempt({
                providerOrderId: paymentEntity.order_id,
                providerPaymentId: typeof paymentEntity.id === "string" ? paymentEntity.id : null,
                paymentMethod: typeof paymentEntity.method === "string" ? paymentEntity.method : null,
                status: "failed",
                sanitizedErrorCode: "GATEWAY_PAYMENT_FAILED",
                sanitizedErrorReason: "Provider reported payment failure via webhook.",
            });
            await markWebhookEventResult(webhookRecord.id, "processed");
            return;
        }
        if (eventName === "refund.processed") {
            const paymentId = refundEntity?.payment_id;
            if (!razorpayPaymentId(paymentId)) throw invalidPayment();
            const payment = await razorpayRequest<RazorpayPayment>(`/payments/${paymentId}`, config);
            if (payment.id !== paymentId || !razorpayOrderId(payment.order_id) || payment.currency !== "INR") throw invalidPayment();
            if (payment.amount_refunded === payment.amount) {
                // A refund can arrive before the original capture event.
                await query(`UPDATE public.educator_note_purchases SET razorpay_payment_id=$2,
                    captured_at=coalesce(captured_at, now()), refunded_at=coalesce(refunded_at, now())
                    WHERE razorpay_order_id=$1 AND price_paise=$3 AND (razorpay_payment_id IS NULL OR razorpay_payment_id=$2)`,
                [payment.order_id, paymentId, payment.amount]);
                await syncNoteRowToFinance(payment.order_id, payment);
                void recordAnalyticsEvent({
                    eventName: "payment.razorpay.refunded",
                    subtitle: `Refund processed · ₹${(Number(payment.amount) / 100).toFixed(0)}`,
                    severity: "warning",
                    actorType: "system",
                    entityType: "order",
                    entityRef: String(payment.order_id).slice(-8),
                    metadata: { itemType: "note_or_folder", pricePaise: Number(payment.amount), currency: "INR" },
                });
                await applyFolderPaymentWebhookEvent("refund.processed", payment.order_id, paymentId, Number(payment.amount), payment);
            }
            await markWebhookEventResult(webhookRecord.id, "processed");
            return;
        }
        await markWebhookEventResult(webhookRecord.id, "ignored");
    } catch (err) {
        await markWebhookEventResult(webhookRecord.id, "failed", err instanceof Error ? err.message : "webhook_error");
        throw err;
    }
}

export async function purchasedNoteSource(note: string, buyer: string): Promise<{ format: NoteFormat; bytes: Buffer; title: string; pageCount: number | null }> {
    const { rows: [file] } = await query(`SELECT coalesce(approved.format, s.format) AS format,
        coalesce(approved.source_bytes, s.source_bytes) AS bytes, n.title,
        CASE WHEN approved.note_id IS NULL THEN s.page_count END AS "pageCount"
        FROM public.educator_notes n
        LEFT JOIN public.educator_note_sources s ON s.note_id=n.id
        LEFT JOIN public.educator_note_approved_sources approved ON approved.note_id=n.id
        WHERE n.id=$1 AND (approved.note_id IS NOT NULL OR s.note_id IS NOT NULL)
        AND (
            EXISTS (SELECT 1 FROM public.educator_note_purchases p
                    WHERE p.note_id=n.id AND p.buyer_id=$2 AND p.captured_at IS NOT NULL AND p.refunded_at IS NULL)
            OR EXISTS (SELECT 1 FROM public.educator_note_folder_purchases fp
                       JOIN public.educator_note_folder_purchase_items fpi ON fpi.folder_purchase_id=fp.id
                       WHERE fpi.note_id=n.id AND fp.buyer_id=$2 AND fp.captured_at IS NOT NULL AND fp.refunded_at IS NULL)
        )`, [note, buyer]);
    if (!file) throw missing();
    return file;
}
