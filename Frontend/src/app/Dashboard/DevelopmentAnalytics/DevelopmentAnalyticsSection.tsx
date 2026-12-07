import React, { useEffect, useMemo, useRef } from "react";
import { useAppDispatch, useAppSelector } from "../../../store";
import {
    fetchDevelopmentAnalytics,
    clearDevelopmentAnalyticsCache,
    type DevelopmentAnalyticsData,
} from "../../../store/developmentAnalyticsSlice";
import { LanguagesCard } from "./LanguagesCard";
import { DevelopmentHighlightsCard } from "./DevelopmentHighlightsCard";
import { isDemoProfileUsername, demoDevelopmentAnalytics } from "../../../data/demoProfileData";

interface DevelopmentAnalyticsSectionProps {
    connectedPortals?: Record<string, any>;
    username?: string;
    managed?: boolean;
}

export interface DevelopmentAnalyticsViewProps {
    data?: DevelopmentAnalyticsData | null;
    isLoading?: boolean;
    githubHandle?: string;
}

export const DevelopmentAnalyticsView: React.FC<DevelopmentAnalyticsViewProps> = ({
    data,
    isLoading = false,
    githubHandle = "",
}) => {
    return (
        <section
            aria-label="Development Analytics"
            className="w-full rounded-2xl bg-white border-2 border-black text-black p-3.5 sm:p-6 lg:p-7 shadow-[4px_4px_0px_#000] relative overflow-hidden select-none font-sans"
        >
            <div className="relative z-10">
                {/* Languages (left) & Top Repositories (right) */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6 items-stretch">
                    <div className="flex flex-col min-w-0 h-full">
                        <LanguagesCard languages={data?.languages} isLoading={isLoading} />
                    </div>
                    <div className="flex flex-col min-w-0 h-full xl:border-l xl:border-black/15 xl:pl-6 pt-5 xl:pt-0 border-t xl:border-t-0 border-black/15">
                        <DevelopmentHighlightsCard
                            repositories={data?.topRepositories}
                            githubHandle={data?.githubHandle || githubHandle}
                            isLoading={isLoading}
                        />
                    </div>
                </div>
            </div>
        </section>
    );
};

export const DevelopmentAnalyticsSection: React.FC<DevelopmentAnalyticsSectionProps> = ({
    connectedPortals,
    managed = false,
    username,
}) => {
    const authUser = useAppSelector((state) => state.user.user);
    const effectiveUser = (username || authUser?.username || "").trim();
    const isDemo = isDemoProfileUsername(effectiveUser);
    const dispatch = useAppDispatch();

    const gh = connectedPortals?.github || connectedPortals?.GitHub || connectedPortals?.Github;
    const githubHandle = useMemo(() => {
        if (typeof gh === "object" && gh) {
            const h = (gh.username || gh.portal_username || gh.handle || "").trim();
            if (h) return h.replace(/^https?:\/\/(www\.)?github\.com\//i, "").split("/")[0];
        }
        if (typeof gh === "string" && gh.trim()) {
            return gh.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "").split("/")[0];
        }
        if (effectiveUser && effectiveUser === authUser?.username) {
            if (authUser?.github) {
                const cleaned = authUser.github.replace(/https?:\/\/(www\.)?github\.com\//i, "").replace(/\/.*$/, "").trim();
                if (cleaned) return cleaned;
            }
            if (authUser?.portals?.github?.username) {
                return authUser.portals.github.username.trim();
            }
        }
        return "";
    }, [gh, effectiveUser, authUser]);

    const reduxData = useAppSelector((state) => (effectiveUser ? state.developmentAnalytics.dataByUser[effectiveUser] : undefined));
    const reduxLoading = useAppSelector(
        (state) => (effectiveUser ? (state.developmentAnalytics.loadingByUser[effectiveUser] && !state.developmentAnalytics.dataByUser[effectiveUser]) || false : false)
    );
    const data = isDemo ? demoDevelopmentAnalytics : reduxData;
    const isLoading = isDemo ? false : reduxLoading;

    const prevHandleRef = useRef<string | null>(null);

    useEffect(() => {
        if (managed || !effectiveUser || isDemo) return;

        if (prevHandleRef.current === null) {
            prevHandleRef.current = githubHandle;
            dispatch(
                fetchDevelopmentAnalytics({
                    username: effectiveUser,
                    githubHandle,
                    portals: connectedPortals,
                })
            );
        } else if (prevHandleRef.current !== githubHandle) {
            prevHandleRef.current = githubHandle;
            dispatch(clearDevelopmentAnalyticsCache(effectiveUser));
            dispatch(
                fetchDevelopmentAnalytics({
                    username: effectiveUser,
                    githubHandle,
                    force: true,
                    portals: connectedPortals,
                })
            );
        }
    }, [effectiveUser, githubHandle, connectedPortals, dispatch, isDemo, managed]);

    return (
        <DevelopmentAnalyticsView
            data={data}
            isLoading={isLoading}
            githubHandle={githubHandle}
        />
    );
};
