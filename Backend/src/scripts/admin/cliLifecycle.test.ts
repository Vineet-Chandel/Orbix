import assert from "node:assert/strict";
import test, { after } from "node:test";
import { closeAdminCliResources, ensureAdminSchemaReady } from "./cliLifecycle.js";

after(async () => {
    await closeAdminCliResources();
});

test("ensureAdminSchemaReady skips migration when orbix_admin.admin_accounts already exists", async () => {
    let applyCount = 0;
    await ensureAdminSchemaReady({
        checkSchema: async () => true,
        applyMigration: async () => {
            applyCount++;
        },
    });
    assert.equal(applyCount, 0);
});

test("ensureAdminSchemaReady applies migration 106 when schema is missing and startup migrations are enabled", async () => {
    let exists = false;
    let applyCount = 0;
    await ensureAdminSchemaReady({
        checkSchema: async () => exists,
        applyMigration: async () => {
            applyCount++;
            exists = true;
        },
        migrateOnStartupDisabled: false,
    });
    assert.equal(applyCount, 1);
});

test("ensureAdminSchemaReady fails fast when schema is missing and DB_MIGRATE_ON_STARTUP=false", async () => {
    let applyCount = 0;
    await assert.rejects(
        () =>
            ensureAdminSchemaReady({
                checkSchema: async () => false,
                applyMigration: async () => {
                    applyCount++;
                },
                migrateOnStartupDisabled: true,
            }),
        /106_admin_identity_and_onboarding\.sql/,
    );
    assert.equal(applyCount, 0);
});
