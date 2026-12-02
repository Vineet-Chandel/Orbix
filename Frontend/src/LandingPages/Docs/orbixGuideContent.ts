export type GuideLinkIcon =
    | "layers"
    | "card"
    | "shield"
    | "trophy"
    | "calendar"
    | "book"
    | "compass"
    | "store"
    | "award"
    | "users"
    | "file"
    | "sparkles"
    | "check"
    | "brain";

export type GuidePoint = {
    title: string;
    detail: string;
    tag?: string;
};

export type GuideHighlight = {
    label: string;
    value: string;
    detail: string;
};

export type GuideLink = {
    to: string;
    label: string;
    icon: GuideLinkIcon;
};

export type GuideTopic = {
    id: string;
    title: string;
    badge?: string;
    summary: string;
    highlights?: readonly GuideHighlight[];
    points?: readonly GuidePoint[];
    steps?: boolean;
    links?: readonly GuideLink[];
};

export type GuideChapter = {
    id: string;
    title: string;
    badge: string;
    summary: string;
    topics: readonly GuideTopic[];
};

export type TopologyNode = {
    id: string;
    title: string;
    role: string;
    accent: string;
    summary: string;
    capabilities: readonly string[];
    anchor: string;
};

export const platformMetrics: readonly { label: string; value: string; note: string }[] = [
    { label: "Verified Portals", value: "16", note: "Competitive coding, DSA & GitHub sync" },
    { label: "AISHE Campuses", value: "45,000+", note: "Verified Indian colleges & institutions" },
    { label: "Orbix Score Range", value: "0–10,000", note: "6 canonical concave-weighted pillars" },
    { label: "Account Workspaces", value: "4", note: "Personal, Community, Creator & Marketplace" },
];

export const topologyNodes: readonly TopologyNode[] = [
    {
        id: "personal",
        title: "Personal Account",
        role: "Developers & Learners",
        accent: "bg-[#DDF8CB]",
        summary: "Unifies verified coding platforms, flagship GitHub projects, 7-dimension resume scoring, live rankings, and verifiable event credentials.",
        capabilities: ["16-Platform Sync & Heatmap", "3D Digital Card & QR", "Resume Intelligence & Sync", "Leaderboards & Contest Radar"],
        anchor: "#personal",
    },
    {
        id: "community",
        title: "Community Account (Club Portal)",
        role: "Partner · Campus Clubs",
        accent: "bg-[#EAE0FF]",
        summary: "Institutional workspace for verified student clubs to run Campus Exclusive or Pan-India events, check in QR passes, and build Bayesian credibility.",
        capabilities: ["5-Stage Club Verification", "Campus & National Event Arenas", "QR Check-in & Form Builder", "Certificate Studio & Team Hub"],
        anchor: "#community",
    },
    {
        id: "creator",
        title: "Creator Account (Educator Studio)",
        role: "Partner · Teachers & Builders",
        accent: "bg-[#FFE4DF]",
        summary: "Verified publishing workspace for educators who prove ownership of YouTube, Instagram, Facebook Pages, or Twitch to list study resources.",
        capabilities: ["Primary Channel Proof", "PDF/DOCX Note Publishing", "Reviewed Subject Folders", "Audience & Visit Analytics"],
        anchor: "#creator",
    },
    {
        id: "marketplace",
        title: "Orbix Marketplace & Registry",
        role: "Shared Discovery Layer",
        accent: "bg-[#FFF0B8]",
        summary: "Connects learners with verified study notes, folder bundles, public national events, campus club directories, and SHA-256 credential checks.",
        capabilities: ["Sample Page Previews", "One-Time Purchase & Reader", "Public Events & Clubs", "Cryptographic /verify Portal"],
        anchor: "#marketplace",
    },
];

