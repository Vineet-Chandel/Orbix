import { FormInput } from "../../LandingPages/Auth-Pages/FormInput";
import { useEffect, useId, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { ExternalLink, Globe, Upload } from "lucide-react";
import { Link, useOutletContext } from "react-router-dom";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";
import { EDUCATOR_BANNER_MAX_BYTES, EDUCATOR_BANNER_MIME_TYPES, EDUCATOR_BIO_MAX_LENGTH, educatorPublicPath } from "../../../../shared/educatorWorkspace";
import type { EducatorVisibility } from "../../../../shared/educatorWorkspace";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";
import { cardClass, linkClass } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import EducatorStatusPage from "../../LandingPages/Auth-Pages/Educator/EducatorStatusPage";
import { useEducatorVisibilityQuery, useUpdateEducatorVisibilityMutation } from "../../store/educatorApi";
import { ClubMarkdownEditor } from "../Club/Profile/ClubMarkdownEditor";
import { EducatorProfileBanner } from "./PublicEducatorIdentity";

import { ToastFeedback, useToast } from "../../context/ToastContext";
import { ProfileSaveNotice } from "../common/ProfileSaveNotice";

const actionClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border-2 border-black px-3 py-1.5 text-sm font-bold disabled:opacity-50";

function ProfileEditor({ account, initial }: { account: EducatorStatus; initial: EducatorVisibility }) {
    const [update, result] = useUpdateEducatorVisibilityMutation();
    const [savedNames, setSavedNames] = useState({ firstName: account.firstName, lastName: account.lastName });
    const [names, setNames] = useState(savedNames);
    const namesChanged = names.firstName !== savedNames.firstName || names.lastName !== savedNames.lastName;
    const [bio, setBio] = useState(initial.bio);
    const toast = useToast();
    const formId = useId();
    const [banner, setBanner] = useState<{ file: File; url: string } | null>(null);
    const [removeBanner, setRemoveBanner] = useState(false);
    const bannerInput = useId();
    const saved = result.data ?? initial;
    const dirty = namesChanged || bio !== saved.bio || Boolean(banner) || removeBanner;
    const localBannerUrl = banner?.url;
    const bannerUrl = localBannerUrl ?? (removeBanner ? undefined : saved.bannerUrl);
    useEffect(() => {
        if (localBannerUrl) return () => URL.revokeObjectURL(localBannerUrl);
    }, [localBannerUrl]);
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
        setNames(savedNames);
        setBio(saved.bio);
        setBanner(null);
        setRemoveBanner(false);
    }

    function publish(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (result.isLoading || (!dirty && saved.visible)) return;
        const nextNames = { firstName: names.firstName.trim(), lastName: names.lastName.trim() };
        void update({
            bio, visible: true,
            ...(namesChanged ? { names: nextNames } : {}),
            ...(banner ? { banner: banner.file } : {}),
            ...(removeBanner ? { removeBanner: true } : {}),
        }).unwrap().then(next => {
            setSavedNames(nextNames);
            setNames(nextNames);
            setBio(next.bio);
            setBanner(null);
            setRemoveBanner(false);
            toast.success(saved.visible ? "Public profile updated." : "Your profile is now visible in Explore.");
        }).catch(error => void toast.handleError(error, "Couldn’t save your profile. Try again."));
    }

    return <>
        <form id={formId} className="space-y-4" onSubmit={publish}>
            <section id="educator-public-profile" className={`${cardClass} space-y-4`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h2 className="text-xl font-semibold">Public profile</h2>
                        <p className="mt-1 text-sm text-neutral-700">{saved.visible
                            ? "Learners can find and subscribe to your profile in Explore."
                            : "Publish your profile to appear in Explore and let learners subscribe."}</p>
                    </div>
                    {saved.visible && saved.publicId
                        ? <Link to={educatorPublicPath(saved.publicId)} target="_blank" rel="noopener noreferrer"
                            className="group inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border-2 border-black bg-white px-4 py-2 text-xs font-black text-black shadow-[3px_3px_0_#000] transition-all hover:translate-x-px hover:translate-y-px hover:bg-[#FAF6EE] hover:shadow-[1px_1px_0_#000] sm:px-5 sm:text-sm">
                            <Globe size={16} aria-hidden="true" />
                            View Public Profile
                            <ExternalLink size={14} aria-hidden="true" />
                        </Link>
                        : <button type="submit" disabled={result.isLoading} className={`${actionClass} bg-[#a2ff86]`}>Publish profile</button>}
                </div>
                <fieldset className="grid gap-4 sm:grid-cols-2" disabled={result.isLoading}>
                    <FormInput name="firstName" label="First name" autoComplete="given-name" required maxLength={50}
                        value={names.firstName} onChange={event => setNames({ ...names, firstName: event.target.value })} />
                    <FormInput name="lastName" label="Last name" autoComplete="family-name" required maxLength={50}
                        value={names.lastName} onChange={event => setNames({ ...names, lastName: event.target.value })} />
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
                </fieldset>
            </section>
        </form>
        <ProfileSaveNotice open={dirty} isSaving={result.isLoading} onCancel={cancelChanges} formId={formId}
            saveLabel={saved.visible ? "Save changes" : "Publish profile"} />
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
