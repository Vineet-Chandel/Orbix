import argon2 from "argon2";
import crypto from "node:crypto";
import validator from "validator";

export const ADMIN_PASSWORD_MIN_LENGTH = 15;
export const ADMIN_PASSWORD_MAX_LENGTH = 256;

export const ADMIN_ARGON2_OPTIONS = Object.freeze({
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MiB (exceeds OWASP minimum recommendation)
    timeCost: 3,
    parallelism: 1,
    hashLength: 32,
});

// Privacy-preserving offline list of known compromised / trivial passphrases and weak admin patterns.
// Never transmit administrator passwords or partial hashes to external APIs.
const COMMON_COMPROMISED_PASSWORDS = new Set([
    "123456789012345",
    "1234567890123456",
    "password123456789",
    "admin1234567890",
    "administrator123",
    "orbixadministrator",
    "orbixsuperadmin123",
    "qwertyuiopasdfg",
    "correcthorsebatterystaple",
    "letmeinletmeinletmein",
    "welcome123456789",
    "iloveyouiloveyou",
    "supersecretadmin",
    "changemechangeme",
    "defaultadminpassword",
    "tr0ub4dor&3tr0ub4dor&3",
    "passw0rdpassw0rd",
    "000000000000000",
    "111111111111111",
    "aaaaaaaaaaaaaaa",
]);

const USERNAME_REGEX = /^[a-z0-9](?:[a-z0-9._-]{1,62}[a-z0-9])?$/;
const NAME_CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F<>]/;
const PASSWORD_CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;

let runtimeDummyHashPromise: Promise<string> | null = null;

async function getDummyVerificationHash(): Promise<string> {
    if (!runtimeDummyHashPromise) {
        runtimeDummyHashPromise = argon2.hash(
            crypto.randomBytes(32).toString("hex"),
            ADMIN_ARGON2_OPTIONS,
        );
    }
    return runtimeDummyHashPromise;
}

export function normalizeAdminEmail(rawEmail: string): string {
    return rawEmail.trim().toLowerCase();
}

export function normalizeAdminUsername(rawUsername: string): string {
    return rawUsername.trim().toLowerCase();
}

export function validateAdminEmail(rawEmail: unknown): { ok: true; email: string; normalizedEmail: string } | { ok: false; message: string } {
    if (typeof rawEmail !== "string") {
        return { ok: false, message: "A valid email address is required." };
    }
    const email = rawEmail.trim();
    if (!email || email.length > 254 || PASSWORD_CONTROL_CHARS_REGEX.test(email)) {
        return { ok: false, message: "A valid email address (max 254 characters) is required." };
    }
    if (!validator.isEmail(email, { allow_utf8_local_part: false, require_tld: true })) {
        return { ok: false, message: "Please provide a valid email address." };
    }
    return {
        ok: true,
        email,
        normalizedEmail: normalizeAdminEmail(email),
    };
}

export function validateAdminUsername(rawUsername: unknown): { ok: true; username: string; normalizedUsername: string } | { ok: false; message: string } {
    if (typeof rawUsername !== "string") {
        return { ok: false, message: "A valid username is required." };
    }
    const username = rawUsername.trim();
    const normalizedUsername = normalizeAdminUsername(username);
    if (
        normalizedUsername.length < 3 ||
        normalizedUsername.length > 64 ||
        normalizedUsername.includes("..") ||
        !USERNAME_REGEX.test(normalizedUsername)
    ) {
        return {
            ok: false,
            message: "Username must be 3-64 characters using lowercase letters, numbers, '.', '_' or '-' and cannot start/end with punctuation.",
        };
    }
    return {
        ok: true,
        username,
        normalizedUsername,
    };
}

export function validateAdminHumanName(
    rawValue: unknown,
    fieldName: string,
): { ok: true; value: string } | { ok: false; message: string } {
    if (typeof rawValue !== "string") {
        return { ok: false, message: `${fieldName} is required.` };
    }
    const trimmed = rawValue.trim();
    if (!trimmed || trimmed.length > 100 || NAME_CONTROL_CHARS_REGEX.test(trimmed)) {
        return { ok: false, message: `${fieldName} must be 1-100 valid characters.` };
    }
    return { ok: true, value: trimmed };
}

function isSequentialOrLowEntropy(password: string): boolean {
    const compacted = password.toLowerCase().replace(/\s+/g, "");
    const uniqueChars = new Set(Array.from(compacted));
    if (uniqueChars.size < 5) {
        return true;
    }

    // Check monotonic ascending/descending sequences over the full compacted password
    let ascendingCount = 0;
    let descendingCount = 0;
    for (let i = 1; i < compacted.length; i++) {
        const diff = compacted.charCodeAt(i) - compacted.charCodeAt(i - 1);
        if (diff === 1 || diff === 0) ascendingCount++;
        if (diff === -1 || diff === 0) descendingCount++;
    }
    if (ascendingCount === compacted.length - 1 || descendingCount === compacted.length - 1) {
        return true;
    }

    return false;
}

