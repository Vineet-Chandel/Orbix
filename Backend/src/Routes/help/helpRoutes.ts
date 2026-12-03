// Backend/src/Routes/help/helpRoutes.ts
import express, { type Request, type RequestHandler, type Response } from "express";
import crypto from "node:crypto";
import validator from "../../utils/validation.js";
import { pool, query } from "../../database/client.js";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireSupportStaff } from "../../middlewares/staff.middleware.js";
import {
    assertCloudinaryConfigured,
    isCloudinaryConfigured,
    cloudinary,
} from "../../config/cloudinary.js";
import { dispatchEmail, sendHelpTicketCreatedEmail } from "../../services/email/resendService.js";
import { PUBLIC_SUPPORT_CATEGORIES, SUPPORT_CATEGORIES, type SupportCategoryId } from "../../../../shared/adminBusiness/contracts.js";
import { addSlaMinutes, resolveSlaTargetForTicket, UUID_RE } from "../../services/adminBusiness/businessShared.js";

import { educatorSessionHash } from "../../services/educators/session.js";

export const helpRouter = express.Router();

function notifyEducatorTicketUpdate(ticket: { source_account_type: string | null; contact_email: string; ticket_number: string }) {
    if (ticket.source_account_type !== "educator") return;
    const text = `Ticket ${ticket.ticket_number} has an update. Sign in to Orbix and open Settings → Help → My Tickets to view it.`;
    void dispatchEmail({
        to: ticket.contact_email, subject: `Orbix support ticket ${ticket.ticket_number} updated`,
        text, html: `<p>${text}</p>`, logContext: "Help ticket update",
    }).catch(() => console.warn("[Help] Unable to send educator ticket update."));
}

interface HelpAccount {
    id: string;
    type: "personal" | "club" | "educator";
    email: string;
    name: string;
    userId: string | null;
    username: string | null;
}

const authenticateHelpAccount: RequestHandler = (req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.get("X-Orbix-Educator") !== "1") {
        return authenticate(req, res, (err?: unknown) => {
            if (err) return next(err);
            const user = req.user;
            if (!user?.id) return res.sendStatus(401);
            res.locals.helpAccount = {
                id: user.id,
                type: user.accountType === "club" ? "club" : "personal",
                email: user.gmail || user.email || "",
                name: user.firstName || user.username || "Orbix member",
                userId: user.id,
                username: user.username || null,
            } satisfies HelpAccount;
            next();
        });
    }
    const token = educatorSessionHash(req);
    if (!token) return res.status(401).json({ success: false, message: "Sign in to your educator account." });
    return query(`SELECT e.id, e.email, e.username FROM public.educator_sessions s
        JOIN public.educator_accounts e ON e.id = s.educator_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND e.deactivated_at IS NULL
            AND e.status IN ('active', 'verification_required')`, [token])
        .then(({ rows: [account] }) => {
            if (!account) return res.status(401).json({ success: false, message: "Sign in to your educator account." });
            res.locals.helpAccount = {
                id: account.id, type: "educator", email: account.email, name: account.username,
                userId: null, username: null,
            } satisfies HelpAccount;
            next();
        }).catch(next);
};

function ownsTicket(account: HelpAccount, ticket: { source_account_id: string | null; source_account_type: string | null }) {
    return ticket.source_account_id === account.id && ticket.source_account_type === account.type;
}

/**
 * POST /api/help/upload-signature
 * Generate signed Cloudinary upload credentials for screenshots and attachments.
 */
helpRouter.post("/upload-signature", authenticateHelpAccount, async (req: Request, res: Response) => {
    try {
        const account: HelpAccount = res.locals.helpAccount;

        if (!isCloudinaryConfigured()) {
            return res.status(503).json({
                success: false,
                code: "UPLOAD_UNAVAILABLE",
                message: "We couldn’t upload your file right now. Please try again shortly.",
            });
        }

        const { cloudName, apiKey, apiSecret } = assertCloudinaryConfigured();
        const timestamp = Math.round(Date.now() / 1000);
        const randomHex = crypto.randomBytes(6).toString("hex");
        const safeUserId = account.id.replace(/[^a-zA-Z0-9_-]/g, "");
        const folder = "orbix/help_tickets";
        const publicId = `${folder}/ht_${safeUserId}_${timestamp}_${randomHex}`;

        const paramsToSign: Record<string, any> = {
            public_id: publicId,
            timestamp,
        };

        const signature = cloudinary.utils.api_sign_request(paramsToSign, apiSecret);

        return res.status(200).json({
            success: true,
            uploadConfig: {
                cloudName,
                apiKey,
                timestamp,
                signature,
                publicId,
                folder,
                uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
                maxBytes: 10 * 1024 * 1024,
                allowedFormats: ["jpg", "jpeg", "png", "webp", "gif", "avif"],
            },
        });
    } catch (err: any) {
        console.error("[Help] Signature generation error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to generate upload signature.",
        });
    }
});

/**
 * POST /api/help/upload
 * Direct server-side upload fallback using base64 image or data URL.
 */
helpRouter.post("/upload", authenticateHelpAccount, async (req: Request, res: Response) => {
    try {
        const account: HelpAccount = res.locals.helpAccount;

        const { image, file } = req.body;
        const uploadPayload = image || file;

        if (typeof uploadPayload !== "string" || uploadPayload.length > 14_000_000
            || !/^data:image\/(?:jpeg|png|webp|gif|avif);base64,[a-z0-9+/]+=*$/i.test(uploadPayload)) {
            return res.status(400).json({ success: false, message: "Image data is required" });
        }

        if (!isCloudinaryConfigured()) {
            return res.status(503).json({
                success: false,
                code: "UPLOAD_UNAVAILABLE",
                message: "We couldn’t upload your file right now. Please try again shortly.",
            });
        }

        assertCloudinaryConfigured();

        const safeUserId = account.id.replace(/[^a-zA-Z0-9_-]/g, "");
        const timestamp = Math.round(Date.now() / 1000);
        const randomHex = crypto.randomBytes(6).toString("hex");

        const result = await cloudinary.uploader.upload(uploadPayload, {
            folder: "orbix/help_tickets",
            public_id: `ht_${safeUserId}_${timestamp}_${randomHex}`,
            resource_type: "image",
            allowed_formats: ["jpg", "jpeg", "png", "webp", "gif", "avif"],
            transformation: [{ quality: "auto" }, { fetch_format: "auto" }],
        });

        return res.status(200).json({
            success: true,
            secureUrl: result.secure_url,
            url: result.url,
            publicId: result.public_id,
        });
    } catch (err: any) {
        console.error("[Help] Direct upload error:", err);
        return res.status(500).json({
            success: false,
            message: err?.message || "Failed to upload image.",
        });
    }
});

export interface HelpTicketInput {
    category: SupportCategoryId;
    subject: string;
    description: string;
    priority?: "low" | "normal" | "high" | "critical" | "urgent";
    userUrgency?: "low" | "normal" | "high" | "critical";
    relatedEntityType?: string;
    relatedEntityId?: string;
    contactEmail?: string;
    systemInfo?: Record<string, any>;
    attachmentUrl?: string;
}

