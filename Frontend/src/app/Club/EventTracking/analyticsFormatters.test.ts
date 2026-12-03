import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    formatPercent,
    formatPeriodDelta,
    formatPointDelta,
    formatEventDateInTimezone,
    getEventStatusMeta,
    getRegistrationStatusMeta,
} from "./analyticsFormatters";

describe("Event Tracking & Club Dashboard analyticsFormatters", () => {
    it("formats percentages safely including null/undefined/NaN", () => {
        assert.equal(formatPercent(null), "N/A");
        assert.equal(formatPercent(undefined, "—"), "—");
        assert.equal(formatPercent(Number.NaN), "N/A");
        assert.equal(formatPercent(0), "0%");
        assert.equal(formatPercent(75), "75%");
        assert.equal(formatPercent(66.666), "66.7%");
    });

    it("suppresses period comparison labels when baseline is missing or null", () => {
        assert.equal(formatPeriodDelta(null), null);
        assert.equal(formatPeriodDelta(undefined), null);
        assert.equal(formatPeriodDelta(25), "+25% vs prev 30d");
        assert.equal(formatPeriodDelta(-12.5), "-12.5% vs prev 30d");
        assert.equal(formatPeriodDelta(0), "0% vs prev 30d");

        assert.equal(formatPointDelta(null), null);
        assert.equal(formatPointDelta(8.4), "+8.4 pts vs prev 30d");
        assert.equal(formatPointDelta(-3), "-3 pts vs prev 30d");
    });

    it("handles missing or invalid dates gracefully", () => {
        assert.equal(formatEventDateInTimezone(null), "—");
        assert.equal(formatEventDateInTimezone("not-a-date"), "—");
        const formatted = formatEventDateInTimezone("2026-12-03T10:30:00Z", "Asia/Kolkata", true);
        assert.ok(formatted.includes("Dec") && formatted.includes("2026"));
    });

    it("maps event and registration statuses consistently", () => {
        assert.equal(getEventStatusMeta("published").label, "Published");
        assert.equal(getEventStatusMeta("completed").label, "Completed");
        assert.equal(getRegistrationStatusMeta("attended").label, "Checked-In");
        assert.equal(getRegistrationStatusMeta("cancelled").label, "Withdrawn");
    });
});
