export type GuideTopic = {
    id: string;
    title: string;
    summary: string;
    points?: readonly { title: string; detail: string }[];
    steps?: boolean;
    links?: readonly { to: string; label: string }[];
};

export type GuideChapter = {
    id: string;
    title: string;
    summary: string;
    topics: readonly GuideTopic[];
};

export const guideChapters: readonly GuideChapter[] = [
    {
        id: 'personal', title: 'Personal account',
        summary: 'Build a developer profile, keep up with your coding activity, and take part in campus life. Start here if you use Orbix as a learner, developer, or event participant.',
        topics: [
            {
                id: 'personal-onboarding', title: 'Create and set up your account',
                summary: 'Choose Personal on the sign-up screen. You can register by email or use a social sign-in option offered there. When you return, sign in with your Personal username or email and password, or the social account you used.',
                steps: true,
                points: [
                    { title: 'Verify your email', detail: 'For email registration, enter your account details and confirm the code sent to your inbox.' },
                    { title: 'Connect your coding profiles', detail: 'Add handles or links for the platforms you use. Complete the ownership check for each account you want Orbix to verify.' },
                    { title: 'Link your college if applicable', detail: 'Choose your institution during onboarding or skip this step and return later. Follow the student verification prompts when an event or campus feature requires proof of enrollment.' },
                ],
            },
            {
                id: 'personal-profile', title: 'Profile, projects, résumé and digital card',
                summary: 'Your Personal dashboard brings connected coding platforms together. Choose what to share on your public profile and use your Orbix card to give others a single link to your work.',
                points: [
                    { title: 'Coding activity', detail: 'See activity and trends available from supported platforms, including solved problems, contest ratings and GitHub contributions.' },
                    { title: 'Projects and résumé', detail: 'Showcase projects with descriptions, technologies, and repository or demo links. Use the résumé workspace to build and review your résumé.' },
                    { title: 'Profile and account controls', detail: 'Manage connected accounts, profile visibility, account verification, security and account data from Settings.' },
                ],
                links: [{ to: '/platforms', label: 'Supported platforms' }, { to: '/card', label: 'Developer cards' }, { to: '/docs/public-vs-private-profile', label: 'Profile visibility guide' }],
            },
            {
                id: 'personal-rankings', title: 'Leaderboards and contest calendar',
                summary: 'Orbix Score uses activity from verified coding accounts. Compare global standings or select a college league. The contest calendar helps you find upcoming programming contests.',
                links: [{ to: '/leaderboard', label: 'Open leaderboards' }, { to: '/docs/orbix-score-algorithm', label: 'Read how scoring works' }, { to: '/events-showcase', label: 'Explore the contest calendar' }],
            },
            {
                id: 'personal-discovery', title: 'Explore, events and learning',
                summary: 'Discover developers and educators, find campus clubs, register for eligible events, and open study resources from your Personal workspace.',
                points: [
                    { title: 'People and campus communities', detail: 'Send developer connection requests, manage sent and received requests in Settings, and subscribe to creators from their profiles. Club invitations can give members access to a team workspace.' },
                    { title: 'Events and credentials', detail: 'Browse events, check eligibility, and submit the registration form. Use Activity to keep track of applications and event participation and find certificates you earn.' },
                    { title: 'My Notes', detail: 'Browse the Notes Marketplace and use My Notes to return to purchased material. Creator blogs and learning roadmaps are planned for the broader marketplace.' },
                ],
                links: [{ to: '/events', label: 'Browse public events' }, { to: '/notes', label: 'Open Notes Marketplace' }],
            },
        ],
    },
    {
        id: 'community', title: 'Community account',
        summary: 'Run a campus club or student community. Community is the Partner account for organizers. Orbix calls its workspace the Club Portal.',
        topics: [
            {
                id: 'community-onboarding', title: 'Apply and get verified',
                summary: 'Choose Partner → Community when registering. Your representative applies on behalf of the club. Use the club username or registered email and the club password to sign in, including while the application is under review.',
                steps: true,
                points: [
                    { title: 'Enter club and representative details', detail: 'Provide your institution, the club’s information, and details for the person authorized to represent it.' },
                    { title: 'Confirm email and mobile', detail: 'Verify both contact channels with the codes sent during registration, then submit the application.' },
                    { title: 'Follow the review', detail: 'Orbix reviews your application and may ask your institution to confirm the affiliation. Sign in under Community to check the decision and any requested changes. Approval unlocks the Club Portal.' },
                ],
                links: [{ to: '/docs/club-verification-protocol', label: 'Read the club verification guide' }],
            },
            {
                id: 'community-events', title: 'Plan, publish and run events',
                summary: 'Create a campus or national event, set who can register, and put the essential details in one place. Published national events open to everyone can appear in the public event directory.',
                points: [
                    { title: 'Before the event', detail: 'Set dates, venue, eligibility and team size. Build the registration form, plan stages and schedules, then review applications and team readiness.' },
                    { title: 'During the event', detail: 'Use the event roster and check-in tools to track who actually attends. Coordinate organizers from the team workspace.' },
                    { title: 'After the event', detail: 'Review attendance and analytics, collect feedback, and issue verifiable certificates through Certificate Studio.' },
                ],
                links: [{ to: '/events', label: 'See public events' }, { to: '/verify', label: 'Verify a certificate' }],
            },
            {
                id: 'community-workspace', title: 'Manage your team and club presence',
                summary: 'The Club Portal brings day-to-day work and public club activity together.',
                points: [
                    { title: 'Team and recruitment', detail: 'Organize members and departments, manage invitations and roles, track tasks and files, and use recruitment tools to manage applicants.' },
                    { title: 'Announcements and communication', detail: 'Publish announcements, choose the intended audience, and use the inbox and notifications to keep up with club activity.' },
                    { title: 'Public profile and analytics', detail: 'Manage the club’s public page, find other campus clubs, and follow event trends and club credibility indicators.' },
                ],
                links: [{ to: '/clubs', label: 'Explore campus clubs' }, { to: '/docs/club-credibility-algorithm', label: 'Club credibility guide' }],
            },
        ],
    },
    {
        id: 'creator', title: 'Creator account',
        summary: 'Publish study resources and build a public presence for your teaching. Creator is the Partner account for educators and content creators.',
        topics: [
            {
                id: 'creator-onboarding', title: 'Verify your email and primary platform',
                summary: 'Choose Partner → Creator. You’ll need access to your email and one supported platform you manage. To return to the Creator workspace, sign in with your Creator username or email and password. Enter the email code if prompted.',
                steps: true,
                points: [
                    { title: 'Create your Creator identity', detail: 'Enter your name, email, Creator username and password. Confirm the six-digit code sent to your email.' },
                    { title: 'Select a primary platform', detail: 'The sign-up form shows the platforms available for verification. Supported registration choices include YouTube, eligible Instagram accounts, Facebook Pages and Twitch.' },
                    { title: 'Prove ownership', detail: 'Follow the instructions for the selected platform. This can mean putting an Orbix code in a public profile field or authorizing access to a Page you manage. Complete the check to create your account.' },
                ],
            },
            {
                id: 'creator-workspace', title: 'Profile, channels and analytics',
                summary: 'Use the Creator workspace to maintain your public identity and manage publishing.',
                points: [
                    { title: 'Public profile and connected platforms', detail: 'Add your bio and banner, manage the primary platform and linked channels, and choose which eligible secondary profiles to display. Learners can discover and subscribe to you.' },
                    { title: 'My Content', detail: 'Use the Notes catalog to manage drafts, uploaded files, reviewed notes, and subject folders. The Blogs and Roadmaps areas show what’s coming.' },
                    { title: 'Analytics and settings', detail: 'Review recorded public profile visits and manage your username, verification, privacy, password, and account data.' },
                ],
            },
            {
                id: 'creator-publishing', title: 'From draft to published note',
                summary: 'Prepare the listing, upload the document, request verification, and publish after approval. A verified draft stays unlisted until you publish it.',
                points: [
                    { title: 'Details and upload', detail: 'Give the note a clear title and subject, describe what it covers, set its price, and upload a supported PDF or Word file.' },
                    { title: 'Review', detail: 'Send the note for Orbix review. Use the verification panel to check progress and respond to feedback if changes are requested.' },
                    { title: 'Publish', detail: 'Publish once the note is verified. Use subject folders to organize related notes and list eligible collections together.' },
                ],
                links: [{ to: '/educator/content/notes', label: 'Open the Creator Notes workspace' }],
            },
        ],
    },
    {
        id: 'marketplace', title: 'Orbix Marketplace',
        summary: 'The marketplace is where creators publish learning resources and people using Orbix Personal discover them. It starts with individual notes and subject folders. Creator blogs and guided roadmaps are the next parts of the same learning experience.',
        topics: [
            {
                id: 'marketplace-notes', title: 'Notes and subject folders',
                summary: 'A note is an individual study resource. A subject folder groups related notes so you can see what belongs together before choosing a listing.',
                points: [
                    { title: 'Find a resource', detail: 'Browse the Notes Marketplace or a creator’s catalog. Search for a topic, open an individual note or subject folder, and check the price and contents.' },
                    { title: 'Preview before buying', detail: 'Read available sample pages or any excerpt supplied by the creator. Folder listings show the notes included in the collection.' },
                    { title: 'Buy and return to it', detail: 'Use a Personal account to complete the one-time purchase when checkout is available. Once payment is confirmed, open the material in the Orbix reader or return to it from My Notes.' },
                ],
                links: [{ to: '/notes', label: 'Browse the Notes Marketplace' }, { to: '/my-notes?tab=my-notes', label: 'Open My Notes library' }],
            },
            {
                id: 'marketplace-blogs', title: 'Creator blogs',
                summary: 'Coming soon. Creator blogs are planned as articles published from My Content and discoverable by Personal users. Examples include a worked tutorial, a project write-up, or an explanation that accompanies a note. You can already read Orbix’s engineering workbooks in the public Blogs section.',
                links: [{ to: '/blogs', label: 'Read the public engineering workbooks' }],
            },
            {
                id: 'marketplace-roadmaps', title: 'Learning roadmaps',
                summary: 'Coming soon. Creators will be able to put lessons and resources into an ordered path. A learner could start with a topic, work through its milestones, and use the associated notes or articles as they go.',
            },
        ],
    },
];
