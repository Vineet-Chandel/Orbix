import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { OrbixLogo } from '../components/OrbixLogo';
import { FaqIllustration, faqModelForIndex } from '../components/FaqIllustrations';
import { Bixie } from '../components/Bixie';
import {
    ArrowUpRight,
    Award,
    BadgeCheck,
    BarChart3,
    BookOpen,
    Building2,
    Calendar,
    ChevronDown,
    Code2,
    CreditCard,
    FileText,
    FolderKanban,
    Globe2,
    GraduationCap,
    Lock,
    QrCode,
    ShieldCheck,
    Sparkles,
    Trophy,
    User,
    Users,
    type LucideIcon,
} from 'lucide-react';

export type FaqClusterId = 'personal' | 'clubs' | 'creator' | 'general';

interface FaqItem {
    id: string;
    question: string;
    answer: string;
    icon: LucideIcon;
    iconBg: string;
    link?: { to: string; label: string };
}

interface FaqCluster {
    id: FaqClusterId;
    label: string;
    description: string;
    icon: LucideIcon;
    items: FaqItem[];
}

const FAQ_CLUSTERS: readonly FaqCluster[] = [
    {
        id: 'personal',
        label: 'Personal',
        description: 'Developer profiles, platform verification, 3D cards, and leaderboards.',
        icon: User,
        items: [
            {
                id: 'personal-platforms',
                question: 'Which coding platforms can I connect to my Orbix profile?',
                answer: 'You can link 16 coding and developer portals—including LeetCode, Codeforces, CodeChef, AtCoder, GeeksforGeeks, HackerRank, and GitHub—to unify solved counts, contest ratings, and activity heatmaps in one place.',
                icon: Code2,
                iconBg: 'bg-[#FFE566]',
                link: { to: '/platforms', label: 'Explore platforms' },
            },
            {
                id: 'personal-verification',
                question: 'How does account ownership verification work?',
                answer: 'Verify any handle by placing a one-time token in your platform bio or summary (or via OAuth for supported platforms like GitHub). Verified accounts are clearly distinguished from unverified links on your public profile.',
                icon: ShieldCheck,
                iconBg: 'bg-[#a2ff86]',
            },
            {
                id: 'personal-card',
                question: 'What is included on the 3D Developer Card?',
                answer: 'Card Studio builds a flippable LinkedIn landscape card and Instagram Story card featuring your showcased platforms, coding submission heatmap, and a scannable QR code on the back that opens your live profile.',
                icon: CreditCard,
                iconBg: 'bg-[#A6E3E9]',
                link: { to: '/profile/u/Vineet-Chandel', label: 'View demo card' },
            },
            {
                id: 'personal-leaderboard',
                question: 'How do global and college leaderboards rank developers?',
                answer: 'The Orbix Algorithm scores verified practice and development metrics—such as problem difficulty mix, contest ratings, and active consistency—to rank you globally and within your college cohort.',
                icon: Trophy,
                iconBg: 'bg-[#FFE566]',
                link: { to: '/leaderboard', label: 'Open leaderboard' },
            },
            {
                id: 'personal-privacy',
                question: 'Can I control what visitors see on my public profile?',
                answer: 'Yes. Switch your profile to Private mode at any time, choose which flagship projects appear publicly, and control whether your résumé PDF or Hire Me contact option is visible.',
                icon: Lock,
                iconBg: 'bg-[#FAF6EE]',
            },
            {
                id: 'personal-events',
                question: 'How does the Event Tracker avoid notification spam?',
                answer: 'Your tracker syncs major competitive programming rounds in IST with optional reminders and calendar exports. For Pan-India arenas, countdowns and alerts activate only after you register for an event.',
                icon: Calendar,
                iconBg: 'bg-[#a2ff86]',
                link: { to: '/events', label: 'Open Event Tracker' },
            },
        ],
    },
    {
        id: 'clubs',
        label: 'Club',
        description: 'Campus chapters, event hosting, QR check-in passes, and certificates.',
        icon: Users,
        items: [
            {
                id: 'clubs-eligibility',
                question: 'Who can open a Club account on Orbix?',
                answer: 'Verified college clubs, technical societies, and student chapters can register a Partner Club account linked to their institution via the college directory and get reviewed before publishing events.',
                icon: Building2,
                iconBg: 'bg-[#FFE566]',
                link: { to: '/clubs', label: 'Explore Orbix for Clubs' },
            },
            {
                id: 'clubs-scope',
                question: 'What is the difference between Campus Exclusive and Pan-India events?',
                answer: 'Campus Exclusive sessions are restricted to verified students from your own college, whereas Pan-India National Arenas open registration to verified college students across India.',
                icon: Globe2,
                iconBg: 'bg-[#A6E3E9]',
            },
            {
                id: 'clubs-checkin',
                question: 'How do student registrations and venue QR check-ins work?',
                answer: 'Every registered participant or team receives a digital pass with a unique QR code. Coordinators can scan passes at the venue directly through the built-in Check-in Terminal.',
                icon: QrCode,
                iconBg: 'bg-[#a2ff86]',
            },
            {
                id: 'clubs-certificates',
                question: 'Can clubs design and issue verified certificates?',
                answer: 'Yes. Certificate Studio lets you build reusable templates, issue participation or merit certificates in bulk from your event roster, and provide public verification links for every certificate.',
                icon: Award,
                iconBg: 'bg-[#FFE566]',
            },
            {
                id: 'clubs-workspace',
                question: 'What tools are inside the Club Team Workspace?',
                answer: 'Club leads can invite coordinators with role-based permissions, organize channels, assign event tasks, share files in a resource library, and grant member recognition awards.',
                icon: FolderKanban,
                iconBg: 'bg-[#FAF6EE]',
            },
            {
                id: 'clubs-credibility',
                question: 'How is Club Credibility earned?',
                answer: 'Club Credibility reflects verified campus execution—including approved chapter status, completed events, confirmed attendance check-ins, and issued certificates.',
                icon: BadgeCheck,
                iconBg: 'bg-[#a2ff86]',
            },
        ],
    },
    {
        id: 'creator',
        label: 'Creator',
        description: 'Educator channels, structured study notes, reviews, and analytics.',
        icon: GraduationCap,
        items: [
            {
                id: 'creator-audience',
                question: 'Who is the Creator account built for?',
                answer: 'The Creator workspace is built for educators, mentors, and instructors who want to publish structured study notes, subject guides, and curated resources for students.',
                icon: GraduationCap,
                iconBg: 'bg-[#A6E3E9]',
            },
            {
                id: 'creator-formats',
                question: 'What file formats and organization tools do creators get?',
                answer: 'Creators can upload PDF and DOCX notes, group materials into subject folders, add topic tags, and organize content cleanly across their public channel.',
                icon: FileText,
                iconBg: 'bg-[#FFE566]',
            },
            {
                id: 'creator-review',
                question: 'Are uploaded study notes reviewed before publishing?',
                answer: 'Yes. Uploaded notes go through file safety and review checks with transparent status tracking before they appear publicly in the Notes Marketplace.',
                icon: ShieldCheck,
                iconBg: 'bg-[#a2ff86]',
            },
            {
                id: 'creator-analytics',
                question: 'What analytics can creators track in their studio?',
                answer: 'Educators can monitor note views, downloads, folder engagement, and learner reach over time from the Creator analytics dashboard.',
                icon: BarChart3,
                iconBg: 'bg-[#FAF6EE]',
            },
            {
                id: 'creator-identity',
                question: 'How do students verify a creator’s identity and channel?',
                answer: 'Every Creator account has a dedicated public profile displaying verified identity details, published subject folders, and social links so learners know the exact author.',
                icon: BookOpen,
                iconBg: 'bg-[#A6E3E9]',
            },
        ],
    },
    {
        id: 'general',
        label: 'General',
        description: 'Pricing, account types, college matching, and public sharing.',
        icon: Sparkles,
        items: [
            {
                id: 'general-free',
                question: 'Is Orbix free to get started?',
                answer: 'Yes. Creating a Personal developer account—connecting coding platforms, generating 3D Developer Cards, tracking contests, and showcasing projects—is free.',
                icon: Sparkles,
                iconBg: 'bg-[#a2ff86]',
                link: { to: '/auth/signup', label: 'Create free account' },
            },
            {
                id: 'general-accounts',
                question: 'How do Personal, Club, and Creator accounts differ?',
                answer: 'Personal accounts are for individual students and developers; Club accounts are for campus societies running events and certificates; Creator accounts are for educators publishing study notes.',
                icon: Users,
                iconBg: 'bg-[#FFE566]',
                link: { to: '/about', label: 'Read platform guide' },
            },
            {
                id: 'general-college',
                question: 'How does Orbix verify my college for campus features?',
                answer: 'During onboarding or in Settings, select your institution from the verified college directory (matched with AISHE codes) to unlock campus-exclusive events and college leaderboards.',
                icon: Building2,
                iconBg: 'bg-[#A6E3E9]',
            },
            {
                id: 'general-sharing',
                question: 'Can recruiters view my Orbix profile without logging in?',
                answer: 'Yes. Any public profile at orbix.dev/profile/u/<username> or via your card QR code opens directly in the browser with no sign-in required.',
                icon: Globe2,
                iconBg: 'bg-[#FAF6EE]',
            },
        ],
    },
];

