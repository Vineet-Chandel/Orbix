import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { apiPerformance, recordDatabaseQuery } from "./apiPerformance.middleware.js";

test("timings isolate concurrent requests and never log sensitive URL data", async () => {
    const original = console.info;
    const originalSetting = process.env.API_PERFORMANCE_LOG_ALL;
    process.env.API_PERFORMANCE_LOG_ALL = "true";
    const logs: any[] = [];
    console.info = (line) => { logs.push(JSON.parse(line)); };
    try {
        await Promise.all([1, 2].map((count) => new Promise<void>((resolve) => {
            const req = { method: "GET", path: "/profile/private-person?token=secret", route: { path: "/:username" } };
            const res = Object.assign(new EventEmitter(), { statusCode: 200 });
            apiPerformance(req as any, res as any, () => {
                setImmediate(() => {
                    for (let i = 0; i < count; i++) recordDatabaseQuery(10);
                    res.emit("finish");
                    resolve();
                });
            });
        })));
        assert.deepEqual(logs.map((entry) => entry.queries).sort(), [1, 2]);
        assert.deepEqual(logs.map((entry) => entry.databaseMs).sort(), [10, 20]);
        assert.equal(logs[0].namespace, "profile");
        assert.equal(logs[0].route, "/:username");
        assert.equal(JSON.stringify(logs).includes("secret"), false);
        assert.equal(JSON.stringify(logs).includes("private-person"), false);
    } finally {
        console.info = original;
        if (originalSetting === undefined) delete process.env.API_PERFORMANCE_LOG_ALL;
        else process.env.API_PERFORMANCE_LOG_ALL = originalSetting;
    }
});

test("educator challenge failures log diagnostic codes without account data", (t) => {
    const logger = t.mock.method(console, "info", (_line: string) => {});
    const req = {
        method: "POST", path: "/educators/signup/platform/challenge", route: { path: "/signup/platform/challenge" },
        body: { reference: "@private-handle" },
    };
    const res = Object.assign(new EventEmitter(), { statusCode: 503, locals: {
        educatorErrorCode: "PROVIDER_ACCESS_REQUIRED", educatorVerificationPlatform: "instagram",
        educatorVerificationStage: "provider_lookup", educatorProviderStatus: 403,
        educatorProviderCode: 190, educatorProviderSubcode: 463,
    } });
    apiPerformance(req as any, res as any, () => { res.emit("finish"); });
    const line = logger.mock.calls[0]?.arguments[0];
    assert.ok(typeof line === "string");
    const entry = JSON.parse(line);
    assert.equal(entry.namespace, "educators");
    assert.equal(entry.errorCode, "PROVIDER_ACCESS_REQUIRED");
    assert.equal(entry.platform, "instagram");
    assert.equal(entry.stage, "provider_lookup");
    assert.equal(entry.providerStatus, 403);
    assert.equal(entry.providerCode, 190);
    assert.equal(entry.providerSubcode, 463);
    assert.doesNotMatch(line, /private-handle/);
});

test("educator visibility failures log the SQLSTATE without PostgreSQL error details", (t) => {
    const logger = t.mock.method(console, "info", (_line: string) => {});
    const req = { method: "GET", path: "/educators/visibility", route: { path: "/visibility" } };
    const res = Object.assign(new EventEmitter(), { statusCode: 500, locals: {
        educatorDatabaseCode: "42703",
        detail: "internal column and query parameters",
    } });
    apiPerformance(req as any, res as any, () => { res.emit("finish"); });
    const line = logger.mock.calls[0]?.arguments[0];
    assert.ok(typeof line === "string");
    const entry = JSON.parse(line);
    assert.equal(entry.route, "/visibility");
    assert.equal(entry.databaseCode, "42703");
    assert.doesNotMatch(line, /internal column|query parameters/);
});
