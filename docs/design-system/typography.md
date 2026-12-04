# Orbix typography — Quiet precision

## Design basis and scope

One React/Vite frontend serves public marketing, authentication, Personal, Club, Creator (code name Educator), staff and Administration routes. It uses Tailwind utilities and CSS, with a separate initial loader. The application typography is now unified using Geist Variable (normal and italic, weight range 100–900). Noto Sans Devanagari is a script-specific fallback, and platform monospace is reserved for code and identifiers. No uploaded document, certificate artwork, orbital logo geometry, backend contract or business behavior was intentionally changed.

## Before / audit

- Global Poppins loaded from Google Fonts in HTML, duplicated in CSS and Tailwind. The hero instead used a demo Cubron Grotesk OTF (unverified commercial entitlement, declared falsely as a variable range).
- Blog headings used a serif stack naming Lora and Newsreader without loading either. Browser-dependent fallback was therefore possible.
- The intro CSS separately selected Poppins; dashboard SVG charts had generic sans and monospace; ECharts canvas had its own defaults.
- Numerous headings used 800/900 weight; these competed with surrounding controls and information hierarchy.
- Certificate Studio deliberately supports serif, script, sans and mono choices; standalone banner SVGs, math typesetting, user-selected form styles and certificate artwork are exceptions, not unauthorized application font declarations.
- Unreferenced generated output.css is not imported by the frontend. Existing admin orbital canvas uses its own brand asset/fallback path; preserved.
- The separate inventory in this directory records the original source-level family declarations. It is not a computed-style audit.

## Evaluation

Four temporary same-content specimen directions were authored outside the production application, using hero text, Notes Catalog, Live Activity, navigation, forms and currency examples. Rendering was attempted but Chrome exited 134; localhost Vite fails with EPERM. Consequently the following selection rationale is based on font metadata, available verified assets and typographic design judgment, not claimed screenshot observations.

| Direction | Typeface system | Assessment |
|---|---|---|
| Modern engineering | Geist Variable | Unified normal/italic and compact weights; restrained technical identity; selected provisionally |
| Geometric contemporary | Poppins | Familiar baseline with circular forms; requires separate static files and produces a more geometric density |
| Editorial contrast | Geist with native Georgia headings | Strong editorial differentiation, but splits heading identity and varies across platforms |
| Expressive geometric | Geist with Archivo Black display | Strong display contrast, but fixed heavy weight and less continuity with professional UI |

Geist, Poppins, Archivo Black and Noto font packages were recovered from the local npm cache; licenses accompany the first two shipped families. Geist 5.2.9 and Noto Sans Devanagari 5.3.0 are SIL OFL 1.1. Official Geist source: https://github.com/vercel/geist-font. The original demo font is removed from runtime and source. Poppins is retained only as a certificate font choice through the pre-existing catalog mechanism. No new remote font dependency for core application UI.

## Roles and developer usage

Source of truth: `Frontend/public/fonts/typography.css` for actual faces, aliases and weights; `Frontend/src/index.css` for semantic role classes; Tailwind maps font-sans/display/heading/editorial/mono to those tokens. Use semantic classes for new work rather than hardcoding font-family. Existing local sizing utilities remain available to protect layout-specific constraints.

| Role | Class | Size / weight / line height |
|---|---|---|
| Hero XL | type-display-xl | 40–88px / 600 / 1.04 |
| Display L | type-display-l | 34–64px / 600 / 1.10 |
| Display M | type-display-m | 28–48px / 600 / 1.15 |
| Page title/H1 | type-page-title, type-h1 | 26–36px / 600 / 1.18 |
| Section/H2 | type-section-title, type-h2 | 20–24px / 600 / 1.30 |
| H3 | type-h3 | 20px / 600 / 1.35 |
| Card/H4 | type-card-title, type-h4 | 16px / 600 / 1.40 |
| Body large | type-body-large | 18px / 400 / 1.65 |
| Body | type-body | 15px / 400 / 1.60 |
| Body small | type-body-small | 14px / 400 / 1.50 |
| Navigation/label | type-nav, type-label | 14px / 500 / 1.40 |
| Button | type-button | 14px / 600 / 1.40 |
| Input | type-input | 16px / 400 / 1.50 |
| Metadata/chart | type-metadata, type-chart-label | 13px / 400 / 1.45 |
| Caption | type-caption | 12px / 400 / 1.45 |
| Overline | type-overline | 12px / 600 / 1.40 |
| Badge | type-badge | 12px / 500 / 1.35 |
| Table heading | type-table-heading | 13px / 600 / 1.40 |
| Table cell | type-table-cell | 14px / 400 / 1.50 |
| Metric | type-metric | 28–48px / 600 / 1.10 |
| Code | type-code | .875em / inherited / 1.60 |
| Editorial | type-editorial | 16px / 400 / 1.75, 72ch measure |