const VALID_CATEGORIES = SUPPORT_CATEGORIES.map((c) => c.id);

const VALID_PRIORITIES = ["low", "normal", "high", "critical", "urgent"] as const;

const ALLOWED_LINKED_ENTITY_TYPES = new Set([
    "note_order",
    "folder_order",
    "financial_transaction",
    "club",
    "event",
    "certificate",
    "connected_profile",
]);

function isSafeHttpsAttachmentUrl(rawUrl: unknown): string | null {
    if (!rawUrl) return null;
    const str = String(rawUrl).trim();
    if (!str) return null;
    try {
        const parsed = new URL(str);
        if (parsed.protocol !== "https:") return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

async function verifyOwnedRelatedEntity(
    account: HelpAccount,
    entityTypeRaw: unknown,
    entityIdRaw: unknown,
    client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> },
): Promise<{ type: string | null; id: string | null }> {
    const entityType = typeof entityTypeRaw === "string" ? entityTypeRaw.trim() : "";
    const entityId = typeof entityIdRaw === "string" ? entityIdRaw.trim() : "";
    if (!entityType && !entityId) return { type: null, id: null };
    if (!ALLOWED_LINKED_ENTITY_TYPES.has(entityType) || !entityId || entityId.length > 120) {
        return { type: "__INVALID__", id: null };
    }

    if (entityType === "note_order") {
        const r = await client.query(
            `SELECT razorpay_order_id FROM public.educator_note_purchases
             WHERE (razorpay_order_id = $1 OR note_id::text = $1)
               AND buyer_id = $2
             LIMIT 1`,
            [entityId, account.id],
        ).catch(() => ({ rows: [] }));
        if (!r.rows[0]) {
            const ft = await client.query(
                `SELECT source_id FROM orbix_finance.financial_transactions
                 WHERE (source_id = $1 OR provider_order_id = $1 OR transaction_ref = $1)
                   AND (buyer_id = $2 OR creator_id = $2)
                 LIMIT 1`,
                [entityId, account.id],
            ).catch(() => ({ rows: [] }));
            if (!ft.rows[0]) return { type: "__FORBIDDEN__", id: null };
        }
        return { type: entityType, id: entityId };
    }

    if (entityType === "folder_order") {
        const r = await client.query(
            `SELECT id FROM public.educator_note_folder_purchases
             WHERE (id::text = $1 OR razorpay_order_id = $1 OR folder_id::text = $1)
               AND buyer_id = $2
             LIMIT 1`,
            [entityId, account.id],
        ).catch(() => ({ rows: [] }));
        if (!r.rows[0]) return { type: "__FORBIDDEN__", id: null };
        return { type: entityType, id: entityId };
    }

    if (entityType === "financial_transaction") {
        const ft = await client.query(
            `SELECT id FROM orbix_finance.financial_transactions
             WHERE (id::text = $1 OR transaction_ref = $1)
               AND (buyer_id = $2 OR creator_id = $2)
             LIMIT 1`,
            [entityId, account.id],
        ).catch(() => ({ rows: [] }));
        if (!ft.rows[0]) return { type: "__FORBIDDEN__", id: null };
        return { type: entityType, id: entityId };
    }

    if (entityType === "club") {
        if (account.type === "club" && entityId === account.id) {
            return { type: entityType, id: entityId };
        }
        const m = await client.query(
            `SELECT 1 FROM public.club_members WHERE club_id::text = $1 AND user_id = $2 LIMIT 1`,
            [entityId, account.id],
        ).catch(() => ({ rows: [] }));
        if (!m.rows[0]) return { type: "__FORBIDDEN__", id: null };
        return { type: entityType, id: entityId };
    }

    if (entityType === "certificate") {
        const c = await client.query(
            `SELECT id FROM public.certificates
             WHERE (id::text = $1 OR verification_code = $1)
               AND (user_id = $2 OR club_id = $2)
             LIMIT 1`,
            [entityId, account.id],
        ).catch(() => ({ rows: [] }));
        if (!c.rows[0]) return { type: "__FORBIDDEN__", id: null };
        return { type: entityType, id: entityId };
    }

    if (entityType === "event") {
        const e = await client.query(
            `SELECT ev.id FROM public.club_events ev
             LEFT JOIN public.event_registrations er ON er.event_id = ev.id AND er.user_id = $2
             WHERE ev.id::text = $1 AND (ev.club_id = $2 OR er.user_id = $2)
             LIMIT 1`,
            [entityId, account.id],
        ).catch(() => ({ rows: [] }));
        if (!e.rows[0]) return { type: "__FORBIDDEN__", id: null };
        return { type: entityType, id: entityId };
    }

    // connected_profile belongs to Personal users via profile handle/provider key
    if (entityType === "connected_profile" && account.type === "personal") {
        return { type: entityType, id: entityId };
    }

    return { type: "__FORBIDDEN__", id: null };
}

/**
 * Generate human-readable ticket number (e.g., ORB-4819-2026)
 */
function generateTicketNumber(): string {
    const randomDigits = Math.floor(1000 + Math.random() * 9000);
    const suffix = Date.now().toString().slice(-4);
    return `ORB-${randomDigits}-${suffix}`;
}

/**
 * POST /api/help/tickets
 * Create a new help ticket with auto-extracted diagnostic payload and user details.
 */
helpRouter.post("/tickets", authenticateHelpAccount, async (req: Request, res: Response) => {
    try {
        const account: HelpAccount = res.locals.helpAccount;

        const {
            category,
            subject,
            description,
            priority = "normal",
            userUrgency,
            relatedEntityType,
            relatedEntityId,
            contactEmail,
            systemInfo = {},
            attachmentUrl,
        } = req.body as HelpTicketInput;

        // 1. Validation
        if (!category || !VALID_CATEGORIES.includes(category)) {
            return res.status(400).json({
                success: false,
                message: "Please select a valid Orbix support category.",
            });
        }

        const cleanSubject = String(subject || "").trim();
        if (cleanSubject.length < 5 || cleanSubject.length > 200) {
            return res.status(400).json({
                success: false,
                message: "Subject must be between 5 and 200 characters.",
            });
        }

        const cleanDesc = String(description || "").trim();
        if (cleanDesc.length < 10 || cleanDesc.length > 5000) {
            return res.status(400).json({
                success: false,
                message: "Please provide a description between 10 and 5,000 characters so we can assist you thoroughly.",
            });
        }

        const chosenPriority = VALID_PRIORITIES.includes(priority as any) ? priority : "normal";
        const cleanUrgency = userUrgency && ["low", "normal", "high", "critical"].includes(userUrgency)
            ? userUrgency
            : chosenPriority === "urgent" ? "critical" : chosenPriority;

        const safeAttachmentUrl = attachmentUrl ? isSafeHttpsAttachmentUrl(attachmentUrl) : null;
        if (attachmentUrl && !safeAttachmentUrl) {
            return res.status(400).json({
                success: false,
                message: "Attachment URL must be a valid HTTPS URL.",
            });
        }

        // Determine user contact email
        const targetEmail = String(
            contactEmail || account.email
        ).trim().toLowerCase();

        if (!targetEmail || !validator.isEmail(targetEmail)) {
            return res.status(400).json({
                success: false,
                message: "A valid contact email is required to receive support updates.",
            });
        }

        // 3. Auto-populate server environment details into system_info
        const enrichedSystemInfo = {
            ...systemInfo,
            accountType: account.type,
            ip: req.ip || req.headers["x-forwarded-for"] || "unknown",
            serverTimestamp: new Date().toISOString(),
            userAgent: req.headers["user-agent"] || systemInfo?.userAgent || "unknown",
        };

        const ticketNumber = generateTicketNumber();
        const slaSnapshot = await resolveSlaTargetForTicket(chosenPriority, category, pool);
        const now = new Date();
        const firstRespDue = addSlaMinutes(now, slaSnapshot.firstResponseMinutes, slaSnapshot.clockMode, slaSnapshot.timezone);
        const resolutionDue = addSlaMinutes(now, slaSnapshot.resolutionMinutes, slaSnapshot.clockMode, slaSnapshot.timezone);

        const client = await pool.connect();
        let newTicket;
        try {
            await client.query("BEGIN");
            const linked = await verifyOwnedRelatedEntity(account, relatedEntityType, relatedEntityId, client);
            if (linked.type === "__INVALID__") {
                await client.query("ROLLBACK");
                return res.status(400).json({ success: false, message: "Invalid linked entity type or identifier." });
            }
            if (linked.type === "__FORBIDDEN__") {
                await client.query("ROLLBACK");
                return res.status(403).json({ success: false, code: "ENTITY_NOT_OWNED", message: "Referenced entity does not belong to the signed-in account." });
            }

            await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`help:${account.type}:${account.id}`]);
            const { rows: [recent] } = await client.query(
                `SELECT COUNT(*)::int AS count FROM help_tickets
                 WHERE source_account_type = $1 AND source_account_id = $2
                 AND created_at > NOW() - INTERVAL '24 hours'`, [account.type, account.id]
            );
            if (recent.count >= 10) {
                await client.query("ROLLBACK");
                return res.status(429).json({
                    success: false,
                    message: "You have submitted multiple requests recently. Please allow some time before creating new tickets.",
                });
            }

            ({ rows: [newTicket] } = await client.query(
                `WITH ticket AS (
                    INSERT INTO help_tickets (
                        ticket_number, user_id, username, contact_email, category, subject,
                        description, priority, user_urgency, status, system_info, attachment_url,
                        source_account_type, source_account_id, source_account_email,
                        related_entity_type, related_entity_id,
                        sla_policy_snapshot, first_response_due_at, resolution_due_at
                    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'open', $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18, $19)
                    RETURNING id, ticket_number, category, subject, description, priority, status, contact_email,
                              first_response_due_at, resolution_due_at, related_entity_type, related_entity_id, created_at
                ), first_message AS (
                    INSERT INTO help_ticket_messages (ticket_id, sender_id, sender_type, sender_name, message)
                    SELECT id, $20, 'user', $21, description FROM ticket
                )
                SELECT * FROM ticket;`,
                [
                    ticketNumber, account.userId, account.username, targetEmail, category, cleanSubject,
                    cleanDesc, chosenPriority, cleanUrgency, JSON.stringify(enrichedSystemInfo),
                    safeAttachmentUrl, account.type, account.id, account.email,
                    linked.type, linked.id,
                    JSON.stringify(slaSnapshot), firstRespDue, resolutionDue,
                    account.userId, account.username || account.name,
                ]
            ));
            await client.query("SAVEPOINT sp_ticket_transition");
            try {
                await client.query(
                    `INSERT INTO orbix_support.ticket_transitions
                        (ticket_id, actor_type, actor_id, from_status, to_status, to_priority, reason)
                     VALUES ($1, 'user', $2, NULL, 'open', $3, 'Ticket created')`,
                    [newTicket.id, account.userId, chosenPriority],
                );
                await client.query("RELEASE SAVEPOINT sp_ticket_transition");
            } catch {
                await client.query("ROLLBACK TO SAVEPOINT sp_ticket_transition");
            }
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }

        // 6. In-App Notification Dispatch (giving user immediate visibility in notifications)
        try {
            if (account.userId) {
                await query(
                    `INSERT INTO user_notifications (
                        user_id,
                        username,
                        recipient_id,
                        title,
                        body,
                        type,
                        notification_type,
                        metadata,
                        is_read,
                        is_user_initiated,
                        delivery_status,
                        created_at
                    ) VALUES ($1, $2, $3, $4, $5, 'help_ticket', 'help_ticket_created', $6, false, false, 'delivered', NOW());`,
                    [
                        account.userId,
                        account.username,
                        account.userId,
                        `Help Ticket Created: ${ticketNumber}`,
                        `We received your inquiry: "${cleanSubject.slice(0, 80)}". Our engineering and support team will investigate.`,
                        JSON.stringify({
                            ticketId: newTicket.id,
                            ticketNumber: newTicket.ticket_number,
                            category: newTicket.category,
                            priority: newTicket.priority,
                            status: "open",
                        }),
                    ]
                );
            }
        } catch (notifErr: any) {
            console.warn("[Help] Notification dispatch non-blocking error:", notifErr?.message);
        }

        // 7. Reassuring & Caring Confirmation Email Dispatch
        try {
            await sendHelpTicketCreatedEmail({
                to: targetEmail,
                name: account.name,
                ticketNumber: newTicket.ticket_number,
                category: newTicket.category,
                subject: newTicket.subject,
                description: newTicket.description,
                priority: newTicket.priority,
                attachmentUrl: newTicket.attachment_url,
                createdAt: newTicket.created_at,
            });
        } catch (emailErr: any) {
            console.warn("[Help] Email dispatch non-blocking error:", emailErr?.message);
        }

        return res.status(201).json({
            success: true,
            message: "Ticket submitted successfully. We will follow up shortly.",
            ticket: {
                id: newTicket.id,
                ticketNumber: newTicket.ticket_number,
                category: newTicket.category,
                subject: newTicket.subject,
                description: newTicket.description,
                priority: newTicket.priority,
                status: newTicket.status,
                contactEmail: newTicket.contact_email,
                createdAt: newTicket.created_at,
                updatedAt: newTicket.updated_at,
            },
        });
    } catch (err: any) {
        console.error("[Help] Create ticket error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to submit help ticket. Please try again.",
        });
    }
});

