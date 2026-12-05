import { Link } from "react-router-dom";
import { GraduationCap } from "lucide-react";
import { educatorPublicPath, type EducatorDirectoryPage } from "../../../../shared/educatorWorkspace";
import { plainText } from "../../../../shared/seo/site";
import { EducatorPlatformDisplayCard } from "../Educator/EducatorPlatformCard";
import { PublicEducatorTags } from "../Educator/PublicEducatorIdentity";
import { EducatorSubscribeButton } from "../Educator/EducatorSubscribeButton";
import { exploreCardClass, exploreCardGridClass } from "./exploreCardStyles";

const action = "rounded-xl border-2 border-black bg-white px-4 py-2 text-sm font-black shadow-[2px_2px_0_#000] hover:bg-[#FFE566] focus-visible:outline focus-visible:outline-offset-4 disabled:opacity-50";

export function EducatorDirectory({ isOnline, search, directory, following, onFollowingChange }: {
    isOnline: boolean;
    search: string;
    following: boolean;
    onFollowingChange?: (following: boolean) => void;
    directory: {
        currentData?: { pages: EducatorDirectoryPage[] };
        hasNextPage?: boolean;
        isFetching: boolean;
        isFetchingNextPage: boolean;
        error?: unknown;
        refetch: () => unknown;
        fetchNextPage: () => unknown;
    };
}) {
    const profiles = [...new Map(directory.currentData?.pages.flatMap(page => page.educators).map(profile => [profile.publicId, profile])).values()];
    const hasMore = Boolean(directory.currentData && directory.hasNextPage);
    const hasError = Boolean(directory.error);
    return <section className="space-y-3" aria-labelledby="explore-educators">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="explore-educators" className="text-2xl sm:text-3xl font-semibold text-black tracking-tight"> Educators,</h2>
            <Link to="/notes" className={action}>Notes Marketplace</Link>
        </div>
        {onFollowingChange && <div role="group" aria-label="Educator directory view" className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border-2 border-black bg-white p-1">
            {[{ label: "All educators", active: false }, { label: "Subscriptions", active: true }].map(option =>
                <button type="button" key={option.label} aria-pressed={following === option.active}
                    className={`rounded-lg px-3 py-2 text-sm font-black focus-visible:outline ${following === option.active ? "bg-[#a2ff86]" : "hover:bg-[#FAF6EE]"}`}
                    onClick={() => onFollowingChange(option.active)}>{option.label}</button>
            )}
        </div>}
        {!isOnline ? <p role="status" className="text-sm">You’re offline. Reconnect to browse public educator profiles.</p>
            : directory.isFetching && !directory.currentData ? <p role="status" className="text-sm">Loading educators…</p>
            : !hasError && directory.currentData && profiles.length === 0 ? (
                <p className="text-sm">{search ? "No educators in this view match your search."
                    : following ? "Subscribe to a creator and their profile will appear here." : "No educators have made their profiles public yet."}</p>
            ) : null}
        <ul className={exploreCardGridClass}>
            {profiles.map(profile => {
                const primary = profile.platforms?.find(platform => platform.isPrimary && platform.verifiedAt);

                return <li key={profile.publicId} className="min-w-0">
                    <article className={`${exploreCardClass} group h-full`}>
                        <div className="explore-card-body flex flex-1 flex-col gap-4">
                            <header className="explore-educator-header min-w-0">
                                <GraduationCap className="h-12 w-12 shrink-0 rounded-xl border-2 border-black bg-[#EDE3FF] p-1.5 shadow-[2.5px_2.5px_0px_#000] sm:p-2" aria-hidden="true" />
                                <div className="min-w-0 flex-1">
                                    <h3 className="min-w-0 [overflow-wrap:anywhere] text-sm font-semibold tracking-tight transition-colors group-hover:text-emerald-700 sm:text-base">
                                        <Link to={educatorPublicPath(profile.publicId)} className="block [overflow-wrap:anywhere] after:absolute after:inset-0 after:z-[1] after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-emerald-700">
                                            {profile.creatorName}
                                        </Link>
                                    </h3>
                                    {profile.username && <p className="[overflow-wrap:anywhere] font-mono text-xs font-bold text-neutral-500">@{profile.username}</p>}
                                    {profile.category && <PublicEducatorTags profile={{ ...profile, platform: null }} />}
                                </div>
                            </header>
                            {profile.bio && <p className="line-clamp-2 break-words text-xs font-bold leading-relaxed text-neutral-800">{plainText(profile.bio, 220)}</p>}
                            {primary ? <div className="relative z-10 min-w-0">
                                <EducatorPlatformDisplayCard account={primary} profile={primary.profile} />
                            </div> : profile.platform && <PublicEducatorTags profile={{ ...profile, category: undefined }} />}
                            <div className="relative z-10 mt-auto">
                                <EducatorSubscribeButton id={profile.publicId} name={profile.creatorName} initial={profile.subscription} />
                            </div>
                        </div>
                    </article>
                </li>;
            })}
        </ul>
        {isOnline && hasError && <p role="alert" className="text-sm">Educator profiles could not be loaded.</p>}
        {isOnline && hasError && !hasMore && <button type="button" className={action} onClick={() => void directory.refetch()}>Try again</button>}
        {isOnline && hasMore && <button type="button" className={action} disabled={directory.isFetching}
            onClick={() => void directory.fetchNextPage()}>{directory.isFetchingNextPage ? "Loading educators…" : hasError ? "Retry loading more educators" : "Show more educators"}</button>}
    </section>;
}
