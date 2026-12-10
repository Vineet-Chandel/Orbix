import type { RefObject } from "react";
import { motion } from "framer-motion";
import {
    Briefcase,
    Mail,
    MapPin,
    ExternalLink,
    CreditCard,
    FileText,
    Download,
    Eye,
    GraduationCap,
    Lock,
    ShieldAlert,
} from "lucide-react";
import { EnlargeableAvatar } from "../../components/media/EnlargeableAvatar";
import { RelationshipActionButton } from "../../components/RelationshipActionButton";
import { VerifiedBadge } from "../../components/VerifiedBadge";
import { LinkedInCard } from "./CardStudio/LinkedInCard";
import { CARD_THEMES } from "./CardStudio/types";
import { getPlatformIcon, sanitizePlatformUrl } from "../../utils/platformLinks";
import { MobileBioPreview, ProfileBioPreview, getCleanDisplayHandle } from "./profileShowcaseShared";
import type { PublicProfileData } from "../../utils/profileApi";
import type { RelationshipState } from "../../api/relationshipApi";
import type {
    AggregatedCodingStats,
    CoderTypeBadge,
    ConnectedPlatformBadge,
    GitHubCardStats,
    RankedContestPlatform,
    RankedPlatform,
} from "../../utils/cardStatsAggregator";

export interface ProfileLinkItem {
    label?: string;
    url: string;
    platform?: string;
}

export interface PublicProfileTopSectionProps {
    profile: PublicProfileData;
    avatarSrc: string;
    stats: AggregatedCodingStats;
    coderType: CoderTypeBadge;
    showcasedPlatforms: RankedPlatform[];
    allConnectedPlatforms: ConnectedPlatformBadge[];
    showcasedContests: RankedContestPlatform[];
    githubStats: GitHubCardStats;
    connectedPortals: Record<string, unknown>;
    profilePageUrl: string;
    displayLinks: ProfileLinkItem[];
    contentWidth: string;
    inExplore: boolean;
    containerWidth: number;
    cardScale: number;
    cardFace: "front" | "back";
    cardContainerRef: RefObject<HTMLDivElement | null>;
    developerInfoRef: RefObject<HTMLDivElement | null>;
    onFlipCard: () => void;
    onOpenCardModal: () => void;
    onOpenHireModal: () => void;
    onOpenResumePreview: () => void;
    onBlockUser: () => void;
    onRelationshipStateChange?: () => void;
}

/**
 * Top developer profile section above Activity & Performance:
 * - Responsive desktop split view (8-column 3D Orbix Card + 4-column Developer Info sidebar)
 * - Unified mobile/tablet card architecture (< lg) with Hero & Stats card + About & Skills card
 * - Preserves private profile mode when isPublic === false && !isOwner
 */