export const guideChapters: readonly GuideChapter[] = [
    {
        id: "personal",
        title: "Personal account",
        badge: "Developer & Student Workspace",
        summary:
            "Build an authoritative engineering portfolio, synchronize coding platforms without sharing passwords, analyze your résumé against ATS rubrics, compete on AISHE college and global leaderboards, and earn verifiable event credentials.",
        topics: [
            {
                id: "personal-onboarding",
                title: "Create and set up your account",
                badge: "Registration & Login",
                summary:
                    "Choose Personal on the sign-up screen to create an individual developer identity. Register with email and a 6-digit OTP or authenticate via Google or GitHub OAuth, link your AISHE-verified institution, and return anytime via email, username, or social sign-in with optional 2FA.",
                steps: true,
                points: [
                    {
                        title: "Complete registration & email OTP",
                        tag: "Step 1",
                        detail: "Enter your first name, last name, lowercase handle (3–20 characters), email address, strong password, verified college affiliation, and legal consents, then confirm the 6-digit OTP dispatched to your inbox.",
                    },
                    {
                        title: "Sign in & account recovery",
                        tag: "Returning Users",
                        detail: "Sign in using your Personal username or email plus password (or Google/GitHub OAuth). Accounts with two-factor authentication enabled verify a fresh 6-digit email challenge before issuing a session token.",
                    },
                    {
                        title: "Connect & prove ownership of coding handles",
                        tag: "Step 2",
                        detail: "Open Coding Profiles onboarding to link any of the 16 supported portals. Complete the temporary bio/profile proof challenge on supported platforms so Orbix marks your handle as cryptographically verified.",
                    },
                    {
                        title: "Link your AISHE college & verify student status",
                        tag: "Step 3",
                        detail: "Select your university from the verified directory of 45,000+ campuses. When an event or campus leaderboard requires proof of enrollment, complete the student ID OCR + institutional email/phone OTP verification.",
                    },
                ],
                links: [
                    { to: "/auth/signup?tab=personal", label: "Create Personal Account", icon: "sparkles" },
                    { to: "/auth/signin?tab=personal", label: "Personal Sign In", icon: "check" },
                    { to: "/docs/college-verification", label: "Student Verification Standard", icon: "shield" },
                ],
            },
            {
                id: "personal-platforms",
                title: "16 coding platforms & zero-password telemetry",
                badge: "Integrations Engine",
                summary:
                    "Orbix connects 16 genuine coding, competitive programming, and open-source portals using only your public profile handle or read-only OAuth—never passwords or private tokens.",
                highlights: [
                    { label: "Competitive & DSA", value: "10 Portals", detail: "LeetCode, Codeforces, CodeChef, AtCoder, GeeksforGeeks, HackerRank, Code360, InterviewBit, CSES & SPOJ." },
                    { label: "Open Source & Dev", value: "3 Portals", detail: "GitHub commit graphs & repos, GitLab benchmarks, and Kaggle data science profiles." },
                    { label: "Writing & Ecosystem", value: "3 Portals", detail: "Medium architecture articles, Substack technical newsletters, plus HackerEarth & TopCoder ratings." },
                ],
                points: [
                    {
                        title: "Public-profile crawling & scheduled refresh",
                        tag: "Zero Passwords",
                        detail: "Submit only your username or profile URL. Orbix normalizes solved problem counts, Easy/Medium/Hard distributions, contest ratings, active day streaks, and GitHub commit matrices.",
                    },
                    {
                        title: "Tokenized ownership challenges",
                        tag: "Verified Badge",
                        detail: "Platforms eligible for leaderboard and public badge trust require placing a time-limited Orbix verification code in a public profile field or linking via GitHub OAuth.",
                    },
                ],
                links: [
                    { to: "/platforms", label: "Explore Platform Orbit", icon: "layers" },
                    { to: "/docs/supported-platform-registry", label: "Read 16-Platform Registry", icon: "book" },
                ],
            },
            {
                id: "personal-profile",
                title: "Profile, projects, résumé and digital card",
                badge: "Portfolio & Identity",
                summary:
                    "Your Personal dashboard merges multi-platform coding telemetry, 4 curated flagship projects with GitHub AST intelligence, and a live 3D-flippable Digital Developer Card into a single shareable portfolio URL.",
                highlights: [
                    { label: "Flagship Project Slots", value: "4 Curated", detail: "Pinned engineering architectures with SVG banners, tech stack chips, stars, forks & live demo links." },
                    { label: "3D Card Formats", value: "LinkedIn + Story", detail: "1200×627 landscape & 1080×1920 vertical formats with QR code, GitHub grid & 5 themes." },
                    { label: "Recruiter Readiness", value: "Hire Me + PDF", detail: "Toggle Open-to-Work availability, accept recruiter messages & publish an interactive PDF résumé." },
                ],
                points: [
                    {
                        title: "Interactive 3D Digital Developer Card",
                        tag: "Card Studio",
                        detail: "Customize themes (Midnight Indigo, Obsidian Gold, Cyber Emerald, Crimson Ruby, Titanium Slate), choose showcased contests or problem metrics, and flip to reveal your scannable QR code and GitHub contribution dot matrix.",
                    },
                    {
                        title: "Flagship Projects & AST Quality Scorecard",
                        tag: "Project Showcase",
                        detail: "Import repositories or author deep architecture cards with problem statements, key features, stack tags, live endpoints, and documentation links. Pinned projects stay front and center on your public profile.",
                    },
                    {
                        title: "Unified Practice & Development Heatmaps",
                        tag: "Analytics",
                        detail: "Inspect combined 53-week submission calendars, difficulty gauges, contest rating trajectories, and repository language distributions from a single public or private profile view.",
                    },
                ],
                links: [
                    { to: "/profile/u/Vineet-Chandel", label: "Open Live Demo Profile", icon: "card" },
                    { to: "/card", label: "Explore Digital Cards", icon: "sparkles" },
                    { to: "/platforms", label: "Supported Platforms", icon: "layers" },
                ],
            },
            {
                id: "personal-resume",
                title: "Resume Intelligence, 7-dimension scoring & ATS audit",
                badge: "Deterministic Engine",
                summary:
                    "Upload a PDF or Word résumé to run multi-stage AST text extraction, structured fact provenance tracking, and a weighted 7-dimension engineering score with consent-driven profile synchronization.",
                points: [
                    {
                        title: "7 weighted deterministic evaluation dimensions",
                        tag: "v3.0.0 Model",
                        detail: "Scores Impact & Quantified Achievements (25%), Technical Depth (20%), Target Role Alignment (20%), ATS Structure (10%), Clarity & Action Writing (10%), Verified Profiles (10%), and Contact Completeness (5%).",
                    },
                    {
                        title: "Fact provenance & Google XYZ rewrites",
                        tag: "Explainable AI",
                        detail: "Every extracted claim is tagged as explicitly stated, inferred, or externally verified against your Orbix coding profiles—paired with concrete before/after bullet rewrites and missing role keywords.",
                    },
                    {
                        title: "Consent-based Profile Sync",
                        tag: "1-Click Sync",
                        detail: "When your résumé includes skills, links, or headlines missing from your Orbix profile, Profile Sync proposes exact diffs so you approve every update manually.",
                    },
                ],
                links: [
                    { to: "/docs/resume-intelligence-algorithm", label: "Read Resume Engine Architecture", icon: "brain" },
                ],
            },
            {
                id: "personal-rankings",
                title: "Leaderboards and contest calendar",
                badge: "Global & Campus Standings",
                summary:
                    "Orbix Score evaluates verified coding activity on a normalized 0 to 10,000 scale across six canonical pillars. Compare global standings or filter into AISHE college leagues, and track every upcoming competitive round in IST.",
                highlights: [
                    { label: "Scoring Scale", value: "0–10,000", detail: "Concave saturation prevents grinding easy problems from overpowering hard depth." },
                    { label: "Ranking Dimensions", value: "10 Views", detail: "Rank by Orbix Score, solved count, contests, streaks, GitHub commits, or specific platform ratings." },
                    { label: "Contest Sync", value: "12 Portals", detail: "Live countdowns, IST schedules, Google Calendar links & .ics reminders across major judges." },
                ],
                links: [
                    { to: "/leaderboard", label: "Open Live Leaderboards", icon: "trophy" },
                    { to: "/docs/orbix-score-algorithm", label: "Read Scoring Mathematics", icon: "book" },
                    { to: "/events-showcase", label: "Open Full Contest Calendar", icon: "calendar" },
                ],
            },
            {
                id: "personal-privacy",
                title: "Profile visibility, data gating & privacy controls",
                badge: "Security Controls",
                summary:
                    "Switch between Public Showcase Mode and Private Confidentiality Mode from Settings with zero-lag cache invalidation across profiles, recruiter forms, and digital card endpoints.",
                points: [
                    {
                        title: "Public mode: full portfolio & recruiter discovery",
                        tag: "Public",
                        detail: "Displays your 3D Digital Card, connected platform handles and stats, heatmaps, flagship projects, public PDF résumé, Open-to-Work status, and Hire Me inquiry form.",
                    },
                    {
                        title: "Private mode: strict data gating cascade",
                        tag: "Private",
                        detail: "Preserves only minimal identity fields (name, headline, bio, location, college, links, and skills) while blocking multi-platform analytics, submission heatmaps, résumé downloads, Hire Me forms, and QR card sharing.",
                    },
                ],
                links: [
                    { to: "/docs/public-vs-private-profile", label: "Profile Visibility Specification", icon: "shield" },
                ],
            },
            {
                id: "personal-discovery",
                title: "Explore, campus communities, events and learning",
                badge: "Network & Credentials",
                summary:
                    "Discover fellow engineers and educators, explore verified campus clubs, apply to campus or Pan-India events, track team invitations, and store your SHA-256 verifiable certificates and purchased study notes.",
                points: [
                    {
                        title: "People, connections & creator subscriptions",
                        tag: "Network",
                        detail: "Send developer connection requests, manage received/sent requests, subscribe to educators, and accept invitations to join a campus club’s Team Workspace.",
                    },
                    {
                        title: "Events, sharing cooldowns & Certificate Wallet",
                        tag: "Credentials",
                        detail: "Browse eligible events, register solo or as a team, share opportunities internally (with anti-spam 3-invite hourly cooldown safeguards), and access verifiable PDF certificates in Activity.",
                    },
                    {
                        title: "My Notes library",
                        tag: "Learning",
                        detail: "Browse the Notes Marketplace, preview sample excerpts before purchasing, and return to every unlocked note or subject folder inside My Notes.",
                    },
                ],
                links: [
                    { to: "/events", label: "Browse Public Events", icon: "calendar" },
                    { to: "/clubs", label: "Explore Campus Clubs", icon: "users" },
                    { to: "/notes", label: "Open Notes Marketplace", icon: "store" },
                ],
            },
        ],
    },
    {
        id: "community",
        title: "Community account",
        badge: "Club Portal · Institutional",
        summary:
            "Run an officially verified college club, technical chapter, or student society. Community is the Partner workspace for student organizers—known on Orbix as the Club Portal.",
        topics: [
            {
                id: "community-onboarding",
                title: "Apply and get verified",
                badge: "5-Stage Institutional Audit",
                summary:
                    "Choose Partner → Community when registering. Your authorized representative submits the club’s AISHE institution, representative details, public references, and isolated Club Portal credentials, then tracks review progress live.",
                steps: true,
                points: [
                    {
                        title: "Enter club, AISHE campus & representative details",
                        tag: "Step 1",
                        detail: "Select your college from the verified directory to auto-lock city, state, and country; choose your category; add representative role (President, Secretary, Faculty Coordinator, etc.); and provide optional college/club references.",
                    },
                    {
                        title: "Reserve your Club Handle & verify contact channels",
                        tag: "Step 2",
                        detail: "Pick an isolated Club Username (powering /clubs/<handle>) and verify your primary contact email via a 6-digit one-time code before submitting.",
                    },
                    {
                        title: "Pass the 4-pillar Orbix institutional review",
                        tag: "Step 3",
                        detail: "Orbix reviewers inspect anti-squatting uniqueness, official affiliation, and campus outreach confirmation. Sign in under Community anytime while pending to view status or respond to review requests.",
                    },
                ],
                links: [
                    { to: "/auth/signup?tab=club", label: "Register Your Club", icon: "sparkles" },
                    { to: "/auth/signin?tab=club", label: "Club Portal Sign In", icon: "check" },
                    { to: "/docs/club-verification-protocol", label: "Club Verification Protocol", icon: "shield" },
                ],
            },
            {
                id: "community-events",
                title: "Plan, publish and run events",
                badge: "Dual-Scope Event Engine",
                summary:
                    "Create Campus Exclusive events scoped to verified students on your campus or Pan-India National events featured in Orbix’s public directory. Run custom registration forms, multi-stage timelines, live QR check-in, and batch certificate issuance.",
                highlights: [
                    { label: "Event Scopes", value: "Campus / India", detail: "Campus Exclusive enforces institutional eligibility; National Reach opens public discovery." },
                    { label: "Live Operations", value: "QR Check-in", detail: "Scan student entry passes in <2 seconds with real-time turnout percentage tracking." },
                    { label: "Post-Event Proof", value: "Certificate Studio", detail: "Design templates and mint cryptographically signed PDFs with permanent QR URLs." },
                ],
                points: [
                    {
                        title: "Before the event: custom forms, stages & rosters",
                        tag: "Planning",
                        detail: "Configure dates in IST, venue/online mode, team size limits (e.g., 2–4 members), custom application questions via the Form Builder, round schedules, and sponsor hubs.",
                    },
                    {
                        title: "During the event: QR passes & live roster check-in",
                        tag: "Execution",
                        detail: "Coordinate organizers from the Team Workspace, approve or waitlist applicants, scan QR Entry Passes at the door, and monitor live RSVP-to-attendance turnout.",
                    },
                    {
                        title: "After the event: analytics, surveys & Certificate Studio",
                        tag: "Credentials",
                        detail: "Collect structured participant feedback, analyze conversion funnels, and issue tamper-proof certificates backed by SHA-256 hashes in the public registry.",
                    },
                ],
                links: [
                    { to: "/events", label: "See Public Events", icon: "calendar" },
                    { to: "/docs/college-chapters", label: "College Chapters Blueprint", icon: "book" },
                    { to: "/verify", label: "Verify a Certificate", icon: "award" },
                ],
            },
            {
                id: "community-workspace",
                title: "Manage your team, recruitment & Club Credibility",
                badge: "Bayesian Reputation",
                summary:
                    "The Club Portal unites internal chapter operations—teams, tasks, recruitment cycles, and announcements—with public campus discovery and Orbix’s 0–100 Bayesian Club Credibility Engine.",
                points: [
                    {
                        title: "Departments, executive roles & Team Workspace",
                        tag: "Team Ops",
                        detail: "Organize wings (Cloud Architecture, DevOps, Competitive Programming, etc.), send club workspace invitations to Personal accounts, assign tasks, and run Core Recruitment pipelines without spreadsheets.",
                    },
                    {
                        title: "Announcements & email outreach",
                        tag: "Outreach",
                        detail: "Publish rich announcements to the campus feed, target specific audiences, and manage member inquiries from the Club Inbox.",
                    },
                    {
                        title: "0–100 Bayesian Club Credibility Engine",
                        tag: "Accountability",
                        detail: "Combines a 70% lifetime and 30% trailing 365-day evidence blend across 6 dimensions: event delivery, schedule reliability, communication, participant experience, cancellation notice, and certificate integrity.",
                    },
                ],
                links: [
                    { to: "/clubs/aws-swg-psit", label: "Explore Demo Club Profile", icon: "users" },
                    { to: "/clubs", label: "Browse Campus Directory", icon: "compass" },
                    { to: "/docs/club-credibility-algorithm", label: "Club Credibility Algorithm", icon: "award" },
                ],
            },
        ],
    },
    {
        id: "creator",
        title: "Creator account",
        badge: "Educator Studio · Publishing",
        summary:
            "Publish curated study notes and subject folders, showcase verified teaching channels, and track learner engagement. Creator is the dedicated Partner account for educators and technical authors.",
        topics: [
            {
                id: "creator-onboarding",
                title: "Verify your email and primary platform",
                badge: "3-Step Creator Setup",
                summary:
                    "Choose Partner → Creator to create an Educator identity. You’ll confirm your email with a 6-digit code and prove ownership of one active teaching channel before unlocking the Creator workspace.",
                steps: true,
                points: [
                    {
                        title: "Create your Creator identity & credentials",
                        tag: "Step 1",
                        detail: "Enter your first and last name, email address, unique Creator username, strong password, and legal confirmations.",
                    },
                    {
                        title: "Confirm your email with a 6-digit code",
                        tag: "Step 2",
                        detail: "Validate inbox ownership via the segmented 6-digit OTP challenge before proceeding to platform verification.",
                    },
                    {
                        title: "Prove primary platform ownership",
                        tag: "Step 3",
                        detail: "Select YouTube, an eligible Instagram Creator/Business account, Facebook Page, or Twitch channel. Preview your public metrics, then place the temporary Orbix verification code in your channel bio/description (or authorize Facebook Pages) to finalize.",
                    },
                ],
                links: [
                    { to: "/auth/signup?tab=educator", label: "Create Creator Account", icon: "sparkles" },
                    { to: "/auth/signin?tab=educator", label: "Creator Sign In", icon: "check" },
                ],
            },
            {
                id: "creator-workspace",
                title: "Profile, connected channels and analytics",
                badge: "Public Identity",
                summary:
                    "Maintain an educator landing page displaying your verified channels, biography, subscriber count, and published study catalog while tracking public profile visits.",
                points: [
                    {
                        title: "Public Creator profile & multi-channel showcase",
                        tag: "Channels",
                        detail: "Add your banner, category, and bio; manage your primary platform and additional verified links; and control which secondary profiles appear publicly for learners to subscribe.",
                    },
                    {
                        title: "My Content catalog: Notes, Roadmaps & Blogs",
                        tag: "Catalog",
                        detail: "Organize drafts, pending reviews, published study notes, and bundled subject folders in one workspace, alongside upcoming Creator Blogs and Roadmaps sections.",
                    },
                    {
                        title: "Audience analytics & governance settings",
                        tag: "Insights",
                        detail: "Monitor recorded public profile visits and manage your Creator handle, primary platform status, password, and account data from Settings.",
                    },
                ],
            },
            {
                id: "creator-publishing",
                title: "From draft to published note",
                badge: "4-Stage Review Pipeline",
                summary:
                    "Every study resource moves through a four-stage publishing workflow—Details, Upload, Verification, and Publish—ensuring learners receive clean, readable, reviewed documents.",
                steps: true,
                points: [
                    {
                        title: "Author listing metadata & pricing",
                        tag: "1. Details",
                        detail: "Set a clear title, academic subject (e.g., Data Structures, Database Systems, Operating Systems), concise summary, and individual price.",
                    },
                    {
                        title: "Upload PDF or Word document & sample pages",
                        tag: "2. Upload",
                        detail: "Upload a supported PDF, DOC, or DOCX resource so Orbix generates page counts and readable preview thumbnails for buyers.",
                    },
                    {
                        title: "Submit for Orbix verification review",
                        tag: "3. Verification",
                        detail: "Verified drafts remain safely unlisted until approved. Track review progress in the status panel and respond directly to reviewer feedback if revisions are requested.",
                    },
                    {
                        title: "Publish individually or bundle into Subject Folders",
                        tag: "4. Publish",
                        detail: "Publish verified notes individually or group related topics into a Subject Folder with transparent bundle-savings badges.",
                    },
                ],
                links: [
                    { to: "/educator/content/notes", label: "Open Creator Notes Workspace", icon: "file" },
                ],
            },
        ],
    },
    {
        id: "marketplace",
        title: "Orbix Marketplace",
        badge: "Verified Study Catalog",
        summary:
            "The Marketplace bridges verified Creators and Personal learners. Discover single-topic study notes and curated subject folders today, with Creator Blogs and guided Learning Roadmaps expanding the same ecosystem.",
        topics: [
            {
                id: "marketplace-notes",
                title: "Notes and subject folders",
                badge: "Live Catalog",
                summary:
                    "Individual notes cover focused technical topics with worked examples, while subject folders bundle related notes into structured collections with automatic savings calculations.",
                points: [
                    {
                        title: "Discover notes & compare subject folders",
                        tag: "Browse",
                        detail: "Search the Notes Marketplace or inspect any Creator’s public profile to filter between standalone PDF/DOCX notes and multi-note subject folders.",
                    },
                    {
                        title: "Read sample previews before checkout",
                        tag: "Preview",
                        detail: "Inspect creator-supplied excerpts, page counts, format badges, and included note breakdowns inside a subject folder prior to buying.",
                    },
                    {
                        title: "Complete checkout & read in My Notes",
                        tag: "Permanent Library",
                        detail: "Sign in with a Personal account to unlock a note or folder via one-time checkout, then open it anytime inside the distraction-free Orbix Document Reader via My Notes.",
                    },
                ],
                links: [
                    { to: "/notes", label: "Browse Notes Marketplace", icon: "store" },
                    { to: "/my-notes?tab=my-notes", label: "Open My Notes Library", icon: "book" },
                ],
            },
            {
                id: "marketplace-blogs",
                title: "Creator blogs",
                badge: "Planned Expansion",
                summary:
                    "Coming soon. Creator blogs are planned as long-form technical articles published directly from My Content and discoverable by Personal users—such as worked system walkthroughs, post-mortems, or companion guides to published notes. Meanwhile, Orbix’s live engineering workbooks are already readable in the public Blogs hub.",
                links: [
                    { to: "/blogs", label: "Read Engineering Workbooks", icon: "book" },
                ],
            },
            {
                id: "marketplace-roadmaps",
                title: "Learning roadmaps",
                badge: "Planned Expansion",
                summary:
                    "Coming soon. Creators will be able to sequence lessons, notes, and articles into ordered milestone tracks—allowing learners to pick a subject path, follow step-by-step checkpoints, and master topics systematically.",
            },
        ],
    },
    {
        id: "trust",
        title: "Trust & Verification",
        badge: "Institutional & Cryptographic Standards",
        summary:
            "Every profile metric, student affiliation, club account, and event certificate on Orbix is backed by explicit verification standards designed to eliminate impersonation and metric inflation.",
        topics: [
            {
                id: "trust-student-identity",
                title: "Student identity OCR & 72-hour campus safeguard",
                badge: "Institutional Trust",
                summary:
                    "Campus-exclusive events and college leaderboards rely on verified enrollment. Orbix combines automated document OCR, dual institutional email and phone OTPs, human audit, and cooldown locks.",
                points: [
                    {
                        title: "7-step student verification workflow",
                        tag: "Enrollment Proof",
                        detail: "Students submit campus ID or ERP evidence with OCR-assisted field extraction, confirm independent email/mobile OTPs, and receive institutional reviewer approval.",
                    },
                    {
                        title: "72-hour college change protection",
                        tag: "Anti-Gaming",
                        detail: "Frequent switching between AISHE campuses is rate-gated with a 72-hour cooldown lock and re-verification so campus leaderboard standings stay authentic.",
                    },
                ],
                links: [
                    { to: "/docs/college-verification", label: "Student Verification Docs", icon: "shield" },
                ],
            },
            {
                id: "trust-credentials",
                title: "Cryptographic certificates & anti-inflation safeguards",
                badge: "Registry & Integrity",
                summary:
                    "From Certificate Studio SHA-256 verification hashes to idempotent share accounting and diminishing-returns score curves, Orbix protects signal over noise.",
                points: [
                    {
                        title: "Public SHA-256 Certificate Registry",
                        tag: "/verify",
                        detail: "Recruiters and institutions can verify any Orbix-issued event certificate by credential code or QR scan, inspecting the issuer club, recipient, event scope, and SHA-256 fingerprint.",
                    },
                    {
                        title: "Idempotent sharing & 3-invite hourly cooldowns",
                        tag: "Engagement Integrity",
                        detail: "Public event share counters follow deterministic accounting (+1 once per verified unique share, +0 on duplicate self-shares), paired with 3-invitation cycle cooldowns to keep peer invites respectful.",
                    },
                ],
                links: [
                    { to: "/verify", label: "Open Certificate Registry", icon: "award" },
                    { to: "/docs/likes-and-event-sharing", label: "Likes & Sharing Specification", icon: "sparkles" },
                ],
            },
        ],
    },
];
