import React, { useEffect } from "react";
import { useAppDispatch, useAppSelector, fetchPracticeAnalytics, type PracticeAnalyticsData, type UnifiedBadgesData } from "../../../store";
import { ProblemsSolvedCard } from "./ProblemsSolvedCard";
import { PersonalProblemsSolvedCard } from "./PersonalProblemsSolvedCard";
import { RecentlySolvedCard } from "./RecentlySolvedCard";
import { DsaTopicAnalysisCard } from "./DsaTopicAnalysisCard";
import { TopicStrengthCard } from "./TopicStrengthCard";
import { BadgesCard, BadgesCardView } from "../BadgesCard";
import { isDemoProfileUsername, demoPracticeAnalytics } from "../../../data/demoProfileData";

interface PracticeAnalyticsSectionProps {
    personalDashboard?: boolean;
    connectedPortals?: Record<string, any>;
    username?: string;
}

export interface PracticeAnalyticsViewProps {
    personalDashboard?: boolean;
    data?: PracticeAnalyticsData | null;
    isLoading?: boolean;
    badgesData?: UnifiedBadgesData | null;
    connectedPortals?: Record<string, any>;
    username?: string;
    staticBadges?: boolean;
}

export const PracticeAnalyticsView: React.FC<PracticeAnalyticsViewProps> = ({
    data,
    isLoading = false,
    badgesData,
    connectedPortals,
    username,
    staticBadges = false,
    personalDashboard = false,
}) => {
    return (
        <section
            aria-label="Practice Analytics Section"
            className="w-full rounded-2xl bg-white border-2 border-black text-neutral-900 p-3.5 sm:p-6 lg:p-7 shadow-[4px_4px_0px_#000] relative overflow-hidden select-none font-sans"
        >
            <div className="relative z-10 space-y-5 sm:space-y-6">
                {/* Row 1: Topic strength (left) & Recently solved (right) */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6 items-stretch">
                    <div className="flex flex-col min-w-0 h-full">
                        <TopicStrengthCard data={data} isLoading={isLoading} />
                    </div>
                    <div className="flex flex-col min-w-0 h-full xl:border-l xl:border-black/15 xl:pl-6 pt-5 xl:pt-0 border-t xl:border-t-0 border-black/15">
                        <RecentlySolvedCard data={data} isLoading={isLoading} />
                    </div>
                </div>

                {/* Horizontal divider between Row 1 and Row 2 */}
                <div className="w-full h-px bg-black/15" />

                {/* Row 2: DSA topic analysis (left) & Problems solved (right) */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6 items-stretch">
                    <div className="flex flex-col min-w-0 h-full">
                        <DsaTopicAnalysisCard data={data} isLoading={isLoading} />
                    </div>
                    <div className="flex flex-col min-w-0 h-full xl:border-l xl:border-black/15 xl:pl-6 pt-5 xl:pt-0 border-t xl:border-t-0 border-black/15">
                        {personalDashboard ? <PersonalProblemsSolvedCard data={data} isLoading={isLoading} /> : <ProblemsSolvedCard data={data} isLoading={isLoading} />}
                    </div>
                </div>

                {/* Horizontal divider between Row 2 and Row 3 (Badges) */}
                <div className="w-full h-px bg-black/15" />

                {/* Row 3: Badges Trophy Grid */}
                <div className="w-full pt-1">
                    {staticBadges ? (
                        <BadgesCardView remoteData={badgesData} isLoading={false} embedded={true} />
                    ) : (
                        <BadgesCard
                            connectedPortals={connectedPortals}
                            username={username}
                            embedded={true}
                        />
                    )}
                </div>
            </div>
        </section>
    );
};

export const PracticeAnalyticsSection: React.FC<PracticeAnalyticsSectionProps> = ({
    personalDashboard = false,
    connectedPortals,
    username,
}) => {
    const authUser = useAppSelector((state) => state.user.user);
    const effectiveUser = (username || authUser?.username || "").trim();
    const isDemo = isDemoProfileUsername(effectiveUser);
    const dispatch = useAppDispatch();

    const reduxData = useAppSelector((state) => (effectiveUser ? state.practiceAnalytics.dataByUser[effectiveUser] : undefined));
    const reduxLoading = useAppSelector((state) => (effectiveUser ? (state.practiceAnalytics.loadingByUser[effectiveUser] && !state.practiceAnalytics.dataByUser[effectiveUser]) || false : false));

    const data = isDemo ? demoPracticeAnalytics : reduxData;
    const isLoading = isDemo ? false : reduxLoading;

    useEffect(() => {
        if (!effectiveUser || isDemo) return;
        if (!data && !isLoading) {
            dispatch(fetchPracticeAnalytics({ username: effectiveUser, portals: connectedPortals }));
        }
    }, [effectiveUser, connectedPortals, data, isLoading, dispatch, isDemo]);

    return (
        <PracticeAnalyticsView
            personalDashboard={personalDashboard}
            data={data}
            isLoading={isLoading}
            connectedPortals={connectedPortals}
            username={effectiveUser}
        />
    );
};

export default PracticeAnalyticsSection;
