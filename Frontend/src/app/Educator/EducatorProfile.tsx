import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Eye, Globe, LockKeyhole, Upload } from "lucide-react";
import { Link, useOutletContext } from "react-router-dom";
import { educatorPlatforms, teachingCategories } from "../../../../shared/educatorPlatforms";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";
import { EDUCATOR_BANNER_MAX_BYTES, EDUCATOR_BANNER_MIME_TYPES, EDUCATOR_BIO_MAX_LENGTH, educatorPublicPath } from "../../../../shared/educatorWorkspace";
import type { EducatorVisibility } from "../../../../shared/educatorWorkspace";
import { NeoSelect } from "../../components/NeoSelect";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { FormInput } from "../../LandingPages/Auth-Pages/FormInput";
import { cardClass, linkClass } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import EducatorStatusPage from "../../LandingPages/Auth-Pages/Educator/EducatorStatusPage";
import { useEducatorPlatformsQuery, useEducatorVisibilityQuery, useUpdateEducatorVisibilityMutation } from "../../store/educatorApi";
import { ClubMarkdownEditor } from "../Club/Profile/ClubMarkdownEditor";
import { EducatorProfileBanner, EducatorProfileCard } from "./PublicEducatorIdentity";

import { ToastFeedback, useToast } from "../../context/ToastContext";
import { ProfileSaveNotice } from "../common/ProfileSaveNotice";

const actionClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border-2 border-black px-3 py-1.5 text-sm font-bold disabled:opacity-50";

