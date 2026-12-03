import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import {
    noteFolderKey,
    type NoteFormat,
    type PurchasedLibraryFolder,
    type PurchasedLibraryNote,
} from "../../../../shared/educatorNotes.js";
import { pool, query } from "../../database/client.js";
import { syncMarketplaceOrderToFinance } from "../adminBusiness/financeLedgerService.js";
import { EducatorError } from "./errors.js";
import { educatorDisplayName } from "./identity.js";
import {
    razorpayConfig,
    razorpayOrderId,
    razorpayPaymentId,
    razorpayRequest,
    requireRazorpay,
    validRazorpaySignature,
    type RazorpayPayment,
} from "./notePaymentProvider.js";
import { noteId } from "./notes.js";
import { PUBLIC_EDUCATOR_ELIGIBILITY } from "./publicProfiles.js";

const missingFolder = () => new EducatorError(404, "NOTE_FOLDER_NOT_FOUND", "This notes folder is unavailable for purchase.");
const checkoutNotFound = () => new EducatorError(404, "NOTE_CHECKOUT_NOT_FOUND", "We could not find that checkout session.");

export interface FolderCheckoutStatus {
    enabled: boolean;
    purchased: boolean;
    pending: boolean;
    pendingPricePaise?: number;
    refunded: boolean;
    bundleAvailable: boolean;
    ownedAllNotes: boolean;
    ownedNoteIds: string[];
    pricePaise: number | null;
}

async function folderOrderPayments(orderId: string, config: NonNullable<ReturnType<typeof razorpayConfig>>) {
    const body = await razorpayRequest<{ items?: unknown }>(`/orders/${orderId}/payments`, config);
    return Array.isArray(body?.items) ? (body.items as RazorpayPayment[]) : [];
}