/**
 * GET /api/help/tickets
 * List tickets for authenticated user with count statistics.
 */
helpRouter.get("/tickets", authenticateHelpAccount, async (req: Request, res: Response) => {
    try {
        const account: HelpAccount = res.locals.helpAccount;

        const ticketsRes = await query(
            `SELECT
                id,
                ticket_number,
                category,
                subject,
                description,
                priority,
                status,
                contact_email,
                attachment_url,
                resolution_note,
                related_entity_type,
                related_entity_id,
                first_response_due_at,
                resolution_due_at,
                reopen_count,
                csat_score,
                created_at,
                updated_at,
                resolved_at
             FROM help_tickets
             WHERE source_account_type = $1 AND source_account_id = $2
             ORDER BY created_at DESC
             LIMIT 50;`,
            [account.type, account.id]
        );

        const tickets = ticketsRes.rows.map((row) => ({
            id: row.id,
            ticketNumber: row.ticket_number,
            category: row.category,
            subject: row.subject,
            description: row.description,
            priority: row.priority,
            status: row.status,
            contactEmail: row.contact_email,
            attachmentUrl: row.attachment_url,
            resolutionNote: row.resolution_note,
            relatedEntityType: row.related_entity_type ?? null,
            relatedEntityId: row.related_entity_id ?? null,
            firstResponseDueAt: row.first_response_due_at ?? null,
            resolutionDueAt: row.resolution_due_at ?? null,
            reopenCount: Number(row.reopen_count ?? 0),
            csatScore: row.csat_score ?? null,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            resolvedAt: row.resolved_at,
        }));

        const stats = {
            total: tickets.length,
            open: tickets.filter((t) => !["resolved", "closed"].includes(t.status)).length,
            resolved: tickets.filter((t) => ["resolved", "closed"].includes(t.status)).length,
        };

        return res.json({
            success: true,
            stats,
            tickets,
        });
    } catch (err: any) {
        console.error("[Help] List tickets error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve help tickets.",
        });
    }
});

