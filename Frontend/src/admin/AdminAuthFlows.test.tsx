import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Provider } from "react-redux";
import { readFileSync } from "node:fs";
import { store, setUser } from "../store";
import AdminSigninPage from "./AdminSigninPage";
import AdminChangePasswordPage from "./AdminChangePasswordPage";
import AdminSetupMfaPage from "./AdminSetupMfaPage";
import AdminVerifyMfaPage from "./AdminVerifyMfaPage";
import AdminConsoleLandingPage from "./AdminConsoleLandingPage";
import { AdminAuthProvider } from "./AdminAuthContext";
import { adminReturnDestination, pathForPendingStep } from "./adminAuthState";
import { AdminConsoleLoader } from "./AdminConsoleShell";

type GlobalWithStorage = typeof globalThis & { localStorage?: Storage };

test("Admin sign-in page includes required branding and excludes public signup, social login, and reset links", () => {
    const html = renderToStaticMarkup(
        <MemoryRouter initialEntries={["/admin/signin?redirect=https://evil.example"]}>
            <AdminAuthProvider>
                <AdminSigninPage />
            </AdminAuthProvider>
        </MemoryRouter>,
    );

    assert.match(html, /ORBIX/);
    assert.match(html, /ADMINISTRATION CONSOLE/);
    assert.match(html, /Administrator sign in/);
    assert.match(html, /Email or username/);
    assert.match(html, /autocomplete="username"/i);
    assert.match(html, /autocomplete="current-password"/i);
    assert.match(html, /Sign in securely/);
    assert.match(html, /Authorized personnel only/);
    assert.match(html, /Orbix community overview/);
    assert.match(html, /Limitless connections/);
    assert.match(html, /<canvas/);
    assert.match(html, /Drag or use arrow keys to rotate/);
    assert.doesNotMatch(html, /Orbix ecosystem/i);
    assert.match(html, /Connecting developers, campus communities and independent creators/);
    assert.doesNotMatch(html, /400K|50M|Kindle3D|Join Now|Sign in with Apple/i);

    // Prohibited elements on administrator sign-in UI
    assert.doesNotMatch(html, /Create Account/i);
    assert.doesNotMatch(html, /Sign Up/i);
    assert.doesNotMatch(html, /Continue with Google/i);
    assert.doesNotMatch(html, /Continue with GitHub/i);
    assert.doesNotMatch(html, /Forgot password/i);
    assert.doesNotMatch(html, /Account type/i);
});

test("Pending step path routing covers every onboarding and verification stage strictly without open redirects", () => {
    assert.equal(pathForPendingStep("change_initial_password"), "/admin/onboarding/change-password");
    assert.equal(pathForPendingStep("mfa_setup_required"), "/admin/onboarding/setup-mfa");
    assert.equal(pathForPendingStep("acknowledge_recovery_codes"), "/admin/onboarding/setup-mfa");
    assert.equal(pathForPendingStep("mfa_verify_required"), "/admin/verify");
    assert.equal(pathForPendingStep(null), "/admin/signin");
});

test("Authenticated public Redux user does not leak into or unlock Admin views", () => {
    const globalRef = globalThis as GlobalWithStorage;
    const prevDescriptor = Object.getOwnPropertyDescriptor(globalRef, "localStorage");
    const mockStorage: Storage = {
        length: 0,
        clear: () => {},
        key: () => null,
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
    };
    Object.defineProperty(globalRef, "localStorage", {
        configurable: true,
        writable: true,
        value: mockStorage,
    });
    try {
        const testUser: NonNullable<Parameters<typeof setUser>[0]> = {
            id: "public-user-1",
            gmail: "student@orbix.world",
            username: "public_student",
            firstName: "Public",
            lastName: "Student",
            accountType: "personal",
        };
        store.dispatch(setUser(testUser));

        const signinMarkup = renderToStaticMarkup(
            <Provider store={store}>
                <MemoryRouter initialEntries={["/admin/signin"]}>
                    <AdminAuthProvider>
                        <Routes>
                            <Route path="/admin/signin" element={<AdminSigninPage />} />
                            <Route path="/admin" element={<AdminConsoleLandingPage />} />
                        </Routes>
                    </AdminAuthProvider>
                </MemoryRouter>
            </Provider>,
        );

        assert.match(signinMarkup, /Administrator sign in/);
        assert.doesNotMatch(signinMarkup, /Public Student/);
        assert.doesNotMatch(signinMarkup, /public_student/);

        // Reset public Redux test state
        store.dispatch(setUser(null));
    } finally {
        if (prevDescriptor) {
            Object.defineProperty(globalRef, "localStorage", prevDescriptor);
        } else {
            Reflect.deleteProperty(globalRef, "localStorage");
        }
    }
});

