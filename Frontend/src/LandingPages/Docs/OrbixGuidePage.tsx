import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import {
    ArrowRight,
    ArrowUp,
    ArrowUpRight,
    Award,
    BookOpen,
    Brain,
    Calendar,
    CheckCircle2,
    ChevronDown,
    Compass,
    CreditCard,
    FileText,
    GraduationCap,
    Layers,
    ShieldCheck,
    Sparkles,
    Store,
    Trophy,
    User,
    Users,
} from "lucide-react";
import { OrbixLogo } from "../../components/OrbixLogo";
import type { AccountChoiceValue } from "../Auth-Pages/authChoice";
import {
    guideChapters,
    platformMetrics,
    type GuideChapter,
    type GuideLinkIcon,
    type GuideTopic,
} from "./orbixGuideContent";
import {
    GuideAccountLinks,
    GuideAccountPreview,
    GuideEcosystemTopology,
    OrbixGuideTopicPreview,
} from "./OrbixGuidePreviews";

const CHAPTER_THEMES: Record<string, { tint: string; iconBg: string; icon: ReactNode }> = {
    personal: {
        tint: "bg-[#DDF8CB]",
        iconBg: "bg-[#B8F291]",
        icon: <User className="h-5 w-5" aria-hidden="true" />,
    },
    community: {
        tint: "bg-[#EAE0FF]",
        iconBg: "bg-[#D8C5FF]",
        icon: <Users className="h-5 w-5" aria-hidden="true" />,
    },
    creator: {
        tint: "bg-[#FFE4DF]",
        iconBg: "bg-[#FFC7BD]",
        icon: <GraduationCap className="h-5 w-5" aria-hidden="true" />,
    },
    marketplace: {
        tint: "bg-[#FFF0B8]",
        iconBg: "bg-[#FFE280]",
        icon: <Store className="h-5 w-5" aria-hidden="true" />,
    },
    trust: {
        tint: "bg-[#E0F2FE]",
        iconBg: "bg-[#BAE6FD]",
        icon: <ShieldCheck className="h-5 w-5" aria-hidden="true" />,
    },
};

const accountChoice: Partial<Record<GuideChapter["id"], Exclude<AccountChoiceValue, "partner">>> = {
    personal: "personal",
    community: "club",
    creator: "educator",
};

const linkIcons: Record<GuideLinkIcon, ReactNode> = {
    layers: <Layers className="h-3.5 w-3.5" aria-hidden="true" />,
    card: <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />,
    shield: <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />,
    trophy: <Trophy className="h-3.5 w-3.5" aria-hidden="true" />,
    calendar: <Calendar className="h-3.5 w-3.5" aria-hidden="true" />,
    book: <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />,
    compass: <Compass className="h-3.5 w-3.5" aria-hidden="true" />,
    store: <Store className="h-3.5 w-3.5" aria-hidden="true" />,
    award: <Award className="h-3.5 w-3.5" aria-hidden="true" />,
    users: <Users className="h-3.5 w-3.5" aria-hidden="true" />,
    file: <FileText className="h-3.5 w-3.5" aria-hidden="true" />,
    sparkles: <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />,
    check: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />,
    brain: <Brain className="h-3.5 w-3.5" aria-hidden="true" />,
};

const headerButtonClass =
    "inline-flex items-center gap-1.5 whitespace-nowrap min-h-[38px] rounded-xl border-2 border-black bg-white px-3 py-2 text-xs font-black text-black shadow-[2px_2px_0px_#000] transition-colors hover:bg-[#FAF6EE] active:translate-x-[1px] active:translate-y-[1px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

const primaryCtaClass =
    "inline-flex items-center gap-1.5 whitespace-nowrap min-h-[38px] rounded-xl border-2 border-black bg-[#B8F291] px-3.5 py-2 text-xs font-black text-black shadow-[2px_2px_0px_#000] transition-colors hover:bg-[#a6ea79] active:translate-x-[1px] active:translate-y-[1px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