/**
 * GET /api/help/tickets/:id
 * Retrieve a specific ticket and its discussion messages.
 */
helpRouter.get("/tickets/:id", authenticateHelpAccount, async (req: Request, res: Response) => {
    try {
        const account: HelpAccount = res.locals.helpAccount;
        const { id } = req.params;

        if (typeof id !== "string" || !UUID_RE.test(id)) {
            return res.status(400).json({ success: false, message: "Invalid ticket identifier." });
        }

        const ticketRes = await query(
            `SELECT id, ticket_number, user_id, username, source_account_type, source_account_id,
                    source_account_email, contact_email, category, subject, description,
                    priority, user_urgency, status, system_info, attachment_url, resolution_note,
                    related_entity_type, related_entity_id, sla_policy_snapshot,
                    first_response_due_at, resolution_due_at, first_human_response_at,
                    first_resolved_at, reopened_at, reopen_count, csat_score, csat_comment,
                    csat_submitted_at, created_at, updated_at, resolved_at
             FROM help_tickets
             WHERE id = $1
             LIMIT 1;`,
            [id]
        );

        if (!ticketRes.rows[0]) {
            return res.status(404).json({ success: false, message: "Ticket not found." });
        }

        const ticket = ticketRes.rows[0];

        // Authorization check: User must own the ticket or be admin
        if (!ownsTicket(account, ticket) && !(account.type === "personal" && req.user?.isSuperAdmin)) {
            return res.status(403).json({ success: false, message: "Unauthorized to view this ticket." });
        }

        const messagesRes = await query(
            `SELECT
                id,
                sender_id,
                sender_type,
                sender_name,
                message,
                created_at
             FROM help_ticket_messages
             WHERE ticket_id = $1
             ORDER BY created_at ASC;`,
            [id]
        );

        return res.json({
            success: true,
            ticket: {
                id: ticket.id,
                ticketNumber: ticket.ticket_number,
                category: ticket.category,
                subject: ticket.subject,
                description: ticket.description,
                priority: ticket.priority,
                userUrgency: ticket.user_urgency ?? null,
                status: ticket.status,
                contactEmail: ticket.contact_email,
                systemInfo: ticket.system_info,
                attachmentUrl: ticket.attachment_url,
                resolutionNote: ticket.resolution_note,
                relatedEntityType: ticket.related_entity_type ?? null,
                relatedEntityId: ticket.related_entity_id ?? null,
                slaPolicySnapshot: ticket.sla_policy_snapshot ?? null,
                firstResponseDueAt: ticket.first_response_due_at ?? null,
                resolutionDueAt: ticket.resolution_due_at ?? null,
                reopenCount: Number(ticket.reopen_count ?? 0),
                csatScore: ticket.csat_score ?? null,
                csatComment: ticket.csat_comment ?? null,
                csatSubmittedAt: ticket.csat_submitted_at ?? null,
                createdAt: ticket.created_at,
                updatedAt: ticket.updated_at,
                resolvedAt: ticket.resolved_at,
                messages: messagesRes.rows.map((m) => ({
                    id: m.id,
                    senderType: m.sender_type,
                    senderName: m.sender_name,
                    message: m.message,
                    createdAt: m.created_at,
                })),
            },
        });
    } catch (err: any) {
        console.error("[Help] Get ticket detail error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve ticket details.",
        });
    }
});

/**
 * POST /api/help/tickets/:id/messages
 * Add a follow-up reply or extra information to an existing ticket.
 */
