import { createApi, fakeBaseQuery } from "@reduxjs/toolkit/query/react";
import {
    fetchCertificateStats,
    fetchCertificateBatches,
    fetchCertificateHistory,
    fetchCertificateTemplates,
    fetchSystemCertificateTemplates,
    fetchClubCertificateTemplates,
    fetchCertificateTemplateActivity,
    fetchCertificateTemplateRankings,
    fetchCertificateTemplateDiscovery,
    type CertificateDashboardStats,
    type CertificateBatchRecord,
    type CertificateHistoryItem,
    type CertificateTemplateRecord,
    type TemplateListResponse,
    type CertificateTemplateActivity,
    type CertificateTemplateRankings,
    type CertificateTemplateDiscovery,
} from "../api/certificateStudioApi";

export interface ClubCertificateAnalyticsData {
    stats: CertificateDashboardStats;
    batches: CertificateBatchRecord[];
    recentCertificates: CertificateHistoryItem[];
    totalHistoryCount: number;
    fetchedAt: number;
}

const EMPTY_STATS: CertificateDashboardStats = {
    totalCertificatesIssued: 0,
    eventCertificates: 0,
    manualCertificates: 0,
    individualCertificates: 0,
    teamCertificates: 0,
    pendingIssuance: 0,
    failedGenerations: 0,
    revokedCertificates: 0,
};

async function wrapResult<T>(load: () => Promise<T>) {
    try {
        return { data: await load() };
    } catch (error) {
        return {
            error: {
                message: error instanceof Error ? error.message : "Unable to load certificate data.",
            },
        };
    }
}

export const clubCertificatesApi = createApi({
    reducerPath: "clubCertificatesApi",
    baseQuery: fakeBaseQuery<{ message: string }>(),
    keepUnusedDataFor: 300,
    refetchOnMountOrArgChange: 60,
    tagTypes: [
        "CertificateAnalytics",
        "CertificateTemplates",
        "CertificateSystemTemplates",
        "CertificateClubTemplates",
        "CertificateTemplateDiscovery",
        "CertificateTemplateActivity",
        "CertificateTemplateRankings",
    ],
    endpoints: (build) => ({
        getCertificateAnalytics: build.query<ClubCertificateAnalyticsData, string>({
            queryFn: () =>
                wrapResult(async () => {
                    const [statsRes, batchesRes, historyRes] = await Promise.allSettled([
                        fetchCertificateStats(),
                        fetchCertificateBatches(),
                        fetchCertificateHistory({ page: 1, limit: 100, sortBy: "newest" }),
                    ]);

                    if (statsRes.status === "rejected" && batchesRes.status === "rejected") {
                        throw statsRes.reason;
                    }

                    const stats =
                        statsRes.status === "fulfilled" && statsRes.value
                            ? statsRes.value
                            : EMPTY_STATS;
                    const batches =
                        batchesRes.status === "fulfilled" && Array.isArray(batchesRes.value)
                            ? batchesRes.value
                            : [];
                    const recentCertificates =
                        historyRes.status === "fulfilled" && Array.isArray(historyRes.value?.certificates)
                            ? historyRes.value.certificates
                            : [];
                    const totalHistoryCount =
                        historyRes.status === "fulfilled"
                            ? historyRes.value?.pagination?.total ?? recentCertificates.length
                            : recentCertificates.length;

                    return {
                        stats,
                        batches,
                        recentCertificates,
                        totalHistoryCount,
                        fetchedAt: Date.now(),
                    };
                }),
            keepUnusedDataFor: 300,
            providesTags: (_result, _error, clubId) => [
                { type: "CertificateAnalytics", id: clubId },
            ],
        }),

        getSystemCertificateTemplates: build.query<CertificateTemplateRecord[], string>({
            queryFn: (clubId) => wrapResult(() => fetchSystemCertificateTemplates(undefined, clubId)),
            keepUnusedDataFor: 1800,
            providesTags: ["CertificateSystemTemplates"],
        }),

        getClubCertificateTemplates: build.query<CertificateTemplateRecord[], string>({
            queryFn: (clubId) => wrapResult(() => fetchClubCertificateTemplates(undefined, clubId)),
            keepUnusedDataFor: 300,
            providesTags: (_result, _error, clubId) => [
                { type: "CertificateClubTemplates", id: clubId },
            ],
        }),

        getCertificateTemplateActivity: build.query<CertificateTemplateActivity, string>({
            queryFn: (clubId) => wrapResult(() => fetchCertificateTemplateActivity(clubId)),
            keepUnusedDataFor: 180,
            providesTags: (_result, _error, clubId) => [
                { type: "CertificateTemplateActivity", id: clubId },
            ],
        }),

        getCertificateTemplateRankings: build.query<CertificateTemplateRankings, string>({
            queryFn: (clubId) => wrapResult(() => fetchCertificateTemplateRankings(clubId)),
            keepUnusedDataFor: 600,
            providesTags: (_result, _error, clubId) => [
                { type: "CertificateTemplateRankings", id: clubId },
            ],
        }),

        getCertificateTemplates: build.query<TemplateListResponse, string>({
            queryFn: (clubId) => wrapResult(() => fetchCertificateTemplates(undefined, clubId)),
            keepUnusedDataFor: 600,
            providesTags: (_result, _error, clubId) => [
                { type: "CertificateTemplates", id: clubId },
            ],
        }),

        getCertificateTemplateDiscovery: build.query<CertificateTemplateDiscovery, string>({
            queryFn: (clubId) => wrapResult(() => fetchCertificateTemplateDiscovery(clubId)),
            keepUnusedDataFor: 300,
            providesTags: (_result, _error, clubId) => [
                { type: "CertificateTemplateDiscovery", id: clubId },
            ],
        }),
    }),
});

export const {
    useGetCertificateAnalyticsQuery,
    useGetSystemCertificateTemplatesQuery,
    useGetClubCertificateTemplatesQuery,
    useGetCertificateTemplateActivityQuery,
    useGetCertificateTemplateRankingsQuery,
    useGetCertificateTemplatesQuery,
    useGetCertificateTemplateDiscoveryQuery,
    usePrefetch: usePrefetchClubCertificates,
} = clubCertificatesApi;
