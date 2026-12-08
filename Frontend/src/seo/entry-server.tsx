import { personalDataApi } from "../store/personalDataApi";
import { educatorApi } from "../store/educatorApi";
import { clubCertificatesApi } from "../store/clubCertificatesApi";
import { ToastProvider } from "../context/ToastContext";
import { StandaloneShowcase } from "./StandaloneShowcase";
import { store as baseStore } from "../store";
import { renderToPipeableStream } from 'react-dom/server';
import { PassThrough } from 'node:stream';
import { StaticRouter, Routes, Route, matchPath } from 'react-router-dom';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import type { PageData } from '../../../shared/seo/metadata';
// Load exactly the selected public renderer. A cold events request must not
// initialize every documentation, profile and landing module in the process.
const publicRenderers: Array<{ pattern: string; render: (data: PageData) => Promise<ReactElement> }> = [
    { pattern: '/', render: async () => { const { default: Page } = await import('../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Landing'); return <Page />; } },
    { pattern: '/clubs', render: async data => { const { default: Page } = await import('../LandingPages/Main-Landing-Pages/Club-Account-Landing-Pages/Landing'); return <Page initialData={data} />; } },
    { pattern: '/platform', render: async () => { const { default: Page } = await import('../LandingPages/Platform/Landing'); return <Page />; } },
    { pattern: '/card', render: async () => { const { Card } = await import('../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Card'); return <StandaloneShowcase path="/card"><Card /></StandaloneShowcase>; } },
    { pattern: '/platforms', render: async () => { const { Platform } = await import('../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Platform'); return <StandaloneShowcase path="/platforms"><Platform /></StandaloneShowcase>; } },
    { pattern: '/events-showcase', render: async () => { const { Events } = await import('../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Events'); return <StandaloneShowcase path="/events-showcase"><Events /></StandaloneShowcase>; } },
    { pattern: '/blogs', render: async () => { const { default: Page } = await import('../LandingPages/Blog/BlogCollectionPage'); return <Page />; } },
    ...['/blog/:hoster/:blogName', '/blog/:hoster/:blogName/:pageId'].map(pattern => ({ pattern, render: async () => { const { default: Page } = await import('../LandingPages/Blog/Landing'); return <Page />; } })),
    { pattern: '/docs', render: async () => { const { default: Page } = await import('../LandingPages/Docs/DocsHubPage'); return <Page />; } },
    { pattern: '/docs/:slug', render: async () => { const { default: Page } = await import('../LandingPages/Docs/DocsViewerPage'); return <Page />; } },
    { pattern: '/privacy', render: async () => { const { default: Page } = await import('../LandingPages/Legal/PrivacyPolicyPage'); return <Page />; } },
    { pattern: '/terms', render: async () => { const { default: Page } = await import('../LandingPages/Legal/TermsConditionsPage'); return <Page />; } },
    { pattern: '/about', render: async () => { const { default: Page } = await import('../LandingPages/Docs/OrbixGuidePage'); return <Page />; } },
    { pattern: '/educators/:publicId', render: async data => { const { PublicEducatorIdentity } = await import('../app/Educator/PublicEducatorIdentity'); return data.entity?.educator ? <PublicEducatorIdentity profile={data.entity.educator} /> : <></>; } },
    { pattern: '/clubs/:slug', render: async data => { const { default: Page } = await import('../app/Club/PublicClubProfilePage'); return <Page initialClubData={data.entity?.club} />; } },
    { pattern: '/events', render: async () => { const { default: Page } = await import('./EventsIndex'); return <Page />; } },
    { pattern: '/events/:eventId', render: async data => { const { default: Page } = await import('./PublicEventPage'); return <Page initialData={data} />; } },
    { pattern: '/leaderboard', render: async () => { const { LeaderboardPage } = await import('../app/Leaderboard/LeaderboardPage'); return <LeaderboardPage />; } },
];

/** Anonymous request-local state only. Never hydrate HTML with a logged-in user's Redux state. */
export async function renderPublicPage(path: string, data: PageData = {}): Promise<string> {
    const pathname = path.split("?")[0] || "/";
    const selected = publicRenderers.find(route => matchPath({ path: route.pattern, end: true }, pathname));
    if (!selected) throw new Error("Unsupported public render route");
    const element = await selected.render(data);
    const initial = baseStore.getState();
    const store = configureStore({ reducer: () => ({ ...initial, user: { ...initial.user, user: null, loading: false, isAuthenticated: false } }), middleware: getDefault => getDefault().concat(personalDataApi.middleware, educatorApi.middleware, clubCertificatesApi.middleware) });
    const tree = <Provider store={store}><ToastProvider><StaticRouter location={path}><Routes>
        <Route path={selected.pattern} element={element} />
    </Routes></StaticRouter></ToastProvider></Provider>;
    return new Promise((resolve,reject) => {
        const output = new PassThrough();
        let html = '';
        let renderError: unknown;
        const timer = setTimeout(() => { stream.abort(); reject(new Error('Public render timed out')); }, 10000);
        output.on('data', chunk => { html += chunk.toString(); });
        output.on('end', () => { clearTimeout(timer); resolve(html); });
        output.on('error', error => { clearTimeout(timer); reject(error); });
        const stream = renderToPipeableStream(tree, {
            onError(error) { renderError = error; },
            onShellError(error) { clearTimeout(timer); reject(error); },
            onAllReady() { if (renderError) { clearTimeout(timer); reject(renderError); } else stream.pipe(output); },
        });
    });
}