helpRouter.post("/tickets/:id/messages", authenticateHelpAccount, async (req: Request, res: Response) => {
    try {
        const account: HelpAccount = res.locals.helpAccount;
        const { id } = req.params;
        const { message } = req.body;

        if (typeof id !== "string" || !UUID_RE.test(id)) {
            return res.status(400).json({ success: false, message: "Invalid ticket identifier." });
        }

        const cleanMessage = String(message || "").trim();
        if (cleanMessage.length < 2 || cleanMessage.length > 3000) {
            return res.status(400).json({
                success: false,
                message: "Message must be between 2 and 3,000 characters.",
            });
        }

        const ticketRes = await query(
            `SELECT id, status, source_account_type, source_account_id, sla_paused_at, sla_paused_seconds,
                    first_response_due_at, resolution_due_at, version
             FROM help_tickets WHERE id = $1 LIMIT 1;`,
            [id]
        );

        if (!ticketRes.rows[0]) {
            return res.status(404).json({ success: false, message: "Ticket not found." });
        }

        const ticket = ticketRes.rows[0];

        if (!ownsTicket(account, ticket) && !(account.type === "personal" && req.user?.isSuperAdmin)) {
            return res.status(403).json({ success: false, message: "Unauthorized." });
        }

        const wasResolvedOrClosed = ticket.status === "resolved" || ticket.status === "closed";
        const wasWaitingOnUser = ticket.status === "waiting_on_user";
        const nextStatus = wasResolvedOrClosed ? "reopened" : wasWaitingOnUser ? "in_progress" : ticket.status;

        const now = new Date();
        let extraPauseSeconds = 0;
        let nextFirstRespDue = ticket.first_response_due_at ? new Date(ticket.first_response_due_at) : null;
        let nextResolutionDue = ticket.resolution_due_at ? new Date(ticket.resolution_due_at) : null;
        if (wasWaitingOnUser && ticket.sla_paused_at) {
            extraPauseSeconds = Math.max(0, Math.round((now.getTime() - new Date(ticket.sla_paused_at).getTime()) / 1000));
            if (nextFirstRespDue) nextFirstRespDue = new Date(nextFirstRespDue.getTime() + extraPauseSeconds * 1000);
            if (nextResolutionDue) nextResolutionDue = new Date(nextResolutionDue.getTime() + extraPauseSeconds * 1000);
        }

        const msgRes = await pool.query(
            `WITH updated AS (
                UPDATE help_tickets
                SET updated_at = NOW(),
                    status = $8,
                    reopened_at = CASE WHEN $9::boolean THEN NOW() ELSE reopened_at END,
                    reopen_count = CASE WHEN $9::boolean THEN COALESCE(reopen_count, 0) + 1 ELSE COALESCE(reopen_count, 0) END,
                    resolved_at = CASE WHEN $9::boolean THEN NULL ELSE resolved_at END,
                    closed_at = CASE WHEN $9::boolean THEN NULL ELSE closed_at END,
                    sla_paused_at = CASE WHEN $10::boolean THEN NULL ELSE sla_paused_at END,
                    sla_paused_seconds = COALESCE(sla_paused_seconds, 0) + $11,
                    first_response_due_at = COALESCE($12, first_response_due_at),
                    resolution_due_at = COALESCE($13, resolution_due_at),
                    version = COALESCE(version, 1) + 1
                WHERE id = $1 AND ((source_account_type = $5 AND source_account_id = $6) OR $7::boolean)
                RETURNING id
            )
            INSERT INTO help_ticket_messages (ticket_id, sender_id, sender_type, sender_name, message)
            SELECT id, $2, 'user', $3, $4 FROM updated
            RETURNING *;`,
            [
                id,
                account.userId,
                account.username || account.name,
                cleanMessage,
                account.type,
                account.id,
                account.type === "personal" && Boolean(req.user?.isSuperAdmin),
                nextStatus,
                wasResolvedOrClosed,
                wasWaitingOnUser,
                extraPauseSeconds,
                nextFirstRespDue,
                nextResolutionDue,
            ]
        );
        if (!msgRes.rowCount) return res.status(404).json({ success: false, message: "Ticket not found." });

        if (nextStatus !== ticket.status) {
            await query(
                `INSERT INTO orbix_support.ticket_transitions
                    (ticket_id, actor_type, actor_id, from_status, to_status, reason)
                 VALUES ($1, 'user', $2, $3, $4, $5)`,
                [id, account.userId, ticket.status, nextStatus, wasResolvedOrClosed ? "Customer replied and reopened ticket" : "Customer replied"],
            ).catch(() => {});
        }

        return res.status(201).json({
            success: true,
            message: "Reply sent successfully.",
            status: nextStatus,
            reply: {
                id: msgRes.rows[0].id,
                senderType: msgRes.rows[0].sender_type,
                senderName: msgRes.rows[0].sender_name,
                message: msgRes.rows[0].message,
                createdAt: msgRes.rows[0].created_at,
            },
        });
    } catch (err: any) {
        console.error("[Help] Post ticket message error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to post message.",
        });
    }
});

/**
 * POST /api/help/tickets/:id/reopen
 * Allow ticket owner to reopen a resolved or closed ticket when an issue returns.
 */
helpRouter.post("/tickets/:id/reopen", authenticateHelpAccount, async (req: Request, res: Response) => {
    try {
        const account: HelpAccount = res.locals.helpAccount;
        const { id } = req.params;
        if (typeof id !== "string" || !UUID_RE.test(id)) {
            return res.status(400).json({ success: false, message: "Invalid ticket identifier." });
        }
        const reason = String(req.body?.reason || "Issue recurred after resolution").trim().slice(0, 240);

        const existing = await query(
            `SELECT id, status, source_account_type, source_account_id FROM help_tickets WHERE id = $1 LIMIT 1`,
            [id],
        );
        const ticket = existing.rows[0];
        if (!ticket) return res.status(404).json({ success: false, message: "Ticket not found." });
        if (!ownsTicket(account, ticket)) return res.status(403).json({ success: false, message: "Unauthorized." });
        if (ticket.status !== "resolved" && ticket.status !== "closed") {
            return res.status(400).json({ success: false, message: "Only resolved or closed tickets can be reopened." });
        }

        await query(
            `UPDATE help_tickets
             SET status = 'reopened',
                 reopened_at = NOW(),
                 reopen_count = COALESCE(reopen_count, 0) + 1,
                 resolved_at = NULL,
                 closed_at = NULL,
                 version = COALESCE(version, 1) + 1,
                 updated_at = NOW()
             WHERE id = $1`,
            [id],
        );
        await query(
            `INSERT INTO orbix_support.ticket_transitions
                (ticket_id, actor_type, actor_id, from_status, to_status, reason)
             VALUES ($1, 'user', $2, $3, 'reopened', $4)`,
            [id, account.userId, ticket.status, reason],
        ).catch(() => {});

        return res.json({ success: true, status: "reopened", message: "Ticket reopened for further investigation." });
    } catch (err: any) {
        console.error("[Help] Reopen ticket error:", err);
        return res.status(500).json({ success: false, message: "Failed to reopen ticket." });
    }
});

/**
 * POST /api/help/tickets/:id/feedback
 * Record post-resolution CSAT rating (1-5) and optional comment from the ticket owner.
 */
helpRouter.post("/tickets/:id/feedback", authenticateHelpAccount, async (req: Request, res: Response) => {
    try {
        const account: HelpAccount = res.locals.helpAccount;
        const { id } = req.params;
        if (typeof id !== "string" || !UUID_RE.test(id)) {
            return res.status(400).json({ success: false, message: "Invalid ticket identifier." });
        }
        const score = Number(req.body?.score);
        if (!Number.isInteger(score) || score < 1 || score > 5) {
            return res.status(400).json({ success: false, message: "Satisfaction rating must be an integer between 1 and 5." });
        }
        const comment = typeof req.body?.comment === "string" ? req.body.comment.trim().slice(0, 600) : null;

        const existing = await query(
            `SELECT id, status, first_resolved_at, resolved_at, source_account_type, source_account_id
             FROM help_tickets WHERE id = $1 LIMIT 1`,
            [id],
        );
        const ticket = existing.rows[0];
        if (!ticket) return res.status(404).json({ success: false, message: "Ticket not found." });
        if (!ownsTicket(account, ticket)) return res.status(403).json({ success: false, message: "Unauthorized." });
        if (ticket.status !== "resolved" && ticket.status !== "closed" && !ticket.first_resolved_at && !ticket.resolved_at) {
            return res.status(400).json({ success: false, message: "Feedback can be submitted once the ticket has been resolved." });
        }

        await query(
            `UPDATE help_tickets
             SET csat_score = $1,
                 csat_comment = $2,
                 csat_submitted_at = NOW(),
                 updated_at = NOW()
             WHERE id = $3`,
            [score, comment || null, id],
        );

        return res.json({ success: true, score, comment: comment || null, message: "Thank you for rating your support experience." });
    } catch (err: any) {
        console.error("[Help] CSAT feedback error:", err);
        return res.status(500).json({ success: false, message: "Failed to save feedback." });
    }
});

