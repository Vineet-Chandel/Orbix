import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";

process.env.TARGET_ENV = "test";
process.env.SUPABASE_DB_URL = "postgresql://localhost:1/orbix_public_cert_test";
process.env.REDIS_CACHE_URL = "redis://127.0.0.1:1";

const { default: redis } = await import("../../redis/client.js");
redis.disconnect();

const { pool } = await import("../../database/client.js");
const { generatePublicVerificationId, buildPublicVerificationUrl, normalizeVerificationIdentifier, resolveCanonicalQrVerificationUrl } = await import(
    "./publicVerificationUrl.js"
);
const { CertificatePreviewService } = await import("./certificatePreviewService.js");
const { PublicCertificationService, sanitizeCertificateDownloadFilename } = await import(
    "./publicCertificationService.js"
);
const { createPublicCertificationRouter } = await import("../../Routes/club/publicCertificationRoutes.js");

after(async () => {
    redis.disconnect();
    await pool.end();
});

function createSampleRow(overrides: Record<string, any> = {}) {
    return {
        id: "11111111-1111-4111-8111-111111111111",
        credentialCode: "ORB-AWSSBG-2026-A1B2C3",
        publicVerificationId: "Xk9P2mR7_qL4vN8wY1zB5cD3eF6gH9jK2lM4nP7qR0sT",
        title: "Certificate of Excellence — Cloud Hackathon",
        certificateType: "winner",
        recipientName: "Aarav Sharma",
        recipientEmail: "private.student@university.edu",
        recipientType: "individual",
        description: "Awarded for winning 1st place at the Annual Cloud Architecture Sprint.",
        signerName: "Dr. Meera Iyer",
        signerRole: "Faculty Advisor",
        issueDate: "2026-12-01T10:00:00.000Z",
        expiresAt: null,
        sha256Hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        status: "valid",
        computedStatus: "valid",
        isRevoked: false,
        revocationReason: null,
        revokedAt: null,
        version: 1,
        verificationCount: 4,
        lastVerifiedAt: "2026-12-02T10:00:00.000Z",
        teamId: null,
        recipientSnapshot: {
            recipient: {
                id: "secret-user-uuid",
                name: "Aarav Sharma",
                email: "private.student@university.edu",
                username: "aarav",
            },
            award: { title: "Certificate of Excellence", type: "winner", position: "1st Place" },
            certificate: { credentialCode: "ORB-AWSSBG-2026-A1B2C3" },
        },
        designSnapshot: {
            page: { orientation: "landscape", width: 842, height: 595 },
            elements: [
                {
                    id: "title-1",
                    type: "text",
                    x: 40,
                    y: 40,
                    width: 400,
                    height: 40,
                    content: "{{award.title}}",
                },
            ],
        },
        metadata: { internalNote: "should-never-leak" },
        supersededById: null,
        reissuedFromId: null,
        kmsKeyId: null,
        kmsSignature: null,
        digitalSignatureAlgorithm: null,
        clubId: "22222222-2222-4222-8222-222222222222",
        clubName: "AWS Cloud Club",
        clubSlug: "aws-cloud-club",
        clubLogoUrl: "https://cdn.example.com/logo.png",
        collegeName: "Institute of Engineering",
        eventTitle: "Cloud Hackathon 2026",
        eventDate: "2026-11-30T09:00:00.000Z",
        ...overrides,
    };
}