Display tracking −.045em; headings −.025em or less as size decreases; normal body neutral; overlines +.08em. Keep semantic HTML heading levels, not merely heading appearance. Use tabular numerals in tables, dates, metrics and numerical controls. Use regular, medium, semibold predominantly; bold selectively for emphasis. Do not set root font size or globally disable zoom. Preserve user-selected document styles. For canvas use the computed UI family after fonts are ready.

## Loading

One Latin normal variable preload (~29 KiB), with italic and extended language subsets requested only by matching glyphs and styles. Noto Devanagari normal files are restricted by unicode-range. Latin extended Geist declares the rupee character range. Other scripts use platform fallbacks. Fonts use swap; no metric override claimed or measured. A future pass should measure CLS and verify actual glyph coverage, shaping and tabular number features in browsers.

## Route coverage

All routes below are covered by the shared entry stylesheet and Tailwind family mapping. This means implementation-level inheritance, not route-specific visual approval. Browser testing is blocked for **every** route; neither logged-in account coverage nor screenshots are claimed. Subsections rendered by state, nested management views and parameterized content inherit the same app rules but must be individually revisited in live QA.

### Public and authentication

- `/` — shared inheritance; visual validation pending.
- `/clubs` — shared inheritance; visual validation pending.
- `/customers` — shared inheritance; visual validation pending.
- `/pricing` — shared inheritance; visual validation pending.
- `/privacy` — shared inheritance; visual validation pending.
- `/privacy-policy` — shared inheritance; visual validation pending.
- `/terms` — shared inheritance; visual validation pending.
- `/terms-and-conditions` — shared inheritance; visual validation pending.
- `/terms-of-service` — shared inheritance; visual validation pending.
- `/events/guardian-consent` — shared inheritance; visual validation pending.
- `/platform` — shared inheritance; visual validation pending.
- `/demo` — shared inheritance; visual validation pending.
- `/demo/profile` — shared inheritance; visual validation pending.
- `/demo-profile` — shared inheritance; visual validation pending.
- `/demo/club` — shared inheritance; visual validation pending.
- `/demo-club` — shared inheritance; visual validation pending.
- `/events` — shared inheritance; visual validation pending.
- `/events/:eventId` — shared inheritance; visual validation pending.
- `/about` — shared inheritance; visual validation pending.
- `/events/:eventId/register` — shared inheritance; visual validation pending.
- `/card` — shared inheritance; visual validation pending.
- `/platforms` — shared inheritance; visual validation pending.
- `/orbit` — shared inheritance; visual validation pending.
- `/events-showcase` — shared inheritance; visual validation pending.
- `/event-calendar` — shared inheritance; visual validation pending.
- `/blog/:hoster/:blogName` — shared inheritance; visual validation pending.
- `/blog/:hoster/:blogName/:pageId` — shared inheritance; visual validation pending.
- `/blogs` — shared inheritance; visual validation pending.
- `/blog` — shared inheritance; visual validation pending.
- `/blogs/:hoster/:blogName` — shared inheritance; visual validation pending.
- `/blogs/:hoster/:blogName/:pageId` — shared inheritance; visual validation pending.
- `/blog/:pageId` — shared inheritance; visual validation pending.
- `/docs` — shared inheritance; visual validation pending.
- `/docs/algorithm` — shared inheritance; visual validation pending.
- `/docs/:slug` — shared inheritance; visual validation pending.
- `/docs/:folderId/:docId` — shared inheritance; visual validation pending.
- `/profile/u/:username` — shared inheritance; visual validation pending.
- `/profile/:username` — shared inheritance; visual validation pending.
- `/u/:username` — shared inheritance; visual validation pending.
- `/verify/certificate/:credentialCode` — shared inheritance; visual validation pending.
- `/verify-cert/:credentialCode` — shared inheritance; visual validation pending.
- `/verify/:credentialCode` — shared inheritance; visual validation pending.
- `/verify` — shared inheritance; visual validation pending.
- `/educators/:publicId` — shared inheritance; visual validation pending.
- `/notes` — shared inheritance; visual validation pending.
- `/notes/:noteId` — shared inheritance; visual validation pending.
- `/notes/:noteId/read` — shared inheritance; visual validation pending.
- `/notes/folders/:folderId` — shared inheritance; visual validation pending.
- `/auth/signup` — shared inheritance; visual validation pending.
- `/auth/signin` — shared inheritance; visual validation pending.
- `/auth/forgot-password` — shared inheritance; visual validation pending.
- `/forgot-password` — shared inheritance; visual validation pending.
- `/auth/callback` — shared inheritance; visual validation pending.
- `/login` — shared inheritance; visual validation pending.
- `/student/activity` — shared inheritance; visual validation pending.
- `/events/tracker` — shared inheritance; visual validation pending.
- `/workspace-invite` — shared inheritance; visual validation pending.
- `/join-club` — shared inheritance; visual validation pending.
- `/clubs/status` — shared inheritance; visual validation pending.
- `/club` — shared inheritance; visual validation pending.
- `/announcements/:announcementId` — shared inheritance; visual validation pending.
- `/clubs/:slug` — shared inheritance; visual validation pending.
- `/staff/club-reviews` — shared inheritance; visual validation pending.
- `/onboarding/college` — shared inheritance; visual validation pending.
- `/onboarding` — shared inheritance; visual validation pending.
- `/auth/profiles` — shared inheritance; visual validation pending.
- `/profile/setup` — shared inheritance; visual validation pending.
- `*` — shared inheritance; visual validation pending.