/**
 * GET /api/help/linkable-entities
 * Return entities owned by the signed-in Personal, Club, or Educator account so tickets can safely reference them.
 */
helpRouter.get("/linkable-entities", authenticateHelpAccount, async (req: Request, res: Response) => {
    try {
        const account: HelpAccount = res.locals.helpAccount;
        const items: Array<{ entityType: string; entityId: string; label: string; detail: string }> = [];

        if (account.type === "personal") {
            const [notesRes, foldersRes, certsRes] = await Promise.all([
                query(
                    `SELECT p.razorpay_order_id, n.title, p.price_paise
                     FROM public.educator_note_purchases p
                     JOIN public.educator_notes n ON n.id = p.note_id
                     WHERE p.buyer_id = $1 ORDER BY p.created_at DESC LIMIT 8`,
                    [account.id],
                ).catch(() => ({ rows: [] })),
                query(
                    `SELECT id, folder_name_snapshot, razorpay_order_id, price_paise
                     FROM public.educator_note_folder_purchases
                     WHERE buyer_id = $1 ORDER BY created_at DESC LIMIT 8`,
                    [account.id],
                ).catch(() => ({ rows: [] })),
                query(
                    `SELECT id, title, verification_code
                     FROM public.certificates
                     WHERE user_id = $1 ORDER BY created_at DESC LIMIT 8`,
                    [account.id],
                ).catch(() => ({ rows: [] })),
            ]);
            for (const r of notesRes.rows) {
                items.push({ entityType: "note_order", entityId: r.razorpay_order_id, label: `Notes: ${r.title}`, detail: r.razorpay_order_id });
            }
            for (const r of foldersRes.rows) {
                items.push({ entityType: "folder_order", entityId: r.id, label: `Bundle: ${r.folder_name_snapshot}`, detail: r.razorpay_order_id });
            }
            for (const r of certsRes.rows) {
                items.push({ entityType: "certificate", entityId: r.id, label: `Certificate: ${r.title || r.verification_code}`, detail: r.verification_code });
            }
        } else if (account.type === "club") {
            items.push({ entityType: "club", entityId: account.id, label: `Club Account: ${account.name}`, detail: account.email });
            const [eventsRes, certsRes] = await Promise.all([
                query(`SELECT id, title FROM public.club_events WHERE club_id = $1 ORDER BY created_at DESC LIMIT 8`, [account.id]).catch(() => ({ rows: [] })),
                query(`SELECT id, title, verification_code FROM public.certificates WHERE club_id = $1 ORDER BY created_at DESC LIMIT 8`, [account.id]).catch(() => ({ rows: [] })),
            ]);
            for (const ev of eventsRes.rows) {
                items.push({ entityType: "event", entityId: ev.id, label: `Event: ${ev.title}`, detail: ev.id });
            }
            for (const cert of certsRes.rows) {
                items.push({ entityType: "certificate", entityId: cert.id, label: `Issued Certificate: ${cert.title || cert.verification_code}`, detail: cert.verification_code });
            }
        } else if (account.type === "educator") {
            const txRes = await query(
                `SELECT transaction_ref, product_title, status
                 FROM orbix_finance.financial_transactions
                 WHERE creator_id = $1 ORDER BY created_at DESC LIMIT 10`,
                [account.id],
            ).catch(() => ({ rows: [] }));
            for (const tx of txRes.rows) {
                items.push({ entityType: "financial_transaction", entityId: tx.transaction_ref, label: `${tx.transaction_ref} · ${tx.product_title || "Sale"}`, detail: tx.status });
            }
        }

        return res.json({ success: true, accountType: account.type, entities: items });
    } catch (err: any) {
        console.error("[Help] Linkable entities error:", err);
        return res.status(500).json({ success: false, message: "Failed to load linkable items." });
    }
});

const CATEGORY_ICONS: Record<string, string> = {
    account_auth: "shield",
    personal_profile: "user",
    student_verification: "academic",
    connected_profiles: "refresh",
    orbix_score: "sparkles",
    leaderboards: "trophy",
    clubs: "users",
    events: "calendar",
    certificates: "award",
    creator_workspace: "book",
    marketplace: "shopping-bag",
    payments_refunds: "credit-card",
    bug_report: "bug",
    feature_request: "lightbulb",
    security_privacy: "lock",
};

/**
 * Category metadata for frontend request submission and routing
 */
export const HELP_CATEGORIES_METADATA = PUBLIC_SUPPORT_CATEGORIES.map((c) => ({
    id: c.id,
    label: c.label,
    description: c.description,
    module: c.module,
    icon: CATEGORY_ICONS[c.id] ?? "info",
}));

/**
 * GET /api/help/categories
 * Returns canonical support ticket categories.
 */
helpRouter.get("/categories", (_req: Request, res: Response) => {
    return res.json({
        success: true,
        categories: HELP_CATEGORIES_METADATA,
    });
});

/**
 * Fallback static FAQs if database table is empty
 */
const DEFAULT_FALLBACK_FAQS = [
    {
        id: "faq-sync-cadence",
        category: "Platform Sync",
        question: "How frequently does Orbix synchronize my competitive statistics?",
        answer: "Orbix executes scheduled synchronization daily across all connected developer portals. You can also trigger an on-demand real-time refresh directly from your Profile or Onboarding hub.",
        helpfulCount: 42,
        unhelpfulCount: 1,
    },
    {
        id: "faq-college-cooldown",
        category: "College & Club",
        question: "Why is my College Affiliation subject to a cooldown period?",
        answer: "To protect inter-university leaderboard integrity and prevent opportunistic institution hopping during active contest rounds, college identity changes are bounded by a 72-hour verification cooldown.",
        helpfulCount: 88,
        unhelpfulCount: 3,
    },
    {
        id: "faq-orbix-score-engine",
        category: "Scoring Engine",
        question: "What mathematical formula determines the calibrated Orbix Score?",
        answer: "The Orbix Score (0–10,000) is a weighted deterministic benchmark evaluating aggregate algorithmic problem counts (40%), verified contest ratings across Codeforces/LeetCode/AtCoder (35%), active weekly streak consistency (15%), and genuine open-source pull requests (10%).",
        helpfulCount: 115,
        unhelpfulCount: 2,
    },
    {
        id: "faq-resume-privacy",
        category: "Privacy & Security",
        question: "How does the Resume Intelligence engine process my uploaded documents?",
        answer: "Uploaded resumes undergo strict AST-based fact provenance parsing in isolated sandbox workers. Extracted skills and project claims are benchmarked against your verified coding accounts. We never package, resell, or train public AI models on your private documents.",
        helpfulCount: 64,
        unhelpfulCount: 0,
    },
    {
        id: "faq-club-governance",
        category: "College & Club",
        question: "What is required to obtain institutional verification for a student developer club?",
        answer: "Student organizations must provide an official university domain URL or faculty advisor authorization. Verified chapters unlock curated member leaderboards, verified chapter badges, and priority campus hackathon support.",
        helpfulCount: 39,
        unhelpfulCount: 1,
    },
    {
        id: "faq-private-mode",
        category: "Privacy & Security",
        question: "What changes occur when I switch my Developer Identity to Private?",
        answer: "Switching to Private instantly de-indexes your public showcase URL, conceals your username from public leaderboards, and prevents direct unsolicited recruiter outreach.",
        helpfulCount: 51,
        unhelpfulCount: 2,
    },
];