const accountTrackCards: readonly {
    href: string;
    title: string;
    subtitle: string;
    badge: string;
    bg: string;
    icon: ReactNode;
}[] = [
    {
        href: "#personal",
        title: "Personal Account",
        subtitle: "16 coding platforms, 3D Digital Card, projects showcase, résumé intelligence & live leaderboards.",
        badge: "Developers & Students",
        bg: "bg-[#DDF8CB]",
        icon: <User className="h-4 w-4 text-black" aria-hidden="true" />,
    },
    {
        href: "#community",
        title: "Community Account",
        subtitle: "Verified college clubs hosting Campus or Pan-India events, QR gate passes & Club Credibility.",
        badge: "Partner · Campus Clubs",
        bg: "bg-[#EAE0FF]",
        icon: <Users className="h-4 w-4 text-black" aria-hidden="true" />,
    },
    {
        href: "#creator",
        title: "Creator Account",
        subtitle: "Verified educators publishing reviewed PDF/DOCX notes, subject folders & channel analytics.",
        badge: "Partner · Educators",
        bg: "bg-[#FFE4DF]",
        icon: <GraduationCap className="h-4 w-4 text-black" aria-hidden="true" />,
    },
];

const navChapters = [
    {
        id: "welcome",
        title: "Get started",
        topics: [
            { id: "platform-topology", title: "How workspaces connect" },
            { id: "choose-account", title: "Choose your account" },
        ],
    },
    ...guideChapters,
];

const trackedIds = navChapters.flatMap((c) => [c.id, ...c.topics.map((t) => t.id)]);
const chapterById = new Map<string, string>(
    navChapters.flatMap((c) => [[c.id, c.id], ...c.topics.map((t) => [t.id, c.id] as const)])
);

function useGuideSection() {
    const [active, setActive] = useState("welcome");

    useEffect(() => {
        const readHash = () => {
            const id = window.location.hash.slice(1);
            if (trackedIds.includes(id)) setActive(id);
        };
        readHash();

        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((e) => e.isIntersecting)
                    .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
                if (visible) setActive(visible.target.id);
            },
            { rootMargin: "-90px 0px -65% 0px", threshold: 0 }
        );

        for (const id of trackedIds) {
            const el = document.getElementById(id);
            if (el) observer.observe(el);
        }

        window.addEventListener("hashchange", readHash);
        return () => {
            observer.disconnect();
            window.removeEventListener("hashchange", readHash);
        };
    }, []);

    return active;
}

function GuideHeader() {
    return (
        <header className="sticky top-0 z-30 border-b-2 border-black bg-[#FAF6EE]/95 backdrop-blur-sm">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
                <div className="flex items-center gap-3">
                    <Link
                        to="/"
                        className="inline-flex items-center gap-2.5 rounded-xl border-2 border-black bg-white px-3 py-1.5 font-black text-black shadow-[2px_2px_0px_#000] transition-all hover:bg-[#DDF8CB]"
                    >
                        <OrbixLogo size="sm" />
                        <span>Orbix</span>
                    </Link>
                    <span className="hidden rounded-full border-2 border-black bg-[#FFF0B8] px-3 py-1 text-[11px] font-black uppercase tracking-wider text-black sm:inline-flex">
                        Platform Guide & Live Showcase
                    </span>
                </div>

                <div className="flex items-center gap-2">
                    <Link to="/profile/u/Vineet-Chandel" className={`${headerButtonClass} hidden sm:inline-flex`}>
                        <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Demo Profile</span>
                    </Link>
                    <Link to="/docs" className={headerButtonClass}>
                        <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="sm:hidden">Docs</span>
                        <span className="hidden sm:inline">Docs Explorer</span>
                    </Link>
                    <Link to="/auth/signup" className={primaryCtaClass}>
                        <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Get Started</span>
                    </Link>
                </div>
            </div>
        </header>
    );
}

