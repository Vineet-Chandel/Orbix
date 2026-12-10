import { initialSeoData } from "./seo/client";
import { StandaloneShowcase } from "./seo/StandaloneShowcase";
import { RouteSeo } from "./seo/RouteSeo";
import {
  loadCardShowcase,
  loadClubEcosystem,
  loadClubLanding,
  loadMainLanding,
  loadProfileShowcase,
  loadPublicClubProfile,
  preloadedLanding,
} from "./seo/initialLandingChunks";
import { normalizeBootPath, reportBootProgress } from "./seo/landingBootReadiness";
import { useEffect, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation } from "react-router-dom";

const LazyMainLanding = lazyWithRetry(loadMainLanding);

// The anonymous SSR document and the browser app are deliberately different
// trees. Preload the landing shell, hero demo profile, and the section right
// below it before dismissing the preloader so the view never opens blank.
export async function prepareInitialHome(pathname: string) {
  const normalized = normalizeBootPath(pathname);
  const trackChunkGroup = (loaders: Array<() => Promise<unknown>>) => {
    reportBootProgress(20);
    let completed = 0;
    return Promise.allSettled(
      loaders.map((load) =>
        load().finally(() => {
          completed += 1;
          reportBootProgress(20 + Math.round((completed / loaders.length) * 52));
        })
      )
    );
  };

  if (normalized === "/") {
    await trackChunkGroup([
      () => loadMainLanding().then((m) => { preloadedLanding.MainLanding = m.default; }),
      () => loadProfileShowcase().then((m) => { preloadedLanding.ProfileShowcase = m.default; }),
      () => loadCardShowcase().then((m) => { preloadedLanding.Card = m.default; }),
    ]);
    return;
  }

  if (normalized === "/clubs") {
    await trackChunkGroup([
      () => loadClubLanding().then((m) => { preloadedLanding.ClubLanding = m.default; }),
      () => loadPublicClubProfile().then((m) => { preloadedLanding.PublicClubProfilePage = m.default; }),
      () => loadClubEcosystem().then((m) => { preloadedLanding.ClubEcosystemShowcase = m.default; }),
    ]);
  }
}

import ProtectedRoute, { ClubProtectedRoute } from "./ProtectedRoute";
import { ToastProvider } from "./context/ToastContext";
import {
  OrbixLoadingProvider,
  DashboardRouteSkeleton,
  DocsRouteSkeleton,
  ContentRouteSkeleton,
  AuthRouteLoader,
} from "./components/ui/loader";
import { OrbixErrorBoundary } from "./components/ui/error/OrbixErrorBoundary";
import { OrbixOfflineBanner } from "./components/ui/network/OrbixOfflineBanner";
import { lazyWithRetry } from "./utils/lazyWithRetry";
import { useAppDispatch, fetchUserProfile } from "./store";
import { ScrollToTop } from "./components/ScrollToTop";
const NotFoundPage = lazyWithRetry(() => import("./pages/NotFoundPage"));

const AnnouncementPermalinkPage = lazyWithRetry(() => import("./app/Club/Announcements/AnnouncementPermalinkPage"));
const MemberAnnouncementsPage = lazyWithRetry(() => import("./app/Club/Announcements/MemberAnnouncementsPage"));

const LazyClubLanding = lazyWithRetry(loadClubLanding);

