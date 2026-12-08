import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const workspaceSource = fs.readFileSync(
    path.resolve(import.meta.dirname, "CertificateStudioWorkspace.tsx"),
    "utf8"
);
const selectionSource = fs.readFileSync(
    path.resolve(import.meta.dirname, "TemplateSelectionView.tsx"),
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
});