test("Onboarding and MFA UI views include accessible labels, autocomplete hints, and reduced-motion busy controls", () => {
    const changePwdMarkup = renderToStaticMarkup(
        <MemoryRouter initialEntries={["/admin/onboarding/change-password"]}>
            <AdminAuthProvider>
                <AdminChangePasswordPage />
            </AdminAuthProvider>
        </MemoryRouter>,
    );
    assert.match(changePwdMarkup, /Rotate initial password/);
    assert.match(changePwdMarkup, /autocomplete="new-password"/i);
    assert.match(changePwdMarkup, /minlength="15"/i);

    const setupMfaMarkup = renderToStaticMarkup(
        <MemoryRouter initialEntries={["/admin/onboarding/setup-mfa"]}>
            <AdminAuthProvider>
                <AdminSetupMfaPage />
            </AdminAuthProvider>
        </MemoryRouter>,
    );
    assert.match(setupMfaMarkup, /Configure authenticator app/);
    assert.match(setupMfaMarkup, /Generating secure authenticator enrollment/);

    const verifyMfaMarkup = renderToStaticMarkup(
        <MemoryRouter initialEntries={["/admin/verify"]}>
            <AdminAuthProvider>
                <AdminVerifyMfaPage />
            </AdminAuthProvider>
        </MemoryRouter>,
    );
    assert.match(verifyMfaMarkup, /Two-factor verification/);
    assert.match(verifyMfaMarkup, /inputmode="numeric"/i);
    assert.match(verifyMfaMarkup, /autocomplete="one-time-code"/i);
    assert.match(verifyMfaMarkup, /Use a one-time recovery code/);

    const loaderMarkup = renderToStaticMarkup(createElement(AdminConsoleLoader, { label: "Loading admin portal" }));
    assert.match(loaderMarkup, /motion-reduce:animate-none/);
    assert.match(loaderMarkup, /role="status"/);
});

test("Admin frontend modules never read or write browser storage (localStorage / sessionStorage / document.cookie)", () => {
    const adminFiles = [
        "adminAuthApi.ts",
        "adminAuthState.ts",
        "adminPhase2Api.ts",
        "adminFilterState.ts",
        "AdminAuthContext.tsx",
        "AdminFilterContext.tsx",
        "AdminSigninPage.tsx",
        "AdminChangePasswordPage.tsx",
        "AdminSetupMfaPage.tsx",
        "AdminVerifyMfaPage.tsx",
        "AdminConsoleLandingPage.tsx",
        "AdminWorkspaceLayout.tsx",
        "AdminDashboardPage.tsx",
        "AdminLiveActivityPage.tsx",
        "AdminAnalyticsPage.tsx",
        "AdminRouteGuards.tsx",
    ];

    for (const file of adminFiles) {
        const rawSource = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
        const codeOnly = rawSource
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/^\s*\/\/.*$/gm, "");
        assert.equal(/localStorage|sessionStorage|orbix_token|document\.cookie/.test(codeOnly), false, `${file} must not access browser storage or public tokens`);
    }
});

test("Protected /admin guards redirect authenticated sessions to /admin/dashboard without exposing analytics before auth", () => {
    const guardsSource = readFileSync(new URL("./AdminRouteGuards.tsx", import.meta.url), "utf8");
    assert.match(guardsSource, /Navigate to="\/admin\/signin" replace/);
    assert.match(guardsSource, /Navigate to=\{pathForPendingStep\(pendingStep\)\} replace/);
    assert.match(guardsSource, /Navigate to=\{adminReturnDestination\(state\)\} replace/);
    assert.equal(adminReturnDestination(undefined), "/admin/dashboard");
    assert.equal(adminReturnDestination({ adminDestination: "https://evil.example" }), "/admin/dashboard");
});

test("Admin workspace suspends only its content, retaining navigation and initial session verification", () => {
    const full = renderToStaticMarkup(createElement(AdminConsoleLoader));
    const content = renderToStaticMarkup(createElement(AdminConsoleLoader, {
        scope: "content", dark: false, label: "Loading section...",
    }));
    assert.match(full, /min-h-dvh/);
    assert.doesNotMatch(content, /min-h-dvh|fixed|inset-0 bg/);
    assert.match(content, /flex-1 min-h-48/);
    assert.match(content, /Loading section\.\.\./);
    assert.match(content, /role="status"/);
    assert.match(content, /text-zinc-600/);
    const layout = readFileSync(new URL("./AdminWorkspaceLayout.tsx", import.meta.url), "utf8");
    assert.match(layout, /<main[^>]*>\s*<Suspense fallback=\{<AdminConsoleLoader scope="content"[^>]*>\}\s*>\s*<Outlet \/>\s*<\/Suspense>\s*<\/main>/);
    assert.ok(layout.indexOf("</header>") < layout.indexOf('<Suspense fallback='));
    const guards = readFileSync(new URL("./AdminRouteGuards.tsx", import.meta.url), "utf8");
    assert.match(guards, /status === "loading"\) \{\s*return <AdminConsoleLoader label="Verifying administrative session/);
});