export interface PasswordValidationContext {
    email?: string | undefined;
    username?: string | undefined;
    firstName?: string | undefined;
    lastName?: string | undefined;
}

export function validateAdminPasswordPolicy(
    rawPassword: unknown,
    context?: PasswordValidationContext,
): { ok: true } | { ok: false; message: string } {
    if (typeof rawPassword !== "string") {
        return { ok: false, message: "Password is required." };
    }
    if (PASSWORD_CONTROL_CHARS_REGEX.test(rawPassword)) {
        return { ok: false, message: "Password cannot contain control characters." };
    }
    const charLength = Array.from(rawPassword).length;
    if (charLength < ADMIN_PASSWORD_MIN_LENGTH) {
        return {
            ok: false,
            message: `Password must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters long.`,
        };
    }
    if (rawPassword.length > ADMIN_PASSWORD_MAX_LENGTH) {
        return {
            ok: false,
            message: `Password must not exceed ${ADMIN_PASSWORD_MAX_LENGTH} characters.`,
        };
    }

    const collapsed = rawPassword.trim().toLowerCase().replace(/[\s_-]+/g, "");
    if (COMMON_COMPROMISED_PASSWORDS.has(collapsed) || COMMON_COMPROMISED_PASSWORDS.has(rawPassword.trim().toLowerCase())) {
        return {
            ok: false,
            message: "This password is too common or compromised. Choose a unique passphrase.",
        };
    }

    if (isSequentialOrLowEntropy(rawPassword)) {
        return {
            ok: false,
            message: "Password is too repetitive or predictable. Choose a stronger passphrase.",
        };
    }

    const lowerPassword = rawPassword.toLowerCase();
    const blockedTerms: string[] = [];
    if (context?.username && context.username.trim().length >= 4) {
        blockedTerms.push(context.username.trim().toLowerCase());
    }
    if (context?.email) {
        const local = context.email.split("@")[0]?.trim().toLowerCase();
        if (local && local.length >= 4) blockedTerms.push(local);
    }
    if (context?.firstName && context.firstName.trim().length >= 4) {
        blockedTerms.push(context.firstName.trim().toLowerCase());
    }
    if (context?.lastName && context.lastName.trim().length >= 4) {
        blockedTerms.push(context.lastName.trim().toLowerCase());
    }

    for (const term of blockedTerms) {
        if (lowerPassword === term || (lowerPassword.includes(term) && rawPassword.length < term.length + 8)) {
            return {
                ok: false,
                message: "Password must not be primarily derived from your administrator name, username, or email.",
            };
        }
    }

    return { ok: true };
}

export async function hashAdminPassword(password: string): Promise<string> {
    if (PASSWORD_CONTROL_CHARS_REGEX.test(password) || Array.from(password).length === 0 || password.length > ADMIN_PASSWORD_MAX_LENGTH) {
        throw new Error("Invalid password input.");
    }
    return argon2.hash(password, ADMIN_ARGON2_OPTIONS);
}

export async function verifyAdminPassword(passwordHash: string, candidatePassword: string): Promise<{
    verified: boolean;
    needsRehash: boolean;
}> {
    if (
        !passwordHash ||
        typeof candidatePassword !== "string" ||
        candidatePassword.length === 0 ||
        candidatePassword.length > ADMIN_PASSWORD_MAX_LENGTH ||
        PASSWORD_CONTROL_CHARS_REGEX.test(candidatePassword)
    ) {
        await verifyDummyAdminPassword("invalid-candidate-timing-pad");
        return { verified: false, needsRehash: false };
    }

    try {
        const verified = await argon2.verify(passwordHash, candidatePassword);
        const needsRehash = verified ? argon2.needsRehash(passwordHash, ADMIN_ARGON2_OPTIONS) : false;
        return { verified, needsRehash };
    } catch {
        return { verified: false, needsRehash: false };
    }
}

export async function verifyDummyAdminPassword(candidatePassword: string): Promise<void> {
    const dummyHash = await getDummyVerificationHash();
    const bounded = typeof candidatePassword === "string"
        ? candidatePassword.slice(0, ADMIN_PASSWORD_MAX_LENGTH)
        : "dummy";
    try {
        await argon2.verify(dummyHash, bounded || "dummy");
    } catch {
        // Never fail caller on dummy verification
    }
}
