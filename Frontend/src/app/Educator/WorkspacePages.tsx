import { ToastFeedback } from "../../context/ToastContext";
import { AccountPrivacyView } from "../Settings/AccountPrivacyView";
import { NeoSelect } from "../../components/NeoSelect";
import { useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { ArrowRight, BookOpen } from "lucide-react";
import { educatorPlatforms, type EducatorStatus } from "../../../../shared/educatorPlatforms";
import { educatorAnalyticsRanges, educatorPublicPath, type EducatorAnalyticsRange, type EducatorVisibility } from "../../../../shared/educatorWorkspace";
import { cardClass, linkClass } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { useEducatorAnalyticsQuery, useEducatorPlatformsQuery, useEducatorVisibilityQuery, useUpdateEducatorVisibilityMutation } from "../../store/educatorApi";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";

import { EducatorNotes } from "./EducatorNotes";
import { educatorContentDestinations } from "./EducatorNavigation";

const descriptions = {
    notes: "Create paid listings for PDF and Word study notes.",
    roadmaps: "Build structured learning paths with milestones and resources.",
    blogs: "Write and publish articles directly on Orbix.",
};

function ContentLinks() {
    return <div className="grid gap-3 sm:grid-cols-3">
        {educatorContentDestinations.map(({ key, to, label, icon: Icon }) => <Link key={key} to={to}
            className={`${cardClass} flex min-w-0 flex-col gap-2 hover:bg-[#FFF8DB] focus-visible:outline focus-visible:outline-offset-4`}>
            <Icon className="size-5" aria-hidden="true" />
            <h3 className="font-semibold">{label}</h3>
            <p className="flex-1 text-sm text-neutral-700">{descriptions[key]}</p>
            <span className="flex items-center justify-between gap-1 text-xs font-black">{key === "notes" ? "Manage notes" : "Coming soon"} <ArrowRight size={14} aria-hidden="true" /></span>
        </Link>)}
    </div>;
}

export function EducatorOverview() {
    const account = useOutletContext<EducatorStatus>();
    const visibility = useEducatorVisibilityQuery();
    const metric = useEducatorAnalyticsQuery(30);
    return <>
        <section className={`${cardClass} space-y-2`}>
            <h2 className="break-words text-xl font-semibold">Welcome, {account.creatorName}</h2>
            <p className="text-sm">Email verified · {account.platform?.verifiedAt ? "Platform ownership verified" : account.platform ? "Platform ownership unverified" : "No platform linked"}</p>
            <Link to="/educator/status" className={`${linkClass} inline-block text-sm`}>Manage profile</Link>
        </section>
        <div className="grid gap-3 sm:grid-cols-2">
            <section className={cardClass}>
                <h2 className="font-semibold">Discoverability</h2>
                <p className="mb-2 text-sm">{visibility.error ? <button className={linkClass} onClick={() => void visibility.refetch()}>Retry visibility check</button> : visibility.data ? visibility.data.visible ? "Public profile enabled" : "Profile is private" : visibility.isLoading ? "Checking visibility…" : "Visibility unavailable"}</p>
                <Link to="/educator/status" className={`${linkClass} text-sm`}>Manage public profile</Link>
            </section>
            <section className={cardClass}>
                <h2 className="font-semibold">Recorded profile visits</h2>
                <p className="mb-2 text-sm">{metric.error ? <button className={linkClass} onClick={() => void metric.refetch()}>Retry visit count</button> : metric.currentData ? `${metric.currentData.profileVisits.toLocaleString()} in the last 30 days` : metric.isLoading ? "Loading visits…" : "Visits unavailable"}</p>
                <Link to="/educator/analytics" className={`${linkClass} text-sm`}>View analytics</Link>
            </section>
        </div>
        <section className="space-y-3"><h2 className="text-lg font-semibold">Content</h2><ContentLinks /></section>
    </>;
}

export function EducatorContent() {
    return <section className="space-y-3" aria-label="Educator content types">
        <ContentLinks />
    </section>;
}

export function EducatorContentType() {
    const { type } = useParams();
    const item = educatorContentDestinations.find(entry => entry.key === type);
    if (!item) return <section className={cardClass}><p>Content section unavailable.</p><Link to="/educator/content" className={linkClass}>Back to My Content</Link></section>;
    if (item.key === "notes") return <EducatorNotes />;
    const Icon = item.icon;
    return <section className={`${cardClass} space-y-3`}>
        <Icon className="size-7" aria-hidden="true" />
        <p className="text-sm font-black">Coming soon</p>
        <p className="text-sm">{descriptions[item.key]}</p>
        {item.key === "blogs" && <Link to="/blogs" className={`${linkClass} text-sm`}>Browse Orbix blogs</Link>}
    </section>;
}

export function EducatorAnalyticsPage() {
    const [range, setRange] = useState<EducatorAnalyticsRange>(30);
    const result = useEducatorAnalyticsQuery(range, { refetchOnMountOrArgChange: true });
    const series = result.currentData?.series ?? [];
    const points = series.filter(point => point.visits > 0);
    const peak = Math.max(1, ...series.map(point => point.visits));
    return <>
        <section className={`${cardClass} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">Recorded public profile visits</h2>
                <NeoSelect label="Date range" value={range} onChange={value => setRange(Number(value) as EducatorAnalyticsRange)}
                    options={educatorAnalyticsRanges.map(days => ({ value: days, label: `Last ${days} days` }))} />
            </div>
            <p className="text-sm text-neutral-700">One recorded visit per signed-in Personal account per UTC day. Anonymous visits are excluded. Totals are approximate if recording is interrupted.</p>
            {result.isFetching ? <div className="flex min-h-32"><WorkspacePanelLoader label="Loading profile visits…" /></div>
                : result.error || !result.currentData ? <div className="space-y-2"><ToastFeedback message="Profile visits are temporarily unavailable." /><button type="button" className={linkClass} onClick={() => void result.refetch()}>Try again</button></div>
                : <div className="space-y-2">
                    <p className="text-3xl font-black">{result.currentData.profileVisits.toLocaleString()}</p>
                    {points.length > 1 && <figure className="space-y-2">
                        <figcaption className="text-sm font-bold">Visits by day (UTC)</figcaption>
                        <div aria-hidden="true" className="flex h-28 items-end gap-px border-b border-black/30 px-1 sm:gap-1">
                            {series.map(point => <div key={point.date} className="min-w-0 flex-1 rounded-t bg-[#6B43AD]"
                                style={{ height: `${point.visits / peak * 100}%` }}
                                title={`${point.date} · ${point.visits.toLocaleString()} visits`} />)}
                        </div>
                        <div aria-hidden="true" className="flex justify-between gap-2 text-xs text-neutral-700"><span>{series[0]?.date}</span><span>{series.at(-1)?.date}</span></div>
                    </figure>}
                    {points.length === 0 ? <p className="text-sm">No profile visits were recorded during this period.</p>
                        : <details><summary className="cursor-pointer text-sm font-bold">Daily totals (UTC)</summary>
                            <ul className="mt-2 divide-y border-y text-sm">{[...points].reverse().map(point =>
                                <li key={point.date} className="flex justify-between gap-3 py-1"><time dateTime={point.date}>{point.date}</time><span>{point.visits.toLocaleString()}</span></li>
                            )}</ul>
                        </details>}
                </div>}
        </section>
        <section className={`${cardClass} space-y-2`}>
            <h2 className="flex items-center gap-2 text-lg font-semibold"><BookOpen size={18} aria-hidden="true" />Content analytics</h2>
            <p className="text-sm">Content analytics will be available when learners can access published listings.</p>
        </section>
    </>;
}

function VisibilityForm({ initial, account, onBack }: {
    initial: EducatorVisibility; account: EducatorStatus; onBack?: () => void;
}) {
    const [update, result] = useUpdateEducatorVisibilityMutation();
    const platforms = useEducatorPlatformsQuery();
    const saved = result.data ?? initial;
    async function togglePrivacy(visible: boolean) {
        const platformId = saved.platformId ?? null;
        await update({ bio: saved.bio, visible, showPlatform: Boolean(platformId), platformId });
    }

    return <>
        <AccountPrivacyView user={account} isPublic={saved.visible} isUpdating={result.isLoading}
            onTogglePrivacy={togglePrivacy} onBack={onBack} creator={{
                publicProfileHref: saved.publicId ? educatorPublicPath(saved.publicId) : undefined,
                platformCount: platforms.data?.platforms.length,
                primaryPlatform: account.platform?.verifiedAt ? educatorPlatforms[account.platform.platform].label : undefined,
                emailVerified: Boolean(account.emailVerifiedAt),
            }} />
        {result.error && <ToastFeedback message={"message" in result.error ? result.error.message || "Could not save visibility." : "Could not save visibility."} />}
    </>;
}

export function EducatorPrivacy({ onBack }: { onBack?: () => void }) {
    const account = useOutletContext<EducatorStatus>();
    const profile = useEducatorVisibilityQuery(undefined, { refetchOnMountOrArgChange: true });
    return <>
        {profile.isLoading ? <div className="flex min-h-40"><WorkspacePanelLoader label="Loading visibility settings…" /></div>
            : profile.error || !profile.data ? <section className={`${cardClass} space-y-2`}><ToastFeedback message="Visibility settings are unavailable." /><button type="button" className={linkClass} onClick={() => void profile.refetch()}>Try again</button></section>
            : <VisibilityForm initial={profile.data} account={account} onBack={onBack} />}
    </>;
}
