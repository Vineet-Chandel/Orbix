import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import validator from "validator";
import { validateSignupPassword } from "../../validators/SignupValidator.js";
import { EducatorError } from "./errors.js";

export const digestSession = (token: string) => createHash("sha256").update(token).digest("hex");
export const generateOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function emailAddress(value: unknown) {
    if (typeof value === "string" && value.length <= 254 && validator.isEmail(value.trim())) return value.trim().toLowerCase();
    throw new EducatorError(400, "INVALID_EMAIL", "Enter a valid email address.");
}

export type EducatorSecurityCodePurpose = "signin" | "enable-otp" | "disable-otp" | "archive-export" | "settings-reset" | "settings-enable-otp";
export type EducatorEmailCodePurpose = EducatorSecurityCodePurpose | "signup" | "reset";

export function emailCodeHash(id: string, purpose: EducatorEmailCodePurpose | "change-old" | "change-new", email: string, code: string, secret = process.env.JWT_SECRET) {
    if (!secret) throw new EducatorError(503, "AUTH_UNAVAILABLE", "Educator authentication is temporarily unavailable.");
    return createHmac("sha256", secret).update(JSON.stringify(["orbix-educator-email", id, purpose, email, code])).digest("hex");
}

export function sameCodeHash(first: string, second: string) {
    return timingSafeEqual(Buffer.from(first, "hex"), Buffer.from(second, "hex"));
}

export function educatorPassword(value: unknown, confirmation: unknown) {
    if (typeof value !== "string" || value !== confirmation) {
        throw new EducatorError(400, "PASSWORD_MISMATCH", "Enter matching passwords.");
    }
    if (Buffer.byteLength(value, "utf8") > 72 || value.includes("\0")) {
        throw new EducatorError(400, "INVALID_PASSWORD", "Use a password within the 72-byte limit.");
    }
    validateSignupPassword(value);
    return value;
}
