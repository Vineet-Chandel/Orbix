import { createHmac, timingSafeEqual } from "node:crypto";
import { EducatorError } from "./errors.js";

export function razorpayConfig() {
    const key = process.env.RAZORPAY_KEY_ID?.trim();
    const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!key || !secret || !webhookSecret || !/^rzp_(test|live)_/.test(key)) return null;
    if (process.env.NODE_ENV === "production" && !key.startsWith("rzp_live_")) return null;
    return { key, secret, webhookSecret };
}

export function requireRazorpay() {
    const config = razorpayConfig();
    if (!config) throw new EducatorError(503, "NOTE_CHECKOUT_DISABLED", "Checkout is currently unavailable.");
    return config;
}

export function validRazorpaySignature(value: string | Buffer, signature: unknown, secret: string) {
    if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
    return timingSafeEqual(createHmac("sha256", secret).update(value).digest(), Buffer.from(signature, "hex"));
}

export const razorpayOrderId = (value: unknown): value is string => typeof value === "string" && /^order_[A-Za-z0-9]{1,64}$/.test(value);
export const razorpayPaymentId = (value: unknown): value is string => typeof value === "string" && /^pay_[A-Za-z0-9]{1,64}$/.test(value);

export type RazorpayPayment = {
    id?: unknown;
    order_id?: unknown;
    status?: unknown;
    amount?: unknown;
    currency?: unknown;
    amount_refunded?: unknown;
    method?: unknown;
    fee?: unknown;
    tax?: unknown;
};

export function razorpayCapabilities() {
    const config = razorpayConfig();
    const refundsPolicyApproved = process.env.RAZORPAY_REFUNDS_ENABLED === "true";
    const routeEnabled = process.env.RAZORPAY_ROUTE_ENABLED === "true";
    return {
        configured: Boolean(config),
        mode: !config ? "unconfigured" as const : config.key.startsWith("rzp_live_") ? "live" as const : "test" as const,
        refundsEnabled: Boolean(config && refundsPolicyApproved),
        routeEnabled: Boolean(config && routeEnabled),
    };
}

export async function razorpayRequest<T>(path: string, config: NonNullable<ReturnType<typeof razorpayConfig>>, body?: object): Promise<T> {
    try {
        const response = await fetch(`https://api.razorpay.com/v1${path}`, {
            headers: {
                Authorization: `Basic ${Buffer.from(`${config.key}:${config.secret}`).toString("base64")}`,
                ...(body ? { "Content-Type": "application/json" } : {}),
            },
            ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
            redirect: "error",
            signal: AbortSignal.timeout(8000),
        });
        if (response.ok) return await response.json() as T;
    } catch { /* Keep provider responses and credentials out of buyer errors. */ }
    throw new EducatorError(502, "NOTE_CHECKOUT_PROVIDER", "Razorpay could not complete this request. Try again.");
}
