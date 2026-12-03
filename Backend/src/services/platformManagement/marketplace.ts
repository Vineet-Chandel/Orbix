import type { PoolClient } from "pg";
import {
    NOTE_PREVIEW_MAX_PAGES,
    NOTE_UPLOAD_MAX_BYTES,
    NOTE_UPLOAD_MAX_PAGES,
} from "../../../../shared/educatorNotes.js";
import { formatMetricValue, type AnalyticsQueryWindow } from "../../../../shared/adminAnalytics/contracts.js";
import { getFinanceSection } from "../adminAnalytics/domainModulesAnalyticsService.js";
import { uuidPattern } from "../educators/credentials.js";
import { ManagementError, type Detail, type Domain, type Filters } from "./types.js";

const verificationState = `CASE WHEN item.deleted_at IS NOT NULL THEN 'Archived'
    WHEN item.verification_rejected_at IS NOT NULL THEN 'Rejected'
    WHEN NOT item.verified AND item.verification_requested_at IS NOT NULL THEN 'In review'
    WHEN item.status = 'draft' THEN 'Draft'
    WHEN item.status = 'published' THEN 'Published'
    WHEN item.verified THEN 'Verified, unlisted'
    ELSE 'Unlisted' END`;
const pendingReview = `item.deleted_at IS NULL AND item.status = 'unlisted' AND NOT item.verified
    AND item.verification_requested_at IS NOT NULL AND item.verification_rejected_at IS NULL`;
const bundleListing = `(item.price_paise IS NOT NULL OR item.verification_requested_at IS NOT NULL
    OR item.verification_rejected_at IS NOT NULL OR item.first_published_at IS NOT NULL)`;
const scanState = `CASE WHEN source.note_id IS NULL THEN 'Source missing'
    WHEN source.review_source_sha256 IS NULL THEN 'Receipt unavailable'
    ELSE 'Scan and validation passed' END`;

function listingDirectory(mode: "listings" | "reviews" | "security") {
    const date = mode === "reviews" ? "item.verification_requested_at" : "item.updated_at";
    const restriction = mode === "reviews" ? pendingReview : "item.deleted_at IS NULL";
    const notes = `SELECT 'note:' || item.id::text AS id, item.title, ${verificationState} AS status,
        'Note'::text AS "group", ${date} AS created,
        jsonb_build_object(
            'Creator', creator.username, 'Subject', item.subject, 'Course', nullif(item.course, ''),
            'Revision', item.revision, 'Price (paise)', item.price_paise, 'Format', source.format,
            'File checks', ${scanState}
        ) AS fields
        FROM public.educator_notes item
        JOIN public.educator_accounts creator ON creator.id = item.educator_id
        LEFT JOIN public.educator_note_sources source ON source.note_id = item.id
        WHERE ${restriction}`;
    if (mode === "security") {
        return `SELECT note.id, note.title, note.fields->>'File checks' AS status,
            COALESCE(upper(note.fields->>'Format'), 'No file') AS "group", note.created, note.fields FROM (${notes}) note`;
    }
    return `${notes}
        UNION ALL
        SELECT 'folder:' || item.id::text AS id, item.name AS title, ${verificationState} AS status,
            'Bundle'::text AS "group", ${date} AS created,
            jsonb_build_object(
                'Creator', creator.username, 'Revision', item.revision, 'Price (paise)', item.price_paise
            ) AS fields
        FROM public.educator_note_folders item
        JOIN public.educator_accounts creator ON creator.id = item.educator_id
        WHERE ${restriction} AND ${bundleListing}`;
}

const orderState = `CASE WHEN payment.refunded_at IS NOT NULL THEN 'Refunded'
    WHEN payment.captured_at IS NOT NULL THEN 'Captured'
    ELSE 'Uncaptured' END`;
