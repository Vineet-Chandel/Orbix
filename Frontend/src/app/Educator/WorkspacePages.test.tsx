import { EducatorNavigation } from "./EducatorNavigation";
import EducatorSettings from "./EducatorSettings";
import { SettingDetailView } from "../Settings/SettingDetailView";
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { EDUCATOR_WORKSPACE_PATH } from "../../../../shared/educatorWorkspace";
import { EducatorContent, EducatorContentType } from "./WorkspacePages";
import { NotesCatalogue } from "./NotesCatalogue";
import { NoteCreationDialog } from "./NoteCreationDialog";
import { NoteDeleteDialog } from "./NoteDeleteDialog";
import { FolderEditorFields } from "./FolderEditorFields";
import { PricingBreakdownCard } from "./PricingBreakdownCard";
import { notePricingBreakdown } from "./noteCatalogueHelpers";
import PersonalNotesView from "./PersonalNotesView";
import { CreatorStorefrontBanner, MarketplaceCreatorCards, MarketplaceFilterToolbar } from "./MarketplaceCreatorsSection";
import { NotesWorkspaceHeader } from "./NotesWorkspaceFrame";
import { getWorkspaceTab } from "../Dashboard/workspaceTabs";
import { NoteBuyerView } from "./NoteBuyerView";
import { ClubMarkdownRenderer } from "../Club/Profile/ClubMarkdownRenderer";
import { buildNoteFolders, moveFolderKey, noteCheckoutStatusLabel } from "./noteCatalogue";
import { collectionSavings, defaultNoteCatalogue } from "../../../../shared/educatorNotes";
import type { EducatorNote } from "../../../../shared/educatorNotes";
import { PublicEducatorIdentity, PublicEducatorTags } from "./PublicEducatorIdentity";
import { EducatorDirectory } from "../Explore/EducatorDirectory";
import EducatorProfile from "./EducatorProfile";
import { Provider } from "react-redux";
import { store } from "../../store";
import { educatorApi } from "../../store/educatorApi";
import { ToastProvider } from "../../context/ToastContext";
import EducatorStatusPage from "../../LandingPages/Auth-Pages/Educator/EducatorStatusPage";
import { EducatorPlatformProof } from "../../LandingPages/Auth-Pages/Educator/EducatorAuthForms";
import type { EducatorStatus } from "../../../../shared/educatorPlatforms";

