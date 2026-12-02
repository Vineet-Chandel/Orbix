import "../../config/loadEnv.js";
import { AdminAuthError, AdminAuthService } from "../../services/adminAuth/adminAuthService.js";
import { closeAdminCliResources, ensureAdminSchemaReady } from "./cliLifecycle.js";
import {
    parseSafeCliArgs,
    promptLine,
    promptMaskedPassword,
    resolveCliOperator,
} from "./promptHelpers.js";

async function main() {
    const { flags, positional } = parseSafeCliArgs(process.argv.slice(2));
    await ensureAdminSchemaReady();
    const flagId = typeof flags.get("identifier") === "string" ? (flags.get("identifier") as string) : positional[0];
    const identifier = flagId?.trim() || (await promptLine("Administrator email or username: "));

    const newPassword = await promptMaskedPassword("New temporary password: ");
    const confirmPassword = await promptMaskedPassword("Confirm new temporary password: ");

    const result = await AdminAuthService.resetAdminPasswordByOperator({
        identifier,
        newPassword,
        confirmPassword,
        operatorIdentifier: resolveCliOperator(),
    });

    console.log("\n✓ Administrator password reset complete");
    console.log(`✓ Account: ${result.username} <${result.email}>`);
    console.log(`✓ Revoked active sessions: ${result.revokedSessions}`);
    console.log("! First-login password rotation required on next sign-in");
}

main()
    .catch((err) => {
        const message = err instanceof AdminAuthError ? err.message : err instanceof Error ? err.message : "Password reset failed.";
        console.error(`\n✗ Error: ${message}`);
        process.exitCode = 1;
    })
    .finally(async () => {
        await closeAdminCliResources();
    });