const orderFingerprint = `md5(payment.note_id::text || ':' || payment.buyer_id::text)`;
const orderDirectory = `SELECT
        'note-order:' || payment.note_id::text || ':' || ${orderFingerprint} AS id,
        note.title, ${orderState} AS status, 'Note'::text AS "group", payment.created_at AS created,
        jsonb_build_object('Price (paise)', payment.price_paise, 'Captured', payment.captured_at,
            'Refunded', payment.refunded_at) AS fields
    FROM public.educator_note_purchases payment
    JOIN public.educator_notes note ON note.id = payment.note_id
    UNION ALL
    SELECT 'bundle-order:' || payment.id::text AS id, payment.folder_name_snapshot AS title,
        ${orderState} AS status, 'Bundle'::text AS "group", payment.created_at AS created,
        jsonb_build_object('Price (paise)', payment.price_paise, 'Captured', payment.captured_at,
            'Refunded', payment.refunded_at) AS fields
    FROM public.educator_note_folder_purchases payment`;

function listingPath(kind: "note" | "folder", id: string) {
    return `/admin/marketplace/listings/${encodeURIComponent(`${kind}:${id}`)}`;
}

function asIso(value: Date | null) {
    return value?.toISOString() ?? null;
}

type NoteRecord = {
    id: string;
    title: string;
    status: string;
    revision: number;
    creator_id: string;
    creator: string;
    subject: string;
    course: string;
    description: string;
    sample: string;
    price_paise: number;
    folder_id: string;
    verified: boolean;
    requested_at: Date | null;
    rejected_at: Date | null;
    first_published_at: Date | null;
    rights_confirmed_at: Date | null;
    changed_at: Date;
    review_open: boolean;
    format: string | null;
    byte_size: number | null;
    page_count: number | null;
    scan_status: string;
    scanned_at: Date | null;
    sha256: string | null;
    review_pages: number;
    previous_source: boolean;
};

async function readNote(db: PoolClient, id: string, lock = false) {
    const { rows: [record] } = await db.query<NoteRecord>(`
        SELECT item.id, item.title, ${verificationState} AS status, item.revision, item.educator_id AS creator_id,
            creator.username AS creator, item.subject, item.course, item.description, item.sample,
            item.price_paise, item.folder_id, item.verified, item.verification_requested_at AS requested_at,
            item.verification_rejected_at AS rejected_at, item.first_published_at, item.rights_confirmed_at,
            item.updated_at AS changed_at, (${pendingReview}) AS review_open,
            source.format, source.byte_size, source.page_count, ${scanState} AS scan_status, source.scanned_at,
            encode(source.review_source_sha256, 'hex') AS sha256,
            (SELECT count(*)::int FROM public.educator_note_preview_pages p
                WHERE p.note_id = item.id AND p.page_number BETWEEN 1 AND LEAST(source.page_count, ${NOTE_PREVIEW_MAX_PAGES})
                    AND substring(p.jpeg_bytes FROM 1 FOR 3) = decode('ffd8ff', 'hex')
            ) AS review_pages,
            EXISTS (SELECT 1 FROM public.educator_note_approved_sources old_source
                WHERE old_source.note_id = item.id) AS previous_source
        FROM public.educator_notes item
        JOIN public.educator_accounts creator ON creator.id = item.educator_id
        LEFT JOIN public.educator_note_sources source ON source.note_id = item.id
        WHERE item.id = $1
        ${lock ? "FOR UPDATE OF item" : ""}`, [id]);
    return record;
}

const noteChecklist = [
    "I reviewed the current rendered preview and its listing description.",
    "I reviewed the subject, price and preview metadata.",
];

function noteApprovalBlock(record: NoteRecord): string | null {
    if (record.previous_source) {
        return "A previous approved source is retained for buyers. Replacement needs a versioned entitlement policy.";
    }
    if (!record.sha256 || !record.scanned_at || !record.byte_size || record.byte_size > NOTE_UPLOAD_MAX_BYTES
        || !record.page_count || record.page_count > NOTE_UPLOAD_MAX_PAGES
        || record.review_pages !== Math.min(record.page_count, NOTE_PREVIEW_MAX_PAGES)) {
        return "The current version needs a successful scan receipt and complete rendered preview. The creator can upload it again.";
    }
    return null;
}

function noteVersion(record: NoteRecord) {
    return record.sha256 ? `${record.revision}.${record.sha256}` : String(record.revision);
}

