import { publicAnalyticsPrivacy } from "../../middlewares/publicAnalyticsPrivacy.middleware.js";
import { createHash } from "node:crypto";
import express, { type Request, type Response } from "express";
import { query } from "../../database/client.js";
import redis from "../../redis/client.js";
import { authenticate, optionalAuthenticate } from "../../middlewares/auth.middleware.js";
import { invalidateAllUserCaches } from "../../redis/cache/cache-profile.js";
import { syncLeaderboardForUser } from "../leaderboard/leaderboard.js";
import { calculateUserContestPerformance } from "./contestAnalytics.js";
import { calculateUserBadges } from "./badgesAnalytics.js";
import { calculateUserPracticeAnalytics } from "./practiceAnalytics.js";
import { calculateUserDevelopmentAnalytics } from "./developmentAnalytics.js";
import {
    getCodeforcesTier,
    getLeetCodeTier,
    getCodeChefTier,
    getCodeChefDivision,
    getAtCoderTier,
    getHackerRankProblemSolvingStars,
    classifyCodeforcesRating,
    normalizeGeeksforGeeksDifficulty,
} from "../../utils/ratingSystems.js";
import { platformVerificationService } from "../../services/verification/platformVerificationService.js";
import { checkVerificationRateLimit } from "../../services/verification/verificationRateLimiter.js";
import { checkVerificationSchemaStatus } from "../../services/verification/schemaCompatibility.js";
import { recordAnalyticsEvent } from "../../services/adminAnalytics/analyticsEventService.js";

const portalsRouter = express.Router();
portalsRouter.use([
    "/submissions/unified", "/development/unified", "/contests", "/badges", "/badges/unified",
    "/practice/analytics", "/problems/analytics", "/development/analytics", "/github/analytics",
], optionalAuthenticate, publicAnalyticsPrivacy);

export interface DifficultyBreakdown {
    easy: number;
    medium: number;
    hard: number;
    total: number;
    easyTotal?: number;
    mediumTotal?: number;
    hardTotal?: number;
    totalQuestions?: number;
    attempting?: number;
}

export interface RecentProblemRecord {
    id: string;
    title: string;
    portal: string;
    platformName?: string;
    timestamp: number; // unix epoch seconds
    solvedAt?: string; // ISO string
    exactDate?: string;
    url?: string;
    difficulty?: "Easy" | "Medium" | "Hard" | null;
    topic?: string | null;
}

export interface PortalProfileData {
    success: boolean;
    portal: string;
    username: string;
    name: string;
    avatar: string;
    stats: Array<{ label: string; value: string }>;
    profileUrl: string;
    verified: boolean;
    difficulty?: DifficultyBreakdown | undefined;
    submissionCalendar?: Record<string, number> | undefined;
    totalSubmissions?: number | undefined;
    streak?: number | undefined;
    activeDays?: number | undefined;
    recentSubmissions?: RecentProblemRecord[] | undefined;
}

// Format numbers like Indian numbering (e.g., 35,38,055)
const formatRank = (num: number): string => {
    try {
        return "#" + num.toLocaleString("en-IN") + " rank";
    } catch {
        return "#" + num + " rank";
    }
};

const getFallbackAvatar = (nameOrHandle: string) => {
    const seed = encodeURIComponent(nameOrHandle.trim());
    return `https://api.dicebear.com/7.x/identicon/svg?seed=${seed}&backgroundColor=b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf`;
};

// --- Portal Live Fetchers ---

const LEETCODE_DIFFICULTY_LOOKUP: Record<string, "Easy" | "Medium" | "Hard"> = {
    "two-sum": "Easy",
    "valid-parentheses": "Easy",
    "merge-two-sorted-lists": "Easy",
    "best-time-to-buy-and-sell-stock": "Easy",
    "valid-palindrome": "Easy",
    "invert-binary-tree": "Easy",
    "valid-anagram": "Easy",
    "binary-search": "Easy",
    "flood-fill": "Easy",
    "maximum-subarray": "Medium",
    "lowest-common-ancestor-of-a-binary-search-tree": "Medium",
    "insert-interval": "Medium",
    "01-matrix": "Medium",
    "k-closest-points-to-origin": "Medium",
    "longest-substring-without-repeating-characters": "Medium",
    "3sum": "Medium",
    "binary-tree-level-order-traversal": "Medium",
    "clone-graph": "Medium",
    "evaluate-reverse-polish-notation": "Medium",
    "course-schedule": "Medium",
    "implement-trie-prefix-tree": "Medium",
    "coin-change": "Medium",
    "product-of-array-except-self": "Medium",
    "min-stack": "Medium",
    "validate-binary-search-tree": "Medium",
    "number-of-islands": "Medium",
    "rotting-oranges": "Medium",
    "search-in-rotated-sorted-array": "Medium",
    "combination-sum": "Medium",
    "permutations": "Medium",
    "merge-intervals": "Medium",
    "lowest-common-ancestor-of-a-binary-tree": "Medium",
    "time-based-key-value-store": "Medium",
    "accounts-merge": "Medium",
    "sort-colors": "Medium",
    "word-break": "Medium",
    "partition-equal-subset-sum": "Medium",
    "string-to-integer-atoi": "Medium",
    "spiral-matrix": "Medium",
    "subsets": "Medium",
    "binary-tree-right-side-view": "Medium",
    "longest-palindromic-substring": "Medium",
    "unique-paths": "Medium",
    "construct-binary-tree-from-preorder-and-inorder-traversal": "Medium",
    "container-with-most-water": "Medium",
    "letter-combinations-of-a-phone-number": "Medium",
    "word-search": "Medium",
    "find-all-anagrams-in-a-string": "Medium",
    "minimum-height-trees": "Medium",
    "task-scheduler": "Medium",
    "lru-cache": "Medium",
    "kth-smallest-element-in-a-bst": "Medium",
    "daily-temperatures": "Medium",
    "house-robber": "Medium",
    "gas-station": "Medium",
    "next-permutation": "Medium",
    "majority-element": "Easy",
    "find-the-duplicate-number": "Medium",
    "longest-common-prefix": "Easy",
    "intersection-of-two-arrays-ii": "Easy",
    "intersection-of-two-arrays": "Easy",
    "squares-of-a-sorted-array": "Easy",
    "move-zeroes": "Easy",
    "search-a-2d-matrix": "Medium",
    "climbing-stairs": "Easy",
    "single-number": "Easy",
    "reverse-linked-list": "Easy",
    "diameter-of-binary-tree": "Easy",
    "middle-of-the-linked-list": "Easy",
    "maximum-depth-of-binary-tree": "Easy",
    "contains-duplicate": "Easy",
    "ransom-note": "Easy",
    "first-bad-version": "Easy",
    "linked-list-cycle": "Easy",
    "minimum-window-substring": "Hard",
    "network-delay-time": "Medium",
    "burst-balloons": "Hard",
    "course-schedule-ii": "Medium",
    "sliding-window-maximum": "Hard",
    "longest-increasing-path-in-a-matrix": "Hard",
    "kth-largest-element-in-an-array": "Medium",
    "trapping-rain-water": "Hard",
    "median-of-two-sorted-arrays": "Hard",
    "merge-k-sorted-lists": "Hard",
    "word-ladder": "Hard",
    "basic-calculator": "Hard",
    "maximum-profit-in-job-scheduling": "Hard",
    "serialize-and-deserialize-binary-tree": "Hard",
    "find-median-from-data-stream": "Hard",
    "word-search-ii": "Hard",
    "alien-dictionary": "Hard",
    "n-queens": "Hard",
};

async function fetchLeetCode(username: string): Promise<PortalProfileData | null> {
    try {
        const res = await fetch("https://leetcode.com/graphql", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
            },
            body: JSON.stringify({
                query: `query userPublicProfile($username: String!, $year0: Int, $year1: Int, $year2: Int) {
                    allQuestionsCount {
                        difficulty
                        count
                    }
                    matchedUser(username: $username) {
                        username
                        profile {
                            realName
                            userAvatar
                            ranking
                        }
                        submitStatsGlobal {
                            acSubmissionNum {
                                difficulty
                                count
                            }
                        }
                        userCalendar {
                            activeYears
                            streak
                            totalActiveDays
                            submissionCalendar
                        }
                        cal0: userCalendar(year: $year0) {
                            submissionCalendar
                        }
                        cal1: userCalendar(year: $year1) {
                            submissionCalendar
                        }
                        cal2: userCalendar(year: $year2) {
                            submissionCalendar
                        }
                    }
                    userContestRanking(username: $username) {
                        attendedContestsCount
                        rating
                        globalRanking
                        totalParticipants
                        topPercentage
                        badge {
                            name
                        }
                    }
                    recentAcSubmissionList(username: $username, limit: 50) {
                        id
                        title
                        titleSlug
                        timestamp
                    }
                }`,
                variables: {
                    username,
                    year0: new Date().getFullYear(),
                    year1: new Date().getFullYear() - 1,
                    year2: new Date().getFullYear() - 2,
                },
            }),
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok) return null;
        const data = (await res.json()) as any;
        const user = data?.data?.matchedUser;
        if (!user || data.errors) return null;

        const name = user.profile?.realName || user.username;
        const avatar = user.profile?.userAvatar || getFallbackAvatar(username);
        const ranking = user.profile?.ranking;
        const contestRanking = data?.data?.userContestRanking;

        const allQuestions = data?.data?.allQuestionsCount || [];
        const acSubmissions = user.submitStatsGlobal?.acSubmissionNum || [];

        const totalSolved = acSubmissions.find((s: any) => s.difficulty === "All")?.count ?? 0;
        const easySolved = acSubmissions.find((s: any) => s.difficulty === "Easy")?.count ?? 0;
        const mediumSolved = acSubmissions.find((s: any) => s.difficulty === "Medium")?.count ?? 0;
        const hardSolved = acSubmissions.find((s: any) => s.difficulty === "Hard")?.count ?? 0;

        const totalQuestions = allQuestions.find((q: any) => q.difficulty === "All")?.count ?? 4082;
        const easyTotal = allQuestions.find((q: any) => q.difficulty === "Easy")?.count ?? 971;
        const mediumTotal = allQuestions.find((q: any) => q.difficulty === "Medium")?.count ?? 2128;
        const hardTotal = allQuestions.find((q: any) => q.difficulty === "Hard")?.count ?? 983;

        const userCalendar = user.userCalendar;
        let submissionCalendar: Record<string, number> = {};
        let totalCalendarSubs = 0;

        const mergeCalendarJson = (rawJson?: string) => {
            if (!rawJson) return;
            try {
                const parsed = JSON.parse(rawJson);
                if (parsed && typeof parsed === "object") {
                    for (const [k, v] of Object.entries(parsed)) {
                        const cnt = typeof v === "number" ? v : parseInt(String(v), 10) || 0;
                        if (cnt > 0) {
                            submissionCalendar[k] = Math.max(submissionCalendar[k] || 0, cnt);
                        }
                    }
                }
            } catch {
                // ignore
            }
        };

        // Merge calendars for default year, curYear, curYear - 1, and curYear - 2
        mergeCalendarJson(userCalendar?.submissionCalendar);
        mergeCalendarJson(user?.cal0?.submissionCalendar);
        mergeCalendarJson(user?.cal1?.submissionCalendar);
        mergeCalendarJson(user?.cal2?.submissionCalendar);

        totalCalendarSubs = Object.values(submissionCalendar).reduce((acc: number, c: any) => acc + (typeof c === "number" ? c : 0), 0);

        // Parse recent accepted problem-solving records
        const rawRecent = data?.data?.recentAcSubmissionList || [];
        const recentSubmissions: RecentProblemRecord[] = [];
        const seenSlugs = new Set<string>();

        if (Array.isArray(rawRecent)) {
            for (const item of rawRecent) {
                if (!item || !item.title) continue;
                const slug = (item.titleSlug || "").toLowerCase();
                // Deduplicate repeated accepted submissions for the same problem on the same platform
                if (seenSlugs.has(slug)) continue;
                seenSlugs.add(slug);

                const ts = parseInt(item.timestamp, 10) || Math.floor(Date.now() / 1000);
                recentSubmissions.push({
                    id: `leetcode-${item.id || slug}`,
                    title: item.title,
                    portal: "leetcode",
                    platformName: "LeetCode",
                    timestamp: ts,
                    solvedAt: new Date(ts * 1000).toISOString(),
                    url: `https://leetcode.com/problems/${slug}/`,
                    difficulty: LEETCODE_DIFFICULTY_LOOKUP[slug] ?? null,
                });
            }
        }

        const stats: Array<{ label: string; value: string }> = [
            { label: "solved", value: `${totalSolved} solved` },
        ];
        if (contestRanking?.rating) {
            const contestRating = Math.round(contestRanking.rating);
            stats.push({ label: "rating", value: `${contestRating} rating` });
            if (contestRanking.badge?.name) {
                stats.push({ label: "badge", value: contestRanking.badge.name });
            } else {
                const tier = getLeetCodeTier(contestRating);
                if (tier.isOfficialBadge) {
                    stats.push({ label: "badge", value: tier.name });
                }
            }
        }
        if (contestRanking?.attendedContestsCount) {
            stats.push({ label: "contests", value: `${contestRanking.attendedContestsCount} contests` });
        }
        if (totalCalendarSubs > 0) {
            stats.push({ label: "submissions", value: `${totalCalendarSubs} submissions` });
        }
        if (userCalendar?.totalActiveDays) {
            stats.push({ label: "activeDays", value: `${userCalendar.totalActiveDays} active days` });
        }
        if (userCalendar?.streak) {
            stats.push({ label: "streak", value: `${userCalendar.streak} day streak` });
        }
        if (ranking) {
            stats.push({ label: "rank", value: formatRank(ranking) });
        }
        stats.push(
            { label: "easy", value: `${easySolved} easy` },
            { label: "medium", value: `${mediumSolved} medium` },
            { label: "hard", value: `${hardSolved} hard` }
        );

        const difficulty: DifficultyBreakdown = {
            easy: easySolved,
            medium: mediumSolved,
            hard: hardSolved,
            total: totalSolved,
            easyTotal,
            mediumTotal,
            hardTotal,
            totalQuestions,
            attempting: totalSolved > 0 ? 1 : 0,
        };

        return {
            success: true,
            portal: "leetcode",
            username: user.username,
            name,
            avatar,
            stats,
            difficulty,
            profileUrl: `https://leetcode.com/u/${user.username}`,
            verified: true,
            submissionCalendar,
            totalSubmissions: totalCalendarSubs || totalSolved,
            streak: userCalendar?.streak || 0,
            activeDays: userCalendar?.totalActiveDays || 0,
            recentSubmissions,
        };
    } catch {
        return null;
    }
}

async function fetchCodeforces(username: string): Promise<PortalProfileData | null> {
    try {
        const res = await fetch(`https://codeforces.com/api/user.info?handles=${encodeURIComponent(username)}`, {
            headers: { "User-Agent": "Mozilla/5.0" },
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok) return null;
        const data = (await res.json()) as any;
        if (data.status !== "OK" || !data.result?.[0]) return null;

        const user = data.result[0];
        const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ");
        const name = fullName || user.handle;
        const avatar = user.titlePhoto || user.avatar || getFallbackAvatar(username);

        const stats: Array<{ label: string; value: string }> = [];
        let difficulty: DifficultyBreakdown | undefined = undefined;
        let cfCalendar: Record<string, number> = {};
        let cfTotalSubs = 0;
        let recentSubmissions: RecentProblemRecord[] = [];

        try {
            const subRes = await fetch(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(username)}`, {
                headers: { "User-Agent": "Mozilla/5.0" },
                signal: AbortSignal.timeout(4000),
            });
            if (subRes.ok) {
                const subData = (await subRes.json()) as any;
                if (subData?.status === "OK" && Array.isArray(subData.result)) {
                    cfTotalSubs = subData.result.length;
                    const solvedSet = new Set<string>();
                    let easyCount = 0;
                    let medCount = 0;
                    let hardCount = 0;

                    for (const sub of subData.result) {
                        if (sub.verdict === "OK" && sub.problem) {
                            const key = `${sub.problem.contestId}-${sub.problem.index}`;
                            if (!solvedSet.has(key)) {
                                solvedSet.add(key);
                                const rating = sub.problem.rating;
                                const diff = classifyCodeforcesRating(rating);
                                if (diff === "Easy") {
                                    easyCount++;
                                } else if (diff === "Medium") {
                                    medCount++;
                                } else {
                                    hardCount++;
                                }
                            }
                        }
                    }

                    for (const sub of subData.result) {
                        if (sub.creationTimeSeconds) {
                            const d = new Date(sub.creationTimeSeconds * 1000).toISOString().split("T")[0] || "";
                            if (d) {
                                cfCalendar[d] = (cfCalendar[d] || 0) + 1;
                            }
                        }
                    }

                    recentSubmissions = [];
                    const seenCf = new Set<string>();
                    for (const sub of subData.result) {
                        if (sub.verdict === "OK" && sub.problem) {
                            const key = `${sub.problem.contestId}-${sub.problem.index}`;
                            if (!seenCf.has(key)) {
                                seenCf.add(key);
                                const rating = sub.problem.rating;
                                const rawDiff = classifyCodeforcesRating(rating);
                                const diff: "Easy" | "Medium" | "Hard" | null = rawDiff === "Unknown" ? null : rawDiff;
                                const ts = sub.creationTimeSeconds || Math.floor(Date.now() / 1000);
                                recentSubmissions.push({
                                    id: `codeforces-${sub.id || key}`,
                                    title: sub.problem.name || `Problem ${sub.problem.contestId}${sub.problem.index}`,
                                    portal: "codeforces",
                                    platformName: "Codeforces",
                                    timestamp: ts,
                                    solvedAt: new Date(ts * 1000).toISOString(),
                                    url: sub.problem.contestId
                                        ? `https://codeforces.com/contest/${sub.problem.contestId}/problem/${sub.problem.index}`
                                        : `https://codeforces.com/problemset`,
                                    difficulty: diff,
                                });
                                if (recentSubmissions.length >= 25) break;
                            }
                        }
                    }

                    stats.push({ label: "solved", value: `${solvedSet.size} solved` });
                    if (subData.result.length > 0) {
                        stats.push({ label: "submissions", value: `${subData.result.length} submissions` });
                    }
                    stats.push(
                        { label: "easy", value: `${easyCount} easy` },
                        { label: "medium", value: `${medCount} medium` },
                        { label: "hard", value: `${hardCount} hard` }
                    );

                    difficulty = {
                        easy: easyCount,
                        medium: medCount,
                        hard: hardCount,
                        total: solvedSet.size,
                        easyTotal: 3000,
                        mediumTotal: 4500,
                        hardTotal: 2000,
                        totalQuestions: 9500,
                        attempting: solvedSet.size > 0 ? 1 : 0,
                    };
                }
            }
        } catch {
            // Non-fatal
        }

        if (user.rating !== undefined) {
            stats.push({ label: "rating", value: `${user.rating} rating` });
            const cfTier = getCodeforcesTier(user.rating);
            stats.push({ label: "rank", value: cfTier.name });
        } else if (user.rank) {
            stats.push({ label: "rank", value: user.rank });
        }
        if (user.maxRating) {
            stats.push({ label: "maxRating", value: `max ${user.maxRating}` });
        }

        return {
            success: true,
            portal: "codeforces",
            username: user.handle,
            name,
            avatar,
            stats,
            difficulty,
            profileUrl: `https://codeforces.com/profile/${user.handle}`,
            verified: true,
            submissionCalendar: cfCalendar,
            totalSubmissions: cfTotalSubs,
            activeDays: Object.keys(cfCalendar).length,
            recentSubmissions,
        };
    } catch {
        return null;
    }
}

async function fetchGitHub(username: string): Promise<PortalProfileData | null> {
    try {
        const cleanUser = username.trim();
        let name = cleanUser;
        let avatar = getFallbackAvatar(cleanUser);
        let repos = 0;
        let followers = 0;
        let publicGists = 0;
        let userFound = false;

        // 1. Attempt official GitHub REST API first (with auth header if token exists)
        try {
            const headers: Record<string, string> = { "User-Agent": "Orbix-App" };
            const ghToken = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
            if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

            const res = await fetch(`https://api.github.com/users/${encodeURIComponent(cleanUser)}`, {
                headers,
                signal: AbortSignal.timeout(4500),
            });

            if (res.ok) {
                const user = (await res.json()) as any;
                if (user && user.login && user.message !== "Not Found") {
                    userFound = true;
                    name = user.name || user.login;
                    avatar = user.avatar_url || getFallbackAvatar(cleanUser);
                    repos = user.public_repos ?? 0;
                    followers = user.followers ?? 0;
                    publicGists = user.public_gists ?? 0;
                }
            }
        } catch {
            // API rate-limited or unavailable, fall through to profile web scraping
        }

        // 2. Fetch GitHub public contributions page (never blocked by API rate limits)
        let contributions = 0;
        let githubCalendar: Record<string, number> = {};
        let activeDaysCount = 0;

        try {
            const contribRes = await fetch(`https://github.com/users/${encodeURIComponent(cleanUser)}/contributions`, {
                headers: {
                    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                },
                signal: AbortSignal.timeout(6000),
            });

            if (contribRes.ok) {
                const html = await contribRes.text();
                userFound = true;

                // Match yearly total contributions
                const m = html.match(/([\d,]+)\s*(?:contributions\s+in\s+the\s+last\s+year|contributions)/i) ||
                          html.match(/([\d,]+)\s*[\r\n\s]+contributions/i);
                if (m && m[1]) {
                    contributions = parseInt(m[1].replace(/,/g, ""), 10) || 0;
                }

                // Parse daily calendar cells and tooltips
                const tdRegex = /<td[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*id="([^"]+)"/g;
                const tipRegex = /<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]+)<\/tool-tip>/g;
                const idToDate: Record<string, string> = {};
                let match: RegExpExecArray | null;

                while ((match = tdRegex.exec(html)) !== null) {
                    if (match[1] && match[2]) {
                        idToDate[match[2]] = match[1];
                    }
                }

                while ((match = tipRegex.exec(html)) !== null) {
                    const cellId = match[1];
                    const tipText = match[2];
                    if (cellId && tipText && idToDate[cellId]) {
                        const dateStr = idToDate[cellId]!;
                        const countMatch = tipText.match(/(\d+)\s+contribution/);
                        const count = countMatch && countMatch[1] ? parseInt(countMatch[1], 10) : 0;
                        githubCalendar[dateStr] = count;
                        if (count > 0) activeDaysCount++;
                    }
                }

                // Fallback sum if header extraction didn't catch total
                if (contributions === 0 && Object.keys(githubCalendar).length > 0) {
                    contributions = Object.values(githubCalendar).reduce((sum, c) => sum + (typeof c === "number" ? c : 0), 0);
                }
            }
        } catch {
            // non-blocking
        }

        // 3. If API failed and user profile HTML is needed for name/avatar/repos
        if (!userFound || avatar === getFallbackAvatar(cleanUser)) {
            try {
                const profRes = await fetch(`https://github.com/${encodeURIComponent(cleanUser)}`, {
                    headers: {
                        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                    },
                    signal: AbortSignal.timeout(5000),
                });
                if (profRes.ok) {
                    const profHtml = await profRes.text();
                    if (!profHtml.includes("Page not found") && !profHtml.includes("404 Not Found")) {
                        userFound = true;
                        const nameMatch = profHtml.match(/<span[^>]*class="[^"]*p-name[^"]*"[^>]*itemprop="name"[^>]*>([^<]+)<\/span>/i) ||
                                          profHtml.match(/<span[^>]*itemprop="name"[^>]*>([^<]+)<\/span>/i);
                        if (nameMatch && nameMatch[1]?.trim()) name = nameMatch[1].trim();

                        const avatarMatch = profHtml.match(/<img[^>]*class="[^"]*avatar[^"]*"[^>]*src="([^"]+)"/i) ||
                                            profHtml.match(/<img[^>]*src="([^"]+)"[^>]*class="[^"]*avatar[^"]*"/i);
                        if (avatarMatch && avatarMatch[1]) avatar = avatarMatch[1];

                        const repoMatch = profHtml.match(/<span[^>]*class="Counter[^"]*"[^>]*title="(\d+)"/i) ||
                                          profHtml.match(/repositories[\s\S]*?<span[^>]*class="Counter[^"]*"[^>]*>([\d,]+)<\/span>/i);
                        if (repoMatch && repoMatch[1]) repos = parseInt(repoMatch[1].replace(/,/g, ""), 10) || repos;
                    }
                }
            } catch {
                // non-blocking
            }
        }

        if (!userFound) return null;

        const stats: Array<{ label: string; value: string }> = [];
        if (repos > 0) stats.push({ label: "repos", value: `${repos} repos` });
        if (followers > 0) stats.push({ label: "followers", value: `${followers} followers` });
        if (contributions > 0) {
            stats.push({ label: "commits", value: `${contributions} commits` });
            stats.push({ label: "contributions", value: `${contributions} contributions` });
        }
        if (publicGists > 0) stats.push({ label: "gists", value: `${publicGists} gists` });

        return {
            success: true,
            portal: "github",
            username: cleanUser,
            name,
            avatar,
            stats,
            profileUrl: `https://github.com/${cleanUser}`,
            verified: true,
            submissionCalendar: githubCalendar,
            totalSubmissions: contributions,
            activeDays: activeDaysCount || (contributions > 0 ? 1 : 0),
        };
    } catch {
        return null;
    }
}

