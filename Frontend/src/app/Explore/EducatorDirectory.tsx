import { Link } from "react-router-dom";
import { GraduationCap } from "lucide-react";
import { educatorPublicPath, type EducatorDirectoryPage } from "../../../../shared/educatorWorkspace";
import { plainText } from "../../../../shared/seo/site";
import { PublicEducatorTags } from "../Educator/PublicEducatorIdentity";

const action = "rounded-xl border-2 border-black bg-white px-4 py-2 text-sm font-black shadow-[2px_2px_0_#000] hover:bg-[#FFE566] focus-visible:outline focus-visible:outline-offset-4 disabled:opacity-50";

export function EducatorDirectory({ isOnline, search, directory }: {
    isOnline: boolean;
    search: string;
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
            <h2 id="explore-educators" className="text-2xl sm:text-3xl font-black text-black tracking-tight"> Educators,</h2>
            <Link to="/notes" className={action}>Notes Marketplace</Link>
        </div>
        {!isOnline ? <p role="status" className="text-sm">You’re offline. Reconnect to browse public educator profiles.</p>
            : !hasError && profiles.length === 0 ? (
                <p className="text-sm">{search ? "No educators match your search." : "No educators have made their profiles public yet."}</p>
            ) : null}
        <ul className="max-md:grid max-md:auto-cols-[88%] max-md:grid-flow-col max-md:gap-5 max-md:snap-x max-md:snap-proximity max-md:overflow-x-auto max-md:p-1 max-md:pb-2 md:space-y-3">
            {profiles.map(profile => <li key={profile.publicId} className="min-w-0 max-md:snap-start">
                <article className="flex min-w-0 flex-wrap items-start gap-3 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000] max-md:h-full">
                    <GraduationCap className="size-10 shrink-0 rounded-xl border-2 border-black bg-[#EDE3FF] p-1.5" aria-hidden="true" />
                    <div className="min-w-[min(170px,100%)] flex-1 space-y-2">
                        <h3 className="break-words font-black">{profile.creatorName}</h3>
                        <PublicEducatorTags profile={profile} />
                        {profile.bio && <p className="line-clamp-3 break-words text-sm text-neutral-700">{plainText(profile.bio, 220)}</p>}
                    </div>
                    <Link to={educatorPublicPath(profile.publicId)} className={action} aria-label={`View ${profile.creatorName}'s educator profile`}>View profile</Link>
                </article>
            </li>)}
        </ul>
        {isOnline && hasError && <p role="alert" className="text-sm">Educator profiles could not be loaded.</p>}
        {isOnline && hasError && !hasMore && <button type="button" className={action} onClick={() => void directory.refetch()}>Try again</button>}
        {isOnline && hasMore && <button type="button" className={action} disabled={directory.isFetching}
            onClick={() => void directory.fetchNextPage()}>{directory.isFetchingNextPage ? "Loading educators…" : hasError ? "Retry loading more educators" : "Show more educators"}</button>}
    </section>;
}
