import "../../config/loadEnv.js";
import { AdminAuthError, AdminAuthService } from "../../services/adminAuth/adminAuthService.js";
import { closeAdminCliResources, ensureAdminSchemaReady } from "./cliLifecycle.js";
import {
    assertNoPlaintextPasswordArgs,
    promptLine,
    promptMaskedPassword,
    resolveCliOperator,
} from "./promptHelpers.js";

async function main() {
    assertNoPlaintextPasswordArgs(process.argv.slice(2));
    await ensureAdminSchemaReady();

    console.log("ORBIX ADMIN PROVISIONING\n");

    const email = await promptLine("Email: ");
    const username = await promptLine("Username: ");
    const firstName = await promptLine("First name: ");
    const lastName = await promptLine("Last name: ");
    const password = await promptMaskedPassword("Password: ");
    const confirmPassword = await promptMaskedPassword("Confirm password: ");

    const created = await AdminAuthService.provisionAdmin({
        email,
        username,
        firstName,
        lastName,
        password,
        confirmPassword,
        operatorIdentifier: resolveCliOperator(),
    });

    console.log("\n\x1b[32m✓ Administrator created successfully\x1b[0m");
    console.log("✓ Account active");
    console.log("✓ Audit event recorded");
    console.log("\x1b[33m! First-login onboarding required\x1b[0m");
    console.log(`\nID:       ${created.id}`);
    console.log(`Email:    ${created.email}`);
    console.log(`Username: ${created.username}`);
    console.log(`Name:     ${created.firstName} ${created.lastName}`);
}

main()
    .catch((err) => {
        const message = err instanceof AdminAuthError ? err.message : err instanceof Error ? err.message : "Failed to provision administrator.";
        console.error(`\n\x1b[31m✗ Error:\x1b[0m ${message}`);
        process.exitCode = 1;
    })
    .finally(async () => {
        await closeAdminCliResources();
    });
