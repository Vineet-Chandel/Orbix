import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { PublicEducator } from "../../../../shared/educatorWorkspace";
import { ProjectCard } from "../../components/projects/ProjectCard";
import type { ClubEvent } from "../../store/clubEventsSlice";
import type { ProjectItem } from "../../types/project";
import { ClubEventCard } from "../../app/Club/ClubEventCard";
import { CatalogueEditorSteps } from "../../app/Educator/CatalogueEditorSteps";
import { notePublishingSteps } from "../../app/Educator/noteCatalogue";
import { CollectionCardArt, MarketplaceProductCard, NoteCover } from "../../app/Educator/MarketplaceProducts";
import { EducatorProfileCard } from "../../app/Educator/PublicEducatorIdentity";
import { AccountChoice } from "../Auth-Pages/AccountChoice";
import type { AccountChoiceValue } from "../Auth-Pages/authChoice";

const sampleDate = "2026-09-12T04:30:00Z";
const project: ProjectItem = {
    id: "guide-project", userId: "guide-personal", title: "Campus Shuttle Planner", slug: "campus-shuttle-planner",
    category: "Full-Stack", developmentStatus: "Completed", status: "published", isPublished: true,
    isPinned: false, displayOrder: 0, repoStars: 18, repoForks: 3, repoLanguage: "TypeScript",
    description: "An interactive route and timetable planner for students commuting to campus.",
    galleryImages: [], technologies: ["React", "TypeScript", "PostgreSQL"], features: [], externalLinks: [],
    createdAt: sampleDate, updatedAt: sampleDate,
};

const event: ClubEvent = {
    id: "guide-event", clubId: "guide-community", title: "Campus Build Day", slug: "campus-build-day",
    summary: "A one-day project sprint for teams to prototype something that helps their campus.",
    description: null, startsAt: sampleDate, endsAt: null, timezone: "Asia/Kolkata", locationType: "in_person",
    venueOrLocation: "Innovation Lab", registrationUrl: null, coverImageUrl: null, status: "completed", scope: "CAMPUS",
    isTeamEvent: true, minTeamSize: 2, maxTeamSize: 4, publishedAt: sampleDate,
    createdAt: sampleDate, registrationsCount: 48, attendeesCount: 40,
};

const creator: Omit<PublicEducator, "publicId"> = {
    creatorName: "Mira Rao", username: "mira-learns", category: "Computer Science", bio: "", platform: null,
};

function Example({ title, children }: { title: string; children: ReactNode }) {
    return <figure className="min-w-0 rounded-2xl border border-black/15 bg-[#F5F1E9] p-3.5 sm:rounded-3xl sm:p-5">
        <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm font-black">
            <span>{title}</span>
            <span className="text-xs font-semibold text-neutral-600">Example with sample data</span>
        </figcaption>
        {children}
    </figure>;
}

const choiceDetails = {
    personal: { label: "Set up your developer profile", anchor: "personal-onboarding" },
    partner: { label: "Choose a community or creator workspace", anchor: "choose-account" },
    club: { label: "See how club verification works", anchor: "community-onboarding" },
    educator: { label: "See how to verify a creator account", anchor: "creator-onboarding" },
};

export function GuideAccountPreview() {
    const [choice, setChoice] = useState<AccountChoiceValue>("partner");
    const detail = choiceDetails[choice];
    return <Example title="Try the account selector">
        <div className="space-y-3 rounded-2xl border border-black/10 bg-white p-3 sm:p-4">
            <AccountChoice value={choice} onSelect={setChoice} />
            {choice === "partner" ? <p className="text-sm text-neutral-700">{detail.label}.</p>
                : <a className="text-sm font-bold underline underline-offset-4" href={`#${detail.anchor}`}>{detail.label}</a>}
        </div>
    </Example>;
}

const publishingDetails = {
    Details: "Example listing · Graph Algorithms Field Notes, filed under Data Structures.",
    Upload: "Example document · A PDF with worked examples and sample pages.",
    Verification: "Example status · Awaiting Orbix review. The note is still unlisted.",
    Publish: "Example status · Verified. The creator can now publish the listing.",
} satisfies Record<typeof notePublishingSteps[number], string>;

function PublishingPreview() {
    const [step, setStep] = useState<typeof notePublishingSteps[number]>("Details");
    return <Example title="Try the publishing steps">
        <div className="rounded-xl border border-black/10 bg-white p-3 sm:p-4">
            <CatalogueEditorSteps steps={notePublishingSteps} step={step} busy={false}
                canOpen={() => true} completed={item => notePublishingSteps.indexOf(item) < notePublishingSteps.indexOf(step)} onStep={setStep} />
            <p className="min-h-10 text-sm leading-relaxed text-neutral-700" aria-live="polite">{publishingDetails[step]}</p>
        </div>
    </Example>;
}

function MarketplacePreview() {
    const title = "Graph Algorithms Field Notes";
    return <Example title="What learners see in the catalog">
        <div className="grid min-w-0 grid-cols-2 gap-2.5 sm:gap-4">
            <MarketplaceProductCard to="/notes" title={title} description="Data Structures · Mira Rao"
                price={4900} action="Browse the marketplace"
                visual={<div className="grid h-28 place-items-center rounded-xl bg-[#E9E2FD] sm:h-36">
                    <NoteCover note={{ title, subject: "Data Structures" }} allowPreview={false} compact
                        className="aspect-[3/4] h-[82%] rounded-sm shadow-[2px_3px_0_#0003] [container-type:inline-size]" />
                </div>} />
            <MarketplaceProductCard to="/notes" title="Data Structures Study Pack" description="Subject folder · Mira Rao"
                kind="collection" price={12900} action="Browse the marketplace" metadata="3 notes"
                visual={<div className="grid h-28 place-items-center overflow-hidden rounded-xl bg-[#EBF2DB] sm:h-36 [&>span]:!h-full">
                    <CollectionCardArt name="Data Structures" />
                </div>} />
        </div>
    </Example>;
}

export function OrbixGuideTopicPreview({ id }: { id: string }) {
    switch (id) {
        case "personal-profile":
            return <Example title="A project on a developer profile"><ProjectCard project={project} /></Example>;
        case "community-events":
            return <Example title="An event in the Club Portal"><ClubEventCard event={event} /></Example>;
        case "creator-workspace":
            return <Example title="A public Creator profile"><EducatorProfileCard profile={creator} preview stats={{ publishedNotes: 6, listedFolders: 2, totalLikes: 0 }} /></Example>;
        case "creator-publishing":
            return <PublishingPreview />;
        case "marketplace-notes":
            return <MarketplacePreview />;
        default:
            return null;
    }
}

export function GuideAccountLinks({ choice }: { choice: Exclude<AccountChoiceValue, "partner"> }) {
    return <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-black">
        <Link className="rounded-lg border-2 border-black bg-[#A2FF86] px-3 py-2 shadow-[2px_2px_0_#000] hover:bg-[#B6FFA1] focus-visible:outline focus-visible:outline-offset-4" to={`/auth/signup?tab=${choice}`}>Create an account</Link>
        <Link className="self-center underline underline-offset-4" to={`/auth/signin?tab=${choice}`}>Sign in</Link>
    </div>;
}