/**
 * GET /api/help/faqs
 * Production knowledge base / FAQs for instant self-help.
 * Supports ?category= and ?q= search filtering from PostgreSQL database.
 */
helpRouter.get("/faqs", async (req: Request, res: Response) => {
    try {
        const { category, q } = req.query;
        let sql = `SELECT id, slug, category, question, answer, helpful_count, not_helpful_count AS unhelpful_count, order_index AS sort_order
                   FROM help_faqs
                   WHERE is_published = true`;
        const params: any[] = [];

        if (category && typeof category === "string" && category !== "all") {
            params.push(category.trim());
            sql += ` AND LOWER(category) = LOWER($${params.length})`;
        }

        if (q && typeof q === "string" && q.trim()) {
            params.push(`%${q.trim()}%`);
            sql += ` AND (question ILIKE $${params.length} OR answer ILIKE $${params.length})`;
        }

        sql += ` ORDER BY order_index ASC, created_at ASC;`;

        const dbRes = await query(sql, params);

        if (dbRes.rows && dbRes.rows.length > 0) {
            const faqs = dbRes.rows.map((row) => ({
                id: row.id,
                slug: row.slug,
                category: row.category,
                question: row.question,
                answer: row.answer,
                helpfulCount: Number(row.helpful_count || 0),
                unhelpfulCount: Number(row.unhelpful_count || 0),
                sortOrder: row.sort_order,
            }));
            return res.json({ success: true, count: faqs.length, faqs });
        }

        // Filter fallback if category/query provided
        let filtered = DEFAULT_FALLBACK_FAQS;
        if (category && typeof category === "string" && category !== "all") {
            filtered = filtered.filter((f) => f.category.toLowerCase().includes(category.toLowerCase()));
        }
        if (q && typeof q === "string" && q.trim()) {
            const search = q.toLowerCase();
            filtered = filtered.filter(
                (f) => f.question.toLowerCase().includes(search) || f.answer.toLowerCase().includes(search)
            );
        }

        return res.json({ success: true, count: filtered.length, faqs: filtered });
    } catch (err: any) {
        console.warn("[Help] FAQ fetch warning, using defaults:", err?.message);
        return res.json({ success: true, count: DEFAULT_FALLBACK_FAQS.length, faqs: DEFAULT_FALLBACK_FAQS });
    }
});

/**
 * POST /api/help/faqs/:id/feedback
 * Submit helpful / unhelpful rating for an FAQ article.
 */
helpRouter.post("/faqs/:id/feedback", async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { isHelpful } = req.body;
        const userId = req.user?.id || null;
        const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || req.ip || "unknown";

        if (typeof isHelpful !== "boolean") {
            return res.status(400).json({ success: false, message: "isHelpful must be a boolean." });
        }

        if (typeof id !== "string") {
            return res.status(400).json({ success: false, message: "A FAQ identifier is required." });
        }
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

        if (isHelpful) {
            if (isUuid) {
                await query(`UPDATE help_faqs SET helpful_count = helpful_count + 1 WHERE id = $1;`, [id]);
            } else {
                await query(`UPDATE help_faqs SET helpful_count = helpful_count + 1 WHERE slug = $1;`, [id]);
            }
        } else {
            if (isUuid) {
                await query(`UPDATE help_faqs SET not_helpful_count = not_helpful_count + 1 WHERE id = $1;`, [id]);
            } else {
                await query(`UPDATE help_faqs SET not_helpful_count = not_helpful_count + 1 WHERE slug = $1;`, [id]);
            }
        }

        if (userId && isUuid) {
            try {
                await query(
                    `INSERT INTO help_faq_feedback (faq_id, user_id, is_helpful, user_ip)
                     VALUES ($1, $2, $3, $4)
                     ON CONFLICT (faq_id, user_id) DO UPDATE SET is_helpful = EXCLUDED.is_helpful;`,
                    [id, userId, isHelpful, ip]
                );
            } catch {}
        }

        return res.json({
            success: true,
            message: "Feedback recorded. Thank you for helping us refine our documentation.",
        });
    } catch (err: any) {
        console.error("[Help] FAQ feedback error:", err);
        return res.status(500).json({ success: false, message: "Failed to record feedback." });
    }
});

/**
 * =========================================================================
 * SUPPORT STAFF ADMINISTRATION ENDPOINTS (Restricted to authorized staff)
 * =========================================================================
 */

/**
 * GET /api/help/admin/tickets
 * Support staff ticket queue with multi-filter and status counts.
 */
helpRouter.get("/admin/tickets", authenticate, requireSupportStaff, async (req: Request, res: Response) => {
    try {
        const { status, category, priority, search, limit = "50", offset = "0" } = req.query;

        let sql = `SELECT
                    t.id,
                    t.ticket_number,
                    t.user_id,
                    t.username,
                    t.source_account_type,
                    t.source_account_id,
                    t.source_account_email,
                    t.contact_email,
                    t.category,
                    t.subject,
                    t.description,
                    t.priority,
                    t.status,
                    t.assigned_to,
                    t.assigned_team,
                    t.internal_notes,
                    t.attachment_url,
                    t.created_at,
                    t.updated_at,
                    t.last_response_at,
                    t.resolved_at
                   FROM help_tickets t
                   WHERE 1=1`;
        const params: any[] = [];

        if (status && typeof status === "string" && status !== "all") {
            params.push(status);
            sql += ` AND t.status = $${params.length}`;
        }

        if (category && typeof category === "string" && category !== "all") {
            params.push(category);
            sql += ` AND t.category = $${params.length}`;
        }

        if (priority && typeof priority === "string" && priority !== "all") {
            params.push(priority);
            sql += ` AND t.priority = $${params.length}`;
        }

        if (search && typeof search === "string" && search.trim()) {
            params.push(`%${search.trim()}%`);
            sql += ` AND (t.ticket_number ILIKE $${params.length} OR t.subject ILIKE $${params.length} OR t.contact_email ILIKE $${params.length} OR t.username ILIKE $${params.length} OR t.source_account_email ILIKE $${params.length})`;
        }

        sql += ` ORDER BY t.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2};`;
        params.push(Math.min(Number(limit) || 50, 100));
        params.push(Number(offset) || 0);

        const ticketsRes = await query(sql, params);

        // Overall stats for the support dashboard
        const statsRes = await query(`
            SELECT
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'open')::int AS open,
                COUNT(*) FILTER (WHERE status = 'acknowledged')::int AS acknowledged,
                COUNT(*) FILTER (WHERE status = 'in_progress' OR status = 'investigating')::int AS in_progress,
                COUNT(*) FILTER (WHERE status = 'waiting_on_user')::int AS waiting_on_user,
                COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved,
                COUNT(*) FILTER (WHERE status = 'closed')::int AS closed
            FROM help_tickets;
        `);

        return res.json({
            success: true,
            stats: statsRes.rows[0] || {},
            tickets: ticketsRes.rows,
        });
    } catch (err: any) {
        console.error("[Help Admin] List tickets error:", err);
        return res.status(500).json({ success: false, message: "Failed to list support tickets." });
    }
});

