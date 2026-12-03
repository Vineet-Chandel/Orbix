import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { runMigrations } from "./run_migration.js";

test("startup reports the repository and legacy inventory while applying and recording only a pending startup migration", async t => {
    const files = readdirSync(new URL("./migrations/", import.meta.url)).filter(file => file.endsWith(".sql")).sort();
    const managed = files.filter(file => Number(file.split("_", 1)[0]) >= 71);
    const latest = managed.at(-1)!;
    const legacyEntry = files[0]!;
    const recorded = new Set([legacyEntry, ...managed.slice(0, -1)]);
    const executed: string[] = [];
    const log = t.mock.method(console, "log", () => {});
    const client = {
        async query(sql: string, params?: string[]) {
            if (sql.startsWith("SELECT version")) return { rowCount: recorded.has(params![0]!) ? 1 : 0 };
            if (sql.startsWith("INSERT INTO public.schema_migrations")) {
                recorded.add(params![0]!);
                return { rowCount: 1 };
            }
            if (!/^(?:BEGIN;|COMMIT;|SET LOCAL |SELECT pg_advisory_xact_lock|\s+CREATE TABLE IF NOT EXISTS public.schema_migrations)/.test(sql)) {
                executed.push(sql);
            }
            return { rowCount: 0 };
        },
        release() {},
    };
    const pool = {
        connect: async () => client,
        query: async () => ({ rows: [...recorded].map(version => ({ version })) }),
    };

    const result = await runMigrations({ startup: true, target: "test", poolOverride: pool });
    assert.deepEqual(result.startupInventory, {
        repositoryFiles: files.length,
        startupManaged: managed.length,
        latestStartupMigration: latest,
        legacyFiles: files.length - managed.length,
        legacyRecorded: 1,
    });
    assert.deepEqual(result.applied, [latest]);
    assert.equal(result.skipped.length, managed.length - 1);
    assert.equal(executed.length, 1);
    assert.equal(log.mock.calls.length, 1);
    assert.equal(JSON.parse(String(log.mock.calls[0]!.arguments[0])).file, latest);

    const restarted = await runMigrations({ startup: true, target: "test", poolOverride: pool });
    assert.deepEqual(restarted.applied, []);
    assert.deepEqual(restarted.pending, []);
    assert.equal(restarted.skipped.length, managed.length);
    assert.equal(executed.length, 1);
    assert.equal(log.mock.calls.length, 1);
});

test("production target requires explicit confirm and non-production rejects shared Supabase project identifier", async () => {
    await assert.rejects(
        () =>
            runMigrations({
                startup: true,
                target: "production",
                confirm: false,
                env: {
                    DATABASE_URL: "postgresql://postgres:pass@aws-0-eu-north-1.pooler.supabase.com:6543/postgres",
                },
            }),
        /Production migration execution requires explicit --confirm/,
    );

    await assert.rejects(
        () =>
            runMigrations({
                startup: true,
                target: "development",
                env: {
                    DATABASE_URL: "postgresql://postgres.bhixamqnpcbstfwvmmog:pass@aws-0-eu-north-1.pooler.supabase.com:6543/postgres",
                },
            }),
        /strictly forbidden outside explicit --target=production/,
    );
});
