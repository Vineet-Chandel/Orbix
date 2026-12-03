import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Detail, Filters } from "../../../shared/platformManagement/contracts";
import { adminReturnDestination } from "./adminAuthState";
import { getManagementPreviewUrl, loadManagementDetail, loadManagementRecords } from "./adminManagementApi";
import { ManagementCharts } from "./management/ManagementCharts";
import { MANAGEMENT_WORKSPACES, managementRecordPath, resolveManagementPage } from "./managementWorkspaces";

const recordId = "234e4567-e89b-12d3-a456-426614174000";

test("every management workspace resolves its directory, operational views and routed detail", () => {
    for (const workspace of MANAGEMENT_WORKSPACES) {
        const prefix = `/admin/${workspace.id}/`;
        const id = workspace.id === "users" ? `creator:${recordId}`
            : workspace.id === "marketplace" ? `note-order:${recordId}:opaque` : recordId;
        const href = managementRecordPath(workspace.id, id);
        const segment = decodeURIComponent(href.slice(prefix.length));

        assert.deepEqual(resolveManagementPage(workspace, segment), { kind: "detail", id });
        assert.deepEqual(resolveManagementPage(workspace, ""), { kind: "directory", view: "", title: workspace.directory });

        for (const [view, title] of Object.entries(workspace.views)) {
            assert.deepEqual(resolveManagementPage(workspace, view), { kind: "directory", view, title });
        }
        assert.deepEqual(resolveManagementPage(workspace, "reports/open/example"), { kind: "unavailable" });
    }
});

test("authentication resumes protected admin links and confines its destination", () => {
    const protectedPath = `/admin/users/creator/${recordId}?tab=history#latest`;
    assert.equal(adminReturnDestination({ adminDestination: protectedPath }), protectedPath);
    assert.equal(adminReturnDestination({ adminDestination: "https://www.example.test" }), "/admin/dashboard");
    assert.equal(adminReturnDestination({ adminDestination: "/admin/users/%2e%2e/%2e%2e/public" }), "/admin/dashboard");
    assert.equal(adminReturnDestination(null), "/admin/dashboard");
});

test("management chart panels distinguish unavailable and zero data", () => {
    const html = renderToStaticMarkup(<ManagementCharts
        dark={true}
        compare={true}
        summary={{
            kpis: [{ label: "Recorded sales", value: 0, previous: 0 }, { label: "Delivery count", value: null }],
            charts: [{ title: "Scan attempts", type: "line", labels: [], series: [] }],
            unavailable: ["Verification history unavailable."],
        }}
    />);
    assert.match(html, /Recorded sales<\/h2><p>0<\/p><small>Previous period 0/);
    assert.match(html, /Delivery count<\/h2><p>—/);
    assert.match(html, /No records for this chart/);
    assert.match(html, /Verification history unavailable/);
});

test("directory and detail requests encode filters and record IDs using the isolated admin API", async (context) => {
    const rows = { rows: [], hasMore: false, asOf: "2026-12-03T10:00:00.000Z" };
    const detail: Detail = { title: "Development fixture", status: "pending", version: "abc", tabs: [], links: [], actions: [] };
    const fetch = context.mock.method(globalThis, "fetch", (input: string, init: RequestInit) => {
        const url = new URL(input, "https://local.test");
        assert.equal(init.credentials, "include");
        assert.equal(init.cache, "no-store");
        if (url.pathname === "/api/admin/management/users/records") {
            assert.equal(url.searchParams.get("search"), "A & B");
            assert.equal(url.searchParams.get("group"), "creator");
            assert.equal(url.searchParams.get("page"), "3");
            assert.equal(url.searchParams.get("to"), "2026-12-03");
            return Promise.resolve(Response.json({ success: true, data: rows }));
        }
        assert.equal(url.pathname, `/api/admin/management/users/records/creator%3A${recordId}`);
        return Promise.resolve(Response.json({ success: true, data: detail }));
    });
    const filters: Filters = {
        search: "A & B", group: "creator", status: "active", view: "", from: null, to: "2026-12-03",
        direction: "desc", sort: "created", limit: 25, page: 3,
    };
    const controller = new AbortController();
    assert.deepEqual(await loadManagementRecords("users", filters, controller.signal), rows);
    assert.deepEqual(await loadManagementDetail("users", `creator:${recordId}`, controller.signal), detail);
    assert.equal(fetch.mock.callCount(), 2);
    assert.equal(getManagementPreviewUrl("marketplace", `note:${recordId}`, "v#2", 2),
        `/api/admin/management/marketplace/records/note%3A${recordId}/preview/2?version=v%232`);
});
