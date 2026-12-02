import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { query } from "../../database/client.js";
import type { NoteFormat } from "../../../../shared/educatorNotes.js";
import { EducatorError } from "./errors.js";
import { applyFolderPaymentWebhookEvent, buyerOwnsNoteViaFolder } from "./noteFolderPayments.js";
import { marketplaceNote } from "./noteMarketplace.js";
import { razorpayConfig, razorpayOrderId, razorpayPaymentId, razorpayRequest, requireRazorpay, validRazorpaySignature } from "./notePaymentProvider.js";
import type { RazorpayPayment } from "./notePaymentProvider.js";
import { recordAnalyticsEvent } from "../adminAnalytics/analyticsEventService.js";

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

export async function applyNotePaymentWebhook(raw: unknown, signature: unknown) {
    const config = requireRazorpay();
    if (!Buffer.isBuffer(raw) || !validRazorpaySignature(raw, signature, config.webhookSecret)) throw invalidPayment();
    let event: { event?: string; payload?: { payment?: { entity?: RazorpayPayment }; refund?: { entity?: { payment_id?: unknown } } } };
    try { event = JSON.parse(raw.toString("utf8")); } catch { throw invalidPayment(); }
    if (!event || typeof event !== "object") throw invalidPayment();
    if (event.event === "payment.captured") {
        const payment = event.payload?.payment?.entity;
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
                await applyFolderPaymentWebhookEvent("payment.captured", payment.order_id, payment.id, folderPurchase.price_paise);
            }
        }
    }
    if (event.event === "refund.processed") {
        const paymentId = event.payload?.refund?.entity?.payment_id;
        if (!razorpayPaymentId(paymentId)) throw invalidPayment();
        const payment = await razorpayRequest<RazorpayPayment>(`/payments/${paymentId}`, config);
        if (payment.id !== paymentId || !razorpayOrderId(payment.order_id) || payment.currency !== "INR") throw invalidPayment();
        if (payment.amount_refunded === payment.amount) {
            // A refund can arrive before the original capture event.
            await query(`UPDATE public.educator_note_purchases SET razorpay_payment_id=$2,
                captured_at=coalesce(captured_at, now()), refunded_at=coalesce(refunded_at, now())
                WHERE razorpay_order_id=$1 AND price_paise=$3 AND (razorpay_payment_id IS NULL OR razorpay_payment_id=$2)`,
            [payment.order_id, paymentId, payment.amount]);
            void recordAnalyticsEvent({
                eventName: "payment.razorpay.refunded",
                subtitle: `Refund processed · ₹${(Number(payment.amount) / 100).toFixed(0)}`,
                severity: "warning",
                actorType: "system",
                entityType: "order",
                entityRef: String(payment.order_id).slice(-8),
                metadata: { itemType: "note_or_folder", pricePaise: Number(payment.amount), currency: "INR" },
            });
            await applyFolderPaymentWebhookEvent("refund.processed", payment.order_id, paymentId, Number(payment.amount));
        }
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
