import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
    ArrowRight,
    ArrowUpRight,
    Award,
    Briefcase,
    Calendar,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Eye,
    EyeOff,
    FlipHorizontal,
    Layers,
    Lock,
    MapPin,
    Pause,
    Play,
    QrCode,
    ShieldCheck,
    Sparkles,
    Terminal,
    Users,
} from "lucide-react";
import { ClubCredibilityOverviewCard } from "../../app/Club/Credibility/ClubCredibilityOverviewCard";
import { EventCard, adaptClubEvent, clubEventOrganizerOptions } from "../../components/EventCard";
import { ClubCard } from "../../components/ClubCard";
import { CatalogueEditorSteps } from "../../app/Educator/CatalogueEditorSteps";
import { CollectionCardArt, MarketplaceProductCard, NoteCover } from "../../app/Educator/MarketplaceProducts";
import { notePublishingSteps } from "../../app/Educator/noteCatalogue";
import { EducatorProfileCard } from "../../app/Educator/PublicEducatorIdentity";
import { LinkedInCard } from "../../app/Profile/CardStudio/LinkedInCard";
import { ConnectedAccountsSection } from "../../app/Profile/ConnectedAccountsSection";
import { CARD_THEMES, type CardFace, type CardThemeId } from "../../app/Profile/CardStudio/types";
import { ResumeAnalyzerView } from "../../app/Resume/Intelligence/ResumeAnalyzerView";
import { ProjectCard } from "../../components/projects/ProjectCard";
import { ProjectDetailModal } from "../../components/projects/ProjectDetailModal";
import {
    demoAllConnectedPlatforms,
    demoCoderType,
    demoConnectedPortals,
    demoGithubStats,
    demoProjects,
    demoPublicProfile,
    demoPublicProfilePlatforms,
    demoPublicProfileUrl,
    demoStats,
    demoTopContests,
    demoTopPlatforms,
    demoUser,
} from "../../data/demoProfileData";
import type { ProjectItem } from "../../types/project";
import { getPortalIcon } from "../../utils/portalIcons";
import type { AccountChoiceValue } from "../Auth-Pages/authChoice";
import { Events } from "../Main-Landing-Pages/Personal-Account-Landing-Pages/Events/Events";
import { LeaderboardShowcase } from "../Main-Landing-Pages/Personal-Account-Landing-Pages/Leaderboard/LeaderboardShowcase";
import { GuideAccountPreview } from "./OrbixGuideAuthPreview";
import { topologyNodes } from "./orbixGuideContent";
import {
    guideClubCredibilitySnapshot,
    guideClubEvents,
    guideCreatorProfile,
    guideSampleClubCard,
    guideSampleResumeReport,
} from "./orbixGuideFixtures";

export { GuideAccountPreview };

const PROJECT_ROTATION_MS = 4500;

const previewButtonClass =
    "inline-flex items-center gap-2 rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-black text-black shadow-[3px_3px_0px_#000] transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:bg-[#FAF6EE] hover:shadow-[4px_4px_0px_#000] active:translate-x-0 active:translate-y-0 active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

const primaryButtonClass =
    "inline-flex items-center gap-2 rounded-xl border-2 border-black bg-[#DDF8CB] px-4 py-2 text-xs font-black text-black shadow-[3px_3px_0px_#000] transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:bg-[#c8f0ae] hover:shadow-[4px_4px_0px_#000] active:translate-x-0 active:translate-y-0 active:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

const publishingDetails = {
    Details: "Metadata · Graph Algorithms Field Notes filed under Data Structures with sample excerpt config.",
    Upload: "Document · High-resolution PDF with worked graph problems and 3 free preview pages.",
    Verification: "Moderation Queue · Checked for originality, readability, and creator ownership before listing.",
    Publish: "Live Status · Verified and discoverable on both the Creator’s studio page and Notes Marketplace.",
} satisfies Record<(typeof notePublishingSteps)[number], string>;

type PortalDirectoryItem = {
    id: string;
    name: string;
    group: "Competitive & DSA" | "Open Source & Dev" | "Writing & Ecosystem";
    proof: string;
    sampleStat: string;
};

const ALL_16_PORTALS: readonly PortalDirectoryItem[] = [
    { id: "leetcode", name: "LeetCode", group: "Competitive & DSA", proof: "Bio Token", sampleStat: "912 solved · Guardian (2,340)" },
    { id: "codeforces", name: "Codeforces", group: "Competitive & DSA", proof: "First/Last Name Token", sampleStat: "Candidate Master (1,945)" },
    { id: "codechef", name: "CodeChef", group: "Competitive & DSA", proof: "Name Token", sampleStat: "4-Star (1,980)" },
    { id: "atcoder", name: "AtCoder", group: "Competitive & DSA", proof: "Public Sync", sampleStat: "1,412 Rating" },
    { id: "geeksforgeeks", name: "GeeksforGeeks", group: "Competitive & DSA", proof: "Display Token", sampleStat: "1,120+ problems" },
    { id: "hackerrank", name: "HackerRank", group: "Competitive & DSA", proof: "About Token", sampleStat: "6 Badges · 5-Star" },
    { id: "code360", name: "Code360", group: "Competitive & DSA", proof: "Bio Token", sampleStat: "540+ DSA problems" },
    { id: "interviewbit", name: "InterviewBit", group: "Competitive & DSA", proof: "About Token", sampleStat: "Top 1.2% Rank" },
    { id: "cses", name: "CSES Problem Set", group: "Competitive & DSA", proof: "Public Handle", sampleStat: "215 standard tasks" },
    { id: "spoj", name: "SPOJ", group: "Competitive & DSA", proof: "Public Handle", sampleStat: "Classic Judge Archive" },
    { id: "github", name: "GitHub", group: "Open Source & Dev", proof: "GitHub OAuth", sampleStat: "1,420 commits · 42 repos" },
    { id: "kaggle", name: "Kaggle", group: "Open Source & Dev", proof: "Public Handle", sampleStat: "Notebooks & Competitions" },
    { id: "hackerearth", name: "HackerEarth", group: "Competitive & DSA", proof: "About Token", sampleStat: "1,760 Rating" },
    { id: "topcoder", name: "TopCoder", group: "Open Source & Dev", proof: "Public Handle", sampleStat: "Algorithm & Marathon" },
    { id: "medium", name: "Medium", group: "Writing & Ecosystem", proof: "Bio Token", sampleStat: "Engineering Architecture" },
    { id: "substack", name: "Substack", group: "Writing & Ecosystem", proof: "Bio Token", sampleStat: "Technical Newsletters" },
];

