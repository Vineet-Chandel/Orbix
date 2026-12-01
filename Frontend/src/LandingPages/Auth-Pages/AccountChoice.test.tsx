import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { ToastProvider } from "../../context/ToastContext";
import { store } from "../../store";
import SignInPage from "./Signin/Landing";
import SignUpPage from "./Signup/Landing";
import { AccountChoice } from "./AccountChoice";
import { FormInput } from "./FormInput";
import { ProfilePreview } from "./Educator/EducatorFields";
import { authParams, parseAccountChoice, getPartnerRegistrationIntro } from "./authChoice";

test("Personal opens by default and Partner reveals two accessible categories", () => {
    assert.equal(parseAccountChoice(null), "personal");
    assert.equal(parseAccountChoice("educator"), "educator");
    const render = (value: "personal" | "partner" | "club" | "educator") =>
        renderToStaticMarkup(createElement(AccountChoice, { value, onSelect: () => {} }));
    const personal = render("personal");
    assert.match(personal, /aria-pressed="true"[^>]*>.*Personal/);
    assert.doesNotMatch(personal, /aria-label="Partner type"/);
    const partner = render("partner");
    assert.match(partner, /aria-label="Partner type"/);
    assert.match(partner, />Community<\/span>/);
    assert.match(partner, />Creator<\/span>/);
    assert.equal((render("club").match(/aria-pressed="true"/g) || []).length, 2);
    assert.equal((render("educator").match(/aria-pressed="true"/g) || []).length, 2);
});

test("legacy club deep links keep referral, college, and redirect regardless of signup or login", () => {
    const input = new URLSearchParams("tab=club&redirect=%2Fclub%2Fstatus&ref=campus-invite&college=PSIT&error=old");
    assert.equal(parseAccountChoice(input.get("tab")), "club");
    const output = authParams(input, "club", "forgot-password");
    assert.equal(output.get("redirect"), "/club/status");
    assert.equal(output.get("ref"), "campus-invite");
    assert.equal(output.get("college"), "PSIT");
    assert.equal(output.get("view"), "forgot-password");
    assert.equal(output.has("error"), false);
    assert.equal(authParams(output, "educator").has("view"), false);
});

test("each Partner choice has a registration introduction with independent acceptance", () => {
    assert.equal(getPartnerRegistrationIntro("club", null), "club");
    assert.equal(getPartnerRegistrationIntro("educator", null), "educator");
    assert.equal(getPartnerRegistrationIntro("club", "club"), null);
    assert.equal(getPartnerRegistrationIntro("educator", "educator"), null);
    assert.equal(getPartnerRegistrationIntro("educator", "club"), "educator");
    assert.equal(getPartnerRegistrationIntro("club", "educator"), "club");
    assert.equal(getPartnerRegistrationIntro("partner", null), null);
    assert.equal(getPartnerRegistrationIntro("personal", null), null);
});

function renderAuth(Page: typeof SignInPage, pathname: string, state?: { acceptedRegistration: string }, tab = "educator") {
    return renderToStaticMarkup(
        <Provider store={store}>
            <MemoryRouter initialEntries={[{ pathname, search: `?tab=${tab}`, state }]}>
                <ToastProvider><Page /></ToastProvider>
            </MemoryRouter>
        </Provider>
    );
}

test("Club sign-in renders the login form without registration acceptance", () => {
    assert.match(renderAuth(SignInPage, "/auth/signin", undefined, "club"), /Sign In to Club Portal/);
});