async function noteDetail(db: PoolClient, id: string): Promise<Detail | null> {
    const note = await readNote(db, id);
    if (!note) return null;
    const { rows: [direct] } = await db.query<{
        captured: number; uncaptured: number; refunded: number; captured_paise: string;
    }>(`
        SELECT count(*) FILTER (WHERE captured_at IS NOT NULL AND refunded_at IS NULL)::int AS captured,
            count(*) FILTER (WHERE captured_at IS NULL)::int AS uncaptured,
            count(*) FILTER (WHERE refunded_at IS NOT NULL)::int AS refunded,
            coalesce(sum(price_paise) FILTER (WHERE captured_at IS NOT NULL AND refunded_at IS NULL), 0)::text AS captured_paise
        FROM public.educator_note_purchases WHERE note_id = $1`, [id]);
    const { rows: [bundled] } = await db.query<{ active: number }>(`
        SELECT count(*)::int AS active
        FROM public.educator_note_folder_purchase_items item
        JOIN public.educator_note_folder_purchases payment ON payment.id = item.folder_purchase_id
        WHERE item.note_id = $1 AND payment.captured_at IS NOT NULL AND payment.refunded_at IS NULL`, [id]);

    const block = note.review_open ? noteApprovalBlock(note) : null;
    const actions: Detail["actions"] = [];
    if (note.review_open) {
        if (block === null) {
            actions.push({
                id: "approve-version", label: "Verify document",
                impact: "Approves this scanned document revision. The creator still confirms selling rights and publishes it.",
                checklist: noteChecklist,
            });
        }
        actions.push({
            id: "reject-version", label: "Reject submission",
            impact: "Closes the current review and keeps the listing unlisted. The creator can resubmit after making changes.",
        });
    }

    const preview = note.sha256 && note.page_count && note.review_pages === Math.min(note.page_count, NOTE_PREVIEW_MAX_PAGES)
        ? { pages: note.review_pages }
        : undefined;
    return {
        title: note.title,
        status: note.status,
        version: noteVersion(note),
        ...(preview ? { preview } : {}),
        tabs: [
            {
                title: "Overview",
                rows: [{ Creator: note.creator, Subject: note.subject, Course: note.course || null,
                    Description: note.description, "Price (paise)": note.price_paise, "Last change": asIso(note.changed_at) }],
            },
            {
                title: "Content Preview",
                rows: [{ Excerpt: note.sample || null, "Rendered pages available": preview?.pages ?? 0 }],
            },
            {
                title: "File Security",
                rows: [{ Revision: note.revision, Format: note.format, Bytes: note.byte_size, Pages: note.page_count,
                    "Upload security": note.scan_status, "Scanned at": asIso(note.scanned_at),
                    "Source SHA-256": note.sha256, "Earlier buyer source retained": note.previous_source }],
            },
            {
                title: "Verification",
                rows: [{ State: note.status, Verified: note.verified, "Submitted at": asIso(note.requested_at),
                    "Rejected at": asIso(note.rejected_at), "First published": asIso(note.first_published_at),
                    "Seller rights last declared": asIso(note.rights_confirmed_at), "Review hold": block }],
            },
            {
                title: "Orders and Entitlements",
                rows: [{ "Captured direct orders": direct?.captured ?? 0, "Uncaptured direct orders": direct?.uncaptured ?? 0,
                    "Refunded direct orders": direct?.refunded ?? 0, "Active bundle entitlements": bundled?.active ?? 0,
                    "Captured direct amount (paise)": direct?.captured_paise ?? "0" }],
            },
        ],
        links: [{ label: "Creator account", path: `/admin/creators/${note.creator_id}` }],
        actions,
    };
}

type BundleRecord = {
    title: string;
    status: string;
    revision: number;
    creator: string;
    creator_id: string;
    description: string;
    is_listed: boolean;
    price_paise: number | null;
    changed_at: Date;
    requested_at: Date | null;
    rejected_at: Date | null;
    first_published_at: Date | null;
    rights_confirmed_at: Date | null;
    review_open: boolean;
};

