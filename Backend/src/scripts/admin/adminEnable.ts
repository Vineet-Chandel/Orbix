import "../../config/loadEnv.js";
import { AdminAuthError, AdminAuthService } from "../../services/adminAuth/adminAuthService.js";
import { closeAdminCliResources, ensureAdminSchemaReady } from "./cliLifecycle.js";
import { parseSafeCliArgs, promptLine, resolveCliOperator } from "./promptHelpers.js";

async function main() {
    const { flags, positional } = parseSafeCliArgs(process.argv.slice(2));
    await ensureAdminSchemaReady();
    const flagId = typeof flags.get("identifier") === "string" ? (flags.get("identifier") as string) : positional[0];
    const identifier = flagId?.trim() || (await promptLine("Administrator email or username to enable: "));

    const result = await AdminAuthService.setAdminActiveStatusByOperator({
        identifier,
        active: true,
        operatorIdentifier: resolveCliOperator(),
    });

    console.log("\n✓ Administrator account enabled");
    console.log(`✓ Account: ${result.username} <${result.email}>`);
}

main()
    .catch((err) => {
        const message = err instanceof AdminAuthError ? err.message : err instanceof Error ? err.message : "Failed to enable administrator.";
        console.error(`\n✗ Error: ${message}`);
        process.exitCode = 1;
    })
    .finally(async () => {
        await closeAdminCliResources();
    });