// Code-split other routes & showcases with resilient retry logic
const EducatorWorkspace = lazyWithRetry(() => import("./app/Educator/EducatorWorkspace"));
const PublicEducatorPage = lazyWithRetry(() => import("./app/Educator/PublicEducatorPage"));
const NotesMarketplaceRoute = lazyWithRetry(() => import("./app/Educator/NotesMarketplaceRoute"));
const PersonalNotesView = lazyWithRetry(() => import("./app/Educator/PersonalNotesView"));
const EducatorOverview = lazyWithRetry(() => import("./app/Educator/WorkspacePages").then(module => ({ default: module.EducatorOverview })));
const EducatorContent = lazyWithRetry(() => import("./app/Educator/WorkspacePages").then(module => ({ default: module.EducatorContent })));
const EducatorContentType = lazyWithRetry(() => import("./app/Educator/WorkspacePages").then(module => ({ default: module.EducatorContentType })));
const EducatorAnalyticsPage = lazyWithRetry(() => import("./app/Educator/WorkspacePages").then(module => ({ default: module.EducatorAnalyticsPage })));
const EducatorSettings = lazyWithRetry(() => import("./app/Educator/EducatorSettings"));
const EducatorProfile = lazyWithRetry(() => import('./app/Educator/EducatorProfile'));
const SignInPage = lazyWithRetry(() => import('./LandingPages/Auth-Pages/Signin/RouteEntry'));
const SignUpPage = lazyWithRetry(() => import('./LandingPages/Auth-Pages/Signup/RouteEntry'));
const OAuthCallbackPage = lazyWithRetry(() => import('./LandingPages/Auth-Pages/OAuthCallbackPage'));
const CustomersPage = lazyWithRetry(() => import("./LandingPages/Customers/Landing"));
const PricingPage = lazyWithRetry(() => import("./LandingPages/Pricing/Landing"));
const PlatformPage = lazyWithRetry(() => import("./LandingPages/Platform/Landing"));
const BlogLanding = lazyWithRetry(() => import("./LandingPages/Blog/Landing"));
const BlogCollectionPage = lazyWithRetry(() => import("./LandingPages/Blog/BlogCollectionPage"));
const DocsHubPage = lazyWithRetry(() => import("./LandingPages/Docs/DocsHubPage"));
const DocsViewerPage = lazyWithRetry(() => import("./LandingPages/Docs/DocsViewerPage"));
const PersonalWorkspaceLayout = lazyWithRetry(() => import("./app/Dashboard/PersonalWorkspaceLayout"));
const Dashboard = lazyWithRetry(() => import("./app/Dashboard/Landing"));
const ProfileManager = lazyWithRetry(() => import("./app/Profile/ProfileManager"));
const SettingsPage = lazyWithRetry(() => import("./app/Settings/SettingsPage"));
const PublicProfilePage = lazyWithRetry(() => import("./app/Profile/PublicProfilePage"));
const CollegeOnboardingPage = lazyWithRetry(() => import("./LandingPages/Auth-Pages/CollegeOnboarding/CollegeOnboardingPage"));
const ProfilesOnboardingPage = lazyWithRetry(() => import("./LandingPages/Auth-Pages/ProfilesOnboarding/ProfilesOnboardingPage"));
const LeaderboardPage = lazyWithRetry(() => import("./app/Leaderboard/LeaderboardPage"));
const EventsIndex = lazyWithRetry(() => import("./seo/EventsIndex"));
const PublicEventPage = lazyWithRetry(() => import("./seo/PublicEventPage"));
const OrbixGuidePage = lazyWithRetry(() => import("./LandingPages/Docs/OrbixGuidePage"));
const Card = lazyWithRetry(() => import("./LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Card").then(m => ({ default: m.Card })));
const Platform = lazyWithRetry(() => import("./LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Platform").then(m => ({ default: m.Platform })));
const Events = lazyWithRetry(() => import("./LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Events").then(m => ({ default: m.Events })));
const ClubStatusPage = lazyWithRetry(() => import("./app/Club/ClubStatusPage"));
const ClubReviewerQueuePage = lazyWithRetry(() => import("./app/Club/ClubReviewerQueuePage"));
const ClubDashboardPage = lazyWithRetry(() => import("./app/Club/ClubDashboardPage"));
const PublicClubProfilePage = lazyWithRetry(() => import("./app/Club/PublicClubProfilePage"));
const PrivacyPolicyPage = lazyWithRetry(() => import("./LandingPages/Legal/PrivacyPolicyPage"));
const TermsConditionsPage = lazyWithRetry(() => import("./LandingPages/Legal/TermsConditionsPage"));
const GuardianConsentPage = lazyWithRetry(() => import("./LandingPages/Legal/GuardianConsentPage"));
const PublicEventRegistrationPage = lazyWithRetry(() => import("./app/Events/PublicEventRegistrationPage"));
const CertificationsPortalPage = lazyWithRetry(() => import("./app/Certificates/CertificationsPortalPage"));
const JoinClubPage = lazyWithRetry(() => import("./app/Club/JoinClubPage"));

