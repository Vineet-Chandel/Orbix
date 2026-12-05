# Orbix frontend production performance — 2026-12-05

Baseline: release 86c61448dee9 source plus the already-present Create New Event modal fix. Both client builds used Vite production mode, SITE_URL=https://theorbix.world, relative /api, and SEO indexing enabled. No EC2 deployment or production database access.

## Route bundle audit

Static import closure of the production manifest, deduplicated by emitted asset. Gzip is an offline compression estimate, not observed network transfer. Route rows select the route and required shell/feature roots; runtime dynamic imports, images, fonts, request count and below-fold work are excluded. Baseline missing roots reflect modules included eagerly in the entry (or unresolvable chunk mappings); see raw graph.

| Route/feature | Baseline JS gzip kB | Optimized JS gzip kB | Change | Baseline CSS raw kB | Optimized CSS raw kB |
|---|---:|---:|---:|---:|---:|
| entry | 295.3 | 220.0 | -25.5% | 386.6 | 366.1 |
| homepage | 295.3 | 271.4 | -8.1% | 386.6 | 366.1 |
| clubLanding | 296.9 | 270.2 | -9.0% | 386.6 | 366.1 |
| signin | 349.3 | 274.5 | -21.4% | 386.6 | 373.1 |
| signup | 377.2 | 302.9 | -19.7% | 386.6 | 373.1 |
| customers | 298.2 | 236.3 | -20.8% | 386.6 | 366.1 |
| pricing | 298.3 | 236.3 | -20.8% | 386.6 | 366.1 |
| platform | 297.3 | 235.3 | -20.8% | 386.6 | 366.1 |
| blog | 301.6 | 239.7 | -20.5% | 386.6 | 366.1 |
| docsHub | 308.4 | 246.6 | -20.0% | 386.6 | 366.1 |
| about | 882.1 | 822.1 | -6.8% | 386.6 | 366.1 |
| publicProfile | 513.9 | 454.2 | -11.6% | 386.7 | 366.2 |
| publicClub | 437.3 | 363.8 | -16.8% | 386.6 | 366.1 |
| publicCreator | 612.9 | 537.8 | -12.3% | 386.6 | 366.1 |
| publicCertificate | 303.5 | 228.8 | -24.6% | 386.6 | 366.1 |
| events | 391.4 | 318.1 | -18.7% | 386.6 | 366.1 |
| publicEvent | 296.7 | 221.4 | -25.4% | 386.6 | 366.1 |
| docs | 485.4 | 424.6 | -12.5% | 386.6 | 366.1 |
| personalDashboard | 336.8 | 263.4 | -21.8% | 386.6 | 371.9 |
| developmentDashboard | 452.6 | 393.0 | -13.2% | 386.7 | 372.1 |
| connectedPlatforms | 531.2 | 459.8 | -13.4% | 386.6 | 371.9 |
| clubDashboard | 417.4 | 344.3 | -17.5% | 386.6 | 371.9 |
| clubAnalytics | 437.7 | 365.1 | -16.6% | 386.6 | 371.9 |
| clubTeam | 439.7 | 366.7 | -16.6% | 386.6 | 371.9 |
| clubAnnouncements | 433.1 | 360.3 | -16.8% | 389.5 | 374.8 |
| personalExplore | 659.1 | 586.6 | -11.0% | 388.1 | 373.5 |
| personalSettings | 407.7 | 336.7 | -17.4% | 386.6 | 371.9 |
| personalActivity | 563.9 | 492.1 | -12.7% | 386.6 | 371.9 |
| clubEventDetail | 1126.1 | 1055.9 | -6.2% | 387.6 | 372.9 |
| certificates | 709.9 | 637.9 | -10.1% | 387.6 | 372.9 |
| creatorDashboard | 674.5 | 601.4 | -10.8% | 386.6 | 371.9 |
| marketplace | 393.1 | 320.1 | -18.6% | 386.6 | 366.1 |
| adminSignin | 297.6 | 234.4 | -21.2% | 386.6 | 372.9 |
| adminAnalytics | 307.6 | 256.4 | -16.6% | 386.6 | 373.8 |
| adminDashboard | 305.6 | 254.1 | -16.8% | 386.6 | 373.8 |
| adminManagement | 306.4 | 254.9 | -16.8% | 393.9 | 381.2 |
| adminFinance | 323.4 | 272.0 | -15.9% | 398.4 | 385.6 |
| adminCharts | 677.5 | 483.7 | -28.6% | 386.6 | 373.8 |

Full adjacency and asset closures are in route-graph-baseline.json and route-graph-optimized.json. Regenerate with `node Frontend/scripts/performance-bundle-report.mjs Frontend/dist --graph --budget`. CI uploads this report and enforces entry, homepage, sign-in, admin sign-in and CSS budgets.

## Local SSR import + render microbenchmarks

Three separate processes per route per variant; identical empty events/clubs fixture, local macOS, no HTTP/network/database. Cold includes import and first render; warm median of 9 subsequent renders. Baseline SSR was built immediately before splitting the renderer registry, so the comparison isolates SSR route splitting from earlier client optimizations.

