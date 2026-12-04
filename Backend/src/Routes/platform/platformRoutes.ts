// Backend/src/Routes/platform/platformRoutes.ts
import express, { type Request, type Response } from "express";

import { query } from "../../database/client.js";

export const platformRouter = express.Router();

export interface ReleaseHistoryItem {
    version: string;
    releaseName: string;
    releaseDate: string;
    channel: "production" | "beta" | "lts";
    highlights: string[];
    breakingChanges: string[];
}

const OFFICIAL_RELEASE_HISTORY: ReleaseHistoryItem[] = [
    {
        version: "2.4.0",
        releaseName: "Titan Edition",
        releaseDate: "2026-10-31",
        channel: "production",
        highlights: [
            "Production-Grade Settings Architecture: Help Center, Privacy Center, and Account Status Governance.",
            "Database-governed account standing and non-repudiable audit history.",
            "Multi-platform synchronization across 16 natively indexed developer portals.",
            "Collegiate student organization governance and verified chapter verification protocol.",
            "Deterministic 7-dimension resume intelligence and ATS fact provenance.",
        ],
        breakingChanges: [],
    },
    {
        version: "2.3.0",
        releaseName: "Orbit Edition",
        releaseDate: "2026-10-15",
        channel: "production",
        highlights: [
            "Card Studio: Real-time 3D interactive developer cards with SVG export.",
            "College Leaderboards: Inter-university rankings with 72-hour integrity cooldown.",
            "Two-Factor Authentication (2FA) with cryptographically hashed step-up challenges.",
        ],
        breakingChanges: [],
    },
    {
        version: "2.0.0",
        releaseName: "Genesis Edition",
        releaseDate: "2026-09-01",
        channel: "lts",
        highlights: [
            "Calibrated 0 to 10,000 Orbix Score mathematical engine.",
            "Unified developer identity aggregating competitive coding and open-source contributions.",
        ],
        breakingChanges: [],
    },
];

/**
 * GET /api/platform/about
 * Returns dynamic, authentic platform and open-source project metadata
 */
platformRouter.get("/about", (_req: Request, res: Response) => {

    return res.status(200).json({
        success: true,
        metadata: {
            name: "Orbix Platform",
            tagline: "The Unified Competitive Developer Portfolio & Engineering Ecosystem",
            version: "2.4.0",
            releaseChannel: "production",
            releaseName: "Titan Edition",
            buildDate: "2026-10-31T00:00:00.000Z",
            license: "Apache-2.0",
            platformStatus: "Operational",
            supportedPortalsCount: 16,
            features: [
                {
                    key: "scoring_engine",
                    title: "Deterministic Scoring Engine",
                    description: "A calibrated 0 to 10,000 score across algorithm counts, contest ratings, streaks, and open source.",
                    status: "active",
                },
                {
                    key: "connected_portals",
                    title: "16 Connected Developer Portals",
                    description: "Native synchronization across LeetCode, Codeforces, GitHub, CodeChef, AtCoder, HackerRank, etc.",
                    status: "active",
                },
                {
                    key: "collegiate_network",
                    title: "Collegiate Leaderboard Network",
                    description: "Inter-university rankings and verified governance for campus chapters and student hackathons.",
                    status: "active",
                },
                {
                    key: "resume_intelligence",
                    title: "Resume Intelligence & Fact Provenance",
                    description: "Multi-stage AST parsing, deterministic 7-dimension ATS scoring, and explicit skill verification.",
                    status: "active",
                },
            ],
            releaseHistory: OFFICIAL_RELEASE_HISTORY,
            officialLinks: {
                documentation: "/docs",
                scoringAlgorithm: "/docs/orbix-score-algorithm",
                platformRegistry: "/docs/supported-platform-registry",
                privacyControls: "/docs/public-vs-private-profile",
                clubProtocol: "/docs/club-verification-protocol",
                eventsCalendar: "/events",
                leaderboard: "/leaderboard",
                engineeringBlog: "/blogs",
            },
        },
    });
});

// Intentionally public, aggregate-only community figures for the administrator
// welcome screen. Never expose identities, revenue, sessions or internal telemetry.
type CommunityCounts = { personalAccounts: number; verifiedClubs: number; creatorAccounts: number; publishedEvents: number };
let communitySnapshot: CommunityCounts | null = null;
let communityExpiresAt = 0;
let communityRefresh: Promise<CommunityCounts | null> | null = null;

platformRouter.get("/community-counts", async (_req: Request, res: Response) => {
    if (Date.now() >= communityExpiresAt) {
        communityRefresh ??= (async () => {
            try {
                const result = await query(`SELECT
                    (SELECT COUNT(*) FROM public.users WHERE account_type = 'personal') AS "personalAccounts",
                    (SELECT COUNT(*) FROM public.verified_clubs WHERE is_active = true) AS "verifiedClubs",
                    (SELECT COUNT(*) FROM public.educator_accounts) AS "creatorAccounts",
                    (SELECT COUNT(*) FROM public.club_events WHERE status IN ('published', 'completed')) AS "publishedEvents"`);
                const row = result.rows[0];
                const counts = {
                    personalAccounts: Number(row.personalAccounts),
                    verifiedClubs: Number(row.verifiedClubs),
                    creatorAccounts: Number(row.creatorAccounts),
                    publishedEvents: Number(row.publishedEvents),
                };
                if (!Object.values(counts).every(value => Number.isSafeInteger(value) && value >= 0)) throw new Error("Invalid community counts");
                communitySnapshot = counts;
                communityExpiresAt = Date.now() + 300_000;
            } catch {
                communitySnapshot = null;
                communityExpiresAt = Date.now() + 30_000;
            }
            return communitySnapshot;
        })().finally(() => { communityRefresh = null; });
        await communityRefresh;
    }
    if (!communitySnapshot) {
        res.set("Cache-Control", "no-store").status(503).json({ success: false });
        return;
    }
    res.set("Cache-Control", "public, max-age=60").json({ success: true, counts: communitySnapshot });
});