// Isolated Phase 1 Administration Console (independent of Personal, Club & Creator auth)
const AdminRootLayout = lazyWithRetry(() => import("./admin/AdminRouteEntry").then(m => ({ default: m.AdminRootLayout })));
const AdminGuestOnlyGuard = lazyWithRetry(() => import("./admin/AdminRouteEntry").then(m => ({ default: m.AdminGuestOnlyGuard })));
const AdminOnboardingGuard = lazyWithRetry(() => import("./admin/AdminRouteEntry").then(m => ({ default: m.AdminOnboardingGuard })));
const AdminProtectedRouteGuard = lazyWithRetry(() => import("./admin/AdminRouteEntry").then(m => ({ default: m.AdminProtectedRouteGuard })));
import { AdminConsoleLoader } from "./admin/AdminConsoleLoader";
const AdminWorkspaceLayout = lazyWithRetry(() => import("./admin/AdminWorkspaceLayout").then(m => ({ default: m.AdminWorkspaceLayout })));
import { MANAGEMENT_WORKSPACES } from "./admin/managementWorkspaces";
const AdminSigninPage = lazyWithRetry(() => import("./admin/AdminSigninPage"));
const AdminChangePasswordPage = lazyWithRetry(() => import("./admin/AdminChangePasswordPage"));
const AdminSetupMfaPage = lazyWithRetry(() => import("./admin/AdminSetupMfaPage"));
const AdminVerifyMfaPage = lazyWithRetry(() => import("./admin/AdminVerifyMfaPage"));
const AdminDashboardPage = lazyWithRetry(() => import("./admin/AdminDashboardPage"));
const AdminLiveActivityPage = lazyWithRetry(() => import("./admin/AdminLiveActivityPage"));
const AdminAnalyticsPage = lazyWithRetry(() => import("./admin/AdminAnalyticsPage"));
const AdminFinancePage = lazyWithRetry(() => import("./admin/business/AdminFinancePage"));
const AdminSupportPage = lazyWithRetry(() => import("./admin/business/AdminSupportPage"));
const AdminAnnouncementsPage = lazyWithRetry(() => import("./admin/business/AdminAnnouncementsPage"));
const AdminReportsPage = lazyWithRetry(() => import("./admin/business/AdminReportsPage"));
const AdminManagementPage = lazyWithRetry(() => import("./admin/AdminManagementPage"));

const LegacyProfileRedirect = () => {
  const { username } = useParams<{ username: string }>();
  if (!username || username === "setup") {
    return <ProfilesOnboardingPage />;
  }
  return <Navigate to={`/profile/u/${encodeURIComponent(username)}`} replace />;
};

const LegacyCertificateVerifyRedirect = () => {
  const { credentialCode } = useParams<{ credentialCode?: string }>();
  const trimmed = credentialCode?.trim();
  if (!trimmed) {
    return <Navigate to="/certifications" replace />;
  }
  return <Navigate to={`/certifications/verify/${encodeURIComponent(trimmed)}`} replace />;
};

const SingleBlogParamRedirect = () => {
  const { pageId } = useParams<{ pageId: string }>();
  if (!pageId || pageId === 'overview') {
    return <Navigate to="/blog/aws-sbg-psit/aws-launchpad-2026" replace />;
  }
  return <Navigate to={`/blog/aws-sbg-psit/aws-launchpad-2026/${pageId}`} replace />;
};

const LegacyActivityRedirect = () => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  if (!params.has("tab") && !params.has("segment")) {
    params.set("tab", "applications");
  }
  return <Navigate to={`/activity?${params.toString()}`} replace />;
};

