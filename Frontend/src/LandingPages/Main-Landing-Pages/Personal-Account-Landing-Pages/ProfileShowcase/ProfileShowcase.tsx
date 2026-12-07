import { useEffect, useId, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
    Repeat,
    Code2,
    GitBranch,
    Briefcase,
    Mail,
    MapPin,
    ExternalLink,
    CreditCard,
    FileText,
    Download,
    Eye,
    ShieldAlert,
    FolderKanban,
    ArrowRight,
    X,
} from "lucide-react";
import { ProjectCard } from "../../../../components/projects/ProjectCard";
import { ConnectButton } from "../../../../components/ConnectButton";
import {
    demoPublicProfile,
    demoConnectedPortals,
    demoProjects,
    demoUnifiedSubmissions,
    demoPracticeAnalytics,
    demoBadgesData,
    demoContestsData,
    demoDevelopmentData,
    demoDevelopmentAnalytics,
} from "../../../../data/demoProfileData";
import { DEFAULT_AVATAR_URL } from "../../../../utils/avatarConstants";
import { LinkedInCard } from "../../../../app/Profile/CardStudio/LinkedInCard";
import { CARD_THEMES } from "../../../../app/Profile/CardStudio/types";
import { getPlatformIcon, sanitizePlatformUrl } from "../../../../utils/platformLinks";
import {
    aggregateCodingStats,
    getCoderType,
    resolveShowcasedPlatforms,
    resolveShowcasedContests,
    getAllConnectedPlatforms,
    extractGitHubStats,
} from "../../../../utils/cardStatsAggregator";
import { CodingSubmissionsView } from "../../../../app/Dashboard/CodingSubmissionsTable";
import { PracticeAnalyticsView } from "../../../../app/Dashboard/PracticeAnalytics/PracticeAnalyticsSection";
import { ContestPerformanceView } from "../../../../app/Dashboard/ContestPerformanceSection";
import { DevelopmentContributionsView } from "../../../../app/Dashboard/DevelopmentContributionsTable";
import { DevelopmentAnalyticsView } from "../../../../app/Dashboard/DevelopmentAnalytics/DevelopmentAnalyticsSection";
import { ConnectedAccountsSection } from "../../../../app/Profile/ConnectedAccountsSection";
import { getCleanDisplayHandle } from "../../../../app/Profile/profileShowcaseShared";

function StaticBioPreview({ bio }: { bio: string }) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const titleId = useId();

    return (
        <>
            <div className="relative max-h-[7rem] overflow-hidden">
                <p className="text-xs font-bold leading-relaxed text-neutral-800 whitespace-pre-wrap break-words">
                    {bio}
                </p>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-end items-end bg-gradient-to-b from-white/0 via-white/90 to-white pt-4">
                    <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-label="Read more of the biography"
                        onClick={() => dialogRef.current?.showModal()}
                        className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-black bg-white px-2 py-1 text-[11px] font-black text-black hover:bg-[#FAF6EE] focus-visible:outline focus-visible:outline-offset-[-2px] cursor-pointer"
                    >
                        Read more <ArrowRight aria-hidden="true" className="size-3" />
                    </button>
                </div>
            </div>
            <dialog
                ref={dialogRef}
                aria-labelledby={titleId}
                className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto overscroll-contain rounded-2xl border-2 border-black bg-white p-0 text-neutral-900"
                onClick={(event) => {
                    if (event.target === event.currentTarget) dialogRef.current?.close();
                }}
            >
                <div>
                    <header className="sticky top-0 flex items-center justify-between gap-3 border-b border-black/15 bg-white px-5 py-3 sm:px-6">
                        <h2 id={titleId} className="text-lg font-semibold">
                            Biography
                        </h2>
                        <button
                            type="button"
                            aria-label="Close biography"
                            onClick={() => dialogRef.current?.close()}
                            className="grid size-9 place-items-center rounded-lg border-2 border-black bg-white hover:bg-[#FAF6EE] cursor-pointer"
                        >
                            <X aria-hidden="true" className="size-4" />
                        </button>
                    </header>
                    <p className="whitespace-pre-wrap break-words px-5 py-4 text-sm leading-relaxed sm:px-6">{bio}</p>
                </div>
            </dialog>
        </>
    );
}

