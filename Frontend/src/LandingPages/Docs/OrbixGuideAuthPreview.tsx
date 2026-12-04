import { useState } from "react";
import { Link } from "react-router-dom";
import {
    ArrowRight,
    Building2,
    CheckCircle2,
    Globe,
    GraduationCap,
    Lock,
    Mail,
    MapPin,
    ShieldCheck,
    Sparkles,
    UserCheck,
    Users,
} from "lucide-react";
import { NeoCheckbox } from "../../components/NeoCheckbox";
import { NeoSelect } from "../../components/NeoSelect";
import { AccountChoice } from "../Auth-Pages/AccountChoice";
import type { AccountChoiceValue } from "../Auth-Pages/authChoice";
import { EducatorPlatformLogo } from "../Auth-Pages/Educator/EducatorPlatformLogo";
import { ProfilePreview } from "../Auth-Pages/Educator/EducatorFields";
import { FormInput } from "../Auth-Pages/FormInput";
import OtpSegmentedInput from "../Auth-Pages/OtpSegmentedInput";
import { PasswordStrengthIndicator } from "../Auth-Pages/PasswordStrengthIndicator";
import { evaluatePassword } from "../Auth-Pages/passwordValidator";
import { UsernameRulesIndicator } from "../Auth-Pages/UsernameRulesIndicator";
import {
    educatorPlatforms,
    registrationPlatforms,
    type RegistrationPlatform,
} from "../../../../shared/educatorPlatforms";

type AuthMode = "signup" | "signin";

const CLUB_CATEGORY_OPTIONS = [
    { value: "cloud_devops", label: "Cloud Computing & DevOps" },
    { value: "coding", label: "Coding and Competitive Programming" },
    { value: "technology", label: "Technology & Software Development" },
    { value: "ai_ml", label: "AI / Machine Learning & Data Science" },
];

const CLUB_ROLE_OPTIONS = [
    { value: "President", label: "Role: President" },
    { value: "Vice President", label: "Role: Vice President" },
    { value: "Secretary", label: "Role: Secretary" },
    { value: "Faculty Coordinator", label: "Role: Faculty Coordinator" },
];

function PreviewOAuthRow() {
    return (
        <div className="space-y-3 pt-1">
            <div className="relative text-center">
                <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t-2 border-black/15" />
                </div>
                <span className="relative bg-white px-3 text-[11px] font-black uppercase tracking-wider text-neutral-600">
                    or continue with
                </span>
            </div>
            <div className="flex items-center justify-center gap-3">
                <span className="inline-flex h-10 items-center gap-2 rounded-full border-2 border-black bg-white px-4 text-xs font-black text-black shadow-[2px_2px_0px_#000]">
                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.66v3.05h3.87c2.26-2.09 3.675-5.17 3.675-9.15z" />
                        <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.87-3.05c-1.08.72-2.45 1.16-4.06 1.16-3.13 0-5.78-2.11-6.73-4.96H1.24v3.15C3.26 21.36 7.34 24 12 24z" />
                        <path fill="#FBBC05" d="M5.27 14.24c-.25-.72-.38-1.49-.38-2.24s.13-1.52.38-2.24V6.61H1.24C.45 8.18 0 9.99 0 12s.45 3.82 1.24 5.39l4.03-3.15z" />
                        <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.24 6.61l4.03 3.15c.95-2.85 3.6-4.96 6.73-4.96z" />
                    </svg>
                    Google OAuth
                </span>
                <span className="inline-flex h-10 items-center gap-2 rounded-full border-2 border-black bg-white px-4 text-xs font-black text-black shadow-[2px_2px_0px_#000]">
                    <svg className="h-4 w-4 shrink-0 fill-black" viewBox="0 0 24 24" aria-hidden="true">
                        <path fillRule="evenodd" clipRule="evenodd" d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
                    </svg>
                    GitHub OAuth
                </span>
            </div>
        </div>
    );
}

