import { ArrowRight, ExternalLink, FileText, Layers, Search, ShieldCheck, Users, X } from "lucide-react";
import { Link } from "react-router-dom";
import type { MarketplaceCreatorProfile } from "../../../../shared/educatorNotes";
import { educatorPlatforms } from "../../../../shared/educatorPlatforms";
import { educatorPublicPath } from "../../../../shared/educatorWorkspace";
import { OrbixButton } from "../../components/ui/button/OrbixButton";
import { NeoSelect, type NeoSelectOption } from "../../components/NeoSelect";
import { WorkspaceAvatar } from "../common/WorkspaceAvatar";
import { marketplaceFocus } from "./noteCatalogueHelpers";
import { useProductNavigationState } from "./marketplaceNavigation";
import { plainText } from "../../../../shared/seo/site";

function creatorPlatformLabel(platform: string | null): string | null {
    if (!platform || !Object.hasOwn(educatorPlatforms, platform)) return null;
    return educatorPlatforms[platform as keyof typeof educatorPlatforms].label;
}

export function MarketplaceFilterToolbar<T extends string>({
    queryText,
    onQueryChange,
    searchAriaLabel,
    searchPlaceholder,
    options,
    activeFilter,
    onFilterChange,
    groupAriaLabel,
}: {
    queryText: string;
    onQueryChange: (value: string) => void;
    searchAriaLabel: string;
    searchPlaceholder: string;
    options: readonly NeoSelectOption[];
    activeFilter: T;
    onFilterChange: (value: T) => void;
    groupAriaLabel: string;
}) {
    return (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border-2 border-black bg-white p-3.5 sm:p-4 shadow-[4px_4px_0_#000]">
            <div className="relative flex-1 min-w-0">
                <Search
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500"
                />
                <input
                    type="search"
                    value={queryText}
                    onChange={(event) => onQueryChange(event.target.value)}
                    aria-label={searchAriaLabel}
                    placeholder={searchPlaceholder}
                    className="w-full rounded-xl border-2 border-black bg-[#FAF6EE] py-2 pl-9 pr-9 text-sm font-bold text-neutral-950 placeholder:font-medium placeholder:text-neutral-500 focus:bg-white focus:outline-none"
                />
                {queryText && (
                    <button
                        type="button"
                        onClick={() => onQueryChange("")}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 grid size-6 place-items-center rounded-md border border-black/20 bg-white text-neutral-700 hover:bg-neutral-100"
                    >
                        <X size={13} aria-hidden="true" />
                    </button>
                )}
            </div>

            <div className="w-full sm:w-56 shrink-0">
                <NeoSelect
                    aria-label={groupAriaLabel}
                    value={activeFilter}
                    onChange={(value) => onFilterChange(value as T)}
                    options={[...options]}
                    portal
                    placement="bottom"
                    size="sm"
                    triggerClassName="min-h-10 rounded-xl bg-[#FAF6EE]"
                />
            </div>
        </div>
    );
}

export function MarketplaceCreatorCards({ creators, creatorHref }: {
    creators: MarketplaceCreatorProfile[]; creatorHref: (publicId: string) => string;
}) {
    const state = useProductNavigationState();
    return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {creators.map(creator => {
            const platform = creatorPlatformLabel(creator.platform);
            return <Link to={creatorHref(creator.publicId)} state={state} key={creator.publicId}
                className={`flex min-w-0 items-center gap-3 rounded-2xl border border-black/10 bg-white p-3.5 hover:border-black/30 dark:border-white/15 dark:bg-neo-darkCard ${marketplaceFocus}`}>
                <WorkspaceAvatar src={creator.avatarUrl} />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold sm:text-base">{creator.creatorName}</span>
                    <span className="block text-xs text-neutral-600 dark:text-neutral-300">
                        {creator.publishedNoteCount} {creator.publishedNoteCount === 1 ? "note" : "notes"}
                        {creator.bundleFolderCount > 0 && ` · ${creator.bundleFolderCount} ${creator.bundleFolderCount === 1 ? "collection" : "collections"}`}
                    </span>
                    {platform && creator.platformVerified && <span className="mt-1 flex items-center gap-1 text-[11px] text-neutral-700 dark:text-neutral-300">
                        <ShieldCheck size={13} aria-hidden="true" />{platform} ownership verified
                    </span>}
                </span>
                <ArrowRight size={16} className="shrink-0" aria-hidden="true" />
            </Link>;
        })}
    </div>;
}

/** Creator banner card displayed at the top of an opened creator cluster inside the Notes Marketplace. */
export function CreatorStorefrontBanner({ creator }: { creator: MarketplaceCreatorProfile }) {
    const platformLabel = creatorPlatformLabel(creator.platform);
    const bioPreview = creator.bio ? plainText(creator.bio, 300) : "";

    return (
        <header className="rounded-2xl border border-black/10 bg-white p-4 dark:border-white/15 dark:bg-neo-darkCard sm:p-5 space-y-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <WorkspaceAvatar src={creator.avatarUrl} />
                    <div className="min-w-0 space-y-1.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="break-words text-xl font-semibold text-neutral-950 sm:text-2xl">
                                {creator.creatorName}
                            </h2>
                            {platformLabel && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-black bg-[#EDE3FF] px-2.5 py-0.5 text-[11px] font-black text-neutral-900">
                                    {creator.platformVerified && <ShieldCheck size={12} aria-hidden="true" />}
                                    {platformLabel}
                                    {creator.platformVerified ? " · Ownership verified" : ""}
                                </span>
                            )}
                        </div>
                        {creator.username && (
                            <p className="font-mono text-xs font-bold text-neutral-600">@{creator.username}</p>
                        )}
                        {bioPreview && (
                            <p className="max-w-2xl text-sm font-medium leading-relaxed text-neutral-700">{bioPreview}</p>
                        )}
                    </div>
                </div>

                <Link to={educatorPublicPath(creator.publicId)} className="shrink-0">
                    <OrbixButton type="button" variant="white" size="sm" iconRight={ExternalLink}>
                        Public Profile
                    </OrbixButton>
                </Link>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-black/10 pt-3">
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-black bg-white px-2.5 py-1 text-xs font-black text-neutral-900">
                    <Layers size={13} aria-hidden="true" />
                    {creator.listedFolderCount} Subject {creator.listedFolderCount === 1 ? "Folder" : "Folders"}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-black bg-[#E4FF8F] px-2.5 py-1 text-xs font-black text-neutral-900">
                    <FileText size={13} aria-hidden="true" />
                    {creator.publishedNoteCount} Published {creator.publishedNoteCount === 1 ? "Note" : "Notes"}
                </span>
                {creator.subscriberCount > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-black bg-[#FFF8DB] px-2.5 py-1 text-xs font-black text-neutral-900">
                        <Users size={13} aria-hidden="true" />
                        {creator.subscriberCount.toLocaleString()} Subscribers
                    </span>
                )}
            </div>
        </header>
    );
}
