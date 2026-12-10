import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import userReducer, { type User } from "../../store/userSlice";
import { educatorApi } from "../../store/educatorApi";
import { personalDataApi } from "../../store/personalDataApi";
import { ToastProvider } from "../../context/ToastContext";
import NavBar from "./Landing";
import { NavAccountPanel } from "./NavAccountDropdown";
import {
    getNavAccountFields,
    getNavAccountHeaderLink,
    isApprovedClubAccount,
    resolveNavAccountKind,
} from "./navAccountConfig";

const personalUser = {
    id: "user-1",
    firstName: "Vineet",
    lastName: "Chandel",
    gmail: "vineet@example.com",
    username: "Vineet-Chandel",
    accountType: "personal",
};

const approvedClubUser = {
    id: "club-user-1",
    firstName: "AWS",
    lastName: "Club",
    gmail: "aws@psit.edu",
    username: "aws-swg-psit",
    accountType: "club",
    clubStatus: "approved",
    verifiedClub: {
        id: "club-1",
        name: "AWS SWG PSIT",
        slug: "aws-swg-psit",
        collegeName: "PSIT Kanpur",
        logoUrl: null,
    },
};

const pendingClubUser = {
    id: "club-user-2",
    firstName: "Cloud",
    lastName: "Chapter",
    gmail: "cloud@psit.edu",
    username: "cloud-psit",
    accountType: "club",
    clubStatus: "under_review",
    verifiedClub: null,
};

const creatorAccount = {
    id: "edu-1",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@orbix.dev",
    creatorName: "Ada Academy",
    emailVerifiedAt: "2026-01-01T00:00:00.000Z",
    platform: {
        id: "plat-1",
        platform: "youtube" as const,
        reference: "@adaacademy",
        verifiedAt: "2026-01-02T00:00:00.000Z",
        canonicalUrl: "https://youtube.com/@adaacademy",
    },
    capabilities: { youtube: true, instagram: true, twitch: true, facebook: true },
};

test("resolveNavAccountKind and field mappings cover Personal, Club (approved/pending), and Creator", () => {
    assert.equal(resolveNavAccountKind({ isLoggedIn: false, hasCreator: false }), null);
    assert.equal(resolveNavAccountKind({ isLoggedIn: true, accountType: "personal", hasCreator: false }), "personal");
    assert.equal(resolveNavAccountKind({ isLoggedIn: true, accountType: "club", hasCreator: false }), "club");
    assert.equal(resolveNavAccountKind({ isLoggedIn: false, hasCreator: true }), "creator");

    assert.equal(isApprovedClubAccount(approvedClubUser), true);
    assert.equal(isApprovedClubAccount(pendingClubUser), false);

    const personalFields = getNavAccountFields("personal", personalUser);
    assert.deepEqual(
        personalFields.map((f) => f.to),
        ["/leaderboard", "/explore", "/college-events", "/college-clubs", "/projects", "/resume", "/profile", "/settings"]
    );
    assert.deepEqual(getNavAccountHeaderLink("personal", personalUser), {
        label: "Public Card",
        to: "/profile/u/Vineet-Chandel",
    });

    const approvedClubFields = getNavAccountFields("club", approvedClubUser);
    assert.deepEqual(
        approvedClubFields.map((f) => f.to),
        ["/club/events", "/club/analytics", "/club/certificates", "/club/team-workspace", "/club/recruitment", "/club/announcements", "/club/profile", "/club/settings"]
    );
    assert.deepEqual(getNavAccountHeaderLink("club", approvedClubUser), {
        label: "Public Page",
        to: "/clubs/aws-swg-psit",
    });

    const pendingClubFields = getNavAccountFields("club", pendingClubUser);
    assert.deepEqual(
        pendingClubFields.map((f) => f.to),
        ["/club/status", "/clubs", "/docs", "/blogs"]
    );

    const creatorFields = getNavAccountFields("creator", null);
    assert.deepEqual(
        creatorFields.map((f) => f.to),
        ["/educator", "/educator/content/notes", "/educator/content/roadmaps", "/educator/content/blogs", "/educator/analytics", "/educator/status", "/notes", "/educator/settings"]
    );
    assert.deepEqual(getNavAccountHeaderLink("creator", null, creatorAccount), {
        label: "Public Settings",
        to: "/educator/status",
    });
});

