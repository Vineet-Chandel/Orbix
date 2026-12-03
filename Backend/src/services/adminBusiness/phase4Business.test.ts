import test from "node:test";
import assert from "node:assert/strict";
import {
    computeMonetarySnapshot,
    mulBpsHalfEven,
    UNCONFIGURED_PRICING_POLICY,
    type PricingPolicySpec,
} from "../../../../shared/adminBusiness/pricing.js";
import {
    ALLOWED_SUPPORT_TRANSITIONS,
    OFFICIAL_ANNOUNCEMENT_TYPES,
    PUBLIC_SUPPORT_CATEGORIES,
    REPORT_BUILDER_SECTIONS,
    REPORT_CATALOG,
    SUPPORT_CATEGORIES,
} from "../../../../shared/adminBusiness/contracts.js";
import { addSlaMinutes, assertUuid } from "./businessShared.js";
import {
    renderSanitizedAnnouncementHtml,
    sanitizeAnnouncementUrl,
    normalizeAudienceRules,
} from "./announcementsService.js";
import {
    renderReportArtifactBuffer,
    resolveReportPeriod,
    sanitizeSpreadsheetCell,
} from "./reportsService.js";

test("Phase 4 Pricing Math: BigInt half-to-even rounding prevents penny drift and leaves unconfigured policies untouched", () => {
    // 5% commission on 14900 paise (Rs 149.00) = 745 paise; processing 2% = 298 paise; tax on 745 @ 18% = 134 paise
    const policy: PricingPolicySpec = {
        version: "test-v1",
        name: "Test 5% Commission",
        configured: true,
        listingDiscountBps: 0,
        platformCommissionBps: 500,
        processingFeeBps: 200,
        taxOnCommissionBps: 1800,
        feeBearer: "creator",
        roundingStrategy: "half_even_paise",
        currency: "INR",
    };

    const snap = computeMonetarySnapshot(14900, policy);
    assert.equal(snap.originalPricePaise, 14900);
    assert.equal(snap.listingPricePaise, 14900);
    assert.equal(snap.netSalesPaise, 14900);
    assert.equal(snap.commissionPaise, 745);
    assert.equal(snap.processingFeePaise, 298);
    assert.equal(snap.taxPaise, 134);
    assert.equal(snap.creatorEarningsPaise, 13723);
    assert.equal(
        snap.commissionPaise + snap.processingFeePaise + snap.taxPaise + snap.creatorEarningsPaise,
        snap.netSalesPaise,
    );

    // Banker's rounding (half-to-even) edge cases: 1.5 -> 2, 2.5 -> 2
    assert.equal(mulBpsHalfEven(3, 5000), 2);
    assert.equal(mulBpsHalfEven(5, 5000), 2);
    assert.equal(mulBpsHalfEven(7, 5000), 4);

    // Unconfigured policy must not fabricate commission splits
    const unconf = computeMonetarySnapshot(29900, UNCONFIGURED_PRICING_POLICY);
    assert.equal(unconf.commissionPaise, 0);
    assert.equal(unconf.creatorEarningsPaise, 29900);
    assert.equal(unconf.policyVersion, "unconfigured-v1");
});

test("Phase 4 Catalogs & Support Workflow: 15 public categories, 11 announcement types, 24 report templates, strict SLA clock", () => {
    assert.equal(PUBLIC_SUPPORT_CATEGORIES.length, 15);
    assert.equal(SUPPORT_CATEGORIES.length, 18); // 15 public + 3 legacy aliases
    assert.equal(OFFICIAL_ANNOUNCEMENT_TYPES.length, 11);
    assert.equal(REPORT_CATALOG.length, 24);
    assert.equal(REPORT_BUILDER_SECTIONS.length, 14);

    // Resolved ticket cannot jump directly back to waiting_on_user without reopening
    assert.deepEqual(ALLOWED_SUPPORT_TRANSITIONS.resolved, ["reopened", "closed"]);
    assert.deepEqual(ALLOWED_SUPPORT_TRANSITIONS.closed, ["reopened"]);
    assert.ok(ALLOWED_SUPPORT_TRANSITIONS.reopened.includes("in_progress"));

    // SLA elapsed mode adds exact minutes
    const base = new Date("2026-12-03T10:00:00.000Z");
    const elapsedDue = addSlaMinutes(base, 60, "elapsed", "Asia/Kolkata");
    assert.equal(elapsedDue.toISOString(), "2026-12-03T11:00:00.000Z");

    // SLA business hours outside working window skips Sunday / night cleanly
    const lateSat = new Date("2026-12-05T14:30:00.000Z"); // 20:00 IST Saturday night (after 19:00)
    const bizDue = addSlaMinutes(lateSat, 60, "business_hours", "Asia/Kolkata");
    assert.ok(bizDue.getTime() > lateSat.getTime() + 12 * 3_600_000);

    // UUID validation blocks SQL/path injection
    assert.throws(() => assertUuid("../../etc/passwd", "id"));
    assert.equal(assertUuid("16bd34e7-df84-4c27-aad2-abcdef012345", "id"), "16bd34e7-df84-4c27-aad2-abcdef012345");
});

