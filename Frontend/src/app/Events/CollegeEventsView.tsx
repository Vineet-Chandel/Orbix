import { personalDataApi, useCampusEventsQuery } from "../../store/personalDataApi";
import React, { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useToast } from "../../context/ToastContext";
import { useAppDispatch, useAppSelector } from "../../store";
import type { CollegeEventItem } from "../../api/collegeEventsApi";
import { DynamicEventRegistrationModal } from "./DynamicEventRegistrationModal";
import { CollegeEventDetailView } from "./CollegeEventDetailView";
import { primeEventEngagementCache } from "../../hooks/useEventEngagement";
import { CollegeRestrictionModal } from "../../components/CollegeRestrictionModal";
import {
    CollegeEventsPureView,
    checkEventIsRegistrationClosed,
} from "./CollegeEventsPureView";

interface CollegeEventsViewProps {
    onOpenMobileSidebar?: () => void;
}

export const CollegeEventsView: React.FC<CollegeEventsViewProps> = ({
    onOpenMobileSidebar,
}) => {
    const toast = useToast();
    const { user } = useAppSelector((state) => state.user);

    const dispatch = useAppDispatch();
    const scope = {
        userId: user?.id || user?.username || "",
        collegeId: user?.collegeId || user?.college?.id || undefined,
        collegeName:
            user?.college?.officialName ||
            (typeof user?.college === "string" ? user.college : undefined),
    };
    const { currentData: data, isFetching, error: queryError } = useCampusEventsQuery(scope, { skip: !user });
    const events = data?.events || [];
    const collegeName = data?.collegeName || scope.collegeName || "Your College";
    const hasNoCollege = !user?.collegeId && !user?.college && (!data?.collegeName || data?.collegeName === "Your College");
    const loading = !data && isFetching;

    useEffect(() => {
        if (data) primeEventEngagementCache(data.events || []);
    }, [data]);
    useEffect(() => {
        if (queryError) toast.error("Could not load campus events.");
    }, [queryError]);

    // Modal state for registration & restriction
    const [selectedEventForModal, setSelectedEventForModal] = useState<CollegeEventItem | null>(null);
    const [restrictedEvent, setRestrictedEvent] = useState<CollegeEventItem | null>(null);

    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const location = useLocation();
    const params = useParams<{ eventId?: string; slug?: string }>();

    const activeEventId = params.eventId || searchParams.get("eventId") || searchParams.get("event") || null;

    // Normalize legacy query param ?eventId=... to canonical route /college-events/:eventId
    useEffect(() => {
        const queryEventId = searchParams.get("eventId") || searchParams.get("event");
        if (queryEventId && !params.eventId) {
            const action = searchParams.get("action");
            const extra = action ? `?action=${action}` : "";
            navigate(`/college-events/${queryEventId}${extra}`, { replace: true });
        }
    }, [searchParams, params.eventId, navigate]);

    const handleInitiateRegistration = (ev: CollegeEventItem) => {
        if (!user) {
            const redirectUrl = `/college-events?eventId=${ev.id}`;
            navigate(`/auth/signin?redirect=${encodeURIComponent(redirectUrl)}`);
            return;
        }

        const userCollegeId = user?.collegeId || user?.college?.id;
        const userCollegeName = user?.college?.officialName || (typeof user?.college === "string" ? user.college : "");

        const isSameCollege =
            (ev.collegeId && userCollegeId && String(ev.collegeId).trim().toLowerCase() === String(userCollegeId).trim().toLowerCase()) ||
            (ev.collegeName && userCollegeName && ev.collegeName.trim().toLowerCase() === userCollegeName.trim().toLowerCase());

        const isEligible = ev.scope === "PAN_INDIA" || isSameCollege;

        if (!isEligible) {
            setRestrictedEvent(ev);
            return;
        }

        if (checkEventIsRegistrationClosed(ev)) {
            toast.error("Registration deadline has passed for this event. Applications are no longer accepted.");
            return;
        }

        setSelectedEventForModal(ev);
    };

    if (activeEventId) {
        const foundEvent = events.find((e) => e.id === activeEventId || e.slug === activeEventId) || null;
        return (
            <section
                aria-label="College Event Details"
                className="flex-1 w-full min-h-0 bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px] rounded-2xl border-2 border-black shadow-[6px_6px_0px_#000] overflow-y-auto scrollbar-none p-4 sm:p-6 lg:p-8"
            >
                <CollegeEventDetailView
                    eventId={activeEventId}
                    initialEvent={foundEvent}
                    onBack={() => navigate("/college-events")}
                    onOpenMobileSidebar={onOpenMobileSidebar}
                />
            </section>
        );
    }

    return (
        <CollegeEventsPureView
            events={events}
            collegeName={collegeName}
            collegeId={user?.collegeId || user?.college?.id}
            hasNoCollege={hasNoCollege}
            loading={loading}
            onOpenMobileSidebar={onOpenMobileSidebar}
            onSelectEvent={(ev) => navigate(`/college-events/${ev.id}${ev.slug ? `/${ev.slug}` : ""}`)}
            onInitiateRegistration={handleInitiateRegistration}
            onViewPass={(ev) => setSelectedEventForModal(ev)}
            extraModals={
                <>
                    <DynamicEventRegistrationModal
                        isOpen={Boolean(selectedEventForModal)}
                        onClose={() => {
                            setSelectedEventForModal(null);
                            if (searchParams.has("action") || searchParams.has("register")) {
                                const newParams = new URLSearchParams(searchParams);
                                newParams.delete("action");
                                newParams.delete("register");
                                const searchStr = newParams.toString();
                                navigate(
                                    { pathname: location.pathname, search: searchStr ? `?${searchStr}` : "" },
                                    { replace: true }
                                );
                            }
                        }}
                        event={selectedEventForModal}
                        onSuccess={(updated) => {
                            dispatch(personalDataApi.util.invalidateTags(["Applications"]));
                            dispatch(
                                personalDataApi.util.updateQueryData("campusEvents", scope, (cached) => {
                                    cached.events = cached.events.map((event) => (event.id === updated.id ? updated : event));
                                })
                            );
                        }}
                    />

                    <CollegeRestrictionModal
                        isOpen={Boolean(restrictedEvent)}
                        onClose={() => setRestrictedEvent(null)}
                        eventTitle={restrictedEvent?.title || "Campus Event"}
                        eventCollegeName={restrictedEvent?.collegeName || "Host Campus"}
                        userCollegeName={
                            user?.college?.officialName ||
                            (typeof user?.college === "string" ? user.college : "") ||
                            "Not Linked"
                        }
                        hostClubName={restrictedEvent?.clubName}
                    />
                </>
            }
        />
    );
};

export default CollegeEventsView;
