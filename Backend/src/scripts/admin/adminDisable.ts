import "../../config/loadEnv.js";
import { AdminAuthError, AdminAuthService } from "../../services/adminAuth/adminAuthService.js";
import { closeAdminCliResources, ensureAdminSchemaReady } from "./cliLifecycle.js";
import { parseSafeCliArgs, promptLine, resolveCliOperator } from "./promptHelpers.js";

async function main() {
    const { flags, positional } = parseSafeCliArgs(process.argv.slice(2));
    await ensureAdminSchemaReady();
    const flagId = typeof flags.get("identifier") === "string" ? (flags.get("identifier") as string) : positional[0];
    const identifier = flagId?.trim() || (await promptLine("Administrator email or username to disable: "));

    if (flags.get("confirm") !== true) {
        const ack = await promptLine(`Disable administrator ${identifier} and revoke all sessions? (yes/no): `);
        if (ack.toLowerCase() !== "yes") {
            throw new AdminAuthError("Disable aborted by operator.", 400, "ABORTED");
        }
    }

    const result = await AdminAuthService.setAdminActiveStatusByOperator({
        identifier,
        active: false,
        operatorIdentifier: resolveCliOperator(),
    });

    console.log("\n✓ Administrator account disabled");
    console.log(`✓ Account: ${result.username} <${result.email}>`);
    console.log(`✓ Revoked active sessions: ${result.revokedSessions}`);
}

main()
    .catch((err) => {
        const message = err instanceof AdminAuthError ? err.message : err instanceof Error ? err.message : "Failed to disable administrator.";
        console.error(`\n✗ Error: ${message}`);
        process.exitCode = 1;
    })
    .finally(async () => {
        await closeAdminCliResources();
    });
