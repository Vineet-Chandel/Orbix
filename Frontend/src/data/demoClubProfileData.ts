import { MANDALA_BANNER_URL } from "../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/clubs/mockClubs";
import { PRESET_EVENT_BANNERS } from "../components/EventBanners/presetEventBanners";

export const DEMO_CLUB_SLUG = "aws-swg-psit";

/**
 * Normalizes and checks if a given slug corresponds to the demo club profile
 */
export { isDemoClubSlug } from "../../../shared/seo/demoClub";

export interface DemoClubDataBundle {
    club: any;
    coordinators: any[];
    achievements: any[];
    teams: any[];
    upcomingEvents: any[];
    pastEvents: any[];
}

export const demoClubProfile = {
    id: "demo-club-aws-swg-psit",
    name: "Catalyst Club",
    slug: DEMO_CLUB_SLUG,
    category: "Innovation, Learning & Student Community",
    collegeName: "Horizon Institute of Technology, Kanpur",
    collegeCity: "Kanpur",
    collegeState: "Uttar Pradesh",
    collegeCountry: "India",
    shortDescription:
        "A student-led community where ideas turn into impact through workshops, projects, events, networking, and leadership. Open to students from every discipline.",
    about: `## About Catalyst Club

**Where Ideas Turn Into Impact.**

Catalyst Club is a student-led community at Horizon Institute of Technology, Kanpur, bringing together curious minds from different disciplines to learn, create, and grow. Whether you are exploring a new interest, building your first project, or developing leadership skills, there is a place for you here.

### What We Do
- **Learn Together:** Hands-on workshops, peer mentoring, and skill-building sessions.
- **Build & Innovate:** Collaborative projects, hackathons, and campus problem-solving challenges.
- **Connect & Lead:** Community events, networking, volunteering, and opportunities to lead initiatives.

### Who Can Join?
Students from every department and experience level are welcome. Bring curiosity, a willingness to collaborate, and the desire to make a difference.`,
    logoUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1796998391/c2f66205-281d-42e0-9575-84b34cf8034d.png",
    coverImageUrl: "https://res.cloudinary.com/dj0ivep44/image/upload/v1796999447/f2c47593-a93d-40fa-97d6-96184ebbfc44.png",
    websiteUrl: "https://example.com/catalyst-club",
    publicEmail: "h***@example.com",
    contactPhone: "91********00",
    links: [
        {
            platform: "website",
            url: "https://example.com/catalyst-club/website",
            label: "Club Website",
        },
        {
            platform: "github",
            url: "https://example.com/catalyst-club/projects",
            label: "Community Projects",
        },
        {
            platform: "linkedin",
            url: "https://example.com/catalyst-club/network",
            label: "Professional Network",
        },
        {
            platform: "discord",
            url: "https://example.com/catalyst-club/community",
            label: "Community Space",
        },
    ],
    socialLinks: {
        github: "https://example.com/catalyst-club/projects",
        linkedin: "https://example.com/catalyst-club/network",
        x: "https://example.com/catalyst-club/updates",
        discord: "https://example.com/catalyst-club/community",
        youtube: "https://example.com/catalyst-club/videos",
    },
    foundedYear: 2023,
    operatingStatus: "active" as const,
    mission:
        "Empower students to learn by doing, collaborate across disciplines, build meaningful projects, and develop the confidence to lead.",
    vision:
        "Create an inclusive campus community where every student can explore new interests, share knowledge, build connections, and turn ideas into positive impact.",
    focusAreas: [
        "Student Innovation",
        "Skill Development",
        "Workshops & Learning",
        "Hackathons & Projects",
        "Community Building",
        "Leadership",
        "Design & Creativity",
        "Career Development",
        "Peer Mentorship",
    ],
    publicationStatus: "published" as const,
    profileVisibility: "public" as const,
    visibility: "public" as const,
    recruitmentStatus: "open" as const,
    recruitmentAnnouncement:
        "Spring 2027 recruitment is open! Join our Learning & Mentorship, Innovation & Projects, Events & Outreach, or Creative & Communications teams. Beginners from all disciplines are welcome. Apply by January 31, 2027.",
    recruitmentUrl: "https://example.com/catalyst-club/join",
    verifiedAt: "2025-08-15T00:00:00Z",
    createdAt: "2023-09-01T00:00:00Z",
};