async function syncFolderRowToFinance(orderId: string, payment?: RazorpayPayment, client?: PoolClient) {
    try {
        const runner = client ?? await pool.connect();
        try {
            if (!client) await runner.query("BEGIN");
            const { rows: [row] } = await runner.query<{
                id: string;
                folder_id: string;
                buyer_id: string;
                price_paise: number;
                razorpay_payment_id: string | null;
                captured_at: Date | null;
                refunded_at: Date | null;
                educator_id: string;
                folder_name_snapshot: string;
                item_count: number;
                source_count: number;
            }>(
                `SELECT fp.id, fp.folder_id, fp.buyer_id, fp.price_paise, fp.razorpay_payment_id,
                        fp.captured_at, fp.refunded_at, f.educator_id, fp.folder_name_snapshot,
                        COALESCE(items.item_count, 0)::int AS item_count,
                        COALESCE(items.source_count, 0)::int AS source_count
                 FROM public.educator_note_folder_purchases fp
                 JOIN public.educator_note_folders f ON f.id = fp.folder_id
                 LEFT JOIN LATERAL (
                    SELECT count(*)::int AS item_count,
                           count(*) FILTER (WHERE s.note_id IS NOT NULL OR a.note_id IS NOT NULL)::int AS source_count
                    FROM public.educator_note_folder_purchase_items fpi
                    LEFT JOIN public.educator_note_sources s ON s.note_id = fpi.note_id
                    LEFT JOIN public.educator_note_approved_sources a ON a.note_id = fpi.note_id
                    WHERE fpi.folder_purchase_id = fp.id
                 ) items ON true
                 WHERE fp.razorpay_order_id = $1`,
                [orderId],
            );
            if (row) {
                const feePaise = typeof payment?.fee === "number" && Number.isSafeInteger(payment.fee) ? payment.fee : null;
                await syncMarketplaceOrderToFinance(runner, {
                    kind: "folder",
                    sourceId: row.id,
                    orderId,
                    paymentId: row.razorpay_payment_id,
                    buyerId: row.buyer_id,
                    creatorId: row.educator_id,
                    productId: row.folder_id,
                    productTitle: row.folder_name_snapshot,
                    subject: "Bundle",
                    pricePaise: Number(row.price_paise),
                    paymentMethod: payment?.method,
                    providerFeePaise: feePaise,
                    capturedAt: row.captured_at,
                    refundedAt: row.refunded_at,
                    entitlementGranted: Boolean(row.captured_at && !row.refunded_at && row.item_count > 0 && row.item_count === row.source_count),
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
        // Non-blocking when orbix_finance migration is not yet applied
    }
}

async function recordFolderCaptured(payment: RazorpayPayment, orderId: string, pricePaise: number, client?: PoolClient) {
    if (!razorpayPaymentId(payment.id) || payment.status !== "captured" || payment.currency !== "INR" || payment.amount !== pricePaise) {
        return false;
    }
    const runner = client
        ? (sql: string, params: unknown[]) => client.query(sql, params)
        : (sql: string, params: unknown[]) => query(sql, params);
    const { rowCount } = await runner(
        `UPDATE public.educator_note_folder_purchases
         SET razorpay_payment_id = $2,
             captured_at = coalesce(captured_at, now())
         WHERE razorpay_order_id = $1
           AND price_paise = $3
           AND (razorpay_payment_id IS NULL OR razorpay_payment_id = $2)
           AND refunded_at IS NULL`,
        [orderId, payment.id, pricePaise],
    );
    if ((rowCount ?? 0) > 0) {
        await syncFolderRowToFinance(orderId, payment, client);
    }
    return (rowCount ?? 0) > 0;
}

export async function folderCheckoutStatus(folderId: string, buyer: string | null): Promise<FolderCheckoutStatus> {
    const id = noteId(folderId);
    const { rows: [folder] } = await query(
        `SELECT f.price_paise AS "pricePaise",
                f.status,
                f.verified,
                f.is_listed AS listed,
                f.deleted_at IS NULL AS "notDeleted",
                (${PUBLIC_EDUCATOR_ELIGIBILITY}) AS "creatorPublic"
         FROM public.educator_note_folders f
         JOIN public.educator_public_profiles p ON p.educator_id = f.educator_id
         JOIN public.educator_accounts e ON e.id = f.educator_id
         WHERE f.id = $1`,
        [id],
    );

    const { rows: [purchase] } = buyer
        ? await query(
            `SELECT razorpay_order_id AS "orderId",
                    price_paise AS "pricePaise",
                    captured_at AS "capturedAt",
                    refunded_at AS "refundedAt"
             FROM public.educator_note_folder_purchases
             WHERE folder_id = $1 AND buyer_id = $2`,
            [id, buyer],
        )
        : { rows: [] };

    const owned = Boolean(purchase?.capturedAt && !purchase?.refundedAt);
    if (!folder || (!owned && (!folder.notDeleted || !folder.listed || !folder.creatorPublic))) {
        throw missingFolder();
    }

    const { rows: activeNotes } = await query(
        `SELECT n.id
         FROM public.educator_notes n
         WHERE n.folder_id = $1
           AND n.deleted_at IS NULL
           AND n.status = 'published'
           AND n.verified IS TRUE
           AND (
               EXISTS (SELECT 1 FROM public.educator_note_approved_sources a WHERE a.note_id = n.id)
               OR EXISTS (SELECT 1 FROM public.educator_note_sources s WHERE s.note_id = n.id)
           )`,
        [id],
    );
    const activeNoteIds = activeNotes.map((row) => String(row.id));

    let ownedNoteIds: string[] = [];
    if (buyer && activeNoteIds.length > 0) {
        const { rows: ownedRows } = await query(
            `SELECT DISTINCT note_id AS "noteId"
             FROM (
                 SELECT p.note_id
                 FROM public.educator_note_purchases p
                 WHERE p.buyer_id = $1 AND p.note_id = ANY($2::uuid[])
                   AND p.captured_at IS NOT NULL AND p.refunded_at IS NULL
                 UNION ALL
                 SELECT fpi.note_id
                 FROM public.educator_note_folder_purchases fp
                 JOIN public.educator_note_folder_purchase_items fpi ON fpi.folder_purchase_id = fp.id
                 WHERE fp.buyer_id = $1 AND fpi.note_id = ANY($2::uuid[])
                   AND fp.captured_at IS NOT NULL AND fp.refunded_at IS NULL
             ) owned_notes`,
            [buyer, activeNoteIds],
        );
        ownedNoteIds = ownedRows.map((row) => String(row.noteId));
    }

    const pricePaise = folder.pricePaise === null || folder.pricePaise === undefined ? null : Number(folder.pricePaise);
    const bundleAvailable = Boolean(folder.notDeleted)
        && Boolean(folder.creatorPublic)
        && Boolean(folder.listed)
        && folder.status === "published"
        && Boolean(folder.verified)
        && pricePaise !== null
        && activeNoteIds.length > 0;
    const ownedAllNotes = activeNoteIds.length > 0 && ownedNoteIds.length === activeNoteIds.length;
    const pending = Boolean(purchase && !purchase.capturedAt && !purchase.refundedAt);

    return {
        enabled: Boolean(razorpayConfig()),
        purchased: owned,
        pending,
        ...(pending && purchase ? { pendingPricePaise: Number(purchase.pricePaise) } : {}),
        refunded: Boolean(purchase?.refundedAt),
        bundleAvailable,
        ownedAllNotes,
        ownedNoteIds,
        pricePaise,
    };
}

export async function startFolderCheckout(
    client: PoolClient,
    folderIdInput: string,
    buyer: string,
    expectedPrice: unknown,
    expectedNoteIds?: unknown,
    expectedOwnedNoteCount?: unknown,
) {
    const folderId = noteId(folderIdInput);
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`folder-checkout:${buyer}:${folderId}`]);

    const { rows: [existing] } = await client.query(
        `SELECT id, razorpay_order_id AS "orderId", price_paise AS "pricePaise",
                captured_at AS "capturedAt", refunded_at AS "refundedAt"
         FROM public.educator_note_folder_purchases
         WHERE buyer_id = $1 AND folder_id = $2
         FOR UPDATE`,
        [buyer, folderId],
    );
    if (existing?.refundedAt) {
        throw new EducatorError(409, "NOTE_PAYMENT_REFUNDED", "This folder purchase was refunded.");
    }
    if (existing?.capturedAt) {
        return { purchased: true } as const;
    }

    const config = requireRazorpay();
    if (existing) {
        const payment = (await folderOrderPayments(String(existing.orderId), config)).find((item) => item.status === "captured");
        if (payment && await recordFolderCaptured(payment, String(existing.orderId), Number(existing.pricePaise), client)) {
            return { purchased: true } as const;
        }
    }

    const { rows: [folder] } = await client.query(
        `SELECT f.id,
                f.name,
                f.price_paise AS "pricePaise",
                f.status,
                f.verified,
                f.is_listed AS listed,
                f.revision,
                ${educatorDisplayName} AS "creatorName"
         FROM public.educator_note_folders f
         JOIN public.educator_public_profiles p ON p.educator_id = f.educator_id
         JOIN public.educator_accounts e ON e.id = f.educator_id
         LEFT JOIN public.educator_platform_accounts a ON a.id = e.primary_platform_id AND a.educator_id = e.id AND a.platform <> 'x'
         LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = a.id
         WHERE ${PUBLIC_EDUCATOR_ELIGIBILITY}
           AND f.id = $1
           AND f.deleted_at IS NULL
           AND f.is_listed IS TRUE
           AND f.status = 'published'
           AND f.verified IS TRUE
           AND f.price_paise IS NOT NULL
         FOR UPDATE OF f`,
        [folderId],
    );
    if (!folder) throw missingFolder();

    const livePricePaise = Number(folder.pricePaise);
    if (expectedPrice !== livePricePaise) {
        throw new EducatorError(
            409,
            "NOTE_PRICE_CHANGED",
            "The folder listing price was updated. Reload the folder page to see the current price.",
        );
    }

    const { rows: noteRows } = await client.query(
        `SELECT n.id
         FROM public.educator_notes n
         WHERE n.folder_id = $1
           AND n.deleted_at IS NULL
           AND n.status = 'published'
           AND n.verified IS TRUE
           AND (
               EXISTS (SELECT 1 FROM public.educator_note_approved_sources a WHERE a.note_id = n.id)
               OR EXISTS (SELECT 1 FROM public.educator_note_sources s WHERE s.note_id = n.id)
           )
         ORDER BY n.first_published_at ASC NULLS LAST, n.id ASC
         FOR SHARE OF n`,
        [folderId],
    );
    const activeNoteIds = noteRows.map((row) => String(row.id));
    if (activeNoteIds.length === 0) {
        throw new EducatorError(409, "NOTE_FOLDER_EMPTY", "This folder has no published notes available for purchase yet.");
    }

    const { rows: owned } = await client.query(
        `SELECT note_id FROM public.educator_note_purchases
         WHERE buyer_id = $1 AND note_id = ANY($2::uuid[]) AND captured_at IS NOT NULL AND refunded_at IS NULL
         UNION
         SELECT i.note_id FROM public.educator_note_folder_purchases p
         JOIN public.educator_note_folder_purchase_items i ON i.folder_purchase_id = p.id
         WHERE p.buyer_id = $1 AND i.note_id = ANY($2::uuid[]) AND p.captured_at IS NOT NULL AND p.refunded_at IS NULL`,
        [buyer, activeNoteIds],
    );
    if (owned.length >= activeNoteIds.length) {
        throw new EducatorError(
            409,
            "NOTE_FOLDER_ALL_NOTES_OWNED",
            "You already own every published note in this folder.",
        );
    }
    const expected = Array.isArray(expectedNoteIds) && expectedNoteIds.length === activeNoteIds.length
        ? new Set(expectedNoteIds) : null;
    if ((expectedNoteIds !== undefined && (!expected || activeNoteIds.some(id => !expected.has(id))))
        || (expectedOwnedNoteCount !== undefined && expectedOwnedNoteCount !== owned.length)
        || (owned.length > 0 && expectedOwnedNoteCount === undefined)) {
        throw new EducatorError(409, "NOTE_FOLDER_CONTENT_CHANGED", "Review the current collection and the notes you already own before checking out.");
    }

    const folderName = String(folder.name);
    const creatorName = String(folder.creatorName ?? "");

    if (existing && Number(existing.pricePaise) === livePricePaise) {
        await client.query(`DELETE FROM public.educator_note_folder_purchase_items WHERE folder_purchase_id = $1`, [existing.id]);
        await client.query(
            `INSERT INTO public.educator_note_folder_purchase_items (folder_purchase_id, note_id)
             SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
            [existing.id, activeNoteIds],
        );
        return {
            purchased: false,
            orderId: String(existing.orderId),
            key: config.key,
            amount: livePricePaise,
        } as const;
    }

    const order = await razorpayRequest<{ id?: unknown; amount?: unknown; currency?: unknown }>("/orders", config, {
        amount: livePricePaise,
        currency: "INR",
        receipt: randomUUID(),
        partial_payment: false,
    });
    if (!razorpayOrderId(order.id) || order.amount !== livePricePaise || order.currency !== "INR") {
        throw new EducatorError(502, "NOTE_CHECKOUT_PROVIDER", "Razorpay returned an invalid order. Try again.");
    }

    const { rows: [saved] } = await client.query(
        `INSERT INTO public.educator_note_folder_purchases
             (folder_id, buyer_id, razorpay_order_id, price_paise, folder_name_snapshot, creator_name_snapshot)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (buyer_id, folder_id) DO UPDATE
             SET razorpay_order_id = excluded.razorpay_order_id,
                 price_paise = excluded.price_paise,
                 folder_name_snapshot = excluded.folder_name_snapshot,
                 creator_name_snapshot = excluded.creator_name_snapshot,
                 created_at = now()
         WHERE public.educator_note_folder_purchases.captured_at IS NULL
         RETURNING id`,
        [folderId, buyer, order.id, livePricePaise, folderName, creatorName],
    );

    await client.query(`DELETE FROM public.educator_note_folder_purchase_items WHERE folder_purchase_id = $1`, [saved.id]);
    await client.query(
        `INSERT INTO public.educator_note_folder_purchase_items (folder_purchase_id, note_id)
         SELECT $1, unnest($2::uuid[])
         ON CONFLICT DO NOTHING`,
        [saved.id, activeNoteIds],
    );

    return {
        purchased: false,
        orderId: order.id,
        key: config.key,
        amount: livePricePaise,
    } as const;
}

export async function confirmFolderPayment(
    buyer: string,
    input: {
        folderId: unknown;
        proof?: {
            razorpay_order_id?: unknown;
            razorpay_payment_id?: unknown;
            razorpay_signature?: unknown;
        };
        razorpay_order_id?: unknown;
        razorpay_payment_id?: unknown;
        razorpay_signature?: unknown;
        razorpayOrderId?: unknown;
        razorpayPaymentId?: unknown;
        razorpaySignature?: unknown;
        orderId?: unknown;
        paymentId?: unknown;
        signature?: unknown;
    },
) {
    const folderId = noteId(input.folderId);
    const proof = input.proof && typeof input.proof === "object" ? input.proof : undefined;
    const orderId = proof?.razorpay_order_id ?? input.razorpay_order_id ?? input.orderId ?? input.razorpayOrderId;
    const paymentId = proof?.razorpay_payment_id ?? input.razorpay_payment_id ?? input.paymentId ?? input.razorpayPaymentId;
    const signature = proof?.razorpay_signature ?? input.razorpay_signature ?? input.signature ?? input.razorpaySignature;

    if (!razorpayOrderId(orderId) || !razorpayPaymentId(paymentId)) {
        throw new EducatorError(400, "NOTE_PAYMENT_INVALID", "Enter valid Razorpay payment details.");
    }
    const config = requireRazorpay();
    if (!validRazorpaySignature(`${orderId}|${paymentId}`, signature, config.secret)) {
        throw new EducatorError(400, "NOTE_PAYMENT_SIGNATURE_INVALID", "Could not verify the payment signature.");
    }

    const { rows: [existing] } = await query(
        `SELECT id, price_paise AS "pricePaise", razorpay_payment_id AS "paymentId",
                captured_at AS "capturedAt", refunded_at AS "refundedAt"
         FROM public.educator_note_folder_purchases
         WHERE folder_id = $1 AND buyer_id = $2 AND razorpay_order_id = $3`,
        [folderId, buyer, orderId],
    );
    if (!existing) throw checkoutNotFound();

    if (existing.refundedAt) {
        throw new EducatorError(409, "NOTE_PAYMENT_REFUNDED", "This folder purchase was refunded.");
    }
    if (existing.capturedAt && existing.paymentId === paymentId) {
        return { purchased: true } as const;
    }

    const payment = await razorpayRequest<RazorpayPayment>(`/payments/${paymentId}`, config);
    if (
        payment?.id !== paymentId
        || payment?.order_id !== orderId
        || payment?.currency !== "INR"
        || Number(payment?.amount) !== Number(existing.pricePaise)
        || Number(payment?.amount_refunded ?? 0) > 0
    ) {
        throw new EducatorError(409, "NOTE_PAYMENT_UNVERIFIED", "Payment details do not match this folder order.");
    }
    if (payment.status !== "captured") {
        return { purchased: false } as const;
    }

    const captured = await recordFolderCaptured(payment, orderId, Number(existing.pricePaise));
    if (!captured) {
        throw new EducatorError(409, "NOTE_PAYMENT_CONFLICT", "Another payment was already recorded for this order.");
    }
    return { purchased: true } as const;
}

export async function applyFolderPaymentWebhookEvent(
    event: string,
    orderId: string,
    paymentId: string,
    amount: number,
    payment?: RazorpayPayment,
): Promise<boolean> {
    if (event === "payment.captured") {
        const { rowCount } = await query(
            `UPDATE public.educator_note_folder_purchases
             SET razorpay_payment_id = $3,
                 captured_at = coalesce(captured_at, now())
             WHERE razorpay_order_id = $1
               AND price_paise = $2
               AND (razorpay_payment_id IS NULL OR razorpay_payment_id = $3)
               AND refunded_at IS NULL`,
            [orderId, amount, paymentId],
        );
        if ((rowCount ?? 0) > 0) await syncFolderRowToFinance(orderId, payment);
        return (rowCount ?? 0) > 0;
    }

    if (event === "refund.processed" || event === "payment.refunded") {
        const { rowCount } = await query(
            `UPDATE public.educator_note_folder_purchases
             SET razorpay_payment_id = $2,
                 captured_at = coalesce(captured_at, now()),
                 refunded_at = coalesce(refunded_at, now())
             WHERE razorpay_order_id = $1
               AND price_paise = $3
               AND (razorpay_payment_id IS NULL OR razorpay_payment_id = $2)`,
            [orderId, paymentId, amount],
        );
        if ((rowCount ?? 0) > 0) await syncFolderRowToFinance(orderId, payment);
        return (rowCount ?? 0) > 0;
    }

    return false;
}

export async function buyerOwnsNoteViaFolder(noteIdValue: string, buyer: string): Promise<boolean> {
    const { rows: [row] } = await query(
        `SELECT 1
         FROM public.educator_note_folder_purchases fp
         JOIN public.educator_note_folder_purchase_items fpi ON fpi.folder_purchase_id = fp.id
         WHERE fp.buyer_id = $1
           AND fpi.note_id = $2
           AND fp.captured_at IS NOT NULL
           AND fp.refunded_at IS NULL
         LIMIT 1`,
        [buyer, noteIdValue],
    );
    return Boolean(row);
}

function isoString(value: unknown): string {
    return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

export async function listBuyerNotesLibrary(buyer: string): Promise<PurchasedLibraryFolder[]> {
    const [folderPurchaseRows, directNoteRows] = await Promise.all([
        query(
            `SELECT fp.folder_id AS "folderId",
                    f.folder_key AS "folderKey",
                    coalesce(f.name, fp.folder_name_snapshot) AS "folderName",
                    fp.creator_name_snapshot AS "creatorName",
                    p.public_id AS "creatorPublicId",
                    fp.captured_at AS "folderPurchasedAt",
                    (f.deleted_at IS NULL AND f.is_listed IS TRUE AND ${PUBLIC_EDUCATOR_ELIGIBILITY}) AS "folderStillListed",
                    n.id AS "noteId",
                    n.title AS "noteTitle",
                    n.subject AS "noteSubject",
                    n.course AS "noteCourse",
                    n.price_paise AS "notePricePaise",
                    coalesce(a.format, s.format) AS "noteFormat",
                    CASE WHEN a.note_id IS NULL THEN s.page_count END AS "notePageCount",
                    (n.deleted_at IS NULL AND n.status = 'published' AND f.deleted_at IS NULL AND f.is_listed IS TRUE AND ${PUBLIC_EDUCATOR_ELIGIBILITY}) AS "noteStillListed"
             FROM public.educator_note_folder_purchases fp
             JOIN public.educator_note_folder_purchase_items fpi ON fpi.folder_purchase_id = fp.id
             JOIN public.educator_notes n ON n.id = fpi.note_id
             JOIN public.educator_note_folders f ON f.id = fp.folder_id
             LEFT JOIN public.educator_public_profiles p ON p.educator_id = f.educator_id
             LEFT JOIN public.educator_accounts e ON e.id = f.educator_id
             LEFT JOIN public.educator_note_sources s ON s.note_id = n.id
             LEFT JOIN public.educator_note_approved_sources a ON a.note_id = n.id
             WHERE fp.buyer_id = $1
               AND fp.captured_at IS NOT NULL
               AND fp.refunded_at IS NULL
             ORDER BY fp.captured_at DESC, n.first_published_at ASC NULLS LAST, n.id ASC`,
            [buyer],
        ),
        query(
            `SELECT p.note_id AS "noteId",
                    coalesce(p.folder_id, n.folder_id) AS "folderId",
                    coalesce(f.folder_key, '') AS "folderKey",
                    coalesce(f.name, n.subject) AS "folderName",
                    ${educatorDisplayName} AS "creatorName",
                    pp.public_id AS "creatorPublicId",
                    p.captured_at AS "notePurchasedAt",
                    (f.id IS NOT NULL AND f.deleted_at IS NULL AND f.is_listed IS TRUE AND pp.visible IS TRUE AND e.status = 'active' AND e.deactivated_at IS NULL AND e.email_verified_at IS NOT NULL) AS "folderStillListed",
                    n.title AS "noteTitle",
                    n.subject AS "noteSubject",
                    n.course AS "noteCourse",
                    p.price_paise AS "notePricePaise",
                    coalesce(a.format, s.format) AS "noteFormat",
                    CASE WHEN a.note_id IS NULL THEN s.page_count END AS "notePageCount",
                    (n.deleted_at IS NULL AND n.status = 'published' AND (f.id IS NULL OR (f.deleted_at IS NULL AND f.is_listed IS TRUE)) AND pp.visible IS TRUE AND e.status = 'active' AND e.deactivated_at IS NULL AND e.email_verified_at IS NOT NULL) AS "noteStillListed"
             FROM public.educator_note_purchases p
             JOIN public.educator_notes n ON n.id = p.note_id
             LEFT JOIN public.educator_note_folders f ON f.id = coalesce(p.folder_id, n.folder_id)
             LEFT JOIN public.educator_public_profiles pp ON pp.educator_id = n.educator_id
             LEFT JOIN public.educator_accounts e ON e.id = n.educator_id
             LEFT JOIN public.educator_platform_accounts pacc ON pacc.id = e.primary_platform_id AND pacc.educator_id = e.id AND pacc.platform <> 'x'
             LEFT JOIN public.verified_educator_platforms v ON v.platform_account_id = pacc.id
             LEFT JOIN public.educator_note_sources s ON s.note_id = n.id
             LEFT JOIN public.educator_note_approved_sources a ON a.note_id = n.id
             WHERE p.buyer_id = $1
               AND p.captured_at IS NOT NULL
               AND p.refunded_at IS NULL
             ORDER BY p.captured_at DESC, n.first_published_at ASC NULLS LAST, n.id ASC`,
            [buyer],
        ),
    ]);

    const folders = new Map<string, PurchasedLibraryFolder>();
    const seenNotesByFolder = new Map<string, Map<string, PurchasedLibraryNote>>();

    const ensureFolderBucket = (
        folderId: string,
        key: string,
        name: string,
        creatorName: string,
        creatorPublicId: string | null,
        purchasedAsFolder: boolean,
        stillListed: boolean,
        purchasedAt: string,
    ) => {
        let existing = folders.get(folderId);
        if (!existing) {
            existing = {
                folderId,
                key: key || noteFolderKey(name),
                name,
                creatorName,
                creatorPublicId,
                purchasedAsFolder,
                stillListed,
                purchasedAt,
                notes: [],
            };
            folders.set(folderId, existing);
            seenNotesByFolder.set(folderId, new Map());
        } else {
            if (purchasedAsFolder) existing.purchasedAsFolder = true;
            if (purchasedAt > existing.purchasedAt) existing.purchasedAt = purchasedAt;
        }
        return existing;
    };

    for (const row of folderPurchaseRows.rows) {
        const folderId = String(row.folderId);
        const purchasedAt = isoString(row.folderPurchasedAt);
        ensureFolderBucket(
            folderId,
            String(row.folderKey ?? ""),
            String(row.folderName ?? ""),
            String(row.creatorName ?? ""),
            row.creatorPublicId ? String(row.creatorPublicId) : null,
            true,
            Boolean(row.folderStillListed),
            purchasedAt,
        );
        const noteIdValue = String(row.noteId);
        const notesMap = seenNotesByFolder.get(folderId)!;
        if (!notesMap.has(noteIdValue)) {
            notesMap.set(noteIdValue, {
                id: noteIdValue,
                folderId,
                title: String(row.noteTitle),
                subject: String(row.noteSubject),
                course: String(row.noteCourse ?? ""),
                pricePaise: Number(row.notePricePaise),
                format: row.noteFormat as NoteFormat,
                pageCount: row.notePageCount === null || row.notePageCount === undefined ? null : Number(row.notePageCount),
                purchasedAt,
                stillListed: Boolean(row.noteStillListed),
            });
        }
    }

    for (const row of directNoteRows.rows) {
        const folderId = row.folderId ? String(row.folderId) : `subject:${noteFolderKey(String(row.folderName ?? "others"))}`;
        const purchasedAt = isoString(row.notePurchasedAt);
        const folderName = String(row.folderName ?? row.noteSubject ?? "Others");
        ensureFolderBucket(
            folderId,
            String(row.folderKey || noteFolderKey(folderName)),
            folderName,
            String(row.creatorName ?? ""),
            row.creatorPublicId ? String(row.creatorPublicId) : null,
            false,
            Boolean(row.folderStillListed),
            purchasedAt,
        );
        const noteIdValue = String(row.noteId);
        const notesMap = seenNotesByFolder.get(folderId)!;
        if (!notesMap.has(noteIdValue)) {
            notesMap.set(noteIdValue, {
                id: noteIdValue,
                folderId,
                title: String(row.noteTitle),
                subject: String(row.noteSubject),
                course: String(row.noteCourse ?? ""),
                pricePaise: Number(row.notePricePaise),
                format: row.noteFormat as NoteFormat,
                pageCount: row.notePageCount === null || row.notePageCount === undefined ? null : Number(row.notePageCount),
                purchasedAt,
                stillListed: Boolean(row.noteStillListed),
            });
        }
    }

    return Array.from(folders.values())
        .map((folder) => ({
            ...folder,
            notes: Array.from(seenNotesByFolder.get(folder.folderId)!.values()),
        }))
        .sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt));
}
