import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowUpRight, Calendar, ExternalLink, MapPin, Radio, Sparkles, Trophy, Users } from "lucide-react";
import type { CollegeClubItem } from "../../utils/clubProfileApi";
import { VerifiedBadge } from "../VerifiedBadge";
import { CampusPillarsBackdrop } from "../ScopeBackdrops";
import { PixelButton } from "../buttons";

export interface ClubCardProps {
    club: CollegeClubItem;
    onSelect?: (club: CollegeClubItem) => void;
    isCurrentClub?: boolean;
    showCampusName?: boolean;
    className?: string;
}

export const ClubCard: React.FC<ClubCardProps> = ({
    club,
    onSelect,
    isCurrentClub = false,
    showCampusName = true,
    className = "",
}) => {
    const navigate = useNavigate();
    const isSelf = isCurrentClub || club.isCurrentClub;
    const isRecruiting = club.recruitmentStatus === "open";
    const profilePath = `/clubs/${encodeURIComponent(club.slug)}`;
    const narrative = club.shortDescription?.trim()
        || club.about?.replace(/[*#_`>]/g, "").trim()
        || club.mission?.trim()
        || `Official collegiate student chapter at ${club.collegeName || "campus"}.`;
    const focusAreas = Array.isArray(club.focusAreas) ? club.focusAreas.filter(Boolean) : [];

    const openClub = () => {
        if (onSelect) onSelect(club);
        else navigate(profilePath);
    };

    return (
        <article
            aria-label={club.name}
            onClick={(event) => {
                if (event.target instanceof Element && event.target.closest("a, button")) return;
                openClub();
            }}
            className={`relative w-full max-w-full min-w-0 group flex flex-col h-full rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] overflow-hidden cursor-pointer ${className}`}
        >
            {/* The same unobtrusive campus backdrop used by EventCard. */}
            <div aria-hidden="true" className="pointer-events-none select-none absolute inset-0 overflow-hidden z-0">
                <div className="absolute -right-4 -bottom-6 w-40 sm:w-48 h-40 sm:h-48 opacity-[0.07] group-hover:opacity-[0.14] transition-opacity duration-300 text-neutral-900">
                    <CampusPillarsBackdrop className="w-full h-full object-contain" />
                </div>
            </div>

            <div className="relative z-10 flex flex-col flex-1 min-w-0">
                {/* Full-width artwork with the EventCard aspect ratio and rounded lower edge. */}
                <div className="w-full aspect-[16/10] sm:aspect-[16/9] overflow-hidden bg-neutral-900 rounded-b-2xl border-b-2 border-black shrink-0">
                    {club.coverImageUrl ? (
                        <img
                            src={club.coverImageUrl}
                            alt={`${club.name} banner`}
                            className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03]"
                            loading="lazy"
                        />
                    ) : (
                        <div className="w-full h-full bg-[#FAF8F5] flex items-center justify-center font-black text-neutral-400 text-sm px-4 text-center">
                            {club.name}
                        </div>
                    )}
                </div>

                {/* Club-specific badges replace event lifecycle and engagement. */}
                <div className="px-4 pt-3 flex items-center justify-between flex-wrap gap-2">
                    <span title={club.category || "Organization"} className="min-w-0 max-w-full px-2 py-0.5 rounded-md border border-black text-[10px] font-extrabold uppercase tracking-wider bg-neutral-100 text-neutral-600 break-words">
                        {club.category || "Organization"}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {isSelf && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFE566] text-black border border-black font-extrabold text-[10px] uppercase tracking-wider">
                                <Sparkles className="w-3 h-3" aria-hidden="true" /> Your club
                            </span>
                        )}
                        {isRecruiting && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#86EFAC] text-black border border-black font-extrabold text-[10px] uppercase tracking-wider">
                                <Radio className="w-3 h-3" aria-hidden="true" /> Recruiting
                            </span>
                        )}
                    </div>
                </div>

                {/* Identity follows the EventCard organizer / title / description hierarchy. */}
                <div className="px-4 pt-2.5 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-neutral-600 font-semibold min-w-0">
                        {club.logoUrl ? (
                            <img src={club.logoUrl} alt="" loading="lazy" className="w-5 h-5 rounded-md border border-black object-cover shrink-0" />
                        ) : (
                            <span aria-hidden="true" className="w-5 h-5 rounded-md border border-black bg-[#86EFAC] flex items-center justify-center font-black text-[9px] text-black shrink-0">
                                {club.name.slice(0, 2).toUpperCase()}
                            </span>
                        )}
                        {showCampusName && club.collegeName ? (
                            <>
                                <MapPin className="w-3 h-3 text-neutral-500 shrink-0" aria-hidden="true" />
                                <span className="truncate font-bold text-neutral-800" title={club.collegeName}>{club.collegeName}</span>
                            </>
                        ) : (
                            <span className="truncate font-bold text-neutral-800" title={`@${club.slug}`}>@{club.slug}</span>
                        )}
                    </div>
                    <div className="mt-1.5 flex items-start gap-1.5">
                        <h3 className="min-w-0 text-base sm:text-lg font-black text-neutral-950 leading-snug line-clamp-2 break-words">{club.name}</h3>
                        <VerifiedBadge size="sm" title="Verified Club" className="mt-0.5" />
                    </div>
                    <p className="mt-1 text-xs sm:text-sm text-neutral-600 leading-relaxed line-clamp-2 break-words">{narrative}</p>
                </div>

                {/* Compact club metrics replace event timing, venue and participation format. */}
                <div className="mx-4 mt-3 mb-3.5 p-2.5 rounded-xl bg-[#FAF8F5]/90 border border-black/15 grid grid-cols-2 gap-x-2 gap-y-2 text-xs font-semibold text-neutral-700">
                    <span className="flex items-center gap-1.5 min-w-0" title={`${club.memberCount} active members`}>
                        <Users className="w-3.5 h-3.5 text-neutral-500 shrink-0" aria-hidden="true" />
                        <span className="truncate tabular-nums">{club.memberCount} members</span>
                    </span>
                    <span className="flex items-center gap-1.5 min-w-0" title={`${club.eventsCount} published events`}>
                        <Calendar className="w-3.5 h-3.5 text-neutral-500 shrink-0" aria-hidden="true" />
                        <span className="truncate tabular-nums">{club.eventsCount} events</span>
                    </span>
                    {(club.achievementsCount > 0 || focusAreas.length > 0) && (
                        <div className="col-span-2 pt-1.5 border-t border-black/10 flex flex-wrap items-center gap-1.5">
                            {club.achievementsCount > 0 && (
                                <span className="inline-flex items-center gap-1.5 shrink-0" title={`${club.achievementsCount} honors`}>
                                    <Trophy className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                                    <span>{club.achievementsCount} {club.achievementsCount === 1 ? "honor" : "honors"}</span>
                                </span>
                            )}
                            {focusAreas.slice(0, 2).map((tag, index) => (
                                <span key={`${tag}-${index}`} title={tag} className="px-1.5 py-0.5 rounded bg-white border border-black/20 text-[10px] font-bold truncate max-w-[110px]">#{tag}</span>
                            ))}
                            {focusAreas.length > 2 && <span className="text-[10px] text-neutral-500 font-bold">+{focusAreas.length - 2} more</span>}
                        </div>
                    )}
                </div>

                {/* Pinned footer uses the same PixelButton and spacing as EventCard. */}
                <div className="mt-auto px-4 py-3 border-t border-black/10 flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-xs font-semibold text-neutral-600 tabular-nums">
                        {club.foundedYear ? `Est. ${club.foundedYear}` : "Club profile"}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <PixelButton
                            type="button"
                            size="sm"
                            rounded="xl"
                            surface="brutal"
                            color="green"
                            animation="sparkle"
                            sparkRate={0.22}
                            iconRight={<ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />}
                            onClick={(event) => { event.stopPropagation(); openClub(); }}
                            aria-label={`Explore ${club.name}`}
                        >
                            Explore
                        </PixelButton>
                        <Link
                            to={profilePath}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-2 rounded-xl bg-white hover:bg-[#FFE566] text-black border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center transition-all cursor-pointer"
                            title="Open Public Showcase"
                            aria-label={`Open ${club.name} public profile in a new tab`}
                            onClick={(event) => event.stopPropagation()}
                        >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                    </div>
                </div>
            </div>
        </article>
    );
};