function ProfileEditor({ account, initial }: { account: EducatorStatus; initial: EducatorVisibility }) {
    const connections = useEducatorPlatformsQuery();
    const [update, result] = useUpdateEducatorVisibilityMutation();
    const [creatorName, setCreatorName] = useState(account.creatorName);
    const [category, setCategory] = useState(account.category);
    const [bio, setBio] = useState(initial.bio);
    const [platformId, setPlatformId] = useState(initial.platformId ?? "");
    const toast = useToast();
    const [savedIdentity, setSavedIdentity] = useState({ creatorName: account.creatorName, category: account.category });
    const formId = useId();
    const [banner, setBanner] = useState<{ file: File; url: string } | null>(null);
    const [removeBanner, setRemoveBanner] = useState(false);
    const bannerInput = useId();
    const preview = useRef<HTMLDialogElement>(null);
    const saved = result.data ?? initial;
    const dirty = creatorName !== savedIdentity.creatorName || category !== savedIdentity.category
        || bio !== saved.bio || platformId !== (saved.platformId ?? "") || Boolean(banner) || removeBanner;
    const localBannerUrl = banner?.url;
    const bannerUrl = localBannerUrl ?? (removeBanner ? undefined : saved.bannerUrl);
    useEffect(() => {
        if (localBannerUrl) return () => URL.revokeObjectURL(localBannerUrl);
    }, [localBannerUrl]);
    const platforms = (connections.data?.platforms ?? (account.platform ? [account.platform] : []))
        .filter(platform => platform.platform !== "x" && platform.verifiedAt && platform.canonicalUrl);
    const selected = platforms.find(platform => platform.id === platformId);
    const previewProfile = {
        creatorName: creatorName.trim() || "Creator name",
        category,
        bio: bio.trim(),
        bannerUrl,
        platform: selected?.canonicalUrl ? { name: selected.platform, url: selected.canonicalUrl, verifiedAt: selected.verifiedAt } : null,
    };
    const visibilityIcon = saved.visible ? <Globe size={15} aria-hidden="true" /> : <LockKeyhole size={15} aria-hidden="true" />;

    function chooseBanner(event: ChangeEvent<HTMLInputElement>) {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;
        if (!EDUCATOR_BANNER_MIME_TYPES.includes(file.type) || !file.size || file.size > EDUCATOR_BANNER_MAX_BYTES) {
            toast.error("Choose a PNG, JPEG, or WebP image up to 5 MB.");
            return;
        }
        setRemoveBanner(false);
        setBanner({ file, url: URL.createObjectURL(file) });
    }

    function cancelChanges() {
        setCreatorName(savedIdentity.creatorName);
        setCategory(savedIdentity.category);
        setBio(saved.bio);
        setPlatformId(saved.platformId ?? "");
        setBanner(null);
        setRemoveBanner(false);
    }

    function publish(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (result.isLoading || (!dirty && saved.visible)) return;
        const link = selected?.id ?? (connections.data ? null : platformId || null);
        const identity = { creatorName: creatorName.trim(), category };
        void update({
            bio, visible: true, showPlatform: Boolean(link), platformId: link, identity,
            ...(banner ? { banner: banner.file } : {}),
            ...(removeBanner ? { removeBanner: true } : {}),
        }).unwrap().then(next => {
            setSavedIdentity(identity);
            setCreatorName(identity.creatorName);
            setBio(next.bio);
            setPlatformId(next.platformId ?? "");
            setBanner(null);
            setRemoveBanner(false);
            toast.success(saved.visible ? "Public profile updated." : "Public profile published.");
        }).catch(error => void toast.handleError(error, "Couldn’t save your profile. Try again."));
    }

    function hide() {
        const link = saved.platformId ?? null;
        void update({ bio: saved.bio, visible: false, showPlatform: Boolean(link), platformId: link }).unwrap()
            .then(() => toast.success("Profile set to private."))
            .catch(error => void toast.handleError(error, "Couldn’t save your profile. Try again."));
    }

    return <>
        <form id={formId} className="space-y-4" onSubmit={publish}>
            <section id="educator-public-profile" className={`${cardClass} space-y-4`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h2 className="text-xl font-black">Public profile</h2>
                        <p className="mt-1 text-sm text-neutral-700">Introduce yourself to learners. Your sign-in email stays private.</p>
                    </div>
                    <span className={`inline-flex items-center gap-1.5 rounded-full border border-black px-3 py-1 text-xs font-black ${saved.visible ? "bg-[#a2ff86]" : "bg-[#FAF6EE]"}`}>
                        {visibilityIcon}{saved.visible ? "Public" : "Private"}
                    </span>
                </div>
                <fieldset className="grid gap-4 sm:grid-cols-2" disabled={result.isLoading}>
                    <FormInput name="creatorName" label="Creator or channel name" required maxLength={100}
                        value={creatorName} onChange={event => setCreatorName(event.target.value)} />
                    <NeoSelect label="Teaching category" value={category} onChange={setCategory} disabled={result.isLoading}
                        options={[{ value: "", label: "Choose a category" }, ...teachingCategories.map(value => ({ value, label: value }))]} />
                    <div className="min-w-0 space-y-2 sm:col-span-2">
                        <h3 className="text-sm font-bold">Profile banner</h3>
                        {bannerUrl && <EducatorProfileBanner url={bannerUrl} />}
                        <div className="flex flex-wrap items-center gap-2">
                            <input id={bannerInput} type="file" accept={EDUCATOR_BANNER_MIME_TYPES.join(",")} onChange={chooseBanner}
                                className="peer sr-only" aria-describedby={`${bannerInput}-help`} />
                            <label htmlFor={bannerInput} className={`${actionClass} cursor-pointer bg-white peer-focus-visible:outline peer-focus-visible:outline-offset-4 ${result.isLoading ? "pointer-events-none opacity-50" : ""}`}>
                                <Upload size={16} aria-hidden="true" /> {bannerUrl ? "Replace banner" : "Upload banner"}
                            </label>
                            {banner && <button type="button" className={`${linkClass} text-sm`} onClick={() => { setBanner(null); }}>Cancel selection</button>}
                            {!banner && saved.bannerUrl && <button type="button" className={`${linkClass} text-sm`} onClick={() => { setRemoveBanner(!removeBanner); }}>
                                {removeBanner ? "Undo removal" : "Remove banner"}
                            </button>}
                        </div>
                        <p id={`${bannerInput}-help`} className="text-xs text-neutral-600">PNG, JPEG, or WebP up to 5 MB. Use a 1300 × 500 image for the best fit.</p>
                    </div>
                    <div className="min-w-0 space-y-2 sm:col-span-2">
                        <h3 className="text-sm font-bold">About you</h3>
                        <ClubMarkdownEditor label="About you" value={bio} onChange={setBio} maxLength={EDUCATOR_BIO_MAX_LENGTH}
                            allowRawHtml={false} placeholder="Tell learners what you teach and what they can expect from your content." />
                    </div>
                    <NeoSelect label="Verified link to display" value={selected?.id ?? ""}
                        disabled={result.isLoading || (connections.isFetching && !connections.data)}
                        onChange={setPlatformId}
                        options={[{ value: "", label: "Hide platform link" }, ...platforms.map(platform => ({
                            value: platform.id, label: `${educatorPlatforms[platform.platform].label} · ${platform.reference}`,
                        }))]} />
                </fieldset>
                <div className="flex flex-wrap items-center gap-2.5">
                    <button type="button" className={`${actionClass} bg-white`} onClick={() => preview.current?.showModal()}>
                        <Eye size={16} aria-hidden="true" /> Preview profile
                    </button>
                    {!dirty && (saved.visible
                        ? <button type="button" disabled={result.isLoading} className={`${actionClass} bg-white`} onClick={hide}>Make private</button>
                        : <button type="submit" disabled={result.isLoading} className={`${actionClass} bg-[#a2ff86]`}>Publish profile</button>)}
                    {saved.visible && saved.publicId && <Link className={`${linkClass} text-sm`} to={educatorPublicPath(saved.publicId)}
                        target="_blank" rel="noopener noreferrer">View public profile</Link>}
                </div>
            </section>
        </form>
        <ProfileSaveNotice open={dirty} isSaving={result.isLoading} onCancel={cancelChanges} formId={formId}
            saveLabel="Publish profile" />
        <dialog ref={preview} aria-labelledby="educator-profile-preview" className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border-2 border-black bg-[#FAF6EE] p-4 text-black shadow-[5px_5px_0px_#000] backdrop:bg-black/60 sm:p-6">
            <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 id="educator-profile-preview" className="text-lg font-black">Profile preview</h2>
                    <button type="button" className={`${actionClass} bg-white`} onClick={() => preview.current?.close()}>Close preview</button>
                </div>
                <EducatorProfileCard profile={previewProfile} preview />
            </div>
        </dialog>
    </>;
}

export default function EducatorProfile() {
    const account = useOutletContext<EducatorStatus>();
    const verified = Boolean(account.platform?.verifiedAt);
    const visibility = useEducatorVisibilityQuery(undefined, { skip: !verified, refetchOnMountOrArgChange: true });
    return <>
        {verified && (visibility.data
            ? <ProfileEditor key={account.id} account={account} initial={visibility.data} />
            : visibility.isError
                ? <section className={`${cardClass} space-y-2`}>
                    <ToastFeedback message="Couldn’t load your public profile settings." />
                    <button type="button" className={linkClass} onClick={() => void visibility.refetch()}>Try again</button>
                </section>
                : <div className="flex min-h-32"><WorkspacePanelLoader label="Loading your profile…" /></div>)}
        <EducatorStatusPage showAccount={!verified} />
    </>;
}