test("workspace opens the Notes manager and keeps Roadmaps and Blogs as coming soon", () => {
    const index = renderToStaticMarkup(<MemoryRouter><EducatorContent /></MemoryRouter>);
    assert.equal((index.match(/Coming soon/g) || []).length, 2);
    for (const kind of ["notes", "roadmaps", "blogs"]) {
        const path = `${EDUCATOR_WORKSPACE_PATH}/content/${kind}`;
        assert.ok(index.includes(`href="${path}"`));
        const page = renderToStaticMarkup(<ToastProvider><MemoryRouter initialEntries={[path]}><Routes>
            <Route path="/educator/content/:type" element={<EducatorContentType />} />
        </Routes></MemoryRouter></ToastProvider>);
        if (kind === "notes") {
            assert.match(page, /<h1[^>]*>Notes Catalog<\/h1>/);
            const newAction = page.match(/<button[^>]*aria-haspopup="dialog"[^>]*>[\s\S]*?<\/button>/)?.[0];
            assert.ok(newAction);
            assert.match(newAction, /lucide-plus/);
            assert.match(newAction, />New<\/span>/);
            assert.match(newAction, /bg-\[#a2ff86\].*text-black/);
            assert.doesNotMatch(page, /New Note|New Folder/);
            assert.doesNotMatch(page, /Coming soon/);
        } else {
            assert.match(page, /Coming soon/);
            assert.doesNotMatch(page, /<form|<input|<textarea|<button/);
        }
        assert.equal(page.includes('href="/blogs"'), kind === "blogs");
    }
});

test("the creation chooser reuses both animated catalogue illustrations", () => {
    const html = renderToStaticMarkup(<NoteCreationDialog onClose={() => {}} onFolder={() => {}} onNote={() => {}} />);
    assert.match(html, /<dialog[^>]*aria-labelledby=/);
    assert.match(html, /note-folder-tile[\s\S]*note-folder-sheet[\s\S]*New folder/);
    assert.match(html, /note-catalogue-card[\s\S]*note-card-front-page[\s\S]*New note/);
});

test("public labels show ownership only for an opted-in, verified platform", () => {
    const profile = { publicId: "public-id", creatorName: "Ada", bio: "", category: "Academics", platform: null };
    const plain = renderToStaticMarkup(<PublicEducatorTags profile={profile} />);
    assert.doesNotMatch(plain, /YouTube|Ownership verified/);
    const platform = { name: "youtube", url: "https://www.youtube.com/@ada", verifiedAt: null } as const;
    assert.doesNotMatch(renderToStaticMarkup(<PublicEducatorTags profile={{ ...profile, platform }} />), /Ownership verified/);
    assert.match(renderToStaticMarkup(<PublicEducatorTags profile={{ ...profile, platform: { ...platform, verifiedAt: "2026-11-28" } }} />), /Ownership verified/);
});

test("Explore renders the creator's primary platform card and keeps its links and subscription action", () => {
    const primary = {
        id: "channel", platform: "youtube", reference: "@ada", verifiedAt: "2026-11-28",
        canonicalUrl: "https://www.youtube.com/@ada", isPrimary: true,
        profile: {
            name: "Ada's channel", handle: "@ada", avatar: null, url: "https://www.youtube.com/@ada",
            count: 0, metric: "subscribers", countStatus: "approximate",
        },
    } as const;
    const markup = renderToStaticMarkup(<Provider store={store}><ToastProvider><MemoryRouter>
        <EducatorDirectory isOnline search="" following={false} directory={{
            currentData: { pages: [{ nextCursor: null, educators: [{
                publicId: "public-id", creatorName: "Ada Teacher", bio: "Computer science", platform: null,
                platforms: [{ ...primary, id: "secondary", platform: "twitch", isPrimary: false }, primary],
                subscription: { subscribed: false, subscriberCount: 1 },
            }] }] },
            isFetching: false, isFetchingNextPage: false, refetch: () => {}, fetchNextPage: () => {},
        }} />
    </MemoryRouter></ToastProvider></Provider>);
    assert.match(markup, /href="\/educators\/public-id"/);
    assert.match(markup, /Primary[\s\S]*Ada&#x27;s channel[\s\S]*href="https:\/\/www.youtube.com\/@ada"[\s\S]*Total subscribers[\s\S]*>0<\/p>[\s\S]*Approximate/);
    const header = markup.match(/<header[^>]*>.*?<\/header>/)?.[0];
    assert.ok(header);
    assert.match(header, /Ada Teacher/);
    assert.doesNotMatch(header, /aria-label="Subscribe to Ada Teacher"/);
    assert.match(markup, /<button[^>]*aria-label="Subscribe to Ada Teacher"[^>]*>.*?Subscribe<span[^>]*>1<\/span><\/button>/);
    assert.doesNotMatch(markup, /Twitch|Edit platform|Refresh platform/);
});

test("profile verification provides a single platform preview and keeps verification controls", async () => {
    const account: EducatorStatus = {
        id: "account", firstName: "Ada", lastName: "Teacher", email: "ada@example.com",
        creatorName: "Ada", category: "Academics", emailVerifiedAt: "2026-11-28",
        platform: { id: "channel", platform: "youtube", reference: "@ada", verifiedAt: null, canonicalUrl: null },
        capabilities: { youtube: true, instagram: false, twitch: false, facebook: false },
    };
    function render(status: EducatorStatus) {
        return renderToStaticMarkup(<Provider store={store}><ToastProvider>
            <MemoryRouter initialEntries={["/educator/status"]}>
                <Routes><Route element={<Outlet context={status} />}>
                    <Route path="/educator/status" element={<EducatorStatusPage />} />
                </Route></Routes>
            </MemoryRouter>
        </ToastProvider></Provider>);
    }
    const status = render(account);
    assert.match(status, /Verify a primary platform to open your educator workspace/);
    assert.match(status, /Verify primary account/);
    const channelUrl = "https://www.youtube.com/@ada";
    const verifiedAccount = { ...account, platform: { ...account.platform!, canonicalUrl: channelUrl, verifiedAt: "2026-11-28" } };
    const fallback = render(verifiedAccount);
    assert.equal((fallback.match(/href="https:\/\/www.youtube.com\/@ada"/g) || []).length, 1);

    await store.dispatch(educatorApi.util.upsertQueryData("educatorSavedPreview", "channel", {
        refreshFailed: true,
        profile: { name: "Ada's channel", handle: "@ada", url: channelUrl, avatar: null, count: 843,
            metric: "subscribers", countStatus: "approximate", syncedAt: "2026-11-29T09:00:00Z" },
    }));
    const verified = render(verifiedAccount);
    assert.doesNotMatch(verified, /Change primary account|Verify primary account/);
    assert.match(verified, /aria-label="YouTube platform actions for [^"]+"[\s\S]*Edit platform[\s\S]*aria-label="Refresh YouTube platform for [^"]+"/);
    assert.doesNotMatch(verified, /Make primary|Do not show on the public profile|Show in the public profile/);
    assert.doesNotMatch(verified, /Refresh now|Current password|sm:aspect-square/);
    assert.match(verified, /Last synced/);
    assert.match(verified, /lucide-crown/);
    assert.match(verified, /grid auto-rows-fr grid-cols-1 gap-4 sm:grid-cols-2/);
    assert.doesNotMatch(verified, /Sign out/);
    assert.match(verified, /843/);
    assert.doesNotMatch(verified, /Action Failed|Couldn’t refresh platform details|Platform details couldn’t load/);
    assert.equal((verified.match(/href="https:\/\/www.youtube.com\/@ada"/g) || []).length, 1);
    assert.equal((verified.match(/>@ada</g) || []).length, 1);
    assert.doesNotMatch(verified, /Ownership verified|View verified platform|Remove link|Revoke verification/);

    await store.dispatch(educatorApi.util.upsertQueryData("educatorPlatforms", undefined, {
        platforms: [
            { ...verifiedAccount.platform, isPrimary: true },
            { ...verifiedAccount.platform, id: "social", platform: "instagram", reference: "@ada_social", canonicalUrl: null, isPrimary: false },
        ],
    }));
    const withAdditional = render(verifiedAccount);
    assert.match(withAdditional, /aria-label="Instagram platform actions for @ada_social"[\s\S]*Make primary[\s\S]*aria-label="Refresh Instagram platform for @ada_social"/);
    assert.equal((withAdditional.match(/Make primary/g) || []).length, 1);
    assert.match(withAdditional, /Do not show on the public profile/);

    await store.dispatch(educatorApi.util.upsertQueryData("educatorPlatforms", undefined, {
        platforms: [
            { ...verifiedAccount.platform, id: "social", platform: "instagram", reference: "@ada_social", canonicalUrl: null, isPrimary: true },
            { ...verifiedAccount.platform, isPrimary: false, showOnPublicProfile: false },
        ],
    }));
    const switched = render(verifiedAccount);
    assert.match(switched, /Instagram<span[^>]*>[\s\S]*?> Primary<\/span>/);
    assert.match(switched, /aria-label="YouTube platform actions for [^"]+"[\s\S]*Make primary[\s\S]*aria-label="Refresh YouTube platform for [^"]+"/);
    assert.equal((switched.match(/> Primary<\/span>/g) || []).length, 1);
    assert.equal((switched.match(/Make primary/g) || []).length, 1);
    assert.match(switched, /Show in the public profile/);

    const retired = { ...verifiedAccount.platform, platform: "x" as const, canonicalUrl: "https://x.com/ada" };
    await store.dispatch(educatorApi.util.upsertQueryData("educatorPlatforms", undefined, {
        platforms: [{ ...retired, isPrimary: true }],
    }));
    const legacy = render({ ...verifiedAccount, platform: retired });
    assert.match(legacy, /Choose Make primary on a linked platform/);
    assert.doesNotMatch(legacy, /X \/ Twitter|https:\/\/x\.com/);
});

test("creator profile verification waits for a successful lookup on each handle-based platform", async (testContext) => {
    testContext.after(() => { store.dispatch(educatorApi.util.resetApiState()); });
    const capabilities = { youtube: true, instagram: true, facebook: false, twitch: false };
    const render = (platform: "youtube" | "instagram" | "twitch" | "facebook", reference = "example") => renderToStaticMarkup(<Provider store={store}><ToastProvider><MemoryRouter>
        <EducatorPlatformProof isAdditional submitLabel="Add platform" onComplete={async () => {}}
            initialAccount={{ id: "platform-account", platform, reference, verifiedAt: null, canonicalUrl: null }} />
    </MemoryRouter></ToastProvider></Provider>);
    await store.dispatch(educatorApi.util.upsertQueryData("educatorCapabilities", undefined, capabilities));
    const disabledTwitch = render("twitch");
    assert.match(disabledTwitch, /Twitch verification needs to be enabled by Orbix/);
    assert.doesNotMatch(disabledTwitch, /Finding Twitch profile/);

    await store.dispatch(educatorApi.util.upsertQueryData("educatorCapabilities", undefined, { ...capabilities, twitch: true, facebook: true }));
    for (const [platform, label] of [["youtube", "YouTube"], ["instagram", "Instagram"], ["twitch", "Twitch"]] as const) {
        const enabled = render(platform);
        assert.doesNotMatch(enabled, /verification needs to be enabled by Orbix/);
        assert.match(enabled, new RegExp(`Finding ${label} profile`));
        assert.match(enabled, /<button[^>]*disabled=""[^>]*>Verify Profile/);
        assert.doesNotMatch(render(platform, "  "), /Finding /);
    }

    assert.match(render("facebook"), /Prepare Facebook connection/);
    assert.doesNotMatch(render("facebook"), /Finding /);
});

test("educator settings reuse shared account, privacy, and security views", async () => {
    const account = {id:"fixture",creatorName:"Digital Lab",email:"teacher@example.org",firstName:"Ada",lastName:"Teacher",username:"ada_teacher",
        category:"Technology",loginOtp:true,emailVerifiedAt:"2026-11-29",platform:null};
    const render = (query = "") => renderToStaticMarkup(<Provider store={store}><ToastProvider>
        <MemoryRouter initialEntries={[`/educator/settings${query}`]}><Routes><Route element={<Outlet context={account} />}>
            <Route path="/educator/settings" element={<EducatorSettings />} />
        </Route></Routes></MemoryRouter>
    </ToastProvider></Provider>);
    const hub = render();
    assert.match(hub, /Verify account/);
    assert.match(hub, /Account &amp; Privacy/);
    assert.match(hub, /Manage Account/);
    assert.match(hub, /Password and Security/);
    assert.match(hub, /More info and support/);
    assert.doesNotMatch(hub, /How you use Orbix|Notifications|Your activity|Blocked|Connections|Comments|>Saved</);
    const accountCenter = render("?view=account-center");
    assert.equal(render("?section=profile"), accountCenter);
    assert.match(accountCenter, /Ada Teacher[\s\S]*@ada_teacher[\s\S]*teacher@example.org[\s\S]*Active Account/);
    assert.match(accountCenter, /Account Controls &amp; Security[\s\S]*Verify Account[\s\S]*Account &amp; Privacy[\s\S]*Password and Security[\s\S]*Manage Account/);
    assert.match(accountCenter, /Settings workspace illustration/);
    assert.doesNotMatch(accountCenter, /Save account details|First name|Last name|Creator or channel name|Teaching category/);
    const verifyAccount = render("?view=verify-account");
    assert.match(verifyAccount, /Account Email Security[\s\S]*Primary Email Verification &amp; Management[\s\S]*>Verified<[\s\S]*Registered Primary Email[\s\S]*teacher@example.org[\s\S]*Manage Email in Account Center[\s\S]*Connected platforms/);
    const security = render("?view=password-security");
    const personalSecurity = renderToStaticMarkup(<Provider store={store}><ToastProvider><MemoryRouter>
        <SettingDetailView viewKey="password-security" user={{ email: account.email, isTwoFactorEnabled: true }}
            onBack={() => {}} onSelectView={() => {}} />
    </MemoryRouter></ToastProvider></Provider>);
    const normalizeLoaderIds = (html: string) => html.replace(/_R_[a-z0-9]+_/g, "loader-id");
    const personalDetail = personalSecurity.split('<div class="orbix-toast-stack')[0];
    assert.ok(normalizeLoaderIds(security).includes(normalizeLoaderIds(personalDetail)),
        "Creator must render the same password, email OTP, 2FA, and sessions screen");
    assert.equal(render("?section=password"), security);
    assert.equal(render("?section=sessions"), security);
    assert.match(security, /2FA: Enabled/);
    assert.doesNotMatch(security, /teacher@example.org/);
    assert.match(render("?view=manage-account"), /Primary Email Address[\s\S]*Username Management[\s\S]*Data Archive &amp; Portability[\s\S]*Profile Analytics[\s\S]*Request Complete Archive/);
    assert.doesNotMatch(render("?view=manage-account"), /Deactivate account|Confirm deactivation/);
    assert.doesNotMatch(hub, /deactivation/);
    assert.match(render("?view=manage-account"), /Settings breadcrumb[\s\S]*Account Center/);
    assert.match(render("?view=help"), /Help Center[\s\S]*My Tickets[\s\S]*teacher@example.org/);
    assert.match(render("?view=privacy-center"), /Full Privacy Policy/);
    assert.match(render("?view=account-status"), /Account Standing/);
    assert.match(render("?view=about"), /Orbix Platform/);

    const publicId = "217ce2ed-bea6-417c-a681-d989c0983b6e";
    const profile = { publicId, bio: "", visible: true, showPlatform: false, platformId: null };
    await store.dispatch(educatorApi.util.upsertQueryData("educatorVisibility", undefined, profile));
    const publicPrivacy = render("?view=account-privacy");
    assert.match(publicPrivacy, /Public Mode[\s\S]*Feature &amp; Field Visibility Matrix[\s\S]*Public Profile Sharing[\s\S]*Creator Identity[\s\S]*Platform Integrations[\s\S]*Public Profile Link/);
    assert.match(publicPrivacy, /href="\/educator\/settings\?view=verify-account"[^>]*><span>Manage Connected Platforms/);
    assert.ok(publicPrivacy.includes(`href="/educators/${publicId}"`));
    assert.doesNotMatch(publicPrivacy, /Developer Identity|College Affiliation|Resume View/);

    await store.dispatch(educatorApi.util.upsertQueryData("educatorVisibility", undefined, { ...profile, visible: false }));
    const privatePrivacy = render("?view=account-privacy");
    assert.match(privatePrivacy, /Private Mode[\s\S]*Public link unavailable/);
    assert.ok(!privatePrivacy.includes(`href="/educators/${publicId}"`));
});

test("educator sidebar identifies the person instead of the channel", () => {
    const account: EducatorStatus = {
        id: "educator", firstName: "Ada", lastName: "Teacher", email: "ada@example.org",
        creatorName: "Digital Lab", category: "Technology", emailVerifiedAt: "2026-11-29", platform: null,
        capabilities: { youtube: true, instagram: false, twitch: false, facebook: false },
    };
    const html = renderToStaticMarkup(<Provider store={store}><ToastProvider>
        <MemoryRouter initialEntries={["/educator"]}>
            <EducatorNavigation account={account} currentPath="/educator" />
        </MemoryRouter>
    </ToastProvider></Provider>);
    assert.match(html, /Ada Teacher/);
    assert.match(html, /ada@example\.org/);
    assert.doesNotMatch(html, /Digital Lab/);
});

test("educator sidebar links directly to each content page and highlights its own link", () => {
    const destinations = [
        ["Notes", "/educator/content/notes"],
        ["Roadmaps", "/educator/content/roadmaps"],
        ["Blogs", "/educator/content/blogs"],
    ];
    for (const [, currentPath] of destinations) {
        const html = renderToStaticMarkup(<Provider store={store}><ToastProvider>
            <MemoryRouter initialEntries={[currentPath]}>
                <EducatorNavigation currentPath={currentPath} />
            </MemoryRouter>
        </ToastProvider></Provider>);
        assert.doesNotMatch(html, /aria-label="My Content"/);
        for (const [label, path] of destinations) {
            const link = html.match(new RegExp(`<a(?= [^>]*aria-label="${label}")[^>]*>`))?.[0];
            assert.ok(link);
            assert.ok(link.includes(`href="${path}"`));
            assert.equal(link.includes('aria-current="page"'), currentPath === path);
        }
    }
});

test("educator profile editor links to the public profile without exposing private fields to visitors", async t => {
    const account: EducatorStatus = {
        id: "educator", firstName: "Ada", lastName: "Teacher", email: "ada@example.org",
        creatorName: "Digital Lab", category: "Technology", emailVerifiedAt: "2026-11-29",
        platform: { id: "channel", platform: "youtube", reference: "@lab", verifiedAt: "2026-11-29", canonicalUrl: "https://www.youtube.com/@lab" },
        capabilities: { youtube: true, instagram: false, twitch: false, facebook: false },
    };
    t.after(() => { store.dispatch(educatorApi.util.resetApiState()); });
    const draft = { publicId: "draft-id", bio: "I teach **web development**.\n\n<script>unsafe()</script>",
        bannerUrl: "/educators/visibility/banner/banner-id", visible: true, showPlatform: true, platformId: "channel" };
    await store.dispatch(educatorApi.util.upsertQueryData("educatorVisibility", undefined, draft));
    const editor = renderToStaticMarkup(<Provider store={store}><ToastProvider>
        <MemoryRouter initialEntries={["/educator/status"]}><Routes>
            <Route element={<Outlet context={account} />}><Route path="/educator/status" element={<EducatorProfile />} /></Route>
        </Routes></MemoryRouter>
    </ToastProvider></Provider>);
    assert.doesNotMatch(editor, /Save private draft|>Publishing</);
    assert.doesNotMatch(editor, /Publish profile|Preview profile|Make private|Verified link to display/);
    assert.match(editor, /Public profile[\s\S]*First name[\s\S]*Last name[\s\S]*Profile banner/);
    assert.doesNotMatch(editor, /Account details|Change username|Verified email|ada@example/);
    assert.match(editor, /Replace banner/);
    assert.match(editor, /Remove banner/);
    assert.match(editor, /<textarea[^>]*aria-label="About you"[^>]*maxLength="6500"/i);
    assert.match(editor, /src="\/api\/educators\/visibility\/banner\/banner-id"/);
    assert.match(editor, /Connected platforms/);
    assert.equal((editor.match(/View Public Profile/g) ?? []).length, 1);
    assert.match(editor, /href="\/educators\/draft-id"/);

    const publicPage = renderToStaticMarkup(<MemoryRouter><PublicEducatorIdentity profile={{
        publicId: draft.publicId, bio: draft.bio, category: account.category, creatorName: account.creatorName, username: "digitallab", platform: null,
        bannerUrl: "/educators/public/draft-id/banner/banner-id",
    }} subscription={<button type="button">Subscribe</button>} /></MemoryRouter>);
    assert.match(publicPage, /<h1[^>]*>Digital Lab<\/h1>/);
    assert.match(publicPage, /<strong[^>]*>web development<\/strong>/);
    assert.match(publicPage, /src="\/api\/educators\/public\/draft-id\/banner\/banner-id"/);
    assert.doesNotMatch(publicPage, /unsafe\(\)|\/visibility\/banner\//);
    assert.match(publicPage, /<article[\s\S]*@digitallab[\s\S]*justify-self-end[^>]*><button[^>]*>Subscribe<\/button>[\s\S]*<\/article>/);
    assert.doesNotMatch(publicPage, /Share profile|Copy link/);
    assert.doesNotMatch(publicPage, /ada@example|Ada Teacher|Connected platforms|Find me online/);
    const withPlatform = renderToStaticMarkup(<MemoryRouter><PublicEducatorIdentity profile={{
        publicId: draft.publicId, bio: "", category: account.category, creatorName: account.creatorName, platform: null,
        platforms: [{ ...account.platform!, isPrimary: true }],
    }} /></MemoryRouter>);
    assert.match(withPlatform, /Find me online[\s\S]*YouTube[\s\S]*Primary[\s\S]*Open link/);
    assert.doesNotMatch(withPlatform, /Edit platform|Refresh YouTube platform/);
});

test("collection savings use exact paise and only advertise a lower collection price", () => {
    assert.deepEqual(collectionSavings(12900, 15800), { amount: 2900, percent: 18.4 });
    assert.equal(collectionSavings(12900, 7900), null);
    assert.equal(collectionSavings(12900, 12900), null);
    assert.equal(collectionSavings(null, 15800), null);
    assert.equal(collectionSavings(12900), null);
});

test("creator storefront merchandises published notes and collections and links to entitlements", () => {
    const html = renderToStaticMarkup(<MemoryRouter><PublicEducatorIdentity
        profile={{ publicId: "creator", creatorName: "Digital Lab", bio: "Study guides for university exams.", platform: null }}
        catalogue={{ status: "ready", data: {
            folders: [
                { id: "subject-folder", name: "Algorithms", description: "", creatorName: "Digital Lab", noteCount: 1, pricePaise: null },
                { id: "bundle-folder", name: "Networks", description: "", creatorName: "Digital Lab", noteCount: 2, pricePaise: 24900 },
            ],
            notes: [{ id: "pdf-note", title: "Sorting and searching", subject: "Algorithms", course: "B.Tech",
                creatorName: "Digital Lab", format: "pdf", pricePaise: 9900, previewPageCount: 3 }],
            ownedFolderIds: ["bundle-folder"],
            ownedNoteIds: ["pdf-note"],
            stats: { publishedNotes: 3, listedFolders: 2, totalLikes: 14 },
        } }} /></MemoryRouter>);
    assert.match(html, /href="#study-resources"[^>]*>Browse resources/);
    assert.match(html, /3 published notes · 2 subject folders/);
    assert.match(html, /All \(3\)[\s\S]*Collections \(2\)[\s\S]*Notes \(1\)/);
    assert.match(html, /href="\/notes\/folders\/subject-folder"/);
    assert.match(html, /aria-label="Open owned collection: Networks"/);
    assert.match(html, /href="\/notes\/pdf-note\/read"[\s\S]*Continue reading/);
    assert.doesNotMatch(html, /Lifetime|permanent access|Learner saves/);
    assert.ok(html.indexOf("Study resources") < html.indexOf("About the creator"));

    const unownedHtml = renderToStaticMarkup(<MemoryRouter><PublicEducatorIdentity
        profile={{ publicId: "creator", creatorName: "Digital Lab", bio: "Study guides for university exams.", platform: null }}
        catalogue={{ status: "ready", data: {
            folders: [
                { id: "bundle-folder", name: "Networks", description: "", creatorName: "Digital Lab", noteCount: 2, pricePaise: 24900 },
            ],
            notes: [{ id: "pdf-note", title: "Sorting and searching", subject: "Algorithms", course: "B.Tech",
                creatorName: "Digital Lab", format: "docx", pricePaise: 9900, previewPageCount: 3 }],
        } }} /></MemoryRouter>);
    assert.match(unownedHtml, /<article[^>]*note-folder-tile[^>]*>[^]*?href="\/notes\/folders\/bundle-folder"[^]*?note-folder-sheet[^]*?₹249/);
    assert.match(unownedHtml, /href="\/notes\/pdf-note"[\s\S]*₹99[\s\S]*DOCX · 3-page preview/);
});

test("profile banner uploads use multipart and profile-only edits use JSON", async t => {
    const profile = { bio: "**Markdown**", visible: false, showPlatform: false, platformId: null };
    const banner = new File(["banner"], "banner.webp", { type: "image/webp" });
    const requests: RequestInit[] = [];
    t.after(() => { store.dispatch(educatorApi.util.resetApiState()); });
    t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
        assert.equal(url, "/api/educators/visibility");
        requests.push(options);
        return Response.json({ ...profile, publicId: "profile-id" });
    });
    await store.dispatch(educatorApi.endpoints.updateEducatorVisibility.initiate({ ...profile, banner })).unwrap();
    await store.dispatch(educatorApi.endpoints.updateEducatorVisibility.initiate({ ...profile, removeBanner: true })).unwrap();

    const [upload, removal] = requests;
    assert.ok(upload?.body instanceof FormData);
    assert.equal(upload.credentials, "include");
    assert.equal(new Headers(upload.headers).get("X-Orbix-Educator"), "1");
    assert.equal(new Headers(upload.headers).get("Content-Type"), null);
    assert.equal(upload.body.get("profile"), JSON.stringify(profile));
    const uploadedBanner = upload.body.get("banner");
    assert.ok(uploadedBanner instanceof File);
    assert.equal(uploadedBanner.name, banner.name);
    assert.equal(await uploadedBanner.text(), "banner");
    assert.equal(new Headers(removal?.headers).get("Content-Type"), "application/json");
    assert.equal(removal?.body, JSON.stringify({ ...profile, removeBanner: true }));
});

test("notes catalogue limits latest publications and opens the complete subject folder", () => {
    const notes: EducatorNote[] = Array.from({ length: 8 }, (_, index) => {
        const publishedAt = `2026-11-0${index + 1}T00:00:00.000Z`;
        return { id: String(index), folderId: "math", title: `Listing ${index}`, subject: index % 2 ? "Math" : " MATH ", course: "",
            description: "", sample: "", pricePaise: 10000, revision: 1, status: "published", verified: true,
            verificationRequestedAt: publishedAt, verificationRejectedAt: null,
            format: "pdf", fileSize: 100, firstPublishedAt: publishedAt, publishedAt, updatedAt: publishedAt, previewPageCount: 0 };
    });
    const draft: EducatorNote = { ...notes[0]!, id: "draft", folderId: "others", title: "Unpublished listing", subject: "",
        status: "draft", verified: false, verificationRequestedAt: null, firstPublishedAt: null, publishedAt: null, updatedAt: "2026-11-29T00:00:00.000Z" };
    const unlisted: EducatorNote = { ...notes[7]!, id: "unlisted", title: "Hidden listing", status: "unlisted",
        verified: false, verificationRequestedAt: null };
    const items = [...notes, draft, unlisted];
    const folders = [
        { id: "math", key: "math", name: "Math", listed: true, description: "", likeCount: 0, shareCount: 0 },
        { id: "others", key: "others", name: "Others", listed: true, description: "", likeCount: 0, shareCount: 0 },
    ];
    const render = (folderKey: string | null, notesToRender = items, folderRecords = folders) => renderToStaticMarkup(
        <MemoryRouter><ToastProvider><NotesCatalogue notes={notesToRender} folderRecords={folderRecords}
            preferences={defaultNoteCatalogue} folderKey={folderKey} onFolderChange={async () => {}}
            onFolder={() => {}} onEdit={() => {}} onNew={() => {}} onPreferences={() => {}} onRefresh={() => {}} /></ToastProvider></MemoryRouter>);
    const catalogue = render(null);
    assert.match(catalogue, /aria-label="Sort folders"/);
    assert.doesNotMatch(catalogue, /<select\b/);
    assert.equal((catalogue.match(/aria-label="Edit Listing /g) ?? []).length, 6);
    const artworkPanels = /class="block h-24 w-full overflow-hidden rounded-xl pt-1 sm:h-28"/g;
    assert.equal((catalogue.match(artworkPanels) ?? []).length, 8);
    assert.equal((catalogue.match(/class="note-card-front-page"/g) ?? []).length, 6);
    assert.ok(catalogue.indexOf("Listing 7") < catalogue.indexOf("Listing 6"));
    assert.doesNotMatch(catalogue, /Listing 1|Listing 0|Unpublished listing|Hidden listing/);
    assert.match(catalogue, /Others/);
    const emptyCatalogue = render(null, [], folders.slice(1));
    assert.match(emptyCatalogue, /Empty folder/);
    assert.doesNotMatch(emptyCatalogue, /Latest Published/);
    assert.doesNotMatch(render(null, [draft, unlisted]), /Latest Published/);
    assert.doesNotMatch(render(null, [{ ...notes[0]!, verified: false }]), /Latest Published/);
    assert.match(catalogue, /Latest Published/);
    assert.equal((emptyCatalogue.match(/class="note-folder-sheet"/g) ?? []).length, 3);
    assert.doesNotMatch(catalogue, /data-open="true"/);
    const othersFolder = render("others");
    assert.match(othersFolder, /Unpublished listing/);
    assert.equal((othersFolder.match(/class="note-folder-sheet"/g) ?? []).length, 3);
    const mathFolder = render("math");
    assert.match(mathFolder, /data-open="true"/);
    assert.equal((mathFolder.match(/class="note-folder-sheet"/g) ?? []).length, 3);
    assert.equal((mathFolder.match(/aria-label="Edit Listing /g) ?? []).length, 8);
    assert.equal((mathFolder.match(artworkPanels) ?? []).length, 9);
    assert.equal((mathFolder.match(/class="note-card-front-page"/g) ?? []).length, 9);
    assert.match(mathFolder, /Hidden listing/);
    assert.match(mathFolder, /aria-label="Folder view"/);
    assert.match(mathFolder, /aria-label="Share folder"/);
    assert.doesNotMatch(render(null, items, folders.map(folder => ({ ...folder, listed: false }))), /Latest Published/);
    assert.doesNotMatch(catalogue, /Unlisted folders/);
    const mixedFolders = render(null, items, [{ ...folders[0]!, listed: false }, folders[1]!]);
    const listedSection = mixedFolders.match(/<section[^>]*aria-labelledby="note-folder-grid">.*?<\/section>/)?.[0] ?? "";
    const unlistedFolderSection = mixedFolders.match(/<section[^>]*aria-labelledby="unlisted-folders">.*?<\/section>/)?.[0] ?? "";
    assert.match(listedSection, /Others/);
    assert.doesNotMatch(listedSection, /Math/);
    assert.match(unlistedFolderSection, /Math[\s\S]*Unlisted folder/);
    assert.doesNotMatch(unlistedFolderSection, /Others/);
    const allUnlisted = render(null, items, folders.map(folder => ({ ...folder, listed: false })));
    assert.doesNotMatch(allUnlisted, /Subject folders/);
    assert.match(allUnlisted, /Unlisted folders[\s\S]*Sort folders[\s\S]*Math[\s\S]*Others/);
    const openedUnlisted = render("math", items, [{ ...folders[0]!, listed: false }, folders[1]!]);
    assert.match(openedUnlisted, /Unlisted folder/);
    assert.doesNotMatch(openedUnlisted, /Published ·/);
    assert.match(openedUnlisted, /Unlisted ·/);
    assert.match(render("math", items, [{ ...folders[0]!, name: "Renamed folder", key: "renamed folder" }]), /Renamed folder/);
    const reviewed = { ...unlisted, id: "reviewed", title: "Reviewed listing", verified: true };
    const pending = { ...unlisted, id: "pending", title: "Pending listing", verificationRequestedAt: notes[7]!.publishedAt };
    const rejected = { ...unlisted, id: "rejected", title: "Rejected listing", verificationRejectedAt: notes[7]!.publishedAt };
    const reviewCatalogue = render(null, [...items, reviewed, pending, rejected]);
    const reviewSection = reviewCatalogue.match(/<section[^>]*aria-labelledby="unlisted-notes">.*?<\/section>/)?.[0] ?? "";
    assert.match(reviewSection, /aria-label="Edit Reviewed listing".*Verified by Orbix/);
    assert.match(reviewSection, /aria-label="Edit Pending listing".*Awaiting Orbix review/);
    assert.match(reviewSection, /aria-label="Edit Rejected listing".*Verification rejected/);
    assert.deepEqual([draft, unlisted, reviewed, pending, rejected, notes[7]!].map(note => noteCheckoutStatusLabel(note, true)),
        ["Unlisted", "Unlisted", "Unlisted", "Under verification", "Rejected", "Published"]);
    assert.equal(noteCheckoutStatusLabel(notes[7]!, false), "Unlisted");
    assert.doesNotMatch(reviewSection, /Edit (Listing|Hidden listing|Unpublished listing)/);
    assert.doesNotMatch(catalogue, /Unlisted notes/);
    const fileFormats = render("math", [
        { ...notes[0]!, format: "pdf" },
        { ...notes[1]!, format: "doc" },
        { ...notes[2]!, format: "docx" },
        { ...unlisted, format: null },
    ]);
    assert.deepEqual([...fileFormats.matchAll(/<\/svg>(PDF|DOC|DOCX)<\/span>/g)].map(match => match[1]).sort(), ["DOC", "DOCX", "PDF"]);
    assert.deepEqual(buildNoteFolders(items, { sort: "manual", folderOrder: ["others", "previously-deleted"] }, folders).map(folder => folder.key), ["others", "math"]);
    const manualOrder = moveFolderKey(["math", "others"], "math", 1);
    assert.deepEqual(manualOrder, ["others", "math"]);
    assert.deepEqual(buildNoteFolders(items, { sort: "manual", folderOrder: manualOrder }, folders).map(folder => folder.key), manualOrder);
    assert.equal(moveFolderKey(manualOrder, "others", -1), manualOrder);
    assert.deepEqual(buildNoteFolders(items, { sort: "most-notes", folderOrder: [] }, folders).map(folder => folder.key), ["math", "others"]);
    assert.deepEqual(buildNoteFolders(items, { sort: "newest", folderOrder: [] }, folders).map(folder => folder.key), ["math", "others"]);
});

test("buyer view has one checkout action and reserves the sample status row", () => {
    const note = { title: "Operating Systems", subject: "Systems", course: "B.Tech", creatorName: "Digital Lab",
        description: "**Process scheduling** and memory management.", sample: "Excerpt for documents without sample pages.",
        pricePaise: 14950, pageCount: 12 };
    const render = (view: React.ReactNode) => renderToStaticMarkup(<ToastProvider><MemoryRouter>{view}</MemoryRouter></ToastProvider>);
    const pageUrl = (page: number) => `/preview/${page}`;
    const html = render(<NoteBuyerView note={note} previewPageCount={4} pageUrl={pageUrl}
        liked likeCount={2} onLike={() => {}} onShare={() => {}}
        checkout={{ label: "Get full access", ready: true, pricePaise: 14950, onPurchase: () => {} }} />);
    assert.match(html, /<h1[^>]*>Operating Systems<\/h1>/);
    assert.match(html, /Process scheduling and memory management/);
    assert.match(html, /₹149\.50/);
    assert.match(html, /aria-label="Unlike note"/);
    assert.match(html, /Read more/);
    assert.match(html, /Purchase &amp; access details/);
    assert.match(html, /data-preview-status="" class="[^"]*h-8[^"]*"[^>]*>.*Page 1 of 3/);
    assert.doesNotMatch(html, /preview page 4|End of preview|Frequently asked questions|Excerpt for documents/);
    assert.equal((html.match(/Get full access/g) ?? []).length, 1);
    assert.ok(html.indexOf("Get full access") < html.indexOf("About these notes"));
    const creatorPreview = render(<NoteBuyerView preview note={{ ...note, pageCount: 1 }} previewPageCount={1} pageUrl={pageUrl} />);
    assert.match(creatorPreview, /Get full access/);
    assert.doesNotMatch(creatorPreview, /remaining|more pages|End of preview/);
    const restoring = render(<NoteBuyerView preview note={{ ...note, sample: "" }}
        previewPageCount={0} pageUrl={pageUrl} sampleFeedback={<p role="status">Preparing PDF preview…</p>} />);
    assert.match(restoring, /role="status">Preparing PDF preview…/);
    assert.doesNotMatch(restoring, /Scan and upload a document/);
});

test("buyer Markdown keeps headings and suppresses fragment navigation", () => {
    const content = "# Process management\n\n[Jump to section](#process-management)";
    const buyer = renderToStaticMarkup(<ClubMarkdownRenderer content={content} allowRawHtml={false} headingOffset={2} headingAnchors={false} />);
    assert.match(buyer, /<h3[^>]*>Process management<\/h3>/);
    assert.match(buyer, /Jump to section/);
    assert.doesNotMatch(buyer, /href="#|Direct anchor link/);
    const club = renderToStaticMarkup(<ClubMarkdownRenderer content={content} />);
    assert.match(club, /<h1[^>]*id="process-management"/);
    assert.match(club, /href="#process-management"/);
});


test("NoteDeleteDialog renders consequences summary, password eye toggle, error alert, and styled actions", () => {
    const html = renderToStaticMarkup(
        <NoteDeleteDialog
            itemKind="note"
            title="Operating Systems Unit 3"
            error="Incorrect creator password."
            onCancel={() => {}}
            onConfirm={() => {}}
        />,
    );
    assert.match(html, /role="alertdialog"/);
    assert.match(html, /Operating Systems Unit 3/);
    assert.match(html, /Previous buyers keep permanent read access/i);
    assert.match(html, /type="password"/);
    assert.match(html, /Show creator account password/);
    assert.match(html, /Incorrect creator password\./);
    assert.match(html, /Cancel/);
    assert.match(html, /Delete note/);

    const folderHtml = renderToStaticMarkup(
        <NoteDeleteDialog itemKind="folder" title="Algorithms" onCancel={() => {}} onConfirm={() => {}} />,
    );
    assert.match(folderHtml, /Delete this folder permanently\?/);
    assert.match(folderHtml, /Delete folder/);
});

test("folder fields use the shared editor steps and buyer preview", () => {
    const breakdown = notePricingBreakdown(10000);
    assert.equal(breakdown.platformFeePaise, 500);
    assert.equal(breakdown.processingFeePaise, 236);
    assert.equal(breakdown.estimatedNetPaise, 9264);

    const cardHtml = renderToStaticMarkup(<PricingBreakdownCard pricePaise={10000} subjectLabel="Folder price" />);
    assert.match(cardHtml, /Orbix platform commission \(5%\)/);
    assert.match(cardHtml, /₹100\.00/);
    assert.match(cardHtml, /₹92\.64/);

    const renderFolder = (showPreview: boolean) => renderToStaticMarkup(
        <MemoryRouter>
            <ToastProvider>
                <FolderEditorFields
                    showPreview={showPreview}
                    operation={null}
                    setOperation={() => {}}
                    folder={null}
                    notesInFolder={[]}
                    onClose={() => {}}
                    onSyncSnapshot={() => {}}
                    onEditNote={() => {}}
                    onCreateNoteInFolder={() => {}}
                />
            </ToastProvider>
        </MemoryRouter>,
    );
    const fields = renderFolder(false);
    assert.match(fields, /aria-label="Publishing steps"/);
    assert.match(fields, /Details[\s\S]*Notes[\s\S]*Verification[\s\S]*Publish/);
    assert.match(fields, /Folder bundle price \(₹\)/);
    assert.match(fields, /Create unlisted folder/);
    const preview = renderFolder(true);
    assert.match(preview, /orbix-note-buyer/);
    assert.match(preview, /Untitled folder/);
    assert.match(preview, /Buy full folder/);
    assert.match(preview, /Included notes \(0\)/);
    assert.doesNotMatch(preview, /Document sample|Create unlisted folder/);
});

test("PersonalNotesView renders Marketplace first inside workspace frame with top toggle to My Notes", () => {
    const defaultHtml = renderToStaticMarkup(
        <Provider store={store}><MemoryRouter initialEntries={["/my-notes"]}>
            <PersonalNotesView />
        </MemoryRouter></Provider>,
    );
    assert.match(defaultHtml, /bg-\[#FAF6EE\]/);
    assert.match(defaultHtml, /aria-label="Notes workspace view"[^>]+role="tablist"/);
    assert.match(defaultHtml, /role="tab" aria-selected="true"[^>]*>[\s\S]*Explore/);
    assert.match(defaultHtml, /role="tab" aria-selected="false"[^>]*>[\s\S]*My Notes/);
    assert.match(defaultHtml, /Loading notes marketplace/);
    assert.match(defaultHtml, /Find your next study companion/);
    assert.doesNotMatch(defaultHtml, /Sell Your Notes/);
    assert.doesNotMatch(defaultHtml, /rounded-3xl bg-white border-\[3px\]/);

    const libraryTabHtml = renderToStaticMarkup(
        <Provider store={store}><MemoryRouter initialEntries={["/my-notes?tab=my-notes"]}>
            <PersonalNotesView />
        </MemoryRouter></Provider>,
    );
    assert.match(libraryTabHtml, /role="tab" aria-selected="false"[^>]*>[\s\S]*Explore/);
    assert.match(libraryTabHtml, /role="tab" aria-selected="true"[^>]*>[\s\S]*My Notes/);
    assert.match(libraryTabHtml, /Loading your notes library/);

    const folderRedirectHtml = renderToStaticMarkup(
        <Provider store={store}><MemoryRouter initialEntries={["/my-notes?folder=folder-xyz"]}>
            <PersonalNotesView />
        </MemoryRouter></Provider>,
    );
    assert.match(folderRedirectHtml, /role="tab" aria-selected="true"[^>]*>[\s\S]*My Notes/);

    const creatorModeHtml = renderToStaticMarkup(
        <MemoryRouter initialEntries={["/notes"]}>
            <NotesWorkspaceHeader activeTab="marketplace" viewerMode="creator" />
        </MemoryRouter>,
    );
    assert.match(creatorModeHtml, /Signed in as Creator/);
    assert.match(creatorModeHtml, /Back to Creator Notes/);
    assert.match(creatorModeHtml, /href="\/educator\/content\/notes"/);

    assert.equal(getWorkspaceTab("/my-notes"), "my-notes");
    assert.equal(getWorkspaceTab("/notes"), "my-notes");
    assert.equal(getWorkspaceTab("/notes/folders/123"), "my-notes");
    assert.equal(getWorkspaceTab("/notes/123/read"), "my-notes");

    const creatorQueryHtml = renderToStaticMarkup(
        <Provider store={store}><MemoryRouter initialEntries={["/my-notes?creator=48e8022e-8b6a-4bde-bb93-89edc229f9c4"]}>
            <PersonalNotesView />
        </MemoryRouter></Provider>,
    );
    assert.match(creatorQueryHtml, />Marketplace<\/a>/);
    assert.match(creatorQueryHtml, /Loading creator notes and folders/);

    const sampleCreator = {
        publicId: "48e8022e-8b6a-4bde-bb93-89edc229f9c4",
        creatorName: "Creator X",
        username: "creator_x",
        bio: "Algorithms and distributed systems notes.",
        avatarUrl: null,
        platform: "youtube",
        platformVerified: true,
        listedFolderCount: 10,
        bundleFolderCount: 6,
        publishedNoteCount: 21,
        totalLikes: 36,
        subscriberCount: 42,
    };
    const creatorCardsHtml = renderToStaticMarkup(
        <MemoryRouter>
            <MarketplaceCreatorCards
                creators={[sampleCreator]}
                creatorHref={(publicId) => `/my-notes?creator=${encodeURIComponent(publicId)}`}
            />
        </MemoryRouter>,
    );
    assert.match(creatorCardsHtml, /Creator X/);
    assert.match(creatorCardsHtml, /YouTube ownership verified/);
    assert.match(creatorCardsHtml, /21 notes/);
    assert.match(creatorCardsHtml, /6 collections/);
    assert.match(creatorCardsHtml, /href="\/my-notes\?creator=48e8022e-8b6a-4bde-bb93-89edc229f9c4"/);

    const bannerHtml = renderToStaticMarkup(
        <MemoryRouter>
            <CreatorStorefrontBanner creator={sampleCreator} />
        </MemoryRouter>,
    );
    assert.match(bannerHtml, /Creator X/);
    assert.match(bannerHtml, /10 Subject Folders/);
    assert.match(bannerHtml, /21 Published Notes/);
    assert.match(bannerHtml, /42 Subscribers/);
    assert.match(bannerHtml, /href="\/educators\/48e8022e-8b6a-4bde-bb93-89edc229f9c4"/);

    const filterHtml = renderToStaticMarkup(
        <MarketplaceFilterToolbar
            queryText=""
            onQueryChange={() => {}}
            searchAriaLabel="Search Notes Marketplace"
            searchPlaceholder="Search..."
            groupAriaLabel="Filter marketplace"
            activeFilter="all"
            onFilterChange={() => {}}
            options={[
                { value: "all", label: "All (27)" },
                { value: "folders", label: "Folder Bundles (6)" },
                { value: "notes", label: "Individual Notes (21)" },
            ]}
        />,
    );
    assert.match(filterHtml, /aria-haspopup="listbox"/);
    assert.match(filterHtml, /aria-label="Filter marketplace"/);
    assert.match(filterHtml, /All \(27\)/);
    assert.doesNotMatch(filterHtml, /Refresh/);
});