async function readBundle(db: PoolClient, id: string, lock = false) {
    const { rows: [record] } = await db.query<BundleRecord>(`
        SELECT item.name AS title, ${verificationState} AS status, item.revision,
            creator.username AS creator, item.educator_id AS creator_id, item.description, item.is_listed,
            item.price_paise, item.updated_at AS changed_at, item.verification_requested_at AS requested_at,
            item.verification_rejected_at AS rejected_at, item.first_published_at, item.rights_confirmed_at,
            (${pendingReview}) AS review_open
        FROM public.educator_note_folders item
        JOIN public.educator_accounts creator ON creator.id = item.educator_id
        WHERE item.id = $1 AND ${bundleListing}
        ${lock ? "FOR UPDATE OF item" : ""}`, [id]);
    return record;
}

async function bundleDetail(db: PoolClient, id: string): Promise<Detail | null> {
    const bundle = await readBundle(db, id);
    if (!bundle) return null;
    const { rows: notes } = await db.query<{ id: string; title: string; status: string; revision: number }>(`
        SELECT item.id, item.title, ${verificationState} AS status, item.revision
        FROM public.educator_notes item WHERE item.folder_id = $1 AND item.deleted_at IS NULL
        ORDER BY item.updated_at DESC, item.id LIMIT 100`, [id]);
    return {
        title: bundle.title,
        status: bundle.status,
        version: String(bundle.revision),
        tabs: [
            { title: "Overview", rows: [{ Creator: bundle.creator, Description: bundle.description, Listed: bundle.is_listed,
                "Price (paise)": bundle.price_paise, "Last change": asIso(bundle.changed_at) }] },
            { title: "Current Contents", rows: notes.map(note =>
                ({ Note: note.title, State: note.status, Revision: note.revision })) },
            { title: "Verification", rows: [{ State: bundle.status, "Submitted at": asIso(bundle.requested_at),
                "Rejected at": asIso(bundle.rejected_at), "First published": asIso(bundle.first_published_at),
                "Seller rights last declared": asIso(bundle.rights_confirmed_at),
                "Review hold": bundle.review_open ? "Approval requires an immutable bundle manifest." : null }] },
        ],
        links: [{ label: "Creator account", path: `/admin/creators/${bundle.creator_id}` },
            ...notes.slice(0, 10).map(note => ({ label: note.title, path: listingPath("note", note.id) }))],
        actions: bundle.review_open ? [{
            id: "reject-version", label: "Reject bundle submission",
            impact: "Closes the current bundle review. Its existing notes and purchases keep their current state.",
        }] : [],
    };
}

type OrderRecord = {
    title: string;
    status: string;
    listing_id: string;
    creator_id: string;
    price_paise: number;
    created_at: Date;
    captured_at: Date | null;
    refunded_at: Date | null;
    source_count: number;
    item_count: number;
};

async function orderDetail(db: PoolClient, kind: "bundle-order" | "note-order", id: string, fingerprint?: string): Promise<Detail | null> {
    const bundle = kind === "bundle-order";
    const result = bundle
        ? await db.query<OrderRecord>(`
            SELECT payment.folder_name_snapshot AS title, ${orderState} AS status, payment.folder_id AS listing_id,
                folder.educator_id AS creator_id, payment.price_paise, payment.created_at, payment.captured_at,
                payment.refunded_at, contents.item_count, contents.source_count
            FROM public.educator_note_folder_purchases payment
            JOIN public.educator_note_folders folder ON folder.id = payment.folder_id
            CROSS JOIN LATERAL (
                SELECT count(*)::int AS item_count,
                    count(*) FILTER (WHERE source.note_id IS NOT NULL OR prior.note_id IS NOT NULL)::int AS source_count
                FROM public.educator_note_folder_purchase_items item
                LEFT JOIN public.educator_note_sources source ON source.note_id = item.note_id
                LEFT JOIN public.educator_note_approved_sources prior ON prior.note_id = item.note_id
                WHERE item.folder_purchase_id = payment.id
            ) contents
            WHERE payment.id = $1`, [id])
        : await db.query<OrderRecord>(`
            SELECT note.title, ${orderState} AS status, note.id AS listing_id, note.educator_id AS creator_id,
                payment.price_paise, payment.created_at, payment.captured_at, payment.refunded_at, 1 AS item_count,
                ((source.note_id IS NOT NULL OR prior.note_id IS NOT NULL)::int) AS source_count
            FROM public.educator_note_purchases payment
            JOIN public.educator_notes note ON note.id = payment.note_id
            LEFT JOIN public.educator_note_sources source ON source.note_id = note.id
            LEFT JOIN public.educator_note_approved_sources prior ON prior.note_id = note.id
            WHERE payment.note_id = $1 AND ${orderFingerprint} = $2`, [id, fingerprint]);
    const order = result.rows[0];
    if (!order) return null;

    let entitlement = "Captured";
    if (order.refunded_at) entitlement = "Refunded";
    else if (!order.captured_at) entitlement = "Awaiting capture";
    else if (!order.item_count || order.item_count !== order.source_count) entitlement = "Missing source or purchase items";
    return {
        title: order.title,
        status: order.status,
        version: order.refunded_at?.toISOString() ?? order.captured_at?.toISOString() ?? order.created_at.toISOString(),
        tabs: [
            { title: "Payment Ledger", rows: [{ "Order state": order.status, "Agreed amount (paise)": order.price_paise,
                "Created at": asIso(order.created_at), "Captured at": asIso(order.captured_at),
                "Refunded at": asIso(order.refunded_at), "Provider reconciliation": "Not available in this workspace" }] },
            { title: "Entitlements", rows: [{ "Local diagnostic": entitlement, "Snapshot line items": order.item_count,
                "Line items with a recorded source": order.source_count }] },
        ],
        links: [{ label: "Listing record", path: listingPath(bundle ? "folder" : "note", order.listing_id) },
            { label: "Creator account", path: `/admin/creators/${order.creator_id}` }],
        actions: [],
    };
}

