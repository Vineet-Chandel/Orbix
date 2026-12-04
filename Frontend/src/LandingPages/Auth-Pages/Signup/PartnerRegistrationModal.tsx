import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, BadgeCheck, ChevronDown, FileText, GraduationCap, Link2, Lock, MailCheck, PhoneCall, Search, ShieldCheck, X } from "lucide-react";
import type { PartnerRegistrationType } from "../authChoice";

const introductions = {
    club: {
        title: "Before you register your club",
        artwork: "/assets/auth/community.svg",
        backdrop: "bg-[#1E1238]/75",
        background: "bg-gradient-to-b from-[#F8F2FF] to-[#EEE7FF]",
        header: "bg-gradient-to-br from-[#E1D3FF] to-[#F9F5FF]",
        accent: "bg-[#E1D3FF]",
        hover: "hover:bg-[#F0E6FF]",
        Icon: ShieldCheck,
        intro: "Orbix reviews applications from college clubs and student communities. Club features are available once your application is approved.",
        action: "Continue to club registration",
        steps: [
            { title: "Submit your application", detail: "Enter your club and college details, then tell us who represents the club.", Icon: FileText },
            { title: "Orbix reviews the application", detail: "The Orbix team checks that the information is complete and that the college and club can be identified.", Icon: Search },
            { title: "The college may confirm your details", detail: "Orbix may contact the institution to confirm the club’s affiliation and your authority to represent it.", Icon: PhoneCall },
            { title: "Check the verification decision", detail: "Sign in to check whether your application was approved, placed on hold, or rejected.", Icon: BadgeCheck },
            { title: "Access the Club Portal", detail: "Once approved, you can access the verified club dashboard and its features.", Icon: Lock },
        ],
    },
    educator: {
        title: "Before you register as an educator",
        artwork: "/assets/auth/youtube.svg",
        backdrop: "bg-[#351923]/75",
        background: "bg-gradient-to-b from-[#FFF8F3] to-[#FFE6EB]",
        header: "bg-gradient-to-br from-[#FFDCE5] to-[#FFF7F2]",
        accent: "bg-[#FFDCE5]",
        hover: "hover:bg-[#FFEEF1]",
        Icon: GraduationCap,
        intro: "Verify your email and prove you manage one primary platform account before creating your educator account.",
        action: "Continue to educator registration",
        steps: [
            { title: "Enter your account details", detail: "Tell us your creator name and how to reach you.", Icon: FileText },
            { title: "Verify your email", detail: "Enter the six-digit code Orbix sends to your email address.", Icon: MailCheck },
            { title: "Choose a primary platform", detail: "Use YouTube, an eligible Instagram professional account, a Facebook Page you manage, or a public X profile.", Icon: Link2 },
            { title: "Prove ownership and register", detail: "Place an Orbix code in your YouTube description, Instagram bio, or X bio. For Facebook, authorize access and select a Page you manage. Then create your account.", Icon: BadgeCheck },
        ],
    },
} as const;

interface PartnerRegistrationModalProps {
    kind: PartnerRegistrationType;
    onContinue: () => void;
    onCancel: () => void;
}