function PersonalAuthPreview({ mode }: { mode: AuthMode }) {
    const [firstName, setFirstName] = useState("Aarav");
    const [lastName, setLastName] = useState("Mehta");
    const [username, setUsername] = useState("aarav.builds");
    const [email, setEmail] = useState("aarav@nsut.ac.in");
    const [pass, setPass] = useState("Orbix#2026Dev");
    const [otpPreview, setOtpPreview] = useState("482910");
    const [terms, setTerms] = useState(true);
    const [privacy, setPrivacy] = useState(true);
    const [age18, setAge18] = useState(true);
    const [showOtpStep, setShowOtpStep] = useState(false);

    const strength = evaluatePassword(pass);

    if (mode === "signin") {
        return (
            <form onSubmit={(e) => e.preventDefault()} className="space-y-4 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000] sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black/10 pb-3">
                    <div>
                        <h4 className="text-base font-semibold text-black">Personal Account Sign In</h4>
                        <p className="text-xs font-semibold text-neutral-600">Sign in with username, email, or linked Google/GitHub OAuth.</p>
                    </div>
                    <span className="rounded-full border border-black bg-[#DDF8CB] px-2.5 py-0.5 text-[11px] font-black">
                        2FA Supported
                    </span>
                </div>

                <FormInput
                    name="preview-personal-signin-id"
                    label="Email address or username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Email address or username"
                />
                <FormInput
                    name="preview-personal-signin-pass"
                    label="Password"
                    isPassword
                    value={pass}
                    onChange={(e) => setPass(e.target.value)}
                    placeholder="Password"
                />

                <div className="rounded-2xl border-2 border-black bg-[#FAF6EE] p-3.5 text-xs font-semibold text-neutral-700">
                    <div className="flex items-center gap-2 font-black text-black">
                        <ShieldCheck className="size-4 text-emerald-700" aria-hidden="true" />
                        <span>Optional 2FA Verification Challenge</span>
                    </div>
                    <p className="mt-1">When 2FA is enabled in Settings, Orbix sends a 6-digit OTP to your verified inbox before redirecting to <code className="font-mono font-bold">/dashboard</code>.</p>
                </div>

                <Link
                    to="/auth/signin?tab=personal"
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-black bg-black text-sm font-black text-white shadow-[3px_3px_0px_#000] hover:bg-neutral-900"
                >
                    <span>Open Personal Sign In</span>
                    <ArrowRight size={16} aria-hidden="true" />
                </Link>

                <PreviewOAuthRow />
            </form>
        );
    }

    return (
        <form onSubmit={(e) => e.preventDefault()} className="space-y-4 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black/10 pb-3">
                <div>
                    <h4 className="text-base font-semibold text-black">Personal Account Registration</h4>
                    <p className="text-xs font-semibold text-neutral-600">All fields mirror the live Personal sign-up flow with AISHE campus linking.</p>
                </div>
                <button
                    type="button"
                    onClick={() => setShowOtpStep((prev) => !prev)}
                    className="rounded-xl border-2 border-black bg-[#FFE566] px-3 py-1.5 text-xs font-black text-black shadow-[2px_2px_0_#000] hover:bg-[#ffd91a] cursor-pointer"
                >
                    {showOtpStep ? "Back to Form Fields" : "Preview Email OTP Step"}
                </button>
            </div>

            {showOtpStep ? (
                <div className="space-y-4 rounded-2xl border-2 border-black bg-[#FAF6EE] p-4">
                    <div className="flex items-center gap-3">
                        <div className="flex size-10 items-center justify-center rounded-xl border-2 border-black bg-[#FFE566] shadow-[2px_2px_0_#000]">
                            <Mail className="size-5 text-black" aria-hidden="true" />
                        </div>
                        <div>
                            <p className="text-sm font-black text-black">Verify Your Email</p>
                            <p className="text-xs font-semibold text-neutral-600">6-digit code dispatched to <span className="font-mono text-black">{email}</span></p>
                        </div>
                    </div>
                    <OtpSegmentedInput value={otpPreview} onChange={setOtpPreview} />
                    <p className="text-center text-xs font-bold text-neutral-600">After verification, Orbix redirects you to link your 16 coding profiles.</p>
                </div>
            ) : (
                <>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <FormInput name="preview-first-name" label="First name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                        <FormInput name="preview-last-name" label="Last name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
                    </div>

                    <div>
                        <FormInput
                            name="preview-personal-username"
                            label="Username"
                            value={username}
                            onChange={(e) => setUsername(e.target.value.toLowerCase())}
                        />
                        <UsernameRulesIndicator username={username} hasInput={username.length > 0} isFocused />
                    </div>

                    <FormInput name="preview-personal-email" label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />

                    <div>
                        <FormInput
                            name="preview-personal-pass"
                            label="Password"
                            isPassword
                            value={pass}
                            onChange={(e) => setPass(e.target.value)}
                        />
                        <PasswordStrengthIndicator result={strength} hasInput={pass.length > 0} />
                    </div>

                    <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-wider text-black">College / University (Verified Directory)</span>
                            <span className="rounded border border-black bg-[#FFE566] px-2 py-0.5 text-[10px] font-black uppercase shadow-[1px_1px_0px_#000]">
                                Required
                            </span>
                        </div>
                        <div className="rounded-xl border-2 border-black bg-[#FAF6EE] p-3.5 shadow-[2px_2px_0_#000]">
                            <div className="flex items-center gap-2.5">
                                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-black bg-[#FFE566] shadow-[1px_1px_0px_#000]">
                                    <GraduationCap className="size-4 text-black" aria-hidden="true" />
                                </div>
                                <div className="min-w-0">
                                    <span className="block text-[10px] font-black uppercase tracking-wider text-neutral-600">
                                        Selected AISHE Institution · U-0118
                                    </span>
                                    <p className="truncate text-xs font-black text-black">Netaji Subhas University of Technology (NSUT), New Delhi</p>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-2.5 pt-1">
                        <NeoCheckbox checked={terms} onCheckedChange={setTerms} size="sm" label={<span className="text-xs font-semibold text-neutral-700">I accept the Terms &amp; Conditions.</span>} />
                        <NeoCheckbox checked={privacy} onCheckedChange={setPrivacy} size="sm" label={<span className="text-xs font-semibold text-neutral-700">I acknowledge and agree to the Privacy Policy.</span>} />
                        <NeoCheckbox checked={age18} onCheckedChange={setAge18} size="sm" label={<span className="text-xs font-semibold text-neutral-700">I confirm that I am at least <strong>18 years of age</strong>.</span>} />
                    </div>

                    <Link
                        to="/auth/signup?tab=personal"
                        className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-black bg-black text-sm font-black text-white shadow-[3px_3px_0px_#000] hover:bg-neutral-900"
                    >
                        <span>Verify Email &amp; Register</span>
                        <ArrowRight size={16} aria-hidden="true" />
                    </Link>

                    <PreviewOAuthRow />
                </>
            )}
        </form>
    );
}

function ClubAuthPreview({ mode }: { mode: AuthMode }) {
    const [clubName, setClubName] = useState("AWS SWG PSIT");
    const [category, setCategory] = useState("cloud_devops");
    const [repName, setRepName] = useState("Vineet Chandel");
    const [repRole, setRepRole] = useState("President");
    const [email, setEmail] = useState("awsswg@psit.ac.in");
    const [username, setUsername] = useState("aws_swg_psit");
    const [pass, setPass] = useState("AwsClub#2026!");
    const [step, setStep] = useState<"details" | "verification">("details");
    const [otp, setOtp] = useState("731905");

    const strength = evaluatePassword(pass);

    if (mode === "signin") {
        return (
            <form onSubmit={(e) => e.preventDefault()} className="space-y-4 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000] sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black/10 pb-3">
                    <div>
                        <h4 className="text-base font-semibold text-black">Club Portal Sign In</h4>
                        <p className="text-xs font-semibold text-neutral-600">Isolated partner authentication for campus clubs—works both during review and after approval.</p>
                    </div>
                    <span className="rounded-full border border-black bg-[#EAE0FF] px-2.5 py-0.5 text-[11px] font-black">
                        Status-Aware Routing
                    </span>
                </div>

                <FormInput
                    name="preview-club-signin-id"
                    label="Club username, slug, or registered email"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                />
                <FormInput
                    name="preview-club-signin-pass"
                    label="Club Account Password"
                    isPassword
                    value={pass}
                    onChange={(e) => setPass(e.target.value)}
                />

                <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="rounded-xl border-2 border-black bg-[#FFF8E1] p-3 text-xs">
                        <p className="font-black text-black">Pending Application</p>
                        <p className="mt-0.5 font-medium text-neutral-700">Routes directly to <code className="font-mono font-bold">/club/status</code> to track review stages.</p>
                    </div>
                    <div className="rounded-xl border-2 border-black bg-[#DDF8CB] p-3 text-xs">
                        <p className="font-black text-black">Approved Club</p>
                        <p className="mt-0.5 font-medium text-neutral-700">Unlocks <code className="font-mono font-bold">/club/dashboard</code>, events &amp; Certificate Studio.</p>
                    </div>
                </div>

                <Link
                    to="/auth/signin?tab=club"
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-black bg-black text-sm font-black text-white shadow-[3px_3px_0px_#000] hover:bg-neutral-900"
                >
                    <span>Open Club Portal Sign In</span>
                    <ArrowRight size={16} aria-hidden="true" />
                </Link>
            </form>
        );
    }

    return (
        <form onSubmit={(e) => e.preventDefault()} className="space-y-4 rounded-2xl border-2 border-black bg-[#FAF6EE] p-4 shadow-[3px_3px_0_#000] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-black bg-white p-3.5 shadow-[2px_2px_0_#000]">
                <div className="flex items-center gap-2 text-xs font-black">
                    <button
                        type="button"
                        onClick={() => setStep("details")}
                        className={`rounded-xl border border-black px-2.5 py-1 cursor-pointer ${step === "details" ? "bg-black text-[#a2ff86]" : "bg-[#FAF6EE] text-black"}`}
                    >
                        1. Application Details
                    </button>
                    <ArrowRight className="size-3.5 text-neutral-400" aria-hidden="true" />
                    <button
                        type="button"
                        onClick={() => setStep("verification")}
                        className={`rounded-xl border border-black px-2.5 py-1 cursor-pointer ${step === "verification" ? "bg-[#FFE566] text-black" : "bg-[#FAF6EE] text-black"}`}
                    >
                        2. Contact Verification
                    </button>
                </div>
                <span className="text-[11px] font-bold text-neutral-600">4-section institutional intake</span>
            </div>

            {step === "verification" ? (
                <div className="space-y-4 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000]">
                    <div className="flex items-center gap-2.5">
                        <div className="flex size-9 items-center justify-center rounded-xl border-2 border-black bg-[#FFE566]">
                            <Mail className="size-4 text-black" aria-hidden="true" />
                        </div>
                        <div>
                            <p className="text-xs font-black uppercase tracking-wider text-neutral-500">Mandatory Contact Verification</p>
                            <p className="text-sm font-black text-black">{email}</p>
                        </div>
                    </div>
                    <OtpSegmentedInput value={otp} onChange={setOtp} />
                    <div className="flex items-center gap-2 rounded-xl border-2 border-black bg-[#DDF8CB] p-3 text-xs font-bold text-black">
                        <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                        <span>Primary email &amp; phone verification locks anti-squatting ownership before Orbix review.</span>
                    </div>
                </div>
            ) : (
                <div className="space-y-3.5">
                    {/* 1. Club & Institution Information */}
                    <div className="space-y-3 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000]">
                        <div className="flex items-center gap-2 border-b-2 border-black/10 pb-2 text-xs font-black uppercase tracking-wider">
                            <Building2 className="size-4" aria-hidden="true" />
                            <span>1. Club &amp; Institution Information</span>
                        </div>
                        <FormInput name="preview-club-name" label="Club Name *" value={clubName} onChange={(e) => setClubName(e.target.value)} />
                        <div className="grid gap-2 sm:grid-cols-3">
                            <div className="rounded-xl border-2 border-black bg-[#FAF6EE] p-2.5">
                                <span className="flex items-center gap-1 text-[10px] font-black uppercase text-neutral-600"><MapPin className="size-3" aria-hidden="true" /> City</span>
                                <p className="text-xs font-black">Kanpur</p>
                            </div>
                            <div className="rounded-xl border-2 border-black bg-[#FAF6EE] p-2.5">
                                <span className="flex items-center gap-1 text-[10px] font-black uppercase text-neutral-600"><MapPin className="size-3" aria-hidden="true" /> State</span>
                                <p className="text-xs font-black">Uttar Pradesh</p>
                            </div>
                            <div className="rounded-xl border-2 border-black bg-[#FAF6EE] p-2.5">
                                <span className="flex items-center gap-1 text-[10px] font-black uppercase text-neutral-600"><Lock className="size-3" aria-hidden="true" /> Campus</span>
                                <p className="truncate text-xs font-black">PSIT Kanpur</p>
                            </div>
                        </div>
                        <NeoSelect label="Club Category" value={category} onChange={setCategory} options={CLUB_CATEGORY_OPTIONS} />
                    </div>

                    {/* 2. Representative Details & 3. References */}
                    <div className="grid gap-3.5 lg:grid-cols-2">
                        <div className="space-y-3 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000]">
                            <div className="flex items-center gap-2 border-b-2 border-black/10 pb-2 text-xs font-black uppercase tracking-wider">
                                <UserCheck className="size-4" aria-hidden="true" />
                                <span>2. Representative Details</span>
                            </div>
                            <FormInput name="preview-rep-name" label="Representative Full Name *" value={repName} onChange={(e) => setRepName(e.target.value)} />
                            <NeoSelect label="Position / Role in Club *" value={repRole} onChange={setRepRole} options={CLUB_ROLE_OPTIONS} />
                        </div>

                        <div className="space-y-3 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000]">
                            <div className="flex items-center gap-2 border-b-2 border-black/10 pb-2 text-xs font-black uppercase tracking-wider">
                                <Globe className="size-4" aria-hidden="true" />
                                <span>3. Verification References</span>
                            </div>
                            <FormInput name="preview-college-url" label="College Website" readOnly value="https://psit.ac.in" />
                            <FormInput name="preview-club-url" label="Club Portal / Social URL" readOnly value="https://awsswg.psit.ac.in" />
                        </div>
                    </div>

                    {/* 4. Account Credentials */}
                    <div className="space-y-3 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000]">
                        <div className="flex items-center gap-2 border-b-2 border-black/10 pb-2 text-xs font-black uppercase tracking-wider">
                            <Lock className="size-4" aria-hidden="true" />
                            <span>4. Account Credentials</span>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <FormInput name="preview-club-email" label="Primary Account Email *" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                            <div>
                                <FormInput name="preview-club-username" label="Club Username *" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} />
                                <p className="mt-1 text-[10px] font-semibold text-neutral-500">
                                    Public URL: <span className="font-mono font-bold text-black">/clubs/{username || "club-handle"}</span>
                                </p>
                            </div>
                        </div>
                        <FormInput name="preview-club-pass" label="Club Account Password" isPassword value={pass} onChange={(e) => setPass(e.target.value)} />
                        <PasswordStrengthIndicator result={strength} hasInput={pass.length > 0} />
                    </div>
                </div>
            )}

            <Link
                to="/auth/signup?tab=club"
                className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-black bg-black text-sm font-black text-white shadow-[3px_3px_0px_#000] hover:bg-neutral-900"
            >
                <ShieldCheck className="size-4 text-[#a2ff86]" aria-hidden="true" />
                <span>Start Club Verification Application</span>
                <ArrowRight size={16} aria-hidden="true" />
            </Link>
        </form>
    );
}

function CreatorAuthPreview({ mode }: { mode: AuthMode }) {
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [platform, setPlatform] = useState<RegistrationPlatform>("youtube");
    const [email, setEmail] = useState("mira@orbitalcs.dev");
    const [username, setUsername] = useState("mira-learns");
    const [pass, setPass] = useState("Creator#2026CS");
    const [otp, setOtp] = useState("904218");

    if (mode === "signin") {
        return (
            <form onSubmit={(e) => e.preventDefault()} className="space-y-4 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000] sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black/10 pb-3">
                    <div>
                        <h4 className="text-base font-semibold text-black">Creator Account Sign In</h4>
                        <p className="text-xs font-semibold text-neutral-600">Sign in to manage Notes, Subject Folders, connected channels, and audience analytics.</p>
                    </div>
                    <span className="rounded-full border border-black bg-[#FFE4DF] px-2.5 py-0.5 text-[11px] font-black">
                        Educator Studio
                    </span>
                </div>

                <FormInput name="preview-creator-signin-id" label="Creator email or username" value={username} onChange={(e) => setUsername(e.target.value)} />
                <FormInput name="preview-creator-signin-pass" label="Password" isPassword value={pass} onChange={(e) => setPass(e.target.value)} />

                <Link
                    to="/auth/signin?tab=educator"
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-black bg-black text-sm font-black text-white shadow-[3px_3px_0px_#000] hover:bg-neutral-900"
                >
                    <span>Open Creator Sign In</span>
                    <ArrowRight size={16} aria-hidden="true" />
                </Link>
            </form>
        );
    }

    const selectedMeta = educatorPlatforms[platform];

    return (
        <form onSubmit={(e) => e.preventDefault()} className="space-y-4 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-black/10 pb-3">
                <ol className="flex flex-wrap gap-2 text-xs font-black" aria-label="Creator registration steps">
                    {([
                        [1, "1. Account details"],
                        [2, "2. Email"],
                        [3, "3. Primary platform"],
                    ] as const).map(([idx, label]) => (
                        <li key={idx}>
                            <button
                                type="button"
                                onClick={() => setStep(idx)}
                                className={`rounded-full border-2 border-black px-3 py-1 cursor-pointer ${step === idx ? "bg-black text-white" : step > idx ? "bg-[#a2ff86] text-black" : "bg-[#FAF6EE] text-black"}`}
                            >
                                {label}
                            </button>
                        </li>
                    ))}
                </ol>
            </div>

            {step === 1 && (
                <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <FormInput name="preview-creator-fn" label="First name" readOnly value="Mira" />
                        <FormInput name="preview-creator-ln" label="Last name" readOnly value="Rao" />
                    </div>
                    <FormInput name="preview-creator-email" label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                    <FormInput name="preview-creator-handle" label="Creator username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} />
                    <UsernameRulesIndicator username={username} hasInput />
                    <FormInput name="preview-creator-pass" label="Password" isPassword value={pass} onChange={(e) => setPass(e.target.value)} />
                    <PasswordStrengthIndicator result={evaluatePassword(pass)} hasInput />
                </div>
            )}

            {step === 2 && (
                <div className="space-y-3 rounded-2xl border-2 border-black bg-[#FAF6EE] p-4">
                    <h4 className="text-base font-semibold text-black">Verify your email</h4>
                    <p className="text-xs font-semibold text-neutral-700">Enter the 6-digit code dispatched to <strong className="text-black">{email}</strong>.</p>
                    <OtpSegmentedInput value={otp} onChange={setOtp} />
                </div>
            )}

            {step === 3 && (
                <div className="space-y-3">
                    <NeoSelect
                        label="Primary platform"
                        value={platform}
                        onChange={(val) => setPlatform(val as RegistrationPlatform)}
                        options={registrationPlatforms.map((value) => ({
                            value,
                            label: educatorPlatforms[value].label,
                            icon: <EducatorPlatformLogo platform={value} className="size-4" />,
                        }))}
                    />
                    <ProfilePreview
                        verified
                        compact
                        profile={{
                            name: "Mira Rao · CS & Algorithms",
                            handle: "@mira-learns",
                            url: `https://${platform}.com/@mira-learns`,
                            avatar: null,
                            count: 42800,
                            countStatus: "available",
                            metric: platform === "youtube" ? "subscribers" : "followers",
                            description: `Verified via ${"proofField" in selectedMeta ? selectedMeta.proofField : "Page authorization"} with Orbix challenge token.`,
                        }}
                    />
                </div>
            )}

            <Link
                to="/auth/signup?tab=educator"
                className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-black bg-black text-sm font-black text-white shadow-[3px_3px_0px_#000] hover:bg-neutral-900"
            >
                <span>Open Creator Registration</span>
                <ArrowRight size={16} aria-hidden="true" />
            </Link>
        </form>
    );
}

export function GuideAccountPreview() {
    const [choice, setChoice] = useState<AccountChoiceValue>("personal");
    const [mode, setMode] = useState<AuthMode>("signup");

    return (
        <figure className="min-w-0 rounded-2xl border-2 border-black bg-[#F5F1E9] p-3.5 shadow-[4px_4px_0_#000] sm:rounded-3xl sm:p-5">
            <figcaption className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-xl border-2 border-black bg-[#FFE566] shadow-[2px_2px_0_#000]">
                        <Sparkles className="size-4 text-black" aria-hidden="true" />
                    </span>
                    <div>
                        <span className="block text-sm font-black text-black">Try the live account selector &amp; forms</span>
                        <span className="block text-xs font-semibold text-neutral-600">Interactive website components pre-filled with sample data</span>
                    </div>
                </div>

                {/* Accessible Register vs Login Mode Switcher */}
                <div role="tablist" aria-label="Authentication mode" className="inline-flex rounded-xl border-2 border-black bg-white p-1 shadow-[2px_2px_0_#000]">
                    {([
                        { id: "signup", label: "Sign Up (Register)" },
                        { id: "signin", label: "Sign In (Login)" },
                    ] as const).map((tab) => {
                        const selected = mode === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                onClick={() => setMode(tab.id)}
                                className={`rounded-lg px-3 py-1.5 text-xs font-black transition-all cursor-pointer ${
                                    selected ? "bg-black text-[#a2ff86]" : "text-neutral-700 hover:bg-[#FAF6EE] hover:text-black"
                                }`}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                </div>
            </figcaption>

            <div className="space-y-4 rounded-2xl border-2 border-black/15 bg-white p-3.5 sm:p-5">
                <AccountChoice value={choice} onSelect={setChoice} />

                {choice === "personal" && <PersonalAuthPreview mode={mode} />}
                {choice === "club" && <ClubAuthPreview mode={mode} />}
                {choice === "educator" && <CreatorAuthPreview mode={mode} />}

                {choice === "partner" && (
                    <div className="grid gap-4 rounded-2xl border-2 border-black bg-[#FAF6EE] p-4 sm:grid-cols-2">
                        <div className="flex flex-col justify-between space-y-3 rounded-xl border-2 border-black bg-white p-4 shadow-[2px_2px_0_#000]">
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2 text-sm font-black text-black">
                                    <Users className="size-4" aria-hidden="true" />
                                    <span>Community (Club Portal)</span>
                                </div>
                                <p className="text-xs font-medium leading-relaxed text-neutral-700">
                                    <strong>Register:</strong> AISHE college, club name &amp; category, representative role, optional institutional URLs, club username, and email OTP verification.
                                </p>
                                <p className="text-xs font-medium leading-relaxed text-neutral-700">
                                    <strong>Sign In:</strong> Club username, slug, or registered email + password.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setChoice("club")}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 border-black bg-[#EAE0FF] px-3 py-2 text-xs font-black text-black shadow-[2px_2px_0_#000] hover:bg-[#decfff] cursor-pointer"
                            >
                                <span>Preview Community Form</span>
                                <ArrowRight size={14} aria-hidden="true" />
                            </button>
                        </div>

                        <div className="flex flex-col justify-between space-y-3 rounded-xl border-2 border-black bg-white p-4 shadow-[2px_2px_0_#000]">
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2 text-sm font-black text-black">
                                    <GraduationCap className="size-4" aria-hidden="true" />
                                    <span>Creator (Educator Studio)</span>
                                </div>
                                <p className="text-xs font-medium leading-relaxed text-neutral-700">
                                    <strong>Register:</strong> Name, email, Creator username, password, 6-digit email OTP, and primary platform ownership proof (YouTube, Instagram, Facebook Page, or Twitch).
                                </p>
                                <p className="text-xs font-medium leading-relaxed text-neutral-700">
                                    <strong>Sign In:</strong> Creator email or username + password (+ email code if challenged).
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setChoice("educator")}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 border-black bg-[#FFE4DF] px-3 py-2 text-xs font-black text-black shadow-[2px_2px_0_#000] hover:bg-[#ffd4cc] cursor-pointer"
                            >
                                <span>Preview Creator Form</span>
                                <ArrowRight size={14} aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </figure>
    );
}