### Creator

- `/educator` — shared inheritance; visual validation pending.
- `/educator/content` — shared inheritance; visual validation pending.
- `/educator/content/:type` — shared inheritance; visual validation pending.
- `/educator/analytics` — shared inheritance; visual validation pending.
- `/educator/status` — shared inheritance; visual validation pending.
- `/educator/settings` — shared inheritance; visual validation pending.

### Club

- `/club/team-workspace/join` — shared inheritance; visual validation pending.
- `/club/join` — shared inheritance; visual validation pending.
- `/club/status` — shared inheritance; visual validation pending.
- `/club/dashboard` — shared inheritance; visual validation pending.
- `/club/team` — shared inheritance; visual validation pending.
- `/club/team-workspace` — shared inheritance; visual validation pending.
- `/club/recruitment` — shared inheritance; visual validation pending.
- `/club/events` — shared inheritance; visual validation pending.
- `/club/events/:eventId` — shared inheritance; visual validation pending.
- `/club/events/:eventId/checkin` — shared inheritance; visual validation pending.
- `/club/analytics` — shared inheritance; visual validation pending.
- `/club/trends` — shared inheritance; visual validation pending.
- `/club/certificates` — shared inheritance; visual validation pending.
- `/club/feedback-surveys` — shared inheritance; visual validation pending.
- `/club/announcements` — shared inheritance; visual validation pending.
- `/club/credibility` — shared inheritance; visual validation pending.
- `/club/profile` — shared inheritance; visual validation pending.
- `/club/manage-profile` — shared inheritance; visual validation pending.
- `/club/clubs` — shared inheritance; visual validation pending.
- `/club/campus-clubs` — shared inheritance; visual validation pending.
- `/club/other-clubs` — shared inheritance; visual validation pending.
- `/club/settings` — shared inheritance; visual validation pending.
- `/club/inbox` — shared inheritance; visual validation pending.

### Personal