export function PartnerRegistrationModal({ kind, onContinue, onCancel }: PartnerRegistrationModalProps) {
    const theme = introductions[kind];
    const headingId = useId();
    const introId = useId();
    const panel = useRef<HTMLDivElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const cancel = useRef(onCancel);

    useEffect(() => { cancel.current = onCancel; }, [onCancel]);
    useEffect(() => {
        const previousFocus = document.activeElement;
        const root = document.getElementById("root");
        const wasInert = root?.inert;
        const previousOverflow = document.body.style.overflow;
        if (root) root.inert = true;
        document.body.style.overflow = "hidden";
        heading.current?.focus({ preventScroll: true });

        function onKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                event.preventDefault();
                cancel.current();
            }
            if (event.key !== "Tab") return;
            const controls = panel.current?.querySelectorAll<HTMLElement>("button, summary");
            if (!controls?.length) return;
            const first = controls[0];
            const last = controls[controls.length - 1];
            const active = document.activeElement;
            if (active === heading.current || !panel.current?.contains(active) || active === (event.shiftKey ? first : last)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            }
        }
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            document.body.style.overflow = previousOverflow;
            if (root) root.inert = Boolean(wasInert);
            if (previousFocus instanceof HTMLElement && previousFocus !== document.body && previousFocus.isConnected) {
                previousFocus.focus();
            } else {
                document.querySelector<HTMLButtonElement>(`[aria-label="Partner type"] button[data-partner-type="${kind}"]`)?.focus();
            }
        };
    }, [kind]);

    if (typeof document === "undefined") return null;
    return createPortal(
        <div className={`fixed inset-0 z-[100] grid place-items-center p-3 backdrop-blur-sm sm:p-6 ${theme.backdrop}`}
            onClick={event => { if (event.target === event.currentTarget) onCancel(); }}>
            <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={headingId} aria-describedby={introId}
                className={`flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border-[3px] border-black text-neutral-900 shadow-[7px_7px_0_#000] ${theme.background}`}>
                <header className={`relative isolate flex shrink-0 items-start justify-between gap-3 overflow-hidden border-b-2 border-black p-4 sm:p-6 ${theme.header}`}>
                    <img src={theme.artwork} alt="" className="pointer-events-none absolute -bottom-9 right-4 -z-10 size-36 -rotate-12 opacity-30 sm:right-10 sm:size-44" />
                    <div className="flex min-w-0 items-center gap-3">
                        <span className={`grid size-10 shrink-0 place-items-center rounded-xl border-2 border-black shadow-[2px_2px_0_#000] ${theme.accent}`}>
                            <theme.Icon size={22} aria-hidden="true" />
                        </span>
                        <h2 ref={heading} tabIndex={-1} id={headingId} className="text-xl font-semibold leading-tight tracking-tight outline-none sm:text-2xl">
                            {theme.title}
                        </h2>
                    </div>
                    <button type="button" onClick={onCancel} aria-label="Close dialog"
                        className="grid size-10 shrink-0 place-items-center rounded-full border-2 border-black bg-white shadow-[2px_2px_0_#000] hover:bg-neutral-100 focus-visible:outline focus-visible:outline-offset-2">
                        <X size={18} aria-hidden="true" />
                    </button>
                </header>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-6">
                    <p id={introId} className="rounded-xl border-2 border-black bg-white/80 p-3 text-sm font-medium leading-relaxed">{theme.intro}</p>
                    <ol className="space-y-2">
                        {theme.steps.map(({ title, detail, Icon }, index) => (
                            <li key={title}>
                                <details className="group rounded-xl border-2 border-black bg-white shadow-[2px_2px_0_#000]" open={index === 0 ? true : undefined}>
                                    <summary className={`flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-black focus-visible:outline focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden ${theme.hover}`}>
                                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                                        <span className="flex-1">{title}</span>
                                        <ChevronDown className="size-4 shrink-0 motion-safe:transition-transform group-open:rotate-180" aria-hidden="true" />
                                    </summary>
                                    <p className="px-3 pb-3 pl-9 text-sm leading-relaxed text-neutral-700">{detail}</p>
                                </details>
                            </li>
                        ))}
                    </ol>
                </div>

                <footer className="flex shrink-0 flex-col gap-2 border-t-2 border-black bg-white/80 p-4 sm:flex-row sm:justify-end sm:p-5">
                    <button type="button" onClick={onCancel} className={`min-h-11 rounded-full border-2 border-black bg-white px-5 py-2 text-sm font-bold shadow-[2px_2px_0_#000] focus-visible:outline focus-visible:outline-offset-2 ${theme.hover}`}>
                        Cancel
                    </button>
                    <button type="button" onClick={onContinue}
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border-2 border-black bg-black px-5 py-2 text-sm font-black text-white shadow-[3px_3px_0_#000] hover:shadow-[5px_5px_0_#000] focus-visible:outline focus-visible:outline-offset-2 motion-safe:transition-shadow">
                        {theme.action}<ArrowRight size={16} aria-hidden="true" />
                    </button>
                </footer>
            </div>
        </div>,
        document.body
    );
}
