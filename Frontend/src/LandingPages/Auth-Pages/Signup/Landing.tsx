import { AccountChoice } from "../AccountChoice";
import { authParams, getPartnerRegistrationIntro } from "../authChoice";
import { AuthLayout } from "../AuthLayout";
import { useAuthChoice } from "../useAuthChoice";
import { EducatorSignup } from "../Educator/EducatorAuthForms";
import SignupForm from "./Form";
import ClubSignupForm from "./ClubSignupForm";
import { PartnerRegistrationModal } from "./PartnerRegistrationModal";

export default function SignUpPage() {
    const { params, choice, acceptedRegistration, select } = useAuthChoice();
    const introduction = getPartnerRegistrationIntro(choice, acceptedRegistration);
    const titles = { personal: "Create an account", partner: "Choose a Partner account", club: "Register your club", educator: "Create an educator account" };
    const subtitles = {
        personal: "Simplify your workflow and boost your productivity with Orbix. Get started for free.",
        partner: "Choose the account that fits how you work with your community.",
        club: "Apply for verification for your college club or student community.",
        educator: "Set up your creator identity and connect the platform where you teach.",
    };
    return <>
        <AuthLayout title={titles[choice]} subtitle={subtitles[choice]} mode="signup"
            switchText={choice === "club" ? "Already registered your club?" : "Already have an account?"}
            switchLinkText="Log in" switchLinkHref={`/auth/signin?${authParams(params, choice)}`}
            showSocialAuth={choice === "personal"} wide={choice === "club" && !introduction}>
            <AccountChoice value={choice} onSelect={next => select(next)} />
            {choice === "personal" && <SignupForm />}
            {choice === "club" && !introduction && <ClubSignupForm onSwitchToPersonal={() => select("personal")} />}
            {choice === "educator" && !introduction && <EducatorSignup />}
        </AuthLayout>
        {introduction && <PartnerRegistrationModal key={introduction} kind={introduction}
            onContinue={() => select(introduction, { replace: true, acceptedRegistration: introduction })}
            onCancel={() => select("partner", { replace: true })} />}
    </>;
}