function GuideHero() {
    return (
        <section
            id="welcome"
            tabIndex={-1}
            className="scroll-mt-24 overflow-hidden rounded-[30px] border-2 border-black bg-[#141715] p-6 text-white shadow-[7px_7px_0px_#000] focus:outline-none sm:p-10"
        >
            <div
                aria-hidden="true"
                className="pointer-events-none relative"
            />
            <div className="relative flex flex-col gap-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex items-center gap-2 rounded-full border-2 border-[#B8F291] bg-[#1E2420] px-3.5 py-1 text-xs font-black text-[#B8F291]">
                        <OrbixLogo size="xs" color="#B8F291" />
                        <span>About Orbix · Complete Platform Manual</span>
                    </div>
                    <span className="rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-white/90">
                        4 Account Workspaces · Verified Trust Layer
                    </span>
                </div>

                <div className="max-w-3xl space-y-4">
                    <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-6xl">
                        Welcome to Orbix
                    </h1>
                    <p className="text-base font-medium leading-7 text-neutral-200 sm:text-lg">
                        Orbix, also known as The Orbix World, unifies verified developer portfolios, flagship engineering projects, 7-dimension résumé intelligence, AISHE college & club event workspaces, educator note stores, and cryptographic certificates in one platform.
                    </p>
                    <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-neutral-300 sm:text-base">
                        <span>Our aim is to make skills, work, and participation verifiable and easy to discover. The official website is</span>
                        <Link
                            to="/"
                            className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#B8F291] bg-[#B8F291] px-3 py-0.5 text-xs font-black text-black shadow-[2px_2px_0px_#000] transition-all hover:bg-white"
                        >
                            <span>theorbix.world</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                    </p>
                </div>

                <div className="flex flex-wrap gap-3">
                    <a href="#choose-account" className={primaryCtaClass}>
                        <span>Try Account Forms & Flows</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                    <a href="#platform-topology" className={headerButtonClass}>
                        <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Inspect System Topology</span>
                    </a>
                    <Link to="/profile/u/Vineet-Chandel" className={headerButtonClass}>
                        <User className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>View @Vineet-Chandel Demo</span>
                    </Link>
                </div>

                {/* Live Telemetry Metrics Grid */}
                <div className="grid grid-cols-2 gap-3 pt-2 lg:grid-cols-4">
                    {platformMetrics.map((metric) => (
                        <div
                            key={metric.label}
                            className="rounded-2xl border-2 border-white/20 bg-white/[0.06] p-3.5 backdrop-blur-xs"
                        >
                            <p className="text-[11px] font-black uppercase tracking-wider text-[#B8F291]">
                                {metric.label}
                            </p>
                            <p className="mt-1 text-2xl font-black tracking-tight text-white">
                                {metric.value}
                            </p>
                            <p className="mt-1 text-xs font-medium leading-snug text-neutral-300">
                                {metric.note}
                            </p>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}

function GuideNav({ active }: { active: string }) {
    const activeChapter = chapterById.get(active) || "welcome";
    const [mobileOpen, setMobileOpen] = useState(false);

    return (
        <aside className="lg:sticky lg:top-20 lg:self-start">
            <nav
                aria-label="Orbix guide contents"
                style={{ scrollTargetGroup: "auto" } as CSSProperties}
                className="rounded-2xl border-2 border-black bg-white p-3.5 sm:p-4 shadow-[4px_4px_0px_#000] lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto"
            >
                <div className="flex items-center justify-between gap-2 lg:mb-3 lg:border-b-2 lg:border-black/10 lg:pb-3">
                    <div className="flex items-center gap-2">
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border-2 border-black bg-[#DDF8CB]">
                            <BookOpen className="h-3.5 w-3.5 text-black" aria-hidden="true" />
                        </span>
                        <span className="text-sm font-black tracking-tight text-black">In this guide</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="rounded-full border border-black bg-[#FAF6EE] px-2 py-0.5 text-[10px] font-black text-black">
                            {navChapters.length} Parts
                        </span>
                        <button
                            type="button"
                            onClick={() => setMobileOpen((prev) => !prev)}
                            aria-expanded={mobileOpen}
                            className="lg:hidden inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-xl border-2 border-black bg-[#FAF6EE] text-xs font-black text-black cursor-pointer"
                        >
                            <span>{mobileOpen ? "Hide" : "Contents"}</span>
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${mobileOpen ? "rotate-180" : ""}`} />
                        </button>
                    </div>
                </div>

                <ul className={`${mobileOpen ? "mt-3 border-t-2 border-black/10 pt-3 block" : "hidden"} lg:block space-y-3 text-[13px]`}>
                    {navChapters.map((chapter) => {
                        const chapterActive = activeChapter === chapter.id;
                        return (
                            <li key={chapter.id}>
                                <a
                                    href={`#${chapter.id}`}
                                    aria-current={active === chapter.id ? "location" : undefined}
                                    className={`flex items-center justify-between rounded-xl border px-3 py-2 font-black transition-all ${
                                        chapterActive
                                            ? "border-black bg-[#DDF8CB] text-black shadow-[2px_2px_0px_#000]"
                                            : "border-transparent text-black hover:border-black/20 hover:bg-[#FAF6EE]"
                                    }`}
                                >
                                    <span>{chapter.title}</span>
                                </a>
                                <ul className="mt-1.5 space-y-0.5 border-l-2 border-black/15 pl-3 ml-2">
                                    {chapter.topics.map((topic) => {
                                        const topicActive = active === topic.id;
                                        return (
                                            <li key={topic.id}>
                                                <a
                                                    href={`#${topic.id}`}
                                                    aria-current={topicActive ? "location" : undefined}
                                                    className={`block rounded-lg px-2.5 py-1.5 text-xs leading-snug transition-colors ${
                                                        topicActive
                                                            ? "bg-black font-black text-white"
                                                            : "font-semibold text-neutral-600 hover:bg-[#FAF6EE] hover:text-black"
                                                    }`}
                                                >
                                                    {topic.title}
                                                </a>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </li>
                        );
                    })}
                </ul>
            </nav>
        </aside>
    );
}

function TopicPoints({ topic }: { topic: GuideTopic }) {
    if (!topic.points || topic.points.length === 0) return null;

    if (topic.steps) {
        return (
            <ol className="mt-5 grid gap-3 sm:grid-cols-2">
                {topic.points.map((point, index) => (
                    <li
                        key={point.title}
                        className="rounded-2xl border-2 border-black bg-[#FAF6EE] p-4"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl border-2 border-black bg-[#DDF8CB] text-xs font-black text-black">
                                0{index + 1}
                            </span>
                            {point.tag ? (
                                <span className="rounded-full border border-black bg-white px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-black">
                                    {point.tag}
                                </span>
                            ) : null}
                        </div>
                        <p className="mt-3 text-sm font-black text-black">{point.title}</p>
                        <p className="mt-1 text-xs font-medium leading-6 text-neutral-700 sm:text-sm">
                            {point.detail}
                        </p>
                    </li>
                ))}
            </ol>
        );
    }

    return (
        <div className="mt-5 grid gap-3 md:grid-cols-2">
            {topic.points.map((point) => (
                <div
                    key={point.title}
                    className="rounded-2xl border-2 border-black bg-[#FAF6EE] p-4"
                >
                    <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-black text-black">{point.title}</p>
                        {point.tag ? (
                            <span className="shrink-0 rounded-full border border-black bg-white px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-black">
                                {point.tag}
                            </span>
                        ) : null}
                    </div>
                    <p className="mt-1.5 text-xs font-medium leading-6 text-neutral-700 sm:text-sm">
                        {point.detail}
                    </p>
                </div>
            ))}
        </div>
    );
}

function TopicSection({ topic, account }: { topic: GuideTopic; account?: Exclude<AccountChoiceValue, "partner"> }) {
    return (
        <section
            id={topic.id}
            tabIndex={-1}
            className="scroll-mt-24 border-t-2 border-black/10 pt-8 first:border-t-0 first:pt-0 focus:outline-none"
        >
            <div className="flex flex-wrap items-center gap-2.5">
                {topic.badge ? (
                    <span className="rounded-full border-2 border-black bg-[#FFF0B8] px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-black">
                        {topic.badge}
                    </span>
                ) : null}
            </div>

            <h3 className="mt-2.5 text-xl font-semibold tracking-tight text-black sm:text-2xl">
                {topic.title}
            </h3>
            <p className="mt-2.5 max-w-3xl text-sm font-medium leading-7 text-neutral-700 sm:text-base">
                {topic.summary}
            </p>

            {topic.highlights && topic.highlights.length > 0 ? (
                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    {topic.highlights.map((item) => (
                        <div
                            key={item.label}
                            className="rounded-2xl border-2 border-black bg-white p-3.5"
                        >
                            <p className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                                {item.label}
                            </p>
                            <p className="mt-1 text-base font-black text-black">{item.value}</p>
                            <p className="mt-1 text-xs font-medium leading-relaxed text-neutral-700">
                                {item.detail}
                            </p>
                        </div>
                    ))}
                </div>
            ) : null}

            <TopicPoints topic={topic} />

            <OrbixGuideTopicPreview id={topic.id} />

            {account ? <GuideAccountLinks choice={account} /> : null}

            {topic.links && topic.links.length > 0 ? (
                <div className="mt-5 flex flex-wrap gap-2.5">
                    {topic.links.map((link) => (
                        <Link key={link.to} to={link.to} className={headerButtonClass}>
                            {linkIcons[link.icon]}
                            <span>{link.label}</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                    ))}
                </div>
            ) : null}
        </section>
    );
}

function GuideFooter() {
    return (
        <footer className="mt-12 rounded-[26px] border-2 border-black bg-white p-5 shadow-[5px_5px_0px_#000] sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-black bg-[#DDF8CB]">
                        <OrbixLogo size="sm" />
                    </div>
                    <div>
                        <p className="text-sm font-black text-black">The Orbix World · Official Platform Guide</p>
                        <p className="text-xs font-semibold text-neutral-600">
                            Need deeper API or methodology references? Open the interactive Docs Explorer.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap gap-2.5">
                    <Link to="/docs" className={primaryCtaClass}>
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Browse Technical Docs</span>
                    </Link>
                    <Link to="/privacy" className={headerButtonClass}>
                        <span>Privacy</span>
                    </Link>
                    <Link to="/terms" className={headerButtonClass}>
                        <span>Terms</span>
                    </Link>
                    <a href="#welcome" className={headerButtonClass}>
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Back to the top</span>
                    </a>
                </div>
            </div>
        </footer>
    );
}

export default function OrbixGuidePage() {
    const active = useGuideSection();

    return (
        <div
            className="min-h-screen bg-[#FAF6EE] text-black antialiased"
            style={{
                backgroundImage: "radial-gradient(#00000018 1px, transparent 1px)",
                backgroundSize: "24px 24px",
            }}
        >
            <GuideHeader />

            <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
                <div className="grid gap-8 lg:grid-cols-[270px_minmax(0,1fr)]">
                    <GuideNav active={active} />

                    <div className="min-w-0 space-y-8">
                        <GuideHero />

                        {/* System Topology & Architecture Map */}
                        <section id="platform-topology" tabIndex={-1} className="scroll-mt-24 focus:outline-none">
                            <GuideEcosystemTopology />
                        </section>

                        {/* Interactive Account Registration & Login Playground */}
                        <section
                            id="choose-account"
                            tabIndex={-1}
                            className="scroll-mt-24 rounded-[28px] border-2 border-black bg-white p-5 shadow-[5px_5px_0px_#000] focus:outline-none sm:p-8"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="rounded-full border-2 border-black bg-[#DDF8CB] px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-black">
                                    Entry & Identity Selector
                                </span>
                                <span className="text-xs font-bold text-neutral-600">
                                    Interactive Registration & Login Simulator
                                </span>
                            </div>

                            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-black sm:text-3xl">
                                Choose your account
                            </h2>
                            <p className="mt-2 max-w-3xl text-sm font-medium leading-7 text-neutral-700 sm:text-base">
                                Choose <strong className="font-black text-black">Personal</strong> for your developer profile, coding portals, projects, résumé scoring, and contests. Choose <strong className="font-black text-black">Partner</strong> to inspect Community (Club Portal) or Creator (Educator Studio) registration and login flows.
                            </p>

                            <div className="mt-5 grid gap-3 sm:grid-cols-3">
                                {accountTrackCards.map((track) => (
                                    <a
                                        key={track.href}
                                        href={track.href}
                                        className={`group flex flex-col justify-between rounded-2xl border-2 border-black p-4 shadow-[3px_3px_0px_#000] transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[5px_5px_0px_#000] ${track.bg}`}
                                    >
                                        <div>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border-2 border-black bg-white">
                                                    {track.icon}
                                                </span>
                                                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border-2 border-black bg-white transition-transform group-hover:translate-x-0.5">
                                                    <ArrowUpRight className="h-3.5 w-3.5 text-black" aria-hidden="true" />
                                                </span>
                                            </div>
                                            <p className="mt-3 text-[10px] font-black uppercase tracking-wider text-neutral-700">
                                                {track.badge}
                                            </p>
                                            <p className="mt-0.5 text-base font-black text-black">{track.title}</p>
                                            <p className="mt-1 text-xs font-semibold leading-5 text-neutral-800">
                                                {track.subtitle}
                                            </p>
                                        </div>
                                    </a>
                                ))}
                            </div>

                            <GuideAccountPreview />
                        </section>

                        {/* Guide Chapters */}
                        {guideChapters.map((chapter) => {
                            const theme = CHAPTER_THEMES[chapter.id] ?? CHAPTER_THEMES.personal;
                            return (
                                <section
                                    key={chapter.id}
                                    id={chapter.id}
                                    tabIndex={-1}
                                    className="scroll-mt-24 overflow-hidden rounded-[28px] border-2 border-black bg-white shadow-[6px_6px_0px_#000] focus:outline-none"
                                >
                                    <div className={`border-b-2 border-black p-5 sm:p-7 ${theme.tint}`}>
                                        <div className="flex flex-wrap items-center gap-3">
                                            <span
                                                className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl border-2 border-black shadow-[2px_2px_0px_#000] ${theme.iconBg}`}
                                            >
                                                {theme.icon}
                                            </span>
                                            <div>
                                                <span className="inline-block rounded-full border border-black bg-white px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-black">
                                                    {chapter.badge}
                                                </span>
                                                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-black sm:text-3xl">
                                                    {chapter.title}
                                                </h2>
                                            </div>
                                        </div>
                                        <p className="mt-3 max-w-3xl text-sm font-semibold leading-7 text-neutral-800 sm:text-base">
                                            {chapter.summary}
                                        </p>
                                    </div>

                                    <div className="space-y-9 p-5 sm:p-8">
                                        {chapter.topics.map((topic, index) => (
                                            <TopicSection
                                                key={topic.id}
                                                topic={topic}
                                                account={index === 0 ? accountChoice[chapter.id] : undefined}
                                            />
                                        ))}
                                    </div>
                                </section>
                            );
                        })}

                        <GuideFooter />
                    </div>
                </div>
            </main>
        </div>
    );
}