export function PublicProfileTopSection({
    profile,
    avatarSrc,
    stats,
    coderType,
    showcasedPlatforms,
    allConnectedPlatforms,
    showcasedContests,
    githubStats,
    connectedPortals,
    profilePageUrl,
    displayLinks,
    contentWidth,
    inExplore,
    containerWidth,
    cardScale,
    cardFace,
    cardContainerRef,
    developerInfoRef,
    onFlipCard,
    onOpenCardModal,
    onOpenHireModal,
    onOpenResumePreview,
    onBlockUser,
    onRelationshipStateChange,
}: PublicProfileTopSectionProps) {
    const displayFullName =
        profile.displayName || `${profile.firstName || ""} ${profile.lastName || ""}`.trim() || profile.username;
    const relationshipPayload = (
        profile as PublicProfileData & {
            relationship?: { state?: RelationshipState } & Record<string, unknown>;
        }
    ).relationship;
    const trimmedBio = (profile.bio || "").trim();
    const hasBio = trimmedBio.length > 0;
    const isPrivateVisitorView = profile.isPublic === false && !profile.isOwner;
    const collegeGeo = [profile.college?.city, profile.college?.state].filter(Boolean).join(", ");
    const collegeSubtitle = [
        collegeGeo,
        profile.college?.aisheCode ? `AISHE: ${profile.college.aisheCode}` : "",
    ]
        .filter(Boolean)
        .join(" • ");
    const HeroNameTag: "h1" | "h2" = inExplore ? "h2" : "h1";
    const canShowStatusActions = profile.isPublic !== false && Boolean(profile.isOpenToWork || profile.isHireable);
    const canShowResume = Boolean(profile.isPublic !== false && profile.resumeUrl && profile.isResumePublic !== false);
    const hasSkills = Boolean(profile.skills && profile.skills.length > 0);
    const showMobileAboutCard =
        !profile.isOwner ||
        hasBio ||
        Boolean(profile.college) ||
        hasSkills ||
        canShowStatusActions ||
        canShowResume;

    const renderSkillsPills = () =>
        hasSkills ? (
            <div className="flex flex-wrap gap-1.5">
                {profile.skills!.map((skill) => (
                    <span
                        key={skill}
                        className="px-2.5 py-1 rounded-lg border-[1.5px] border-black bg-[#FAF8F5] text-xs font-semibold text-black"
                    >
                        {skill}
                    </span>
                ))}
            </div>
        ) : null;

    const renderStatusActions = () =>
        canShowStatusActions ? (
            <div className="grid grid-cols-2 gap-2 pt-2.5 border-t-2 border-black/15">
                {profile.isOpenToWork && (
                    <div
                        className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-white border-2 border-black text-black text-xs font-black shadow-[2px_2px_0px_#000] select-none ${
                            !profile.isHireable ? "col-span-2" : ""
                        }`}
                        title="Open to Work"
                    >
                        <Briefcase className="w-3.5 h-3.5 text-black stroke-[2.5] shrink-0" />
                        <span className="truncate">Open to work</span>
                    </div>
                )}

                {profile.isHireable && (
                    <motion.button
                        type="button"
                        whileHover={{ y: -2, scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={onOpenHireModal}
                        className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-black hover:bg-neutral-900 text-white text-xs font-black border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] transition-colors cursor-pointer ${
                            !profile.isOpenToWork ? "col-span-2" : ""
                        }`}
                        title={`Message ${profile.firstName || profile.displayName}`}
                    >
                        <Mail className="w-3.5 h-3.5 text-white shrink-0" />
                        <span className="truncate">Hire me</span>
                    </motion.button>
                )}
            </div>
        ) : null;

    const renderResumeRow = () =>
        canShowResume ? (
            <div className="p-2.5 rounded-xl bg-[#FAF8F5] text-black flex items-center justify-between gap-2.5 border-2 border-black">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white border border-black text-black flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4 stroke-[2.5]" />
                    </div>
                    <span className="text-xs font-black text-black tracking-tight">Resume</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    <motion.button
                        type="button"
                        whileHover={{ scale: 1.03 }}
                        whileTap={{ scale: 0.97 }}
                        onClick={onOpenResumePreview}
                        className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-100 text-black text-xs font-black border border-black transition-colors cursor-pointer"
                        title="Preview Resume"
                    >
                        <Eye className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>View</span>
                    </motion.button>
                    <motion.a
                        href={profile.resumeUrl!}
                        download={profile.resumeFilename || "resume.pdf"}
                        target="_blank"
                        rel="noopener noreferrer"
                        whileHover={{ scale: 1.03 }}
                        whileTap={{ scale: 0.97 }}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center p-1.5 rounded-lg bg-white hover:bg-neutral-100 text-black border border-black transition-colors cursor-pointer"
                        title="Download PDF"
                    >
                        <Download className="w-4 h-4 stroke-[2.5]" />
                    </motion.a>
                </div>
            </div>
        ) : null;

    const renderConnectedLinks = (wrapperClassName: string) =>
        displayLinks.length > 0 ? (
            <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.1 }}
                className={wrapperClassName}
            >
                <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                    {displayLinks.map((item, idx) => {
                        const formattedUrl = sanitizePlatformUrl(item.url);
                        const cleanHandle = getCleanDisplayHandle(item.url, item.label, item.platform);
                        return (
                            <motion.a
                                key={idx}
                                href={formattedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                whileHover={{ y: -2 }}
                                whileTap={{ scale: 0.98 }}
                                transition={{ type: "spring", stiffness: 450, damping: 25 }}
                                className="flex items-center justify-between gap-2.5 min-h-[52px] p-3 sm:p-3.5 rounded-xl bg-white hover:bg-[#FAF8F5] border-2 border-black text-black shadow-[2px_2px_0px_#000] transition-colors cursor-pointer group min-w-0"
                                title={formattedUrl}
                            >
                                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#FAF8F5] border border-black flex items-center justify-center shrink-0 group-hover:bg-[#FDE047] transition-colors">
                                        {getPlatformIcon(
                                            item.platform || item.label || formattedUrl,
                                            "w-4 h-4 sm:w-5 sm:h-5 shrink-0"
                                        )}
                                    </div>
                                    <div className="min-w-0 text-left">
                                        <span className="text-xs sm:text-sm font-black text-black block truncate tracking-tight">
                                            {item.label || item.platform || "Link"}
                                        </span>
                                        <span className="text-[11px] font-mono text-neutral-600 font-bold block truncate">
                                            {cleanHandle}
                                        </span>
                                    </div>
                                </div>
                                <ExternalLink className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-black group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform stroke-[2.5] shrink-0" />
                            </motion.a>
                        );
                    })}
                </div>
            </motion.div>
        ) : null;

    const renderDesktopSidebar = (isPrivate: boolean) => (
        <div className="lg:col-span-4 flex flex-col min-w-0">
            <div
                ref={developerInfoRef}
                className="w-full min-w-0 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] p-5 flex flex-col justify-between gap-4 lg:flex-1"
            >
                <div className="space-y-4 min-w-0">
                    {/* Header Row */}
                    <div className="flex items-center justify-between gap-2 pb-3 border-b-2 border-black/15">
                        <h3 className="text-xs font-bold tracking-wider uppercase text-black whitespace-nowrap">
                            Developer Info
                        </h3>
                        <span className="text-xs font-mono font-bold text-neutral-700 bg-[#FAF8F5] px-2.5 py-0.5 rounded-md border border-black/25 truncate max-w-[170px]">
                            @{profile.username}
                        </span>
                    </div>

                    {/* Bio (Only rendered when biography exists) */}
                    {hasBio && (
                        <div>
                            <span className="text-[10px] font-black uppercase tracking-wider text-black block mb-1">
                                Bio
                            </span>
                            <ProfileBioPreview
                                bio={trimmedBio}
                                showcase={cardContainerRef}
                                details={developerInfoRef}
                                alignToShowcase={!isPrivate}
                            />
                        </div>
                    )}

                    {/* Location */}
                    {profile.location && (
                        <div className="flex items-center gap-2 text-xs font-semibold text-neutral-800 min-w-0">
                            <MapPin className="w-4 h-4 text-black stroke-[2.25] shrink-0" aria-hidden="true" />
                            <span className="truncate">{profile.location}</span>
                        </div>
                    )}

                    {/* Education */}
                    {profile.college && (
                        <div className="flex items-start gap-2 text-xs text-neutral-800 min-w-0">
                            <GraduationCap className="w-4 h-4 text-black stroke-[2.25] shrink-0 mt-0.5" aria-hidden="true" />
                            <div className="min-w-0">
                                <p className="font-bold text-black leading-snug line-clamp-2">
                                    {profile.college.officialName}
                                </p>
                                {collegeSubtitle && (
                                    <p className="text-[11px] text-neutral-600 font-medium truncate mt-0.5">
                                        {collegeSubtitle}
                                    </p>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Skills & Technologies */}
                    {hasSkills && (
                        <div>
                            <span className="text-[10px] font-black uppercase tracking-wider text-black block mb-2">
                                Skills & Technologies
                            </span>
                            {renderSkillsPills()}
                        </div>
                    )}
                </div>

                {/* Bottom CTA Group */}
                {(!isPrivate && (canShowStatusActions || canShowResume || profile.isPublic !== false || profile.isOwner)) ||
                !profile.isOwner ? (
                    <div className="space-y-2.5 pt-3 border-t-2 border-black/15">
                        {!isPrivate && renderStatusActions()}

                        {!profile.isOwner && (
                            <div className="flex items-center gap-2">
                                <div className="flex-1 min-w-0">
                                    <RelationshipActionButton
                                        targetUserId={profile.id || profile.username}
                                        targetUsername={profile.username}
                                        targetDisplayName={profile.displayName}
                                        initialState={relationshipPayload?.state}
                                        initialPayload={relationshipPayload}
                                        size="md"
                                        className="w-full h-11 min-h-[44px] rounded-xl font-bold text-sm"
                                        animateConnect
                                        onStateChange={onRelationshipStateChange}
                                    />
                                </div>
                                <motion.button
                                    type="button"
                                    whileHover={{ scale: 1.03 }}
                                    whileTap={{ scale: 0.96 }}
                                    onClick={onBlockUser}
                                    className="w-11 h-11 shrink-0 rounded-xl bg-white hover:bg-rose-50 text-neutral-600 hover:text-rose-600 border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] active:translate-y-0.5 active:shadow-none flex items-center justify-center cursor-pointer transition-all"
                                    title="Block User"
                                    aria-label={`Block or report @${profile.username}`}
                                >
                                    <ShieldAlert className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                                </motion.button>
                            </div>
                        )}

                        {!isPrivate && (profile.isPublic !== false || profile.isOwner) && (
                            <motion.button
                                type="button"
                                whileHover={{ y: -2, scale: 1.01 }}
                                whileTap={{ scale: 0.98 }}
                                onClick={onOpenCardModal}
                                className="w-full h-11 flex items-center justify-center gap-2 px-3 rounded-xl bg-black hover:bg-neutral-900 text-white text-xs sm:text-sm font-bold border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] active:translate-y-0.5 active:shadow-none transition-all cursor-pointer"
                                title="View and download LinkedIn and Instagram Story cards"
                            >
                                <CreditCard className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
                                <span className="truncate">Get the card</span>
                            </motion.button>
                        )}

                        {!isPrivate && renderResumeRow()}
                    </div>
                ) : null}
            </div>
        </div>
    );

    return (
        <div className={`${contentWidth} mb-10`}>
            {isPrivateVisitorView ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                    <div ref={cardContainerRef} className="lg:col-span-8 flex flex-col justify-start min-w-0">
                        <div className="w-full h-full min-h-[420px] rounded-3xl bg-white border-2 sm:border-[3px] border-black p-6 sm:p-10 shadow-[6px_6px_0px_#000] flex flex-col justify-between space-y-6">
                            {/* Top Status Header */}
                            <div className="flex items-center justify-between flex-wrap gap-2.5 pb-4 border-b-2 border-black/15">
                                <div className="flex items-center gap-2">
                                    <span className="w-2.5 h-2.5 rounded-full bg-[#FDE047] border border-black animate-pulse" />
                                    <span className="text-xs font-black uppercase tracking-wider text-black">
                                        Profile (Private Mode)
                                    </span>
                                </div>
                                {profile.isEmailVerified || profile.isVerified || profile.isVerifiedCoder ? (
                                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border-2 border-black text-black font-black text-xs shadow-[1.5px_1.5px_0px_#000]">
                                        <VerifiedBadge size="xs" />
                                        <span>Verified Orbix Profile</span>
                                    </div>
                                ) : (
                                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border-2 border-black text-black font-black text-xs shadow-[1.5px_1.5px_0px_#000]">
                                        <span>Standard Profile</span>
                                    </div>
                                )}
                            </div>

                            {/* Main Identity: Photo, Name, Headline, Location, College */}
                            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 sm:gap-6 text-center sm:text-left">
                                <div className="relative shrink-0">
                                    {avatarSrc ? (
                                        <EnlargeableAvatar
                                            src={avatarSrc}
                                            alt={displayFullName}
                                            displayName={displayFullName}
                                            username={profile.username}
                                            className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-[#FAF8F5] border-[3px] border-black shadow-[4px_4px_0px_#000] overflow-hidden flex items-center justify-center"
                                        />
                                    ) : (
                                        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-[#FAF8F5] border-[3px] border-black shadow-[4px_4px_0px_#000] overflow-hidden flex items-center justify-center">
                                            <span className="text-3xl font-black text-black">
                                                {(profile.firstName?.[0] || profile.username?.[0] || "U").toUpperCase()}
                                            </span>
                                        </div>
                                    )}
                                    <div
                                        className="absolute -bottom-2 -right-2 p-1.5 rounded-xl bg-[#FDE047] border-2 border-black shadow-[2px_2px_0px_#000]"
                                        title="Private Profile"
                                    >
                                        <Lock className="w-3.5 h-3.5 text-black stroke-[3]" />
                                    </div>
                                </div>

                                <div className="min-w-0 flex-1 space-y-2">
                                    <div className="flex items-center justify-center sm:justify-start gap-2.5 flex-wrap">
                                        <HeroNameTag className="text-2xl sm:text-3xl font-semibold text-black tracking-tight">
                                            {displayFullName}
                                        </HeroNameTag>
                                        <span className="text-xs font-mono font-bold text-neutral-700 bg-[#FAF8F5] px-2.5 py-0.5 rounded-lg border-2 border-black shadow-[1.5px_1.5px_0px_#000]">
                                            @{profile.username}
                                        </span>
                                    </div>

                                    {profile.headline ? (
                                        <p className="text-sm sm:text-base font-bold text-neutral-800 leading-snug">
                                            {profile.headline}
                                        </p>
                                    ) : (
                                        <p className="text-xs font-mono font-bold text-neutral-500">
                                            Developer on Orbix
                                        </p>
                                    )}

                                    <div className="flex items-center justify-center sm:justify-start gap-2.5 flex-wrap pt-1 text-xs font-bold text-neutral-800">
                                        {profile.location && (
                                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#FAF8F5] border-2 border-black shadow-[1.5px_1.5px_0px_#000]">
                                                <MapPin className="w-3.5 h-3.5 text-black stroke-[2.5]" />
                                                <span>{profile.location}</span>
                                            </span>
                                        )}
                                        {profile.college && (
                                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#FAF8F5] border-2 border-black shadow-[1.5px_1.5px_0px_#000]">
                                                <GraduationCap className="w-3.5 h-3.5 text-black stroke-[2.5]" />
                                                <span className="truncate max-w-xs">{profile.college.officialName}</span>
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Biography (only if present) and Skills */}
                            {(hasBio || hasSkills) && (
                                <div className={`grid grid-cols-1 ${hasBio && hasSkills ? "md:grid-cols-2" : ""} gap-4 pt-1`}>
                                    {hasBio && (
                                        <div className="p-4 rounded-2xl bg-[#FAF8F5] border-2 border-black shadow-[3px_3px_0px_#000] space-y-1.5">
                                            <span className="text-[10px] font-black uppercase tracking-wider text-black block">
                                                Biography
                                            </span>
                                            <p className="text-xs font-bold text-neutral-800 leading-relaxed whitespace-pre-line line-clamp-4">
                                                {trimmedBio}
                                            </p>
                                        </div>
                                    )}

                                    {hasSkills && (
                                        <div className="p-4 rounded-2xl bg-[#FAF8F5] border-2 border-black shadow-[3px_3px_0px_#000] space-y-1.5">
                                            <span className="text-[10px] font-black uppercase tracking-wider text-black block">
                                                Skills & Technologies
                                            </span>
                                            <div className="max-h-24 overflow-y-auto">{renderSkillsPills()}</div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Bottom Notice */}
                            <div className="p-3.5 rounded-2xl bg-[#FAF8F5] border-2 border-black shadow-[3px_3px_0px_#000] flex items-center gap-3">
                                <div className="w-8 h-8 rounded-xl bg-[#FDE047] border-2 border-black shadow-[1.5px_1.5px_0px_#000] flex items-center justify-center shrink-0">
                                    <Lock className="w-4 h-4 text-black stroke-[2.5]" />
                                </div>
                                <p className="text-xs text-neutral-700 font-bold leading-relaxed">
                                    Platform metrics, multi-platform coding activity, contest ratings, and resume downloads are kept confidential by this developer.
                                </p>
                            </div>
                        </div>
                    </div>

                    {renderDesktopSidebar(true)}
                </div>
            ) : (
                <>
                    {/* ======================================================= */}
                    {/* UNIFIED MOBILE PROFILE CARD ARCHITECTURE (< lg)         */}
                    {/* ======================================================= */}
                    <div className="lg:hidden">
                        {/* Hero & Stats Card */}
                        <div className="rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] p-4">
                            {/* Identity Header */}
                            <div className="flex items-start gap-3.5">
                                {avatarSrc ? (
                                    <EnlargeableAvatar
                                        src={avatarSrc}
                                        alt={displayFullName}
                                        displayName={displayFullName}
                                        username={profile.username}
                                        className="w-16 h-16 shrink-0 rounded-2xl border-2 border-black shadow-[2px_2px_0px_#000] bg-[#FAF8F5] overflow-hidden flex items-center justify-center"
                                    />
                                ) : (
                                    <div className="w-16 h-16 shrink-0 rounded-2xl border-2 border-black shadow-[2px_2px_0px_#000] bg-[#FAF8F5] overflow-hidden flex items-center justify-center">
                                        <span className="text-xl font-black text-black">
                                            {(profile.firstName?.[0] || profile.username?.[0] || "U").toUpperCase()}
                                        </span>
                                    </div>
                                )}

                                <div className="min-w-0 flex-1">
                                    <HeroNameTag className="text-lg font-extrabold text-black truncate leading-tight">
                                        {displayFullName}
                                    </HeroNameTag>
                                    <p className="text-xs font-mono text-neutral-600 truncate mt-0.5">
                                        @{profile.username}
                                    </p>
                                    {coderType?.title && (
                                        <span className="mt-1 inline-block px-2.5 py-0.5 rounded-full bg-[#FDE047] border-[1.5px] border-black text-[11px] font-bold text-black">
                                            {coderType.title}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Headline & Location */}
                            {profile.headline && (
                                <p className="mt-3 text-xs sm:text-sm font-medium text-neutral-800 leading-snug">
                                    {profile.headline}
                                </p>
                            )}

                            {(profile.location || profile.college) && (
                                <div className="mt-2 text-xs text-neutral-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                                    {profile.location && (
                                        <span className="inline-flex items-center gap-1 min-w-0">
                                            <MapPin className="w-3.5 h-3.5 shrink-0 stroke-[2.25] text-neutral-700" aria-hidden="true" />
                                            <span className="truncate">{profile.location}</span>
                                        </span>
                                    )}
                                    {profile.college && (
                                        <span className="inline-flex items-center gap-1 min-w-0">
                                            <GraduationCap className="w-3.5 h-3.5 shrink-0 stroke-[2.25] text-neutral-700" aria-hidden="true" />
                                            <span className="truncate">{profile.college.officialName}</span>
                                        </span>
                                    )}
                                </div>
                            )}

                            {/* 3-Column Stat Strip */}
                            <div className="grid grid-cols-3 gap-2 mt-4">
                                <div className="bg-[#FAF8F5] border-[1.5px] border-black rounded-xl py-2.5 px-1.5 text-center min-w-0">
                                    <p className="text-[10px] tracking-wider uppercase font-bold whitespace-nowrap text-neutral-600">
                                        SOLVED
                                    </p>
                                    <p className="text-lg font-black tabular-nums mt-0.5 text-black">
                                        {stats.totalSolved.toLocaleString()}
                                    </p>
                                </div>
                                <div className="bg-[#86EFAC] border-[1.5px] border-black rounded-xl py-2.5 px-1.5 text-center min-w-0">
                                    <p className="text-[10px] tracking-wider uppercase font-bold whitespace-nowrap text-black">
                                        CONTESTS
                                    </p>
                                    <p className="text-lg font-black tabular-nums mt-0.5 text-black">
                                        {stats.contests.toLocaleString()}
                                    </p>
                                </div>
                                <div className="bg-[#FAF8F5] border-[1.5px] border-black rounded-xl py-2.5 px-1.5 text-center min-w-0">
                                    <p className="text-[10px] tracking-wider uppercase font-bold whitespace-nowrap text-neutral-600">
                                        PLATFORMS
                                    </p>
                                    <p className="text-lg font-black tabular-nums mt-0.5 text-black">
                                        {allConnectedPlatforms.length}
                                    </p>
                                </div>
                            </div>

                            {/* Primary Action Row */}
                            {!profile.isOwner ? (
                                <div className="grid grid-cols-[1fr_auto] gap-2 mt-4 items-center">
                                    <div className="min-w-0">
                                        <RelationshipActionButton
                                            targetUserId={profile.id || profile.username}
                                            targetUsername={profile.username}
                                            targetDisplayName={profile.displayName}
                                            initialState={relationshipPayload?.state}
                                            initialPayload={relationshipPayload}
                                            size="md"
                                            className="w-full h-11 min-h-[44px] rounded-xl font-bold text-sm"
                                            animateConnect
                                            onStateChange={onRelationshipStateChange}
                                        />
                                    </div>
                                    {(profile.isPublic !== false || profile.isOwner) && (
                                        <button
                                            type="button"
                                            onClick={onOpenCardModal}
                                            className="h-11 px-3.5 rounded-xl bg-black text-white border-2 border-black font-bold text-xs whitespace-nowrap inline-flex items-center justify-center gap-1.5 shadow-[2px_2px_0px_rgba(0,0,0,0.25)] hover:bg-neutral-900 active:translate-y-0.5 active:shadow-none transition-all cursor-pointer"
                                            title="Preview & Download 3D Social Card"
                                        >
                                            <CreditCard className="w-4 h-4 shrink-0" aria-hidden="true" />
                                            <span>3D Card</span>
                                        </button>
                                    )}
                                </div>
                            ) : (
                                (profile.isPublic !== false || profile.isOwner) && (
                                    <div className="mt-4">
                                        <button
                                            type="button"
                                            onClick={onOpenCardModal}
                                            className="w-full h-11 px-3.5 rounded-xl bg-black text-white border-2 border-black font-bold text-xs whitespace-nowrap inline-flex items-center justify-center gap-1.5 shadow-[2px_2px_0px_rgba(0,0,0,0.25)] hover:bg-neutral-900 active:translate-y-0.5 active:shadow-none transition-all cursor-pointer"
                                            title="Preview & Download 3D Social Card"
                                        >
                                            <CreditCard className="w-4 h-4 shrink-0" aria-hidden="true" />
                                            <span>3D Card</span>
                                        </button>
                                    </div>
                                )
                            )}
                        </div>

                        {/* About & Skills Card */}
                        {showMobileAboutCard && (
                            <div className="mt-4 rounded-2xl bg-white border-2 border-black shadow-[3px_3px_0px_#000] p-4">
                                <div className="flex items-center justify-between gap-2 pb-2.5 border-b-2 border-black/10">
                                    <h3 className="text-xs font-bold tracking-wider uppercase text-black">
                                        About & Skills
                                    </h3>
                                    {!profile.isOwner && (
                                        <button
                                            type="button"
                                            onClick={onBlockUser}
                                            className="w-9 h-9 rounded-xl bg-white hover:bg-rose-50 text-neutral-500 hover:text-rose-600 border-[1.5px] border-black/25 hover:border-black flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                                            title="Block User"
                                            aria-label={`Block or report @${profile.username}`}
                                        >
                                            <ShieldAlert className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
                                        </button>
                                    )}
                                </div>

                                <div className="space-y-3.5 mt-3">
                                    {hasBio && (
                                        <div>
                                            <span className="text-[10px] font-black uppercase tracking-wider text-black block mb-1">
                                                Bio
                                            </span>
                                            <MobileBioPreview bio={trimmedBio} />
                                        </div>
                                    )}

                                    {profile.college && (
                                        <div className="flex items-start gap-2.5 text-xs text-black">
                                            <GraduationCap className="w-4 h-4 text-black stroke-[2.5] shrink-0 mt-0.5" aria-hidden="true" />
                                            <div className="min-w-0">
                                                <p className="font-bold text-black leading-snug">
                                                    {profile.college.officialName}
                                                </p>
                                                {collegeSubtitle && (
                                                    <p className="text-[11px] text-neutral-600 font-medium mt-0.5">
                                                        {collegeSubtitle}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {hasSkills && (
                                        <div>
                                            <span className="text-[10px] font-black uppercase tracking-wider text-black block mb-2">
                                                Skills & Technologies
                                            </span>
                                            {renderSkillsPills()}
                                        </div>
                                    )}

                                    {renderStatusActions()}
                                    {renderResumeRow()}
                                </div>
                            </div>
                        )}

                        {renderConnectedLinks("mt-4 w-full relative z-10")}
                    </div>

                    {/* ======================================================= */}
                    {/* DESKTOP SPLIT VIEW (lg:grid-cols-12)                    */}
                    {/* ======================================================= */}
                    <div className="hidden lg:grid lg:grid-cols-12 gap-6 items-stretch">
                        <div className="lg:col-span-8 flex flex-col justify-start min-w-0">
                            <div ref={cardContainerRef} className="w-full min-w-0 flex flex-col items-center">
                                {/* 3D Motion Card Container */}
                                <div
                                    style={{
                                        perspective: 1800,
                                        aspectRatio: containerWidth === 0 ? "1200 / 627" : undefined,
                                    }}
                                    className="flex w-full min-w-0 justify-center"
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
                                        onClick={onFlipCard}
                                        role="button"
                                        tabIndex={0}
                                        aria-label="Flip Profile Card in 3D"
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" || e.key === " ") {
                                                e.preventDefault();
                                                onFlipCard();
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
                                                    publicProfileUrl={profilePageUrl}
                                                    connectedPortals={connectedPortals}
                                                    topContests={showcasedContests}
                                                    showSocialLinks={false}
                                                    onHireMeClick={onOpenHireModal}
                                                />
                                            </div>
                                        </div>

                                        {/* Back Face (Rotated 180 deg) */}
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
                                                    publicProfileUrl={profilePageUrl}
                                                    connectedPortals={connectedPortals}
                                                    topContests={showcasedContests}
                                                    showSocialLinks={false}
                                                    onHireMeClick={onOpenHireModal}
                                                />
                                            </div>
                                        </div>
                                    </motion.div>
                                </div>

                                {renderConnectedLinks("mt-6 w-full relative z-10")}
                            </div>
                        </div>

                        {renderDesktopSidebar(false)}
                    </div>
                </>
            )}
        </div>
    );
}