function entityKey(raw: string) {
    const parts = raw.split(":");
    const [kind, id, fingerprint] = parts;
    if (!id || !uuidPattern.test(id)) return null;
    if (parts.length === 2 && (kind === "note" || kind === "folder" || kind === "bundle-order")) {
        return { kind, id } as const;
    }
    if (parts.length === 3 && kind === "note-order" && fingerprint && /^[\da-f]{32}$/.test(fingerprint)) {
        return { kind, id, fingerprint } as const;
    }
    return null;
}

export async function readMarketplaceReviewPreview(
    db: PoolClient, raw: string, version: string, page: number,
): Promise<Buffer | null> {
    const key = entityKey(raw);
    const parts = /^(\d{1,10})\.([\da-f]{64})$/.exec(version);
    if (key?.kind !== "note" || !parts || !Number.isInteger(page) || page < 1 || page > NOTE_PREVIEW_MAX_PAGES) return null;
    const revision = Number(parts[1]);
    if (revision > 2_147_483_647) return null;
    const { rows: [record] } = await db.query<{ jpeg_bytes: Buffer }>(`
        SELECT preview.jpeg_bytes
        FROM public.educator_note_preview_pages preview
        JOIN public.educator_note_sources source ON source.note_id = preview.note_id
        JOIN public.educator_notes note ON note.id = preview.note_id
        WHERE preview.note_id = $1 AND note.revision = $2 AND preview.page_number = $3
            AND source.review_source_sha256 = decode($4, 'hex') AND source.page_count >= $3
            AND substring(preview.jpeg_bytes FROM 1 FOR 3) = decode('ffd8ff', 'hex')`,
    [key.id, revision, page, parts[2]]);
    return record?.jpeg_bytes ?? null;
}

function reportingWindow(filters: Filters): AnalyticsQueryWindow {
    const end = filters.to ? new Date(filters.to) : new Date();
    const start = filters.from ? new Date(filters.from) : new Date(end.getTime() - 30 * 86_400_000);
    const duration = Math.max(3_600_000, end.getTime() - start.getTime());
    return {
        preset: "custom", fromIso: start.toISOString(), toIso: end.toISOString(),
        prevFromIso: new Date(start.getTime() - duration).toISOString(), prevToIso: start.toISOString(),
        granularity: duration <= 48 * 3_600_000 ? "hour" : "day", timezone: filters.timezone ?? "UTC", compare: filters.compare ?? true,
    };
}

