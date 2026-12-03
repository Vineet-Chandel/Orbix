import { readFile } from "node:fs/promises";
import { activeDbConfig, pool } from "../src/database/client.js";
import { sanitizeDatabaseError } from "../src/database/config.js";

const constraintSql = `SELECT pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE conrelid = to_regclass('public.educator_signup_attempts')
      AND conname = 'educator_signup_attempts_platform_check'`;

try {
    const migration = await readFile(new URL(
        "../src/database/migrations/082_educator_twitch_signup_attempts.sql", import.meta.url,
    ), "utf8");
    console.info(`Checking migration 082 against Orbix's ${activeDbConfig.environment} database.`);
    const client = await pool.connect();
    try {
        const before = await client.query<{ definition: string }>(constraintSql);
        if (!before.rows[0]) throw new Error("Educator signup-attempt constraint is missing. Apply the earlier educator migrations first.");
        if (!before.rows[0].definition.includes("'twitch'")) {
            await client.query("SET lock_timeout = '5s'");
            await client.query(migration);
        }
        const after = await client.query<{ definition: string }>(constraintSql);
        if (!after.rows[0]?.definition.includes("'twitch'")) throw new Error("Twitch constraint verification failed.");
        console.info("Migration 082 verified. Educator signup attempts accept Twitch.");
    } finally {
        client.release(true);
    }
} catch (error) {
    console.error(sanitizeDatabaseError(error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
} finally {
    await pool.end();
}