test("Auth pages start with a neutral preview even when the Creator form is selected", () => {
    const signin = renderAuth(SignInPage, "/auth/signin");
    const signup = renderAuth(SignUpPage, "/auth/signup", { acceptedRegistration: "educator" });
    assert.match(signin, /data-theme="signin"[^>]*aria-label="Orbix features"/);
    assert.match(signup, /data-theme="signup"[^>]*aria-label="Orbix features"/);
    for (const html of [signin, signup]) {
        const showcase = html.match(/<aside class="auth-showcase"[\s\S]*?<\/aside>/)?.[0];
        assert.ok(showcase);
        assert.match(showcase, /Explore what you can do with each account\./);
        assert.deepEqual([...showcase.matchAll(/<button[^>]*type="button"[^>]*>([^<]*)<\/button>/g)].map(match => match[1]),
            ["Personal", "Community", "Creator"]);
        assert.equal((showcase.match(/aria-pressed="false"/g) ?? []).length, 3);
        assert.equal((showcase.match(/class="auth-island"[^>]*data-active="false"/g) ?? []).length, 3);
        assert.doesNotMatch(showcase, /aria-pressed="true"|ORBIX|verify ownership|verifiable certificates/);
    }
    assert.doesNotMatch(signin + signup, /Explore Orbix<\/h|Choose a workspace to see what you can do|Codexa|Evolexa|Evolxa|Flowexa|Flowxa/);
});

test("Educator signup renders the registration form after its introduction is accepted", () => {
    assert.doesNotMatch(renderAuth(SignUpPage, "/auth/signup"), /Send email verification code/);
    const html = renderAuth(SignUpPage, "/auth/signup", { acceptedRegistration: "educator" });
    assert.match(html, /Send email verification code/);
    assert.equal((html.match(/type="checkbox"/g) || []).length, 3);
    assert.match(html, /Terms &amp; Conditions/);
    assert.match(html, /I acknowledge and agree to the/);
    assert.match(html, /18 years of age/);
});

test("discovery previews show hidden counts and never imply ownership", () => {
    const data = { name: "Science lessons", url: "https://www.youtube.com/channel/UCdemo", avatar: null,
        count: null, metric: "subscribers", countStatus: "hidden" } as const;
    const result = renderToStaticMarkup(createElement(ProfilePreview, { profile: data }));
    assert.match(result, /Profile found/);
    assert.match(result, /Subscriber count hidden/);
    assert.doesNotMatch(result, /Ownership verified/);
    const verified = renderToStaticMarkup(createElement(ProfilePreview, { profile: data, verified: true }));
    assert.match(verified, /Ownership verified/);
});

test("Partner login and registration password inputs include accessible visibility toggles", () => {
    const clubSignin = renderAuth(SignInPage, "/auth/signin", undefined, "club");
    const educatorSignin = renderAuth(SignInPage, "/auth/signin", undefined, "educator");
    const clubSignup = renderAuth(SignUpPage, "/auth/signup", { acceptedRegistration: "club" }, "club");
    const educatorSignup = renderAuth(SignUpPage, "/auth/signup", { acceptedRegistration: "educator" }, "educator");

    assert.match(clubSignin, /<button[^>]*type="button"[^>]*aria-pressed="false"[^>]*aria-label="Show club account password"[^>]*>[\s\S]*?lucide-eye-off/);
    assert.match(educatorSignin, /<button[^>]*type="button"[^>]*aria-pressed="false"[^>]*aria-label="Show password"[^>]*>[\s\S]*?lucide-eye-off/);

    assert.match(clubSignup, /aria-label="Show club account password"/);
    assert.match(clubSignup, /aria-label="Show confirm password"/);
    assert.equal((clubSignup.match(/lucide-eye-off/g) ?? []).length, 2);

    assert.match(educatorSignup, /aria-label="Show password"/);
    assert.match(educatorSignup, /aria-label="Show confirm password"/);
    assert.equal((educatorSignup.match(/lucide-eye-off/g) ?? []).length, 2);

    const passwordByType = renderToStaticMarkup(createElement(FormInput, { label: "Current password", type: "password" }));
    assert.match(passwordByType, /aria-pressed="false"[^>]*aria-label="Show current password"/);
    const emailInput = renderToStaticMarkup(createElement(FormInput, { label: "Email", type: "email" }));
    assert.doesNotMatch(emailInput, /<button/);
});