| Route | Cold baseline ms | Cold optimized ms | Warm baseline ms | Warm optimized ms | HTML bytes (both) |
|---|---:|---:|---:|---:|---:|
| / | 1154.1 | 559.4 | 5.9 | 3.9 | 23181 |
| /events | 1076.8 | 500.1 | 10.3 | 7.6 | 161969 |
| /clubs | 1222.6 | 523.1 | 5.7 | 4.0 | 19621 |

SSR entry artifact: 2,838,326 → 205,879 bytes (route code moved into split chunks). This is not a claim of equivalent process-memory reduction or production TTFB improvement. Reproduce via Frontend/scripts/performance-ssr-benchmark.mjs.

## Implemented changes and measurements

- Homepage, admin guards/workspace and demo fixtures deferred from unrelated entry routes. Homepage SSR HTML is retained until its initial component is available; anonymous SSR is intentionally not hydrated as the complete authenticated browser tree.
- ECharts registered only the ten chart types used by AdminEChart and their required components/renderer: 1,125,180 → approximately 685,610 bytes in the feature chunk.
- Authentication showcase, admin auth and sidebar motion CSS moved to owning routes. KaTeX remains global to preserve public SSR math styling; safe CSS reduction is below the 30% target.
- Intro readiness no longer waits 850ms or 160ms completion; exit animation 180ms with 240ms fallback, immediate for reduced motion/hidden tab, recovery after 15s. Unit tests validate timing.
- Public anonymous metadata/content requests share one successful response per navigation for up to 10s. Explicit retry bypasses the completed navigation cache, and new navigation aborts old requests. Regression test confirms sequential consumers use 1 request instead of 2 and back navigation is fresh. SSR bootstrap for educator identity reused instead of always refetching. No shared private response caching.
- Existing user-profile in-flight deduplication, authenticated cache resets and route-local loading are retained. No new security exceptions.

## Changes and remaining validation

- Production build (TypeScript + client + SSR) passed; 134 expanded frontend tests, two intro tests and 49 SEO/SSR tests passed. Production route budgets passed.
- Browser preview could not bind 127.0.0.1:4173 (EPERM); Playwright browser traces, real cold/warm network transfer, LCP/FCP/INP/CLS/TBT, main-thread parse/commit profiles, live account sign-in, responsive snapshots and browser memory are not measured. Do not infer these from bundle sizes or local renderer benchmarks.
- Large deferred ELK, Mermaid/Markdown, Cytoscape, PDF, rich text and workspace chunks remain. Feature bundles still dominate event management and creator pages. Defer further splitting until actual browser traces reveal waterfall/interaction costs; no broad virtualisation or memoisation without measurements.
- User-provided production TTFB and host memory baseline is preserved as external diagnostic evidence, not reproduced. No evidence supports increasing EC2 resources. Production DB/Redis timings were not measured.

## Changed source files

- `.github/workflows/ci.yml`
- `Frontend/package.json`
- `Frontend/public/orbix-intro.css`
- `Frontend/public/orbix-intro.js`
- `Frontend/src/App.tsx`
- `Frontend/src/LandingPages/Auth-Pages/Right.tsx`
- `Frontend/src/LandingPages/Auth-Pages/Signup/ClubSignupForm.tsx`
- `Frontend/src/LandingPages/Auth-Pages/Signup/Form.tsx`
- `Frontend/src/admin/AdminAuthFlows.test.tsx`
- `Frontend/src/admin/AdminConsoleShell.tsx`
- `Frontend/src/admin/components/AdminEChart.tsx`
- `Frontend/src/app/Club/ClubDashboardPage.tsx`
- `Frontend/src/app/Club/eventScopePoolSize.test.ts`
- `Frontend/src/app/Dashboard/PersonalWorkspaceLayout.tsx`
- `Frontend/src/app/Educator/EducatorWorkspace.tsx`
- `Frontend/src/app/Educator/PublicEducatorPage.tsx`
- `Frontend/src/data/demoProfileData.ts`
- `Frontend/src/index.css`
- `Frontend/src/main.tsx`
- `Frontend/src/seo/PublicClubDirectory.tsx`
- `Frontend/src/seo/PublicEventPage.tsx`
- `Frontend/src/seo/RouteSeo.tsx`
- `Frontend/src/seo/client.ts`
- `Frontend/src/seo/entry-server.tsx`
- `Frontend/src/store/badgesSlice.ts`
- `Frontend/src/store/contestsSlice.ts`
- `Frontend/src/store/developmentAnalyticsSlice.ts`
- `Frontend/src/store/developmentSlice.ts`
- `Frontend/src/store/practiceAnalyticsSlice.ts`
- `Frontend/src/store/submissionsSlice.ts`
- `Frontend/src/utils/profileApi.ts`
- `Frontend/vite.config.ts`
- `Frontend/scripts/intro.test.mjs`
- `Frontend/scripts/performance-bundle-report.mjs`
- `Frontend/scripts/performance-ssr-benchmark.mjs`
- `Frontend/src/admin/AdminConsoleLoader.tsx`
- `Frontend/src/admin/AdminRouteEntry.tsx`
- `Frontend/src/admin/components/adminEchartsRuntime.ts`
- `Frontend/src/data/demoIdentity.ts`
- `Frontend/src/seo/navigationRequestCache.test.ts`
- `Frontend/src/seo/navigationRequestCache.ts`