const PublicClubRoute = () => {
  const location = useLocation();
  return <PublicClubProfilePage initialClubData={initialSeoData(location.pathname)?.entity?.club} />;
};

function LegacyAuthRedirect({ recovery = false }: { recovery?: boolean }) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  if (recovery) params.set("view", "forgot-password");
  const search = params.toString();
  return <Navigate to={`/auth/signin${search ? `?${search}` : ""}`} replace />;
}

const App = () => {
  const MainLanding = preloadedLanding.MainLanding || LazyMainLanding;
  const ClubLanding = preloadedLanding.ClubLanding || LazyClubLanding;
  const dispatch = useAppDispatch();

  // Fetch /profile/me on app load/refresh to sync Redux with active session (never run on isolated /admin portal)
  useEffect(() => {
    if (typeof window !== "undefined" && (window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/"))) {
      return;
    }
    try {
      if (localStorage.getItem("orbix_signed_out")) return;
    } catch { /* Verify the session normally when storage is unavailable. */ }

    if (typeof navigator === "undefined" || navigator.onLine) {
      dispatch(fetchUserProfile());
    }

    const handleOnline = () => {
      if (typeof window !== "undefined" && (window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/"))) {
        return;
      }
      try {
        if (!localStorage.getItem("orbix_signed_out")) {
          dispatch(fetchUserProfile({ force: true }));
        }
      } catch {
        dispatch(fetchUserProfile({ force: true }));
      }
    };

    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [dispatch]);

  return (
    <OrbixLoadingProvider>
      <ToastProvider>
        <BrowserRouter useTransitions={false}>
          {/* Commit location changes so workspace Suspense can show the pending section. */}
          {/* Universal automatic scroll restoration on route navigation */}
          <ScrollToTop />
          <RouteSeo />

          {/* Global Network Connectivity Status Banner */}
          <OrbixOfflineBanner />

          <OrbixErrorBoundary level="route">
            <Suspense fallback={<ContentRouteSkeleton />}>
              <Routes>
                {/* Public Landing & Marketing Pages */}
                <Route path="/" element={<MainLanding />} />
                <Route path="/clubs" element={<ClubLanding />} />
                <Route path="/customers" element={<CustomersPage />} />
                <Route path="/pricing" element={<PricingPage />} />

                {/* Legal & Minor Attendee Consent Routes */}
                <Route path="/privacy" element={<PrivacyPolicyPage />} />
                <Route path="/privacy-policy" element={<Navigate to="/privacy" replace />} />
                <Route path="/terms" element={<TermsConditionsPage />} />
                <Route path="/terms-and-conditions" element={<Navigate to="/terms" replace />} />
                <Route path="/terms-of-service" element={<Navigate to="/terms" replace />} />
                <Route path="/events/guardian-consent" element={<GuardianConsentPage />} />
                <Route path="/platform" element={<PlatformPage />} />
                <Route path="/demo" element={<Navigate to="/profile/u/Vineet-Chandel" replace />} />
                <Route path="/demo/profile" element={<Navigate to="/profile/u/Vineet-Chandel" replace />} />
                <Route path="/demo-profile" element={<Navigate to="/profile/u/Vineet-Chandel" replace />} />
                <Route path="/demo/club" element={<Navigate to="/clubs/aws-swg-psit" replace />} />
                <Route path="/demo-club" element={<Navigate to="/clubs/aws-swg-psit" replace />} />
                <Route path="/events" element={<EventsIndex />} />
                <Route path="/events/:eventId" element={<PublicEventPage />} />
                <Route path="/about" element={<OrbixGuidePage />} />
                <Route path="/events/:eventId/register" element={<PublicEventRegistrationPage />} />
                <Route path="/card" element={<StandaloneShowcase path="/card"><Card /></StandaloneShowcase>} />
                <Route path="/platforms" element={<StandaloneShowcase path="/platforms"><Platform /></StandaloneShowcase>} />
                <Route path="/orbit" element={<Platform />} />
                <Route path="/events-showcase" element={<StandaloneShowcase path="/events-showcase"><Events /></StandaloneShowcase>} />
                <Route path="/event-calendar" element={<Events />} />

                {/* Blog / Documentation Pages — /blog/hoster_name/blog_name/:pageId */}
                <Route path="/blog/:hoster/:blogName" element={<BlogLanding />} />
                <Route path="/blog/:hoster/:blogName/:pageId" element={<BlogLanding />} />

                {/* Blog Collection Hub Routes */}
                <Route path="/blogs" element={<BlogCollectionPage />} />
                <Route path="/blog" element={<BlogCollectionPage />} />
                <Route path="/blogs/:hoster/:blogName" element={<BlogLanding />} />
                <Route path="/blogs/:hoster/:blogName/:pageId" element={<BlogLanding />} />
                <Route path="/blog/:pageId" element={<SingleBlogParamRedirect />} />

                {/* Docs Routes */}
                <Route path="/docs" element={<Suspense fallback={<DocsRouteSkeleton />}><DocsHubPage /></Suspense>} />
                <Route path="/docs/algorithm" element={<Suspense fallback={<DocsRouteSkeleton />}><DocsViewerPage /></Suspense>} />
                <Route path="/docs/:slug" element={<Suspense fallback={<DocsRouteSkeleton />}><DocsViewerPage /></Suspense>} />
                <Route path="/docs/:folderId/:docId" element={<Suspense fallback={<DocsRouteSkeleton />}><DocsViewerPage /></Suspense>} />

                {/* Public Shareable Profile Showcase Route */}
                <Route path="/profile/u/:username" element={<PublicProfilePage />} />
                <Route path="/profile/:username" element={<LegacyProfileRedirect />} />
                <Route path="/u/:username" element={<LegacyProfileRedirect />} />

                {/* Public Certificate Verification Routes */}
                <Route path="/certifications" element={<CertificationsPortalPage />} />
                <Route path="/certifications/verify/:verificationId" element={<CertificationsPortalPage />} />
                <Route path="/verify/certificate/:credentialCode" element={<LegacyCertificateVerifyRedirect />} />
                <Route path="/verify/cert/:credentialCode" element={<LegacyCertificateVerifyRedirect />} />
                <Route path="/verify-cert/:credentialCode" element={<LegacyCertificateVerifyRedirect />} />
                <Route path="/verify/:credentialCode" element={<LegacyCertificateVerifyRedirect />} />
                <Route path="/verify" element={<LegacyCertificateVerifyRedirect />} />

                {/* Auth Pages */}
                <Route path="/educators/:publicId" element={<PublicEducatorPage />} />
                <Route path="/notes" element={<NotesMarketplaceRoute mode="index" />} />
                <Route path="/notes/:noteId" element={<NotesMarketplaceRoute mode="note" />} />
                <Route path="/notes/:noteId/read" element={<NotesMarketplaceRoute mode="reader" />} />
                <Route path="/notes/folders/:folderId" element={<NotesMarketplaceRoute mode="folder" />} />
                <Route path="/educator" element={<Suspense fallback={<AuthRouteLoader label="Opening your educator workspace…" />}><EducatorWorkspace /></Suspense>}>
                    <Route index element={<EducatorOverview />} />
                    <Route path="/educator/content" element={<EducatorContent />} />
                    <Route path="/educator/content/:type" element={<EducatorContentType />} />
                    <Route path="/educator/analytics" element={<EducatorAnalyticsPage />} />
                    <Route path="/educator/status" element={<EducatorProfile />} />
                    <Route path="/educator/settings" element={<EducatorSettings />} />
                </Route>
                <Route path="/auth/signup" element={<Suspense fallback={<AuthRouteLoader label="Loading the sign-up form…" />}><SignUpPage /></Suspense>} />
                <Route path="/auth/signin" element={<Suspense fallback={<AuthRouteLoader label="Loading the sign-in form…" />}><SignInPage /></Suspense>} />
                <Route path="/auth/forgot-password" element={<LegacyAuthRedirect recovery />} />
                <Route path="/forgot-password" element={<LegacyAuthRedirect recovery />} />
                <Route path="/auth/callback" element={<OAuthCallbackPage />} />
                <Route path="/login" element={<LegacyAuthRedirect />} />

                {/* Legacy Activity, Tracker & Invitation Redirects */}
                <Route path="/student/activity" element={<LegacyActivityRedirect />} />
                <Route path="/events/tracker" element={<LegacyActivityRedirect />} />
                <Route path="/workspace-invite" element={<JoinClubPage />} />

                {/* Club Verification, Dedicated Dashboard & Public Presence */}
                <Route path="/club/team-workspace/join" element={<JoinClubPage />} />
                <Route path="/join-club" element={<JoinClubPage />} />
                <Route path="/club/join" element={<JoinClubPage />} />
                <Route element={<Suspense fallback={<DashboardRouteSkeleton showSidebar />}><ClubProtectedRoute /></Suspense>}>
                  <Route path="/club/status" element={<ClubStatusPage />} />
                  <Route path="/clubs/status" element={<Navigate to="/club/status" replace />} />
                  <Route path="/club" element={<Navigate to="/club/dashboard" replace />} />
                  <Route path="/club/dashboard" element={<ClubDashboardPage />} />
                  <Route path="/club/team" element={<ClubDashboardPage />} />
                  <Route path="/club/team-workspace" element={<ClubDashboardPage />} />
                  <Route path="/club/recruitment" element={<ClubDashboardPage />} />
                  <Route path="/club/events" element={<ClubDashboardPage />} />
                  <Route path="/club/events/:eventId" element={<ClubDashboardPage />} />
                  <Route path="/club/events/:eventId/checkin" element={<ClubDashboardPage />} />
                  <Route path="/club/analytics" element={<ClubDashboardPage />} />
                  <Route path="/club/trends" element={<Navigate to="/club/analytics" replace />} />
                  <Route path="/club/certificates" element={<ClubDashboardPage />} />
                  <Route path="/club/feedback-surveys" element={<ClubDashboardPage />} />
                  <Route path="/club/announcements" element={<ClubDashboardPage />} />
                  <Route path="/club/credibility" element={<Navigate to="/club/dashboard" replace />} />
                  <Route path="/club/profile" element={<ClubDashboardPage />} />
                  <Route path="/club/manage-profile" element={<Navigate to="/club/profile" replace />} />
                  <Route path="/club/clubs" element={<ClubDashboardPage />} />
                  <Route path="/club/campus-clubs" element={<Navigate to="/club/clubs" replace />} />
                  <Route path="/club/other-clubs" element={<Navigate to="/club/clubs" replace />} />
                  <Route path="/club/settings" element={<ClubDashboardPage />} />
                  <Route path="/club/inbox" element={<ClubDashboardPage />} />
                </Route>
                <Route path="/announcements/:announcementId" element={<AnnouncementPermalinkPage />} />
                <Route path="/clubs/:slug" element={<PublicClubRoute />} />
                <Route path="/staff/club-reviews" element={<ClubReviewerQueuePage />} />

                {/* New User Onboarding & Profiles Links Setup */}
                <Route path="/onboarding/college" element={<CollegeOnboardingPage />} />
                <Route path="/onboarding" element={<ProfilesOnboardingPage />} />
                <Route path="/auth/profiles" element={<ProfilesOnboardingPage />} />
                <Route path="/profile/setup" element={<ProfilesOnboardingPage />} />

                {/* Personal workspace and public leaderboard */}
                <Route element={<Suspense fallback={<DashboardRouteSkeleton showSidebar />}><ProtectedRoute /></Suspense>}>
                  <Route path="/club-announcements" element={<MemberAnnouncementsPage />} />
                  <Route element={<PersonalWorkspaceLayout />}>
                    <Route path="/leaderboard" element={<LeaderboardPage />} />
                    <Route path="/dashboard" element={<Dashboard />} />
                    <Route path="/college-clubs" element={<Dashboard />} />
                    <Route path="/campus-clubs" element={<Dashboard />} />
                    <Route path="/college-events" element={<Dashboard />} />
                    <Route path="/college-events/:eventId" element={<Dashboard />} />
                    <Route path="/college-events/:eventId/:slug" element={<Dashboard />} />
                    <Route path="/activity" element={<Dashboard />} />
                    <Route path="/applications" element={<Dashboard />} />
                    <Route path="/explore" element={<Dashboard />} />
                    <Route path="/trends" element={<Dashboard />} />
                    <Route path="/reports" element={<Dashboard />} />
                    <Route path="/notifications" element={<Dashboard />} />
                    <Route path="/inbox" element={<Dashboard />} />
                    <Route path="/profile" element={<ProfileManager />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="/resume" element={<Dashboard />} />
                    <Route path="/projects" element={<Dashboard />} />
                    <Route path="/my-notes" element={<PersonalNotesView />} />
                    <Route path="/wallet" element={<Navigate to="/activity?tab=certificates" replace />} />
                    <Route path="/certificates" element={<Navigate to="/activity?tab=certificates" replace />} />
                    <Route path="/workspace" element={<Dashboard />} />
                    <Route path="/workspace/:clubId" element={<Dashboard />} />
                    <Route path="/workspace/:clubId/:section" element={<Dashboard />} />
                  </Route>
                </Route>

                {/* Isolated Phase 1 Administration Console Routes */}
                <Route element={<Suspense fallback={<AdminConsoleLoader />}><AdminRootLayout /></Suspense>}>
                  <Route element={<AdminGuestOnlyGuard />}>
                    <Route path="/admin/signin" element={<AdminSigninPage />} />
                  </Route>
                  <Route element={<AdminOnboardingGuard allowedSteps={["change_initial_password"]} />}>
                    <Route path="/admin/onboarding/change-password" element={<AdminChangePasswordPage />} />
                  </Route>
                  <Route element={<AdminOnboardingGuard allowedSteps={["mfa_setup_required", "acknowledge_recovery_codes"]} />}>
                    <Route path="/admin/onboarding/setup-mfa" element={<AdminSetupMfaPage />} />
                  </Route>
                  <Route element={<AdminOnboardingGuard allowedSteps={["mfa_verify_required"]} />}>
                    <Route path="/admin/verify" element={<AdminVerifyMfaPage />} />
                  </Route>
                  <Route element={<AdminProtectedRouteGuard />}>
                    <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
                    <Route element={<AdminWorkspaceLayout />}>
                      <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
                      <Route path="/admin/live-activity" element={<AdminLiveActivityPage />} />
                      <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
                      <Route path="/admin/analytics/:section" element={<AdminAnalyticsPage />} />
                      <Route path="/admin/finance" element={<AdminFinancePage />} />
                      <Route path="/admin/finance/transactions/:transactionId" element={<AdminFinancePage />} />
                      <Route path="/admin/finance/*" element={<AdminFinancePage />} />
                      <Route path="/admin/support" element={<AdminSupportPage />} />
                      <Route path="/admin/support/*" element={<AdminSupportPage />} />
                      <Route path="/admin/announcements" element={<AdminAnnouncementsPage />} />
                      <Route path="/admin/announcements/*" element={<AdminAnnouncementsPage />} />
                      <Route path="/admin/reports" element={<AdminReportsPage />} />
                      <Route path="/admin/reports/*" element={<AdminReportsPage />} />
                      {MANAGEMENT_WORKSPACES.map((workspace) => (
                        <Route
                          key={workspace.id}
                          path={`/admin/${workspace.id}/*`}
                          element={<AdminManagementPage key={workspace.id} workspace={workspace} />}
                        />
                      ))}
                    </Route>
                  </Route>
                </Route>

                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </OrbixErrorBoundary>
        </BrowserRouter>
      </ToastProvider>
    </OrbixLoadingProvider>
  );
};

export default App;
