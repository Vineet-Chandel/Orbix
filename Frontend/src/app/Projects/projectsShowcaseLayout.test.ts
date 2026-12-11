import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const management = readFileSync(new URL("./ProjectsManagementView.tsx", import.meta.url), "utf8");
const modal = readFileSync(new URL("./ProjectModal.tsx", import.meta.url), "utf8");

test("showcase has one primary create CTA and four interactive guarded slots", () => {
    assert.equal((management.match(/<span>New Project<\/span>/g) || []).length, 1);
    assert.equal((management.match(/<span>Add Your First Project<\/span>/g) || []).length, 1);
    assert.match(management, /\[0, 1, 2, 3\]\.map/);
    assert.match(management, /onClick=\{\(\) => isFilled \? setViewingProject\(projects\[slotIdx\]\) : openCreateProject\(\)\}/);
    assert.match(management, /if \(isCapacityReached \|\| isLoading\) return/);
    assert.match(management, /grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3/);
    assert.doesNotMatch(management, /orbix-page-heading-icon--card-p4-b3/);
});

test("project studio uses viewport portal, responsive sheet and accessible paste input", () => {
    assert.match(modal, /return createPortal\(/);
    assert.match(modal, /fixed inset-0 z-\[9995\]/);
    assert.match(modal, /fixed inset-x-0 bottom-0 top-10 rounded-t-3xl/);
    assert.match(modal, /sm:max-w-lg/);
    assert.match(modal, /sm:max-w-4xl/);
    assert.match(modal, /navigator\.clipboard\.readText\(\)/);
    assert.match(modal, /handleRepoInputChange\(text\.trim\(\)\)/);
    assert.match(modal, /onClick=\{handlePasteRepo\}/);
    assert.match(modal, /placeholder="https:\/\/github\.com\/username\/repo"/);
    assert.match(modal, /disabled=\{!repoInput\.trim\(\)\}/);
    assert.match(modal, /bg-neutral-200 text-neutral-500 border-black\/30 shadow-none/);
    assert.match(modal, /onClick=\{handleManualEntryFallback\}/);
    assert.match(modal, /zIndex=\{10001\}/);
    assert.doesNotMatch(modal, /rounded-none/);
});
