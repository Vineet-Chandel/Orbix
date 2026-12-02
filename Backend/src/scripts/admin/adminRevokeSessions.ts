import "../../config/loadEnv.js";
import { AdminAuthError, AdminAuthService } from "../../services/adminAuth/adminAuthService.js";
import { closeAdminCliResources, ensureAdminSchemaReady } from "./cliLifecycle.js";
import { parseSafeCliArgs, promptLine, resolveCliOperator } from "./promptHelpers.js";

async function main() {
    const { flags, positional } = parseSafeCliArgs(process.argv.slice(2));
    await ensureAdminSchemaReady();
    const revokeAll = flags.get("all") === true;
    const flagId = typeof flags.get("identifier") === "string" ? (flags.get("identifier") as string) : positional[0];
    const identifier = revokeAll ? undefined : flagId?.trim() || (await promptLine("Administrator email or username (or re-run with --all): "));

    const result = await AdminAuthService.revokeSessionsByOperator({
        identifier,
        revokeAll,
        operatorIdentifier: resolveCliOperator(),
    });

    console.log("\n✓ Administrative sessions revoked");
    console.log(`✓ Scope: ${result.scope}${result.email ? ` (${result.email})` : ""}`);
    console.log(`✓ Revoked session count: ${result.revokedSessions}`);
}

main()
    .catch((err) => {
        const message = err instanceof AdminAuthError ? err.message : err instanceof Error ? err.message : "Failed to revoke administrative sessions.";
        console.error(`\n✗ Error: ${message}`);
        process.exitCode = 1;
    })
    .finally(async () => {
        await closeAdminCliResources();
    });
