import { useState } from "react";
import { ArrowDown, ArrowUpRight, GraduationCap } from "lucide-react";
import { Link } from "react-router-dom";
import { educatorPlatforms } from "../../../../shared/educatorPlatforms";
import { type PublicEducator } from "../../../../shared/educatorWorkspace";
import type { PublicCreatorCatalogue } from "../../../../shared/educatorNotes";
import { buildApiUrl } from "../../api/apiClient";
import { EducatorPlatformDisplayCard } from "./EducatorPlatformCard";
import { OrbixLogo } from "../../components/OrbixLogo";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { WorkspaceAvatar } from "../common/WorkspaceAvatar";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { MarketplaceFolderCards, MarketplaceNoteCards } from "./MarketplaceProducts";
import { ClubMarkdownRenderer } from "../Club/Profile/ClubMarkdownRenderer";

export function PublicEducatorTags({ profile }: { profile: EducatorProfileView }) {
    return <div className="flex flex-wrap gap-2 text-xs font-bold">
        {profile.category && <span className="rounded-full border border-black bg-[#FFF3BB] px-2.5 py-1">{profile.category}</span>}
        {profile.platform && <span className="rounded-full border border-black bg-[#EDE3FF] px-2.5 py-1">
            {educatorPlatforms[profile.platform.name].label}
            {profile.platform.verifiedAt && " · Ownership verified"}
        </span>}
    </div>;
}

type EducatorProfileView = Omit<PublicEducator, "publicId">;

export type CreatorCatalogueState = { status: "loading" | "failed" } | { status: "ready"; data: PublicCreatorCatalogue };

type ResourceFilter = "all" | "folders" | "notes";

export function EducatorProfileBanner({ url }: { url: string }) {
    return <img src={url.startsWith("blob:") ? url : buildApiUrl(url)} alt="" width={1300} height={500}
        className="aspect-[13/5] w-full rounded-xl border border-black/10 bg-[#FAF6EE] object-cover" />;
}

