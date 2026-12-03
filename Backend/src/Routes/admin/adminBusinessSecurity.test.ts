import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";
import {
    createAdminAnnouncementsRouter,
    createAdminFinanceRouter,
    createAdminReportsRouter,
    createAdminSupportRouter,
} from "./adminBusinessRoutes.js";
import { officialAnnouncementsRouter } from "../announcements/officialAnnouncementsRoutes.js";
import { helpRouter } from "../help/helpRoutes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function startTestApp() {
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use("/api/help", helpRouter);
    app.use("/api/announcements/official", officialAnnouncementsRouter);
    app.use("/api/admin/finance", createAdminFinanceRouter());
    app.use("/api/admin/support", createAdminSupportRouter());
    app.use("/api/admin/announcements", createAdminAnnouncementsRouter());
    app.use("/api/admin/reports", createAdminReportsRouter());
    return app;
}

test("Phase 4 Route Boundary Security: all admin business & public endpoints fail closed without authentication", async () => {
    const app = startTestApp();
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.once("listening", () => {
            server.off("error", reject);
            resolve();
        });
    });
    const address = server.address() as AddressInfo | null;
    assert.ok(address && typeof address.port === "number", "Test server must bind cleanly to an ephemeral port");
    const port = address.port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
        const adminProtectedPaths = [
            ["GET", "/api/admin/finance/overview"],
            ["GET", "/api/admin/finance/transactions"],
            ["GET", "/api/admin/finance/ledger"],
            ["POST", "/api/admin/finance/refunds"],
            ["POST", "/api/admin/finance/expenses"],
            ["GET", "/api/admin/support/overview"],
            ["GET", "/api/admin/support/tickets"],
            ["POST", "/api/admin/support/tickets/16bd34e7-df84-4c27-aad2-abcdef012345/notes"],
            ["GET", "/api/admin/announcements/overview"],
            ["POST", "/api/admin/announcements"],
            ["GET", "/api/admin/reports/overview"],
            ["POST", "/api/admin/reports/jobs"],
            ["GET", "/api/admin/reports/jobs/16bd34e7-df84-4c27-aad2-abcdef012345/download"],
        ] as const;

        for (const [method, urlPath] of adminProtectedPaths) {
            const res = await fetch(`${baseUrl}${urlPath}`, {
                method,
                headers: { "Content-Type": "application/json" },
                body: method === "POST" ? JSON.stringify({}) : undefined,
            });
            assert.equal(res.status, 401, `${method} ${urlPath} must fail closed with 401 when unauthenticated`);
            assert.ok(
                (res.headers.get("cache-control") || "").includes("no-store"),
                `${method} ${urlPath} must enforce Cache-Control: no-store`,
            );
        }

        const userProtectedPaths = [
            ["GET", "/api/help/tickets"],
            ["POST", "/api/help/tickets"],
            ["GET", "/api/help/linkable-entities"],
            ["POST", "/api/help/tickets/16bd34e7-df84-4c27-aad2-abcdef012345/reopen"],
            ["POST", "/api/help/tickets/16bd34e7-df84-4c27-aad2-abcdef012345/feedback"],
            ["GET", "/api/announcements/official"],
            ["POST", "/api/announcements/official/16bd34e7-df84-4c27-aad2-abcdef012345/event"],
        ] as const;

        for (const [method, urlPath] of userProtectedPaths) {
            const res = await fetch(`${baseUrl}${urlPath}`, {
                method,
                headers: { "Content-Type": "application/json" },
                body: method === "POST" ? JSON.stringify({}) : undefined,
            });
            assert.equal(res.status, 401, `${method} ${urlPath} must fail closed with 401 without user/educator cookie`);
        }

        // Public categories catalog stays reachable and returns all 15 Orbix categories
        const catRes = await fetch(`${baseUrl}/api/help/categories`);
        assert.equal(catRes.status, 200);
        const catJson = (await catRes.json()) as { success: boolean; categories: Array<{ id: string }> };
        assert.equal(catJson.success, true);
        assert.equal(catJson.categories.length, 15);
    } finally {
        server.closeAllConnections?.();
        await new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
        });
    }
});

test("Phase 4 Public Support Isolation Audit: helpRoutes public endpoints never select or expose internal notes", () => {
    const helpSource = fs.readFileSync(path.resolve(__dirname, "../help/helpRoutes.ts"), "utf8");
    const publicDetailIdx = helpSource.indexOf('helpRouter.get("/tickets/:id"');
    const adminBoundaryIdx = helpSource.indexOf("SUPPORT STAFF ADMINISTRATION ENDPOINTS");
    assert.ok(publicDetailIdx > -1 && adminBoundaryIdx > publicDetailIdx);

    const publicSection = helpSource.slice(publicDetailIdx, adminBoundaryIdx);
    assert.equal(publicSection.includes("SELECT * FROM help_tickets"), false, "Public ticket route must not use SELECT *");
    assert.equal(publicSection.includes("internal_notes"), false, "Public ticket route must never reference internal_notes");
    assert.equal(
        publicSection.includes("ticket_internal_notes"),
        false,
        "Public ticket route must never query orbix_support.ticket_internal_notes",
    );
});
