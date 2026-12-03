import type { MarketplaceCreatorProfile, MarketplaceFolderListing, MarketplaceNoteFilters, MarketplaceNotesPage, PurchasedLibraryFolder } from "../../../../shared/educatorNotes";
import { apiFetch, type ApiFetchOptions } from "../../api/apiClient";
import { educatorApi } from "../../store/educatorApi";

async function catalogueQuery<T>(path: string, signal: AbortSignal, params?: ApiFetchOptions["params"]): Promise<
    { data: T } | { error: { status: number; message: string } }
> {
    try {
        return { data: await apiFetch<T>(path, { signal, params }) };
    } catch (error) {
        return { error: { status: Number((error as { status?: number })?.status) || 0, message: "Couldn’t load the study catalog." } };
    }
}

export const marketplaceQueries = educatorApi.enhanceEndpoints({ addTagTypes: ["PurchasedNotes"] }).injectEndpoints({
    endpoints: builder => ({
        marketplaceNotes: builder.query<MarketplaceNotesPage, MarketplaceNoteFilters & { page: number; viewer: string }>({
            queryFn: ({ page, q, subject, course, format, sort, minPrice, maxPrice, facets }, { signal }) => catalogueQuery<MarketplaceNotesPage>("/educators/marketplace/notes", signal, {
                page, q, subject, course, format, sort, minPrice, maxPrice, facets: facets ? 1 : undefined,
            }),
            keepUnusedDataFor: 60,
        }),
        marketplaceFolders: builder.query<{ folders: MarketplaceFolderListing[] }, MarketplaceNoteFilters | void>({
            queryFn: (params, { signal }) => catalogueQuery<{ folders: MarketplaceFolderListing[] }>("/educators/marketplace/folders", signal, params ? { ...params } : undefined),
            keepUnusedDataFor: 60,
        }),
        marketplaceCreators: builder.query<{ creators: MarketplaceCreatorProfile[] }, void>({
            queryFn: (_arg, { signal }) => catalogueQuery<{ creators: MarketplaceCreatorProfile[] }>("/educators/marketplace/creators", signal),
            keepUnusedDataFor: 60,
        }),
        marketplaceLibrary: builder.query<{ folders: PurchasedLibraryFolder[] }, string>({
            queryFn: (_viewer, { signal }) => catalogueQuery<{ folders: PurchasedLibraryFolder[] }>("/educators/marketplace/library", signal),
            providesTags: ["PurchasedNotes"],
            keepUnusedDataFor: 15,
        }),
        marketplaceLike: builder.mutation<{ liked: boolean; likeCount: number }, { id: string; liked: boolean; viewer: string }>({
            queryFn: async ({ id, liked }, { signal }) => {
                try {
                    return { data: await apiFetch<{ liked: boolean; likeCount: number }>(`/educators/marketplace/notes/${encodeURIComponent(id)}/like`, {
                        signal, method: "POST", headers: { "X-Orbix-Educator": "1" }, body: JSON.stringify({ liked }),
                    }) };
                } catch (error) {
                    return { error: { status: Number((error as { status?: number })?.status) || 0, message: "Couldn’t update your like." } };
                }
            },
            async onQueryStarted({ id, liked, viewer }, { dispatch, getState, queryFulfilled }) {
                const patches = marketplaceQueries.util.selectCachedArgsForQuery(getState(), "marketplaceNotes")
                    .filter(page => page.viewer === viewer)
                    .map(page => dispatch(marketplaceQueries.util.updateQueryData("marketplaceNotes", page, draft => {
                        const item = draft.notes.find(note => note.id === id);
                        if (item) item.liked = liked;
                    })));
                try { await queryFulfilled; } catch { patches.forEach(patch => patch.undo()); }
            },
        }),
    }),
});

export const {
    useMarketplaceNotesQuery, useLazyMarketplaceNotesQuery, useMarketplaceCreatorsQuery, useLazyMarketplaceFoldersQuery, useMarketplaceFoldersQuery, useMarketplaceLikeMutation, useMarketplaceLibraryQuery,
} = marketplaceQueries;