const OVERVIEW_LINKS = [
    {
        to: '/platforms',
        label: 'Supported coding platforms',
        icon: Code2,
        accent: 'bg-[#FFE566]',
    },
    {
        to: '/events',
        label: 'Public campus events',
        icon: Calendar,
        accent: 'bg-[#a2ff86]',
    },
    {
        to: '/leaderboard',
        label: 'Global and college leaderboards',
        icon: Trophy,
        accent: 'bg-[#A6E3E9]',
    },
    {
        to: '/about',
        label: 'About The Orbix World',
        icon: BookOpen,
        accent: 'bg-white',
    },
] as const;

const FAQ_EASE = [0.22, 1, 0.36, 1] as const;

export function OrbixOverview({ defaultCluster = 'personal' }: { defaultCluster?: FaqClusterId } = {}) {
    const [activeClusterId, setActiveClusterId] = useState<FaqClusterId>(defaultCluster);
    const [openItemId, setOpenItemId] = useState<string | null>(() => {
        const initial = FAQ_CLUSTERS.find((c) => c.id === defaultCluster) ?? FAQ_CLUSTERS[0];
        return initial.items[0]?.id ?? null;
    });

    const headingId = useId();
    const prefersReducedMotion = useReducedMotion();
    const activeCluster = FAQ_CLUSTERS.find((c) => c.id === activeClusterId) ?? FAQ_CLUSTERS[0];
    const modelOffset = FAQ_CLUSTERS.slice(0, FAQ_CLUSTERS.indexOf(activeCluster)).reduce((count, cluster) => count + cluster.items.length, 0);

    const handleSelectCluster = (cluster: FaqCluster) => {
        setActiveClusterId(cluster.id);
        setOpenItemId(cluster.items[0]?.id ?? null);
    };

    const toggleItem = (id: string) => {
        setOpenItemId((prev) => (prev === id ? null : id));
    };

    return (
        <section
            aria-labelledby={headingId}
            data-bixie-scope
            className="w-full bg-[#FAF6EE] relative z-10 font-sans"
        >
            <div className="w-full bg-[#FAF6EE] overflow-hidden">
                {/* Crawlable Brand Overview & Quick Product Links (SSR + SEO) */}
                <section aria-labelledby="orbix-overview" className="w-full bg-[#FAF6EE] px-5 sm:px-10 lg:px-12 2xl:px-16 pt-10 sm:pt-16 lg:pt-20 pb-5 sm:pb-8">
                    <div className="max-w-[1550px] mx-auto space-y-8 sm:space-y-10">
                        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-end gap-5 lg:gap-16">
                            <div className="space-y-4">
                                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] text-[11px] font-black uppercase tracking-wider text-black">
                                    <OrbixLogo className="w-3.5 h-3.5 text-black" />
                                    <span>The Orbix World</span>
                                </div>
                                <h2 id="orbix-overview" className="text-3xl sm:text-4xl lg:text-5xl font-semibold text-black tracking-tight leading-[1.1]">
                                    What is Orbix?
                                </h2>
                            </div>
                            <p className="max-w-3xl text-sm sm:text-base lg:text-lg font-medium leading-relaxed text-neutral-700">
                                Orbix, also known as The Orbix World, lets developers connect coding accounts like GitHub and LeetCode in one shareable profile. Use it to track coding progress, compare global and college rankings, find campus events, and explore educator notes.
                            </p>
                        </div>

                        <nav aria-label="Orbix features" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                            {OVERVIEW_LINKS.map((item) => {
                                const Icon = item.icon;
                                return (
                                    <Link
                                        key={item.to}
                                        to={item.to}
                                        data-bixie-context={item.to.slice(1)}
                                        className="group flex flex-col justify-between gap-5 min-w-0 min-h-[108px] sm:min-h-[132px] p-4 sm:p-5 rounded-2xl bg-white hover:bg-[#a2ff86] border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[4px_4px_0px_#000] motion-safe:hover:-translate-y-0.5 active:translate-x-[1px] active:translate-y-[1px] transition-all text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-black"
                                    >
                                        <span className="flex items-start justify-between gap-2">
                                            <span className={`w-10 h-10 rounded-xl ${item.accent} border-2 border-black shadow-[1.5px_1.5px_0px_#000] flex items-center justify-center shrink-0`}>
                                                <Icon className="w-5 h-5 text-black stroke-[2.5]" aria-hidden="true" />
                                            </span>
                                            <ArrowUpRight className="w-5 h-5 text-black shrink-0 stroke-[2.5] motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5 transition-transform" aria-hidden="true" />
                                        </span>
                                        <span className="text-sm sm:text-base font-black tracking-tight leading-snug break-words">
                                            {item.label}
                                        </span>
                                    </Link>
                                );
                            })}
                        </nav>
                    </div>
                </section>

                {/* Bixie peeks over the seam; the scallops paint over the bottom of the jacket. */}
                <div className="relative h-[190px] sm:h-[245px] lg:h-[280px] bg-[#FAF6EE] -mb-px">
                    <div className="absolute bottom-0 left-1/2 -translate-x-1/2 z-10">
                        <Bixie />
                    </div>
                    <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 z-20 h-7 sm:h-9 pointer-events-none bg-repeat-x bg-bottom"
                        style={{
                            backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 72 36' preserveAspectRatio='none'%3E%3Cpath d='M0 36A36 36 0 0 1 72 36Z' fill='%23000000'/%3E%3C/svg%3E")`,
                            backgroundSize: '72px 100%',
                        }}
                    />
                </div>

                <div className="w-full bg-black text-white px-4 sm:px-8 pt-10 sm:pt-16 pb-12 sm:pb-16 space-y-10">
                    {/* Centered Hero Header */}
                    <div className="flex flex-col items-center text-center max-w-5xl mx-auto space-y-3.5">
                        <h2
                            id={headingId}
                            className="text-3xl sm:text-4xl lg:text-5xl font-semibold text-white tracking-tight"
                        >
                            Frequently asked questions
                        </h2>

                        <p className="text-sm sm:text-base font-medium leading-relaxed text-neutral-300">
                            Targeted answers across Personal, Club, and Creator workspaces on Orbix.
                        </p>

                        {/* Wide Hexagon Cluster Tabs */}
                        <div
                            role="tablist"
                            aria-label="FAQ categories"
                            className="pt-3 w-full grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-center gap-3 sm:gap-4"
                        >
                            {FAQ_CLUSTERS.map((cluster) => {
                                const Icon = cluster.icon;
                                const isActive = cluster.id === activeCluster.id;
                                return (
                                    <button
                                        key={cluster.id}
                                        type="button"
                                        role="tab"
                                        id={`faq-tab-${cluster.id}`}
                                        data-bixie-context="faq"
                                        aria-selected={isActive}
                                        aria-controls={`faq-panel-${cluster.id}`}
                                        onClick={() => handleSelectCluster(cluster)}
                                        className="group relative inline-flex items-center justify-center gap-2.5 sm:min-w-[165px] lg:min-w-[190px] px-3 sm:px-8 py-3 sm:py-3.5 text-xs sm:text-sm font-black cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a2ff86]"
                                    >
                                        {/* Offset Hard Neo-Brutalist Hexagon Shadow */}
                                        <svg
                                            aria-hidden="true"
                                            viewBox="0 0 200 50"
                                            preserveAspectRatio="none"
                                            className={`pointer-events-none absolute inset-0 h-full w-full transition-transform duration-150 ${
                                                isActive
                                                    ? 'translate-x-[3px] translate-y-[3px]'
                                                    : 'translate-x-[2px] translate-y-[2px] group-hover:translate-x-[3px] group-hover:translate-y-[3px]'
                                            }`}
                                        >
                                            <polygon
                                                points="18,2 182,2 198,25 182,48 18,48 2,25"
                                                fill="#404040"
                                            />
                                        </svg>

                                        {/* Hexagon Button Face */}
                                        <svg
                                            aria-hidden="true"
                                            viewBox="0 0 200 50"
                                            preserveAspectRatio="none"
                                            className="pointer-events-none absolute inset-0 h-full w-full"
                                        >
                                            <polygon
                                                points="18,2 182,2 198,25 182,48 18,48 2,25"
                                                stroke={isActive ? "#a2ff86" : "#ffffff"}
                                                strokeWidth="2.2"
                                                vectorEffect="non-scaling-stroke"
                                                className={`transition-colors duration-150 ${
                                                    isActive
                                                        ? 'fill-[#a2ff86]'
                                                        : 'fill-white group-hover:fill-[#FAF6EE]'
                                                }`}
                                            />
                                        </svg>

                                        <span className="relative z-10 inline-flex items-center gap-2 text-black">
                                            <Icon className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                                            <span>{cluster.label}</span>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        <p className="text-xs sm:text-sm font-bold text-neutral-400 pt-1">
                            {activeCluster.description}
                        </p>
                    </div>

                    {/* Full-Screen-Width FAQ Accordion Stack */}
                    <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                            key={activeCluster.id}
                            role="tabpanel"
                            id={`faq-panel-${activeCluster.id}`}
                            aria-labelledby={`faq-tab-${activeCluster.id}`}
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: FAQ_EASE }}
                            className="w-full max-w-5xl mx-auto space-y-2.5"
                        >
                            {activeCluster.items.map((item, index) => {
                                const Icon = item.icon;
                                const isOpen = openItemId === item.id;
                                const answerId = `faq-answer-${item.id}`;
                                const triggerId = `faq-trigger-${item.id}`;

                                return (
                                    <motion.div
                                        key={item.id}
                                        className={`w-full rounded-2xl border transition-colors duration-300 overflow-hidden ${
                                            isOpen ? 'bg-[#171717] border-[#a2ff86]/60' : 'bg-[#101010] border-neutral-800 hover:bg-[#171717] hover:border-neutral-600'
                                        }`}
                                    >
                                        <button
                                            type="button"
                                            id={triggerId}
                                            aria-expanded={isOpen}
                                            aria-controls={answerId}
                                            onClick={() => toggleItem(item.id)}
                                            className="w-full flex items-center justify-between gap-3 sm:gap-4 p-4 sm:px-5 sm:py-5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a2ff86]"
                                        >
                                            <span className="flex items-center gap-3 sm:gap-4 min-w-0">
                                                <motion.span
                                                    animate={{ scale: isOpen ? 1.05 : 1 }}
                                                    transition={
                                                        prefersReducedMotion
                                                            ? { duration: 0 }
                                                            : { type: 'spring', stiffness: 420, damping: 26 }
                                                    }
                                                    className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl ${
                                                        isOpen ? 'bg-[#a2ff86]' : item.iconBg
                                                    } border-2 border-black shadow-[1.5px_1.5px_0px_#000] flex items-center justify-center shrink-0 transition-colors duration-200`}
                                                >
                                                    <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-black stroke-[2.5]" aria-hidden="true" />
                                                </motion.span>
                                                <span className="text-sm sm:text-base lg:text-lg font-semibold text-white leading-snug">
                                                    {item.question}
                                                </span>
                                            </span>

                                            <span
                                                className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl border-2 flex items-center justify-center shrink-0 transition-colors duration-200 ${
                                                    isOpen ? 'bg-[#a2ff86] text-black border-[#a2ff86]' : 'bg-[#262626] text-white border-neutral-600'
                                                }`}
                                                aria-hidden="true"
                                            >
                                                <motion.span
                                                    animate={{ rotate: isOpen ? 180 : 0 }}
                                                    transition={
                                                        prefersReducedMotion
                                                            ? { duration: 0 }
                                                            : { duration: 0.34, ease: FAQ_EASE }
                                                    }
                                                    className="inline-flex items-center justify-center"
                                                >
                                                    <ChevronDown className="w-4 h-4 stroke-[2.5]" />
                                                </motion.span>
                                            </span>
                                        </button>

                                        <AnimatePresence initial={false}>
                                            {isOpen && (
                                                <motion.div
                                                    key="answer"
                                                    id={answerId}
                                                    role="region"
                                                    aria-labelledby={triggerId}
                                                    initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
                                                    animate={{
                                                        height: 'auto',
                                                        opacity: 1,
                                                        transition: prefersReducedMotion
                                                            ? { duration: 0 }
                                                            : {
                                                                  height: { duration: 0.38, ease: FAQ_EASE },
                                                                  opacity: { duration: 0.26, ease: 'easeOut', delay: 0.05 },
                                                              },
                                                    }}
                                                    exit={{
                                                        height: 0,
                                                        opacity: 0,
                                                        transition: prefersReducedMotion
                                                            ? { duration: 0 }
                                                            : {
                                                                  height: { duration: 0.3, ease: FAQ_EASE },
                                                                  opacity: { duration: 0.16, ease: 'easeIn' },
                                                              },
                                                    }}
                                                    className="overflow-hidden"
                                                >
                                                    <motion.div
                                                        initial={
                                                            prefersReducedMotion ? false : { y: -8, scaleY: 0.94 }
                                                        }
                                                        animate={{
                                                            y: 0,
                                                            scaleY: 1,
                                                            transition: prefersReducedMotion
                                                                ? { duration: 0 }
                                                                : { duration: 0.36, ease: FAQ_EASE },
                                                        }}
                                                        exit={{
                                                            y: -6,
                                                            scaleY: 0.94,
                                                            transition: prefersReducedMotion
                                                                ? { duration: 0 }
                                                                : { duration: 0.24, ease: FAQ_EASE },
                                                        }}
                                                        style={{ transformOrigin: 'top' }}
                                                        className="px-4 sm:px-6 pb-6 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] gap-4 md:gap-8 items-center"
                                                    >
                                                        <div className="min-w-0 space-y-4 sm:pl-[3.25rem]">
                                                            <p className="text-sm sm:text-base font-medium text-neutral-300 leading-relaxed max-w-xl">
                                                                {item.answer}
                                                            </p>
                                                            {item.link && (
                                                                <div>
                                                                    <Link
                                                                        to={item.link.to}
                                                                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#262626] hover:bg-[#a2ff86] hover:text-black border-2 border-neutral-500 shadow-[2px_2px_0px_#000] text-xs font-black text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a2ff86]"
                                                                    >
                                                                        <span>{item.link.label}</span>
                                                                        <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                                                                    </Link>
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className="min-w-0 flex justify-center items-center py-1 md:py-0">
                                                            <FaqIllustration model={faqModelForIndex(modelOffset + index)} />
                                                        </div>
                                                    </motion.div>
                                                </motion.div>
                                            )}
                                        </AnimatePresence>
                                    </motion.div>
                                );
                            })}
                        </motion.div>
                    </AnimatePresence>
                </div>
            </div>
        </section>
    );
}

export { OrbixOverview as OrbixFaqSection };
