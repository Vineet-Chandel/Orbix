import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { PDFDocument, PDFRawStream } from "pdf-lib";
import {
    buildCertificatesCsv,
    buildCertificatesExportConfig,
    downloadCertificatesCsv,
    downloadCertificatesPdf,
} from "./certificateHistoryExport";
import type { CertificateItem } from "../../../api/clubCertificatesApi";

const eventACert: CertificateItem = {
    id: "c-a1",
    clubId: "club-1",
    clubName: "AWS SBG PSIT",
    clubSlug: "aws-sbg-psit",
    eventId: "ev-a",
    eventTitle: "Build Verse Registration",
    title: "BUILD VERSE 2K26",
    certificateType: "participation",
    recipientName: "Aishwarya Raj",
    recipientEmail: "aishwarya@example.com",
    description: "Participated in Build Verse.",
    credentialCode: "ORB-AWSSB-2026-440A24",
    issueDate: "2026-12-09T10:00:00.000Z",
    createdAt: "2026-12-09T10:00:00.000Z",
};

test("scoped certificate export uses <Event Name> Certificates title, filename, and exports only that event's listing", async () => {
    const config = buildCertificatesExportConfig([eventACert], "", "Build Verse Registration");
    assert.equal(config.title, "Orbix - Build Verse Registration Certificates");
    assert.match(config.subtitle, /1 certificate\(s\)/);
    assert.equal(config.rows.length, 1);
    assert.match(config.pdfFilename, /^orbix-build-verse-registration-certificates-\d{4}-\d{2}-\d{2}\.pdf$/);
    assert.match(config.csvFilename, /^orbix-build-verse-registration-certificates-\d{4}-\d{2}-\d{2}\.csv$/);

    const unfiltered = buildCertificatesExportConfig([eventACert], "", null);
    assert.equal(unfiltered.title, "Orbix - All Certificates");

    const csv = buildCertificatesCsv([eventACert]);
    assert.match(csv, /Aishwarya Raj/);
    assert.match(csv, /Build Verse Registration/);

    // Verify real PDF and CSV blob downloads via mocked DOM APIs
    const capturedDownloads: Array<{ filename: string; blob: Blob }> = [];
    const origDocument = globalThis.document;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;

    let lastBlob: Blob | null = null;
    try {
        URL.createObjectURL = ((obj: Blob) => {
            lastBlob = obj;
            return "blob:test-download";
        }) as typeof URL.createObjectURL;
        URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;
        (globalThis as any).document = {
            createElement: () => ({
                href: "",
                download: "",
                click() {
                    if (lastBlob) {
                        capturedDownloads.push({ filename: this.download, blob: lastBlob });
                    }
                },
                remove() {},
            }),
            body: {
                appendChild() {},
                removeChild() {},
            },
        };

        downloadCertificatesCsv([eventACert], "Build Verse Registration");
        await downloadCertificatesPdf([eventACert], "", "Build Verse Registration");
    } finally {
        (globalThis as any).document = origDocument;
        URL.createObjectURL = origCreateObjectURL;
        URL.revokeObjectURL = origRevokeObjectURL;
    }

    assert.equal(capturedDownloads.length, 2);
    assert.match(capturedDownloads[0].filename, /^orbix-build-verse-registration-certificates-\d{4}-\d{2}-\d{2}\.csv$/);
    assert.match(capturedDownloads[1].filename, /^orbix-build-verse-registration-certificates-\d{4}-\d{2}-\d{2}\.pdf$/);

    const csvText = await capturedDownloads[0].blob.text();
    assert.match(csvText, /ORB-AWSSB-2026-440A24/);

    const pdfBytes = new Uint8Array(await capturedDownloads[1].blob.arrayBuffer());
    const parsedPdf = await PDFDocument.load(pdfBytes);
    assert.equal(parsedPdf.getPageCount(), 1);

    // Inspect decoded PDF content stream text (hex Tj strings) to verify the banner title and scoped rows
    let rawStreamText = "";
    for (const [, obj] of parsedPdf.context.enumerateIndirectObjects()) {
        if (obj instanceof PDFRawStream) {
            try {
                rawStreamText += zlib.inflateSync(obj.contents).toString("latin1");
            } catch {
                rawStreamText += Buffer.from(obj.contents).toString("latin1");
            }
        }
    }
    const decodedPdfText = rawStreamText.replace(/<([0-9A-Fa-f]+)>/g, (_m, hex) =>
        Buffer.from(hex, "hex").toString("latin1")
    );
    assert.match(decodedPdfText, /Orbix - Build Verse Registration Certificates/);
    assert.match(decodedPdfText, /Aishwarya Raj/);
    assert.doesNotMatch(decodedPdfText, /Orbix - All Certificates/);
});