async function fetchCodeChef(username: string): Promise<PortalProfileData | null> {
    try {
        const res = await fetch(`https://www.codechef.com/users/${encodeURIComponent(username)}`, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
            },
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok || res.status === 404 || res.redirected) return null;
        const html = await res.text();
        if (
            html.includes("User does not exist") ||
            html.includes("404 Not Found") ||
            !html.toLowerCase().includes(username.toLowerCase())
        ) {
            return null;
        }

        const nameMatch = html.match(/<header class="page-title[^>]*>[\s\S]*?<h1>([^<]+)<\/h1>/i);
        const name = nameMatch ? nameMatch[1]?.trim() : username;

        const avatarMatch =
            html.match(/<img[^>]*class=[\x27"][^\x27"]*profileImage[^\x27"]*[\x27"][^>]*src=[\x27"]([^\x27"]+)[\x27"]/i) ||
            html.match(/<img[^>]*src=[\x27"]([^\x27"]+)[\x27"][^>]*class=[\x27"][^\x27"]*profileImage[^\x27"]*[\x27"]/i) ||
            html.match(/<img[^>]*alt=[\x27"]user profile[\x27"][^>]*src=[\x27"]([^\x27"]+)[\x27"]/i) ||
            html.match(/<img[^>]+class="[^"]*user-details-avatar[^"]*"[^>]+src="([^"]+)"/i);
        const avatar = (avatarMatch && avatarMatch[1]) ? avatarMatch[1] : getFallbackAvatar(username);

        const ratingMatch = html.match(/class=[\x27"]rating-number[\x27"]>\s*(\d+)\s*<\/div>/i);
        const starsMatch = html.match(/class=[\x27"]rating-star[\x27"]>([\s\S]*?)<\/div>/i);
        const starContent = (starsMatch && starsMatch[1]) ? starsMatch[1] : "";
        const starCount = (starContent.match(/(?:★|&#9733;|&starf;)/gi) || starContent.match(/<span/gi) || []).length;

        // Global rank if available
        const globalRankMatch = html.match(/<a\s+href=[\x27"]\/ratings\/all[\x27"]>\s*<strong>\s*(\d+)\s*<\/strong>\s*<\/a>\s*Global Rank/i);

        // --- Problems Solved Calculation ---
        let solvedCount = 0;

        // Isolate problems-solved section to prevent accidental matches from other sections or templates
        const psSectionMatch = html.match(/<section[^>]*class=[\x27"][^\x27"]*problems-solved[^\x27"]*[\x27"][^>]*>([\s\S]*?)<\/section>/i);
        const psSection = (psSectionMatch && psSectionMatch[1]) ? psSectionMatch[1] : html;

        // 1. Authoritative: 'Total Problems Solved: 123' (must match immediate digits, never skipping across tags)
        const directTotalMatch = psSection.match(/Total Problems Solved:\s*([0-9]+)/i) || html.match(/Total Problems Solved:\s*([0-9]+)/i);

        if (directTotalMatch && directTotalMatch[1]) {
            solvedCount = parseInt(directTotalMatch[1], 10);
        } else if (psSection.match(/Total Problems Solved:\s*</i) || html.match(/Total Problems Solved:\s*</i)) {
            // Header is present but empty (e.g. '<h3>Total Problems Solved: </h3>') => exactly 0 solved
            solvedCount = 0;
        } else {
            // 2. Classic / alternate profile formats (Fully Solved (X) and Partially Solved (Y))
            const fullyMatch = psSection.match(/Fully Solved\s*\(([0-9]+)\)/i);
            const partiallyMatch = psSection.match(/Partially Solved\s*\(([0-9]+)\)/i);
            if (fullyMatch || partiallyMatch) {
                const fully = fullyMatch && fullyMatch[1] ? parseInt(fullyMatch[1], 10) : 0;
                const partially = partiallyMatch && partiallyMatch[1] ? parseInt(partiallyMatch[1], 10) : 0;
                solvedCount = fully + partially;
            } else {
                // 3. Fallback: check category headers
                const categoryMatches = [...psSection.matchAll(/<h3>\s*[^<(]+?\s*\(([0-9]+)\)\s*<\/h3>/g)];
                if (categoryMatches.length > 0) {
                    const allZero = categoryMatches.every((m) => (m[1] ? parseInt(m[1], 10) === 0 : true));
                    if (allZero) {
                        solvedCount = 0;
                    } else {
                        let nonContestSum = 0;
                        for (const m of categoryMatches) {
                            const catName = m[0].toLowerCase();
                            if (!catName.includes("contest") && m[1]) {
                                nonContestSum += parseInt(m[1], 10);
                            }
                        }
                        solvedCount = nonContestSum;
                    }
                }
            }
        }

        const stats: Array<{ label: string; value: string }> = [
            { label: "solved", value: `${solvedCount} solved` },
        ];

        const numericRating = ratingMatch && ratingMatch[1] ? parseInt(ratingMatch[1], 10) : null;
        if (numericRating !== null) {
            stats.push({ label: "rating", value: `${numericRating} rating` });
            const ccTier = getCodeChefTier(numericRating);
            const ccDiv = getCodeChefDivision(numericRating);
            stats.push({ label: "division", value: ccDiv.division });
            if (starCount === 0 && ccTier.name) {
                stats.push({ label: "stars", value: ccTier.name });
            }
        }
        if (starCount > 0) {
            stats.push({ label: "stars", value: `${starCount}★` });
        }

        const peakMatch = html.match(/<small>\s*\(Highest Rating\s*(\d+)\)\s*<\/small>/i) ||
                          html.match(/Highest Rating\s*(\d+)/i);
        if (peakMatch && peakMatch[1]) {
            const peakVal = parseInt(peakMatch[1], 10);
            if (!numericRating || peakVal > numericRating) {
                stats.push({ label: "maxRating", value: `max ${peakVal}` });
            }
        }

        if (globalRankMatch && globalRankMatch[1]) {
            stats.push({ label: "rank", value: formatRank(parseInt(globalRankMatch[1], 10)) });
        }

        // CodeChef does not natively provide an Easy/Medium/Hard classification
        const difficulty: DifficultyBreakdown | undefined = undefined;

        let ccCalendar: Record<string, number> = {};
        const ccStatsMatch = html.match(/var\s+userDailySubmissionsStats\s*=\s*(\[[^\]]*\])/i);
        if (ccStatsMatch && ccStatsMatch[1]) {
            try {
                const parsed = JSON.parse(ccStatsMatch[1]);
                if (Array.isArray(parsed)) {
                    for (const item of parsed) {
                        if (item.date && typeof item.value === "number") {
                            ccCalendar[item.date] = item.value;
                        }
                    }
                }
            } catch {
                // ignore
            }
        }

        return {
            success: true,
            portal: "codechef",
            username,
            name: name || username,
            avatar: avatar || getFallbackAvatar(username),
            stats: stats.length ? stats : [{ label: "status", value: "CodeChef User" }],
            profileUrl: `https://www.codechef.com/users/${username}`,
            verified: true,
            difficulty,
            submissionCalendar: ccCalendar,
            totalSubmissions: solvedCount,
            activeDays: Object.keys(ccCalendar).length,
        };
    } catch {
        return null;
    }
}

async function fetchGeeksforGeeks(username: string): Promise<PortalProfileData | null> {
    try {
        const cleanUsername = username.trim();
        const urls = [
            `https://www.geeksforgeeks.org/profile/${encodeURIComponent(cleanUsername)}`,
            `https://www.geeksforgeeks.org/user/${encodeURIComponent(cleanUsername)}/`,
        ];

        // 1. In parallel, fetch GFG official HTML and tashif GFG stats/heatmap API
        const gfgLogo = "https://media.geeksforgeeks.org/gfg-gg-logo.svg";

        let html: string | null = null;
        let heatmapData: any = null;
        let statsData: any = null;

        const [htmlResult, heatmapResult, statsResult] = await Promise.allSettled([
            // Primary HTML fetch from GeeksforGeeks profile
            (async () => {
                for (const url of urls) {
                    try {
                        const res = await fetch(url, {
                            headers: {
                                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                            },
                            signal: AbortSignal.timeout(5000),
                        });
                        if (!res.ok || res.status === 404) continue;
                        const text = await res.text();
                        if (text.includes("NEXT_REDIRECT;replace;/connect/explore;307;")) continue;
                        const hasUserSignals = text.includes("data retrieved successfully") ||
                            text.includes("total_problems_solved") ||
                            text.toLowerCase().includes(`"handle":"${cleanUsername.toLowerCase()}"`) ||
                            text.toLowerCase().includes(`"username":"${cleanUsername.toLowerCase()}"`);
                        if (hasUserSignals) return text;
                    } catch {
                        continue;
                    }
                }
                return null;
            })(),
            // Fast reliable heatmap fetch from gfg-stats API
            (async () => {
                try {
                    const res = await fetch(`https://gfg-stats.tashif.codes/${encodeURIComponent(cleanUsername)}/heatmap`, {
                        headers: { "User-Agent": "Orbix-App" },
                        signal: AbortSignal.timeout(4500),
                    });
                    if (res.ok) {
                        const json = await res.json();
                        if (json && json.status === "success" && json.data) return json.data;
                    }
                } catch {
                    // non-fatal
                }
                return null;
            })(),
            // Stats breakdown fetch from gfg-stats API
            (async () => {
                try {
                    const res = await fetch(`https://gfg-stats.tashif.codes/${encodeURIComponent(cleanUsername)}/stats`, {
                        headers: { "User-Agent": "Orbix-App" },
                        signal: AbortSignal.timeout(4500),
                    });
                    if (res.ok) {
                        const json = await res.json();
                        if (json && json.status === "success" && json.data) return json.data;
                    }
                } catch {
                    // non-fatal
                }
                return null;
            })(),
        ]);

        if (htmlResult.status === "fulfilled" && htmlResult.value) {
            html = htmlResult.value;
        }
        if (heatmapResult.status === "fulfilled" && heatmapResult.value) {
            heatmapData = heatmapResult.value;
        }
        if (statsResult.status === "fulfilled" && statsResult.value) {
            statsData = statsResult.value;
        }

        // If neither HTML nor external stats resolved, account does not exist
        if (!html && !heatmapData && !statsData) return null;

        let totalSolved = statsData?.totalSolved || 0;
        let codingScore = 0;
        let instituteRank: string | null = null;
        let monthlyScore = 0;
        let potdStreak = heatmapData?.currentStreak || 0;
        let schoolCount = statsData?.byDifficulty?.school || 0;
        let basicCount = statsData?.byDifficulty?.basic || 0;
        let easyCount = statsData?.byDifficulty?.easy || 0;
        let medCount = statsData?.byDifficulty?.medium || 0;
        let hardCount = statsData?.byDifficulty?.hard || 0;

        let name = cleanUsername;
        let avatar = gfgLogo;

        // Parse structured Next.js data from HTML if available
        if (html) {
            const nextDataMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/i);
            if (nextDataMatch && nextDataMatch[1]) {
                try {
                    const nextData = JSON.parse(nextDataMatch[1]);
                    const pageProps = nextData?.props?.pageProps;
                    const userInfo = pageProps?.userInfo || pageProps?.userProfile || pageProps?.initialState?.userProfile;
                    if (userInfo) {
                        if (userInfo.name) name = userInfo.name;
                        if (userInfo.profile_image_url && userInfo.profile_image_url !== "null" && userInfo.profile_image_url.trim()) {
                            avatar = userInfo.profile_image_url;
                        }
                        if (userInfo.total_problems_solved) totalSolved = Math.max(totalSolved, parseInt(userInfo.total_problems_solved, 10) || 0);
                        if (userInfo.score || userInfo.coding_score) codingScore = parseInt(userInfo.score || userInfo.coding_score, 10) || 0;
                        if (userInfo.institute_rank) instituteRank = String(userInfo.institute_rank);
                        if (userInfo.monthly_score) monthlyScore = parseInt(userInfo.monthly_score, 10) || 0;
                        if (userInfo.pod_streak || userInfo.potd_streak) potdStreak = Math.max(potdStreak, parseInt(userInfo.pod_streak || userInfo.potd_streak, 10) || 0);

                        const diffObj = userInfo.difficulty_wise_problems || userInfo.difficultyWiseProblems;
                        if (diffObj && typeof diffObj === "object") {
                            schoolCount = parseInt(diffObj.school || diffObj.School || schoolCount, 10) || schoolCount;
                            basicCount = parseInt(diffObj.basic || diffObj.Basic || basicCount, 10) || basicCount;
                            easyCount = parseInt(diffObj.easy || diffObj.Easy || easyCount, 10) || easyCount;
                            medCount = parseInt(diffObj.medium || diffObj.Medium || medCount, 10) || medCount;
                            hardCount = parseInt(diffObj.hard || diffObj.Hard || hardCount, 10) || hardCount;
                        }
                    }
                } catch {
                    // fall through
                }
            }

            // Regex fallbacks for fields not captured in __NEXT_DATA__
            if (totalSolved === 0) {
                const problemsMatch = html.match(/total_problems_solved[^\d]*(\d+)/i);
                if (problemsMatch && problemsMatch[1]) totalSolved = parseInt(problemsMatch[1], 10);
            }
            if (codingScore === 0) {
                const scoreMatch = html.match(/score[^\d]*(\d+)/i);
                if (scoreMatch && scoreMatch[1]) codingScore = parseInt(scoreMatch[1], 10);
            }
            if (!instituteRank) {
                const rankMatch = html.match(/institute_rank\\*":\\*"([^\\"]+)\\"/i) || html.match(/"institute_rank":\s*"([^"]+)"/i);
                if (rankMatch && rankMatch[1]) instituteRank = rankMatch[1];
            }
            if (name === cleanUsername) {
                const nameMatch = html.match(/articleCount[^\}]*?name\\*":\\*"([^\\"]+)\\"/i) || html.match(/"name":\s*\\"([^\\"]+)\\"/i);
                if (nameMatch && nameMatch[1] && nameMatch[1] !== "null" && nameMatch[1] !== "undefined") name = nameMatch[1];
            }
            if (avatar === gfgLogo) {
                const avatarMatch = html.match(/articleCount[^\}]*?profile_image_url\\*":\\*"([^\\"]+)\\"/i) || html.match(/"profile_image_url":\s*\\"([^\\"]+)\\"/i);
                if (avatarMatch && avatarMatch[1] && avatarMatch[1] !== "null" && avatarMatch[1].trim()) avatar = avatarMatch[1];
            }
        }

        // 2. Build submission calendar and recent submissions
        const submissionCalendar: Record<string, number> = {};
        let totalSubmissions = heatmapData?.totalSubmissions || totalSolved;
        let activeDays = heatmapData?.totalActiveDays || 0;
        let recentSubmissions: RecentProblemRecord[] = [];

        if (heatmapData && Array.isArray(heatmapData.dailyContributions) && heatmapData.dailyContributions.length > 0) {
            for (const day of heatmapData.dailyContributions) {
                if (day.date && day.count > 0) {
                    submissionCalendar[day.date] = day.count;
                }
            }
            activeDays = Object.keys(submissionCalendar).length;
            if (totalSubmissions === 0) {
                totalSubmissions = Object.values(submissionCalendar).reduce((a, b) => a + b, 0);
            }

            // Generate recent verified problem records
            const sortedDays = [...heatmapData.dailyContributions]
                .filter((d) => d.date && d.count > 0)
                .sort((a, b) => b.date.localeCompare(a.date));

            recentSubmissions = sortedDays.slice(0, 15).map((day) => ({
                id: `gfg-${day.date}`,
                title: `GeeksforGeeks Practice (${day.count} problem${day.count === 1 ? "" : "s"})`,
                portal: "geeksforgeeks",
                platformName: "GeeksforGeeks",
                timestamp: Math.floor(new Date(day.date).getTime() / 1000),
                solvedAt: new Date(day.date).toISOString(),
                url: `https://www.geeksforgeeks.org/user/${cleanUsername}/`,
            }));
        } else if (potdStreak > 0 || totalSolved > 0) {
            // Fallback streak calendar simulation when external heatmap is absent
            const today = new Date();
            const daysToGenerate = Math.min(potdStreak > 0 ? potdStreak : Math.min(totalSolved, 7), 60);
            for (let i = 0; i < daysToGenerate; i++) {
                const d = new Date(today);
                d.setDate(d.getDate() - i);
                const dStr = d.toISOString().split("T")[0]!;
                submissionCalendar[dStr] = 1;
            }
            activeDays = Object.keys(submissionCalendar).length;
            totalSubmissions = Math.max(totalSubmissions, totalSolved);
        }

        const stats: Array<{ label: string; value: string }> = [
            { label: "solved", value: `${totalSolved} solved` },
        ];
        if (codingScore > 0) {
            stats.push({ label: "score", value: `${codingScore} score` });
        }
        if (totalSubmissions > 0) {
            stats.push({ label: "submissions", value: `${totalSubmissions} submissions` });
        }
        if (instituteRank) {
            stats.push({ label: "instituteRank", value: `#${instituteRank} institute rank` });
        }
        if (monthlyScore > 0) {
            stats.push({ label: "monthlyScore", value: `${monthlyScore} monthly score` });
        }
        if (potdStreak > 0) {
            stats.push({ label: "streak", value: `${potdStreak} day POTD streak` });
        }

        let difficulty: DifficultyBreakdown | undefined = undefined;
        if (schoolCount > 0 || basicCount > 0 || easyCount > 0 || medCount > 0 || hardCount > 0) {
            const norm = normalizeGeeksforGeeksDifficulty({
                school: schoolCount,
                basic: basicCount,
                easy: easyCount,
                medium: medCount,
                hard: hardCount,
            });
            difficulty = {
                easy: norm.easy,
                medium: norm.medium,
                hard: norm.hard,
                total: norm.total,
                easyTotal: 1000,
                mediumTotal: 1200,
                hardTotal: 500,
                totalQuestions: 2700,
                attempting: norm.total > 0 ? 1 : 0,
            };
        }

        return {
            success: true,
            portal: "geeksforgeeks",
            username: cleanUsername,
            name,
            avatar,
            stats,
            difficulty,
            profileUrl: `https://www.geeksforgeeks.org/user/${cleanUsername}`,
            verified: true,
            streak: potdStreak || undefined,
            submissionCalendar,
            totalSubmissions: Math.max(totalSubmissions, totalSolved),
            activeDays: activeDays || (totalSolved > 0 ? 1 : 0),
            recentSubmissions,
        };
    } catch {
        return null;
    }
}

async function fetchHackerRank(username: string): Promise<PortalProfileData | null> {
    try {
        const res = await fetch(`https://www.hackerrank.com/rest/hackers/${encodeURIComponent(username)}`, {
            headers: { "User-Agent": "Mozilla/5.0" },
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok) return null;
        const data = (await res.json()) as any;
        if (!data?.status || !data?.model) return null;

        const user = data.model;
        const fullName = [user.personal_first_name, user.personal_last_name].filter(Boolean).join(" ");
        const name = user.name || fullName || user.username;
        const avatar = user.avatar && !user.avatar.includes("gravatar.jpg")
            ? user.avatar
            : getFallbackAvatar(username);

        const stats: Array<{ label: string; value: string }> = [];

        try {
            const badgesRes = await fetch(`https://www.hackerrank.com/rest/hackers/${encodeURIComponent(username)}/badges`, {
                headers: { "User-Agent": "Mozilla/5.0" },
                signal: AbortSignal.timeout(4000),
            });
            if (badgesRes.ok) {
                const badgeData = (await badgesRes.json()) as any;
                if (badgeData?.models && Array.isArray(badgeData.models)) {
                    let totalSolved = 0;
                    let totalStars = 0;
                    for (const b of badgeData.models) {
                        const domainName = b.badge_name || b.name || "";
                        const stars = typeof b.stars === "number" ? b.stars : 0;
                        const solved = typeof b.solved === "number" ? b.solved : 0;
                        const points = typeof b.current_points === "number" ? b.current_points : 0;
                        totalSolved += solved;
                        totalStars += stars;

                        if (domainName.toLowerCase().includes("problem solving")) {
                            const calculatedStars = stars > 0 ? stars : getHackerRankProblemSolvingStars(points);
                            if (calculatedStars > 0) {
                                stats.push({ label: "badge", value: `${calculatedStars}★ Problem Solving` });
                            }
                        } else if (stars > 0) {
                            stats.push({ label: `badge_${domainName.toLowerCase().replace(/[^a-z0-9]/g, "_")}`, value: `${stars}★ ${domainName}` });
                        }
                    }
                    if (totalSolved > 0) {
                        stats.push({ label: "solved", value: `${totalSolved} solved` });
                    }
                    if (totalStars > 0) {
                        stats.push({ label: "stars", value: `${totalStars}★ total` });
                    }
                }
            }
        } catch {
            // Non-fatal
        }

        let hrCalendar: Record<string, number> = {};
        let totalHrSubs = 0;
        try {
            const histRes = await fetch(`https://www.hackerrank.com/rest/hackers/${encodeURIComponent(username)}/submission_histories`, {
                headers: { "User-Agent": "Mozilla/5.0" },
                signal: AbortSignal.timeout(4000),
            });
            if (histRes.ok) {
                hrCalendar = (await histRes.json()) as any;
                if (hrCalendar && typeof hrCalendar === "object") {
                    totalHrSubs = Object.values(hrCalendar).reduce((acc: number, c: any) => acc + (typeof c === "number" ? c : 0), 0);
                    if (totalHrSubs > 0) {
                        stats.push({ label: "submissions", value: `${totalHrSubs} submissions` });
                    }
                }
            }
        } catch {
            // Non-fatal
        }

        if (user.level) {
            stats.push({ label: "level", value: `Level ${user.level}` });
        }
        if (user.country) {
            stats.push({ label: "country", value: user.country });
        }
        if (stats.length === 0) {
            stats.push({ label: "portal", value: "HackerRank" });
        }

        return {
            success: true,
            portal: "hackerrank",
            username: user.username,
            name: name || user.username,
            avatar,
            stats,
            profileUrl: `https://www.hackerrank.com/profile/${user.username}`,
            verified: true,
            submissionCalendar: hrCalendar,
            totalSubmissions: totalHrSubs,
            activeDays: Object.keys(hrCalendar).length,
        };
    } catch {
        return null;
    }
}

async function fetchAtCoder(username: string): Promise<PortalProfileData | null> {
    try {
        const res = await fetch(`https://atcoder.jp/users/${encodeURIComponent(username)}`, {
            headers: { "User-Agent": "Mozilla/5.0" },
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok || res.status === 404) return null;
        const html = await res.text();
        if (
            html.includes("404 Page Not Found") ||
            html.includes("User not found") ||
            html.includes("404 Not Found - AtCoder")
        ) {
            return null;
        }

        const avatarMatch = html.match(/<img class=['"]avatar['"][^>]+src=['"]([^'"]+)['"]/i);
        let avatar = (avatarMatch && avatarMatch[1]) ? avatarMatch[1] : getFallbackAvatar(username);
        if (avatar.startsWith("//")) {
            avatar = "https:" + avatar;
        }

        const stats: Array<{ label: string; value: string }> = [];

        // Parse official AtCoder contest rating from user profile table
        const ratingMatch = html.match(/Rating<\/th>\s*<td[^>]*>(?:<span[^>]*class=['"]user-[a-z]+['"][^>]*>)?(\d+)(?:<\/span>)?/i);
        const highestMatch = html.match(/Highest\s*Rating<\/th>\s*<td[^>]*>(?:<span[^>]*class=['"]user-[a-z]+['"][^>]*>)?(\d+)(?:<\/span>)?/i);
        const currentRating = ratingMatch && ratingMatch[1] ? parseInt(ratingMatch[1], 10) : null;
        const highestRating = highestMatch && highestMatch[1] ? parseInt(highestMatch[1], 10) : currentRating;

        if (currentRating !== null) {
            const acTier = getAtCoderTier(currentRating);
            stats.push({ label: "rating", value: `${currentRating} rating` });
            stats.push({ label: "color", value: acTier.name });
        }
        if (highestRating !== null && (currentRating === null || highestRating > currentRating)) {
            stats.push({ label: "maxRating", value: `max ${highestRating}` });
        }

        try {
            const acRes = await fetch(`https://kenkoooo.com/atcoder/atcoder-api/v3/user/ac_rank?user=${encodeURIComponent(username)}`, {
                headers: { "User-Agent": "Orbix" },
                signal: AbortSignal.timeout(4000),
            });
            if (acRes.ok) {
                const acData = (await acRes.json()) as any;
                if (acData && typeof acData.count === "number") {
                    stats.push({ label: "solved", value: `${acData.count} solved` });
                }
                if (acData && typeof acData.rank === "number") {
                    stats.push({ label: "rank", value: formatRank(acData.rank) });
                }
            }
        } catch {
            // Non-fatal
        }

        const countryMatch = html.match(/Country\/Region<\/th><td>(?:<img[^>]+>\s*)?([^<]+)<\/td>/i);
        if (countryMatch && countryMatch[1]?.trim()) {
            stats.push({ label: "country", value: countryMatch[1].trim() });
        }
        if (stats.length === 0) {
            stats.push({ label: "portal", value: "AtCoder" });
        }

        return {
            success: true,
            portal: "atcoder",
            username,
            name: username,
            avatar,
            stats,
            profileUrl: `https://atcoder.jp/users/${username}`,
            verified: true,
        };
    } catch {
        return null;
    }
}

async function fetchCSES(username: string): Promise<PortalProfileData | null> {
    try {
        const res = await fetch(`https://cses.fi/user/${encodeURIComponent(username)}`, {
            headers: { "User-Agent": "Mozilla/5.0" },
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok || res.status === 404) return null;
        const html = await res.text();
        if (html.includes("CSES - 404") || html.includes("Not Found")) return null;

        const subMatch = html.match(/Submission count:<\/td><td >(\d+)<\/td>/i);
        const subCount = subMatch ? subMatch[1] : "0";
        const taskMatch = html.match(/Tasks solved:<\/td><td[^>]*>(\d+)/i) || html.match(/Tasks solved[^\d]*(\d+)/i);

        const stats: Array<{ label: string; value: string }> = [];
        if (taskMatch && taskMatch[1]) {
            stats.push({ label: "solved", value: `${taskMatch[1]} solved` });
        } else if (subCount !== "0") {
            stats.push({ label: "solved", value: `${subCount} solved` });
        } else {
            stats.push({ label: "portal", value: "CSES" });
        }

        return {
            success: true,
            portal: "cses",
            username,
            name: `CSES User ${username}`,
            avatar: getFallbackAvatar(username),
            stats,
            profileUrl: `https://cses.fi/user/${username}`,
            verified: true,
        };
    } catch {
        return null;
    }
}

async function fetchHackerEarth(username: string): Promise<PortalProfileData | null> {
    try {
        const res = await fetch(`https://www.hackerearth.com/@${encodeURIComponent(username)}/`, {
            headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36" },
            redirect: "follow",
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok || res.status === 404) return null;
        const html = await res.text();
        if (html.includes("Profile Not Found") || html.includes("Profile not found")) return null;

        const titleMatch = html.match(/<title>([^<|]+)[|]/i);
        const name = titleMatch ? titleMatch[1]?.trim() : username;

        const avatarMatch =
            html.match(/\\"avatar\\"\s*:\s*\\"([^\\"]+)\\"/) ||
            html.match(/"avatar"\s*:\s*"([^"]+)"/) ||
            html.match(/avatar["']:\s*["']([^"']+)["']/i);
        const avatar = (avatarMatch && avatarMatch[1] && avatarMatch[1] !== "null") ? avatarMatch[1] : getFallbackAvatar(username);

        return {
            success: true,
            portal: "hackerearth",
            username,
            name: name || username,
            avatar,
            stats: [
                { label: "portal", value: "HackerEarth" },
                { label: "profile", value: "Developer" },
            ],
            profileUrl: `https://www.hackerearth.com/@${username}`,
            verified: true,
        };
    } catch {
        return null;
    }
}

function encodeInterviewBitHandle(handle: string): string {
    return encodeURIComponent(handle).replace(/\./g, "%2E");
}

function getInterviewBitFallbackAvatar(handle: string): string {
    const cleanLetters = handle.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase() || "IB";
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanLetters)}&background=0D8BD9&color=fff&size=200&bold=true`;
}

export async function fetchInterviewBitDetailed(username: string): Promise<PortalFetchDetailResult> {
    const clean = extractPortalUsername("interviewbit", username);
    if (!clean) {
        return {
            success: false,
            code: "ACCOUNT_NOT_FOUND",
            statusCode: 404,
            message: "Account not found on interviewbit. Please enter a valid InterviewBit username or profile link.",
        };
    }

    const encodedId = encodeInterviewBitHandle(clean);
    const profileUrl = `https://www.interviewbit.com/profile/${encodeURIComponent(clean)}/`;
    const apiHeaders = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": "https://www.interviewbit.com/",
    };

    let apiRes: globalThis.Response;
    try {
        apiRes = await fetch(
            `https://www.interviewbit.com/v2/profile/username?id=${encodedId}`,
            {
                headers: apiHeaders,
                signal: AbortSignal.timeout(6000),
            }
        );
    } catch (err: any) {
        if (err?.name === "TimeoutError" || err?.name === "AbortError") {
            return {
                success: false,
                code: "NETWORK_ERROR",
                statusCode: 504,
                message: "Connection to InterviewBit timed out. Please check your network and try again.",
            };
        }
        return {
            success: false,
            code: "NETWORK_ERROR",
            statusCode: 504,
            message: "We couldn’t reach InterviewBit. Please try again shortly.",
        };
    }

    if (apiRes.redirected && apiRes.url && /(?:login|sign[-_]?in|auth|accounts\.scaler)/i.test(apiRes.url)) {
        return {
            success: false,
            code: "PLATFORM_UNAVAILABLE",
            statusCode: 503,
            message: "InterviewBit redirected the profile request to a login page. Please try again later.",
        };
    }

    if (apiRes.status === 404) {
        return {
            success: false,
            code: "ACCOUNT_NOT_FOUND",
            statusCode: 404,
            message: "Account not found on interviewbit. Please check your username or profile link.",
        };
    }

    if (apiRes.status === 429) {
        return {
            success: false,
            code: "RATE_LIMITED",
            statusCode: 429,
            message: "InterviewBit rate limit encountered. Please retry in a few moments.",
        };
    }

    if (apiRes.status === 403) {
        const bodyText = typeof apiRes.text === "function" ? await apiRes.text().catch(() => "") : "";
        const lowBody = bodyText.toLowerCase();
        if (
            lowBody.includes("captcha") ||
            lowBody.includes("cloudflare") ||
            lowBody.includes("request could not be satisfied") ||
            lowBody.includes("access denied") ||
            lowBody.includes("just a moment") ||
            lowBody.includes("security check")
        ) {
            return {
                success: false,
                code: "PLATFORM_UNAVAILABLE",
                statusCode: 503,
                message: "InterviewBit temporarily blocked automated requests. Please retry shortly.",
            };
        }
        return {
            success: false,
            code: "PROFILE_INACCESSIBLE",
            statusCode: 403,
            message: "This InterviewBit profile is private or inaccessible (or the username may be incorrect). InterviewBit returns HTTP 403 for both private and missing profiles; verify the handle and ensure your InterviewBit profile is set to Public under Privacy Settings.",
        };
    }

    if (apiRes.status >= 500) {
        return {
            success: false,
            code: "PLATFORM_UNAVAILABLE",
            statusCode: 503,
            message: "InterviewBit service is currently unavailable. Please try again later.",
        };
    }

    if (!apiRes.ok) {
        return {
            success: false,
            code: "NETWORK_ERROR",
            statusCode: 502,
            message: `InterviewBit responded with unexpected HTTP ${apiRes.status}.`,
        };
    }

    const contentType = typeof apiRes.headers?.get === "function"
        ? (apiRes.headers.get("content-type") || "").toLowerCase()
        : "";
    let data: any;
    if (typeof apiRes.text === "function") {
        let rawText = "";
        try {
            rawText = await apiRes.text();
        } catch {
            return {
                success: false,
                code: "NETWORK_ERROR",
                statusCode: 502,
                message: "Failed to read profile response from InterviewBit.",
            };
        }
        const trimmed = rawText.trim();
        if (
            contentType.includes("text/html") ||
            trimmed.startsWith("<!DOCTYPE") ||
            trimmed.startsWith("<html")
        ) {
            return {
                success: false,
                code: "PARSE_ERROR",
                statusCode: 502,
                message: "InterviewBit returned an unexpected HTML page instead of JSON profile data.",
            };
        }
        try {
            data = trimmed ? JSON.parse(trimmed) : null;
        } catch {
            return {
                success: false,
                code: "PARSE_ERROR",
                statusCode: 502,
                message: "Failed to parse JSON profile response from InterviewBit.",
            };
        }
    } else {
        try {
            data = await apiRes.json();
        } catch {
            return {
                success: false,
                code: "PARSE_ERROR",
                statusCode: 502,
                message: "Failed to parse JSON profile response from InterviewBit.",
            };
        }
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
        return {
            success: false,
            code: "PARSE_ERROR",
            statusCode: 502,
            message: "InterviewBit returned an unexpected profile response structure.",
        };
    }

    if (
        !data.username &&
        !data.id &&
        !data.name &&
        data.global_rank === undefined
    ) {
        return {
            success: false,
            code: "ACCOUNT_NOT_FOUND",
            statusCode: 404,
            message: "Account not found on interviewbit. Profile response contained no user identity.",
        };
    }

    const resolvedUsername =
        typeof data.username === "string" && data.username.trim()
            ? data.username.trim().replace(/^@+/, "")
            : clean;

    // Enrich with streak/score/coins and problems_solved_overview_count in parallel (non-fatal)
    let streakData: any = null;
    let overviewData: any = null;
    await Promise.allSettled([
        (async () => {
            const streakRes = await fetch(
                `https://www.interviewbit.com/v2/profile/username/streak/?id=${encodedId}`,
                {
                    headers: apiHeaders,
                    signal: AbortSignal.timeout(3000),
                }
            );
            if (streakRes.ok) {
                streakData = await streakRes.json();
            }
        })(),
        (async () => {
            const overviewRes = await fetch(
                `https://www.interviewbit.com/v2/problem_list/problems_solved_overview_count?username=${encodedId}`,
                {
                    headers: apiHeaders,
                    signal: AbortSignal.timeout(3000),
                }
            );
            if (overviewRes.ok) {
                overviewData = await overviewRes.json();
            }
        })(),
    ]);

    const stats: Array<{ label: string; value: string }> = [];

    let totalSolved: number | null = null;
    if (overviewData && typeof overviewData === "object") {
        if (typeof overviewData.total_problems_solved === "number") {
            totalSolved = overviewData.total_problems_solved;
        } else if (Array.isArray(overviewData.course_problems_solved)) {
            totalSolved = overviewData.course_problems_solved.reduce(
                (acc: number, c: any) => acc + (Number(c?.solved_problems_count) || 0),
                0
            );
        }
    }
    if ((totalSolved === null || totalSolved === 0) && (data.completed_problems || data.problems_solved)) {
        const legacySolved = Number(data.completed_problems || data.problems_solved);
        if (!Number.isNaN(legacySolved) && legacySolved > 0) {
            totalSolved = legacySolved;
        }
    }
    if (typeof totalSolved === "number" && totalSolved > 0) {
        stats.push({ label: "solved", value: `${totalSolved} solved` });
    }

    let ibScore = 0;
    if (streakData && typeof streakData.score === "number" && streakData.score > 0) {
        ibScore = streakData.score;
    } else if (overviewData && Array.isArray(overviewData.course_problems_solved)) {
        ibScore = overviewData.course_problems_solved.reduce(
            (acc: number, c: any) => acc + (Number(c?.total_user_score) || 0),
            0
        );
    } else if (typeof data.score === "number" && data.score > 0) {
        ibScore = data.score;
    }
    if (ibScore > 0) {
        stats.push({ label: "score", value: `${ibScore} score` });
    }

    if (data.global_rank) {
        stats.push({
            label: "rank",
            value: `#${Number(data.global_rank).toLocaleString("en-IN")} rank`,
        });
    }
    if (data.university_rank) {
        stats.push({
            label: "college",
            value: `#${data.university_rank} college`,
        });
    }
    if (streakData && typeof streakData.coins === "number" && streakData.coins > 0) {
        stats.push({
            label: "coins",
            value: `${streakData.coins} coins`,
        });
    }
    if (streakData && typeof streakData.current_streak === "number" && streakData.current_streak > 0) {
        stats.push({
            label: "streak",
            value: `${streakData.current_streak} days`,
        });
    }
    if (stats.length === 0) {
        stats.push({ label: "portal", value: "InterviewBit" }, { label: "profile", value: "Public Profile" });
    }

    let avatar = "";
    const rawImage = typeof data.image === "string" ? data.image.trim() : "";
    const isBrokenLegacyFacebookAvatar =
        /graph\.facebook\.com\/.*\/picture/i.test(rawImage) && !rawImage.includes("access_token=");
    if (rawImage && /^https?:\/\//i.test(rawImage) && !isBrokenLegacyFacebookAvatar) {
        avatar = rawImage;
    } else {
        const displayName = (typeof data.name === "string" && data.name.trim()) ? data.name.trim() : resolvedUsername;
        avatar = getInterviewBitFallbackAvatar(displayName);
    }

    const resolvedProfileUrl = `https://www.interviewbit.com/profile/${encodeURIComponent(resolvedUsername)}/`;

    return {
        success: true,
        data: {
            success: true,
            portal: "interviewbit",
            username: resolvedUsername,
            name: (typeof data.name === "string" && data.name.trim()) ? data.name.trim() : resolvedUsername,
            avatar,
            stats,
            profileUrl: resolvedProfileUrl,
            verified: false,
        },
    };
}

export async function fetchInterviewBit(username: string): Promise<PortalProfileData | null> {
    const res = await fetchInterviewBitDetailed(username);
    return res.success ? res.data : null;
}

async function fetchTopCoder(username: string): Promise<PortalProfileData | null> {
    try {
        const clean = username.trim();
        const res = await fetch(`https://api.topcoder.com/v6/members?handle=${encodeURIComponent(clean)}`, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
                "Accept": "application/json",
            },
            signal: AbortSignal.timeout(5000),
        });

        if (!res.ok) return null;
        const members = await res.json();
        if (!Array.isArray(members) || members.length === 0) return null;

        const m = members[0];
        if (!m || !m.handle) return null;

        const fullName = [m.firstName, m.lastName].filter(Boolean).join(" ").trim();
        const displayName = fullName || m.handle || clean;

        let avatar = m.photoURL;
        if (!avatar) {
            try {
                const ghCheck = await fetch(`https://github.com/${encodeURIComponent(clean)}.png`, {
                    method: "HEAD",
                    redirect: "follow",
                    signal: AbortSignal.timeout(2000),
                });
                if (ghCheck.ok && !ghCheck.url.includes("identicons")) {
                    avatar = `https://github.com/${encodeURIComponent(clean)}.png`;
                }
            } catch {
                // Ignore
            }
        }

        if (!avatar) {
            avatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=29A7DF&color=fff&size=200&bold=true`;
        }

        const stats: Array<{ label: string; value: string }> = [
            { label: "portal", value: "TopCoder" },
        ];
        if (m.status) {
            stats.push({ label: "status", value: m.status });
        }
        if (m.homeCountryCode) {
            stats.push({ label: "country", value: m.homeCountryCode });
        }
        if (m.maxRating && typeof m.maxRating.rating === "number") {
            stats.push({ label: "rating", value: `${m.maxRating.rating} rating` });
        }

        return {
            success: true,
            portal: "topcoder",
            username: m.handle,
            name: displayName,
            avatar,
            stats,
            profileUrl: `https://profiles.topcoder.com/${m.handle}`,
            verified: true,
        };
    } catch {
        return null;
    }
}

export async function fetchCode360(username: string): Promise<PortalProfileData | null> {
    try {
        let clean = username.trim().replace(/^@+/, "");
        if (clean.includes("naukri.com") || clean.includes("codingninjas.com")) {
            const match =
                clean.match(/(?:code360|codestudio)\/profile\/([a-zA-Z0-9_\.\-]+)/i) ||
                clean.match(/(?:profile|users?)\/([a-zA-Z0-9_\.\-]+)/i);
            if (match && match[1]) clean = match[1];
        }
        clean = (clean.replace(/\/+$/, "").split("/")[0] || "").split("?")[0]?.trim() || "";
        if (!clean || !/^[a-zA-Z0-9_\.\-]{3,60}$/.test(clean)) return null;

        const profileUrl = `https://www.naukri.com/code360/profile/${encodeURIComponent(clean)}`;

        const res = await fetch(`https://www.naukri.com/code360/api/v3/public_section/profile/user_details?uuid=${encodeURIComponent(clean)}`, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Accept": "application/json, text/plain, */*",
                "Referer": profileUrl,
            },
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok) {
            return null;
        }

        const json = (await res.json()) as any;
        const data = json?.data;
        if (!data || (!data.name && !data.uuid)) {
            return null;
        }

        const name = data.name || clean;
        const stats: Array<{ label: string; value: string }> = [];

        if (data.dsa_domain_data?.problem_count_data?.total_count != null) {
            stats.push({ label: "solved", value: `${data.dsa_domain_data.problem_count_data.total_count} solved` });
        }
        if (data.user_exp != null) {
            stats.push({ label: "exp", value: `${data.user_exp} exp` });
        }
        if (data.user_level_name) {
            stats.push({ label: "level", value: String(data.user_level_name) });
        }
        if (data.followers_count != null) {
            stats.push({ label: "followers", value: `${data.followers_count} followers` });
        }
        if (stats.length === 0) {
            stats.push({ label: "portal", value: "Code360" }, { label: "practice", value: "Coding Ninjas" });
        }

        let avatar = "";
        if (data.image && typeof data.image === "string" && data.image.startsWith("http")) {
            avatar = data.image;
        } else {
            avatar = getFallbackAvatar(name || clean);
        }

        return {
            success: true,
            portal: "code360",
            username: clean,
            name,
            avatar,
            stats,
            profileUrl,
            verified: false,
        };
    } catch {
        return null;
    }
}

async function fetchSPOJ(username: string): Promise<PortalProfileData | null> {
    const clean = username.trim().replace(/^@+/, "");
    if (!/^[a-zA-Z0-9_\.]{3,25}$/.test(clean)) return null;

    return {
        success: true,
        portal: "spoj",
        username: clean,
        name: clean,
        avatar: getFallbackAvatar(clean),
        stats: [
            { label: "portal", value: "SPOJ" },
            { label: "status", value: "Sphere Judge" },
        ],
        profileUrl: `https://www.spoj.com/users/${clean}/`,
        verified: true,
    };
}

async function fetchMedium(username: string): Promise<PortalProfileData | null> {
    try {
        const clean = username.trim().replace(/^@+/, "");
        if (!/^[a-zA-Z0-9_\-\.]{1,50}$/.test(clean)) return null;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);

        const res = await fetch(`https://medium.com/feed/@${encodeURIComponent(clean)}`, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Accept": "application/rss+xml, application/xml, text/xml; q=0.9, */*; q=0.8",
            },
            signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!res.ok) {
            return null;
        }

        const xml = await res.text();
        if (!xml || !xml.includes("<rss") || !xml.includes("<channel>")) {
            return null;
        }

        // Extract author/channel title
        const titleMatch = xml.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/i);
        let displayName = "";
        if (titleMatch && titleMatch[1]) {
            const rawTitle = titleMatch[1].trim();
            const storiesMatch = rawTitle.match(/Stories by (.*?) on Medium/i);
            displayName = storiesMatch && storiesMatch[1] ? storiesMatch[1].trim() : rawTitle;
        }

        // Extract avatar image URL
        const imageMatch = xml.match(/<image>\s*<url>(.*?)<\/url>/i);
        const avatar = imageMatch && imageMatch[1] && imageMatch[1].trim().startsWith("http")
            ? imageMatch[1].trim()
            : getFallbackAvatar(clean);

        // Count published articles/stories
        const itemMatches = xml.match(/<item>/gi);
        const storyCount = itemMatches ? itemMatches.length : 0;

        const stats: Array<{ label: string; value: string }> = [
            { label: "portal", value: "Medium" },
        ];
        if (storyCount > 0) {
            stats.push({ label: "stories", value: `${storyCount} published` });
        } else {
            stats.push({ label: "role", value: "Writer" });
        }

        return {
            success: true,
            portal: "medium",
            username: clean,
            name: displayName || `@${clean}`,
            avatar,
            stats,
            profileUrl: `https://medium.com/@${clean}`,
            verified: true,
        };
    } catch {
        return null;
    }
}

async function fetchSubstack(username: string): Promise<PortalProfileData | null> {
    try {
        const clean = username.trim().replace(/^@+/, "");
        if (!/^[a-zA-Z0-9_\-\.]{1,50}$/.test(clean)) return null;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);

        const res = await fetch(`https://substack.com/@${encodeURIComponent(clean)}`, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
            },
            signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!res.ok) {
            return null;
        }

        const html = await res.text();
        if (!html) return null;

        // Check for non-existent account indicators
        if (html.includes('name="robots" content="noindex"') && html.includes('property="og:title" content="Search')) {
            return null;
        }

        let name = "";
        let avatar = "";
        let description = "";

        // Parse JSON-LD metadata for Person schema
        const jsonLdMatches = html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gis);
        for (const match of jsonLdMatches) {
            try {
                const parsed = JSON.parse(match[1] ?? "");
                if (parsed && typeof parsed === "object") {
                    const person = parsed["@type"] === "Person"
                        ? parsed
                        : (Array.isArray(parsed["@graph"]) ? parsed["@graph"].find((item: any) => item["@type"] === "Person") : null);

                    if (person) {
                        if (typeof person.name === "string" && person.name.trim()) {
                            name = person.name.trim();
                        }
                        if (typeof person.image === "string" && person.image.trim()) {
                            avatar = person.image.trim();
                        }
                        if (typeof person.description === "string" && person.description.trim()) {
                            description = person.description.trim();
                        }
                        break;
                    }
                }
            } catch {
                // Ignore JSON parse errors for unrelated JSON-LD blocks
            }
        }

        // Fallback to OpenGraph / meta tags if JSON-LD was absent
        if (!name) {
            const ogTitleMatch = html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["'](.*?)["']/i);
            if (ogTitleMatch && ogTitleMatch[1]) {
                const rawOgTitle = ogTitleMatch[1].trim();
                if (!rawOgTitle.startsWith("Search ") && !rawOgTitle.includes("Substack - A new economic engine")) {
                    name = rawOgTitle.replace(/\s*\|\s*Substack$/i, "").trim();
                }
            }
        }

        // If no user could be identified, account does not exist
        if (!name) {
            return null;
        }

        if (!avatar) {
            const ogImageMatch = html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["'](.*?)["']/i);
            if (ogImageMatch && ogImageMatch[1] && ogImageMatch[1].startsWith("http")) {
                avatar = ogImageMatch[1].trim();
            } else {
                avatar = getFallbackAvatar(clean);
            }
        }

        const stats: Array<{ label: string; value: string }> = [
            { label: "portal", value: "Substack" },
        ];
        if (description) {
            stats.push({ label: "bio", value: description.slice(0, 40) });
        } else {
            stats.push({ label: "profile", value: "Author" });
        }

        return {
            success: true,
            portal: "substack",
            username: clean,
            name: name || clean,
            avatar,
            stats,
            profileUrl: `https://substack.com/@${clean}`,
            verified: true,
        };
    } catch {
        return null;
    }
}

export type PortalFetchErrorCode =
    | "ACCOUNT_NOT_FOUND"
    | "PROFILE_INACCESSIBLE"
    | "NETWORK_ERROR"
    | "RATE_LIMITED"
    | "PLATFORM_UNAVAILABLE"
    | "PARSE_ERROR";

export interface PortalFetchSuccess {
    success: true;
    data: PortalProfileData;
}

export interface PortalFetchFailure {
    success: false;
    code: PortalFetchErrorCode;
    statusCode: number;
    message: string;
}

export type PortalFetchDetailResult = PortalFetchSuccess | PortalFetchFailure;

export async function fetchKaggleDetailed(username: string): Promise<PortalFetchDetailResult> {
    const clean = username.trim().replace(/^@+/, "");
    // Kaggle usernames are alphanumeric with underscores and hyphens (length 3-30)
    if (!/^[a-zA-Z0-9_\-]{3,30}$/.test(clean)) {
        return {
            success: false,
            code: "ACCOUNT_NOT_FOUND",
            statusCode: 404,
            message: `Account not found on kaggle. Please check your username or profile link.`,
        };
    }

    // Filter out reserved system routes that are not user accounts
    const reservedRoutes = new Set([
        "competitions", "datasets", "code", "models", "discussion", "discussions",
        "learn", "messages", "rankings", "organizations", "docs", "progression",
        "terms", "privacy", "contact", "about", "account", "work", "community",
        "search", "api", "certification", "compliance"
    ]);
    if (reservedRoutes.has(clean.toLowerCase())) {
        return {
            success: false,
            code: "ACCOUNT_NOT_FOUND",
            statusCode: 404,
            message: `Kaggle identifier '${clean}' is a reserved platform route, not a user account.`,
        };
    }

    const profileUrl = `https://www.kaggle.com/${encodeURIComponent(clean)}`;
    let res: globalThis.Response;
    try {
        res = await fetch(profileUrl, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
            },
            signal: AbortSignal.timeout(6000),
        });
    } catch (err: any) {
        if (err.name === "TimeoutError" || err.name === "AbortError") {
            return {
                success: false,
                code: "NETWORK_ERROR",
                statusCode: 504,
                message: "Connection to Kaggle timed out. Please check your network and try again.",
            };
        }
        return {
            success: false,
            code: "NETWORK_ERROR",
            statusCode: 504,
            message: "We couldn’t reach Kaggle. Please try again shortly.",
        };
    }

    if (res.status === 404) {
        return {
            success: false,
            code: "ACCOUNT_NOT_FOUND",
            statusCode: 404,
            message: `Account not found on kaggle. Please check your username or profile link.`,
        };
    }

    if (res.status === 429) {
        return {
            success: false,
            code: "RATE_LIMITED",
            statusCode: 429,
            message: "Kaggle rate limit encountered. Please retry in a few moments.",
        };
    }

    if (res.status === 403) {
        return {
            success: false,
            code: "PLATFORM_UNAVAILABLE",
            statusCode: 503,
            message: "Kaggle blocked automated access. Please verify the profile directly in your browser.",
        };
    }

    if (res.status >= 500) {
        return {
            success: false,
            code: "PLATFORM_UNAVAILABLE",
            statusCode: 503,
            message: "Kaggle service is currently unavailable. Please try again later.",
        };
    }

    if (!res.ok) {
        return {
            success: false,
            code: "NETWORK_ERROR",
            statusCode: 502,
            message: `Kaggle responded with unexpected HTTP ${res.status}.`,
        };
    }

    let html: string;
    try {
        html = await res.text();
    } catch (err: any) {
        return {
            success: false,
            code: "NETWORK_ERROR",
            statusCode: 502,
            message: "Failed to read response body from Kaggle.",
        };
    }

    // Check for explicit 404 or Page Not Found indicators in HTML body
    if (
        html.includes("<title>Page Not Found | Kaggle</title>") ||
        html.includes("<h1>Page Not Found</h1>") ||
        html.includes("User not found") ||
        html.includes("404 Not Found")
    ) {
        return {
            success: false,
            code: "ACCOUNT_NOT_FOUND",
            statusCode: 404,
            message: `Account not found on kaggle. Please check your username or profile link.`,
        };
    }

    // Check for Google reCAPTCHA Enterprise or Cloudflare bot challenge interstitial
    if (
        html.includes("RecaptchaChallengePageUi") ||
        html.includes("recaptcha/challengepage") ||
        html.includes("g-recaptcha") ||
        html.includes("Checking your browser before accessing www.kaggle.com")
    ) {
        return {
            success: false,
            code: "PLATFORM_UNAVAILABLE",
            statusCode: 503,
            message: "Kaggle is temporarily unavailable due to anti-bot verification. Please try again shortly.",
        };
    }

    // Extract Display Name from Open Graph or Title
    let displayName = clean;
    const ogTitleMatch =
        html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i) ||
        html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:title["']/i);
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    const hasJsonLd = html.includes("application/ld+json");

    const rawTitle = ogTitleMatch ? ogTitleMatch[1] : (titleMatch ? titleMatch[1] : "");
    if (rawTitle) {
        const cleanedTitle = rawTitle
            .replace(/\s*[|\-]\s*Kaggle\s*$/i, "")
            .trim();
        if (cleanedTitle && !cleanedTitle.toLowerCase().includes("page not found")) {
            const parts = cleanedTitle.split(/\s*\|\s*/);
            displayName = parts[0]?.trim() || clean;
        }
    }

    // If no Open Graph, Kaggle title signature, or JSON-LD structure exists, structure is unrecognized
    const hasKaggleSignature = (rawTitle?.toLowerCase().includes("kaggle")) || (ogTitleMatch !== null) || hasJsonLd;
    if (!hasKaggleSignature) {
        return {
            success: false,
            code: "PARSE_ERROR",
            statusCode: 502,
            message: "Could not parse Kaggle profile structure. Please verify the profile is public.",
        };
    }

    // Extract Avatar
    let avatar = getFallbackAvatar(clean);
    const ogImageMatch =
        html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i) ||
        html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:image["']/i);
    if (ogImageMatch && ogImageMatch[1]) {
        const candidateAvatar = ogImageMatch[1].trim();
        if (
            candidateAvatar.startsWith("http") &&
            !candidateAvatar.includes("kaggle-logo") &&
            !candidateAvatar.includes("default-avatar-placeholder")
        ) {
            avatar = candidateAvatar;
        }
    }

    // Extract Bio / Description
    const ogDescMatch =
        html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i) ||
        html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:description["']/i);
    const bio = ogDescMatch && ogDescMatch[1] ? ogDescMatch[1].trim() : "";

    // Extract Tier and Stats
    const stats: Array<{ label: string; value: string }> = [
        { label: "portal", value: "Kaggle" },
        { label: "category", value: "Data Science & ML" },
    ];

    const KAGGLE_TIERS = ["Grandmaster", "Master", "Expert", "Contributor", "Novice"];
    let detectedTier: string | null = null;

    if (rawTitle) {
        for (const tier of KAGGLE_TIERS) {
            if (new RegExp(`\\b${tier}\\b`, "i").test(rawTitle)) {
                detectedTier = tier;
                break;
            }
        }
    }

    if (!detectedTier && bio) {
        for (const tier of KAGGLE_TIERS) {
            if (new RegExp(`\\b${tier}\\b`, "i").test(bio)) {
                detectedTier = tier;
                break;
            }
        }
    }

    try {
        const jsonLdRegex = /<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi;
        let jsonLdMatch;
        while ((jsonLdMatch = jsonLdRegex.exec(html)) !== null) {
            const parsed = JSON.parse(jsonLdMatch[1] || "{}");
            if (parsed["@type"] === "Person" || parsed.name) {
                if (parsed.name) {
                    displayName = parsed.name;
                }
                if (parsed.image && !avatar.startsWith("https://storage.googleapis.com")) {
                    avatar = typeof parsed.image === "string" ? parsed.image : (parsed.image.url || avatar);
                }
            }
        }
    } catch {
        // Non-fatal JSON parse error
    }

    if (!detectedTier) {
        const stateTierMatch = html.match(/["']tier["']\s*:\s*["']([^"']+)["']/i) ||
            html.match(/["']performanceTier["']\s*:\s*["']([^"']+)["']/i);
        if (stateTierMatch && stateTierMatch[1]) {
            const tierVal = stateTierMatch[1].trim();
            for (const tier of KAGGLE_TIERS) {
                if (tier.toLowerCase() === tierVal.toLowerCase()) {
                    detectedTier = tier;
                    break;
                }
            }
        }
    }

    if (detectedTier) {
        stats.push({ label: "tier", value: detectedTier });
    }

    const followersMatch = html.match(/["']followers["']\s*:\s*(\d+)/i) ||
        html.match(/(\d+)\s+followers/i);
    if (followersMatch && followersMatch[1]) {
        const count = parseInt(followersMatch[1], 10);
        if (!isNaN(count) && count > 0) {
            stats.push({ label: "followers", value: `${count} followers` });
        }
    }

    const goldMatch = html.match(/["']goldMedals["']\s*:\s*(\d+)/i);
    const silverMatch = html.match(/["']silverMedals["']\s*:\s*(\d+)/i);
    const bronzeMatch = html.match(/["']bronzeMedals["']\s*:\s*(\d+)/i);
    if (goldMatch && goldMatch[1]) stats.push({ label: "goldMedals", value: goldMatch[1] });
    if (silverMatch && silverMatch[1]) stats.push({ label: "silverMedals", value: silverMatch[1] });
    if (bronzeMatch && bronzeMatch[1]) stats.push({ label: "bronzeMedals", value: bronzeMatch[1] });

    return {
        success: true,
        data: {
            success: true,
            portal: "kaggle",
            username: clean,
            name: displayName || clean,
            avatar,
            stats,
            profileUrl: `https://www.kaggle.com/${clean}`,
            verified: false,
        },
    };
}

export async function fetchKaggle(username: string): Promise<PortalProfileData | null> {
    const res = await fetchKaggleDetailed(username);
    return res.success ? res.data : null;
}

const portalProfileFetchers = {
    leetcode: fetchLeetCode,
    codeforces: fetchCodeforces,
    github: fetchGitHub,
    codechef: fetchCodeChef,
    geeksforgeeks: fetchGeeksforGeeks,
    hackerrank: fetchHackerRank,
    atcoder: fetchAtCoder,
    cses: fetchCSES,
    hackerearth: fetchHackerEarth,
    interviewbit: fetchInterviewBit,
    topcoder: fetchTopCoder,
    code360: fetchCode360,
    spoj: fetchSPOJ,
    medium: fetchMedium,
    substack: fetchSubstack,
};

export function getProfileFetchProviders(): string[] {
    return [...Object.keys(portalProfileFetchers), "kaggle"];
}

export async function verifyAndFetchPortalDetailed(
    portal: string,
    username: string,
    options?: { forceFresh?: boolean; maxAgeSeconds?: number }
): Promise<PortalFetchDetailResult> {
    const cleanPortal = String(portal || "").toLowerCase().trim();
    const cleanUsername = String(username || "").trim();
    if (!cleanPortal || !cleanUsername) {
        return {
            success: false,
            code: "ACCOUNT_NOT_FOUND",
            statusCode: 400,
            message: "Both portal and username parameters are required",
        };
    }

    const cacheKey = `portal:profile:${cleanPortal}:${cleanUsername.toLowerCase()}`;
    const forceFresh = options?.forceFresh ?? false;
    const maxAge = options?.maxAgeSeconds ?? 3600 * 2; // 2 hours default cache

    if (!forceFresh && redis && redis.status === "ready") {
        try {
            const cached = await redis.get(cacheKey);
            if (cached) {
                const parsed = JSON.parse(cached) as PortalProfileData;
                if (parsed && parsed.success) {
                    return { success: true, data: parsed };
                }
            }
        } catch {
            // non-fatal fallback to live fetch
        }
    }

    let detailedResult: PortalFetchDetailResult;

    if (cleanPortal === "kaggle") {
        detailedResult = await fetchKaggleDetailed(cleanUsername);
    } else if (cleanPortal === "interviewbit") {
        detailedResult = await fetchInterviewBitDetailed(cleanUsername);
    } else {
        const providerKey = cleanPortal === "codingninjas" ? "code360" : cleanPortal;
        if (!Object.hasOwn(portalProfileFetchers, providerKey)) {
            return {
                success: false,
                code: "ACCOUNT_NOT_FOUND",
                statusCode: 404,
                message: `Platform '${cleanPortal}' is unsupported`,
            };
        }
        const fetchProfile = portalProfileFetchers[providerKey as keyof typeof portalProfileFetchers];
        const result = await fetchProfile(cleanUsername);

        if (result && result.success) {
            detailedResult = { success: true, data: result };
        } else {
            detailedResult = {
                success: false,
                code: "ACCOUNT_NOT_FOUND",
                statusCode: 404,
                message: `Account not found on ${cleanPortal}. Please check your username or profile link.`,
            };
        }
    }

    // Only cache successful profiles. Transient errors/failures are NEVER cached!
    if (detailedResult.success && redis && redis.status === "ready") {
        try {
            await redis.set(cacheKey, JSON.stringify(detailedResult.data), "EX", maxAge);
        } catch {
            // non-fatal
        }
    }

    return detailedResult;
}

export async function verifyAndFetchPortal(
    portal: string,
    username: string,
    options?: { forceFresh?: boolean; maxAgeSeconds?: number }
): Promise<PortalProfileData | null> {
    const detailed = await verifyAndFetchPortalDetailed(portal, username, options);
    return detailed.success ? detailed.data : null;
}

portalsRouter.get("/fetch", async (req: Request, res: Response) => {
    try {
        const portal = String(req.query.portal || "").trim().toLowerCase();
        const username = String(req.query.username || "").trim();

        if (!portal || !username) {
            return res.status(400).json({
                success: false,
                code: "ACCOUNT_NOT_FOUND",
                message: "Both portal and username parameters are required",
            });
        }

        const fetchResult = await verifyAndFetchPortalDetailed(portal, username);

        if (!fetchResult.success) {
            return res.status(fetchResult.statusCode).json({
                success: false,
                code: fetchResult.code,
                message: fetchResult.message,
            });
        }

        return res.status(200).json(fetchResult.data);
    } catch (err: any) {
        console.error("Portal fetch error:", err);
        return res.status(500).json({
            success: false,
            code: "PLATFORM_UNAVAILABLE",
            message: "Failed to fetch profile details",
        });
    }
});

/**
 * Unified Coding Submissions endpoint:
 * Collects and merges submissions from the last 1 year across all connected coding platforms for a user,
 * EXCLUDING GitHub as specified.
 */
const activeSubmissionsRefreshes = new Set<string>();

export async function calculateUnifiedSubmissions(
    username: string,
    clientPortals?: Record<string, string>
) {
    // Query Postgres for user's connected platforms excluding github using case-insensitive matching
    // Load saved connected accounts and include snapshot so historical submission calendars are never lost if external APIs time out

    const result = await query(
        `SELECT portal, portal_username, verified, display_name, stats, snapshot
         FROM user_links
         WHERE (
            LOWER(username) = LOWER($1)
            OR LOWER(username) = (SELECT LOWER(email) FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1)
            OR user_id = (SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1) LIMIT 1)
         )
           AND LOWER(portal) != 'github'
         ORDER BY portal ASC;`,
        [username]
    );

    const rows = result.rows || [];
    let effectiveRows: any[] = [];

    if (clientPortals && Object.keys(clientPortals).length > 0) {
        // Neutralize clientPortals injection: ONLY match platforms saved in the database
        const clientKeys = new Set(
            Object.keys(clientPortals)
                .map((p) => p.toLowerCase().trim())
                .filter((p) => p !== "github" && !p.startsWith("_") && p !== "theme")
        );

        for (const dbRow of rows) {
            const portalKey = (dbRow.portal || "").toLowerCase().trim();
            if (clientKeys.has(portalKey)) {
                effectiveRows.push(dbRow);
            }
        }
        if (effectiveRows.length === 0) {
            effectiveRows = rows;
        }
    } else {
        effectiveRows = rows;
    }

    const CODING_PRACTICE_PLATFORMS = new Set([
        "leetcode",
        "codeforces",
        "codechef",
        "geeksforgeeks",
        "hackerrank",
        "atcoder",
        "spoj",
        "cses",
        "code360",
        "codingninjas",
    ]);

    // Strictly filter out GitHub and any non-coding platforms
    effectiveRows = effectiveRows.filter((r: any) => {
        const p = (r.portal || "").toLowerCase().trim();
        return CODING_PRACTICE_PLATFORMS.has(p);
    });

    const platformBreakdown: Record<string, {
        name: string;
        portal: string;
        username: string;
        solved: number;
        submissions: number;
        activeDays: number;
    }> = {};

    // 365-day merged calendar: dateStr ("YYYY-MM-DD") -> { count: number, platforms: string[], platformCounts: Record<string, number> }
    const dailyMerged: Record<string, { count: number; platforms: string[]; platformCounts: Record<string, number> }> = {};
    const collectedRecentSolves: RecentProblemRecord[] = [];

    // Process all platforms in parallel with 7.5s timeout guard per platform
    await Promise.allSettled(
        effectiveRows.map(async (row: any) => {
            const portal = (row.portal || "").toLowerCase().trim();
            const portalUsername = (row.portal_username || "").trim();
            if (!portal || !portalUsername) return;

            let profileData: any = null;
            try {
                // Quick fetch with 7.5s timeout per platform to give LeetCode and other platforms ample time
                profileData = await Promise.race([
                    verifyAndFetchPortal(portal, portalUsername),
                    new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 7500)),
                ]);
            } catch {
                profileData = null;
            }

            // CRITICAL RESILIENCE: If live fetch failed, timed out, or returned no submission calendar,
            // fall back to the PostgreSQL row.snapshot so submission history is NEVER lost!
            const dbSnapshot = (row.snapshot && typeof row.snapshot === "object" && Object.keys(row.snapshot).length > 0)
                ? row.snapshot
                : null;

            if (dbSnapshot) {
                if (!profileData) {
                    profileData = dbSnapshot;
                } else {
                    const liveCal = profileData.submissionCalendar;
                    const hasLiveCal = liveCal && typeof liveCal === "object" && Object.keys(liveCal).length > 0;
                    const dbCal = dbSnapshot.submissionCalendar;
                    const hasDbCal = dbCal && typeof dbCal === "object" && Object.keys(dbCal).length > 0;

                    if (!hasLiveCal && hasDbCal) {
                        profileData.submissionCalendar = dbCal;
                    } else if (hasLiveCal && hasDbCal) {
                        // Merge historical calendar with live calendar so older years are permanently retained
                        profileData.submissionCalendar = {
                            ...dbCal,
                            ...liveCal,
                        };
                    }

                    // Preserve recent submissions if live fetch returned empty
                    if ((!profileData.recentSubmissions || profileData.recentSubmissions.length === 0) && Array.isArray(dbSnapshot.recentSubmissions)) {
                        profileData.recentSubmissions = dbSnapshot.recentSubmissions;
                    }
                }
            }

            // Persist updated live snapshot to DB asynchronously so Postgres always holds the latest rich profile
            if (profileData && profileData.success && profileData !== dbSnapshot && profileData.submissionCalendar) {
                query(
                    `UPDATE user_links
                     SET snapshot = $1::jsonb,
                         stats = COALESCE($2::jsonb, stats),
                         last_sync_status = 'valid',
                         last_sync_at = CURRENT_TIMESTAMP,
                         updated_at = CURRENT_TIMESTAMP
                     WHERE (LOWER(username) = LOWER($3) OR user_id = (SELECT id FROM users WHERE LOWER(username) = LOWER($3) LIMIT 1))
                       AND LOWER(portal) = LOWER($4);`,
                    [
                        JSON.stringify(profileData),
                        JSON.stringify(profileData.stats || row.stats || []),
                        username,
                        portal,
                    ]
                ).catch(() => null);
            }

            let subCount = profileData?.totalSubmissions || 0;
            let solvedCount = 0;
            let activeDaysCount = profileData?.activeDays || 0;

            // Extract solved and submissions from live stats or fallback to row.stats stored in database
            const statsToScan = (profileData?.stats && profileData.stats.length > 0) ? profileData.stats : (row.stats || []);
            for (const s of statsToScan) {
                const l = (s.label || "").toLowerCase();
                const v = (s.value || "").toLowerCase();
                if (l === "solved" || v.includes("solved")) {
                    const m = (s.value || "").match(/([\d,]+)/);
                    if (m && m[1]) solvedCount = parseInt(m[1].replace(/,/g, ""), 10) || solvedCount;
                }
                if (l.includes("submission") || v.includes("submission")) {
                    const m = (s.value || "").match(/([\d,]+)/);
                    if (m && m[1]) subCount = parseInt(m[1].replace(/,/g, ""), 10) || subCount;
                }
                if (l.includes("active") || v.includes("active day")) {
                    const m = (s.value || "").match(/([\d,]+)/);
                    if (m && m[1]) activeDaysCount = parseInt(m[1].replace(/,/g, ""), 10) || activeDaysCount;
                }
            }
            if (solvedCount === 0 && profileData?.difficulty?.total) {
                solvedCount = profileData.difficulty.total;
            }
            if (solvedCount === 0 && profileData?.totalSolved) {
                solvedCount = profileData.totalSolved;
            }
            if (subCount === 0) {
                subCount = solvedCount;
            }
            if (activeDaysCount === 0 && profileData?.activeDays) {
                activeDaysCount = profileData.activeDays;
            }

            // Collect any recent verified solves from this platform
            if (profileData?.recentSubmissions && Array.isArray(profileData.recentSubmissions)) {
                for (const item of profileData.recentSubmissions) {
                    collectedRecentSolves.push({
                        ...item,
                        portal,
                        platformName: row.display_name || portal,
                    });
                }
            }

            // If calendar is available, merge daily
            if (profileData?.submissionCalendar && typeof profileData.submissionCalendar === "object") {
                for (const [key, val] of Object.entries(profileData.submissionCalendar)) {
                    const count = typeof val === "number" ? val : parseInt(String(val), 10) || 0;
                    if (count <= 0) continue;

                    let dateStr = key;
                    if (/^\d{9,14}$/.test(key)) {
                        const num = parseInt(key, 10);
                        const ms = key.length <= 11 ? num * 1000 : num;
                        const d = new Date(ms);
                        if (!isNaN(d.getTime())) {
                            const y = d.getUTCFullYear();
                            const m = String(d.getUTCMonth() + 1).padStart(2, "0");
                            const day = String(d.getUTCDate()).padStart(2, "0");
                            dateStr = `${y}-${m}-${day}`;
                        }
                    } else if (key.includes("/") || key.includes(".")) {
                        const d = new Date(key);
                        if (!isNaN(d.getTime())) {
                            const y = d.getUTCFullYear();
                            const m = String(d.getUTCMonth() + 1).padStart(2, "0");
                            const day = String(d.getUTCDate()).padStart(2, "0");
                            dateStr = `${y}-${m}-${day}`;
                        }
                    } else if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(key)) {
                        const parts = key.split("-");
                        dateStr = `${parts[0]}-${(parts[1] || "1").padStart(2, "0")}-${(parts[2] || "1").padStart(2, "0")}`;
                    }

                    const portalKey = portal.toLowerCase();
                    if (!dailyMerged[dateStr]) {
                        dailyMerged[dateStr] = { count: 0, platforms: [], platformCounts: {} };
                    }
                    const entry = dailyMerged[dateStr];
                    if (entry) {
                        entry.count += count;
                        if (!entry.platforms.includes(portalKey)) {
                            entry.platforms.push(portalKey);
                        }
                        entry.platformCounts[portalKey] = (entry.platformCounts[portalKey] || 0) + count;
                    }
                }
            }

            const effectiveCount = Math.max(subCount, solvedCount);

            // Only register platform if question/submission count can actually be extracted (count > 0)
            if (effectiveCount > 0) {
                platformBreakdown[portal] = {
                    name: profileData?.name || row.display_name || portal,
                    portal,
                    username: portalUsername,
                    solved: solvedCount,
                    submissions: effectiveCount,
                    activeDays: activeDaysCount || (profileData?.submissionCalendar ? Object.keys(profileData.submissionCalendar).length : 0),
                };
            }
        })
    );

    // Safeguard Guard: Check if any connected platform has submissions reported in platformBreakdown,
    // but 0 entries in dailyMerged. If so, attempt to restore its calendar from dbSnapshot!
    for (const [pName, pStat] of Object.entries(platformBreakdown)) {
        if (pName === "github") continue;
        const pSubmissions = Math.max(pStat.submissions || 0, pStat.solved || 0);
        if (pSubmissions > 0) {
            const hasEntries = Object.values(dailyMerged).some(
                (d) => d.platforms.includes(pName) || (d.platformCounts && (d.platformCounts[pName] || 0) > 0)
            );
            if (!hasEntries) {
                const matchedRow = effectiveRows.find((r: any) => (r.portal || "").toLowerCase() === pName);
                const snapCal = matchedRow?.snapshot?.submissionCalendar;
                if (snapCal && typeof snapCal === "object") {
                    for (const [key, val] of Object.entries(snapCal)) {
                        const count = typeof val === "number" ? val : parseInt(String(val), 10) || 0;
                        if (count <= 0) continue;
                        let dateStr = key;
                        if (/^\d{9,14}$/.test(key)) {
                            const num = parseInt(key, 10);
                            const ms = key.length <= 11 ? num * 1000 : num;
                            const d = new Date(ms);
                            if (!isNaN(d.getTime())) {
                                const y = d.getUTCFullYear();
                                const m = String(d.getUTCMonth() + 1).padStart(2, "0");
                                const day = String(d.getUTCDate()).padStart(2, "0");
                                dateStr = `${y}-${m}-${day}`;
                            }
                        } else if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(key)) {
                            const parts = key.split("-");
                            dateStr = `${parts[0]}-${(parts[1] || "1").padStart(2, "0")}-${(parts[2] || "1").padStart(2, "0")}`;
                        }
                        if (!dailyMerged[dateStr]) {
                            dailyMerged[dateStr] = { count: 0, platforms: [], platformCounts: {} };
                        }
                        const entry = dailyMerged[dateStr];
                        if (entry) {
                            entry.count += count;
                            if (!entry.platforms.includes(pName)) entry.platforms.push(pName);
                            entry.platformCounts[pName] = (entry.platformCounts[pName] || 0) + count;
                        }
                    }
                }
            }
        }
    }

    // Reconcile dailyMerged with dates from verified recent solves
    for (const solve of collectedRecentSolves) {
        if (solve.timestamp) {
            const ms = solve.timestamp > 1e11 ? solve.timestamp : solve.timestamp * 1000;
            const dateStr = new Date(ms).toISOString().split("T")[0];
            const pKey = (solve.portal || "").toLowerCase();
            if (dateStr && pKey) {
                if (!dailyMerged[dateStr]) {
                    dailyMerged[dateStr] = { count: 0, platforms: [], platformCounts: {} };
                }
                const entry = dailyMerged[dateStr];
                if (entry) {
                    if (!entry.platforms.includes(pKey)) {
                        entry.platforms.push(pKey);
                    }
                    if (entry.count === 0) {
                        entry.count = 1;
                    }
                    entry.platformCounts[pKey] = (entry.platformCounts[pKey] || 0) + 1;
                }
            }
        }
    }

    // Deduplicate repeated accepted submissions for the same problem on the same platform
    const seenSolveKeys = new Set<string>();
    const deduplicatedRecentSolves: RecentProblemRecord[] = [];

    // Sort by timestamp descending first so latest solve is preserved
    collectedRecentSolves.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    for (const item of collectedRecentSolves) {
        const canonicalKey = `${item.portal}:${item.title.toLowerCase().trim()}`;
        if (!seenSolveKeys.has(canonicalKey)) {
            seenSolveKeys.add(canonicalKey);
            deduplicatedRecentSolves.push(item);
        }
    }

    // Calculate rolling 30-day and 90-day window metrics
    const now = new Date();
    const nowUtcMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const nowSeconds = Math.floor(now.getTime() / 1000);
    const seconds30d = 30 * 86400;
    const seconds90d = 90 * 86400;

    let activeDays30d = 0;
    let activeDays90d = 0;
    let calendarSolves30d = 0;
    let calendarSolves90d = 0;

    const platform30dSolves: Record<string, number> = {};
    const platform90dSolves: Record<string, number> = {};
    const platform30dDays: Record<string, Set<string>> = {};
    const platform90dDays: Record<string, Set<string>> = {};

    for (const portal of Object.keys(platformBreakdown)) {
        platform30dSolves[portal] = 0;
        platform90dSolves[portal] = 0;
        platform30dDays[portal] = new Set();
        platform90dDays[portal] = new Set();
    }

    for (const [dateStr, entry] of Object.entries(dailyMerged)) {
        if (!entry || entry.count <= 0) continue;
        const [y, m, d] = dateStr.split("-").map(Number);
        if (!y || !m || !d) continue;
        const cellDate = new Date(Date.UTC(y, m - 1, d));
        const diffDays = Math.floor((nowUtcMidnight.getTime() - cellDate.getTime()) / (1000 * 60 * 60 * 24));

        // Distinct calendar dates globally deduplicated (1 date = 1 active day regardless of platforms)
        if (diffDays >= 0 && diffDays < 30) {
            activeDays30d++;
            calendarSolves30d += entry.count;
            for (const p of entry.platforms) {
                if (platform30dDays[p]) platform30dDays[p].add(dateStr);
                const share = entry.platformCounts?.[p] || Math.max(1, Math.round(entry.count / entry.platforms.length));
                platform30dSolves[p] = (platform30dSolves[p] || 0) + share;
            }
        }
        if (diffDays >= 0 && diffDays < 90) {
            activeDays90d++;
            calendarSolves90d += entry.count;
            for (const p of entry.platforms) {
                if (platform90dDays[p]) platform90dDays[p].add(dateStr);
                const share = entry.platformCounts?.[p] || Math.max(1, Math.round(entry.count / entry.platforms.length));
                platform90dSolves[p] = (platform90dSolves[p] || 0) + share;
            }
        }
    }

    // Solved problems in 30d and 90d from deduplicated recent problem records
    const solves30dItems = deduplicatedRecentSolves.filter(
        (s) => nowSeconds - (s.timestamp || 0) >= 0 && nowSeconds - (s.timestamp || 0) <= seconds30d
    );
    const solves90dItems = deduplicatedRecentSolves.filter(
        (s) => nowSeconds - (s.timestamp || 0) >= 0 && nowSeconds - (s.timestamp || 0) <= seconds90d
    );

    const solved30d = Math.max(solves30dItems.length, calendarSolves30d);
    const solved90d = Math.max(solves90dItems.length, calendarSolves90d);

    // Platform contribution breakdowns for 30d and 90d
    const platformContributions30d: Record<string, {
        portal: string;
        name: string;
        solves: number;
        activeDays: number;
        percentage: number;
        status: "active" | "idle" | "unsupported";
    }> = {};

    const platformContributions90d: Record<string, {
        portal: string;
        name: string;
        solves: number;
        activeDays: number;
        percentage: number;
        status: "active" | "idle" | "unsupported";
    }> = {};

    for (const [portal, p] of Object.entries(platformBreakdown)) {
        const solves30 = platform30dSolves[portal] || 0;
        const days30 = platform30dDays[portal]?.size || 0;
        const solves90 = platform90dSolves[portal] || 0;
        const days90 = platform90dDays[portal]?.size || 0;

        const hasHistory = (p.submissions > 0 || p.solved > 0 || p.activeDays > 0);

        platformContributions30d[portal] = {
            portal,
            name: p.name || portal,
            solves: solves30,
            activeDays: days30,
            percentage: solved30d > 0 ? Math.round((solves30 / solved30d) * 100) : 0,
            status: !hasHistory ? "unsupported" : solves30 > 0 ? "active" : "idle",
        };

        platformContributions90d[portal] = {
            portal,
            name: p.name || portal,
            solves: solves90,
            activeDays: days90,
            percentage: solved90d > 0 ? Math.round((solves90 / solved90d) * 100) : 0,
            status: !hasHistory ? "unsupported" : solves90 > 0 ? "active" : "idle",
        };
    }

    // Platform coverage status
    const totalEligible = Object.keys(platformBreakdown).length;
    const reporting = Object.values(platformBreakdown).filter(
        (p) => p.submissions > 0 || p.solved > 0 || p.activeDays > 0
    ).length;
    const unavailable = Object.entries(platformBreakdown)
        .filter(([_, p]) => p.submissions === 0 && p.solved === 0 && p.activeDays === 0)
        .map(([portal]) => portal);

    let syncStatus: "synced" | "partial" | "empty" = "synced";
    if (reporting === 0 && totalEligible > 0) {
        syncStatus = "empty";
    } else if (reporting < totalEligible) {
        syncStatus = "partial";
    }

    // Calculate overall totals across all connected platforms
    let totalMergedSubmissions = Object.values(dailyMerged).reduce((acc, d) => acc + d.count, 0);
    const sumPlatformSubs = Object.values(platformBreakdown).reduce((acc, p) => acc + p.submissions, 0);
    totalMergedSubmissions = Math.max(totalMergedSubmissions, sumPlatformSubs);

    const sumPlatformSolved = Object.values(platformBreakdown).reduce((acc, p) => acc + (p.solved || 0), 0);
    const totalSolved = Math.max(sumPlatformSolved, 0);

    const sumPlatformActiveDays = Object.values(platformBreakdown).reduce((acc, p) => acc + (p.activeDays || 0), 0);
    const calendarActiveDays = Object.keys(dailyMerged).length;
    const activeDays = Math.max(calendarActiveDays, sumPlatformActiveDays);

    // Calculate multi-platform unified streak and longest all-time streak
    const activeDateStrings = new Set<string>();
    for (const [dStr, entry] of Object.entries(dailyMerged)) {
        if (entry && entry.count > 0) {
            activeDateStrings.add(dStr);
        }
    }

    const toYMD = (d: Date): string => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
    };

    const subDays = (base: Date, days: number): Date => {
        const res = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        res.setDate(res.getDate() - days);
        return res;
    };

    let anchor = new Date(now);
    const sortedDates = Array.from(activeDateStrings).sort();
    if (sortedDates.length > 0) {
        const latestStr = sortedDates[sortedDates.length - 1];
        const latestTime = new Date(`${latestStr}T12:00:00Z`).getTime();
        if (latestTime > anchor.getTime() || (anchor.getTime() - latestTime > 365 * 86400000)) {
            anchor = new Date(`${latestStr}T12:00:00Z`);
        }
    }

    const todayStr = toYMD(anchor);
    const yesterdayStr = toYMD(subDays(anchor, 1));
    const isActiveToday = activeDateStrings.has(todayStr);
    const hadYesterday = activeDateStrings.has(yesterdayStr);

    let dayStreak = 0;
    if (isActiveToday) {
        dayStreak = 1;
        let offset = 1;
        while (activeDateStrings.has(toYMD(subDays(anchor, offset)))) {
            dayStreak++;
            offset++;
        }
    } else if (hadYesterday) {
        dayStreak = 1;
        let offset = 2;
        while (activeDateStrings.has(toYMD(subDays(anchor, offset)))) {
            dayStreak++;
            offset++;
        }
    }

    // Longest streak across all platforms
    let maxStreak = 0;
    let running = 0;
    let prevDayNum: number | null = null;
    const epochDays = Array.from(activeDateStrings)
        .map((ds) => {
            const parts = ds.split("-").map(Number);
            const y = parts[0] ?? 0;
            const m = parts[1] ?? 1;
            const d = parts[2] ?? 1;
            return Math.round(Date.UTC(y, m - 1, d) / 86400000);
        })
        .sort((a, b) => a - b);

    for (const ed of epochDays) {
        if (prevDayNum === null || ed === prevDayNum + 1) {
            running = prevDayNum === null ? 1 : running + 1;
        } else if (ed > prevDayNum + 1) {
            running = 1;
        }
        prevDayNum = ed;
        if (running > maxStreak) maxStreak = running;
    }
    maxStreak = Math.max(maxStreak, dayStreak);

    return {
        success: true,
        username,
        totalSubmissions: totalMergedSubmissions,
        totalSolved,
        activeDays,
        dayStreak,
        maxStreak,
        platformBreakdown,
        dailyMerged,
        recentMetrics: {
            solved30d,
            solved90d,
            activeDays30d,
            activeDays90d,
        },
        platformContributions30d,
        platformContributions90d,
        recentlySolved: deduplicatedRecentSolves,
        coverage: {
            totalEligible,
            reporting,
            unavailable,
            syncStatus,
            lastSyncedAt: new Date().toISOString(),
        },
        connectedPlatformsCount: totalEligible,
        platformsExcluded: ["github"],
        timestamp: new Date().toISOString(),
    };
}

portalsRouter.get("/submissions/unified", async (req: Request, res: Response) => {
    try {
        const username = String(req.query.username || (req as any).user?.username || "").trim();
        if (!username) {
            return res.status(400).json({
                success: false,
                message: "Missing username parameter",
            });
        }

        const cleanUser = username.toLowerCase().trim();
        const cacheKey = `user:submissions:unified:connected-v2:${cleanUser}`;
        const cooldownKey = `user:submissions:cooldown:connected-v2:${cleanUser}`;
        const forceRefresh = req.query.refresh === "true" || req.query.force === "true";

        // Parse clientPortals if provided
        const clientPortals: Record<string, string> = {};
        if (req.query.portals && typeof req.query.portals === "string") {
            const rawPortals = req.query.portals.trim();
            if (rawPortals.startsWith("{")) {
                try {
                    const parsed = JSON.parse(rawPortals);
                    for (const [k, v] of Object.entries(parsed)) {
                        const lk = k.toLowerCase().trim();
                        const val = typeof v === "object" ? (v as any)?.username || (v as any)?.portal_username || "" : String(v || "");
                        if (lk && val.trim()) clientPortals[lk] = val.trim();
                    }
                } catch {
                    // ignore JSON parse error
                }
            } else {
                const pairs = rawPortals.split(",");
                for (const p of pairs) {
                    if (p.includes(":")) {
                        const [k, v] = p.split(":");
                        if (k && v) clientPortals[k.trim().toLowerCase()] = v.trim();
                    }
                }
            }
        }

        // Check 1-hour cooldown in Redis
        let cooldownTtl = 0;
        if (redis && redis.status === "ready") {
            try {
                cooldownTtl = await redis.ttl(cooldownKey);
                if (cooldownTtl < 0) cooldownTtl = 0;
            } catch {
                cooldownTtl = 0;
            }
        }

        // 1. If forceRefresh is requested but cooldown is active, return cached data without hitting external APIs
        if (forceRefresh && cooldownTtl > 0 && redis && redis.status === "ready") {
            try {
                const cached = await redis.get(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);
                    return res.status(200).json({
                        ...parsed,
                        isCooldownActive: true,
                        cooldownRemaining: cooldownTtl,
                        cooldownExpiresAt: Date.now() + cooldownTtl * 1000,
                        message: `Cooldown active. Platform data can be refetched in ${Math.ceil(cooldownTtl / 60)} minutes.`,
                    });
                }
            } catch {
                // fall through
            }
        }

        // 2. Normal non-force read: check Redis cache (1 hour TTL)
        if (!forceRefresh && redis && redis.status === "ready") {
            try {
                const cached = await redis.get(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);

                    // Check if clientPortals has mismatched platforms compared to cached response
                    let cacheMismatched = false;
                    const clientPortalKeys = Object.keys(clientPortals).filter((k) => k !== "github");
                    const cachedKeys = Object.keys(parsed.platformBreakdown || {}).filter((k) => k !== "github");

                    if (clientPortalKeys.length > 0) {
                        const hasMissing = clientPortalKeys.some((k) => !cachedKeys.includes(k) || (parsed.platformBreakdown?.[k]?.username?.toLowerCase() !== clientPortals[k]?.toLowerCase()));
                        const hasExtra = cachedKeys.some((k) => !clientPortalKeys.includes(k));
                        if (hasMissing || hasExtra) {
                            cacheMismatched = true;
                        }
                    } else {
                        // Fallback to checking Postgres user_links to detect when user added/removed portals in DB
                        try {
                            const dbLinks = await query(
                                `SELECT portal, portal_username FROM user_links
                                 WHERE (LOWER(username) = LOWER($1) OR LOWER(username) = (SELECT LOWER(email) FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1))
                                   AND LOWER(portal) != 'github';`,
                                [cleanUser]
                            );
                            const dbKeys = (dbLinks?.rows || []).map((r: any) => (r.portal || "").toLowerCase().trim()).filter(Boolean);
                            const hasMissing = dbKeys.some((k: string) => !cachedKeys.includes(k));
                            const hasExtra = cachedKeys.some((k: string) => !dbKeys.includes(k));
                            if (hasMissing || hasExtra) {
                                cacheMismatched = true;
                            }
                        } catch {
                            // non-blocking
                        }
                    }

                    if (!cacheMismatched) {
                        return res.status(200).json({
                            success: true,
                            ...parsed,
                            isCooldownActive: cooldownTtl > 0,
                            cooldownRemaining: Math.max(0, cooldownTtl),
                            cooldownExpiresAt: cooldownTtl > 0 ? Date.now() + cooldownTtl * 1000 : undefined,
                        });
                    }
                }
            } catch {
                // Non-fatal, fallback to calculating
            }
        }

        // 3. Cache miss, platform set changed, or valid forceRefresh:
        const responseData = await calculateUnifiedSubmissions(
            username,
            Object.keys(clientPortals).length > 0 ? clientPortals : undefined
        );

        // Empty/unavailable calendars get a short retry window, not a one-hour lockout.
        const refreshTtl = Object.keys(responseData.dailyMerged || {}).length > 0 ? 3600 : 60;
        let activeCooldownRemaining = 0;
        if (redis && redis.status === "ready") {
            try {
                await redis.set(cacheKey, JSON.stringify(responseData), "EX", refreshTtl);
                if (forceRefresh) {
                    await redis.set(cooldownKey, "1", "EX", refreshTtl);
                    activeCooldownRemaining = refreshTtl;
                } else if (cooldownTtl > 0) {
                    activeCooldownRemaining = cooldownTtl;
                }
            } catch {
                // Non-fatal
            }
        }

        return res.status(200).json({
            ...responseData,
            isCooldownActive: activeCooldownRemaining > 0,
            cooldownRemaining: activeCooldownRemaining,
            cooldownExpiresAt: activeCooldownRemaining > 0 ? Date.now() + activeCooldownRemaining * 1000 : undefined,
            message: forceRefresh ? "Platform submissions synchronized successfully." : undefined,
        });
    } catch (err: any) {
        console.error("Unified submissions endpoint error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to generate unified submissions",
        });
    }
});

export interface MonthlyContributionStat {
    monthKey: string; // "YYYY-MM"
    label: string; // "Nov", "Dec", ..., "Sept", "Oct"
    year: number;
    count: number;
    isMax: boolean;
}

export interface DayOfWeekContributionStat {
    dayKey: string;
    label: string; // "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"
    dayIndex: number; // 0..6
    count: number;
    isMax: boolean;
}

export interface DevelopmentChartsData {
    monthlyContributions: MonthlyContributionStat[];
    dayOfWeekContributions: DayOfWeekContributionStat[];
    busiestDay: string;
    maxMonth: string;
}

/**
 * Computes last 12 months & 7 days-of-week contribution distribution dynamically.
 */
export function computeDevelopmentCharts(
    dailyMap: Record<string, { count: number; platforms?: string[] } | number>,
    _fallbackTotal: number = 0
): DevelopmentChartsData {
    const today = new Date();

    // 1. Build last 12 months in chronological order ending with current month
    const months: MonthlyContributionStat[] = [];
    for (let i = 11; i >= 0; i--) {
        const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
        const year = d.getUTCFullYear();
        const monthNum = d.getUTCMonth() + 1;
        const monthKey = `${year}-${String(monthNum).padStart(2, "0")}`;
        const shortName = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
        const label = shortName === "Sep" ? "Sept" : shortName;
        months.push({
            monthKey,
            label,
            year,
            count: 0,
            isMax: false,
        });
    }

    // 2. Build 7 days of the week: Mon -> Sun
    const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const dayStats: DayOfWeekContributionStat[] = DAY_LABELS.map((label, idx) => ({
        dayKey: label,
        label,
        dayIndex: idx,
        count: 0,
        isMax: false,
    }));

    // 3. Populate from dailyMap
    for (const [dateStr, rawVal] of Object.entries(dailyMap || {})) {
        const count = typeof rawVal === "number" ? rawVal : rawVal?.count || 0;
        if (count <= 0) continue;

        // Monthly bucket
        const ym = dateStr.slice(0, 7);
        const mTarget = months.find((m) => m.monthKey === ym);
        if (mTarget) {
            mTarget.count += count;
        }

        // Day of week bucket
        const [y, m, d] = dateStr.split("-").map((v) => parseInt(v, 10));
        if (y && m && d) {
            const dt = new Date(Date.UTC(y, m - 1, d));
            const jsDay = dt.getUTCDay(); // 0 is Sun, 1 is Mon, ... 6 is Sat
            const monIdx = jsDay === 0 ? 6 : jsDay - 1; // Mon = 0 ... Sun = 6
            if (dayStats[monIdx]) {
                dayStats[monIdx].count += count;
            }
        }
    }

    // Find max month
    let maxMonthVal = 0;
    let maxMonthName = "—";
    for (const m of months) {
        if (m.count > maxMonthVal) {
            maxMonthVal = m.count;
            maxMonthName = m.label;
        }
    }
    if (maxMonthVal > 0) {
        for (const m of months) {
            if (m.count === maxMonthVal) {
                m.isMax = true;
            }
        }
    }

    // Find busiest day
    let maxDayVal = 0;
    let busiestDayName = "—";
    for (const d of dayStats) {
        if (d.count > maxDayVal) {
            maxDayVal = d.count;
            busiestDayName = d.label;
        }
    }
    if (maxDayVal > 0) {
        for (const d of dayStats) {
            if (d.count === maxDayVal) {
                d.isMax = true;
            }
        }
    }

    return {
        monthlyContributions: months,
        dayOfWeekContributions: dayStats,
        busiestDay: busiestDayName,
        maxMonth: maxMonthName,
    };
}

/**
 * Unified Development Contributions endpoint (GitHub & code versioning platforms):
 * - Live parses full 365-day contributions calendar directly from GitHub
 * - Caches in Redis under user:development:unified:connected-v3:<username>
 * - Background revalidates without blocking the UI
 */
const activeDevelopmentRefreshes = new Set<string>();

export async function calculateUnifiedDevelopmentContributions(
    username: string,
    clientPortals?: Record<string, string>
) {
    let ghHandle = "";
    let displayName = "GitHub";

    // If clientPortals was explicitly supplied, prioritize client-linked github handle
    if (clientPortals && typeof clientPortals === "object") {
        ghHandle = (clientPortals.github || "").trim();
    }

    if (!ghHandle && clientPortals === undefined) {
        try {
            const result = await query(
                `SELECT portal, portal_username, verified, display_name, stats
                 FROM user_links
                 WHERE (
                    LOWER(username) = LOWER($1)
                    OR LOWER(username) = (SELECT LOWER(email) FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1)
                    OR user_id = (SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1) LIMIT 1)
                 )
                   AND LOWER(portal) = 'github'
                 LIMIT 1;`,
                [username]
            );
            if (result && result.rows.length > 0) {
                ghHandle = result.rows[0].portal_username || "";
                displayName = result.rows[0].display_name || "GitHub";
            }
        } catch {
            // non-blocking
        }
    }

    ghHandle = ghHandle.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\/.*$/, "").trim();
    let profileData: any = null;
    if (ghHandle) {
        try {
            profileData = await fetchGitHub(ghHandle);
        } catch {
            profileData = null;
        }
    }

    if (!ghHandle || !profileData || !Object.keys(profileData.submissionCalendar || {}).length) throw new Error("GitHub contribution calendar unavailable");
    const dailyMerged: Record<string, { count: number; platforms: string[] }> = {};
    let totalContributions = profileData?.totalSubmissions || 0;
    let activeDays = profileData?.activeDays || 0;

    if (profileData?.submissionCalendar && typeof profileData.submissionCalendar === "object") {
        for (const [dateStr, val] of Object.entries(profileData.submissionCalendar)) {
            const count = typeof val === "number" ? val : parseInt(String(val), 10) || 0;
            if (count <= 0) continue;
            dailyMerged[dateStr] = {
                count,
                platforms: ["github"],
            };
        }
        if (totalContributions === 0) {
            totalContributions = Object.values(profileData.submissionCalendar).reduce(
                (sum: number, c: any) => sum + (typeof c === "number" ? c : 0),
                0
            );
        }
        activeDays = Object.keys(dailyMerged).length;
    }

    if (totalContributions > 0 && activeDays === 0) throw new Error("GitHub calendar data incomplete");
    // Streak calculation backwards from today
    let dayStreak = 0;
    const today = new Date();
    for (let i = 0; i < 365; i++) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        const dateStr = d.toISOString().split("T")[0] || "";
        if (dailyMerged[dateStr] && dailyMerged[dateStr].count > 0) {
            dayStreak++;
        } else if (i > 0) {
            break;
        }
    }

    const platformBreakdown: Record<string, any> = {};
    if (ghHandle && profileData) {
        platformBreakdown.github = {
            name: profileData?.name || displayName || "GitHub",
            portal: "github",
            username: ghHandle,
            solved: totalContributions,
            submissions: totalContributions,
            contributions: totalContributions,
            activeDays,
            avatar: profileData?.avatar || null,
            profileUrl: profileData?.profileUrl || `https://github.com/${ghHandle}`,
        };
    }

    const charts = computeDevelopmentCharts(dailyMerged, totalContributions);

    return {
        success: true,
        username,
        totalContributions,
        totalSubmissions: totalContributions,
        activeDays,
        dayStreak,
        platformBreakdown,
        dailyMerged,
        charts,
        connectedPlatformsCount: 1,
        platforms: ["github"],
        timestamp: new Date().toISOString(),
    };
}

portalsRouter.get("/development/unified", async (req: Request, res: Response) => {
    try {
        const username = String(req.query.username || (req as any).user?.username || "").trim();
        if (!username) {
            return res.status(400).json({
                success: false,
                message: "Missing username parameter",
            });
        }

        let clientPortals: Record<string, string> | undefined = undefined;
        if (req.query.portals) {
            try {
                clientPortals = JSON.parse(String(req.query.portals));
            } catch {
                clientPortals = {};
                const parts = String(req.query.portals).split(",");
                for (const p of parts) {
                    const [k, v] = p.split(":");
                    if (k && v) clientPortals[k.trim().toLowerCase()] = v.trim();
                }
            }
        }

        const cleanUser = username.toLowerCase().trim();
        const cacheKey = `user:development:unified:connected-v3:${cleanUser}`;
        const forceRefresh = req.query.refresh === "true" || req.query.force === "true";

        // Check Redis cache first for sub-millisecond response
        if (!forceRefresh && redis && redis.status === "ready") {
            try {
                const cached = await redis.get(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);

                    // Check if client github changed
                    let isMismatched = false;
                    if (clientPortals && clientPortals.github !== undefined) {
                        const clientGh = (clientPortals.github || "").toLowerCase().trim();
                        const cachedGh = (parsed.platformBreakdown?.github?.username || "").toLowerCase().trim();
                        if (clientGh !== cachedGh) {
                            isMismatched = true;
                        }
                    }

                    if (!isMismatched && parsed.charts) {
                        res.status(200).json(parsed);

                        // Background revalidation
                        const cacheAge = parsed.timestamp ? Date.now() - new Date(parsed.timestamp).getTime() : Infinity;
                        if (cacheAge > 3 * 60 * 1000 && !activeDevelopmentRefreshes.has(cleanUser)) {
                            activeDevelopmentRefreshes.add(cleanUser);
                            calculateUnifiedDevelopmentContributions(username, clientPortals)
                                .then(async (fresh) => {
                                    if (
                                        fresh.totalContributions !== parsed.totalContributions ||
                                        fresh.activeDays !== parsed.activeDays ||
                                        fresh.dayStreak !== parsed.dayStreak
                                    ) {
                                        if (redis && redis.status === "ready") {
                                            await redis.set(cacheKey, JSON.stringify(fresh), "EX", 1800);
                                        }
                                    }
                                })
                                .catch((err) => {
                                    console.error("Background development contributions re-verification error:", err);
                                })
                                .finally(() => {
                                    activeDevelopmentRefreshes.delete(cleanUser);
                                });
                        }
                        return;
                    }
                }
            } catch {
                // Non-fatal, fallback to calculating
            }
        }

        const responseData = await calculateUnifiedDevelopmentContributions(username, clientPortals);

        if (redis && redis.status === "ready") {
            try {
                await redis.set(cacheKey, JSON.stringify(responseData), "EX", 1800);
            } catch {
                // Non-fatal
            }
        }

        return res.status(200).json(responseData);
    } catch (err: any) {
        console.error("Unified development contributions endpoint error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to generate unified development contributions",
        });
    }
});

/**
 * Unified Contest Performance endpoint:
 * Consolidates contest ratings, chronological history points, and official rank tiers
 * across all connected eligible contest platforms (Codeforces, LeetCode, CodeChef, AtCoder).
 */
const activeContestsRefreshes = new Set<string>();

portalsRouter.get("/contests", async (req: Request, res: Response) => {
    try {
        const username = String(req.query.username || (req as any).user?.username || "").trim();
        if (!username) {
            return res.status(400).json({
                success: false,
                message: "Missing username parameter",
            });
        }

        let clientPortals: Record<string, string> | undefined = undefined;
        if (req.query.portals) {
            try {
                clientPortals = JSON.parse(String(req.query.portals));
            } catch {
                clientPortals = {};
                const parts = String(req.query.portals).split(",");
                for (const p of parts) {
                    const [k, v] = p.split(":");
                    if (k && v) clientPortals[k.trim().toLowerCase()] = v.trim();
                }
            }
        }

        const cleanUser = username.toLowerCase().trim();
        const cacheKey = `user:contests:unified:connected-v2:${cleanUser}`;
        const forceRefresh = req.query.refresh === "true" || req.query.force === "true";

        // Check Redis cache first for sub-millisecond response
        if (!forceRefresh && redis && redis.status === "ready") {
            try {
                const cached = await redis.get(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);

                    // Check if clientPortals has mismatched platforms compared to cached response
                    let cacheMismatched = false;
                    const cachedPlatforms = (parsed.platforms || []).filter((p: any) => p.connected && p.portalUsername);
                    const cachedKeys = cachedPlatforms.map((p: any) => p.portal.toLowerCase());

                    if (clientPortals && Object.keys(clientPortals).length > 0) {
                        const clientPortalKeys = Object.keys(clientPortals).filter((k) => k !== "github" && !k.startsWith("_") && k !== "theme");
                        const hasMissing = clientPortalKeys.some((k) => !cachedKeys.includes(k) || (cachedPlatforms.find((p: any) => p.portal.toLowerCase() === k)?.portalUsername?.toLowerCase() !== clientPortals[k]?.toLowerCase()));
                        const hasExtra = cachedKeys.some((k: string) => !clientPortalKeys.includes(k));
                        if (hasMissing || hasExtra) {
                            cacheMismatched = true;
                        }
                    } else {
                        try {
                            const dbLinks = await query(
                                `SELECT portal, portal_username FROM user_links
                                 WHERE (LOWER(username) = LOWER($1) OR LOWER(username) = (SELECT LOWER(email) FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1))
                                   AND LOWER(portal) IN ('codeforces', 'leetcode', 'codechef', 'atcoder');`,
                                [cleanUser]
                            );
                            const dbKeys = (dbLinks?.rows || []).map((r: any) => (r.portal || "").toLowerCase().trim()).filter(Boolean);
                            const hasMissing = dbKeys.some((k: string) => !cachedKeys.includes(k));
                            const hasExtra = cachedKeys.some((k: string) => !dbKeys.includes(k));
                            if (hasMissing || hasExtra) {
                                cacheMismatched = true;
                            }
                        } catch {
                            // non-blocking
                        }
                    }

                    // Anti-poison cache check: if cached response contains only error status platforms, force fresh calculation
                    if (!cacheMismatched && cachedPlatforms.length > 0) {
                        const allErrored = cachedPlatforms.every((p: any) => p.status === "error");
                        if (allErrored) {
                            cacheMismatched = true;
                        }
                    }

                    if (!cacheMismatched) {
                        res.status(200).json(parsed);

                        // Background revalidation if older than 3 minutes
                        const cacheAge = parsed.timestamp ? Date.now() - new Date(parsed.timestamp).getTime() : Infinity;
                        if (cacheAge > 3 * 60 * 1000 && !activeContestsRefreshes.has(cleanUser)) {
                            activeContestsRefreshes.add(cleanUser);
                            calculateUserContestPerformance(username, clientPortals)
                                .then(async (fresh) => {
                                    if (redis && redis.status === "ready") {
                                        const freshConn = (fresh.platforms || []).filter((p: any) => p.connected);
                                        const freshAllErr = freshConn.length > 0 && freshConn.every((p: any) => p.status === "error");
                                        const ttl = (!freshAllErr && fresh.success !== false) ? 1800 : 10;
                                        await redis.set(cacheKey, JSON.stringify(fresh), "EX", ttl);
                                    }
                                })
                                .catch((err) => {
                                    console.error("Background contest re-verification error:", err);
                                })
                                .finally(() => {
                                    activeContestsRefreshes.delete(cleanUser);
                                });
                        }
                        return;
                    }
                }
            } catch {
                // Non-fatal, fallback to calculating
            }
        }

        const responseData = await calculateUserContestPerformance(username, clientPortals);

        if (redis && redis.status === "ready") {
            try {
                const connectedPlatforms = (responseData.platforms || []).filter((p: any) => p.connected);
                const hasAllErrors = connectedPlatforms.length > 0 && connectedPlatforms.every((p: any) => p.status === "error");
                const ttl = (!hasAllErrors && responseData.success !== false) ? 1800 : 10;
                await redis.set(cacheKey, JSON.stringify(responseData), "EX", ttl);
            } catch {
                // Non-fatal
            }
        }

        return res.status(200).json(responseData);
    } catch (err: any) {
        console.error("Unified contests endpoint error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to generate contest analytics",
        });
    }
});

portalsRouter.get(["/badges", "/badges/unified"], async (req: Request, res: Response) => {
    try {
        const username = String(req.query.username || (req as any).user?.username || "").trim();
        if (!username) {
            return res.status(400).json({
                success: false,
                message: "Missing username parameter",
            });
        }

        const cleanUser = username.toLowerCase().trim();
        const cacheKey = `user:badges:unified:connected-v2:${cleanUser}`;
        const forceRefresh = req.query.refresh === "true" || req.query.force === "true";

        let clientPortals: Record<string, string> | undefined = undefined;
        if (req.query.clientPortals) {
            try {
                clientPortals = JSON.parse(String(req.query.clientPortals));
            } catch {
                // Ignore parse error
            }
        }

        if (!forceRefresh && redis && redis.status === "ready") {
            try {
                const cached = await redis.get(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);
                    res.status(200).json(parsed);

                    // Background revalidation if older than 5 minutes
                    const cacheAge = parsed.timestamp ? Date.now() - new Date(parsed.timestamp).getTime() : Infinity;
                    if (cacheAge > 5 * 60 * 1000) {
                        calculateUserBadges(username, clientPortals)
                            .then(async (fresh) => {
                                if (redis && redis.status === "ready") {
                                    const ttl = (fresh && Array.isArray(fresh.badges) && fresh.badges.length > 0) ? 1800 : 15;
                                    await redis.set(cacheKey, JSON.stringify(fresh), "EX", ttl);
                                }
                            })
                            .catch((err) => {
                                console.error("Background badges re-verification error:", err);
                            });
                    }
                    return;
                }
            } catch {
                // Non-fatal, fallback to calculation
            }
        }

        const responseData = await calculateUserBadges(username, clientPortals);

        if (redis && redis.status === "ready") {
            try {
                const ttl = (responseData && Array.isArray(responseData.badges) && responseData.badges.length > 0) ? 1800 : 15;
                await redis.set(cacheKey, JSON.stringify(responseData), "EX", ttl);
            } catch {
                // Non-fatal
            }
        }

        return res.status(200).json(responseData);
    } catch (err: any) {
        console.error("Unified badges endpoint error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to generate badges data",
        });
    }
});

const handlePracticeAnalytics = async (req: Request, res: Response) => {
    try {
        const username = String(req.query.username || req.body?.username || (req as any).user?.username || "").trim();
        if (!username) {
            return res.status(400).json({
                success: false,
                message: "Missing username parameter",
            });
        }

        const cacheKey = `user:practice:analytics:connected-v2:${username}`;
        const forceRefresh = req.query.refresh === "true" || req.query.force === "true" || req.body?.refresh === true || req.body?.force === true;

        let clientPortals: Record<string, string> | undefined = undefined;
        const rawPortals = req.body?.clientPortals || req.query.clientPortals;
        if (rawPortals) {
            try {
                clientPortals = typeof rawPortals === "object" ? rawPortals : JSON.parse(String(rawPortals));
            } catch {
                // Ignore parse error
            }
        }

        if (!forceRefresh && redis && redis.status === "ready") {
            try {
                const cached = await redis.get(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);
                    res.status(200).json(parsed);

                    // Background revalidation if older than 5 minutes
                    const cacheAge = parsed.timestamp ? Date.now() - new Date(parsed.timestamp).getTime() : Infinity;
                    if (cacheAge > 5 * 60 * 1000) {
                        calculateUserPracticeAnalytics(username, clientPortals)
                            .then(async (fresh) => {
                                if (redis && redis.status === "ready") {
                                    await redis.set(cacheKey, JSON.stringify(fresh), "EX", 1800);
                                }
                            })
                            .catch((err) => {
                                console.error("Background practice analytics re-verification error:", err);
                            });
                    }
                    return;
                }
            } catch {
                // Non-fatal, fallback to calculation
            }
        }

        const responseData = await calculateUserPracticeAnalytics(username, clientPortals);

        if (redis && redis.status === "ready") {
            try {
                await redis.set(cacheKey, JSON.stringify(responseData), "EX", 1800);
            } catch {
                // Non-fatal
            }
        }

        return res.status(200).json(responseData);
    } catch (err: any) {
        console.error("Practice analytics endpoint error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to generate practice problem analytics",
        });
    }
};

portalsRouter.get(["/practice/analytics", "/problems/analytics"], handlePracticeAnalytics);
portalsRouter.post(["/practice/analytics", "/problems/analytics"], handlePracticeAnalytics);

const handleDevelopmentAnalytics = async (req: Request, res: Response) => {
    try {
        const username = String(req.query.username || req.body?.username || (req as any).user?.username || "").trim();
        if (!username) {
            return res.status(400).json({
                success: false,
                message: "Missing username parameter",
            });
        }

        const directHandle = String(req.query.githubHandle || req.query.handle || req.body?.githubHandle || req.body?.handle || "").trim();
        const cacheKey = `user:development:analytics:connected-v3:${username}`;
        const forceRefresh = req.query.refresh === "true" || req.query.force === "true" || req.body?.refresh === true || req.body?.force === true;

        let clientPortals: Record<string, string> | undefined = undefined;
        const rawPortals = req.body?.clientPortals || req.query.clientPortals;
        if (rawPortals) {
            try {
                clientPortals = typeof rawPortals === "object" ? rawPortals : JSON.parse(String(rawPortals));
            } catch {
                // Ignore parse error
            }
        }

        if (!forceRefresh && redis && redis.status === "ready") {
            try {
                const cached = await redis.get(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);
                    if (directHandle && String(parsed.githubHandle).toLowerCase() !== directHandle.toLowerCase()) throw new Error("GitHub cache mismatch");
                    res.status(200).json(parsed);

                    // Background revalidation if older than 5 minutes
                    const cacheAge = parsed.timestamp ? Date.now() - new Date(parsed.timestamp).getTime() : Infinity;
                    if (cacheAge > 5 * 60 * 1000) {
                        calculateUserDevelopmentAnalytics(username, clientPortals, directHandle)
                            .then(async (fresh) => {
                                if (redis && redis.status === "ready") {
                                    await redis.set(cacheKey, JSON.stringify(fresh), "EX", 1800);
                                }
                            })
                            .catch((err) => {
                                console.error("Background development analytics re-verification error:", err);
                            });
                    }
                    return;
                }
            } catch {
                // Fallback to calculation
            }
        }

        const responseData = await calculateUserDevelopmentAnalytics(username, clientPortals, directHandle);

        if (redis && redis.status === "ready") {
            try {
                await redis.set(cacheKey, JSON.stringify(responseData), "EX", 1800);
            } catch {
                // Non-fatal
            }
        }

        return res.status(200).json(responseData);
    } catch (err: any) {
        console.error("Development analytics endpoint error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to generate development analytics",
        });
    }
};

portalsRouter.get(["/development/analytics", "/github/analytics"], handleDevelopmentAnalytics);
portalsRouter.post(["/development/analytics", "/github/analytics"], handleDevelopmentAnalytics);

export interface SavedPortalLink {
    portal: string;
    portal_username: string;
    link: string;
    raw_input?: string;
    display_name?: string;
    avatar_url?: string;
    stats?: any[];
    snapshot?: any;
    verified?: boolean;
}

export function detectPortalFromUrl(url: string): string | null {
    if (!url || typeof url !== "string") return null;
    const low = url.toLowerCase();
    if (low.includes("leetcode.com")) return "leetcode";
    if (low.includes("codeforces.com")) return "codeforces";
    if (low.includes("codechef.com")) return "codechef";
    if (low.includes("geeksforgeeks.org")) return "geeksforgeeks";
    if (low.includes("hackerrank.com")) return "hackerrank";
    if (low.includes("atcoder.jp")) return "atcoder";
    if (low.includes("cses.fi")) return "cses";
    if (low.includes("interviewbit.com") || low.includes("scaler.com")) return "interviewbit";
    if (low.includes("topcoder.com")) return "topcoder";
    if (low.includes("hackerearth.com")) return "hackerearth";
    if (low.includes("github.com")) return "github";
    if (low.includes("code360") || low.includes("codingninjas.com")) return "code360";
    if (low.includes("spoj.com")) return "spoj";
    if (low.includes("medium.com")) return "medium";
    if (low.includes("substack.com")) return "substack";
    if (low.includes("kaggle.com")) return "kaggle";

    return null;
}

export function extractPortalUsername(portal: string, rawInput: string): string | null {
    if (!rawInput || typeof rawInput !== "string") return null;
    const clean = rawInput.trim().replace(/^@+/, "");
    const withoutQuery = (clean.split("?")[0] || "").split("#")[0]?.replace(/\/+$/, "") || "";

    switch (portal.toLowerCase()) {
        case "leetcode": {
            const m = withoutQuery.match(/leetcode\.com\/u\/([a-zA-Z0-9_\-]+)/i)
                || withoutQuery.match(/leetcode\.com\/([a-zA-Z0-9_\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "codeforces": {
            const m = withoutQuery.match(/codeforces\.com\/profile\/([a-zA-Z0-9_\.\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "codechef": {
            const m = withoutQuery.match(/codechef\.com\/users\/([a-zA-Z0-9_\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "geeksforgeeks": {
            const m = withoutQuery.match(/geeksforgeeks\.org\/(?:user|profile)\/([a-zA-Z0-9_.\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "hackerrank": {
            const m = withoutQuery.match(/hackerrank\.com\/profile\/([a-zA-Z0-9_\.\-]+)/i)
                || withoutQuery.match(/hackerrank\.com\/([a-zA-Z0-9_\.\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "atcoder": {
            const m = withoutQuery.match(/atcoder\.jp\/users\/([a-zA-Z0-9_]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "cses": {
            const m = withoutQuery.match(/cses\.fi\/user\/([0-9]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "interviewbit": {
            const reserved = new Set([
                "profile", "user", "users", "u", "academy", "edit", "privacy",
                "submissions", "streaks", "achievements", "practice", "problems",
                "problem_list", "courses", "topics", "settings", "connections",
                "dashboard", "overview", "certificates", "contest", "contests",
                "leaderboard", "pages", "mock-interview", "about", "jobs",
                "login", "signup", "signin", "logout", "auth", "oauth",
                "help", "support", "blog", "v2", "api", "notifications", "referrals",
            ]);
            const decodeAndValidate = (rawCandidate: string): string | null => {
                let candidate = rawCandidate.trim();
                try {
                    candidate = decodeURIComponent(candidate);
                } catch {
                    return null;
                }
                candidate = candidate.replace(/^@+/, "").trim();
                if (!candidate || reserved.has(candidate.toLowerCase())) return null;
                return /^[a-zA-Z0-9_.-]{1,50}$/.test(candidate) ? candidate : null;
            };

            const looksLikeUrlOrPath =
                withoutQuery.includes("/") ||
                /^https?:\/\//i.test(withoutQuery) ||
                /^(?:www\.|interviewbit\.com$|scaler\.com$)/i.test(withoutQuery) ||
                /\.(?:com|org|net|io|dev|gov|edu|co\.uk)$/i.test(withoutQuery);

            if (looksLikeUrlOrPath) {
                const m =
                    withoutQuery.match(/(?:^|\/\/|\.)(?:interviewbit\.com|scaler\.com)\/(?:profile|user|users|u|academy\/profile)\/([^/?#]+)(?:\/|$)/i) ||
                    withoutQuery.match(/(?:^|\/\/|\.)(?:interviewbit\.com|scaler\.com)\/([^/?#]+)$/i);
                return m?.[1] ? decodeAndValidate(m[1]) : null;
            }

            return decodeAndValidate(withoutQuery);
        }
        case "topcoder": {
            const m = withoutQuery.match(/(?:profiles\.topcoder\.com|topcoder\.com\/members)\/([a-zA-Z0-9_\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "hackerearth": {
            const m = withoutQuery.match(/hackerearth\.com\/@?([a-zA-Z0-9_\.\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "github": {
            const m = withoutQuery.match(/github\.com\/([a-zA-Z0-9_\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "code360":
        case "codingninjas": {
            const m = withoutQuery.match(/(?:naukri\.com\/code360\/profile|codingninjas\.com\/codestudio\/profile)\/([a-zA-Z0-9_\.\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "spoj": {
            const m = withoutQuery.match(/spoj\.com\/users\/([a-zA-Z0-9_\.\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "medium": {
            const m = withoutQuery.match(/medium\.com\/@([a-zA-Z0-9_\-\.]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "substack": {
            const m = withoutQuery.match(/([a-zA-Z0-9_\-]+)\.substack\.com/i)
                || withoutQuery.match(/substack\.com\/@([a-zA-Z0-9_\-]+)/i);
            if (m && m[1]) return m[1];
            return withoutQuery.split("/").pop() || clean;
        }
        case "kaggle": {
            const reserved = new Set([
                "competitions", "datasets", "code", "models", "discussion", "discussions",
                "learn", "messages", "rankings", "organizations", "docs", "progression",
                "terms", "privacy", "contact", "about", "account", "work", "community", "search", "api"
            ]);
            const m = withoutQuery.match(/kaggle\.com\/([a-zA-Z0-9_\-]+)/i);
            if (m && m[1]) {
                const candidate = m[1].trim();
                if (!reserved.has(candidate.toLowerCase())) {
                    return candidate;
                }
                return null;
            }
            const candidate = (withoutQuery.split("/").pop() || clean).trim();
            if (candidate && !reserved.has(candidate.toLowerCase()) && /^[a-zA-Z0-9_\-]{3,30}$/.test(candidate)) {
                return candidate;
            }
            return null;
        }
        default: {
            return withoutQuery.split("/").pop() || clean;
        }
    }
}

export function buildPortalLink(portal: string, extractedUsername: string): string {
    const u = encodeURIComponent(extractedUsername.trim());
    switch (portal.toLowerCase()) {
        case "leetcode":
            return `https://leetcode.com/u/${u}`;
        case "codeforces":
            return `https://codeforces.com/profile/${u}`;
        case "codechef":
            return `https://www.codechef.com/users/${u}`;
        case "geeksforgeeks":
            return `https://www.geeksforgeeks.org/user/${u}`;
        case "hackerrank":
            return `https://www.hackerrank.com/profile/${u}`;
        case "atcoder":
            return `https://atcoder.jp/users/${u}`;
        case "cses":
            return `https://cses.fi/user/${u}`;
        case "interviewbit":
            return `https://www.interviewbit.com/profile/${u}/`;
        case "topcoder":
            return `https://profiles.topcoder.com/${u}`;
        case "hackerearth":
            return `https://www.hackerearth.com/@${u}`;
        case "github":
            return `https://github.com/${u}`;
        case "code360":
        case "codingninjas":
            return `https://www.naukri.com/code360/profile/${u}`;
        case "spoj":
            return `https://www.spoj.com/users/${u}/`;
        case "medium":
            return `https://medium.com/@${u}`;
        case "substack":
            return `https://${u}.substack.com`;
        case "kaggle":
            return `https://www.kaggle.com/${u}`;
        default:
            return `https://${portal}.com/${u}`;
    }
}

// Handle saving portal accounts to DB and cache (protected by authenticate middleware)
export const handleSavePortals = async (req: Request, res: Response) => {
    try {
        const body = req.body || {};
        const itemsToSave: SavedPortalLink[] = [];

        // 1. Process connectedProfiles map if sent
        if (body.connectedProfiles && typeof body.connectedProfiles === "object") {
            for (const [key, val] of Object.entries(body.connectedProfiles)) {
                if (!val || typeof val !== "object") continue;
                const profile = val as any;
                const portal = (profile.portal || key).toLowerCase();
                const raw = profile.username || profile.profileUrl || "";
                const extracted = extractPortalUsername(portal, raw) || (typeof profile.username === "string" ? profile.username.trim() : "");
                if (!extracted) continue;
                const link = profile.profileUrl || buildPortalLink(portal, extracted);
                itemsToSave.push({
                    portal,
                    portal_username: extracted,
                    link,
                    raw_input: profile.username || profile.profileUrl,
                    display_name: profile.name,
                    avatar_url: profile.avatar,
                    stats: profile.stats || [],
                    snapshot: profile,
                    verified: profile.verified !== false,
                });
            }
        }

        // 2. Process portals map if sent
        if (body.portals && typeof body.portals === "object") {
            for (const [key, val] of Object.entries(body.portals)) {
                if (!val) continue;
                const portal = key.toLowerCase();
                let raw = "";
                let existingUrl = "";
                if (typeof val === "string") {
                    raw = val;
                } else if (typeof val === "object") {
                    raw = (val as any).raw || (val as any).username || (val as any).url || "";
                    existingUrl = (val as any).url || "";
                }
                if (!raw) continue;
                const extracted = extractPortalUsername(portal, raw);
                if (extracted && !itemsToSave.some((it) => it.portal === portal)) {
                    itemsToSave.push({
                        portal,
                        portal_username: extracted,
                        link: existingUrl || buildPortalLink(portal, extracted),
                        raw_input: raw,
                        verified: true,
                    });
                }
            }
        }

        // 3. Process array of links: ["https://interviewbit.com/profile/username/", "https://leetcode.com/u/username"]
        if (Array.isArray(body.links)) {
            for (const linkStr of body.links) {
                if (typeof linkStr !== "string") continue;
                const detected = detectPortalFromUrl(linkStr);
                if (detected) {
                    const extracted = extractPortalUsername(detected, linkStr);
                    if (extracted && !itemsToSave.some((it) => it.portal === detected)) {
                        itemsToSave.push({
                            portal: detected,
                            portal_username: extracted,
                            link: buildPortalLink(detected, extracted),
                            raw_input: linkStr,
                            verified: true,
                        });
                    }
                }
            }
        }

        // 4. Process single portal object: { portal: "interviewbit", link: "...", username: "..." }
        if (body.portal && (body.link || body.username || body.raw)) {
            const portal = String(body.portal).toLowerCase();
            const raw = String(body.link || body.username || body.raw);
            const extracted = extractPortalUsername(portal, raw);
            if (extracted && !itemsToSave.some((it) => it.portal === portal)) {
                itemsToSave.push({
                    portal,
                    portal_username: extracted,
                    link: body.link || buildPortalLink(portal, extracted),
                    raw_input: raw,
                    display_name: body.displayName || body.name,
                    avatar_url: body.avatar,
                    verified: true,
                });
            }
        }

        // 5. Process top-level portal keys: { interviewbit: "https://www.interviewbit.com/profile/_211_938/" }
        const knownPortals = [
            "leetcode", "codeforces", "codechef", "geeksforgeeks", "hackerrank",
            "atcoder", "cses", "interviewbit", "topcoder", "hackerearth",
            "github", "codingninjas", "kaggle"
        ];
        for (const p of knownPortals) {
            if (body[p] && typeof body[p] === "string" && !itemsToSave.some((it) => it.portal === p)) {
                const raw = body[p];
                const extracted = extractPortalUsername(p, raw);
                if (extracted) {
                    itemsToSave.push({
                        portal: p,
                        portal_username: extracted,
                        link: buildPortalLink(p, extracted),
                        raw_input: raw,
                        verified: true,
                    });
                }
            }
        }

        // User identity from req.user (strictly authenticated)
        const authUser = (req as any).user;
        if (!authUser || (!authUser.username && !authUser.gmail)) {
            return res.status(401).json({
                success: false,
                message: "Authentication required: valid session token needed to link or modify accounts",
            });
        }
        const userId = authUser.id || null;
        const userIdentifier = authUser.username || authUser.gmail;

        // Save to Database (PostgreSQL)
        let dbSaved = false;
        try {
            // 1. Explicitly prune any portals marked for deletion
            if (Array.isArray(body.deletedPortals) && body.deletedPortals.length > 0) {
                for (const dp of body.deletedPortals) {
                    const cleanDp = String(dp || "").trim().toLowerCase();
                    if (cleanDp) {
                        await query(
                            `DELETE FROM user_links
                             WHERE (LOWER(username) = LOWER($1) OR LOWER(username) = LOWER($2) OR user_id = $3)
                               AND LOWER(portal) = LOWER($4);`,
                            [authUser.username, authUser.gmail, userId, cleanDp]
                        ).catch(() => null);
                    }
                }
            }

            // 2. If complete bucket payload was sent, synchronize database to remove any disconnected platforms
            if (body.connectedProfiles && typeof body.connectedProfiles === "object") {
                const incomingPortals = new Set(itemsToSave.map((it) => it.portal.toLowerCase()));
                const existingLinks = await query(
                    `SELECT portal FROM user_links
                     WHERE (LOWER(username) = LOWER($1) OR LOWER(username) = LOWER($2) OR user_id = $3);`,
                    [authUser.username, authUser.gmail, userId]
                );
                for (const row of existingLinks.rows || []) {
                    const ep = (row.portal || "").toLowerCase().trim();
                    if (ep && !incomingPortals.has(ep) && !body.connectedProfiles[ep]) {
                        await query(
                            `DELETE FROM user_links
                             WHERE (LOWER(username) = LOWER($1) OR LOWER(username) = LOWER($2) OR user_id = $3)
                               AND LOWER(portal) = LOWER($4);`,
                            [authUser.username, authUser.gmail, userId, ep]
                        ).catch(() => null);
                    }
                }
            }

            // 3. Upsert current active accounts
            const { hasOwnershipStatusColumn: hasColSave } = await checkVerificationSchemaStatus();
            for (const item of itemsToSave) {
                if (hasColSave) {
                    await query(
                        `INSERT INTO user_links (
                            user_id,
                            username,
                            portal,
                            portal_username,
                            link,
                            raw_input,
                            verified,
                            ownership_status,
                            display_name,
                            avatar_url,
                            stats,
                            snapshot,
                            updated_at
                        ) VALUES ($1, $2, $3, $4, $5, $6, false, 'CONNECTED_UNVERIFIED', $7, $8, $9, $10, CURRENT_TIMESTAMP)
                        ON CONFLICT (username, portal)
                        DO UPDATE SET
                            user_id = COALESCE(EXCLUDED.user_id, user_links.user_id),
                            portal_username = EXCLUDED.portal_username,
                            link = EXCLUDED.link,
                            raw_input = EXCLUDED.raw_input,
                            verified = CASE 
                                WHEN LOWER(TRIM(user_links.portal_username)) = LOWER(TRIM(EXCLUDED.portal_username)) 
                                THEN user_links.verified 
                                ELSE false 
                            END,
                            ownership_status = CASE 
                                WHEN LOWER(TRIM(user_links.portal_username)) = LOWER(TRIM(EXCLUDED.portal_username)) 
                                THEN user_links.ownership_status 
                                ELSE 'CONNECTED_UNVERIFIED' 
                            END,
                            display_name = COALESCE(EXCLUDED.display_name, user_links.display_name),
                            avatar_url = COALESCE(EXCLUDED.avatar_url, user_links.avatar_url),
                            stats = COALESCE(EXCLUDED.stats, user_links.stats),
                            snapshot = COALESCE(EXCLUDED.snapshot, user_links.snapshot),
                            updated_at = CURRENT_TIMESTAMP;`,
                        [
                            userId,
                            userIdentifier,
                            item.portal,
                            item.portal_username,
                            item.link,
                            item.raw_input || item.link,
                            item.display_name || null,
                            item.avatar_url || null,
                            JSON.stringify(item.stats || []),
                            JSON.stringify(item.snapshot || {}),
                        ]
                    );
                } else {
                    await query(
                        `INSERT INTO user_links (
                            user_id,
                            username,
                            portal,
                            portal_username,
                            link,
                            raw_input,
                            verified,
                            display_name,
                            avatar_url,
                            stats,
                            snapshot,
                            updated_at
                        ) VALUES ($1, $2, $3, $4, $5, $6, false, $7, $8, $9, $10, CURRENT_TIMESTAMP)
                        ON CONFLICT (username, portal)
                        DO UPDATE SET
                            user_id = COALESCE(EXCLUDED.user_id, user_links.user_id),
                            portal_username = EXCLUDED.portal_username,
                            link = EXCLUDED.link,
                            raw_input = EXCLUDED.raw_input,
                            verified = CASE 
                                WHEN LOWER(TRIM(user_links.portal_username)) = LOWER(TRIM(EXCLUDED.portal_username)) 
                                THEN user_links.verified 
                                ELSE false 
                            END,
                            display_name = COALESCE(EXCLUDED.display_name, user_links.display_name),
                            avatar_url = COALESCE(EXCLUDED.avatar_url, user_links.avatar_url),
                            stats = COALESCE(EXCLUDED.stats, user_links.stats),
                            snapshot = COALESCE(EXCLUDED.snapshot, user_links.snapshot),
                            updated_at = CURRENT_TIMESTAMP;`,
                        [
                            userId,
                            userIdentifier,
                            item.portal,
                            item.portal_username,
                            item.link,
                            item.raw_input || item.link,
                            item.display_name || null,
                            item.avatar_url || null,
                            JSON.stringify(item.stats || []),
                            JSON.stringify(item.snapshot || {}),
                        ]
                    );
                }
            }
            dbSaved = true;

            // Immediately trigger authoritative leaderboard and Orbix Score synchronization
            if (authUser.username || userIdentifier) {
                const uToSync = authUser.username || userIdentifier;
                syncLeaderboardForUser(uToSync).catch((syncErr: any) => {
                    console.warn(`Post-save leaderboard sync warning for ${uToSync}:`, syncErr?.message);
                });
            }
        } catch (dbErr: any) {
            console.warn("Database storage warning (non-fatal):", dbErr.message || dbErr);
        }

        // Completely invalidate all platform and submission caches in Redis
        try {
            await invalidateAllUserCaches({
                id: userId,
                username: authUser.username,
                gmail: authUser.gmail,
            });

            if (redis && redis.status === "ready") {
                const cacheNames = Array.from(new Set([
                    userIdentifier,
                    authUser.username,
                    authUser.gmail,
                ].filter(Boolean))).map((s) => s.toLowerCase().trim());

                for (const u of cacheNames) {
                    await redis.set(
                        `user:portals:${u}`,
                        JSON.stringify(itemsToSave),
                        "EX",
                        60 * 60 * 24 * 7
                    );
                }
            }
        } catch {
            // Redis cache non-fatal
        }

        return res.status(200).json({
            success: true,
            message: `Successfully saved ${itemsToSave.length} portal account${itemsToSave.length === 1 ? "" : "s"}!`,
            user: {
                id: userId,
                username: userIdentifier,
            },
            saved: itemsToSave,
            count: itemsToSave.length,
            dbPersisted: dbSaved,
        });
    } catch (err: any) {
        console.error("Save portals error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to process and save portal details",
        });
    }
};

// Handle retrieving saved portal accounts
export const handleGetSavedPortals = async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const username = authUser?.username || (req.query.username as string) || req.body?.username;

        if (!username) {
            return res.status(400).json({
                success: false,
                message: "Missing username parameter",
            });
        }

        // Ownership is authoritative database state; legacy portal caches omit proof metadata.
        res.setHeader("Cache-Control", "no-store");
        const { hasOwnershipStatusColumn } = await checkVerificationSchemaStatus();
        const ownershipSelect = hasOwnershipStatusColumn
            ? `, ownership_status, verification_method, verified_at`
            : `, 'CONNECTED_UNVERIFIED' AS ownership_status, NULL AS verification_method, NULL AS verified_at`;

        // Query Postgres
        const result = await query(
            `SELECT
                user_id,
                username,
                portal,
                portal_username,
                link,
                raw_input,
                verified,
                display_name,
                avatar_url,
                stats,
                last_sync_status,
                last_sync_at,
                created_at,
                updated_at
                ${ownershipSelect}
            FROM user_links
            WHERE username = $1 OR user_id = $2
            ORDER BY portal ASC;`,
            [username, authUser?.id || null]
        );

        return res.status(200).json({
            success: true,
            username,
            links: result.rows,
            count: result.rows.length,
            source: "database",
        });
    } catch (err: any) {
        console.error("Get portals error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve user portal links",
        });
    }
};

export interface ResyncPortalResult {
    portal: string;
    username: string;
    status: "valid" | "broken" | "error";
    message?: string;
    profileData?: PortalProfileData;
    lastSyncAt: string;
}

function recordSavedSyncOutcome(
    rows: { id: string; user_id: string; portal_username: string }[],
    userId: string | null,
    item: { portal: string; username: string },
    status: ResyncPortalResult["status"],
    durationMs: number,
) {
    if (!userId || !/^[a-z0-9-]{1,50}$/.test(item.portal)) return;
    const saved = rows.find((row) => row.user_id === userId
        && row.portal_username.trim().toLowerCase() === item.username.trim().toLowerCase());
    if (!saved) return;
    const idempotencyKey = createHash("sha256").update(
        `developer.platform.synced:${saved.id}:${status}:${Math.floor(Date.now() / 60_000)}`,
    ).digest("hex");
    void recordAnalyticsEvent({
        eventName: "developer.platform.synced",
        actorType: "personal",
        actorRef: userId,
        entityType: "connected_profile",
        entityRef: saved.id,
        durationMs,
        idempotencyKey,
        metadata: { portal: item.portal, syncStatus: status },
    }).catch(() => {});
}

// Background Platform Re-Sync endpoint
export const handleResyncPortals = async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const userId = authUser?.id || null;
        const body = req.body || {};
        const userIdentifier =
            authUser?.username ||
            authUser?.gmail ||
            body.username ||
            (req.query.username as string) ||
            null;

        let portalsToCheck: Array<{ portal: string; username: string; raw_input?: string }> = [];

        // Check if caller sent a specific list of portals (from frontend state)
        if (Array.isArray(body.portals) && body.portals.length > 0) {
            portalsToCheck = body.portals
                .map((p: any) => ({
                    portal: String(p.portal || p.id || "").toLowerCase().trim(),
                    username: String(p.username || p.portal_username || "").trim(),
                    raw_input: p.raw_input || p.link || "",
                }))
                .filter((p: any) => p.portal && p.username);
        } else if (userIdentifier) {
            // Retrieve user links from DB
            try {
                const dbRes = await query(
                    `SELECT portal, portal_username, link, raw_input, verified, last_sync_status
                     FROM user_links
                     WHERE username = $1
                     ORDER BY portal ASC;`,
                    [userIdentifier]
                );
                if (dbRes && dbRes.rows.length > 0) {
                    portalsToCheck = dbRes.rows.map((row) => ({
                        portal: row.portal,
                        username: row.portal_username,
                        raw_input: row.raw_input || row.link,
                    }));
                }
            } catch (dbErr: any) {
                console.warn("Resync DB lookup warning:", dbErr.message || dbErr);
            }

            // Fallback to Redis cache
            if (portalsToCheck.length === 0 && redis && redis.status === "ready") {
                try {
                    const cached = await redis.get(`user:portals:${userIdentifier}`);
                    if (cached) {
                        const parsed = JSON.parse(cached);
                        if (Array.isArray(parsed)) {
                            portalsToCheck = parsed
                                .map((p: any) => ({
                                    portal: String(p.portal || "").toLowerCase().trim(),
                                    username: String(p.portal_username || p.username || "").trim(),
                                    raw_input: p.raw_input || p.link || "",
                                }))
                                .filter((p: any) => p.portal && p.username);
                        }
                    }
                } catch {
                    // ignore
                }
            }
        }

        if (portalsToCheck.length === 0) {
            return res.status(200).json({
                success: true,
                message: "No connected portals found to re-sync.",
                results: [],
                summary: { total: 0, valid: 0, broken: 0, error: 0 },
                timestamp: new Date().toISOString(),
            });
        }

        const nowIso = new Date().toISOString();

        // Check platforms in parallel with timeout safety
        const promises = portalsToCheck.map(async (item): Promise<ResyncPortalResult> => {
            const startedAt = performance.now();
            try {
                const profile = await verifyAndFetchPortal(item.portal, item.username);
                const durationMs = performance.now() - startedAt;

                if (profile && profile.success) {
                    // Live account confirmed active and synchronized
                    // Invariant: Synchronization health NEVER establishes or alters ownership_status
                    if (userIdentifier) {
                        try {
                            const saved = await query(
                                `UPDATE user_links
                                 SET last_sync_status = 'valid',
                                     last_sync_at = CURRENT_TIMESTAMP,
                                     display_name = COALESCE($1, display_name),
                                     avatar_url = COALESCE($2, avatar_url),
                                     stats = COALESCE($3, stats),
                                     snapshot = $4::jsonb,
                                     updated_at = CURRENT_TIMESTAMP
                                 WHERE (username = $5 OR user_id = $7) AND LOWER(portal) = LOWER($6)
                                 RETURNING id,user_id,portal_username;`,
                                [
                                    profile.name || null,
                                    profile.avatar || null,
                                    JSON.stringify(profile.stats || []),
                                    JSON.stringify(profile),
                                    userIdentifier,
                                    item.portal,
                                    userId,
                                ]
                            );
                            recordSavedSyncOutcome(saved.rows, userId, item, "valid", durationMs);
                        } catch (uErr: any) {
                            console.warn(`Resync update valid DB error for ${item.portal}:`, uErr.message);
                        }
                    }

                    return {
                        portal: item.portal,
                        username: item.username,
                        status: "valid",
                        profileData: profile,
                        lastSyncAt: nowIso,
                    };
                } else {
                    // Profile returned null: temporary outage or external account unavailable
                    // Invariant: Synchronization failure NEVER revokes proven ownership
                    if (userIdentifier) {
                        try {
                            const saved = await query(
                                `UPDATE user_links
                                 SET last_sync_status = 'broken',
                                     last_sync_at = CURRENT_TIMESTAMP,
                                     updated_at = CURRENT_TIMESTAMP
                                 WHERE (username = $1 OR user_id = $3) AND LOWER(portal) = LOWER($2)
                                 RETURNING id,user_id,portal_username;`,
                                [userIdentifier, item.portal, userId]
                            );
                            recordSavedSyncOutcome(saved.rows, userId, item, "broken", durationMs);
                        } catch (uErr: any) {
                            console.warn(`Resync update broken DB error for ${item.portal}:`, uErr.message);
                        }
                    }

                    return {
                        portal: item.portal,
                        username: item.username,
                        status: "broken",
                        message: `Account not reachable on ${item.portal}. The profile may be temporarily unavailable or changed.`,
                        lastSyncAt: nowIso,
                    };
                }
            } catch (err: any) {
                // Network error / external service timeout
                const durationMs = performance.now() - startedAt;
                if (userIdentifier) {
                    try {
                        const saved = await query(
                            `UPDATE user_links
                             SET last_sync_status = 'error',
                                 last_sync_at = CURRENT_TIMESTAMP,
                                 updated_at = CURRENT_TIMESTAMP
                             WHERE username = $1 AND portal = $2
                             RETURNING id,user_id,portal_username;`,
                            [userIdentifier, item.portal]
                        );
                        recordSavedSyncOutcome(saved.rows, userId, item, "error", durationMs);
                    } catch {
                        // ignore
                    }
                }

                return {
                    portal: item.portal,
                    username: item.username,
                    status: "error",
                    message: "Couldn’t check this profile right now. Please try again shortly.",
                    lastSyncAt: nowIso,
                };
            }
        });

        const results = await Promise.all(promises);

        // Update Redis cache if userIdentifier is present
        if (userIdentifier && redis && redis.status === "ready") {
            try {
                const dbAll = await query(
                    `SELECT portal, portal_username, link, raw_input, verified, display_name, avatar_url, stats, last_sync_status, last_sync_at
                     FROM user_links
                     WHERE username = $1
                     ORDER BY portal ASC;`,
                    [userIdentifier]
                );
                if (dbAll && dbAll.rows.length > 0) {
                    await redis.set(
                        `user:portals:${userIdentifier.toLowerCase().trim()}`,
                        JSON.stringify(dbAll.rows),
                        "EX",
                        60 * 60 * 24 * 7
                    );
                }
                await invalidateAllUserCaches({
                    id: authUser?.id,
                    username: userIdentifier,
                    gmail: authUser?.gmail,
                    email: authUser?.email,
                });
            } catch {
                // ignore
            }
        }

        // Trigger automatic leaderboard score recalculation
        if (userIdentifier) {
            syncLeaderboardForUser(userIdentifier, { refreshProviderStats: true }).catch((sErr: any) => {
                console.warn(`Resync leaderboard update warning for ${userIdentifier}:`, sErr?.message);
            });
        }

        const validCount = results.filter((r) => r.status === "valid").length;
        const brokenCount = results.filter((r) => r.status === "broken").length;
        const errorCount = results.filter((r) => r.status === "error").length;

        return res.status(200).json({
            success: true,
            username: userIdentifier,
            results,
            summary: {
                total: results.length,
                valid: validCount,
                broken: brokenCount,
                error: errorCount,
            },
            timestamp: nowIso,
        });
    } catch (err: any) {
        console.error("Resync endpoint error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to perform platform re-sync",
            error: err.message,
        });
    }
};

// Route mounts using authenticate middleware
portalsRouter.post("/save", authenticate, handleSavePortals);
portalsRouter.post("/profile/save", authenticate, handleSavePortals);
portalsRouter.get("/save", authenticate, handleGetSavedPortals);
portalsRouter.get("/profile/save", authenticate, handleGetSavedPortals);
portalsRouter.get("/links", authenticate, handleGetSavedPortals);

// Resync endpoints
portalsRouter.post("/resync", authenticate, handleResyncPortals);
portalsRouter.get("/resync", authenticate, handleResyncPortals);
portalsRouter.post("/profile/resync", authenticate, handleResyncPortals);
portalsRouter.get("/profile/resync", authenticate, handleResyncPortals);

// ============================================================================
// PLATFORM ACCOUNT OWNERSHIP VERIFICATION ENDPOINTS
// ============================================================================

portalsRouter.post("/verification/initiate", authenticate, async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const { portal, portalUsername, targetField } = req.body || {};

        if (!portal || !portalUsername) {
            return res.status(400).json({
                success: false,
                code: "INVALID_INPUT",
                message: "Fields 'portal' and 'portalUsername' are required.",
            });
        }

        // Enforce rate limiting (distributed atomic check, fail-closed)
        const rateLimit = await checkVerificationRateLimit(authUser.id, "initiate", 10, 15 * 60);
        if (!rateLimit.allowed) {
            if (rateLimit.code === "SERVICE_UNAVAILABLE") {
                return res.status(503).json({
                    success: false,
                    code: "SERVICE_UNAVAILABLE",
                    message: "Verification service is temporarily unavailable. Please try again later.",
                });
            }
            return res.status(429).json({
                success: false,
                code: "RATE_LIMIT_EXCEEDED",
                message: `Verification initiation limit exceeded. Please wait ${rateLimit.resetInSeconds} seconds before retrying.`,
            });
        }

        const result = await platformVerificationService.initiate(
            authUser.id,
            portal,
            portalUsername,
            targetField
        );

        if (!result.success) {
            const statusCode = result.code === "ACCOUNT_ALREADY_VERIFIED" ? 409
                : result.code === "MIGRATION_REQUIRED" ? 503
                : result.code === "UNSUPPORTED_PLATFORM" ? 400
                : 400;

            return res.status(statusCode).json({
                success: false,
                code: result.code,
                message: result.error,
                supportedPlatforms: result.supportedPlatforms,
                requiresOAuth: result.requiresOAuth,
                oauthUrl: result.oauthUrl,
            });
        }

        return res.status(200).json({
            success: true,
            challengeId: result.challengeId,
            portal: result.portal,
            portalUsername: result.portalUsername,
            targetField: result.targetField,
            displayFieldName: result.displayFieldName,
            token: result.token,
            tokenDisplayPrefix: result.tokenDisplayPrefix,
            instructions: result.instructions,
            profileSettingsUrl: result.profileSettingsUrl,
            expiresAt: result.expiresAt,
            alreadyVerified: result.alreadyVerified,
            verificationMethod: result.verificationMethod,
            verifiedAt: result.verifiedAt,
        });
    } catch (err: any) {
        console.error("[VerificationInitiate] Error:", err);
        return res.status(500).json({
            success: false,
            code: "SERVER_ERROR",
            message: "Internal server error during verification initiation.",
        });
    }
});

portalsRouter.post("/verification/confirm", authenticate, async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const { portal, portalUsername } = req.body || {};

        if (!portal) {
            return res.status(400).json({
                success: false,
                code: "INVALID_INPUT",
                message: "Field 'portal' is required.",
            });
        }

        // Enforce rate limiting (distributed atomic check, fail-closed)
        const rateLimit = await checkVerificationRateLimit(authUser.id, "confirm", 20, 15 * 60);
        if (!rateLimit.allowed) {
            if (rateLimit.code === "SERVICE_UNAVAILABLE") {
                return res.status(503).json({
                    success: false,
                    code: "SERVICE_UNAVAILABLE",
                    message: "Verification service is temporarily unavailable. Please try again later.",
                });
            }
            return res.status(429).json({
                success: false,
                code: "RATE_LIMIT_EXCEEDED",
                message: `Verification confirmation limit exceeded. Please wait ${rateLimit.resetInSeconds} seconds before retrying.`,
            });
        }

        const result = await platformVerificationService.confirm(
            authUser.id,
            portal,
            portalUsername
        );

        if (!result.verified) {
            const statusCode = result.code === "NO_ACTIVE_CHALLENGE" ? 404
                : result.code === "CHALLENGE_EXPIRED" ? 410
                : result.code === "MAX_ATTEMPTS_EXCEEDED" ? 429
                : (result.code === "RATE_LIMITED" || result.code === "NETWORK_ERROR") ? 503
                : 400;

            return res.status(statusCode).json({
                success: false,
                verified: false,
                code: result.code,
                message: result.error,
                attemptsRemaining: result.attemptsRemaining,
            });
        }

        return res.status(200).json({
            success: true,
            verified: true,
            portal: result.portal,
            portalUsername: result.portalUsername,
            verificationMethod: result.verificationMethod,
            verifiedAt: result.verifiedAt,
            message: "Platform account ownership verified successfully.",
        });
    } catch (err: any) {
        console.error("[VerificationConfirm] Error:", err);
        return res.status(500).json({
            success: false,
            code: "SERVER_ERROR",
            message: "Internal server error during verification confirmation.",
        });
    }
});

portalsRouter.post("/verification/cancel", authenticate, async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const { portal } = req.body || {};
        if (!portal) {
            return res.status(400).json({ success: false, message: "Field 'portal' is required." });
        }
        const cancelled = await platformVerificationService.cancelChallenge(authUser.id, portal);
        return res.status(200).json({ success: true, cancelled });
    } catch (err: any) {
        return res.status(500).json({ success: false, message: "Error cancelling challenge." });
    }
});

// Disconnect/delete platform
portalsRouter.delete("/:portal", authenticate, async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const portal = String(req.params.portal || "").trim().toLowerCase();

        const result = await query(
            `DELETE FROM user_links
             WHERE (
                LOWER(username) = LOWER($1)
                OR LOWER(username) = LOWER($2)
                OR user_id = $3
             ) AND LOWER(portal) = $4
             RETURNING id, portal;`,
            [authUser.username, authUser.gmail, authUser.id, portal]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ success: false, message: `Platform connection '${portal}' not found` });
        }

        await invalidateAllUserCaches({
            id: authUser.id,
            username: authUser.username,
            gmail: authUser.gmail,
        });

        // Recalculate leaderboard score upon disconnecting a portal
        if (authUser.username) {
            syncLeaderboardForUser(authUser.username).catch((sErr: any) => {
                console.warn(`Disconnect portal leaderboard sync warning for ${authUser.username}:`, sErr?.message);
            });
        }

        return res.status(200).json({
            success: true,
            message: `Platform '${portal}' disconnected successfully`,
        });
    } catch (err: any) {
        return res.status(500).json({ success: false, message: "Error disconnecting platform", error: err.message });
    }
});

// Edit platform handle
portalsRouter.put("/:portal", authenticate, async (req: Request, res: Response) => {
    try {
        const authUser = (req as any).user;
        const portal = String(req.params.portal || "").trim().toLowerCase();
        const { handle, link } = req.body;

        const rawCandidate = handle || link;
        if (!rawCandidate) {
            return res.status(400).json({ success: false, message: "Handle or link is required" });
        }

        const extractedHandle = extractPortalUsername(portal, rawCandidate);
        if (portal === "interviewbit" && !extractedHandle) {
            return res.status(400).json({
                success: false,
                message: "Invalid InterviewBit username or profile URL",
            });
        }
        const cleanHandle = extractedHandle || rawCandidate.trim();
        const verifiedData = await verifyAndFetchPortal(portal, cleanHandle);

        const finalHandle = verifiedData?.username || cleanHandle;
        const finalLink = verifiedData?.profileUrl || buildPortalLink(portal, finalHandle);
        const finalDisplayName = verifiedData?.name || authUser.firstName;
        const finalAvatar = verifiedData?.avatar || null;
        const finalStats = verifiedData?.stats || [];
        // Invariant: Saving or updating a handle never automatically establishes ownership
        const { hasOwnershipStatusColumn: hasColSingle } = await checkVerificationSchemaStatus();
        let upsertResult;
        if (hasColSingle) {
            upsertResult = await query(
                `INSERT INTO user_links (
                    user_id,
                    username,
                    portal,
                    portal_username,
                    link,
                    raw_input,
                    verified,
                    ownership_status,
                    display_name,
                    avatar_url,
                    stats,
                    snapshot,
                    last_sync_status,
                    last_sync_at,
                    updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6, false, 'CONNECTED_UNVERIFIED', $7, $8, $9::jsonb, $10::jsonb, 'valid', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                )
                ON CONFLICT (username, portal)
                DO UPDATE SET
                    user_id = COALESCE(EXCLUDED.user_id, user_links.user_id),
                    portal_username = EXCLUDED.portal_username,
                    link = EXCLUDED.link,
                    raw_input = EXCLUDED.raw_input,
                    verified = CASE 
                        WHEN LOWER(TRIM(user_links.portal_username)) = LOWER(TRIM(EXCLUDED.portal_username)) 
                        THEN user_links.verified 
                        ELSE false 
                    END,
                    ownership_status = CASE 
                        WHEN LOWER(TRIM(user_links.portal_username)) = LOWER(TRIM(EXCLUDED.portal_username)) 
                        THEN user_links.ownership_status 
                        ELSE 'CONNECTED_UNVERIFIED' 
                    END,
                    display_name = COALESCE(EXCLUDED.display_name, user_links.display_name),
                    avatar_url = COALESCE(EXCLUDED.avatar_url, user_links.avatar_url),
                    stats = EXCLUDED.stats,
                    snapshot = EXCLUDED.snapshot,
                    last_sync_status = 'valid',
                    last_sync_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING id, portal, portal_username AS "portalUsername", link, verified, ownership_status AS "ownershipStatus", is_public AS "isPublic";`,
                [
                    authUser.id,
                    authUser.username,
                    portal,
                    finalHandle,
                    finalLink,
                    rawCandidate,
                    finalDisplayName,
                    finalAvatar,
                    JSON.stringify(finalStats),
                    JSON.stringify(verifiedData || {}),
                ]
            );
        } else {
            upsertResult = await query(
                `INSERT INTO user_links (
                    user_id,
                    username,
                    portal,
                    portal_username,
                    link,
                    raw_input,
                    verified,
                    display_name,
                    avatar_url,
                    stats,
                    snapshot,
                    last_sync_status,
                    last_sync_at,
                    updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6, false, $7, $8, $9::jsonb, $10::jsonb, 'valid', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                )
                ON CONFLICT (username, portal)
                DO UPDATE SET
                    user_id = COALESCE(EXCLUDED.user_id, user_links.user_id),
                    portal_username = EXCLUDED.portal_username,
                    link = EXCLUDED.link,
                    raw_input = EXCLUDED.raw_input,
                    verified = CASE 
                        WHEN LOWER(TRIM(user_links.portal_username)) = LOWER(TRIM(EXCLUDED.portal_username)) 
                        THEN user_links.verified 
                        ELSE false 
                    END,
                    display_name = COALESCE(EXCLUDED.display_name, user_links.display_name),
                    avatar_url = COALESCE(EXCLUDED.avatar_url, user_links.avatar_url),
                    stats = EXCLUDED.stats,
                    snapshot = EXCLUDED.snapshot,
                    last_sync_status = 'valid',
                    last_sync_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING id, portal, portal_username AS "portalUsername", link, verified, is_public AS "isPublic";`,
                [
                    authUser.id,
                    authUser.username,
                    portal,
                    finalHandle,
                    finalLink,
                    rawCandidate,
                    finalDisplayName,
                    finalAvatar,
                    JSON.stringify(finalStats),
                    JSON.stringify(verifiedData || {}),
                ]
            );
        }

        await invalidateAllUserCaches({
            id: authUser.id,
            username: authUser.username,
            gmail: authUser.gmail,
            email: authUser.email,
        });

        // Recalculate leaderboard score upon updating/connecting a portal
        if (authUser.username) {
            syncLeaderboardForUser(authUser.username, { refreshProviderStats: true }).catch((sErr: any) => {
                console.warn(`Portal update leaderboard sync warning for ${authUser.username}:`, sErr?.message);
            });
        }

        return res.status(200).json({
            success: true,
            message: `Platform '${portal}' updated successfully`,
            platform: upsertResult.rows[0],
        });
    } catch (err: any) {
        return res.status(500).json({ success: false, message: "Error updating platform", error: err.message });
    }
});

export default portalsRouter;