describe("Public Verification URL & Identifier Policy", () => {
    test("generates 256-bit URL-safe unguessable tokens without duplicates", () => {
        const seen = new Set<string>();
        for (let i = 0; i < 200; i++) {
            const token = generatePublicVerificationId();
            assert.match(token, /^[A-Za-z0-9_-]{43}$/);
            assert.equal(seen.has(token), false);
            seen.add(token);
        }
    });

    test("builds QR verification URLs using env domain without hardcoding", () => {
        const prev = process.env.PUBLIC_VERIFICATION_BASE_URL;
        process.env.PUBLIC_VERIFICATION_BASE_URL = "https://verify.orbix-custom.example/";
        try {
            const url = buildPublicVerificationUrl("ABC_DEF-1234");
            assert.equal(url, "https://verify.orbix-custom.example/certifications/verify/ABC_DEF-1234");
        } finally {
            if (prev === undefined) delete process.env.PUBLIC_VERIFICATION_BASE_URL;
            else process.env.PUBLIC_VERIFICATION_BASE_URL = prev;
        }
    });

    test("rejects empty, oversized, and injection-like identifiers", () => {
        for (const bad of ["", "ab", "a".repeat(129), "../etc/passwd", "id with spaces", "' OR 1=1 --", "<script>"]) {
            const res = normalizeVerificationIdentifier(bad);
            assert.equal(res.valid, false, `Expected '${bad}' to be rejected`);
        }
        assert.equal(normalizeVerificationIdentifier("  ORB-CLUB-2026-F9A3B2  ").valid, true);
        assert.equal(normalizeVerificationIdentifier(generatePublicVerificationId()).valid, true);
    });

    test("upgrades legacy orbix.dev and /verify QR URLs to canonical /certifications/verify/:id", () => {
        const prev = process.env.PUBLIC_VERIFICATION_BASE_URL;
        process.env.PUBLIC_VERIFICATION_BASE_URL = "https://theorbix.world";
        try {
            assert.equal(
                resolveCanonicalQrVerificationUrl(
                    "https://orbix.dev/verify/certificate/ORB-AWSSB-2026-6A5845",
                    "ORB-AWSSB-2026-6A5845"
                ),
                "https://theorbix.world/certifications/verify/ORB-AWSSB-2026-6A5845"
            );
            assert.equal(
                resolveCanonicalQrVerificationUrl(
                    "https://theorbix.world/verify/certificate/ORB-AWSSB-2026-6A5845",
                    "NEW-PUB-TOKEN"
                ),
                "https://theorbix.world/certifications/verify/NEW-PUB-TOKEN"
            );
            assert.equal(
                resolveCanonicalQrVerificationUrl("https://example.test/verify", "FIXTURE"),
                "https://example.test/verify"
            );
        } finally {
            if (prev === undefined) delete process.env.PUBLIC_VERIFICATION_BASE_URL;
            else process.env.PUBLIC_VERIFICATION_BASE_URL = prev;
        }
    });

    test("sanitizes download filenames strictly", () => {
        assert.equal(
            sanitizeCertificateDownloadFilename('ORB/2026";evil\r\n.pdf'),
            "orbix-certificate-ORB-2026-evil-.pdf.pdf"
        );
        assert.match(sanitizeCertificateDownloadFilename("ORB-DEMO-2026"), /^orbix-certificate-ORB-DEMO-2026\.pdf$/);
    });
});

