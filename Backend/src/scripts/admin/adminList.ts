import "../../config/loadEnv.js";
import { AdminAuthService } from "../../services/adminAuth/adminAuthService.js";
import { closeAdminCliResources, ensureAdminSchemaReady } from "./cliLifecycle.js";
import { assertNoPlaintextPasswordArgs } from "./promptHelpers.js";

async function main() {
    assertNoPlaintextPasswordArgs(process.argv.slice(2));
    await ensureAdminSchemaReady();
    const admins = await AdminAuthService.listAdmins();

    console.log("ORBIX ADMINISTRATOR DIRECTORY\n");
    if (admins.length === 0) {
        console.log("No administrators provisioned yet.");
        return;
    }

    for (const admin of admins) {
        const status = admin.isActive ? "ACTIVE" : "DISABLED";
        const onboarding = admin.mustChangePassword
            ? "PASSWORD_ROTATION_PENDING"
            : admin.mfaEnrolled
            ? "MFA_ENROLLED"
            : "MFA_SETUP_PENDING";
        console.log(
            `- ${admin.username} <${admin.email}> | ${admin.firstName} ${admin.lastName} | ${status} | ${onboarding} | lastLogin=${admin.lastLoginAt ?? "never"} | id=${admin.id}`,
        );
    }
}

main()
    .catch((err) => {
        console.error(`\n✗ Error: ${err instanceof Error ? err.message : "Unable to list administrators."}`);
        process.exitCode = 1;
    })
    .finally(async () => {
        await closeAdminCliResources();
    });
