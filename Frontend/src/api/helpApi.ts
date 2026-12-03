import { publicErrorMessage } from "../../../shared/publicErrors.js";
// Frontend/src/api/helpApi.ts

import { buildApiUrl } from "./apiClient";

const API_BASE = "/api";
export type HelpAudience = "educator" | "default";

function helpAccountRequest(path: string, audience: HelpAudience, options: RequestInit) {
    return fetch(audience === "educator" ? buildApiUrl(`/help${path}`) : `${API_BASE}/help${path}`, {
        ...options,
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(audience === "educator" ? { "X-Orbix-Educator": "1" } : {}) },
    });
}

export type HelpTicketCategory =
    | "account_auth"
    | "personal_profile"
    | "student_verification"
    | "connected_profiles"
    | "orbix_score"
    | "leaderboards"
    | "clubs"
    | "events"
    | "certificates"
    | "creator_workspace"
    | "marketplace"
    | "payments_refunds"
    | "bug_report"
    | "feature_request"
    | "security_privacy"
    | "sync_issue"
    | "college_verification"
    | "general_inquiry";

export type HelpTicketPriority = "low" | "normal" | "high" | "critical" | "urgent";

export type HelpTicketStatus =
    | "open"
    | "acknowledged"
    | "in_progress"
    | "investigating"
    | "waiting_on_user"
    | "waiting_internal"
    | "escalated"
    | "resolved"
    | "closed"
    | "reopened";

export interface HelpCategoryItem {
    id: HelpTicketCategory;
    label: string;
    description: string;
    icon: string;
}

export interface FAQItem {
    id: string;
    category: string;
    question: string;
    answer: string;
    helpfulCount?: number;
    unhelpfulCount?: number;
}

export interface SystemDiagnosticInfo {
    browser: string;
    os: string;
    viewport: string;
    devicePixelRatio: number;
    timezone: string;
    currentRoute: string;
    userAgent: string;
    clientTimestamp: string;
}

export interface HelpTicketItem {
    id: string;
    ticketNumber: string;
    category: HelpTicketCategory;
    subject: string;
    description: string;
    priority: HelpTicketPriority;
    status: HelpTicketStatus;
    contactEmail: string;
    attachmentUrl?: string | null;
    resolutionNote?: string | null;
    relatedEntityType?: string | null;
    relatedEntityId?: string | null;
    firstResponseDueAt?: string | null;
    resolutionDueAt?: string | null;
    reopenCount?: number;
    csatScore?: number | null;
    createdAt: string;
    updatedAt: string;
    resolvedAt?: string | null;
}

export interface HelpTicketMessage {
    id: string;
    senderType: "user" | "support" | "system";
    senderName: string;
    message: string;
    createdAt: string;
}

export interface HelpTicketDetail extends HelpTicketItem {
    systemInfo?: Record<string, any>;
    csatComment?: string | null;
    csatSubmittedAt?: string | null;
    messages: HelpTicketMessage[];
}

export interface LinkableHelpEntity {
    entityType: string;
    entityId: string;
    label: string;
    detail: string;
}

export interface CreateTicketPayload {
    category: HelpTicketCategory;
    subject: string;
    description: string;
    priority?: HelpTicketPriority;
    userUrgency?: "low" | "normal" | "high" | "critical";
    relatedEntityType?: string;
    relatedEntityId?: string;
    contactEmail?: string;
    attachmentUrl?: string;
    systemInfo?: Record<string, any>;
}

/**
 * Automatically captures non-invasive device & client diagnostic telemetry
 * so users don't have to manually inspect their browser versions or OS.
 */
export function extractClientSystemInfo(): SystemDiagnosticInfo {
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "Unknown";

    // Detect browser
    let browser = "Unknown";
    if (ua.includes("Firefox/")) browser = "Firefox";
    else if (ua.includes("Edg/")) browser = "Edge";
    else if (ua.includes("Chrome/") && !ua.includes("Edg/")) browser = "Chrome";
    else if (ua.includes("Safari/") && !ua.includes("Chrome/")) browser = "Safari";

    // Detect OS
    let os = "Unknown";
    if (ua.includes("Mac OS")) os = "macOS";
    else if (ua.includes("Windows")) os = "Windows";
    else if (ua.includes("Linux")) os = "Linux";
    else if (ua.includes("Android")) os = "Android";
    else if (ua.includes("iPhone") || ua.includes("iPad")) os = "iOS";

    const width = typeof window !== "undefined" ? window.innerWidth : 0;
    const height = typeof window !== "undefined" ? window.innerHeight : 0;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
    const route = typeof window !== "undefined" ? window.location.pathname : "/settings";

    return {
        browser,
        os,
        viewport: `${width}x${height}`,
        devicePixelRatio: dpr,
        timezone: tz,
        currentRoute: route,
        userAgent: ua,
        clientTimestamp: new Date().toISOString(),
    };
}