export const demoClubCoordinators = [
    {
        id: "coord-demo-1",
        name: "Aarav Mehta",
        department: "Computer Science & Engineering",
        role: "Club President & Lead Coordinator",
        imageUrl: null,
        isPrimary: true,
        contactEmail: "a***@example.com",
        linkedinUrl: "https://example.com/catalyst-club/team/demo_aarav",
        linkedUsername: "demo_aarav",
        linkedDisplayName: "Aarav Mehta",
        linkedAvatarUrl: null,
    },
    {
        id: "coord-demo-2",
        name: "Ishita Rao",
        department: "Information Technology",
        role: "Innovation & Projects Lead",
        imageUrl: null,
        isPrimary: false,
        contactEmail: "i***@example.com",
        linkedinUrl: "https://example.com/catalyst-club/team/demo_ishita",
        linkedUsername: "demo_ishita",
        linkedDisplayName: "Ishita Rao",
        linkedAvatarUrl: null,
    },
    {
        id: "coord-demo-3",
        name: "Kabir Sethi",
        department: "Electronics & Communication Engineering",
        role: "Learning & Mentorship Lead",
        imageUrl: null,
        isPrimary: false,
        contactEmail: "k***@example.com",
        linkedinUrl: "https://example.com/catalyst-club/team/demo_kabir",
        linkedUsername: "demo_kabir",
        linkedDisplayName: "Kabir Sethi",
        linkedAvatarUrl: null,
    },
    {
        id: "coord-demo-4",
        name: "Meera Kapoor",
        department: "Business Administration",
        role: "Events & Community Lead",
        imageUrl: null,
        isPrimary: false,
        contactEmail: "m***@example.com",
        linkedinUrl: "https://example.com/catalyst-club/team/demo_meera",
        linkedUsername: "demo_meera",
        linkedDisplayName: "Meera Kapoor",
        linkedAvatarUrl: null,
    },
];

export const demoClubAchievements = [
    {
        id: "ach-demo-1",
        title: "Campus Innovation Challenge — Winning Team",
        type: "Innovation Challenge",
        description: "A multidisciplinary student team won the club’s campus innovation challenge with a prototype designed to simplify everyday campus life.",
        achievementDate: "October 2026",
        issuer: "Catalyst Club — Campus Innovation Challenge",
        imageUrl: null,
        externalLink: "https://example.com/catalyst-club/achievements/innovation-challenge",
    },
    {
        id: "ach-demo-2",
        title: "200+ Students Reached Through Learning Sessions",
        type: "Community Milestone",
        description: "Delivered a series of beginner-friendly workshops and peer-learning sessions, reaching more than 200 students across departments.",
        achievementDate: "August 2026",
        issuer: "Catalyst Club — Learning & Mentorship Team",
        imageUrl: null,
        externalLink: "https://example.com/catalyst-club/achievements/learning-milestone",
    },
    {
        id: "ach-demo-3",
        title: "Campus Impact Project Showcase",
        type: "Project Showcase",
        description: "Presented 12 student-led projects addressing campus accessibility, sustainability, and digital productivity.",
        achievementDate: "May 2026",
        issuer: "Catalyst Club — Innovation & Projects Team",
        imageUrl: null,
        externalLink: "https://example.com/catalyst-club/achievements/project-showcase",
    },
    {
        id: "ach-demo-4",
        title: "Community Collaboration Week",
        type: "Community Engagement",
        description: "Brought together students from multiple departments for volunteering, networking, and collaborative campus activities.",
        achievementDate: "February 2026",
        issuer: "Catalyst Club — Events & Outreach Team",
        imageUrl: null,
        externalLink: "https://example.com/catalyst-club/achievements/collaboration-week",
    },
];

export const demoClubTeams = [
    {
        id: "team-demo-1",
        name: "Innovation & Projects",
        slug: "innovation-projects",
        description: "Turns student ideas into practical solutions through team projects, prototypes, and innovation challenges.",
        responsibilities: "Project Development, Hackathons, Research, Prototyping, Project Showcases",
        memberCount: 32,
    },
    {
        id: "team-demo-2",
        name: "Learning & Mentorship",
        slug: "learning-mentorship",
        description: "Creates accessible learning opportunities for students through workshops, peer mentoring, and collaborative study sessions.",
        responsibilities: "Workshops, Peer Mentoring, Learning Resources, Skill Development",
        memberCount: 28,
    },
    {
        id: "team-demo-3",
        name: "Events & Outreach",
        slug: "events-outreach",
        description: "Organizes campus events and builds meaningful connections with student groups and communities.",
        responsibilities: "Event Planning, Campus Engagement, Partnerships, Volunteer Coordination",
        memberCount: 24,
    },
    {
        id: "team-demo-4",
        name: "Creative & Communications",
        slug: "creative-communications",
        description: "Shapes the club’s visual identity and shares student stories, event updates, and community initiatives.",
        responsibilities: "Graphic Design, Content Creation, Social Media, Photography, Branding",
        memberCount: 17,
    },
];