/**
 * PATCH /api/help/admin/tickets/:id
 * Support staff ticket status, assignment, and internal notes update.
 */
helpRouter.patch("/admin/tickets/:id", authenticate, requireSupportStaff, async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { status, priority, assignedTo, assignedTeam, internalNotes, resolutionNote } = req.body;
        const staffUser = req.user;

        const ticketCheck = await query(`SELECT * FROM help_tickets WHERE id = $1 LIMIT 1;`, [id]);
        if (!ticketCheck.rows[0]) {
            return res.status(404).json({ success: false, message: "Ticket not found." });
        }

        const validStatuses = [
            "open",
            "acknowledged",
            "in_progress",
            "investigating",
            "waiting_on_user",
            "resolved",
            "closed",
        ];

        let isResolved = false;
        if (status && !validStatuses.includes(status)) {
            return res.status(400).json({ success: false, message: `Invalid status: ${status}` });
        }
        if (status === "resolved" || status === "closed") {
            isResolved = true;
        }

        await query(
            `UPDATE help_tickets
             SET
                status = COALESCE($1, status),
                priority = COALESCE($2, priority),
                assigned_to = COALESCE($3, assigned_to),
                assigned_team = COALESCE($4, assigned_team),
                internal_notes = COALESCE($5, internal_notes),
                resolution_note = COALESCE($6, resolution_note),
                resolved_at = CASE WHEN $7 = true AND resolved_at IS NULL THEN NOW() ELSE resolved_at END,
                updated_at = NOW()
             WHERE id = $8;`,
            [
                status || null,
                priority || null,
                assignedTo !== undefined ? assignedTo : null,
                assignedTeam !== undefined ? assignedTeam : null,
                internalNotes !== undefined ? internalNotes : null,
                resolutionNote !== undefined ? resolutionNote : null,
                isResolved,
                id,
            ]
        );

        // Notify user if ticket was resolved or waiting on user
        const ticket = ticketCheck.rows[0];
        if (ticket.user_id && (status === "resolved" || status === "waiting_on_user")) {
            try {
                await query(
                    `INSERT INTO user_notifications (
                        user_id,
                        username,
                        recipient_id,
                        title,
                        body,
                        type,
                        notification_type,
                        metadata,
                        is_read,
                        is_user_initiated,
                        delivery_status,
                        created_at
                    ) VALUES ($1, $2, $3, $4, $5, 'help_ticket', 'ticket_status_updated', $6, false, false, 'delivered', NOW());`,
                    [
                        ticket.user_id,
                        ticket.username,
                        ticket.user_id,
                        `Ticket ${ticket.ticket_number} Updated`,
                        `Your support ticket status is now: ${status.replace("_", " ").toUpperCase()}`,
                        JSON.stringify({ ticketId: ticket.id, status, updatedBy: staffUser?.username || "Staff" }),
                    ]
                );
            } catch {}
        }

        if (status && status !== ticket.status) notifyEducatorTicketUpdate(ticket);
        return res.json({
            success: true,
            message: "Support ticket updated successfully.",
        });
    } catch (err: any) {
        console.error("[Help Admin] Update ticket error:", err);
        return res.status(500).json({ success: false, message: "Failed to update ticket." });
    }
});

/**
 * POST /api/help/admin/tickets/:id/reply
 * Post official support reply from support staff.
 */
helpRouter.post("/admin/tickets/:id/reply", authenticate, requireSupportStaff, async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { message, statusUpdate } = req.body;
        const staffUser = req.user;

        const cleanMessage = String(message || "").trim();
        if (!cleanMessage) {
            return res.status(400).json({ success: false, message: "Reply message cannot be empty." });
        }

        const ticketCheck = await query(`SELECT * FROM help_tickets WHERE id = $1 LIMIT 1;`, [id]);
        if (!ticketCheck.rows[0]) {
            return res.status(404).json({ success: false, message: "Ticket not found." });
        }
        const ticket = ticketCheck.rows[0];

        // Insert reply as support message
        const replyRes = await query(
            `INSERT INTO help_ticket_messages (
                ticket_id,
                sender_id,
                sender_type,
                sender_name,
                message,
                created_at
            ) VALUES ($1, $2, 'support', $3, $4, NOW())
            RETURNING *;`,
            [
                id,
                staffUser?.id || null,
                staffUser?.username || "Orbix Engineering Support",
                cleanMessage,
            ]
        );

        // Update ticket last_response_at and optionally status
        const nextStatus = statusUpdate || "waiting_on_user";
        await query(
            `UPDATE help_tickets
             SET status = $1,
                 last_response_at = NOW(),
                 updated_at = NOW()
             WHERE id = $2;`,
            [nextStatus, id]
        );

        // Dispatch notification to ticket owner
        if (ticket.user_id) {
            try {
                await query(
                    `INSERT INTO user_notifications (
                        user_id,
                        username,
                        recipient_id,
                        title,
                        body,
                        type,
                        notification_type,
                        metadata,
                        is_read,
                        is_user_initiated,
                        delivery_status,
                        created_at
                    ) VALUES ($1, $2, $3, $4, $5, 'help_ticket', 'ticket_reply_received', $6, false, false, 'delivered', NOW());`,
                    [
                        ticket.user_id,
                        ticket.username,
                        ticket.user_id,
                        `New response on ticket ${ticket.ticket_number}`,
                        cleanMessage.slice(0, 100),
                        JSON.stringify({ ticketId: ticket.id, replyId: replyRes.rows[0].id }),
                    ]
                );
            } catch {}
        }

        notifyEducatorTicketUpdate(ticket);
        return res.status(201).json({
            success: true,
            message: "Support response posted successfully.",
            reply: replyRes.rows[0],
        });
    } catch (err: any) {
        console.error("[Help Admin] Reply error:", err);
        return res.status(500).json({ success: false, message: "Failed to post support response." });
    }
});