export const marketplaceDomain: Domain = {
    directory: listingDirectory("listings"),
    views: {
        listings: listingDirectory("listings"),
        reviews: listingDirectory("reviews"),
        security: listingDirectory("security"),
        orders: orderDirectory,
    },
    async summary(db, filters) {
        const finance = await getFinanceSection(reportingWindow(filters), db);
        const { rows: lifecycle } = await db.query<{ kind: string; state: string; total: string }>(`
            SELECT kind, state, count(*)::text AS total
            FROM (
                SELECT 'Notes' AS kind, ${verificationState} AS state
                FROM public.educator_notes item WHERE item.deleted_at IS NULL
                UNION ALL
                SELECT 'Bundles', ${verificationState}
                FROM public.educator_note_folders item WHERE item.deleted_at IS NULL AND ${bundleListing}
            ) listing GROUP BY kind, state ORDER BY kind, state`);
        const { rows: topics } = await db.query<{ subject: string; total: string }>(`
            SELECT subject, count(*)::text AS total FROM public.educator_notes WHERE deleted_at IS NULL
            GROUP BY subject ORDER BY count(*) DESC, subject ASC LIMIT 10`);
        const { rows: prices } = await db.query<{ slot: number; total: string }>(`
            SELECT width_bucket(price_paise, ARRAY[100, 10000, 50000, 100000]) AS slot, count(*)::text AS total
            FROM public.educator_notes WHERE deleted_at IS NULL AND status = 'published'
            GROUP BY slot ORDER BY slot`);
        const { rows: backlog } = await db.query<{ slot: number; total: string }>(`
            SELECT width_bucket(extract(epoch FROM (now() - requested_at)) / 86400, ARRAY[0, 1, 3, 7, 30]) AS slot,
                count(*)::text AS total
            FROM (
                SELECT item.verification_requested_at AS requested_at FROM public.educator_notes item WHERE ${pendingReview}
                UNION ALL
                SELECT item.verification_requested_at FROM public.educator_note_folders item WHERE ${pendingReview}
            ) submitted
            GROUP BY slot ORDER BY slot`);

        const count = (state?: string) => lifecycle
            .filter(row => state === undefined || row.state === state).reduce((sum, row) => sum + Number(row.total), 0);
        const periodMetric = (id: string, fallbackLabel: string) => {
            const metric = finance.kpis.find(kpi => kpi.id === id);
            return {
                label: metric?.label ?? fallbackLabel,
                value: metric?.formattedValue ?? null,
                ...(metric?.delta.previous !== null && metric?.delta.previous !== undefined
                    ? { previous: formatMetricValue(metric.delta.previous, metric.unit) }
                    : {}),
            };
        };
        const capture = finance.charts.find(chart => chart.id === "fin-rev-trend");
        const salesBridge = finance.charts.find(chart => chart.id === "fin-rev-waterfall")?.waterfallSteps ?? [];
        const moneyMovements = salesBridge.filter(step => step.kind === "increase" || step.kind === "decrease");
        const statuses = [...new Set(lifecycle.map(row => row.state))];
        return {
            kpis: [
                { label: "Current listings", value: count() },
                { label: "Published records", value: count("Published") },
                { label: "Pending reviews", value: count("In review") },
                { label: "Rejected listings", value: count("Rejected") },
                periodMetric("fin-gross", "Gross captured (INR)"),
                periodMetric("fin-refunded", "Refunded amount"),
                periodMetric("fin-net", "Captured after refunds"),
            ],
            charts: [
                {
                    title: "Captured orders eligible after refunds (INR)", type: "line", labels: capture?.xAxis ?? [],
                    series: capture?.series?.map(series => ({ name: series.name.replace(" (paise)", ""),
                        values: series.data.map(amount => (amount ?? 0) / 100) })) ?? [],
                },
                {
                    title: "Current listing lifecycle", type: "stacked_bar", labels: statuses,
                    series: ["Notes", "Bundles"].map(kind => ({ name: kind,
                        values: statuses.map(state => Number(lifecycle.find(row => row.kind === kind && row.state === state)?.total ?? 0)) })),
                },
                {
                    title: "Captured sales and recorded refunds (INR)", type: "waterfall",
                    labels: [...moneyMovements.map(step => step.label), "Net cash movement"],
                    series: [{ name: "INR", values: [...moneyMovements.map(step => step.value / 100),
                        moneyMovements.reduce((sum, step) => sum + step.value, 0) / 100] }],
                },
                {
                    title: "Note inventory by subject", type: "treemap", labels: topics.map(row => row.subject),
                    series: [{ name: "Notes", values: topics.map(row => Number(row.total)) }],
                },
                {
                    title: "Published note prices (INR)", type: "histogram", labels: ["1–99.99", "100–499.99", "500–999.99", "1,000+"],
                    series: [{ name: "Notes", values: [1, 2, 3, 4].map(slot => Number(prices.find(row => row.slot === slot)?.total ?? 0)) }],
                },
                {
                    title: "Current review backlog age", type: "bar", labels: ["< 1 day", "1–2 days", "3–6 days", "7–29 days", "30+ days"],
                    series: [{ name: "Listings", values: [1, 2, 3, 4, 5].map(slot => Number(backlog.find(row => row.slot === slot)?.total ?? 0)) }],
                },
            ],
            unavailable: [
                "Published counts describe stored listing state. Marketplace visibility also depends on the folder and creator.",
                "Commission, processor fees, creator earnings and settlements require transaction-time ledger fields.",
                "Purchase conversion, payment failures and historical scanner outcomes lack reliable lifecycle records.",
                "Review turnaround and processing duration require separate timestamps for those decisions and jobs.",
            ],
        };
    },
    async detail(db, raw) {
        const key = entityKey(raw);
        if (!key) return null;
        if (key.kind === "note") return noteDetail(db, key.id);
        if (key.kind === "folder") return bundleDetail(db, key.id);
        if (key.kind === "bundle-order") return orderDetail(db, key.kind, key.id);
        if (key.kind === "note-order") return orderDetail(db, key.kind, key.id, key.fingerprint);
        return null;
    },
    async act(db, raw, action, input) {
        const key = entityKey(raw);
        if (!key || (key.kind !== "note" && key.kind !== "folder")) {
            throw new ManagementError(404, "Marketplace listing unavailable.");
        }
        if (action === "approve-version" && key.kind === "note") {
            const note = await readNote(db, key.id, true);
            if (!note?.review_open || noteVersion(note) !== input.version) {
                throw new ManagementError(409, "The listing changed. Reload it before verifying.");
            }
            const block = noteApprovalBlock(note);
            if (block) throw new ManagementError(409, block);
            if (!noteChecklist.every(value => input.checklist.includes(value))) {
                throw new ManagementError(400, "Complete the current document review checklist.");
            }
            const result = await db.query(`UPDATE public.educator_notes item SET verified = TRUE
                WHERE item.id = $1 AND item.revision = $2 AND ${pendingReview}
                AND EXISTS (
                    SELECT 1 FROM public.educator_note_sources source WHERE source.note_id = item.id
                    AND source.review_source_sha256 = decode($3, 'hex')
                )
                AND NOT EXISTS (
                    SELECT 1 FROM public.educator_note_approved_sources prior WHERE prior.note_id = item.id
                )`, [key.id, note.revision, note.sha256]);
            if (result.rowCount !== 1) throw new ManagementError(409, "The reviewed document changed.");
            return "Document verified. The creator can now confirm selling rights and publish it.";
        }
        if (action === "reject-version") {
            const note = key.kind === "note" ? await readNote(db, key.id, true) : null;
            const bundle = key.kind === "folder" ? await readBundle(db, key.id, true) : null;
            const version = note ? noteVersion(note) : String(bundle?.revision ?? "");
            const record = note ?? bundle;
            if (!record?.review_open || version !== input.version) {
                throw new ManagementError(409, "The listing changed. Reload it before rejecting the submission.");
            }
            const table = key.kind === "note" ? "educator_notes" : "educator_note_folders";
            const result = await db.query(`UPDATE public.${table} item
                SET verification_requested_at = NULL, verification_rejected_at = now(),
                    revision = item.revision + 1, updated_at = now()
                WHERE item.id = $1 AND item.revision = $2 AND ${pendingReview}`, [key.id, record.revision]);
            if (result.rowCount !== 1) throw new ManagementError(409, "The reviewed submission changed.");
            return "Verification rejected. The listing remains unlisted.";
        }
        throw new ManagementError(400, "The requested marketplace action is unavailable.");
    },
};