describe("Public Certification HTTP Portal API", () => {
    test("verifies valid certificate, returns explicit non-PII fields, and rejects PII exposure", async () => {
        const row = createSampleRow();
        let dbQueries = 0;
        const app = express();
        app.use(
            "/api/public/certifications",
            createPublicCertificationRouter({
                db: {
                    query: async (sql: string) => {
                        dbQueries += 1;
                        if (sql.includes("FROM public.club_certificates c")) {
                            assert.match(sql, /c\.public_verification_id = \$1/);
                            return { rows: [row], rowCount: 1 };
                        }
                        if (sql.includes("RETURNING verification_count")) {
                            return { rows: [{ verificationCount: 5, lastVerifiedAt: "2026-12-06T12:00:00.000Z" }], rowCount: 1 };
                        }
                        return { rows: [], rowCount: 0 };
                    },
                },
            })
        );

        const server = app.listen(0);
        try {
            const port = (server.address() as AddressInfo).port;
            const res = await fetch(`http://127.0.0.1:${port}/api/public/certifications/${row.publicVerificationId}`);
            assert.equal(res.status, 200);
            assert.equal(res.headers.get("cache-control"), "no-store");
            assert.equal(res.headers.get("x-content-type-options"), "nosniff");

            const body = await res.json();
            assert.equal(body.success, true);
            assert.equal(body.verified, true);
            assert.equal(body.status, "valid");
            assert.equal(body.certificate.recipient.displayName, "Aarav Sharma");
            assert.equal(body.certificate.issuer.name, "AWS Cloud Club");
            assert.equal(body.certificate.credentialCode, "ORB-AWSSBG-2026-A1B2C3");
            assert.equal(body.certificate.downloadAvailable, true);
            assert.equal(dbQueries, 2);

            const serialized = JSON.stringify(body);
            assert.equal(serialized.includes("private.student@university.edu"), false);
            assert.equal(serialized.includes("secret-user-uuid"), false);
            assert.equal(serialized.includes("should-never-leak"), false);
        } finally {
            server.close();
        }
    });

    test("handles revoked, expired, superseded, draft, and malformed inputs securely", async () => {
        const scenarios: Record<string, any> = {
            "REVOKED-CODE-1": createSampleRow({
                credentialCode: "REVOKED-CODE-1",
                status: "revoked",
                computedStatus: "revoked",
                isRevoked: true,
                revocationReason: "Issued to incorrect participant",
                revokedAt: "2026-12-03T12:00:00.000Z",
            }),
            "EXPIRED-CODE-1": createSampleRow({
                credentialCode: "EXPIRED-CODE-1",
                status: "valid",
                computedStatus: "expired",
                expiresAt: "2020-01-01T00:00:00.000Z",
            }),
            "SUPERSEDED-CODE-1": createSampleRow({
                credentialCode: "SUPERSEDED-CODE-1",
                status: "superseded",
                computedStatus: "superseded",
                supersededById: "33333333-3333-4333-8333-333333333333",
            }),
            "DRAFT-CODE-1": createSampleRow({
                credentialCode: "DRAFT-CODE-1",
                status: "draft",
                computedStatus: "valid",
            }),
        };

        const app = express();
        app.use(
            "/api/public/certifications",
            createPublicCertificationRouter({
                db: {
                    query: async (sql: string, params?: any[]) => {
                        if (sql.includes("FROM public.club_certificates c")) {
                            const key = String(params?.[0] || "");
                            const found = scenarios[key];
                            return found ? { rows: [found], rowCount: 1 } : { rows: [], rowCount: 0 };
                        }
                        if (sql.includes("WHERE id = $1") && params?.[0] === "33333333-3333-4333-8333-333333333333") {
                            return {
                                rows: [{
                                    credentialCode: "NEW-V2-CODE",
                                    publicVerificationId: "NEW-V2-TOKEN",
                                    issueDate: "2026-12-05T10:00:00.000Z",
                                    version: 2,
                                }],
                                rowCount: 1,
                            };
                        }
                        return { rows: [], rowCount: 0 };
                    },
                },
                renderPdf: async () => ({
                    pdfBuffer: Buffer.from("%PDF-1.4\n"),
                    sha256Hash: "abc123",
                    pageCount: 1,
                }),
                renderSvg: async () => "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>",
            })
        );

        const server = app.listen(0);
        try {
            const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/public/certifications`;

            // Malformed -> 400
            const badRes = await fetch(`${base}/invalid%20id%3Cscript%3E`);
            assert.equal(badRes.status, 400);

            // Unknown -> 404
            const missRes = await fetch(`${base}/MISSING-CODE-999`);
            assert.equal(missRes.status, 404);

            // Draft/unissued -> 404
            const draftRes = await fetch(`${base}/DRAFT-CODE-1`);
            assert.equal(draftRes.status, 404);

            // Revoked -> 200 status=revoked, downloadAvailable=false, /download & /preview -> 403
            const revokedRes = await fetch(`${base}/REVOKED-CODE-1`);
            assert.equal(revokedRes.status, 200);
            const revokedBody = await revokedRes.json();
            assert.equal(revokedBody.verified, false);
            assert.equal(revokedBody.status, "revoked");
            assert.equal(revokedBody.certificate.downloadAvailable, false);
            assert.equal(revokedBody.certificate.previewAvailable, false);
            assert.equal(revokedBody.certificate.revocationReason, "Issued to incorrect participant");

            const revokedDl = await fetch(`${base}/REVOKED-CODE-1/download`);
            assert.equal(revokedDl.status, 403);
            const revokedPreview = await fetch(`${base}/REVOKED-CODE-1/preview`);
            assert.equal(revokedPreview.status, 403);

            // Expired -> 200 status=expired, downloadAvailable=false
            const expRes = await fetch(`${base}/EXPIRED-CODE-1`);
            assert.equal(expRes.status, 200);
            const expBody = await expRes.json();
            assert.equal(expBody.verified, false);
            assert.equal(expBody.status, "expired");
            assert.equal(expBody.certificate.downloadAvailable, false);

            // Superseded -> 200 status=superseded with newer verification link & sandboxed SVG preview
            const supRes = await fetch(`${base}/SUPERSEDED-CODE-1`);
            assert.equal(supRes.status, 200);
            const supBody = await supRes.json();
            assert.equal(supBody.status, "superseded");
            assert.equal(supBody.certificate.supersededBy.verificationId, "NEW-V2-TOKEN");

            const supPreview = await fetch(`${base}/SUPERSEDED-CODE-1/preview`);
            assert.equal(supPreview.status, 200);
            assert.match(supPreview.headers.get("content-type") || "", /image\/svg\+xml/);
            assert.match(supPreview.headers.get("content-security-policy") || "", /sandbox/);
        } finally {
            server.close();
        }
    });

    test("streams valid PDF download with strict headers and enforces 429 rate limiting", async () => {
        const row = createSampleRow();
        const app = express();
        app.use(
            "/api/public/certifications",
            createPublicCertificationRouter({
                db: {
                    query: async () => ({ rows: [row], rowCount: 1 }),
                },
                renderPdf: async () => ({
                    pdfBuffer: Buffer.from("%PDF-1.4\nMockPDF\n"),
                    sha256Hash: "deadbeef1234",
                    pageCount: 1,
                }),
                verifyMaxPerWindow: 2,
                downloadMaxPerWindow: 2,
                verifyWindowSeconds: 60,
                downloadWindowSeconds: 60,
            })
        );

        const server = app.listen(0);
        try {
            const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/public/certifications`;

            // Authorized download #1 -> 200 PDF
            const dl1 = await fetch(`${base}/${row.publicVerificationId}/download`);
            assert.equal(dl1.status, 200);
            assert.equal(dl1.headers.get("content-type"), "application/pdf");
            assert.equal(dl1.headers.get("x-content-type-options"), "nosniff");
            assert.equal(dl1.headers.get("cache-control"), "no-store");
            assert.match(dl1.headers.get("content-disposition") || "", /^attachment; filename="orbix-certificate-ORB-AWSSBG-2026-A1B2C3\.pdf"$/);
            const pdfText = await dl1.text();
            assert.equal(pdfText.startsWith("%PDF-1.4"), true);

            // Rate limit on verify endpoint: 2 allowed, 3rd returns 429
            const v1 = await fetch(`${base}/${row.publicVerificationId}`);
            const v2 = await fetch(`${base}/${row.publicVerificationId}`);
            const v3 = await fetch(`${base}/${row.publicVerificationId}`);
            assert.equal(v1.status, 200);
            assert.equal(v2.status, 200);
            assert.equal(v3.status, 429);
            assert.ok(Number(v3.headers.get("retry-after")) >= 1);
            const limitBody = await v3.json();
            assert.equal(limitBody.code, "RATE_LIMIT_EXCEEDED");
        } finally {
            server.close();
        }
    });

    test("Verify static helper confirms service returns sanitized response without calling HTTP", async () => {
        const result = await PublicCertificationService.verifyByIdentifier("   ", {});
        assert.equal(result.ok, false);
        assert.equal(result.httpStatus, 400);
        assert.equal(result.status, "invalid_input");
    });

    test("CertificatePreviewService inlines remote background image URL as base64 data URI for SVG preview", async () => {
        const pngStub = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
        const server = express()
            .get("/bg.png", (_req, res) => {
                res.setHeader("Content-Type", "image/png");
                res.send(pngStub);
            })
            .listen(0);

        try {
            const port = (server.address() as AddressInfo).port;
            const svg = await CertificatePreviewService.renderCertificateSvg(
                {
                    page: { orientation: "landscape", width: 842, height: 595, unit: "pt" },
                    background: { type: "image", imageUrl: `http://127.0.0.1:${port}/bg.png`, fit: "cover" },
                    elements: [],
                },
                {
                    recipient: { id: "u1", name: "Vineet Singh", username: "vineet" },
                    club: { id: "c1", name: "AWS SBG", slug: "aws-sbg" },
                    award: { title: "Event Participation", type: "participation", description: "Desc" },
                    certificate: {
                        credentialCode: "ORB-AWSSB-2026-6A5845",
                        issueDate: "2026-12-06",
                        verificationUrl: "https://theorbix.world/certifications/verify/ORB-AWSSB-2026-6A5845",
                        signerName: "Prof. Mishra",
                        signerRole: "HOD",
                    },
                }
            );
            assert.match(svg, /data:image\/png;base64,/);
            assert.equal(svg.includes(`http://127.0.0.1:${port}/bg.png`), false);
        } finally {
            server.close();
        }
    });
});
