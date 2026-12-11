import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    Building2,
    GraduationCap,
    Trophy,
    ArrowRight,
    BookOpen,
} from "lucide-react";
import { StudentCampusClubsPureView } from "../../../../app/Club/CollegeClubs/StudentCampusClubsPureView";
import { CollegeEventsPureView } from "../../../../app/Events/CollegeEventsPureView";
import {
    SHOWCASE_COLLEGE,
    SHOWCASE_CLUBS,
    SHOWCASE_EVENTS,
} from "./landingShowcaseData";
import type { CollegeEventItem } from "../../../../api/collegeEventsApi";

const SHOWCASE_FRAME_CLASS =
    "w-full rounded-[18px] sm:rounded-[24px] lg:rounded-[30px] bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] border-2 border-black shadow-[8px_8px_0px_#000] relative z-10 flex flex-col justify-between text-neutral-900";

export const ClubsShowcase: React.FC = () => {
    const navigate = useNavigate();
    const defaultCollege = SHOWCASE_COLLEGE;

    const [eventsList, setEventsList] = useState<CollegeEventItem[]>(SHOWCASE_EVENTS);

    const handleToggleHeart = (ev: CollegeEventItem) => {
        setEventsList((prev) =>
            prev.map((item) => {
                if (item.id === ev.id) {
                    const nextLiked = !item.hasLiked;
                    return {
                        ...item,
                        hasLiked: nextLiked,
                        likesCount: nextLiked
                            ? item.likesCount + 1
                            : Math.max(0, item.likesCount - 1),
                    };
                }
                return item;
            })
        );
    };

    const handleSelectEvent = (ev: CollegeEventItem) => {
        navigate(`/college-events/${ev.id}${ev.slug ? `/${ev.slug}` : ""}`);
    };

    const handleApplyEvent = (ev: CollegeEventItem) => {
        navigate(`/college-events/${ev.id}${ev.slug ? `/${ev.slug}` : ""}?action=register`);
    };

    return (
        <section className="relative w-full bg-[#FAF6EE] text-neutral-900 py-16 sm:py-24 px-0 overflow-x-clip font-sans select-none">
            {/* Warm, eye-friendly dot grid matching Orbix platform canvas */}
            <div className="absolute inset-0 bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:20px_20px] pointer-events-none -z-10 opacity-70" />

            {/* SECTION HEADER */}
            <div className="w-[96%] sm:w-[94%] max-w-[1550px] mx-auto mb-12 sm:mb-16 px-4 sm:px-0">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
                    {/* Left Column: Bold Headline & Redirections */}
                    <div className="lg:col-span-6 space-y-6">
                        <h2 className="text-4xl sm:text-6xl md:text-7xl font-semibold text-black tracking-tight leading-[1.08]">
                            Campus clubs &
                            <br />
                            <span className="inline-block mt-3 bg-[#FFE566] text-black px-5 sm:px-8 py-1.5 sm:py-2.5 rounded-2xl font-black -rotate-1 border-2 border-black shadow-[4px_4px_0px_#000]">
                                national events
                            </span>
                        </h2>

                        <p className="text-neutral-700 font-medium text-base sm:text-lg md:text-xl max-w-xl leading-relaxed">
                            Explore verified student chapters, pan-India hackathons, and campus sessions. Connect with leads and discover learning opportunities across institutions.
                        </p>

                        <div className="flex flex-wrap items-center gap-4 pt-2">
                            <Link
                                to="/clubs"
                                className="inline-flex items-center gap-2 text-base sm:text-lg font-black text-black hover:text-neutral-800 transition-colors group cursor-pointer"
                                title="Explore Verified Campus Chapters"
                            >
                                <span className="underline decoration-4 underline-offset-4 decoration-[#FFE566] group-hover:decoration-black">
                                    Explore campus clubs
                                </span>
                                <ArrowRight className="w-5 h-5 text-black group-hover:translate-x-1.5 transition-transform stroke-[2.5]" />
                            </Link>

                            <span className="text-black/30 hidden sm:inline">•</span>

                            <Link
                                to="/docs/college-chapters"
                                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-neutral-600 hover:text-black transition-colors"
                                title="Read College Chapter Documentation"
                            >
                                <BookOpen className="w-3.5 h-3.5" />
                                <span>College Chapter Docs →</span>
                            </Link>
                        </div>
                    </div>

                    {/* Right Column: 3 Feature Cards */}
                    <div className="lg:col-span-6 space-y-4">
                        <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] hover:shadow-[6px_6px_0px_#000] transition-all">
                            <div className="flex items-start gap-4">
                                <div className="w-12 h-12 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center shrink-0 shadow-[2px_2px_0px_#000]">
                                    <Building2 className="w-6 h-6 text-black stroke-[2.5]" />
                                </div>
                                <div className="space-y-1 min-w-0">
                                    <h3 className="text-base sm:text-lg font-semibold text-black tracking-tight">
                                        Campus Clubs &amp; Chapters
                                    </h3>
                                    <p className="text-xs sm:text-sm text-neutral-600 font-medium leading-relaxed">
                                        Explore verified student organizations, technical chapters, and developer societies across institutions.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] hover:shadow-[6px_6px_0px_#000] transition-all">
                            <div className="flex items-start gap-4">
                                <div className="w-12 h-12 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center shrink-0 shadow-[2px_2px_0px_#000]">
                                    <GraduationCap className="w-6 h-6 text-black stroke-[2.5]" />
                                </div>
                                <div className="space-y-1 min-w-0">
                                    <h3 className="text-base sm:text-lg font-semibold text-black tracking-tight">
                                        Pan-India &amp; Campus Events
                                    </h3>
                                    <p className="text-xs sm:text-sm text-neutral-600 font-medium leading-relaxed">
                                        Hands-on community workshops and open national hackathon arenas. Direct RSVPs with live pass synchronization.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] hover:shadow-[6px_6px_0px_#000] transition-all">
                            <div className="flex items-start gap-4">
                                <div className="w-12 h-12 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center shrink-0 shadow-[2px_2px_0px_#000]">
                                    <Trophy className="w-6 h-6 text-black stroke-[2.5]" />
                                </div>
                                <div className="space-y-1 min-w-0">
                                    <h3 className="text-base sm:text-lg font-semibold text-black tracking-tight">
                                        Host as Club Chapter
                                    </h3>
                                    <p className="text-xs sm:text-sm text-neutral-600 font-medium leading-relaxed">
                                        Put your college on the national tech map. Invite leads, publish challenges, and bring thousands of coders to your campus.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* EXACT CLUBS & EVENTS HUB COMPONENTS RENDERED WITH DUMMY DATA */}
            <div className="w-[96%] sm:w-[94%] max-w-[1550px] mx-auto space-y-10 relative z-10">
                <StudentCampusClubsPureView
                    clubs={SHOWCASE_CLUBS}
                    collegeData={{
                        collegeName: defaultCollege.officialName,
                        collegeId: defaultCollege.id,
                        collegeCity: defaultCollege.city,
                        collegeState: defaultCollege.state,
                        collegeAisheCode: defaultCollege.aisheCode,
                    }}
                    disableRemoteModalFetch={true}
                    showcaseContent={true}
                    hideDirectoryControls={true}
                    showBottomIllustration={false}
                    headingAs="h2"
                    sectionClassName={SHOWCASE_FRAME_CLASS}
                />

                <CollegeEventsPureView
                    events={eventsList}
                    collegeName={defaultCollege.officialName}
                    collegeId={defaultCollege.id}
                    staticEngagement={true}
                    hideHubControls={true}
                    onToggleLike={handleToggleHeart}
                    onSelectEvent={handleSelectEvent}
                    onInitiateRegistration={handleApplyEvent}
                    onViewPass={handleApplyEvent}
                    showBottomIllustration={false}
                    headingAs="h2"
                    sectionClassName={SHOWCASE_FRAME_CLASS}
                />
            </div>
        </section>
    );
};

export default ClubsShowcase;
