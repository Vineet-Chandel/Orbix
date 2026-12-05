import { createSlice, createAsyncThunk, type PayloadAction } from "@reduxjs/toolkit";
import { isDemoProfileUsername } from "../data/demoIdentity";

export interface LanguageItem {
    name: string;
    percentage: number;
    color: string;
    bytes: number;
    formattedSize?: string;
}

export interface DevelopmentRepoItem {
    name: string;
    description: string;
    stars: number;
    forks: number;
    language: string;
    languageColor: string;
    url: string;
}

export interface MostStarredRepo {
    name: string;
    stars: number;
    url: string;
}

export interface LatestWorkRepo {
    name: string;
    pushedAt: string;
    relativeTime: string;
    url: string;
}

export interface DevelopmentAnalyticsData {
    username: string;
    githubHandle: string;
    contributions: number;
    repos: number;
    stars: number;
    followers: number;
    languages: LanguageItem[];
    topRepositories: DevelopmentRepoItem[];
    mostStarred?: MostStarredRepo | null;
    latestWork?: LatestWorkRepo | null;
    timestamp: string;
}

export interface DevelopmentAnalyticsState {
    dataByUser: Record<string, DevelopmentAnalyticsData>;
    loadingByUser: Record<string, boolean>;
    requestByUser: Record<string, string>;
    errorByUser: Record<string, string | null>;
    lastFetchedAtByUser: Record<string, number>;
}

const getStoredDevelopmentAnalytics = (): Record<string, DevelopmentAnalyticsData> => {
    try {
        const stored = localStorage.getItem("orbix_development_analytics_connected_v3");
        return stored ? JSON.parse(stored) : {};
    } catch {
        return {};
    }
};

const saveStoredDevelopmentAnalytics = (data: Record<string, DevelopmentAnalyticsData>) => {
    try {
        localStorage.setItem("orbix_development_analytics_connected_v3", JSON.stringify(data));
    } catch {
        // Safe fallback
    }
};

const initialData = getStoredDevelopmentAnalytics();

const initialState: DevelopmentAnalyticsState = {
    dataByUser: initialData,
    loadingByUser: {},
    requestByUser: {},
    errorByUser: {},
    lastFetchedAtByUser: {},
};

export const fetchDevelopmentAnalytics = createAsyncThunk<
    DevelopmentAnalyticsData,
    { username: string; githubHandle?: string; force?: boolean; portals?: Record<string, any> },
    { state: { developmentAnalytics: DevelopmentAnalyticsState }; rejectValue: string }
>(
    "developmentAnalytics/fetch",
    async ({ username, githubHandle, force = false, portals }, { getState, rejectWithValue, signal }) => {
        const effectiveUser = username.trim();
        if (!effectiveUser) {
            return rejectWithValue("Username is required to fetch development analytics");
        }

        // Instantly return enhanced mock data for demo profile
        if (isDemoProfileUsername(effectiveUser)) {
            const { demoDevelopmentAnalytics } = await import("../data/demoProfileData");
            return {
                ...demoDevelopmentAnalytics,
                username: effectiveUser,
                githubHandle: githubHandle || effectiveUser,
            };
        }
        const state = getState().developmentAnalytics;
        const existing = state.dataByUser[effectiveUser];
        const lastFetched = state.lastFetchedAtByUser[effectiveUser] || 0;
        const now = Date.now();

        // 15-minute client freshness window unless forced
        if (existing && existing.githubHandle.toLowerCase() === (githubHandle || "").toLowerCase() && !force && now - lastFetched < 15 * 60 * 1000) {
            return existing;
        }

        const token = localStorage.getItem("orbix_token") || localStorage.getItem("token") || "";
        const reqHeaders: Record<string, string> = { "Content-Type": "application/json" };
        if (token) reqHeaders["Authorization"] = `Bearer ${token}`;

        let ghHandle = (githubHandle || "").trim();
        if (!ghHandle && portals) {
            const gh = portals.github || portals.GitHub || portals.Github;
            if (typeof gh === "object" && gh) {
                ghHandle = (gh.username || gh.portal_username || gh.handle || "").trim();
            } else if (typeof gh === "string") {
                ghHandle = gh.trim();
            }
        }

        if (!ghHandle) return rejectWithValue("GitHub connection required");
        let portalsParam = "";
        if (ghHandle) {
            portalsParam += `&githubHandle=${encodeURIComponent(ghHandle)}`;
        }

        const primaryUrl = `/api/portals/development/analytics?username=${encodeURIComponent(effectiveUser)}${force ? "&refresh=true" : ""}${portalsParam}`;

        try {
            const res = await fetch(primaryUrl, {
                headers: reqHeaders,
                signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
            });
            if (res.ok) {
                const data = await res.json();
                if (data.success && typeof data.contributions === "number" && typeof data.repos === "number" && typeof data.stars === "number" && typeof data.followers === "number" && String(data.githubHandle).toLowerCase() === ghHandle.toLowerCase()) {
                    return {
                        username: effectiveUser,
                        githubHandle: data.githubHandle || ghHandle || "",
                        contributions: data.contributions ?? 0,
                        repos: data.repos ?? 0,
                        stars: data.stars ?? 0,
                        followers: data.followers ?? 0,
                        languages: data.languages || [],
                        topRepositories: data.topRepositories || [],
                        mostStarred: data.mostStarred ?? null,
                        latestWork: data.latestWork ?? null,
                        timestamp: data.timestamp || new Date().toISOString(),
                    };
                }
            }
        } catch {
            // fallback to cached or default
        }

        return rejectWithValue("GitHub analytics unavailable. Please retry.");
    }
);

export const developmentAnalyticsSlice = createSlice({
    name: "developmentAnalytics",
    initialState,
    reducers: {
        clearDevelopmentAnalyticsCache: (state, action: PayloadAction<string | undefined>) => {
            const user = action.payload;
            if (user) {
                delete state.dataByUser[user];
                delete state.lastFetchedAtByUser[user];
                delete state.errorByUser[user];
                delete state.loadingByUser[user];
                delete state.requestByUser[user];
            } else {
                state.dataByUser = {};
                state.lastFetchedAtByUser = {};
                state.errorByUser = {};
                state.loadingByUser = {};
                state.requestByUser = {};
            }
            saveStoredDevelopmentAnalytics(state.dataByUser);
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(fetchDevelopmentAnalytics.pending, (state, action) => {
                const user = action.meta.arg.username.trim();
                if (user) {
                    state.requestByUser[user] = action.meta.requestId;
                    state.loadingByUser[user] = true;
                    state.errorByUser[user] = null;
                }
            })
            .addCase(fetchDevelopmentAnalytics.fulfilled, (state, action) => {
                const user = action.meta.arg.username.trim();
                if (user && state.requestByUser[user] === action.meta.requestId) {
                    state.loadingByUser[user] = false;
                    state.dataByUser[user] = action.payload;
                    state.lastFetchedAtByUser[user] = Date.now();
                    state.errorByUser[user] = null;
                    saveStoredDevelopmentAnalytics(state.dataByUser);
                }
            })
            .addCase(fetchDevelopmentAnalytics.rejected, (state, action) => {
                const user = action.meta.arg.username.trim();
                if (user && state.requestByUser[user] === action.meta.requestId) {
                    state.loadingByUser[user] = false;
                    state.errorByUser[user] = action.payload || "Failed to load development analytics";
                }
            });
    },
});

export const { clearDevelopmentAnalyticsCache } = developmentAnalyticsSlice.actions;
export default developmentAnalyticsSlice.reducer;
