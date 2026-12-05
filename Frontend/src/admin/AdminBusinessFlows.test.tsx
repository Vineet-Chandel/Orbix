import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { containsForbiddenAdminStorage } from "../utils/adminStorageScan";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    BUSINESS_WORKSPACES,
    OFFICIAL_ANNOUNCEMENT_TYPES,
    PUBLIC_SUPPORT_CATEGORIES,
    REPORT_CATALOG,
} from "../../../shared/adminBusiness/contracts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_DIR = __dirname;

function collectTsFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...collectTsFiles(full));
        } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts") && !entry.name.endsWith(".test.tsx")) {
            out.push(full);
        }
    }
    return out;
}

test("Phase 4 Frontend Security Guard: zero browser storage or token identifiers exist anywhere inside src/admin/", () => {
    const files = collectTsFiles(ADMIN_DIR);
    assert.ok(files.some((f) => f.endsWith("AdminFinancePage.tsx")));
    assert.ok(files.some((f) => f.endsWith("AdminSupportPage.tsx")));
    assert.ok(files.some((f) => f.endsWith("AdminAnnouncementsPage.tsx")));
    assert.ok(files.some((f) => f.endsWith("AdminReportsPage.tsx")));

    for (const file of files) {
        const content = fs.readFileSync(file, "utf8");
        assert.equal(
            containsForbiddenAdminStorage(content),
            false,
            `Forbidden client storage or public token reference detected in ${path.relative(ADMIN_DIR, file)}`,
        );
    }
});

test("Phase 4 Frontend Business Contracts: 4 workspaces, 15 public support categories, 11 announcement types, 24 report templates", () => {
    assert.deepEqual(
        BUSINESS_WORKSPACES.map((w) => w.route),
        ["/admin/finance", "/admin/support", "/admin/announcements", "/admin/reports"],
    );
    assert.equal(PUBLIC_SUPPORT_CATEGORIES.length, 15);
    assert.equal(OFFICIAL_ANNOUNCEMENT_TYPES.length, 11);
    assert.equal(REPORT_CATALOG.length, 24);
});

test("Phase 4 Public Integrations: Help Center & OfficialAnnouncementsHost wired for Personal, Club & Creator portals", () => {
    const personal = fs.readFileSync(path.resolve(ADMIN_DIR, "../app/Dashboard/PersonalWorkspaceLayout.tsx"), "utf8");
    const club = fs.readFileSync(path.resolve(ADMIN_DIR, "../app/Club/ClubDashboardPage.tsx"), "utf8");
    const educator = fs.readFileSync(path.resolve(ADMIN_DIR, "../app/Educator/EducatorWorkspace.tsx"), "utf8");
    const clubSettings = fs.readFileSync(path.resolve(ADMIN_DIR, "../app/Club/Settings/ClubSettingDetailView.tsx"), "utf8");

    assert.ok(personal.includes('OfficialAnnouncementsHost audience="personal"'));
    assert.ok(club.includes('OfficialAnnouncementsHost audience="club"'));
    assert.ok(educator.includes('OfficialAnnouncementsHost audience="educator"'));
    assert.ok(clubSettings.includes("<HelpCenterView"));
});