type PrivacyRuleRow = {
    surface: string;
    publicState: string;
    privateState: string;
};

const PRIVACY_MATRIX_ROWS: readonly PrivacyRuleRow[] = [
    {
        surface: "Profile Page (/profile/u/:username)",
        publicState: "Visible to visitors & recruiters with full timeline, bio, skills & Open-to-Work.",
        privateState: "Returns clean Private Profile lock view; owner retains full self-preview.",
    },
    {
        surface: "Flagship Projects & Digital Card",
        publicState: "Published projects & 3D LinkedIn/Story cards downloadable via public URL.",
        privateState: "External viewers blocked from fetching project stories & Digital Card QR metadata.",
    },
    {
        surface: "Leaderboards & College Standing",
        publicState: "Appears on Global & AISHE Campus rankings with verified orbixScore.",
        privateState: "Opted-out or gated from public search indices while personal history stays intact.",
    },
    {
        surface: "Recruiter Hire-Me & Connections",
        publicState: "Receives developer connection requests and direct hiring inquiries.",
        privateState: "Unsolicited external discovery paused; existing event registrations stay active.",
    },
];

function ExampleFrame({
    title,
    subtitle = "Interactive live component preview",
    badge,
    children,
}: {
    title: string;
    subtitle?: string;
    badge?: string;
    children: ReactNode;
}) {
    return (
        <div className="my-6 rounded-[24px] border-2 border-black bg-[#FAF6EE] p-4 shadow-[4px_4px_0px_#000] sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b-2 border-black/10 pb-3">
                <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg border-2 border-black bg-[#FFF0B8]">
                        <Sparkles className="h-3.5 w-3.5 text-black" aria-hidden="true" />
                    </span>
                    <p className="text-sm font-black tracking-tight text-black">{title}</p>
                    {badge ? (
                        <span className="rounded-full border border-black bg-white px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-black">
                            {badge}
                        </span>
                    ) : null}
                </div>
                <span className="text-[11px] font-bold text-neutral-600">{subtitle}</span>
            </div>
            <div className="min-w-0">{children}</div>
        </div>
    );
}

export function GuideAccountLinks({ choice }: { choice: Exclude<AccountChoiceValue, "partner"> }) {
    const labelMap: Record<Exclude<AccountChoiceValue, "partner">, string> = {
        personal: "Personal",
        club: "Community Club",
        educator: "Creator Studio",
    };

    return (
        <div className="mt-4 flex flex-wrap gap-3">
            <Link to={`/auth/signup?tab=${choice}`} className={primaryButtonClass}>
                <span>Create {labelMap[choice]} Account</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link to={`/auth/signin?tab=${choice}`} className={previewButtonClass}>
                <span>Sign In to {labelMap[choice]}</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
        </div>
    );
}

export function GuideEcosystemTopology() {
    return (
        <div className="rounded-[26px] border-2 border-black bg-white p-5 shadow-[5px_5px_0px_#000] sm:p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b-2 border-black/10 pb-4">
                <div>
                    <p className="text-[11px] font-black uppercase tracking-wider text-neutral-600">
                        Platform Architecture · 4 Interconnected Workspaces
                    </p>
                    <h2 className="mt-1 text-xl font-semibold tracking-tight text-black sm:text-2xl">
                        How Every Orbix Account Type Connects
                    </h2>
                </div>
                <Link to="/docs" className={previewButtonClass}>
                    <span>Open Full Architecture Docs</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                {topologyNodes.map((node, index) => (
                    <div
                        key={node.id}
                        className="flex flex-col justify-between rounded-2xl border-2 border-black bg-[#FAF6EE] p-4 shadow-[3px_3px_0px_#000] transition-transform hover:-translate-y-0.5"
                    >
                        <div>
                            <div className="flex items-start justify-between gap-2">
                                <span
                                    className={`inline-flex items-center gap-1.5 rounded-full border-2 border-black px-2.5 py-0.5 text-[11px] font-black text-black ${node.accent}`}
                                >
                                    <span>0{index + 1}</span>
                                    <span>·</span>
                                    <span>{node.role}</span>
                                </span>
                                <a
                                    href={node.anchor}
                                    className="inline-flex items-center gap-1 rounded-lg border-2 border-black bg-white px-2.5 py-1 text-[11px] font-black text-black shadow-[2px_2px_0px_#000] transition-all hover:bg-black hover:text-white"
                                >
                                    <span>Jump</span>
                                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                                </a>
                            </div>
                            <h3 className="mt-3 text-lg font-semibold text-black">{node.title}</h3>
                            <p className="mt-1.5 text-sm font-medium leading-6 text-neutral-700">{node.summary}</p>
                        </div>

                        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-black/10 pt-3">
                            {node.capabilities.map((cap) => (
                                <span
                                    key={cap}
                                    className="rounded-lg border border-black/25 bg-white px-2.5 py-1 text-[11px] font-bold text-black"
                                >
                                    {cap}
                                </span>
                            ))}
                        </div>
                    </div>
                ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-black bg-[#EEF2FF] px-4 py-3">
                <div className="flex items-center gap-2.5 text-xs font-black text-black">
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                        Single Trust Spine: Verified coding platforms, AISHE colleges, Club Credibility scores, and SHA-256 certificates flow across all four surfaces.
                    </span>
                </div>
                <a
                    href="#trust"
                    className="inline-flex items-center gap-1.5 rounded-xl border-2 border-black bg-white px-3 py-1.5 text-[11px] font-black text-black shadow-[2px_2px_0px_#000] hover:bg-black hover:text-white"
                >
                    <span>Inspect Trust Rules</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </a>
            </div>
        </div>
    );
}

function PersonalPlatformsPreview() {
    const [selectedId, setSelectedId] = useState<string>("leetcode");
    const selectedMeta = ALL_16_PORTALS.find((p) => p.id === selectedId) ?? ALL_16_PORTALS[0];
    const demoPlatform = demoPublicProfilePlatforms.find((p) => p.portal === selectedId);

    return (
        <ExampleFrame
            title="16 Verified Coding & Developer Portals"
            badge="Zero-Password Sync"
            subtitle="Click any platform to inspect live telemetry"
        >
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ALL_16_PORTALS.map((portal) => {
                    const active = portal.id === selectedId;
                    return (
                        <button
                            key={portal.id}
                            type="button"
                            onClick={() => setSelectedId(portal.id)}
                            aria-pressed={active}
                            className={`flex items-center gap-2.5 rounded-xl border-2 border-black px-3 py-2 text-left transition-all ${
                                active
                                    ? "bg-[#DDF8CB] shadow-[3px_3px_0px_#000]"
                                    : "bg-white hover:bg-neutral-50 shadow-[2px_2px_0px_#000]"
                            }`}
                        >
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-black/15 bg-[#FAF6EE]">
                                {getPortalIcon(portal.id, "h-4 w-4")}
                            </span>
                            <span className="min-w-0">
                                <span className="block truncate text-xs font-black text-black">{portal.name}</span>
                                <span className="block truncate text-[10px] font-bold text-neutral-600">{portal.proof}</span>
                            </span>
                        </button>
                    );
                })}
            </div>

            <div className="mt-4 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0px_#000]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-black bg-[#FAF6EE]">
                            {getPortalIcon(selectedMeta.id, "h-5 w-5")}
                        </span>
                        <div>
                            <div className="flex items-center gap-2">
                                <h3 className="text-base font-semibold text-black">{selectedMeta.name}</h3>
                                <span className="rounded-full border border-black bg-[#DDF8CB] px-2 py-0.5 text-[10px] font-black text-black">
                                    {selectedMeta.group}
                                </span>
                            </div>
                            <p className="text-xs font-bold text-neutral-600">
                                Handle: <span className="font-black text-black">@Vineet-Chandel</span> · Ownership Check:{" "}
                                <span className="font-black text-black">{selectedMeta.proof}</span>
                            </p>
                        </div>
                    </div>
                    <Link to="/platforms" className={previewButtonClass}>
                        <span>Open Platform Registry</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                </div>

                {demoPlatform?.stats && demoPlatform.stats.length > 0 ? (
                    <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {demoPlatform.stats.slice(0, 6).map((stat) => (
                            <div
                                key={stat.label}
                                className="rounded-xl border-2 border-black bg-[#FAF6EE] px-2.5 py-2 text-center"
                            >
                                <p className="text-xs font-black text-black">{stat.value}</p>
                                <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-neutral-600">
                                    {stat.label}
                                </p>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="mt-4 rounded-xl border-2 border-black bg-[#FAF6EE] px-3.5 py-2.5 text-xs font-bold text-neutral-700">
                        Live telemetry snapshot: <span className="font-black text-black">{selectedMeta.sampleStat}</span> · Synchronized via public profile handle without storing portal credentials.
                    </div>
                )}
            </div>
        </ExampleFrame>
    );
}

const subscribeReducedMotion = (callback: () => void) => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => {};
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", callback);
    return () => mq.removeEventListener("change", callback);
};

const getReducedMotionSnapshot = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
        : false;

function usePrefersReducedMotion(): boolean {
    return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, () => false);
}

function PersonalProfileAndProjectsPreview() {
    const cardContainerRef = useRef<HTMLDivElement>(null);
    const [cardContainerWidth, setCardContainerWidth] = useState(740);
    const [cardFace, setCardFace] = useState<CardFace>("front");
    const [themeId, setThemeId] = useState<CardThemeId>("indigo");

    const [activeProjectIndex, setActiveProjectIndex] = useState(0);
    const [isPlaying, setIsPlaying] = useState(true);
    const [isHoveringCarousel, setIsHoveringCarousel] = useState(false);
    const [isFocusPaused, setIsFocusPaused] = useState(false);
    const prefersReducedMotion = usePrefersReducedMotion();
    const [modalProject, setModalProject] = useState<ProjectItem | null>(null);

    useEffect(() => {
        const el = cardContainerRef.current;
        if (!el || typeof ResizeObserver === "undefined") return;
        const update = () => {
            if (el.clientWidth > 0) setCardContainerWidth(el.clientWidth);
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (!isPlaying || isHoveringCarousel || isFocusPaused || Boolean(modalProject) || prefersReducedMotion) {
            return;
        }
        const timer = window.setInterval(() => {
            setActiveProjectIndex((prev) => (prev + 1) % demoProjects.length);
        }, PROJECT_ROTATION_MS);
        return () => window.clearInterval(timer);
    }, [isPlaying, isHoveringCarousel, isFocusPaused, modalProject, prefersReducedMotion]);

    const cardScale = Math.min(Math.max(cardContainerWidth - 8, 280) / 1200, 1);
    const activeTheme = CARD_THEMES[themeId] ?? CARD_THEMES.indigo;
    const currentProject = demoProjects[activeProjectIndex] ?? demoProjects[0];

    const stepProject = (delta: number) => {
        setActiveProjectIndex((prev) => (prev + delta + demoProjects.length) % demoProjects.length);
    };

    return (
        <div className="space-y-6">
            {/* Demo Personal Profile & Interactive 3D Digital Developer Card */}
            <ExampleFrame
                title="Live Personal Developer Profile & 3D Digital Card"
                badge="@Vineet-Chandel"
                subtitle="Rendered from the exact Public Profile & Card Studio components"
            >
                <div className="space-y-4">
                    {/* Profile Header Block */}
                    <div className="rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0px_#000] sm:p-5">
                        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                            <div className="flex items-start gap-3.5">
                                <img
                                    src={demoPublicProfile.avatarUrl || demoPublicProfile.photoUrl || ""}
                                    alt={`${demoPublicProfile.displayName} avatar`}
                                    className="h-16 w-16 shrink-0 rounded-2xl border-2 border-black object-cover shadow-[3px_3px_0px_#000]"
                                />
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="text-lg font-semibold text-black sm:text-xl">
                                            {demoPublicProfile.displayName}
                                        </h3>
                                        <span className="rounded-full border border-black bg-[#DDF8CB] px-2.5 py-0.5 text-[10px] font-black text-black">
                                            @{demoPublicProfile.username}
                                        </span>
                                        {demoPublicProfile.isOpenToWork ? (
                                            <span className="inline-flex items-center gap-1 rounded-full border border-black bg-[#FFF0B8] px-2.5 py-0.5 text-[10px] font-black text-black">
                                                <Briefcase className="h-3 w-3" aria-hidden="true" />
                                                Open to Work
                                            </span>
                                        ) : null}
                                    </div>
                                    <p className="mt-1 text-xs font-extrabold text-neutral-800 sm:text-sm">
                                        {demoPublicProfile.headline}
                                    </p>
                                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs font-bold text-neutral-600">
                                        {demoPublicProfile.location ? (
                                            <span className="inline-flex items-center gap-1">
                                                <MapPin className="h-3.5 w-3.5 text-black" aria-hidden="true" />
                                                {demoPublicProfile.location}
                                            </span>
                                        ) : null}
                                        <span className="inline-flex items-center gap-1">
                                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                                            {demoStats.totalSolved.toLocaleString()}+ Verified Problems
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                            <Terminal className="h-3.5 w-3.5 text-black" aria-hidden="true" />
                                            {demoGithubStats.publicRepos} Public Repositories
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                <Link to={`/profile/u/${demoPublicProfile.username}`} className={primaryButtonClass}>
                                    <span>Open Full Demo Profile</span>
                                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </Link>
                            </div>
                        </div>

                        {demoPublicProfile.bio ? (
                            <p className="mt-3 text-xs font-medium leading-relaxed text-neutral-700 sm:text-sm">
                                {demoPublicProfile.bio}
                            </p>
                        ) : null}

                        {demoPublicProfile.skills && demoPublicProfile.skills.length > 0 ? (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                                {demoPublicProfile.skills.slice(0, 10).map((skill) => (
                                    <span
                                        key={skill}
                                        className="rounded-lg border border-black/30 bg-[#FAF6EE] px-2.5 py-0.5 text-[11px] font-bold text-black"
                                    >
                                        {skill}
                                    </span>
                                ))}
                            </div>
                        ) : null}
                    </div>

                    {/* Digital Card Studio Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-black bg-white px-3.5 py-2.5 shadow-[3px_3px_0px_#000]">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-black uppercase tracking-wider text-neutral-600">
                                Card Theme:
                            </span>
                            {(Object.keys(CARD_THEMES) as CardThemeId[]).map((id) => {
                                const theme = CARD_THEMES[id];
                                const active = id === themeId;
                                return (
                                    <button
                                        key={id}
                                        type="button"
                                        onClick={() => setThemeId(id)}
                                        aria-pressed={active}
                                        className={`inline-flex items-center gap-1.5 rounded-lg border-2 border-black px-2.5 py-1 text-[11px] font-black transition-all ${
                                            active ? "bg-black text-white" : "bg-[#FAF6EE] text-black hover:bg-white"
                                        }`}
                                    >
                                        <span
                                            className="h-2.5 w-2.5 rounded-full border border-black/40"
                                            style={{ backgroundColor: theme.accentColor }}
                                        />
                                        <span>{theme.name.split(" ")[0]}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <button
                            type="button"
                            onClick={() => setCardFace((prev) => (prev === "front" ? "back" : "front"))}
                            className="inline-flex items-center gap-1.5 rounded-xl border-2 border-black bg-[#FFF0B8] px-3 py-1.5 text-xs font-black text-black shadow-[2px_2px_0px_#000] hover:bg-[#ffe899]"
                        >
                            <FlipHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Flip Card ({cardFace === "front" ? "View Back QR" : "View Front"})</span>
                        </button>
                    </div>

                    {/* Exact LinkedInCard 3D Flippable Showcase */}
                    <div ref={cardContainerRef} className="w-full overflow-hidden">
                        <div
                            className="mx-auto"
                            style={{
                                width: Math.round(1200 * cardScale),
                                height: Math.round(627 * cardScale),
                                perspective: "1800px",
                            }}
                        >
                            <div
                                style={{
                                    width: 1200,
                                    height: 627,
                                    transform: `scale(${cardScale})`,
                                    transformOrigin: "top left",
                                }}
                            >
                                <div
                                    className="relative h-full w-full transition-transform duration-700 motion-reduce:transition-none [transform-style:preserve-3d]"
                                    style={{
                                        transform: cardFace === "back" ? "rotateY(180deg)" : "rotateY(0deg)",
                                    }}
                                >
                                    <div className="absolute inset-0 overflow-hidden rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] [backface-visibility:hidden]">
                                        <LinkedInCard
                                            user={demoUser}
                                            stats={demoStats}
                                            coderType={demoCoderType}
                                            topPlatforms={demoTopPlatforms}
                                            allConnectedPlatforms={demoAllConnectedPlatforms}
                                            githubStats={demoGithubStats}
                                            includeGitHub={true}
                                            theme={activeTheme}
                                            face="front"
                                            publicProfileUrl={demoPublicProfileUrl}
                                            connectedPortals={demoConnectedPortals}
                                            topContests={demoTopContests}
                                            showSocialLinks={false}
                                            animate={false}
                                        />
                                    </div>
                                    <div className="absolute inset-0 overflow-hidden rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] [backface-visibility:hidden] [transform:rotateY(180deg)]">
                                        <LinkedInCard
                                            user={demoUser}
                                            stats={demoStats}
                                            coderType={demoCoderType}
                                            topPlatforms={demoTopPlatforms}
                                            allConnectedPlatforms={demoAllConnectedPlatforms}
                                            githubStats={demoGithubStats}
                                            includeGitHub={true}
                                            theme={activeTheme}
                                            face="back"
                                            publicProfileUrl={demoPublicProfileUrl}
                                            connectedPortals={demoConnectedPortals}
                                            topContests={demoTopContests}
                                            showSocialLinks={false}
                                            animate={false}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </ExampleFrame>

            {/* Auto-Rotating Flagship Project Card (1 project at a time, changes every 4.5s) */}
            <ExampleFrame
                title="Flagship Project Spotlight (1 Project at a Time)"
                badge={`Project 0${activeProjectIndex + 1} / 0${demoProjects.length}`}
                subtitle={
                    prefersReducedMotion
                        ? "Manual step mode (Reduced Motion active)"
                        : isPlaying && !isHoveringCarousel && !isFocusPaused && !modalProject
                        ? "Auto-rotates every 4.5s · Hover or pause to inspect"
                        : "Paused for inspection"
                }
            >
                <div
                    role="region"
                    aria-roledescription="carousel"
                    aria-label="Flagship Personal Projects Showcase"
                    onMouseEnter={() => setIsHoveringCarousel(true)}
                    onMouseLeave={() => setIsHoveringCarousel(false)}
                    onFocusCapture={() => setIsFocusPaused(true)}
                    onBlurCapture={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            setIsFocusPaused(false);
                        }
                    }}
                    className="space-y-4"
                >
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-black bg-white px-3.5 py-2.5 shadow-[3px_3px_0px_#000]">
                        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Choose flagship project">
                            {demoProjects.map((project, idx) => {
                                const active = idx === activeProjectIndex;
                                return (
                                    <button
                                        key={project.id}
                                        type="button"
                                        onClick={() => setActiveProjectIndex(idx)}
                                        aria-current={active ? "true" : undefined}
                                        className={`inline-flex items-center gap-1.5 rounded-xl border-2 border-black px-3 py-1 text-xs font-black transition-all ${
                                            active
                                                ? "bg-[#DDF8CB] text-black shadow-[2px_2px_0px_#000]"
                                                : "bg-[#FAF6EE] text-neutral-700 hover:bg-white hover:text-black"
                                        }`}
                                    >
                                        <span>0{idx + 1}</span>
                                        <span className="hidden sm:inline max-w-[140px] truncate">{project.title}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setIsPlaying((p) => !p)}
                                aria-label={isPlaying ? "Pause automatic project rotation" : "Resume automatic project rotation"}
                                className="inline-flex h-8 items-center gap-1.5 rounded-xl border-2 border-black bg-[#FAF6EE] px-2.5 text-xs font-black text-black hover:bg-[#FFF0B8]"
                            >
                                {isPlaying ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
                                <span>{isPlaying ? "Pause" : "Play"}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => stepProject(-1)}
                                aria-label="Previous project"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border-2 border-black bg-white text-black hover:bg-[#FAF6EE]"
                            >
                                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={() => stepProject(1)}
                                aria-label="Next project"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border-2 border-black bg-white text-black hover:bg-[#FAF6EE]"
                            >
                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                        </div>
                    </div>

                    <div className="mx-auto max-w-xl" aria-live="off">
                        <ProjectCard
                            key={currentProject.id}
                            project={currentProject}
                            isManageMode={false}
                            onViewDetails={(proj) => setModalProject(proj)}
                        />
                    </div>
                </div>
            </ExampleFrame>

            <ConnectedAccountsSection
                platforms={demoPublicProfile.platforms}
                connectedPortals={demoConnectedPortals}
            />

            <ProjectDetailModal
                isOpen={Boolean(modalProject)}
                onClose={() => setModalProject(null)}
                project={modalProject}
            />
        </div>
    );
}

function PersonalResumePreview() {
    return (
        <ExampleFrame
            title="Live Resume Intelligence Report"
            badge="7 Deterministic Dimensions"
            subtitle="Rendered from the exact ResumeAnalyzerView workspace component"
        >
            <div className="max-h-[780px] overflow-y-auto rounded-2xl border-2 border-black bg-[#FAF6EE] p-3 sm:p-4">
                <ResumeAnalyzerView report={guideSampleResumeReport} isAnalyzing={false} />
            </div>
        </ExampleFrame>
    );
}

function PersonalRankingsPreview() {
    return (
        <div className="space-y-6">
            <ExampleFrame
                title="Global & College Leaderboards"
                badge="Landing Showcase Component"
                subtitle="Full-fledged LeaderboardShowcase component with live mock divisions"
            >
                <div className="overflow-hidden rounded-2xl border-2 border-black bg-white shadow-[3px_3px_0px_#000]">
                    <LeaderboardShowcase embedded />
                </div>
            </ExampleFrame>

            <ExampleFrame
                title="Live Contest Calendar & Platform Schedule"
                badge="Landing Events Component"
                subtitle="Full-fledged interactive Events calendar with platform filters"
            >
                <div className="overflow-hidden rounded-2xl border-2 border-black bg-[#FAF6EE] shadow-[3px_3px_0px_#000]">
                    <Events embedded />
                </div>
            </ExampleFrame>
        </div>
    );
}

function PersonalPrivacyMatrix() {
    const [mode, setMode] = useState<"public" | "private">("public");

    return (
        <ExampleFrame
            title="Interactive Visibility & Data Gating Control"
            badge={mode === "public" ? "Public Mode Active" : "Private Mode Active"}
            subtitle="Switch modes to inspect how Orbix enforces privacy across surfaces"
        >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div role="tablist" aria-label="Profile visibility mode" className="inline-flex rounded-xl border-2 border-black bg-white p-1 shadow-[3px_3px_0px_#000]">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === "public"}
                        onClick={() => setMode("public")}
                        className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-black transition-all ${
                            mode === "public" ? "bg-[#DDF8CB] text-black border border-black" : "text-neutral-600 hover:text-black"
                        }`}
                    >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Public Profile Mode</span>
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === "private"}
                        onClick={() => setMode("private")}
                        className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-black transition-all ${
                            mode === "private" ? "bg-black text-white" : "text-neutral-600 hover:text-black"
                        }`}
                    >
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Private Profile Mode</span>
                    </button>
                </div>

                <span className="inline-flex items-center gap-1.5 rounded-xl border-2 border-black bg-white px-3 py-1.5 text-xs font-black text-black">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{mode === "public" ? "Indexed & Shareable" : "Strict Privacy Shield Enforced"}</span>
                </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
                {PRIVACY_MATRIX_ROWS.map((row) => (
                    <div
                        key={row.surface}
                        className="rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0px_#000]"
                    >
                        <p className="text-xs font-black uppercase tracking-wider text-neutral-600">{row.surface}</p>
                        <p className="mt-2 text-sm font-bold leading-relaxed text-black">
                            {mode === "public" ? row.publicState : row.privateState}
                        </p>
                    </div>
                ))}
            </div>
        </ExampleFrame>
    );
}

function PersonalDiscoveryPreview() {
    const [selectedClubNote, setSelectedClubNote] = useState(false);

    return (
        <ExampleFrame
            title="Verified Club Discovery & Earned Event Credential"
            badge="Explore + Certificate Wallet"
            subtitle="Exact ClubCard component paired with a SHA-256 participant pass"
        >
            <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
                <div>
                    <ClubCard
                        club={guideSampleClubCard}
                        showCampusName
                        onSelect={() => setSelectedClubNote((prev) => !prev)}
                    />
                    {selectedClubNote ? (
                        <div className="mt-2 rounded-xl border-2 border-black bg-white px-3.5 py-2 text-xs font-bold text-black shadow-[2px_2px_0px_#000]">
                            Preview action triggered for <span className="font-black">{guideSampleClubCard.name}</span> — on the live Clubs directory this opens upcoming events, core team leads, and verified club credibility metrics.
                        </div>
                    ) : null}
                </div>

                <div className="flex flex-col justify-between rounded-2xl border-2 border-black bg-white p-4 shadow-[4px_4px_0px_#000]">
                    <div>
                        <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-black bg-[#EAE0FF] px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-black">
                                <Award className="h-3 w-3" aria-hidden="true" />
                                Verifiable Credential
                            </span>
                            <span className="rounded-full border border-emerald-700 bg-[#DDF8CB] px-2 py-0.5 text-[10px] font-black text-emerald-900">
                                VALIDATED
                            </span>
                        </div>
                        <h3 className="mt-3 text-base font-semibold text-black">AWS Cloud Immersion Day · Winner</h3>
                        <p className="mt-1 text-xs font-bold text-neutral-600">
                            Issued by AWS Student Working Group PSIT · Verified AISHE Club
                        </p>

                        <div className="mt-4 space-y-2 rounded-xl border-2 border-black bg-[#FAF6EE] p-3 font-mono text-[11px]">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-neutral-600">Code:</span>
                                <span className="font-black text-black">ORBIX-CERT-2026-8841</span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-neutral-600">Recipient:</span>
                                <span className="font-black text-black">@Vineet-Chandel</span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-neutral-600">Digest:</span>
                                <span className="font-black text-black">sha256:9f4a...c812e</span>
                            </div>
                        </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-black/10">
                        <Link to="/verify" className={primaryButtonClass}>
                            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Inspect Public /verify Lookup</span>
                        </Link>
                    </div>
                </div>
            </div>
        </ExampleFrame>
    );
}

function ClubEventPortalPreview() {
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [showOpsDrawer, setShowOpsDrawer] = useState(false);
    const activeEvent = guideClubEvents[selectedIndex] ?? guideClubEvents[0];

    return (
        <ExampleFrame
            title="An Event in the Club Portal"
            badge="Live EventCard Component"
            subtitle="Switch between Campus Exclusive and Pan-India event scopes"
        >
            <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div role="tablist" aria-label="Club event sample scope" className="inline-flex flex-wrap gap-2">
                        {guideClubEvents.map((ev, idx) => {
                            const active = idx === selectedIndex;
                            return (
                                <button
                                    key={ev.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    onClick={() => setSelectedIndex(idx)}
                                    className={`inline-flex items-center gap-2 rounded-xl border-2 border-black px-3.5 py-2 text-xs font-black transition-all ${
                                        active
                                            ? "bg-[#EAE0FF] text-black shadow-[3px_3px_0px_#000]"
                                            : "bg-white text-neutral-700 hover:bg-neutral-50 shadow-[2px_2px_0px_#000]"
                                    }`}
                                >
                                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>{ev.scope === "PAN_INDIA" ? "Pan-India National Sprint" : "Campus Exclusive Workshop"}</span>
                                </button>
                            );
                        })}
                    </div>

                    <span className="rounded-xl border-2 border-black bg-white px-3 py-1.5 text-[11px] font-black text-black">
                        {activeEvent.registrationsCount ?? 0} Registrations · {activeEvent.attendeesCount ?? 0} Checked In
                    </span>
                </div>

                <div className="mx-auto max-w-2xl">
                    <EventCard
                        event={adaptClubEvent(activeEvent, { name: "Club Portal" })}
                        onSelectEvent={() => setShowOpsDrawer((prev) => !prev)}
                        organizer={{ ...clubEventOrganizerOptions(activeEvent), actionLabel: showOpsDrawer ? "Hide Club Ops Drawer" : "Inspect Event Workflow", footerSubtitle: "Roster, Form Builder, QR Scanner & Certificate Studio" }}
                    />
                </div>

                {showOpsDrawer ? (
                    <div className="mx-auto max-w-2xl rounded-2xl border-2 border-black bg-white p-4 shadow-[4px_4px_0px_#000]">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-2.5">
                            <p className="text-xs font-black uppercase tracking-wider text-black">
                                Club Portal Event Operations · {activeEvent.title}
                            </p>
                            <span className="rounded-full border border-black bg-[#DDF8CB] px-2.5 py-0.5 text-[10px] font-black text-black">
                                {activeEvent.status}
                            </span>
                        </div>
                        <div className="mt-3 grid gap-3 sm:grid-cols-3 text-xs">
                            <div className="rounded-xl border-2 border-black bg-[#FAF6EE] p-3">
                                <p className="font-black text-black">1. Form Builder & Arena</p>
                                <p className="mt-1 font-medium text-neutral-700">
                                    Custom fields, {activeEvent.minTeamSize ?? 1}–{activeEvent.maxTeamSize ?? 4} member teams, and AISHE campus eligibility checks.
                                </p>
                            </div>
                            <div className="rounded-xl border-2 border-black bg-[#FAF6EE] p-3">
                                <p className="font-black text-black">2. QR Gate & Attendance</p>
                                <p className="mt-1 font-medium text-neutral-700">
                                    Scan individual or team QR passes at venue doors with real-time organizer audit logs.
                                </p>
                            </div>
                            <div className="rounded-xl border-2 border-black bg-[#FAF6EE] p-3">
                                <p className="font-black text-black">3. Certificate Studio</p>
                                <p className="mt-1 font-medium text-neutral-700">
                                    Design templates and mint SHA-256 verified winner and participant credentials in bulk.
                                </p>
                            </div>
                        </div>
                    </div>
                ) : null}
            </div>
        </ExampleFrame>
    );
}

function ClubWorkspacePreview() {
    return (
        <ExampleFrame
            title="Live 0–100 Bayesian Club Credibility Standing"
            badge="AWS SWG PSIT · Exceptional Tier"
            subtitle="Rendered from the exact ClubCredibilityOverviewCard component"
        >
            <ClubCredibilityOverviewCard snapshot={guideClubCredibilitySnapshot} />
        </ExampleFrame>
    );
}

function CreatorProfilePreview() {
    return (
        <ExampleFrame
            title="Verified Educator Profile Showcase"
            badge="Creator Studio"
            subtitle="Rendered from the exact EducatorProfileCard component"
        >
            <EducatorProfileCard
                profile={guideCreatorProfile}
                preview
                stats={{ publishedNotes: 6, listedFolders: 2, totalLikes: 142 }}
            />
        </ExampleFrame>
    );
}

function PublishingPreview() {
    const [step, setStep] = useState<(typeof notePublishingSteps)[number]>("Details");

    return (
        <ExampleFrame
            title="How Note Publishing & Moderation Works"
            badge="CatalogueEditorSteps"
            subtitle="Click any workflow stage to inspect its gate"
        >
            <CatalogueEditorSteps
                steps={notePublishingSteps}
                step={step}
                busy={false}
                canOpen={() => true}
                completed={(item) => notePublishingSteps.indexOf(item) < notePublishingSteps.indexOf(step)}
                onStep={setStep}
            />
            <div className="mt-4 rounded-2xl border-2 border-black bg-white p-3.5 text-sm font-bold text-black shadow-[3px_3px_0px_#000]">
                {publishingDetails[step]}
            </div>
        </ExampleFrame>
    );
}

function MarketplacePreview() {
    const title = "Graph Algorithms Field Notes";

    return (
        <ExampleFrame
            title="What Learners See in the Notes Marketplace"
            badge="Single Note & Folder Bundle"
            subtitle="Exact MarketplaceProductCard, NoteCover & CollectionCardArt components"
        >
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                <MarketplaceProductCard
                    to="/notes"
                    title={title}
                    description="Data Structures · Mira Rao"
                    price={4900}
                    action="Browse the marketplace"
                    visual={
                        <div className="grid h-28 place-items-center rounded-xl bg-[#E9E2FD] sm:h-36">
                            <NoteCover
                                note={{ title, subject: "Data Structures" }}
                                allowPreview={false}
                                compact
                                className="aspect-[3/4] h-[82%] rounded-sm shadow-[2px_3px_0_#0003] [container-type:inline-size]"
                            />
                        </div>
                    }
                />
                <MarketplaceProductCard
                    to="/notes"
                    title="Data Structures Study Pack"
                    description="Subject folder · Mira Rao"
                    kind="collection"
                    price={12900}
                    action="Browse the marketplace"
                    metadata="3 notes"
                    visual={
                        <div className="grid h-28 place-items-center overflow-hidden rounded-xl bg-[#EBF2DB] sm:h-36 [&>span]:!h-full">
                            <CollectionCardArt name="Data Structures" />
                        </div>
                    }
                />
            </div>
        </ExampleFrame>
    );
}

function TrustCredentialsPreview() {
    const [lookupCode, setLookupCode] = useState("ORBIX-CERT-2026-8841");

    return (
        <ExampleFrame
            title="Cryptographic Certificate Verification & Anti-Gaming Pipeline"
            badge="SHA-256 Registry"
            subtitle="Every credential issued by verified clubs maps to an immutable lookup record"
        >
            <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0px_#000]">
                    <p className="text-[11px] font-black uppercase tracking-wider text-neutral-600">
                        Instant Credential Validation Preview
                    </p>
                    <label htmlFor="guide-cert-code" className="mt-2 block text-xs font-black text-black">
                        Certificate ID
                    </label>
                    <div className="mt-1.5 flex gap-2">
                        <input
                            id="guide-cert-code"
                            type="text"
                            value={lookupCode}
                            onChange={(e) => setLookupCode(e.target.value)}
                            className="min-w-0 flex-1 rounded-xl border-2 border-black bg-[#FAF6EE] px-3 py-2 font-mono text-xs font-bold text-black focus:outline-none"
                        />
                        <button
                            type="button"
                            onClick={() => setLookupCode("ORBIX-CERT-2026-8841")}
                            className="rounded-xl border-2 border-black bg-[#FFF0B8] px-3 py-2 text-xs font-black text-black hover:bg-[#ffe899]"
                        >
                            Sample
                        </button>
                    </div>
                    <div className="mt-3 rounded-xl border-2 border-black bg-[#DDF8CB] p-3 text-xs">
                        <div className="flex items-center justify-between font-black text-black">
                            <span className="inline-flex items-center gap-1.5">
                                <ShieldCheck className="h-4 w-4 text-emerald-800" aria-hidden="true" />
                                Authentic Registry Record
                            </span>
                            <span>Verified</span>
                        </div>
                        <p className="mt-1 font-bold text-neutral-800">
                            Code <span className="font-mono">{lookupCode || "ORBIX-CERT-2026-8841"}</span> · Issued by AWS SWG PSIT (45,000+ AISHE Verified).
                        </p>
                    </div>
                </div>

                <div className="flex flex-col justify-between rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0px_#000]">
                    <div>
                        <p className="text-[11px] font-black uppercase tracking-wider text-neutral-600">
                            Anti-Gaming & Platform Safeguards
                        </p>
                        <ul className="mt-2.5 space-y-2 text-xs font-bold text-neutral-800">
                            <li className="flex items-start gap-2">
                                <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-black" aria-hidden="true" />
                                <span>Deterministic Concave Curves: Orbix Score prevents single-platform spam or stat farming.</span>
                            </li>
                            <li className="flex items-start gap-2">
                                <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-black" aria-hidden="true" />
                                <span>3-Invite Cooldown & Idempotent Shares: Public likes and share counters deduplicate repeat clicks.</span>
                            </li>
                        </ul>
                    </div>
                    <div className="mt-4">
                        <Link to="/verify" className={primaryButtonClass}>
                            <span>Verify Any Certificate Live</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                    </div>
                </div>
            </div>
        </ExampleFrame>
    );
}

export function OrbixGuideTopicPreview({ id }: { id: string }) {
    switch (id) {
        case "personal-platforms":
            return <PersonalPlatformsPreview />;
        case "personal-profile":
            return <PersonalProfileAndProjectsPreview />;
        case "personal-resume":
            return <PersonalResumePreview />;
        case "personal-rankings":
            return <PersonalRankingsPreview />;
        case "personal-privacy":
            return <PersonalPrivacyMatrix />;
        case "personal-discovery":
            return <PersonalDiscoveryPreview />;
        case "community-events":
            return <ClubEventPortalPreview />;
        case "community-workspace":
            return <ClubWorkspacePreview />;
        case "creator-workspace":
            return <CreatorProfilePreview />;
        case "creator-publishing":
            return <PublishingPreview />;
        case "marketplace-notes":
            return <MarketplacePreview />;
        case "trust-credentials":
            return <TrustCredentialsPreview />;
        default:
            return null;
    }
}