/**
 * Create a new help ticket
 */
export async function createHelpTicket(payload: CreateTicketPayload, audience: HelpAudience = "default"): Promise<{
    success: boolean;
    message: string;
    ticket: HelpTicketItem;
}> {
    const res = await helpAccountRequest(`/tickets`, audience, {
        method: "POST",
        body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (!res.ok) {
        throw new Error(publicErrorMessage(data?.message, res.status, data?.code, "Failed to create ticket. Please try again."));
    }

    return data;
}

/**
 * List all tickets for current authenticated user
 */
export async function fetchUserHelpTickets(audience: HelpAudience = "default"): Promise<{
    success: boolean;
    stats: { total: number; open: number; resolved: number };
    tickets: HelpTicketItem[];
}> {
    const res = await helpAccountRequest(`/tickets`, audience, {
        method: "GET",
    });

    const data = await res.json();
    if (!res.ok) {
        throw new Error(publicErrorMessage(data?.message, res.status, data?.code, "Failed to fetch tickets. Please try again."));
    }

    return data;
}

/**
 * Get ticket details with discussion messages
 */
export async function fetchHelpTicketDetail(ticketId: string, audience: HelpAudience = "default"): Promise<{
    success: boolean;
    ticket: HelpTicketDetail;
}> {
    const res = await helpAccountRequest(`/tickets/${encodeURIComponent(ticketId)}`, audience, {
        method: "GET",
    });

    const data = await res.json();
    if (!res.ok) {
        throw new Error(publicErrorMessage(data?.message, res.status, data?.code, "Failed to fetch ticket detail. Please try again."));
    }

    return data;
}

/**
 * Post follow-up message to an existing ticket
 */
export async function sendTicketReply(
    ticketId: string,
    message: string,
    audience: HelpAudience = "default"
): Promise<{
    success: boolean;
    message: string;
    reply: HelpTicketMessage;
}> {
    const res = await helpAccountRequest(`/tickets/${encodeURIComponent(ticketId)}/messages`, audience, {
        method: "POST",
        body: JSON.stringify({ message }),
    });

    const data = await res.json();
    if (!res.ok) {
        throw new Error(publicErrorMessage(data?.message, res.status, data?.code, "Failed to send reply. Please try again."));
    }

    return data;
}

/**
 * Fetch canonical help categories
 */
export async function fetchHelpCategories(): Promise<{
    success: boolean;
    categories: HelpCategoryItem[];
}> {
    const res = await fetch(`${API_BASE}/help/categories`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });

    const data = await res.json();
    if (!res.ok) {
        throw new Error(publicErrorMessage(data?.message, res.status, data?.code, "Failed to fetch categories. Please try again."));
    }

    return data;
}

/**
 * Fetch knowledge base FAQs with optional category and search query filters
 */
export async function fetchHelpFAQs(params?: {
    category?: string;
    q?: string;
}): Promise<{
    success: boolean;
    faqs: FAQItem[];
}> {
    const searchParams = new URLSearchParams();
    if (params?.category && params.category !== "all") {
        searchParams.append("category", params.category);
    }
    if (params?.q) {
        searchParams.append("q", params.q);
    }

    const queryStr = searchParams.toString();
    const url = `${API_BASE}/help/faqs${queryStr ? `?${queryStr}` : ""}`;

    const res = await fetch(url, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
    });

    const data = await res.json();
    if (!res.ok) {
        throw new Error(publicErrorMessage(data?.message, res.status, data?.code, "Failed to fetch FAQs. Please try again."));
    }

    return data;
}

/**
 * Submit helpful / not helpful rating for an FAQ article
 */
