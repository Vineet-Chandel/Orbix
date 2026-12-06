import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const pdfLib: typeof import("pdf-lib") = createRequire(import.meta.url)("pdf-lib");
const { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } = pdfLib;
import { CertificatePdfService } from "./certificatePdfService.js";
import { certificateTypographyFixture } from "../../../../shared/testing/certificateTypographyFixture.js";
import type { DynamicDataSnapshot } from "../../types/certificateStudio.js";

const snapshot: DynamicDataSnapshot = {
    recipient: { id: "fixture-recipient", name: "Test Recipient", username: "fixture" },
    club: { id: "fixture-club", name: "Fixture Club", slug: "fixture-club" },
    award: { title: "Fixture award", type: "participation", description: "Fixture only" },
    certificate: { credentialCode: "FIXTURE", issueDate: "2026-01-01", verificationUrl: "https://example.test/verify", signerName: "Fixture Signer", signerRole: "Coordinator" },
};

test("legacy flat and nested typography match generated certificate PDF operators", async () => {
    const result = await CertificatePdfService.renderCertificatePdf(certificateTypographyFixture, snapshot);
    const pdf = await PDFDocument.load(result.pdfBuffer);
    const contents = pdf.getPage(0).node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map(ref => pdf.context.lookup(ref)) : [contents];
    const operators = streams.map(stream => stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString() : "").join("\n");
    assert.match(operators, /\/Helvetica-Bold-[^\s]+ 32 Tf/);
    assert.match(operators, /\/Helvetica-Bold-[^\s]+ 24 Tf/);
    assert.match(operators, /0\.070588\S* 0\.203921\S* 0\.337254\S* rg/);
    assert.equal(pdf.getPageCount(), 1);
});
