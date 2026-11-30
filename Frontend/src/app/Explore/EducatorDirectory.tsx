import { Link } from "react-router-dom";
import { GraduationCap } from "lucide-react";
import { educatorPublicPath } from "../../../../shared/educatorWorkspace";
import { plainText } from "../../../../shared/seo/site";
import { useEducatorDirectoryInfiniteQuery } from "../../store/educatorApi";
import { PublicEducatorTags } from "../Educator/PublicEducatorIdentity";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";

const action = "rounded-xl border-2 border-black bg-white px-4 py-2 text-sm font-black shadow-[2px_2px_0_#000] hover:bg-[#FFE566] focus-visible:outline focus-visible:outline-offset-4 disabled:opacity-50";

export function EducatorDirectory({ isOnline }: { isOnline: boolean }) {
    const directory = useEducatorDirectoryInfiniteQuery(undefined, { skip: !isOnline, refetchOnMountOrArgChange: true });
    const profiles = [...new Map(directory.data?.pages.flatMap(page => page.educators).map(profile => [profile.publicId, profile])).values()];
    return <section className="space-y-3" aria-label="Educator directory">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-black">Explore educators</h2>
            <Link to="/notes" className={action}>Notes Marketplace</Link>
        </div>
        {!isOnline ? <p role="status" className="text-sm">You’re offline. Reconnect to browse public educator profiles.</p>
            : directory.isLoading ? <div className="flex min-h-40"><WorkspacePanelLoader label="Loading educators…" /></div>
            : !directory.error && profiles.length === 0 ? <p className="text-sm">No educators have made their profiles public yet.</p> : null}
        <ul className="space-y-3">
            {profiles.map(profile => <li key={profile.publicId}>
                <article className="flex min-w-0 flex-wrap items-start gap-3 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0_#000]">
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
        {isOnline && directory.error && <p role="alert" className="text-sm">Educator profiles could not be loaded.</p>}
        {isOnline && directory.error && !directory.hasNextPage && <button type="button" className={action} onClick={() => void directory.refetch()}>Try again</button>}
        {isOnline && directory.hasNextPage && <button type="button" className={action} disabled={directory.isFetching}
            onClick={() => void directory.fetchNextPage()}>{directory.isFetchingNextPage ? "Loading educators…" : directory.error ? "Retry loading more educators" : "Show more educators"}</button>}
    </section>;
}
