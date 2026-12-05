// Report the full static import closure for real route chunks from Vite's
// production manifest. Dynamic imports are not counted unless explicitly
// selected as part of the route/shell; no browser timing is inferred.
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
const dist = resolve(process.argv[2] || "dist");
const manifest = JSON.parse(readFileSync(resolve(dist, ".vite/manifest.json"), "utf8"));
const routeRoots = {
  entry: [],
  homepage: ["src/LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Landing.tsx"],
  clubLanding: ["src/LandingPages/Main-Landing-Pages/Club-Account-Landing-Pages/Landing.tsx"],
  signin: ["src/LandingPages/Auth-Pages/Signin/Landing.tsx"],
  signup: ["src/LandingPages/Auth-Pages/Signup/Landing.tsx"],
  customers: ["src/LandingPages/Customers/Landing.tsx"],
  pricing: ["src/LandingPages/Pricing/Landing.tsx"],
  platform: ["src/LandingPages/Platform/Landing.tsx"],
  blog: ["src/LandingPages/Blog/BlogCollectionPage.tsx"],
  docsHub: ["src/LandingPages/Docs/DocsHubPage.tsx"],
  about: ["src/LandingPages/Docs/OrbixGuidePage.tsx"],
  publicProfile: ["src/app/Profile/PublicProfilePage.tsx"],
  publicClub: ["src/app/Club/PublicClubProfilePage.tsx"],
  publicCreator: ["src/app/Educator/PublicEducatorPage.tsx"],
  publicCertificate: ["src/app/Certificates/PublicCertificateVerifyPage.tsx"],
  events: ["src/seo/EventsIndex.tsx"],
  publicEvent: ["src/seo/PublicEventPage.tsx"],
  docs: ["src/LandingPages/Docs/DocsViewerPage.tsx"],
  personalDashboard: ["src/app/Dashboard/PersonalWorkspaceLayout.tsx", "src/app/Dashboard/Landing.tsx"],
  developmentDashboard: ["src/app/Dashboard/PersonalWorkspaceLayout.tsx", "src/app/Dashboard/Landing.tsx", "src/app/Dashboard/DevelopmentGate.tsx"],
  connectedPlatforms: ["src/app/Dashboard/PersonalWorkspaceLayout.tsx", "src/app/Profile/ProfileManager.tsx"],
  clubDashboard: ["src/app/Club/ClubDashboardPage.tsx"],
  clubAnalytics: ["src/app/Club/ClubDashboardPage.tsx", "src/app/Club/ClubEventAnalyticsSection.tsx"],
  clubTeam: ["src/app/Club/ClubDashboardPage.tsx", "src/app/Club/Team/ClubTeamWorkspace.tsx"],
  clubAnnouncements: ["src/app/Club/ClubDashboardPage.tsx", "src/app/Club/ClubAnnouncementsSection.tsx"],
  personalExplore: ["src/app/Dashboard/PersonalWorkspaceLayout.tsx", "src/app/Dashboard/Landing.tsx", "src/app/Explore/ExploreView.tsx"],
  personalSettings: ["src/app/Dashboard/PersonalWorkspaceLayout.tsx", "src/app/Settings/SettingsPage.tsx"],
  personalActivity: ["src/app/Dashboard/PersonalWorkspaceLayout.tsx", "src/app/Dashboard/Landing.tsx", "src/app/Events/StudentActivityView.tsx"],
  clubEventDetail: ["src/app/Club/ClubDashboardPage.tsx", "src/app/Club/ClubEventDetailPage.tsx"],
  certificates: ["src/app/Club/ClubDashboardPage.tsx", "src/app/Club/CertificateStudio/CertificateStudioWorkspace.tsx"],
  creatorDashboard: ["src/app/Educator/EducatorWorkspace.tsx", "src/app/Educator/WorkspacePages.tsx"],
  marketplace: ["src/app/Educator/NotesMarketplaceRoute.tsx"],
  adminSignin: ["src/admin/AdminRouteEntry.tsx", "src/admin/AdminSigninPage.tsx"],
  adminAnalytics: ["src/admin/AdminRouteEntry.tsx", "src/admin/AdminWorkspaceLayout.tsx", "src/admin/AdminAnalyticsPage.tsx"],
  adminDashboard: ["src/admin/AdminRouteEntry.tsx", "src/admin/AdminWorkspaceLayout.tsx", "src/admin/AdminDashboardPage.tsx"],
  adminManagement: ["src/admin/AdminRouteEntry.tsx", "src/admin/AdminWorkspaceLayout.tsx", "src/admin/AdminManagementPage.tsx"],
  adminFinance: ["src/admin/AdminRouteEntry.tsx", "src/admin/AdminWorkspaceLayout.tsx", "src/admin/business/AdminFinancePage.tsx"],
  adminCharts: ["src/admin/AdminRouteEntry.tsx", "src/admin/AdminWorkspaceLayout.tsx", "src/admin/AdminAnalyticsPage.tsx", "src/admin/components/adminEchartsRuntime.ts"],
};
const routes = {};
for (const [route, roots] of Object.entries(routeRoots)) {
  const seen = new Set(), js = new Set(), css = new Set();
  function visit(key) {
    if (seen.has(key) || !manifest[key]) return;
    seen.add(key);
    const chunk = manifest[key];
    if (chunk.file.endsWith(".js")) js.add(chunk.file);
    for (const asset of chunk.css || []) css.add(asset);
    for (const dependency of chunk.imports || []) visit(dependency);
  }
  visit("index.html");
  // The route entry owns CSS; the historical baseline uses Landing directly.
  if (route === "signin" || route === "signup") {
    const entry = roots[0].replace("Landing.tsx", "RouteEntry.tsx");
    if (manifest[entry]) roots[0] = entry;
  }
  // Baseline uses the monolithic ECharts import for the same feature.
  if (route === "adminCharts" && !manifest[roots.at(-1)]) {
    const old = Object.keys(manifest).find(key => /echarts[/\\]index\.js$|^node_modules[/\\]echarts[/\\]/.test(key));
    if (old) roots[roots.length - 1] = old;
  }
  // Rollup can emit a statically shared module under a generated chunk key.
  // Resolve the known club profile shared chunk rather than undercounting it.
  if (route === "publicClub" && !manifest[roots[0]]) {
    const shared = Object.keys(manifest).find(key => /^_PublicClubProfilePage-.*\.js$/.test(key));
    if (shared) roots[0] = shared;
  }
  roots.forEach(visit);
  const measure = files => ({ files: [...files].sort(), rawBytes: [...files].reduce((n, file) => n + statSync(resolve(dist, file)).size, 0),
    gzipBytes: [...files].reduce((n, file) => n + gzipSync(readFileSync(resolve(dist, file))).length, 0) });
  routes[route] = { js: measure(js), css: measure(css), missingRoots: roots.filter(key => !manifest[key]) };
}
const graph = process.argv.includes("--graph") ? Object.fromEntries(Object.entries(manifest).map(([key, value]) => [key, {
  file: value.file, imports: value.imports || [], dynamicImports: value.dynamicImports || [], css: value.css || [],
}])) : undefined;
console.log(JSON.stringify({ routes, ...(graph ? { graph } : {}) }, null, 2));
if (process.argv.includes("--budget")) {
  // Use headroom for minor dependency changes, but catch large eager-import regressions.
  const limits = { entry: 240000, signin: 285000, homepage: 285000, adminSignin: 290000 };
  for (const [route, max] of Object.entries(limits)) {
    if (routes[route].js.gzipBytes > max) {
      console.error(`FAIL: ${route} static JS gzip ${routes[route].js.gzipBytes} exceeds ${max}`);
      process.exitCode = 1;
    }
  }
  if (routes.entry.css.rawBytes > 375000) {
    console.error("FAIL: initial CSS exceeds 375000 bytes");
    process.exitCode = 1;
  }
  // Home must remain a real split route, not silently fall back to entry-only accounting.
  for (const route of ["homepage", "signin", "adminSignin"]) {
    if (routes[route].missingRoots.length) { console.error(`FAIL: missing manifest route root for ${route}`); process.exitCode = 1; }
  }
}
