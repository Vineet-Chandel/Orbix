import { useState } from "react";
import { useToast } from "../../../context/ToastContext";
import { AccountChoice } from "../AccountChoice";
import { authParams } from "../authChoice";
import { AuthLayout } from "../AuthLayout";
import { useAuthChoice } from "../useAuthChoice";
import { EducatorSignin, EducatorRecovery } from "../Educator/EducatorAuthForms";
import SigninForm from "./Form";
import ClubSigninForm from "./ClubSigninForm";
import ForgotPasswordFlow from "./ForgotPasswordFlow";

export default function SignInPage() {
    const { params, choice, recovering, select } = useAuthChoice();
    const toast = useToast();
    const [identifiers, setIdentifiers] = useState({ personal: "", club: "", educator: "" });
    const identifier = choice === "partner" ? "" : identifiers[choice];

    function openRecovery(email?: string) {
        if (choice === "partner") return;
        if (email) setIdentifiers(previous => ({ ...previous, [choice]: email }));
        select(choice, { view: "forgot-password" });
    }
    function backToLogin() { select(choice, { replace: true }); }
    function resetSuccess(value: string) {
        setIdentifiers(previous => ({ ...previous, [choice]: value }));
        backToLogin();
        toast.success("Password reset complete. Sign in with your new password.");
    }

    const title = recovering && choice !== "partner"
        ? { personal: "Find Your Account", club: "Club Account Recovery", educator: "Educator Account Recovery" }[choice]
        : { personal: "Welcome back!", partner: "Sign in as a Partner", club: "Club Portal Login", educator: "Educator Sign In" }[choice];
    const subtitle = recovering && choice !== "partner"
        ? { personal: "Enter your username or email to recover your account.", club: "Use your club username, slug, or representative email.", educator: "Request a code using the email on your educator account." }[choice]
        : {
            personal: "Simplify your workflow and boost your productivity with Orbix.",
            partner: "Choose the type of Partner account you use.",
            club: "Open your club dashboard, check your review status, or manage campus events.",
            educator: "View your creator details and manage your platform verification.",
        }[choice];
    return (
        <AuthLayout title={title} subtitle={subtitle} mode="signin"
            switchText={recovering ? "" : choice === "club" ? "" : "New to Orbix?"}
            switchLinkText="Register now" switchLinkHref={`/auth/signup?${authParams(params, choice)}`}
            showSocialAuth={choice === "personal" && !recovering}>
            <AccountChoice value={choice} onSelect={next => select(next)} />
            {recovering && (choice === "personal" || choice === "club") && (
                <ForgotPasswordFlow key={choice} accountType={choice} initialIdentifier={identifier}
                    onBackToLogin={backToLogin} onResetSuccess={resetSuccess}
                    onSwitchAccountType={next => select(next, { view: "forgot-password" })} />
            )}
            {recovering && choice === "educator" && <EducatorRecovery initialEmail={identifier} onBack={backToLogin} onSuccess={resetSuccess} />}
            {!recovering && choice === "personal" && <SigninForm initialIdentifier={identifier} onForgotPassword={openRecovery} />}
            {!recovering && choice === "club" && <ClubSigninForm initialIdentifier={identifier} onForgotPassword={openRecovery} />}
            {!recovering && choice === "educator" && <EducatorSignin initialEmail={identifier} onForgotPassword={openRecovery} />}
        </AuthLayout>
    );
}
