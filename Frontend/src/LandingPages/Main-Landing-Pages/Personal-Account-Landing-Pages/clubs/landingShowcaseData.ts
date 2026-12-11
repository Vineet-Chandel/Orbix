import type { CollegeClubItem } from "../../../../utils/clubProfileApi";
import type { CollegeEventItem } from "../../../../api/collegeEventsApi";
import { PRESET_EVENT_BANNERS } from "../../../../components/EventBanners/presetEventBanners";

const date = "2026-01-01T00:00:00Z";
const collegeName = "Student Communities Across India";
const collegeId = "showcase-community";
const banner = (index: number) => PRESET_EVENT_BANNERS[index]?.dataUrl || "";
const avatar = (letters: string, color: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="14" fill="${color}"/><text x="40" y="49" text-anchor="middle" font-family="sans-serif" font-size="26" font-weight="bold" fill="#111">${letters}</text></svg>`)}`;

const community = (slug: string, name: string, category: string, description: string, focusAreas: string[], logoUrl: string, coverImageUrl: string, memberCount: number, eventsCount: number, achievementsCount: number): CollegeClubItem => ({
    id: `showcase-${slug}`, slug, clubUsername: slug, name, category,
    collegeId, collegeName, collegeCity: "", collegeState: "", collegeCountry: "India",
    shortDescription: description, about: description, logoUrl, coverImageUrl,
    websiteUrl: null, publicEmail: null, contactPhone: null, links: [], socialLinks: null,
    foundedYear: 2025, operatingStatus: "active",
    mission: "Connect learners through practical projects and peer collaboration.",
    vision: "Make technology education accessible across institutions.",
    focusAreas, visibility: "public", publicationStatus: "published", profileVisibility: "public",
    recruitmentStatus: "open", recruitmentAnnouncement: "Explore learning and collaboration opportunities.",
    recruitmentUrl: null, isActive: true, verifiedAt: date, createdAt: date, updatedAt: date,
    memberCount, eventsCount, achievementsCount, coordinatorsCount: 0, isCurrentClub: false,
    coordinators: [], achievements: [],
});

export const SHOWCASE_CLUBS = [
    community("cloud-engineering-community", "Cloud Engineering Community", "Cloud Computing & DevOps",
        "Explore scalable infrastructure, distributed systems, automation and cloud-native engineering.", ["Cloud", "DevOps", "Infrastructure", "Containers"], avatar("CE", "#86EFAC"), banner(1), 68, 9, 4),
    community("developer-builders-network", "Developer Builders Network", "Technical & Coding",
        "Build practical software, collaborate on open-source projects and strengthen problem-solving skills.", ["Coding", "Web", "Open Source", "Systems"], avatar("DB", "#FDE047"), banner(0), 42, 6, 3),
    community("ai-innovation-collective", "AI Innovation Collective", "Technical & Coding",
        "Experiment with machine learning, intelligent applications and responsible technology through hands-on projects.", ["AI", "Data Science", "ML", "Research"], avatar("AI", "#C4B5FD"), banner(3), 28, 4, 2),
];

const event = (club: CollegeClubItem, slug: string, title: string, summary: string, day: string, start: string, end: string, scope: "PAN_INDIA" | "CAMPUS", venue: string, image: number, team: number, likesCount: number, sharesCount: number, registrationsCount: number): CollegeEventItem => ({
    id: `showcase-${slug}`, clubId: club.id, slug, title, summary, description: summary,
    startsAt: `2027-${day}T${start}:00+05:30`, endsAt: `2027-${day}T${end}:00+05:30`,
    timezone: "Asia/Kolkata", locationType: scope === "PAN_INDIA" ? "virtual" : "in_person",
    venueOrLocation: venue, registrationUrl: null, coverImageUrl: banner(image), status: "published", scope,
    isTeamEvent: team > 1, minTeamSize: team > 1 ? 2 : 1, maxTeamSize: team,
    publishedAt: date, createdAt: date, clubName: club.name, clubSlug: club.slug,
    clubLogoUrl: club.logoUrl || "", clubBannerUrl: club.coverImageUrl || "", collegeName, collegeId,
    clubCategory: club.category, likesCount, sharesCount, registrationsCount,
    hasLiked: false, isRegistered: false, registrationStatus: null, ticketCode: null,
});

const [cloud, builders, ai] = SHOWCASE_CLUBS;
export const SHOWCASE_EVENTS = [
    event(cloud, "cloud-architecture-challenge", "Cloud Architecture Challenge", "Design resilient cloud-native systems and solve practical infrastructure challenges in teams.", "02-14", "09:30", "17:30", "PAN_INDIA", "Online Challenge Arena", 0, 4, 245, 48, 340),
    event(builders, "algorithms-open", "National Algorithms & Systems Open", "Solve competitive coding and system optimization problems alongside learners nationwide.", "02-22", "18:00", "21:30", "PAN_INDIA", "Online Competition Arena", 2, 1, 412, 89, 1280),
    event(ai, "intelligent-systems-hackathon", "Intelligent Systems Hackathon", "Collaborate on AI-powered prototypes addressing real-world challenges with responsible design.", "03-05", "10:00", "18:00", "PAN_INDIA", "Online Hackathon Arena", 3, 4, 318, 64, 690),
    event(cloud, "cloud-native-workshop", "Cloud-Native Systems Workshop", "Learn fault-tolerant services, containers and event-driven architecture through practical exercises.", "02-10", "10:00", "13:30", "CAMPUS", "Community Workshop Space", 0, 1, 68, 14, 74),
    event(builders, "full-stack-bootcamp", "Full-Stack Engineering Bootcamp", "Build a web application with accessible interfaces, reliable APIs and automated deployment.", "02-18", "14:00", "17:00", "CAMPUS", "Developer Learning Lab", 1, 1, 54, 11, 62),
    event(ai, "applied-ai-lab", "Applied AI & App Development Lab", "Create an intelligent cross-platform prototype using practical machine learning techniques.", "02-25", "15:00", "18:00", "CAMPUS", "Community Innovation Lab", 3, 3, 83, 19, 95),
];

export const SHOWCASE_COLLEGE = { id: collegeId, officialName: collegeName, city: "", state: "", aisheCode: "" };
