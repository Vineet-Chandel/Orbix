import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import {
    buildBatchesCsv,
    buildCertificatesCsv,
    buildTablePdf,
} from "./certificateHistoryExport";

const workspaceSource = fs.readFileSync(
    path.resolve(import.meta.dirname, "CertificateStudioWorkspace.tsx"),
    "utf8"
);
const selectionSource = fs.readFileSync(
    path.resolve(import.meta.dirname, "TemplateSelectionView.tsx"),
    "utf8"
);
const editorSource = fs.readFileSync(
    path.resolve(import.meta.dirname, "CertificateDesignEditor.tsx"),
    "utf8"
);

describe("Certificate Studio single Overview & Blank canvas redirect", () => {
    test("removes split scratch tab from Overview and removes Blank canvas button from Certificate Studio", () => {
        assert.equal(workspaceSource.includes("templateInitialTab"), false);
        assert.equal(workspaceSource.includes('"scratch"'), false);
        assert.equal(workspaceSource.includes("Blank canvas"), false);
    });

    test("unifies TemplateSelectionView Overview with Reusable design presets above Canvas Dimensions & Geometry and Live Canvas Preview", () => {
        assert.equal(selectionSource.includes('startTab === "scratch"'), false);
        assert.equal(selectionSource.includes("Create Certificate From Scratch"), false);
        assert.equal(selectionSource.includes("Standard Sizes &amp; Presets"), false);
        assert.equal(selectionSource.includes("Custom Dimensions &amp; Canvas"), false);

        const presetsIdx = selectionSource.indexOf('<CertificateCarousel title="Reusable design presets">');
        const dimensionsIdx = selectionSource.indexOf("<span>Canvas Dimensions &amp; Geometry</span>");
        const previewIdx = selectionSource.indexOf("<span>Live Canvas Preview</span>");

        assert.ok(presetsIdx !== -1, "Reusable design presets carousel should exist in Overview");
        assert.ok(dimensionsIdx > presetsIdx, "Canvas Dimensions & Geometry should appear below Reusable design presets");
        assert.ok(previewIdx > dimensionsIdx, "Live Canvas Preview should appear alongside/after Canvas Dimensions & Geometry");
        assert.match(selectionSource, /id="reusable-design-presets"/);
    });

    test("uses distributed Redux slices and per-section loading instead of a single blocking loader", () => {
        assert.equal(selectionSource.includes("WorkspacePanelLoader"), false);
        assert.match(selectionSource, /useGetSystemCertificateTemplatesQuery/);
        assert.match(selectionSource, /useGetClubCertificateTemplatesQuery/);
        assert.match(selectionSource, /useGetCertificateTemplateActivityQuery/);
        assert.match(selectionSource, /useGetCertificateTemplateRankingsQuery/);
        assert.match(selectionSource, /updateQueryData\("getCertificateTemplateActivity"/);
    });

    test("declutters CertificateDesignEditor header, moves studio actions into NeoSelect three-dot menu, and aligns zoom controls bottom-right of canvas workbench", () => {
        assert.equal(editorSource.includes("Back to Templates"), false);
        assert.equal(editorSource.includes("Certificate Template Name"), false);
        assert.equal(editorSource.includes("Toggle Snap-to-Grid"), false);
        assert.equal(editorSource.includes("Toggle Smart Alignment Guides"), false);
        assert.equal(editorSource.includes("Toggle Grid Dots"), false);

        const menuIdx = editorSource.indexOf('variant="menu"');
        const bottomRightZoomIdx = editorSource.indexOf("Bottom-Right Workbench Zoom & Fit-to-Screen Controls");
        const canvasIdx = editorSource.indexOf("CENTER PANEL: Interactive Canvas Workspace");
        assert.ok(menuIdx !== -1, "NeoSelect three-dot menu should be rendered in header");
        assert.match(editorSource, /triggerContent=\{<MoreVertical/);
        assert.match(editorSource, /value:\s*"test-pdf"/);
        assert.match(editorSource, /value:\s*"preview-studio"/);
        assert.match(editorSource, /value:\s*"fullscreen"/);
        assert.match(editorSource, /value:\s*"shortcuts"/);
        assert.ok(bottomRightZoomIdx > canvasIdx, "Zoom controls should sit inside the middle workbench");
        assert.match(editorSource.slice(bottomRightZoomIdx, bottomRightZoomIdx + 300), /bottom-3 right-3/);
    });

    test("renders borderless blinking status indicator and full-screen Maximize/Minimize toggle above shortcuts in ghost three-dot menu", () => {
        const statusIdx = editorSource.indexOf('role="status"');
        const statusSnippet = editorSource.slice(statusIdx, statusIdx + 1100);
        assert.match(statusSnippet, /rounded-full/);
        assert.match(statusSnippet, /animate-ping/);
        assert.doesNotMatch(statusSnippet, /\bborder-emerald-|\bborder-red-|\bborder-neutral-/);

        assert.match(editorSource, /triggerVariant="ghost"/);
        const fullscreenIdx = editorSource.indexOf('value: "fullscreen"');
        const shortcutsIdx = editorSource.indexOf('value: "shortcuts"');
        assert.ok(fullscreenIdx !== -1 && fullscreenIdx < shortcutsIdx, "Maximize/Minimize option must appear above Keyboard Shortcuts");
        assert.match(editorSource, /isFullScreen \? "Minimize" : "Maximize"/);
        assert.match(editorSource, /fixed inset-0 z-\[9995\]/);
        assert.match(editorSource, /if \(isFullScreen\) \{\s*setIsFullScreen\(false\)/);
    });

    test("removes Audit Fields button, modal, and audit report logic from CertificateDesignEditor", () => {
        assert.equal(editorSource.includes("Audit Fields"), false);
        assert.equal(editorSource.includes("showAuditModal"), false);
        assert.equal(editorSource.includes("auditReport"), false);
        assert.equal(editorSource.includes("handleApplyDefaultFallbacks"), false);
    });

    test("uses bright Neo-brutalist backgrounds instead of black backgrounds on Club section header icons", () => {
        for (const relPath of [
            "../ClubDashboardPage.tsx",
            "../ClubEventAnalyticsSection.tsx",
            "../OtherClubsSection.tsx",
            "../Team/ClubTeamWorkspace.tsx",
            "../Credibility/ClubCredibilityOverviewCard.tsx",
            "../ClubInboxModal.tsx",
            "./CertificateAnalyticsView.tsx",
        ]) {
            const src = fs.readFileSync(path.resolve(import.meta.dirname, relPath), "utf8");
            assert.doesNotMatch(src, /orbix-page-heading-icon[^"\n]*bg-black/, `${relPath} should not use bg-black on heading icon`);
            assert.doesNotMatch(src, /w-(?:8|10|11|12) h-(?:8|10|11|12)[^"\n]*bg-black/, `${relPath} should not use black icon badge backgrounds`);
        }
    });

    test("simplifies Certificate History tabs, groups row actions into NeoSelect three-dot menu, and supports CSV/PDF exports", async () => {
        const historySource = fs.readFileSync(
            path.resolve(import.meta.dirname, "BatchesAndRegistryView.tsx"),
            "utf8"
        );
        assert.equal(historySource.includes("Issued Credentials Registry"), false);
        assert.equal(historySource.includes("Batch Issuance History"), false);
        assert.match(historySource, /All Certificates \(/);
        assert.match(historySource, /Sent Batches \(/);
        assert.match(historySource, /Download CSV/);
        assert.match(historySource, /Download PDF/);
        assert.match(historySource, /variant="menu"/);
        assert.match(historySource, /triggerContent=\{<MoreVertical/);
        for (const label of ['"Preview"', '"Download"', '"Share"', '"Delete"']) {
            assert.ok(historySource.includes(label), `Missing dropdown option ${label}`);
        }

        const csv = buildCertificatesCsv([
            {
                id: "cert-1",
                clubId: "club-1",
                clubName: "Orbix",
                clubSlug: "orbix",
                title: 'Honors, "Gold"',
                certificateType: "merit",
                recipientName: "=CMD()",
                recipientEmail: "student@example.test",
                description: "Desc",
                credentialCode: "ORB-1",
                issueDate: "2026-12-09T00:00:00.000Z",
                createdAt: "2026-12-09T00:00:00.000Z",
            },
        ]);
        assert.match(csv, /"'=CMD\(\)"/);
        assert.match(csv, /"Honors, ""Gold"""/);

        const batchCsv = buildBatchesCsv([
            {
                id: "batch-1",
                clubId: "club-1",
                title: "Winter Batch",
                certificateType: "participation",
                issuanceSource: "event",
                templateVersion: 2,
                totalRecipients: 30,
                successfulCount: 30,
                failedCount: 0,
                status: "completed",
                createdAt: "2026-12-09T00:00:00.000Z",
                updatedAt: "2026-12-09T00:00:00.000Z",
            },
        ]);
        assert.match(batchCsv, /"Winter Batch"/);
        assert.match(batchCsv, /"30 \/ 30 Issued"/);

        const pdfBytes = await buildTablePdf({
            title: "Orbix — All Certificates 🎓",
            subtitle: "40 certificate(s)",
            columns: [
                { header: "Credential ID", width: 180 },
                { header: "Recipient", width: 220 },
            ],
            rows: Array.from({ length: 40 }, (_, i) => [`ORB-${i + 1}`, `Student ${i + 1} — 🎓`]),
        });
        const loaded = await PDFDocument.load(pdfBytes);
        assert.ok(loaded.getPageCount() >= 2, "40 rows should paginate cleanly across multiple PDF pages");
    });
});
