import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ANALYTICS_SECTIONS } from "../../../shared/adminAnalytics/contracts";
import { AdminKpiCard } from "./components/AdminKpiCard";
import { AdminDataTable } from "./components/AdminDataTable";
import { AdminEChart } from "./components/AdminEChart";
import { AdminDetailDrawer } from "./components/AdminDetailDrawer";
import { normalizePublicRoutePattern } from "../telemetry/publicRumClient";

test("AdminKpiCard renders zero-baseline deltas and honesty status badges cleanly", () => {
    const html = renderToStaticMarkup(
        createElement(AdminKpiCard, {
            dark: true,
            kpi: {
                id: "test-rev",
                metricId: "net_captured_revenue",
                label: "Net captured revenue",
                value: 2486000,
                formattedValue: "₹24,860",
                unit: "currency_paise",
                status: "requires_historical_data",
                delta: {
                    current: 2486000,
                    previous: 0,
                    absoluteDelta: 2486000,
                    percentDelta: null,
                    percentDisplay: "New from 0",
                    zeroBaseline: true,
                    trend: "up",
                },
                footnote: "Before payout ledger",
            },
        }),
    );

    assert.match(html, /Net captured revenue/);
    assert.match(html, /₹24,860/);
    assert.match(html, /New from 0/);
    assert.match(html, /Requires history/);
});

test("AdminDataTable renders accessible region, sortable column headers, and empty states", () => {
    const html = renderToStaticMarkup(
        createElement(AdminDataTable, {
            dark: false,
            table: {
                id: "test-tbl",
                title: "Adapter Statuses",
                columns: [
                    { key: "portal", label: "Platform" },
                    { key: "connected", label: "Connected", align: "right" },
                ],
                rows: [{ portal: "leetcode", connected: 42 }],
            },
        }),
    );

    assert.match(html, /role="region"/);
    assert.match(html, /aria-sort="none"/);
    assert.match(html, /leetcode/);
    assert.match(html, /42/);
});

test("AdminEChart and AdminDetailDrawer render SSR-safe without browser globals", () => {
    const emptyChartHtml = renderToStaticMarkup(
        createElement(AdminEChart, {
            dark: true,
            spec: {
                id: "empty-rum",
                title: "Core Web Vitals",
                kind: "line",
                emptyReason: "Awaiting public RUM samples",
            },
        }),
    );
    assert.match(emptyChartHtml, /Awaiting public RUM samples/);

    const drawerHtml = renderToStaticMarkup(
        <AdminDetailDrawer open={false} onClose={() => {}} title="Event Detail" dark={true}>
            <div>Payload JSON</div>
        </AdminDetailDrawer>,
    );
    assert.match(drawerHtml, /<dialog[^>]+closedby="any"/);
    assert.match(drawerHtml, /aria-label="Close detail drawer"/);
});

test("Public RUM client strips UUIDs and numeric IDs from route patterns", () => {
    assert.equal(normalizePublicRoutePattern("/clubs/coding-club?utm_source=gh"), "/clubs/coding-club");
    assert.equal(normalizePublicRoutePattern("/events/123e4567-e89b-12d3-a456-426614174000"), "/events/:id");
    assert.equal(ANALYTICS_SECTIONS.length, 24);
});
