import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const editorSource = fs.readFileSync(
    path.resolve(import.meta.dirname, "CertificateDesignEditor.tsx"),
    "utf8"
);
const workspaceSource = fs.readFileSync(
    path.resolve(import.meta.dirname, "CertificateStudioWorkspace.tsx"),
    "utf8"
);

describe("Certificate Studio continuous background autosave invariants", () => {
    test("removes manual Save Template button and displays single status text", () => {
        assert.equal(editorSource.includes("Save Template"), false);
        assert.match(editorSource, /role="status"/);
        assert.match(editorSource, /"Saving\.\.\."/);
        assert.match(editorSource, /"Save failed"/);
        assert.match(editorSource, /"Saved"/);
    });

    test("continuously debounces canvas edits and flushes on pagehide / visibilitychange / unmount", () => {
        assert.match(editorSource, /flushAutoSave/);
        assert.match(editorSource, /addEventListener\("pagehide"/);
        assert.match(editorSource, /addEventListener\("visibilitychange"/);
        assert.match(editorSource, /keepalive:\s*true/);
    });

    test("workspace chains queued edits without dropping updates and auto-persists uploaded/custom designs", () => {
        assert.match(workspaceSource, /session\.queued\s*=/);
        assert.match(workspaceSource, /while\s*\(current\)/);
        assert.match(workspaceSource, /if\s*\(!id\)\s*\{\s*void\s+saveDesign\(design,\s*name\)/);
    });
});
