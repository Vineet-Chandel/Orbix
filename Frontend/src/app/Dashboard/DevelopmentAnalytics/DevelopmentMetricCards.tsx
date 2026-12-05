import React from "react";
import type { DevelopmentAnalyticsData } from "../../../store/developmentAnalyticsSlice";

interface DevelopmentMetricCardsProps {
    data?: DevelopmentAnalyticsData | null;
    isLoading?: boolean;
    totalContributionsFallback?: number;
}

export const DevelopmentMetricCards: React.FC<DevelopmentMetricCardsProps> = ({
    data,
    isLoading = false,
    totalContributionsFallback,
}) => {
    const contributions = data?.contributions ?? totalContributionsFallback;
    const repos = data?.repos;
    const stars = data?.stars;
    const followers = data?.followers;

    const metrics = [
        {
            value: contributions?.toLocaleString() ?? "—",
            label: "Contributions",
        },
        {
            value: repos?.toLocaleString() ?? "—",
            label: "Repos",
        },
        {
            value: stars?.toLocaleString() ?? "—",
            label: "Stars",
        },
        {
            value: followers?.toLocaleString() ?? "—",
            label: "Followers",
        },
    ];

    return (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 w-full">
            {metrics.map((metric, idx) => (
                <div
                    key={idx}
                    className="flex flex-col justify-center min-w-0"
                >
                    {isLoading && !data && totalContributionsFallback === undefined ? (
                        <div className="animate-pulse space-y-2 flex flex-col items-center w-full">
                            <div className="h-8 w-16 bg-neutral-200 rounded-lg border border-black/20" />
                            <div className="h-3.5 w-20 bg-neutral-100 rounded" />
                        </div>
                    ) : (
                        <>
                            <span className="text-2xl sm:text-3xl font-semibold text-black tracking-tight tabular-nums block leading-none break-words max-w-full">
                                {metric.value}
                            </span>
                            <span className="text-xs sm:text-sm font-medium text-neutral-600 mt-1.5 break-words">
                                {metric.label}
                            </span>
                        </>
                    )}
                </div>
            ))}
        </div>
    );
};