- `/club-announcements` — shared inheritance; visual validation pending.
- `/leaderboard` — shared inheritance; visual validation pending.
- `/dashboard` — shared inheritance; visual validation pending.
- `/college-clubs` — shared inheritance; visual validation pending.
- `/campus-clubs` — shared inheritance; visual validation pending.
- `/college-events` — shared inheritance; visual validation pending.
- `/college-events/:eventId` — shared inheritance; visual validation pending.
- `/college-events/:eventId/:slug` — shared inheritance; visual validation pending.
- `/activity` — shared inheritance; visual validation pending.
- `/applications` — shared inheritance; visual validation pending.
- `/explore` — shared inheritance; visual validation pending.
- `/trends` — shared inheritance; visual validation pending.
- `/reports` — shared inheritance; visual validation pending.
- `/notifications` — shared inheritance; visual validation pending.
- `/inbox` — shared inheritance; visual validation pending.
- `/profile` — shared inheritance; visual validation pending.
- `/settings` — shared inheritance; visual validation pending.
- `/resume` — shared inheritance; visual validation pending.
- `/projects` — shared inheritance; visual validation pending.
- `/my-notes` — shared inheritance; visual validation pending.
- `/wallet` — shared inheritance; visual validation pending.
- `/certificates` — shared inheritance; visual validation pending.
- `/workspace` — shared inheritance; visual validation pending.
- `/workspace/:clubId` — shared inheritance; visual validation pending.
- `/workspace/:clubId/:section` — shared inheritance; visual validation pending.

### Administration

- `/admin/signin` — shared inheritance; visual validation pending.
- `/admin/onboarding/change-password` — shared inheritance; visual validation pending.
- `/admin/onboarding/setup-mfa` — shared inheritance; visual validation pending.
- `/admin/verify` — shared inheritance; visual validation pending.
- `/admin` — shared inheritance; visual validation pending.
- `/admin/dashboard` — shared inheritance; visual validation pending.
- `/admin/live-activity` — shared inheritance; visual validation pending.
- `/admin/analytics` — shared inheritance; visual validation pending.
- `/admin/analytics/:section` — shared inheritance; visual validation pending.
- `/admin/finance` — shared inheritance; visual validation pending.
- `/admin/finance/transactions/:transactionId` — shared inheritance; visual validation pending.
- `/admin/finance/*` — shared inheritance; visual validation pending.
- `/admin/support` — shared inheritance; visual validation pending.
- `/admin/support/*` — shared inheritance; visual validation pending.
- `/admin/announcements` — shared inheritance; visual validation pending.
- `/admin/announcements/*` — shared inheritance; visual validation pending.
- `/admin/reports` — shared inheritance; visual validation pending.
- `/admin/reports/*` — shared inheritance; visual validation pending.
- `/admin/users/*` — shared inheritance; visual validation pending.
- `/admin/clubs/*` — shared inheritance; visual validation pending.
- `/admin/events/*` — shared inheritance; visual validation pending.
- `/admin/creators/*` — shared inheritance; visual validation pending.
- `/admin/marketplace/*` — shared inheritance; visual validation pending.
- `/admin/certificates/*` — shared inheritance; visual validation pending.
- `/admin/leaderboards/*` — shared inheritance; visual validation pending.
- `/admin/connected-profiles/*` — shared inheritance; visual validation pending.

## Validation and follow-up

Run `cd Frontend && node --test typography.test.mjs`, `npm run build`, `npm run lint`, and the existing `npm test`. Ensure a permitted development environment is available before visual sign-off. Test actual public pages and authorized Personal/Club/Creator/Admin identities at 1920, 1536, 1440, 1366, 1024, 768, 430, 390, 360 px widths and 200% zoom. Capture before/after screenshots, computed font-family, loaded faces, clipping, contrast, chart labels, forms, navigation, dialogs, loading states, multilingual examples, and certificate exceptions. The typography tests check declared assets, WOFF2 signatures, licensing notices and mapping; they cannot assert rendering, optical quality or accessibility.

### Execution evidence (4 December 2026)

- Production client + SSR build: passed after the broad heading conversion.
- Typography static tests: 2 passed.
- Existing frontend suite: 100 passed with the installed Backend tsx loader, using the exact existing list of test files. The normal npm command could not resolve the registry.
- Git whitespace validation: passed.
- Initial whole-project lint: Node heap exhausted; a larger-heap retry was started.
- Visual comparison fixture: Chrome exited 134; Vite server bind returned EPERM. No screenshots or measured browser layout outcomes were available.
- No deployment or source changes to Backend/shared/infrastructure.
- Final incremental TypeScript build: passed (exit 0).
- Final client and server-side bundle builds after editorial refinements: passed (exit 0). Bundle-size and ineffective dynamic-import warnings remain.
- Whole-project lint retry with 4096 MiB heap also exhausted memory. No clean lint result is claimed.