test("NavAccountPanel renders Neo-Brutalist sections, notifications, account fields, and sign out for all 3 logins", () => {
    const renderPanel = (kind: "personal" | "club" | "creator") =>
        renderToStaticMarkup(
            <MemoryRouter initialEntries={["/"]}>
                <NavAccountPanel
                    accountKind={kind}
                    currentUser={kind === "personal" ? personalUser : kind === "club" ? approvedClubUser : null}
                    creator={kind === "creator" ? creatorAccount : undefined}
                    displayName={kind === "personal" ? "Vineet Chandel" : kind === "club" ? "AWS SWG PSIT" : "Ada Academy"}
                    avatarSrc="/default-avatar.png"
                    unreadCount={kind === "personal" ? 3 : kind === "club" ? 2 : 1}
                    isNotificationsOpen={true}
                    onToggleNotifications={() => {}}
                    loadingNotifications={false}
                    notifications={[]}
                    clubInboxItems={[]}
                    creatorAnnouncements={[]}
                    deletingNotificationId={null}
                    onDeleteNotification={() => {}}
                    onNavigatePath={() => {}}
                    onCloseMenu={() => {}}
                    onSignOut={() => {}}
                    signingOut={false}
                    formatRelativeTime={() => "Just now"}
                />
            </MemoryRouter>
        );

    const personalHtml = renderPanel("personal");
    assert.match(personalHtml, /PERSONAL/);
    assert.match(personalHtml, /Notifications/);
    assert.match(personalHtml, /3 NEW/);
    assert.match(personalHtml, /Leaderboard/);
    assert.match(personalHtml, /Explore/);
    assert.match(personalHtml, /End personal session/);
    assert.match(personalHtml, /Sign out/);

    const clubHtml = renderPanel("club");
    assert.match(clubHtml, /CLUB/);
    assert.match(clubHtml, /Club Inbox/);
    assert.match(clubHtml, /2 NEW/);
    assert.match(clubHtml, /Event Tracking/);
    assert.match(clubHtml, /Certificates/);
    assert.match(clubHtml, /End club session/);
    assert.match(clubHtml, /Sign out/);

    const creatorHtml = renderPanel("creator");
    assert.match(creatorHtml, /CREATOR/);
    assert.match(creatorHtml, /Creator Updates/);
    assert.match(creatorHtml, /1 NEW/);
    assert.match(creatorHtml, /My Notes/);
    assert.match(creatorHtml, /Analytics/);
    assert.match(creatorHtml, /End creator session/);
    assert.match(creatorHtml, /Sign out/);
});

test("NavBar renders three-dot account trigger for logged-in personal, club, and creator accounts and Sign in for guests", async () => {
    const makeStore = async (user: User | null, withCreator = false) => {
        const s = configureStore({
            reducer: {
                user: userReducer,
                [educatorApi.reducerPath]: educatorApi.reducer,
                [personalDataApi.reducerPath]: personalDataApi.reducer,
            },
            preloadedState: {
                user: {
                    user,
                    isAuthenticated: Boolean(user),
                    loading: false,
                    error: null,
                    lastFetchedAt: null,
                    currentRequestId: undefined,
                },
            },
            middleware: (getDefault) => getDefault().concat(personalDataApi.middleware, educatorApi.middleware),
        });
        if (withCreator) {
            await s.dispatch(educatorApi.util.upsertQueryData("educatorStatus", undefined, creatorAccount));
        }
        return s;
    };

    const renderNav = async (user: User | null, withCreator = false) => {
        const testStore = await makeStore(user, withCreator);
        return renderToStaticMarkup(
            <Provider store={testStore}>
                <ToastProvider>
                    <MemoryRouter initialEntries={["/"]}>
                        <NavBar />
                    </MemoryRouter>
                </ToastProvider>
            </Provider>
        );
    };

    const guestHtml = await renderNav(null);
    assert.doesNotMatch(guestHtml, /aria-label="Open personal account menu"/);
    assert.doesNotMatch(guestHtml, /aria-label="Open club account menu"/);
    assert.doesNotMatch(guestHtml, /aria-label="Open creator account menu"/);
    assert.doesNotMatch(guestHtml, />Workspace</);
    assert.match(guestHtml, /(>Sign in<|>Checking…<)/);
    assert.match(guestHtml, /data-pixel-color="blue"/);

    const personalNavHtml = await renderNav(personalUser);
    assert.match(personalNavHtml, />Workspace</);
    assert.match(personalNavHtml, /aria-label="Open personal account menu"/);
    assert.match(personalNavHtml, /<button[^>]*aria-label="Open personal account menu"[^>]*class="[^"]*bg-transparent border-0 shadow-none[^"]*"/);
    assert.doesNotMatch(personalNavHtml, /<button[^>]*aria-label="Open personal account menu"[^>]*class="[^"]*border-2[^"]*"/);
    assert.match(personalNavHtml, /data-pixel-color="black"/);

    const clubNavHtml = await renderNav(approvedClubUser);
    assert.match(clubNavHtml, />Workspace</);
    assert.match(clubNavHtml, /aria-label="Open club account menu"/);
    assert.match(clubNavHtml, /data-pixel-color="green"/);

    const pendingClubNavHtml = await renderNav(pendingClubUser);
    assert.match(pendingClubNavHtml, />Workspace</);
    assert.match(pendingClubNavHtml, /data-pixel-color="yellow"/);

    const creatorNavHtml = await renderNav(null, true);
    assert.match(creatorNavHtml, />Workspace</);
    assert.match(creatorNavHtml, /aria-label="Open creator account menu"/);
    assert.match(creatorNavHtml, /data-pixel-color="purple"/);
});
