import React from "react";
import { useCampusClubsQuery } from "../../../store/personalDataApi";
import { useAppSelector } from "../../../store";
import { StudentCampusClubsPureView } from "./StudentCampusClubsPureView";

interface StudentCampusClubsViewProps {
    onOpenMobileSidebar?: () => void;
}

export const StudentCampusClubsView: React.FC<StudentCampusClubsViewProps> = ({
    onOpenMobileSidebar,
}) => {
    const { user } = useAppSelector((state) => state.user);

    const { currentData: data, isFetching, error: queryError, refetch: loadClubs } = useCampusClubsQuery(
        {
            userId: user?.id || user?.username || "",
            collegeId: user?.collegeId || user?.college?.id || undefined,
            collegeName:
                user?.college?.officialName ||
                (typeof user?.college === "string" ? user.college : undefined),
        },
        { skip: !user }
    );

    const clubs = data?.clubs || [];
    const collegeData = {
        collegeName: data?.collegeName || user?.college?.officialName || "Your College",
        collegeId: data?.collegeId || user?.collegeId || null,
        collegeCity: data?.collegeCity || user?.college?.city || null,
        collegeState: data?.collegeState || user?.college?.state || null,
        collegeAisheCode: data?.collegeAisheCode || user?.college?.aisheCode || null,
    };
    const loading = !data && isFetching;
    const error = queryError && "message" in queryError ? queryError.message : null;
    const hasNoCollege =
        !user?.collegeId &&
        !user?.college &&
        (!collegeData.collegeName || collegeData.collegeName === "Your College");

    return (
        <StudentCampusClubsPureView
            clubs={clubs}
            collegeData={collegeData}
            hasNoCollege={hasNoCollege}
            loading={loading}
            error={error}
            onRetry={loadClubs}
            onOpenMobileSidebar={onOpenMobileSidebar}
        />
    );
};

export default StudentCampusClubsView;