export const demoClubUpcomingEvents = [
    {
        id: "ev-demo-cloud-immersion",
        clubId: "demo-club-aws-swg-psit",
        title: "Catalyst Innovation Sprint 2027",
        slug: "catalyst-innovation-sprint-2027",
        summary: "A full-day team challenge to develop creative solutions to everyday campus problems.",
        description: "Form a team, explore a real campus challenge, build a prototype, and present your idea to a panel of student mentors. Open to all departments; no prior experience required.",
        startsAt: "2027-01-16T09:30:00+05:30",
        endsAt: "2027-01-16T17:30:00+05:30",
        timezone: "Asia/Kolkata",
        locationType: "in_person" as const,
        venueOrLocation: "Innovation Lab, Horizon Institute of Technology, Kanpur",
        registrationUrl: "https://example.com/catalyst-club/events/innovation-sprint/register",
        coverImageUrl: PRESET_EVENT_BANNERS[1]?.dataUrl || MANDALA_BANNER_URL,
        publishedAt: "2026-12-05T00:00:00+05:30",
        createdAt: "2026-12-05T00:00:00+05:30",
        status: "published" as const,
        scope: "CAMPUS" as const,
        isTeamEvent: true,
        minTeamSize: 2,
        maxTeamSize: 4,
        registrationsCount: 48,
        attendeesCount: 0,
        likesCount: 19,
    },
    {
        id: "ev-demo-serverless-sprint",
        clubId: "demo-club-aws-swg-psit",
        title: "From Ideas to Action: Student Leadership Workshop",
        slug: "from-ideas-to-action-leadership-workshop",
        summary: "An interactive online session on teamwork, communication, and leading student initiatives.",
        description: "Explore practical leadership skills, learn how to organize collaborative projects, and connect with peers through guided activities and discussions.",
        startsAt: "2027-01-24T16:00:00+05:30",
        endsAt: "2027-01-24T19:00:00+05:30",
        timezone: "Asia/Kolkata",
        locationType: "online" as const,
        venueOrLocation: "Online • Virtual Community Workshop",
        registrationUrl: null,
        coverImageUrl: PRESET_EVENT_BANNERS[0]?.dataUrl || MANDALA_BANNER_URL,
        publishedAt: "2026-12-08T00:00:00+05:30",
        createdAt: "2026-12-08T00:00:00+05:30",
        status: "published" as const,
        scope: "PAN_INDIA" as const,
        isTeamEvent: false,
        registrationsCount: 85,
        attendeesCount: 0,
        likesCount: 34,
    },
];

export const demoClubPastEvents = [
    {
        id: "ev-demo-past-1",
        clubId: "demo-club-aws-swg-psit",
        title: "Catalyst Campus Innovation Challenge 2026",
        slug: "catalyst-campus-innovation-challenge-2026",
        summary: "A collaborative challenge bringing students together to prototype solutions for campus life.",
        description: "120 students registered to explore practical problems, collaborate in teams, and present prototypes. The event encouraged creative thinking and cross-disciplinary teamwork.",
        startsAt: "2026-10-18T10:00:00+05:30",
        endsAt: "2026-10-18T16:00:00+05:30",
        timezone: "Asia/Kolkata",
        locationType: "in_person" as const,
        venueOrLocation: "Campus Auditorium & Innovation Lab, Horizon Institute of Technology, Kanpur",
        registrationUrl: null,
        coverImageUrl: null,
        publishedAt: "2026-10-01T00:00:00+05:30",
        createdAt: "2026-10-01T00:00:00+05:30",
        status: "completed" as const,
        scope: "CAMPUS" as const,
        isTeamEvent: true,
        minTeamSize: 2,
        maxTeamSize: 3,
        registrationsCount: 120,
        attendeesCount: 114,
        likesCount: 52,
    },
    {
        id: "ev-demo-past-2",
        clubId: "demo-club-aws-swg-psit",
        title: "Build Your First Project: Peer Learning Bootcamp",
        slug: "build-your-first-project-peer-learning-bootcamp",
        summary: "A beginner-friendly workshop on turning an idea into a practical student project.",
        description: "Participants learned to define problems, plan their work, create simple prototypes, and present their progress with support from peer mentors.",
        startsAt: "2026-09-12T11:00:00+05:30",
        endsAt: "2026-09-12T15:30:00+05:30",
        timezone: "Asia/Kolkata",
        locationType: "in_person" as const,
        venueOrLocation: "Seminar Hall 2, Horizon Institute of Technology, Kanpur",
        registrationUrl: null,
        coverImageUrl: null,
        publishedAt: "2026-09-01T00:00:00+05:30",
        createdAt: "2026-09-01T00:00:00+05:30",
        status: "completed" as const,
        scope: "CAMPUS" as const,
        isTeamEvent: false,
        registrationsCount: 92,
        attendeesCount: 88,
        likesCount: 29,
    },
];

/**
 * Returns the full bundle for the demo club profile
 */
export function getDemoClubProfileBundle(_slug?: string): DemoClubDataBundle {
    return {
        club: demoClubProfile,
        coordinators: demoClubCoordinators,
        achievements: demoClubAchievements,
        teams: demoClubTeams,
        upcomingEvents: demoClubUpcomingEvents,
        pastEvents: demoClubPastEvents,
    };
}