test("Phase 4 Official Announcements: strips XSS tags, javascript URLs, and normalizes multi-account rules", () => {
    const html = renderSanitizedAnnouncementHtml(
        `## Release Update\n<script>alert('xss')</script>\nClick [here](javascript:alert(1)) or [safe docs](https://theorbix.world/docs) and **bold**`,
    );
    assert.ok(!html.includes("<script>"));
    assert.ok(!html.includes("javascript:"));
    assert.ok(html.includes("&lt;script&gt;"));
    assert.ok(html.includes('href="https://theorbix.world/docs"'));
    assert.ok(html.includes("<strong>bold</strong>"));

    assert.equal(sanitizeAnnouncementUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeAnnouncementUrl("data:text/html,<h1>x</h1>"), null);
    assert.equal(sanitizeAnnouncementUrl("//evil.example"), null);
    assert.equal(sanitizeAnnouncementUrl("/settings"), "/settings");
    assert.equal(sanitizeAnnouncementUrl("https://orbix.dev/guide"), "https://orbix.dev/guide");

    const rules = normalizeAudienceRules({ accountTypes: ["personal", "club", "educator", "admin"] });
    assert.deepEqual(rules.accountTypes, ["personal", "club", "educator"]);
});

test("Phase 4 Reports: neutralizes spreadsheet formula injection and generates valid PDF, XLSX, CSV & JSON artifacts", async () => {
    assert.equal(sanitizeSpreadsheetCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
    assert.equal(sanitizeSpreadsheetCell("+1+2"), "'+1+2");
    assert.equal(sanitizeSpreadsheetCell("-cmd|' /C calc'!A0"), "'-cmd|' /C calc'!A0");
    assert.equal(sanitizeSpreadsheetCell("@SUM(1,1)"), "'@SUM(1,1)");
    assert.equal(sanitizeSpreadsheetCell("Normal value"), "Normal value");

    const { from, to } = resolveReportPeriod("last_30d");
    assert.ok(to.getTime() > from.getTime());

    const mockSnapshot = {
        reportRef: "RPT-20261203-TEST01",
        name: "=HYPERLINK(\"http://bad\") Executive Summary",
        templateSlug: "executive_business",
        periodFrom: from.toISOString(),
        periodTo: to.toISOString(),
        timezone: "Asia/Kolkata",
        watermarkAt: new Date().toISOString(),
        metricDictionaryVersion: "2.0.0",
        narrativeNotes: "Demo review snapshot verified.",
        isDemo: true,
        completeness: {
            financeLedgerPresent: true,
            estimatedExpensesDisclosedSeparately: true,
            demoDataIncluded: true,
            caveats: ["Integer paise precision enforced.", "Estimates disclosed separately from invoices."],
        },
        sections: [
            {
                id: "executive_summary",
                title: "Executive Summary",
                metrics: [
                    { key: "gross_sales", label: "Gross Marketplace Sales", value: "₹2,84,600", rawNumeric: 28460000 },
                    { key: "commission", label: "Orbix Commission", value: "₹14,230", rawNumeric: 1423000 },
                ],
            },
        ],
    };

    const pdf = await renderReportArtifactBuffer("pdf", mockSnapshot);
    assert.equal(pdf.mimeType, "application/pdf");
    assert.equal(pdf.buffer.subarray(0, 5).toString("utf8"), "%PDF-");
    assert.ok(pdf.pageOrSheetCount >= 2);

    const xlsx = await renderReportArtifactBuffer("xlsx", mockSnapshot);
    assert.equal(xlsx.buffer.subarray(0, 2).toString("utf8"), "PK"); // valid ZIP/XLSX container
    assert.equal(xlsx.pageOrSheetCount, 3);

    const csv = await renderReportArtifactBuffer("csv", mockSnapshot);
    const csvText = csv.buffer.toString("utf8");
    assert.ok(csvText.includes("Gross Marketplace Sales"));

    const json = await renderReportArtifactBuffer("json", mockSnapshot);
    const parsed = JSON.parse(json.buffer.toString("utf8"));
    assert.equal(parsed.schemaVersion, "orbix-report/v1");
    assert.equal(parsed.reportRef, "RPT-20261203-TEST01");
});
