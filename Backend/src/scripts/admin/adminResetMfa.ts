import "../../config/loadEnv.js";
import { AdminAuthError, AdminAuthService } from "../../services/adminAuth/adminAuthService.js";
import { closeAdminCliResources, ensureAdminSchemaReady } from "./cliLifecycle.js";
import { parseSafeCliArgs, promptLine, resolveCliOperator } from "./promptHelpers.js";

async function main() {
    const { flags, positional } = parseSafeCliArgs(process.argv.slice(2));
    await ensureAdminSchemaReady();
    const flagId = typeof flags.get("identifier") === "string" ? (flags.get("identifier") as string) : positional[0];
    const identifier = flagId?.trim() || (await promptLine("Administrator email or username: "));

    let confirmed = flags.get("confirm") === true;
    if (!confirmed) {
        const ack = await promptLine(`Type "RESET MFA" to revoke MFA enrollment for ${identifier}: `);
        confirmed = ack === "RESET MFA";
    }

    const result = await AdminAuthService.resetAdminMfaByOperator({
        identifier,
        operatorConfirmed: confirmed,
        operatorIdentifier: resolveCliOperator(),
    });

    console.log("\n✓ Administrator MFA enrollment reset");
    console.log(`✓ Account: ${result.username} <${result.email}>`);
    console.log(`✓ Revoked active sessions: ${result.revokedSessions}`);
    console.log("! Mandatory authenticator re-enrollment required on next sign-in");
}

main()
    .catch((err) => {
        const message = err instanceof AdminAuthError ? err.message : err instanceof Error ? err.message : "MFA reset failed.";
        console.error(`\n✗ Error: ${message}`);
        process.exitCode = 1;
    })
    .finally(async () => {
        await closeAdminCliResources();
    });
