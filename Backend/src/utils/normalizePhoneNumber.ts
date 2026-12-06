export interface NormalizedPhone {
    isValid: boolean;
    canonical: string; // "+919389205207"
    rawDigits: string; // "9389205207"
    formatted: string; // "+91 93892 05207"
    countryCode: string; // "91"
}

/**
 * Normalizes phone numbers with special support for standard Indian mobile numbers.
 */
export function normalizePhoneNumber(raw: string): NormalizedPhone {
    if (!raw || typeof raw !== "string") {
        return { isValid: false, canonical: "", rawDigits: "", formatted: "", countryCode: "" };
    }

    // Remove all whitespace, dashes, parens, dots
    const cleaned = raw.trim().replace(/[\s\-\(\)\.]/g, "");

    let digits = cleaned.replace(/^\+/, "");

    // If starts with leading zero (e.g. 09389205207), remove it
    if (digits.startsWith("0")) {
        digits = digits.slice(1);
    }

    let canonical = "";
    let rawDigits = "";
    let formatted = "";
    let countryCode = "91";

    if (/^[6-9]\d{9}$/.test(digits)) {
        // Standard 10-digit Indian mobile number
        rawDigits = digits;
        canonical = `+91${digits}`;
        formatted = `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
    } else if (digits.startsWith("91") && digits.length === 12 && /^[6-9]/.test(digits.slice(2))) {
        // Indian number with 91 prefix
        rawDigits = digits.slice(2);
        canonical = `+${digits}`;
        formatted = `+91 ${rawDigits.slice(0, 5)} ${rawDigits.slice(5)}`;
    } else if (/^\d{10,15}$/.test(digits)) {
        // International number
        canonical = `+${digits}`;
        rawDigits = digits;
        formatted = `+${digits}`;
        countryCode = digits.slice(0, 2);
    } else {
        return { isValid: false, canonical: cleaned, rawDigits: digits, formatted: cleaned, countryCode: "" };
    }

    return {
        isValid: true,
        canonical,
        rawDigits,
        formatted,
        countryCode,
    };
}
