import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    extractVerificationIdentifier,
    fetchPublicCertification,
    validateCertificateInput,
} from "./publicCertificationApi";

const originalFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = originalFetch;
});

describe("publicCertificationApi input extraction & validation", () => {
    test("extracts identifier from QR URLs and legacy verification URLs", () => {
        assert.equal(
            extractVerificationIdentifier("https://theorbix.world/certifications/verify/Xk9P2mR7_qL4vN8wY1zB5"),
            "Xk9P2mR7_qL4vN8wY1zB5"
        );
        assert.equal(
            extractVerificationIdentifier("/verify/certificate/ORB-AWSSBG-2026-F9A3B2"),
            "ORB-AWSSBG-2026-F9A3B2"
        );
        assert.equal(
            extractVerificationIdentifier("  ORB-CLUB-2026-123456  "),
            "ORB-CLUB-2026-123456"
        );
    });

    test("validates identifier constraints prior to lookup", () => {
        assert.equal(validateCertificateInput("").valid, false);
        assert.equal(validateCertificateInput("abc").valid, false);
        assert.equal(validateCertificateInput("<script>alert(1)</script>").valid, false);
        assert.equal(validateCertificateInput("bad space id").valid, false);

        const ok = validateCertificateInput("https://theorbix.world/certifications/verify/Xk9P2mR7_qL4vN8wY1zB5");
        assert.equal(ok.valid, true);
        assert.equal(ok.value, "Xk9P2mR7_qL4vN8wY1zB5");
    });
});

describe("fetchPublicCertification HTTP status handling", () => {
    test("uses credentials: 'omit' and distinguishes valid, not_found, rate_limited, and network_error", async () => {
        let capturedInit: RequestInit | undefined;
        globalThis.fetch = (async (_input: any, init?: RequestInit) => {
            capturedInit = init;
            return new Response(
                JSON.stringify({
                    success: true,
                    verified: true,
                    status: "valid",
                    message: "Verified certificate.",
                    certificate: {
                        verificationId: "TOKEN12345",
                        credentialCode: "ORB-TEST-2026-123456",
                        title: "Winner Certificate",
                    },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            );
        }) as typeof fetch;

        const found = await fetchPublicCertification("TOKEN12345");
        assert.equal(capturedInit?.credentials, "omit");
        assert.equal(found.kind, "found");
        if (found.kind === "found") {
            assert.equal(found.verified, true);
            assert.equal(found.certificate.credentialCode, "ORB-TEST-2026-123456");
        }

        globalThis.fetch = (async () =>
            new Response(JSON.stringify({ message: "Not found" }), { status: 404 })) as typeof fetch;
        const missing = await fetchPublicCertification("MISSING-1234");
        assert.equal(missing.kind, "not_found");

        globalThis.fetch = (async () =>
            new Response(JSON.stringify({ message: "Slow down" }), {
                status: 429,
                headers: { "Retry-After": "30" },
            })) as typeof fetch;
        const limited = await fetchPublicCertification("TOKEN12345");
        assert.equal(limited.kind, "rate_limited");
        if (limited.kind === "rate_limited") {
            assert.equal(limited.retryAfterSeconds, 30);
        }

        globalThis.fetch = (async () => {
            throw new TypeError("Failed to fetch");
        }) as typeof fetch;
        const netErr = await fetchPublicCertification("TOKEN12345");
        assert.equal(netErr.kind, "network_error");
    });
});
