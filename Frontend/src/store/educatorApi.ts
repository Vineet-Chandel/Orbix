import type { EducatorAnalytics, EducatorAnalyticsRange, EducatorDirectoryPage, EducatorSubscription, EducatorVisibility, EducatorVisibilityUpdate } from "../../../shared/educatorWorkspace";
import { createApi } from "@reduxjs/toolkit/query/react";
import type { BaseQueryFn } from "@reduxjs/toolkit/query";
import type { EducatorConnectedPlatform, EducatorPlatform, EducatorPlatformPreview, EducatorStatus, RegistrationCapabilities } from "../../../shared/educatorPlatforms";
import { EducatorApiError, educatorRequest } from "../api/educatorApi";

type SavedPlatformPreview = {
    profile: (EducatorPlatformPreview & { syncedAt?: string }) | null;
    refreshFailed?: boolean;
};
type UsernameStatus = { username: string; updatedAt: string | null; remaining: number };
type SubscriptionKey = { id: string; viewer: string | null };
type DirectoryKey = { search: string; following: boolean; viewer: string | null };
const subscriptionPath = (id: string) => `/public/${encodeURIComponent(id)}/subscription`;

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
    tagTypes: ["EducatorAccount", "EducatorVisibility", "EducatorPlatformPreview", "EducatorDirectory", "EducatorSubscription", "EducatorUsername"],
    endpoints: builder => ({
        educatorUsername: builder.query<UsernameStatus, void>({
            query: () => ({ path: "/settings/username" }),
            providesTags: ["EducatorUsername"],
            keepUnusedDataFor: 0,
        }),
        updateEducatorUsername: builder.mutation<UsernameStatus, { username: string; currentPassword: string }>({
            query: body => ({ path: "/settings/username", body }),
            invalidatesTags: (result) => result ? ["EducatorUsername", "EducatorAccount", "EducatorDirectory"] : [],
        }),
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
            invalidatesTags: (_result, error, update) => error ? [] : [
                "EducatorVisibility", "EducatorDirectory", ...(update.names ? ["EducatorAccount" as const] : []),
            ],
        }),
        educatorAnalytics: builder.query<EducatorAnalytics, EducatorAnalyticsRange>({
            query: days => ({ path: `/analytics?days=${days}` }), keepUnusedDataFor: 0,
        }),
        educatorDirectory: builder.infiniteQuery<EducatorDirectoryPage, DirectoryKey, string | null>({
            query: ({ queryArg: { search, following }, pageParam }) => {
                const params = new URLSearchParams();
                if (search) params.set("search", search);
                if (following) params.set("following", "true");
                if (pageParam) params.set("cursor", pageParam);
                const query = params.toString();
                return { path: query ? `/public?${query}` : "/public" };
            },
            infiniteQueryOptions: { initialPageParam: null, getNextPageParam: lastPage => lastPage.nextCursor ?? undefined },
            providesTags: (result, _error, key) => ["EducatorDirectory",
                ...(key.following ? [{ type: "EducatorDirectory" as const, id: "subscriptions" }] : []),
                ...(result?.pages.flatMap(page => page.educators.map(profile => ({
                    type: "EducatorSubscription" as const, id: profile.publicId,
                }))) ?? []),
            ],
            keepUnusedDataFor: 0,
        }),
        educatorSubscription: builder.query<EducatorSubscription, SubscriptionKey>({
            query: ({ id }) => ({ path: subscriptionPath(id) }),
            providesTags: (_result, _error, { id }) => [{ type: "EducatorSubscription", id }],
            keepUnusedDataFor: 0,
        }),
        setEducatorSubscription: builder.mutation<EducatorSubscription, SubscriptionKey & { subscribed: boolean }>({
            query: ({ id, subscribed }) => ({ path: subscriptionPath(id), body: { subscribed } }),
            async onQueryStarted({ id, viewer }, { dispatch, getState, queryFulfilled }) {
                try {
                    const { data } = await queryFulfilled;
                    dispatch(educatorApi.util.updateQueryData("educatorSubscription", { id, viewer }, () => data));
                    const directories = educatorApi.util.selectCachedArgsForQuery(getState(), "educatorDirectory");
                    for (const directory of directories) {
                        if (directory.viewer !== viewer) continue;
                        dispatch(educatorApi.util.updateQueryData("educatorDirectory", directory, draft => {
                            for (const page of draft.pages) {
                                const profile = page.educators.find(profile => profile.publicId === id);
                                if (!profile) continue;
                                if (directory.following && !data.subscribed) {
                                    page.educators = page.educators.filter(profile => profile.publicId !== id);
                                } else profile.subscription = data;
                            }
                        }));
                    }
                } catch { /* The button keeps the last confirmed state and reports failed changes. */ }
            },
            invalidatesTags: (result, _error, { id }) => result ? [
                { type: "EducatorSubscription", id }, { type: "EducatorDirectory", id: "subscriptions" },
            ] : [],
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
        setEducatorPlatformVisibility: builder.mutation<{ showOnPublicProfile: boolean }, { platformId: string; show: boolean }>({
            query: body => ({ path: "/settings/platform/visibility", body }),
            async onQueryStarted({ platformId }, { dispatch, queryFulfilled }) {
                try {
                    const { data } = await queryFulfilled;
                    dispatch(educatorApi.util.updateQueryData("educatorPlatforms", undefined, draft => {
                        const platform = draft.platforms.find(entry => entry.id === platformId);
                        if (platform) platform.showOnPublicProfile = data.showOnPublicProfile;
                    }));
                } catch { /* The card reports the failure and keeps the saved preference. */ }
            },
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
    }),
});

export const {
    useEducatorUsernameQuery, useUpdateEducatorUsernameMutation,
    useEducatorCapabilitiesQuery, useEducatorStatusQuery, useEducatorPreviewQuery,
    useEducatorVisibilityQuery, useUpdateEducatorVisibilityMutation, useEducatorAnalyticsQuery, useEducatorDirectoryInfiniteQuery,
    useEducatorPlatformsQuery, useEducatorSavedPreviewQuery, useRefreshEducatorPlatformMutation,
    useSetEducatorPlatformVisibilityMutation, useEducatorSubscriptionQuery, useSetEducatorSubscriptionMutation,
} = educatorApi;