export async function submitFAQFeedback(
    faqId: string,
    isHelpful: boolean
): Promise<{
    success: boolean;
    message: string;
}> {
    const res = await fetch(`${API_BASE}/help/faqs/${encodeURIComponent(faqId)}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ isHelpful }),
    });

    const data = await res.json();
    if (!res.ok) {
        throw new Error(publicErrorMessage(data?.message, res.status, data?.code, "Failed to submit feedback. Please try again."));
    }

    return data;
}

export interface HelpUploadConfig {
    cloudName: string;
    apiKey: string;
    timestamp: number;
    signature: string;
    publicId: string;
    folder: string;
    uploadUrl: string;
    maxBytes: number;
    allowedFormats: string[];
}

/**
 * Step A: Request signed upload configuration for Help Center screenshot attachments
 */
export async function requestHelpUploadSignature(audience: HelpAudience = "default"): Promise<HelpUploadConfig> {
    const res = await helpAccountRequest(`/upload-signature`, audience, {
        method: "POST",
    });

    const data = await res.json();
    if (!res.ok || !data.uploadConfig) {
        throw new Error(data.message || "Failed to generate Cloudinary upload signature.");
    }

    return data.uploadConfig;
}

/**
 * Fallback: Upload screenshot directly via backend proxy
 */
export async function uploadHelpScreenshotDirect(file: File, audience: HelpAudience = "default"): Promise<{
    secureUrl: string;
    url: string;
    publicId: string;
}> {
    const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });

    const res = await helpAccountRequest(`/upload`, audience, {
        method: "POST",
        body: JSON.stringify({ image: base64Data }),
    });

    const data = await res.json();
    if (!res.ok || !data.secureUrl) {
        throw new Error(data.message || "Failed to upload screenshot to Cloudinary.");
    }

    return data;
}

/**
 * Upload image file directly to Cloudinary using signed upload, with automatic backend fallback
 */
export async function uploadHelpScreenshot(
    file: File,
    onProgress?: (percent: number) => void,
    audience: HelpAudience = "default"
): Promise<{ secureUrl: string; publicId: string }> {
    try {
        const config = await requestHelpUploadSignature(audience);

        return await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();

            xhr.upload.addEventListener("progress", (event) => {
                if (event.lengthComputable && onProgress) {
                    const percent = Math.round((event.loaded / event.total) * 100);
                    onProgress(percent);
                }
            });

            xhr.addEventListener("load", () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        const response = JSON.parse(xhr.responseText);
                        resolve({
                            publicId: response.public_id || config.publicId,
                            secureUrl: response.secure_url,
                        });
                    } catch {
                        reject(new Error("Upload failed. Please try again."));
                    }
                } else {
                    reject(new Error("Upload failed. Please try again."));
                }
            });

            xhr.addEventListener("error", () => {
                reject(new Error("Network connection lost during upload."));
            });

            const formData = new FormData();
            formData.append("file", file);
            formData.append("api_key", config.apiKey);
            formData.append("timestamp", String(config.timestamp));
            formData.append("signature", config.signature);
            formData.append("public_id", config.publicId);

            xhr.open("POST", config.uploadUrl, true);
            xhr.send(formData);
        });
    } catch (directErr) {
        console.warn("[Help Cloudinary] Direct upload failed, falling back to backend upload:", directErr);
        if (onProgress) onProgress(50);
        const result = await uploadHelpScreenshotDirect(file, audience);
        if (onProgress) onProgress(100);
        return { secureUrl: result.secureUrl, publicId: result.publicId };
    }
}

export async function reopenHelpTicket(
    ticketId: string,
    reason?: string,
    audience: HelpAudience = "default",
): Promise<{ success: boolean; status: HelpTicketStatus; message: string }> {
    const res = await helpAccountRequest(`/tickets/${encodeURIComponent(ticketId)}/reopen`, audience, {
        method: "POST",
        body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok) {
        throw new Error(publicErrorMessage(data?.message, res.status, data?.code, "Failed to reopen ticket."));
    }
    return data;
}

export async function submitHelpTicketFeedback(
    ticketId: string,
    score: number,
    comment?: string,
    audience: HelpAudience = "default",
): Promise<{ success: boolean; score: number; message: string }> {
    const res = await helpAccountRequest(`/tickets/${encodeURIComponent(ticketId)}/feedback`, audience, {
        method: "POST",
        body: JSON.stringify({ score, comment }),
    });
    const data = await res.json();
    if (!res.ok) {
        throw new Error(publicErrorMessage(data?.message, res.status, data?.code, "Failed to submit satisfaction rating."));
    }
    return data;
}

export async function fetchLinkableHelpEntities(audience: HelpAudience = "default"): Promise<{
    success: boolean;
    entities: LinkableHelpEntity[];
}> {
    const res = await helpAccountRequest(`/linkable-entities`, audience, { method: "GET" });
    const data = await res.json().catch(() => ({ success: false, entities: [] }));
    if (!res.ok) return { success: false, entities: [] };
    return data;
}
