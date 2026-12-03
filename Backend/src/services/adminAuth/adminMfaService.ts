import argon2 from "argon2";
import crypto from "node:crypto";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";
import { getAdminMfaKeyring } from "./adminConfig.js";

const TOTP_ISSUER = "Orbix Admin";
const TOTP_DIGITS = 6;
const TOTP_PERIOD_SECONDS = 30;
const TOTP_VALIDATION_WINDOW = 1; // Narrow +/- 30s tolerance max
const DEFAULT_TOTP_ICON_URL = "https://theorbix.world/icon-192.png";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Excludes 0/O, 1/I/L for unambiguous offline backup
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_ARGON2_OPTIONS = Object.freeze({
    type: argon2.argon2id,
    memoryCost: 19456, // 19 MiB (OWASP interactive recommendation; 10 codes remain fast while keeping KDF protection)
    timeCost: 2,
    parallelism: 1,
    hashLength: 32,
});

function isPublicHttpsUrl(raw: string | undefined): URL | null {
    if (!raw || !raw.trim()) return null;
    try {
        const parsed = new URL(raw.trim());
        const isLocal = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(parsed.hostname);
        if (parsed.protocol !== "https:" || isLocal || parsed.username || parsed.password) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export function resolveAdminMfaIconUrl(env: NodeJS.ProcessEnv = process.env): string {
    const explicit = isPublicHttpsUrl(env.ADMIN_MFA_ICON_URL);
    if (explicit) return explicit.href;

    const site = isPublicHttpsUrl(env.SITE_URL);
    if (site) return new URL("/icon-192.png", site.origin).href;

    return DEFAULT_TOTP_ICON_URL;
}

function buildTotpOtpAuthUri(
    accountLabel: string,
    secret: OTPAuth.Secret,
    env: NodeJS.ProcessEnv = process.env,
): string {
    const totp = new OTPAuth.TOTP({
        issuer: TOTP_ISSUER,
        label: accountLabel,
        algorithm: "SHA1",
        digits: TOTP_DIGITS,
        period: TOTP_PERIOD_SECONDS,
        secret,
    });
    const iconUrl = resolveAdminMfaIconUrl(env);
    // Append directly so RFC 3986 %20 encoding on issuer/label is preserved (URLSearchParams turns %20 into '+').
    return `${totp.toString()}&image=${encodeURIComponent(iconUrl)}`;
}

async function buildTotpDisplayPayload(
    accountLabel: string,
    secret: OTPAuth.Secret,
    env: NodeJS.ProcessEnv = process.env,
): Promise<{
    otpauthUri: string;
    manualEntryKey: string;
    qrCodeDataUrl: string;
    issuer: string;
    accountLabel: string;
}> {
    const otpauthUri = buildTotpOtpAuthUri(accountLabel, secret, env);
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 220,
        color: {
            dark: "#09090B",
            light: "#FFFFFF",
        },
    });

    return {
        otpauthUri,
        manualEntryKey: secret.base32,
        qrCodeDataUrl,
        issuer: TOTP_ISSUER,
        accountLabel,
    };
}

function buildMfaAad(adminId: string, keyVersion: number): Buffer {
    return Buffer.from(`orbix-admin-mfa:v${keyVersion}:${adminId}`, "utf8");
}