/**
 * Pure static-data developer profile showcase rendered inside the personal-account landing hero.
 * Reuses the exact public-profile presentation views without live API calls, Redux fetches, or auth shells.
 */
export function ProfileShowcase() {
    const profile = demoPublicProfile;
    const connectedPortals = demoConnectedPortals;
    const avatarSrc = profile.photoUrl || profile.avatarUrl || DEFAULT_AVATAR_URL;
    const publicProfileUrl = "https://orbix.dev/profile/u/Vineet-Chandel";

    const [cardFace, setCardFace] = useState<"front" | "back">("front");
    const [backMounted, setBackMounted] = useState(false);
    const [activeField, setActiveField] = useState<"practice" | "development" | "projects">("practice");
    const [connectRequested, setConnectRequested] = useState(false);

    const cardContainerRef = useRef<HTMLDivElement>(null);
    const [containerWidth, setContainerWidth] = useState<number>(0);

    useEffect(() => {
        let lastW = 0;
        let rafId: number | null = null;
        const updateWidth = () => {
            if (!cardContainerRef.current) return;
            const w = Math.round(cardContainerRef.current.clientWidth);
            if (w > 0 && Math.abs(w - lastW) >= 2) {
                lastW = w;
                setContainerWidth(w);
            }
        };
        const scheduleUpdate = () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(updateWidth);
        };

        updateWidth();
        window.addEventListener("resize", scheduleUpdate, { passive: true });
        return () => {
            window.removeEventListener("resize", scheduleUpdate);
            if (rafId !== null) cancelAnimationFrame(rafId);
        };
    }, []);

    const cardScale = Math.min(containerWidth / 1200, 1);

    const publishedProjects = useMemo(
        () => demoProjects.filter((p) => p.isPublished && (p.showOnProfile ?? true)),
        []
    );

    const stats = useMemo(() => aggregateCodingStats(connectedPortals), [connectedPortals]);
    const coderType = useMemo(() => getCoderType(stats.totalSolved, stats.contests), [stats.totalSolved, stats.contests]);
    const showcasedPlatforms = useMemo(
        () => resolveShowcasedPlatforms(connectedPortals, [], 3, false, profile.username),
        [connectedPortals, profile.username]
    );
    const showcasedContests = useMemo(
        () => resolveShowcasedContests([], connectedPortals, [], 3, profile.username),
        [connectedPortals, profile.username]
    );
    const allConnectedPlatforms = useMemo(() => getAllConnectedPlatforms(connectedPortals), [connectedPortals]);
    const githubStats = useMemo(
        () => extractGitHubStats(connectedPortals, profile.username),
        [connectedPortals, profile.username]
    );

    const displayLinks = useMemo(
        () => (Array.isArray(profile.links) ? profile.links.filter((l) => l && l.url && l.url.trim()).slice(0, 4) : []),
        [profile.links]
    );

    const prepareAndFlipCard = () => {
        setBackMounted(true);
        setCardFace((f) => (f === "front" ? "back" : "front"));
    };

    const contentWidth = "w-full max-w-[1600px] mx-auto";

    return (
        <div className="public-profile-page pb-4 embedded-showcase-container bg-[#FAF6EE] text-neutral-900 font-sans antialiased selection:bg-black selection:text-white">
            <main className="w-full min-w-0 px-2.5 xs:px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-4">
                {/* 3/4 Main Card + 1/4 Sidebar Card Section */}
                <div className={`${contentWidth} mb-10`}>
                    {/* Header Strip with Controls */}
                    <div className="w-full flex items-center justify-between mb-3 px-1 flex-wrap gap-2.5">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border-2 border-black shadow-[2px_2px_0px_#000] text-xs font-mono font-black uppercase tracking-wider text-black">
                                <span className="w-2 h-2 rounded-full bg-[#FFE566] border border-black" />
                                <span>Profile Card</span>
                            </span>
                        </div>

                        <div className="flex items-center gap-2.5">
                            <motion.button
                                type="button"
                                whileHover={{ scale: 1.03, y: -1 }}
                                whileTap={{ scale: 0.97 }}
                                onMouseEnter={() => setBackMounted(true)}
                                onFocus={() => setBackMounted(true)}
                                onClick={prepareAndFlipCard}
                                className="inline-flex items-center gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-full bg-black hover:bg-neutral-900 text-white text-xs sm:text-sm font-black border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] transition-all cursor-pointer"
                                title="Flip to view card back with QR code"
                            >
                                <Repeat className={`w-3.5 h-3.5 transition-transform duration-500 ${cardFace === "back" ? "rotate-180" : ""}`} />
                                <span>{cardFace === "front" ? "Flip To Back" : "Flip To Front"}</span>
                            </motion.button>
                        </div>
                    </div>

                    {/* Split Layout: 3/4 Main Card + 1/4 Details, Bio & Links Card */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                        {/* LEFT (3/4 Screen Width on Large Screens): Main Developer Card with 3D Flip Animation */}
                        <div ref={cardContainerRef} className="lg:col-span-9 flex flex-col justify-start items-center min-w-0 self-start">
                            <div
                                style={{ perspective: 1800, aspectRatio: containerWidth === 0 ? "1200 / 627" : undefined }}
                                className="w-full min-w-0 flex justify-center"
                            >
                                <motion.div
                                    className="relative cursor-pointer select-none"
                                    style={{
                                        width: 1200 * cardScale,
                                        height: 627 * cardScale,
                                        transformStyle: "preserve-3d",
                                    }}
                                    animate={{ rotateY: cardFace === "back" ? 180 : 0 }}
                                    transition={{ duration: 0.75, ease: [0.23, 1, 0.32, 1] }}
                                    onMouseEnter={() => setBackMounted(true)}
                                    onFocus={() => setBackMounted(true)}
                                    onClick={prepareAndFlipCard}
                                    role="button"
                                    tabIndex={0}
                                    aria-label="Flip Profile Card in 3D"
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            prepareAndFlipCard();
                                        }
                                    }}
                                >
                                    {/* Front Face */}
                                    <div
                                        className="absolute inset-0 w-full h-full rounded-[24px] sm:rounded-[32px] overflow-hidden border-2 border-neutral-800 shadow-[6px_6px_0px_#000]"
                                        style={{
                                            backfaceVisibility: "hidden",
                                            WebkitBackfaceVisibility: "hidden",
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
                                            <LinkedInCard
                                                user={{
                                                    ...profile,
                                                    photoUrl: avatarSrc,
                                                }}
                                                stats={stats}
                                                coderType={coderType}
                                                topPlatforms={showcasedPlatforms}
                                                allConnectedPlatforms={allConnectedPlatforms}
                                                githubStats={githubStats}
                                                includeGitHub={false}
                                                theme={CARD_THEMES.indigo}
                                                face="front"
                                                publicProfileUrl={publicProfileUrl}
                                                connectedPortals={connectedPortals}
                                                topContests={showcasedContests}
                                                showSocialLinks={false}
                                                animate={false}
                                                staticOnly={true}
                                            />
                                        </div>
                                    </div>

                                    {/* Back Face (Mounted on hover/focus/flip to reduce initial landing DOM cost) */}
                                    {backMounted && (
                                        <div
                                            className="absolute inset-0 w-full h-full rounded-[24px] sm:rounded-[32px] overflow-hidden border-2 border-neutral-800 shadow-[6px_6px_0px_#000]"
                                            style={{
                                                backfaceVisibility: "hidden",
                                                WebkitBackfaceVisibility: "hidden",
                                                transform: "rotateY(180deg)",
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
                                                <LinkedInCard
                                                    user={{
                                                        ...profile,
                                                        photoUrl: avatarSrc,
                                                    }}
                                                    stats={stats}
                                                    coderType={coderType}
                                                    topPlatforms={showcasedPlatforms}
                                                    allConnectedPlatforms={allConnectedPlatforms}
                                                    githubStats={githubStats}
                                                    includeGitHub={false}
                                                    theme={CARD_THEMES.indigo}
                                                    face="back"
                                                    publicProfileUrl={publicProfileUrl}
                                                    connectedPortals={connectedPortals}
                                                    topContests={showcasedContests}
                                                    showSocialLinks={false}
                                                    animate={false}
                                                    staticOnly={true}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </motion.div>
                            </div>

                            {/* Smart Connected Links Strip */}
                            {displayLinks.length > 0 && (
                                <div
                                    style={{ width: Math.max(1200 * cardScale, 260), maxWidth: "100%" }}
                                    className="mt-6 sm:mt-8 w-full relative z-10"
                                >
                                    <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                                        {displayLinks.map((item, idx) => {
                                            const formattedUrl = sanitizePlatformUrl(item.url);
                                            const cleanHandle = getCleanDisplayHandle(item.url, item.label, item.platform);
                                            return (
                                                <motion.a
                                                    key={idx}
                                                    href={formattedUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    whileHover={{ y: -3, scale: 1.015 }}
                                                    whileTap={{ scale: 0.98, y: 0 }}
                                                    transition={{ type: "spring", stiffness: 450, damping: 25 }}
                                                    className="flex items-center justify-between gap-2.5 p-3 sm:p-4 rounded-xl bg-white hover:bg-[#FAF6EE] border-2 border-black text-black shadow-[3px_3px_0px_#000] hover:shadow-[4px_4px_0px_#000] transition-colors cursor-pointer group min-w-0"
                                                    title={formattedUrl}
                                                >
                                                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                                                        <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-[#FAF6EE] border-2 border-black flex items-center justify-center shrink-0 shadow-[1.5px_1.5px_0px_#000] group-hover:scale-105 group-hover:bg-[#FFE566] transition-all">
                                                            {getPlatformIcon(
                                                                item.platform || item.label || formattedUrl,
                                                                "w-4 h-4 sm:w-5 sm:h-5 shrink-0"
                                                            )}
                                                        </div>
                                                        <div className="min-w-0 text-left">
                                                            <span className="text-xs sm:text-sm font-black text-black block truncate tracking-tight">
                                                                {item.label || item.platform || "Link"}
                                                            </span>
                                                            <span className="text-[10px] sm:text-xs font-mono text-neutral-600 font-bold block truncate">
                                                                {cleanHandle}
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <ExternalLink className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-black group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform stroke-[2.5] shrink-0" />
                                                </motion.a>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* RIGHT (1/4 Screen Width on Large Screens): Bio, Location & Developer Info Card */}
                        <div className="lg:col-span-3 flex flex-col min-w-0">
                            <div className="w-full rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] p-3.5 xs:p-4 sm:p-5 md:p-6 flex flex-col lg:flex-1">
                                <div className="space-y-4">
                                    {/* Card Subheader */}
                                    <div className="flex items-center justify-between pb-3 border-b-2 border-black/15">
                                        <div className="flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-full bg-black border border-black" />
                                            <h3 className="text-xs font-semibold tracking-wider uppercase text-black">
                                                Developer Info
                                            </h3>
                                        </div>
                                        <span className="text-xs font-mono font-bold text-neutral-600 bg-[#FAF6EE] px-2 py-0.5 rounded-md border border-black/30">
                                            @{profile.username}
                                        </span>
                                    </div>

                                    {/* Developer Identity Block: Photo, Full Name, Headline */}
                                    <div className="flex items-center gap-3 pb-3 border-b-2 border-black/10">
                                        <div className="w-12 h-12 rounded-xl bg-[#FAF6EE] border-2 border-black shadow-[2px_2px_0px_#000] overflow-hidden shrink-0 flex items-center justify-center">
                                            <img
                                                src={avatarSrc}
                                                alt={profile.displayName || profile.username}
                                                className="w-full h-full object-cover object-center"
                                                decoding="async"
                                                referrerPolicy="no-referrer"
                                            />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <h4 className="text-sm font-semibold text-black truncate leading-tight">
                                                {profile.displayName}
                                            </h4>
                                            {profile.headline && (
                                                <p className="text-[11px] font-bold text-neutral-600 truncate mt-0.5">
                                                    {profile.headline}
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    {/* Headline */}
                                    {profile.headline && (
                                        <div>
                                            <span className="text-[10px] font-black uppercase tracking-wider text-black block mb-1">
                                                Headline
                                            </span>
                                            <p className="text-xs font-bold text-neutral-800 leading-snug">
                                                {profile.headline}
                                            </p>
                                        </div>
                                    )}

                                    {/* Bio */}
                                    <div>
                                        <span className="text-[10px] font-black uppercase tracking-wider text-black block mb-1">
                                            Bio
                                        </span>
                                        {profile.bio && <StaticBioPreview bio={profile.bio} />}
                                    </div>

                                    {/* Location */}
                                    {profile.location && (
                                        <div className="flex items-center gap-2 pt-1 text-xs font-bold text-black">
                                            <MapPin className="w-3.5 h-3.5 text-black stroke-[2.5] flex-shrink-0" />
                                            <span className="truncate">{profile.location}</span>
                                        </div>
                                    )}

                                    {/* Skills */}
                                    {profile.skills && profile.skills.length > 0 && (
                                        <div className="pt-1">
                                            <span className="text-[10px] font-black uppercase tracking-wider text-black block mb-1.5">
                                                Skills & Technologies
                                            </span>
                                            <div className="flex flex-wrap gap-1.5">
                                                {profile.skills.map((skill) => (
                                                    <span
                                                        key={skill}
                                                        className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-lg bg-[#FAF6EE] border-2 border-black text-[11px] sm:text-xs font-black text-black shadow-[1.5px_1.5px_0px_#000]"
                                                    >
                                                        {skill}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Status & Actions: Open to work & Hire me */}
                                    <div className="grid grid-cols-2 gap-2 pt-2 pb-0.5 border-t-2 border-black/15">
                                        <div
                                            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-white border-2 border-black text-black text-xs font-black shadow-[2px_2px_0px_#000] select-none"
                                            title="Open to Work"
                                        >
                                            <Briefcase className="w-3.5 h-3.5 text-black stroke-[2.5] flex-shrink-0" />
                                            <span className="truncate">Open to work</span>
                                        </div>

                                        <motion.button
                                            type="button"
                                            whileHover={{ y: -2, scale: 1.02 }}
                                            whileTap={{ scale: 0.98 }}
                                            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-black hover:bg-neutral-900 text-white text-xs font-black border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] transition-colors cursor-pointer"
                                            title={`Message ${profile.firstName}`}
                                        >
                                            <Mail className="w-3.5 h-3.5 text-white flex-shrink-0" />
                                            <span className="truncate">Hire me</span>
                                        </motion.button>
                                    </div>

                                    {/* Visitor Action Row: Pure local UI preview (no live relationship API) */}
                                    <div className="pt-2 pb-1 border-t-2 border-black/15 flex items-center justify-between gap-2">
                                        <div className="flex-1">
                                            <ConnectButton
                                                name={profile.displayName}
                                                size="md"
                                                fullWidth
                                                className="w-full"
                                                connecting={false}
                                                requested={connectRequested}
                                                animateConfirmation={true}
                                                onConnect={() => setConnectRequested(true)}
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            className="p-2 rounded-xl bg-white hover:bg-rose-50 text-neutral-600 hover:text-rose-600 border-2 border-black shadow-[2px_2px_0px_#000] cursor-pointer transition-colors"
                                            title="Block User"
                                            aria-label="Block User"
                                        >
                                            <ShieldAlert className="w-4 h-4 stroke-[2.5]" />
                                        </button>
                                    </div>

                                    {/* Get the card */}
                                    <div className="pt-1 pb-1">
                                        <motion.button
                                            type="button"
                                            whileHover={{ y: -2, scale: 1.01 }}
                                            whileTap={{ scale: 0.98 }}
                                            onClick={prepareAndFlipCard}
                                            className="w-full flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-black hover:bg-neutral-900 text-white text-xs sm:text-sm font-black border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] transition-colors cursor-pointer"
                                            title="Flip Developer Card"
                                        >
                                            <CreditCard className="w-3.5 h-3.5 text-white flex-shrink-0" />
                                            <span className="truncate">Get the card</span>
                                        </motion.button>
                                    </div>

                                    {/* Resume Row */}
                                    {profile.resumeUrl && (
                                        <div className="p-2.5 rounded-xl bg-[#FAF6EE] text-black flex items-center justify-between gap-2.5 border-2 border-black shadow-[2px_2px_0px_#000]">
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div className="w-7 h-7 rounded-lg bg-white border border-black text-black flex items-center justify-center flex-shrink-0 shadow-[1px_1px_0px_#000]">
                                                    <FileText className="w-3.5 h-3.5 stroke-[2.5]" />
                                                </div>
                                                <span className="text-xs font-black text-black tracking-tight">
                                                    Resume
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                                <a
                                                    href={profile.resumeUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-100 text-black text-[11px] font-black border border-black shadow-[1px_1px_0px_#000] transition-all cursor-pointer"
                                                    title="Preview Resume"
                                                >
                                                    <Eye className="w-3 h-3 stroke-[2.5]" />
                                                    <span>View</span>
                                                </a>
                                                <a
                                                    href={profile.resumeUrl}
                                                    download={profile.resumeFilename || "resume.pdf"}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="p-1.5 rounded-lg bg-white hover:bg-neutral-100 text-black text-[11px] border border-black shadow-[1px_1px_0px_#000] transition-all cursor-pointer"
                                                    title="Download PDF"
                                                >
                                                    <Download className="w-3 h-3 stroke-[2.5]" />
                                                </a>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* ========================================================================= */}
                {/* PRACTICE & DEVELOPMENT ACTIVITY & PERFORMANCE SECTION */}
                {/* ========================================================================= */}
                <section className={`${contentWidth} space-y-6`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-1">
                        <div>
                            <h2 className="text-xl sm:text-2xl font-semibold text-neutral-900 tracking-tight flex items-center gap-2">
                                <span>Activity & Performance</span>
                            </h2>
                            <p className="text-xs text-neutral-500 font-medium">
                                Multi-platform coding submissions, contest performance, and developer contributions.
                            </p>
                        </div>

                        {/* Interactive Dashboard Fields Switcher */}
                        <div className="w-full sm:w-auto flex items-center justify-between sm:justify-start p-1 sm:p-1.5 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] gap-1 overflow-x-auto no-scrollbar">
                            <motion.button
                                type="button"
                                whileHover={{ scale: 1.02 }}
                                whileTap={{ scale: 0.98 }}
                                onClick={() => setActiveField("practice")}
                                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                                    activeField === "practice"
                                        ? "bg-black text-white border-2 border-black shadow-[2px_2px_0px_#000]"
                                        : "text-neutral-700 hover:text-black hover:bg-[#FAF6EE] border-2 border-transparent"
                                }`}
                            >
                                <Code2 className="w-3.5 h-3.5 text-[#FFE566] stroke-[2.5]" />
                                <span>Practice</span>
                            </motion.button>

                            <motion.button
                                type="button"
                                whileHover={{ scale: 1.02 }}
                                whileTap={{ scale: 0.98 }}
                                onClick={() => setActiveField("development")}
                                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                                    activeField === "development"
                                        ? "bg-black text-white border-2 border-black shadow-[2px_2px_0px_#000]"
                                        : "text-neutral-700 hover:text-black hover:bg-[#FAF6EE] border-2 border-transparent"
                                }`}
                            >
                                <GitBranch className="w-3.5 h-3.5 text-[#a2ff86] stroke-[2.5]" />
                                <span>Development</span>
                            </motion.button>

                            {publishedProjects.length > 0 && (
                                <motion.button
                                    type="button"
                                    whileHover={{ scale: 1.02 }}
                                    whileTap={{ scale: 0.98 }}
                                    onClick={() => setActiveField("projects")}
                                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                                        activeField === "projects"
                                            ? "bg-black text-white border-2 border-black shadow-[2px_2px_0px_#000]"
                                            : "text-neutral-700 hover:text-black hover:bg-[#FAF6EE] border-2 border-transparent"
                                    }`}
                                >
                                    <FolderKanban className="w-3.5 h-3.5 text-[#60A5FA] stroke-[2.5]" />
                                    <span>Projects</span>
                                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold bg-[#a2ff86] text-black">
                                        {publishedProjects.length}
                                    </span>
                                </motion.button>
                            )}
                        </div>
                    </div>

                    <AnimatePresence mode="wait">
                        {activeField === "practice" && (
                            <motion.div
                                key="practice"
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -12 }}
                                transition={{ duration: 0.25, ease: "easeOut" }}
                                className="w-full space-y-6"
                            >
                                <CodingSubmissionsView
                                    connectedPortals={connectedPortals}
                                    remoteData={demoUnifiedSubmissions}
                                    isDemo={true}
                                    observeResize={false}
                                />
                                <PracticeAnalyticsView
                                    data={demoPracticeAnalytics}
                                    badgesData={demoBadgesData}
                                    staticBadges={true}
                                />
                                <ContestPerformanceView
                                    connectedPortals={connectedPortals}
                                    contestData={demoContestsData}
                                    username={profile.username}
                                    staticRecentContests={true}
                                />
                            </motion.div>
                        )}

                        {activeField === "development" && (
                            <motion.div
                                key="development"
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -12 }}
                                transition={{ duration: 0.25, ease: "easeOut" }}
                                className="w-full space-y-6"
                            >
                                <DevelopmentContributionsView
                                    connectedPortals={connectedPortals}
                                    remoteData={demoDevelopmentData}
                                    analyticsData={demoDevelopmentAnalytics}
                                    rawGhHandle={profile.username}
                                    staticCharts={true}
                                    observeResize={false}
                                />
                                <DevelopmentAnalyticsView
                                    data={demoDevelopmentAnalytics}
                                    githubHandle={profile.username}
                                />
                            </motion.div>
                        )}

                        {activeField === "projects" && publishedProjects.length > 0 && (
                            <motion.div
                                key="projects"
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -12 }}
                                transition={{ duration: 0.25, ease: "easeOut" }}
                                className="w-full space-y-6 mt-4 sm:mt-6"
                            >
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
                                    {publishedProjects.map((project) => (
                                        <ProjectCard
                                            key={project.id}
                                            project={project}
                                            isManageMode={false}
                                        />
                                    ))}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </section>

                {/* ========================================================================= */}
                {/* FLAGSHIP PROJECTS SHOWCASE */}
                {/* ========================================================================= */}
                {publishedProjects.length > 0 && activeField !== "projects" && (
                    <section
                        aria-label="Flagship Projects Showcase"
                        className={`${contentWidth} space-y-6 mt-14 sm:mt-20 pt-2`}
                    >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-1">
                            <div>
                                <h2 className="text-xl sm:text-2xl font-semibold text-neutral-900 tracking-tight flex items-center gap-2">
                                    <FolderKanban className="w-6 h-6 text-black stroke-[2.5]" />
                                    <span>Flagship Projects</span>
                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-[#a2ff86] text-black border border-black shadow-[1px_1px_0px_#000]">
                                        {publishedProjects.length} / 4 Showcased
                                    </span>
                                </h2>
                                <p className="text-xs text-neutral-500 font-medium">
                                    Curated engineering architectures, open-source repositories, and production systems.
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
                            {publishedProjects.map((project) => (
                                <ProjectCard
                                    key={project.id}
                                    project={project}
                                    isManageMode={false}
                                />
                            ))}
                        </div>
                    </section>
                )}

                {/* ========================================================================= */}
                {/* CONNECTED ACCOUNTS & OWNERSHIP VERIFICATION TRANSPARENCY */}
                {/* ========================================================================= */}
                <ConnectedAccountsSection
                    platforms={profile.platforms}
                    connectedPortals={connectedPortals}
                    className={`${contentWidth} mt-10 sm:mt-14`}
                />
            </main>
        </div>
    );
}

export default ProfileShowcase;
