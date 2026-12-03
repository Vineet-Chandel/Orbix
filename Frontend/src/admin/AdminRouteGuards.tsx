import { Navigate, Outlet, useLocation } from "react-router-dom";
import { AdminAuthProvider } from "./AdminAuthContext";
import { AdminFilterProvider } from "./AdminFilterContext";
import { adminReturnDestination, pathForPendingStep, useAdminAuth } from "./adminAuthState";
import { AdminConsoleLoader } from "./AdminConsoleShell";

export function AdminRootLayout() {
    return (
        <AdminAuthProvider>
            <Outlet />
        </AdminAuthProvider>
    );
}

export function AdminGuestOnlyGuard() {
    const { status, pendingStep } = useAdminAuth();
    const { state } = useLocation();

    if (status === "loading") {
        return <AdminConsoleLoader label="Checking administrative authentication..." />;
    }

    if (status === "authenticated") {
        return <Navigate to={adminReturnDestination(state)} replace />;
    }

    if (status === "pending_challenge" && pendingStep) {
        return <Navigate to={pathForPendingStep(pendingStep)} replace state={state} />;
    }

    return <Outlet />;
}

export function AdminOnboardingGuard({
    allowedSteps,
}: {
    allowedSteps: Array<"change_initial_password" | "mfa_setup_required" | "acknowledge_recovery_codes" | "mfa_verify_required">;
}) {
    const { status, pendingStep } = useAdminAuth();
    const { state } = useLocation();

    if (status === "loading") {
        return <AdminConsoleLoader label="Verifying authentication challenge..." />;
    }

    if (status === "authenticated") {
        return <Navigate to={adminReturnDestination(state)} replace />;
    }

    if (status !== "pending_challenge" || !pendingStep) {
        return <Navigate to="/admin/signin" replace state={state} />;
    }

    if (!allowedSteps.includes(pendingStep)) {
        return <Navigate to={pathForPendingStep(pendingStep)} replace state={state} />;
    }

    return <Outlet />;
}

export function AdminProtectedRouteGuard() {
    const { status, pendingStep, admin, session } = useAdminAuth();
    const { pathname, search, hash } = useLocation();
    const state = { adminDestination: `${pathname}${search}${hash}` };

    if (status === "loading") {
        return <AdminConsoleLoader label="Verifying administrative session..." />;
    }

    if (status === "pending_challenge" && pendingStep) {
        return <Navigate to={pathForPendingStep(pendingStep)} replace state={state} />;
    }

    if (status !== "authenticated" || !admin || !session) {
        return <Navigate to="/admin/signin" replace state={state} />;
    }

    return (
        <AdminFilterProvider>
            <Outlet />
        </AdminFilterProvider>
    );
}