export function encryptMfaSecret(
    plainBase32Secret: string,
    adminId: string,
    env: NodeJS.ProcessEnv = process.env,
): { encryptedSecret: string; keyVersion: number } {
    const keyring = getAdminMfaKeyring(env);
    const key = keyring.keys.get(keyring.currentVersion);
    if (!key) {
        throw new Error(`Missing MFA encryption key for version ${keyring.currentVersion}.`);
    }

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(buildMfaAad(adminId, keyring.currentVersion));

    const ciphertext = Buffer.concat([cipher.update(plainBase32Secret, "utf8"), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
        encryptedSecret: `v${keyring.currentVersion}:${iv.toString("base64")}:${ciphertext.toString("base64")}:${authTag.toString("base64")}`,
        keyVersion: keyring.currentVersion,
    };
}

export function decryptMfaSecret(
    encryptedSecret: string,
    adminId: string,
    fallbackKeyVersion = 1,
    env: NodeJS.ProcessEnv = process.env,
): { secret: string; keyVersion: number; needsRotation: boolean } {
    const parts = encryptedSecret.split(":");
    if (parts.length !== 4 || !parts[0]?.startsWith("v")) {
        throw new Error("Malformed encrypted MFA payload.");
    }

    const parsedVersion = Number(parts[0].slice(1));
    const keyVersion = Number.isInteger(parsedVersion) && parsedVersion > 0 ? parsedVersion : fallbackKeyVersion;

    const keyring = getAdminMfaKeyring(env);
    const key = keyring.keys.get(keyVersion);
    if (!key) {
        throw new Error(`Missing MFA decryption key for key version ${keyVersion}.`);
    }

    const iv = Buffer.from(parts[1]!, "base64");
    const ciphertext = Buffer.from(parts[2]!, "base64");
    const authTag = Buffer.from(parts[3]!, "base64");

    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(buildMfaAad(adminId, keyVersion));
    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    return {
        secret: plaintext,
        keyVersion,
        needsRotation: keyVersion !== keyring.currentVersion,
    };
}

export async function generateTotpEnrollmentData(
    adminId: string,
    accountLabel: string,
    env: NodeJS.ProcessEnv = process.env,
): Promise<{
    encryptedSecret: string;
    keyVersion: number;
    otpauthUri: string;
    manualEntryKey: string;
    qrCodeDataUrl: string;
    issuer: string;
    accountLabel: string;
}> {
    const secret = new OTPAuth.Secret({ size: 20 }); // 160-bit CSPRNG secret
    const encrypted = encryptMfaSecret(secret.base32, adminId, env);
    const display = await buildTotpDisplayPayload(accountLabel, secret, env);

    return {
        encryptedSecret: encrypted.encryptedSecret,
        keyVersion: encrypted.keyVersion,
        ...display,
    };
}

export function buildTotpEnrollmentDisplayFromEncrypted(
    adminId: string,
    encryptedSecret: string,
    keyVersion: number,
    accountLabel: string,
    env: NodeJS.ProcessEnv = process.env,
): Promise<{
    otpauthUri: string;
    manualEntryKey: string;
    qrCodeDataUrl: string;
    issuer: string;
    accountLabel: string;
}> {
    const { secret } = decryptMfaSecret(encryptedSecret, adminId, keyVersion, env);
    return buildTotpDisplayPayload(accountLabel, OTPAuth.Secret.fromBase32(secret), env);
}

export function verifyTotpCode(
    base32Secret: string,
    candidateCode: string,
    nowMs = Date.now(),
): { valid: true; acceptedStep: number } | { valid: false } {
    const normalized = candidateCode.trim().replace(/\s+/g, "");
    if (!/^\d{6}$/.test(normalized)) {
        return { valid: false };
    }

    const totp = new OTPAuth.TOTP({
        issuer: TOTP_ISSUER,
        algorithm: "SHA1",
        digits: TOTP_DIGITS,
        period: TOTP_PERIOD_SECONDS,
        secret: OTPAuth.Secret.fromBase32(base32Secret),
    });

    const delta = totp.validate({
        token: normalized,
        window: TOTP_VALIDATION_WINDOW,
        timestamp: nowMs,
    });

    if (delta === null) {
        return { valid: false };
    }

    const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
    return {
        valid: true,
        acceptedStep: currentStep + delta,
    };
}

export function normalizeRecoveryCode(rawCode: string): string {
    return rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function generateSingleRecoveryCode(): string {
    const rawChars: string[] = [];
    for (let i = 0; i < 12; i++) {
        rawChars.push(RECOVERY_ALPHABET[crypto.randomInt(0, RECOVERY_ALPHABET.length)]!);
    }
    return `${rawChars.slice(0, 4).join("")}-${rawChars.slice(4, 8).join("")}-${rawChars.slice(8, 12).join("")}`;
}

export async function generateRecoveryCodeBatch(count = RECOVERY_CODE_COUNT): Promise<{
    batchId: string;
    plaintextCodes: string[];
    hashedCodes: string[];
}> {
    const batchId = crypto.randomUUID();
    const plaintextCodes: string[] = [];
    const seen = new Set<string>();
    while (plaintextCodes.length < count) {
        const candidate = generateSingleRecoveryCode();
        const canonical = normalizeRecoveryCode(candidate);
        if (!seen.has(canonical)) {
            seen.add(canonical);
            plaintextCodes.push(candidate);
        }
    }

    const hashedCodes = await Promise.all(
        plaintextCodes.map((code) => argon2.hash(normalizeRecoveryCode(code), RECOVERY_ARGON2_OPTIONS)),
    );

    return {
        batchId,
        plaintextCodes,
        hashedCodes,
    };
}

export async function verifyRecoveryCodeHash(codeHash: string, candidateCode: string): Promise<boolean> {
    const normalized = normalizeRecoveryCode(candidateCode);
    if (normalized.length < 8 || normalized.length > 32) {
        return false;
    }
    try {
        return await argon2.verify(codeHash, normalized);
    } catch {
        return false;
    }
}
