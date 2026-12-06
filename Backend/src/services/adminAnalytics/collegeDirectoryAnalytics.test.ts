import assert from "node:assert/strict";
import { test } from "node:test";

// This test must never connect to an application's configured database.
Object.assign(process.env, {
    NODE_ENV: "test", TARGET_ENV: "test",
    DATABASE_URL: "postgresql://fixture@127.0.0.1:1/orbix_test",
    SUPABASE_DB_URL: "postgresql://fixture@127.0.0.1:1/orbix_test",
});
const { pool } = await import("../../database/client.js");
const { getCollegesSection } = await import("./domainModulesAnalyticsService.js");

test("college analytics uses directory verification and retains historical provider records without requiring external provider mapping", async (t) => {
    const statements: string[] = [];
    t.mock.method(pool, "query", async (sql: unknown) => {
        const statement = String(sql);
        statements.push(statement);
        const rows = statement.includes("AS total_institutions")
            ? [{ total_institutions: "42", verified_institutions: "37" }]
            : statement.includes("FROM public.college_verifications")
                ? [{ status: "APPROVED", provider: "historical_provider", cnt: "3", avg_ocr: null }]
                : [];
        return { rows, rowCount: rows.length };
    });
    const section = await getCollegesSection({
        preset: "7d", fromIso: "2026-01-08T00:00:00Z", toIso: "2026-01-15T00:00:00Z",
        prevFromIso: "2026-01-01T00:00:00Z", prevToIso: "2026-01-08T00:00:00Z",
        granularity: "day", timezone: "UTC", compare: false,
    });
    assert.equal(statements.length, 4);
    assert.ok(statements.every(sql => !sql.includes("sheerid_organization_id")));
    assert.equal(section.kpis.find(kpi => kpi.id === "col-verified-inst")?.value, 37);
    assert.equal(section.kpis.find(kpi => kpi.id === "col-approved")?.value, 3);
    assert.equal(section.tables.find(table => table.id === "col-verif-table")?.rows[0]?.provider, "historical_provider");
});