export function EducatorProfileCard({ profile, preview = false, actions, catalogue, stats }: {
    profile: EducatorProfileView;
    preview?: boolean;
    actions?: React.ReactNode;
    catalogue?: React.ReactNode;
    stats?: PublicCreatorCatalogue["stats"];
}) {
    const Heading = preview ? "h3" : "h1";
    const avatar = profile.platforms?.find(platform => platform.isPrimary)?.profile?.avatar;
    const platformCount = profile.platforms?.length ?? 0;
    const platformGrid = platformCount === 1
        ? "grid max-w-md gap-4"
        : platformCount === 2
            ? "grid gap-4 sm:grid-cols-2"
            : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3";
    const hasStats = Boolean(stats && (stats.publishedNotes > 0 || stats.listedFolders > 0));

    return <>
        <article className="overflow-hidden rounded-2xl border border-black/10 bg-white">
            {profile.bannerUrl && <div className="p-3 pb-0 sm:p-4 sm:pb-0 [&>img]:max-h-[19rem]"><EducatorProfileBanner url={profile.bannerUrl} /></div>}
            <div className="p-5 sm:p-8 lg:p-10">
                <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
                    <div className="flex items-start gap-3.5 sm:gap-5">
                        {avatar ? <div className="shrink-0 overflow-hidden rounded-2xl bg-white [&>span]:!size-14 sm:[&>span]:!size-[5rem]"><WorkspaceAvatar src={avatar} /></div>
                            : <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[#a2ff86] sm:size-[5rem]">
                                <GraduationCap size={30} aria-hidden="true" />
                            </span>}
                        <div className="min-w-0 space-y-2.5">
                            <div className="space-y-1">
                                <Heading className="break-words text-[clamp(1.85rem,4.6vw,3.4rem)] font-black leading-[1.04] tracking-[-0.045em]">{profile.creatorName}</Heading>
                                {profile.username && <p className="break-words text-sm font-bold text-neutral-600">@{profile.username}</p>}
                            </div>
                            <PublicEducatorTags profile={profile} />
                        </div>
                    </div>
                    {actions && <div className="flex flex-wrap items-center gap-2.5 justify-self-end sm:gap-3">{actions}</div>}
                </div>

                {hasStats && stats && <p className="mt-4 border-t border-black/10 pt-3 text-sm text-neutral-700" aria-label="Published study resources">
                    {[
                        stats.publishedNotes > 0 && `${stats.publishedNotes} published ${stats.publishedNotes === 1 ? "note" : "notes"}`,
                        stats.listedFolders > 0 && `${stats.listedFolders} subject ${stats.listedFolders === 1 ? "folder" : "folders"}`,
                    ].filter(Boolean).join(" · ")}
                </p>}
            </div>
        </article>

        {catalogue}

        {profile.bio && <section aria-labelledby="creator-about" className="space-y-3 border-t border-black/10 pt-5">
            <h2 id="creator-about" className="text-xl font-black tracking-tight sm:text-2xl">About the creator</h2>
            <div className="max-w-prose overflow-x-auto text-sm leading-relaxed text-neutral-800">
                <ClubMarkdownRenderer content={profile.bio} allowRawHtml={false} headingOffset={2} headingAnchors={false} className="break-words" />
            </div>
        </section>}

        {Boolean(profile.platforms?.length) && <section aria-labelledby="creator-platforms" className="space-y-4 border-t border-black/10 pt-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="creator-platforms" className="text-2xl font-black tracking-tight sm:text-3xl">Find me online</h2>
                <span className="rounded-full border border-black bg-[#F4F1FA] px-3 py-1 text-xs font-black">
                    {platformCount} connected {platformCount === 1 ? "channel" : "channels"}
                </span>
            </div>
            <div className={platformGrid}>
                {profile.platforms?.map(platform => <EducatorPlatformDisplayCard key={platform.id} account={platform} profile={platform.profile} />)}
            </div>
        </section>}

        {!profile.platforms?.length && profile.platform && <section className="space-y-3 border-t border-black/10 pt-5">
            <h2 className="text-2xl font-black tracking-tight">Find me online</h2>
            <a className="inline-flex min-h-10 items-center gap-2 break-words rounded-xl border-2 border-black bg-white px-3.5 text-sm font-bold hover:bg-[#FFF8DB]" href={profile.platform.url} target="_blank" rel="noopener noreferrer">
                Visit {educatorPlatforms[profile.platform.name].label} profile <ArrowUpRight size={16} aria-hidden="true" />
            </a>
        </section>}
    </>;
}

export function PublicEducatorIdentity({ profile, subscription, catalogue, onRetryCatalogue }: {
    profile: PublicEducator;
    subscription?: React.ReactNode;
    catalogue?: CreatorCatalogueState;
    onRetryCatalogue?: () => void;
}) {
    const [filter, setFilter] = useState<ResourceFilter>("all");
    const resources = catalogue?.status === "ready" ? catalogue.data : undefined;
    const hasFolders = Boolean(resources && resources.folders.length > 0);
    const hasNotes = Boolean(resources && resources.notes.length > 0);
    const hasResources = hasFolders || hasNotes;
    const activeFilter: ResourceFilter = filter === "folders" && !hasFolders ? "all" : filter === "notes" && !hasNotes ? "all" : filter;

    return <main className="min-h-dvh bg-[#FAF6EE] px-4 pb-14 pt-4 text-black sm:px-8 sm:pt-6">
        <div className="mx-auto max-w-7xl space-y-7 sm:space-y-9">
            <nav aria-label="Orbix" className="flex flex-wrap items-center justify-between gap-3">
                <Link to="/" className="inline-flex items-center gap-2 text-lg font-black"><OrbixLogo className="size-8" />Orbix</Link>
                <div className="flex flex-wrap items-center gap-2">
                    <Link to="/my-notes?tab=my-notes" className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-black/25 bg-white px-3 text-xs font-bold hover:border-black sm:text-sm">
                        My Notes
                    </Link>
                    <Link to="/notes" className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border-2 border-black bg-white px-3 text-xs font-bold hover:bg-[#FFF8DB] sm:text-sm">
                        Notes Marketplace <ArrowUpRight size={15} aria-hidden="true" />
                    </Link>
                </div>
            </nav>

            <EducatorProfileCard profile={profile} stats={resources?.stats} catalogue={catalogue &&
                <section id="study-resources" aria-labelledby="creator-resources" className="scroll-mt-5 space-y-6">
                    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-black/10 pb-4">
                        <div className="max-w-2xl space-y-1.5">
                            <h2 id="creator-resources" className="text-2xl font-black tracking-tight sm:text-3xl">Study resources</h2>
                        </div>
                        {hasFolders && hasNotes && resources && (
                            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter study resources">
                                <OrbixButton type="button" size="sm" shadow="none" variant={activeFilter === "all" ? "black" : "white"} onClick={() => setFilter("all")}>
                                    All ({resources.folders.length + resources.notes.length})
                                </OrbixButton>
                                <OrbixButton type="button" size="sm" shadow="none" variant={activeFilter === "folders" ? "black" : "white"} onClick={() => setFilter("folders")}>
                                    Collections ({resources.folders.length})
                                </OrbixButton>
                                <OrbixButton type="button" size="sm" shadow="none" variant={activeFilter === "notes" ? "black" : "white"} onClick={() => setFilter("notes")}>
                                    Notes ({resources.notes.length})
                                </OrbixButton>
                            </div>
                        )}
                    </div>

                    {catalogue.status === "loading" && <div className="flex min-h-24"><WorkspacePanelLoader label="Loading study resources…" /></div>}
                    {catalogue.status === "failed" && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/15 bg-[#FAF6EE] p-4">
                        <p role="alert" className="text-sm font-semibold">Couldn’t load this creator’s resources.</p>
                        {onRetryCatalogue && <OrbixButton variant="white" size="sm" shadow="none" onClick={onRetryCatalogue}>Try again</OrbixButton>}
                    </div>}
                    {resources && !hasResources && <p className="rounded-xl border border-black/15 bg-[#FAF6EE] p-4 text-sm text-neutral-600">This creator hasn’t published any study resources yet.</p>}
                    {resources && hasFolders && (activeFilter === "all" || activeFilter === "folders") && <section aria-labelledby="creator-folders" className="space-y-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h3 id="creator-folders" className="text-base font-black sm:text-lg">Collections</h3>
                        </div>
                        <MarketplaceFolderCards folders={resources.folders} notes={resources.notes} allowPreview={false} ownedIds={new Set(resources.ownedFolderIds)} showCreator={false} />
                    </section>}
                    {resources && hasNotes && (activeFilter === "all" || activeFilter === "notes") && <section aria-labelledby="creator-notes" className="space-y-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h3 id="creator-notes" className="text-base font-black sm:text-lg">Study notes</h3>
                        </div>
                        <MarketplaceNoteCards notes={resources.notes} allowPreview={false} ownedIds={new Set(resources.ownedNoteIds)} showCreator={false} />
                    </section>}
                </section>
            } actions={<>
                {subscription}
                {hasResources && <a href="#study-resources" className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-black px-4 text-sm font-black text-white shadow-[2px_2px_0_#000] transition-transform hover:-translate-y-0.5 hover:bg-neutral-800 focus-visible:outline focus-visible:outline-offset-4">
                    Browse resources <ArrowDown size={16} aria-hidden="true" />
                </a>}
            </>} />
        </div>
    </main>;
}
