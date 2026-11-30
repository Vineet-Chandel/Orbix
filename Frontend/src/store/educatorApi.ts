import type { EducatorAnalytics, EducatorAnalyticsRange, EducatorDirectoryPage, EducatorVisibility, EducatorVisibilityUpdate } from "../../../shared/educatorWorkspace";
import { createApi } from "@reduxjs/toolkit/query/react";
import type { BaseQueryFn } from "@reduxjs/toolkit/query";
import type { EducatorConnectedPlatform, EducatorPlatform, EducatorPlatformPreview, EducatorStatus, RegistrationCapabilities } from "../../../shared/educatorPlatforms";
import { EducatorApiError, educatorRequest } from "../api/educatorApi";

type SavedPlatformPreview = {
    profile: (EducatorPlatformPreview & { syncedAt?: string }) | null;
    refreshFailed?: boolean;
};

const baseQuery: BaseQueryFn<{ path: string; body?: object }, unknown, { status: number; message: string; code?: string }> =
    async ({ path, body }, { signal }) => {
        try { return { data: await educatorRequest(path, body, signal) }; }
        catch (error) {
            return { error: error instanceof EducatorApiError
                ? { status: error.status, message: error.message, code: error.code }
                : { status: 0, message: "Could not reach Orbix. Check your connection and try again." } };
        }
    };

export const educatorApi = createApi({
    reducerPath: "educatorApi",
    baseQuery,
    tagTypes: ["EducatorAccount", "EducatorVisibility", "EducatorPlatformPreview"],
    endpoints: builder => ({
        educatorVisibility: builder.query<EducatorVisibility, void>({
            query: () => ({ path: "/visibility" }), keepUnusedDataFor: 0, providesTags: ["EducatorVisibility"],
        }),
        updateEducatorVisibility: builder.mutation<EducatorVisibility, EducatorVisibilityUpdate & { banner?: File }>({
            query: ({ banner, ...profile }) => {
                if (!banner) return { path: "/visibility", body: profile };
                const form = new FormData();
                form.set("profile", JSON.stringify(profile));
                form.set("banner", banner);
                return { path: "/visibility", body: form };
            },
            invalidatesTags: (_result, error, update) => error ? [] : update.identity ? ["EducatorVisibility", "EducatorAccount"] : ["EducatorVisibility"],
        }),
        educatorAnalytics: builder.query<EducatorAnalytics, EducatorAnalyticsRange>({
            query: days => ({ path: `/analytics?days=${days}` }), keepUnusedDataFor: 0,
        }),
        educatorDirectory: builder.infiniteQuery<EducatorDirectoryPage, string, string | null>({
            query: ({ queryArg: search, pageParam }) => {
                const params = new URLSearchParams();
                if (search) params.set("search", search);
                if (pageParam) params.set("cursor", pageParam);
                const query = params.toString();
                return { path: query ? `/public?${query}` : "/public" };
            },
            infiniteQueryOptions: { initialPageParam: null, getNextPageParam: lastPage => lastPage.nextCursor ?? undefined },
            keepUnusedDataFor: 0,
        }),
        educatorCapabilities: builder.query<RegistrationCapabilities, void>({ query: () => ({ path: "/signup/capabilities" }) }),
        educatorStatus: builder.query<EducatorStatus, void>({
            query: () => ({ path: "/status" }), keepUnusedDataFor: 0, providesTags: ["EducatorAccount"],
        }),
        educatorPreview: builder.query<{ profile: EducatorPlatformPreview | null }, { platform: EducatorPlatform; reference: string }>({
            query: body => ({ path: "/preview", body }), keepUnusedDataFor: 120,
        }),
        educatorPlatforms: builder.query<{ platforms: EducatorConnectedPlatform[] }, void>({
            query: () => ({ path: "/platforms" }), keepUnusedDataFor: 0, providesTags: ["EducatorAccount"],
        }),
        educatorSavedPreview: builder.query<SavedPlatformPreview, string>({
            query: id => ({ path: `/platform/preview?platformId=${encodeURIComponent(id)}` }),
            keepUnusedDataFor: 30,
            providesTags: (_result, _error, id) => ["EducatorAccount", { type: "EducatorPlatformPreview", id }],
        }),
        refreshEducatorPlatform: builder.mutation<SavedPlatformPreview, string>({
            query: platformId => ({ path: "/platform/refresh", body: { platformId } }),
            invalidatesTags: (result, _error, id) => result ? [{ type: "EducatorPlatformPreview", id }] : [],
            async onQueryStarted(platformId, { dispatch, queryFulfilled }) {
                try {
                    const { data } = await queryFulfilled;
                    dispatch(educatorApi.util.updateQueryData("educatorSavedPreview", platformId, () => data));
                } catch { /* The mutation exposes the error and keeps the saved snapshot visible. */ }
            },
        }),
        educatorSessions: builder.query<{ sessions: {createdAt: string; expiresAt: string; current: boolean}[] }, void>({
            query: () => ({ path: "/settings/sessions" }), keepUnusedDataFor: 0,
        }),
    }),
});

export const {
    useEducatorCapabilitiesQuery, useEducatorStatusQuery, useEducatorPreviewQuery,
    useEducatorVisibilityQuery, useUpdateEducatorVisibilityMutation, useEducatorAnalyticsQuery, useEducatorDirectoryInfiniteQuery,
    useEducatorPlatformsQuery, useEducatorSavedPreviewQuery, useRefreshEducatorPlatformMutation, useEducatorSessionsQuery,
} = educatorApi;
