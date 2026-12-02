import { activeDbConfig, pool } from "../../database/client.js";
import { runMigrations } from "../../database/run_migration.js";
import defaultRedis from "../../redis/client.js";
import { AdminRateLimitService } from "../../services/adminAuth/adminRateLimitService.js";

const ADMIN_MIGRATION_FILE = "106_admin_identity_and_onboarding.sql";

export interface EnsureAdminSchemaDeps {
    checkSchema: () => Promise<boolean>;
    applyMigration: () => Promise<void>;
    migrateOnStartupDisabled?: boolean;
}

/**
 * Ensures the `orbix_admin.admin_accounts` relation exists before prompting or querying.
 * Applies migration 106 automatically unless `DB_MIGRATE_ON_STARTUP=false`.
 */
export async function ensureAdminSchemaReady(deps?: Partial<EnsureAdminSchemaDeps>): Promise<void> {
    const checkSchema =
        deps?.checkSchema ??
        (async () => {
            const res = await pool.query<{ tbl: string | null }>(
                "SELECT to_regclass('orbix_admin.admin_accounts') AS tbl;",
            );
            return Boolean(res.rows[0]?.tbl);
        });

    if (await checkSchema()) {
        return;
    }

    const migrateDisabled = deps?.migrateOnStartupDisabled ?? process.env.DB_MIGRATE_ON_STARTUP === "false";
    if (migrateDisabled) {
        throw new Error(
            `Administrator database schema is not initialized (missing orbix_admin.admin_accounts) and DB_MIGRATE_ON_STARTUP=false. Apply ${ADMIN_MIGRATION_FILE} first.`,
        );
    }

    const applyMigration =
        deps?.applyMigration ??
        (async () => {
            await runMigrations({
                startup: true,
                target: activeDbConfig.environment,
                poolOverride: pool,
                targetFile: ADMIN_MIGRATION_FILE,
            });
        });

    await applyMigration();

    if (!(await checkSchema())) {
        throw new Error(
            `Administrator database schema initialization did not create orbix_admin.admin_accounts. Check ${ADMIN_MIGRATION_FILE}.`,
        );
    }
}

async function closeRedisClient(client: typeof defaultRedis): Promise<void> {
    if ((client.status as string) === "end") return;
    let timer: NodeJS.Timeout | undefined;
    try {
        await Promise.race([
            client.quit().catch(() => {}),
            new Promise<void>((resolve) => {
                timer = setTimeout(resolve, 500);
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
        const status: string = client.status;
        if (status !== "end" && status !== "close") {
            client.disconnect(false);
        }
    }
}

/**
 * Closes PostgreSQL and Redis connections opened by admin services so CLI scripts exit cleanly.
 */
export async function closeAdminCliResources(): Promise<void> {
    await Promise.allSettled([
        AdminRateLimitService.close(),
        closeRedisClient(defaultRedis),
        pool.end(),
    ]);
}
