import { useState } from "react";
import { GraduationCap, Link as LinkIcon, Share2 } from "lucide-react";
import { Link } from "react-router-dom";
import { educatorPlatforms } from "../../../../shared/educatorPlatforms";
import { educatorPublicPath, type PublicEducator } from "../../../../shared/educatorWorkspace";
import { buildApiUrl } from "../../api/apiClient";
import { EducatorPlatformDisplayCard } from "./EducatorPlatformCard";
import { OrbixLogo } from "../../components/OrbixLogo";
import { cardClass, linkClass } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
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

export function EducatorProfileBanner({ url }: { url: string }) {
    return <img src={url.startsWith("blob:") ? url : buildApiUrl(url)} alt="" width={1300} height={500}
        className="aspect-[13/5] w-full rounded-xl border-2 border-black bg-[#FAF6EE] object-cover" />;
}

export function EducatorProfileCard({ profile, preview = false, actions }: {
    profile: EducatorProfileView; preview?: boolean; actions?: React.ReactNode;
}) {
    const Heading = preview ? "h3" : "h1";
    return <>
        <article className={`${cardClass} space-y-4 bg-gradient-to-br from-white to-[#F3EAFF]`}>
            {profile.bannerUrl && <EducatorProfileBanner url={profile.bannerUrl} />}
            <GraduationCap aria-hidden="true" className="size-12 rounded-xl border-2 border-black bg-[#FFE566] p-2" />
            <div className="space-y-2">
                <Heading className="break-words text-3xl font-black">{profile.creatorName}</Heading>
                {profile.username && <p className="break-all font-mono text-sm font-bold text-neutral-700">@{profile.username}</p>}
                <PublicEducatorTags profile={profile} />
            </div>
            {actions}
        </article>
        {profile.bio && <section className={`${cardClass} space-y-2`}>
            <h2 className="text-lg font-black">About</h2>
            <ClubMarkdownRenderer content={profile.bio} allowRawHtml={false} className="break-words" />
        </section>}
        {Boolean(profile.platforms?.length) && <section className={`${cardClass} space-y-3`}>
            <h2 className="text-lg font-black">Find me online</h2>
            <div className="grid gap-4 sm:grid-cols-2">
                {profile.platforms?.map(platform => <EducatorPlatformDisplayCard key={platform.id} account={platform} profile={platform.profile} />)}
            </div>
        </section>}
        {!profile.platforms?.length && profile.platform && <section className={`${cardClass} space-y-2`}>
            <h2 className="text-lg font-black">Find me online</h2>
            <a className={`${linkClass} break-words text-sm`} href={profile.platform.url} target="_blank" rel="noopener noreferrer">
                Visit {educatorPlatforms[profile.platform.name].label} profile
            </a>
        </section>}
    </>;
}

export function PublicEducatorIdentity({ profile, subscription }: { profile: PublicEducator; subscription?: React.ReactNode }) {
    const [feedback, setFeedback] = useState("");
    const [showLink, setShowLink] = useState(false);
    const path = educatorPublicPath(profile.publicId);
    async function share(copy: boolean) {
        const url = new URL(path, window.location.origin).href;
        setFeedback("");
        try {
            if (!copy && navigator.share) await navigator.share({ title: profile.creatorName, url });
            else {
                await navigator.clipboard.writeText(url);
                setFeedback("Profile link copied.");
            }
        } catch (error) {
            if (!(error instanceof DOMException && error.name === "AbortError")) setShowLink(true);
        }
    }
    return <main className="min-h-screen bg-[#FAF6EE] px-4 py-6 text-black sm:px-8">
        <div className="mx-auto max-w-3xl space-y-5">
            <Link to="/" className="inline-flex items-center gap-2 text-lg font-black"><OrbixLogo className="size-8" />Orbix</Link>
            <EducatorProfileCard profile={profile} actions={<>
                <div className="flex flex-wrap gap-3">
                    {subscription}
                    <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-black px-3 text-sm font-bold text-white focus-visible:outline focus-visible:outline-offset-4" onClick={() => void share(false)}>
                        <Share2 size={16} aria-hidden="true" />Share profile
                    </button>
                    <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-white px-3 text-sm font-bold focus-visible:outline focus-visible:outline-offset-4" onClick={() => void share(true)}>
                        <LinkIcon size={16} aria-hidden="true" />Copy link
                    </button>
                </div>
                {feedback && <p role="status" className="text-sm">{feedback}</p>}
                {showLink && <label className="block text-sm font-bold">Copy this profile link
                    <input readOnly value={new URL(path, window.location.origin).href} onFocus={event => event.target.select()}
                        className="mt-1 w-full rounded-lg border border-black bg-white p-2 font-normal" />
                </label>}
            </>} />
        </div>
    </main>;
}
