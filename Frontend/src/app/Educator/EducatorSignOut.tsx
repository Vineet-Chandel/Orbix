import { ToastFeedback } from "../../context/ToastContext";
import { LogOut } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAppDispatch } from "../../store";
import { educatorApi } from "../../store/educatorApi";
import { educatorRequest } from "../../api/educatorApi";
import { useFormTask } from "../../LandingPages/Auth-Pages/Educator/EducatorAuthForms";
import { linkClass } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";

export function useEducatorSignOut() {
    const navigate = useNavigate();
    const dispatch = useAppDispatch();
    const { busy, error, run } = useFormTask();
    const signOut = () =>
        void run(async () => {
            await educatorRequest("/signout", {});
            navigate("/auth/signin?tab=educator", { replace: true });
            dispatch(educatorApi.util.resetApiState());
        });
    return { signOut, busy, error };
}

export function EducatorSignOut() {
    const { signOut, busy, error } = useEducatorSignOut();
    return (
        <>
            <button
                type="button"
                disabled={busy}
                className={`${linkClass} inline-flex items-center gap-2`}
                onClick={signOut}
            >
                <LogOut size={16} aria-hidden="true" /> Sign out
            </button>
            <ToastFeedback message={error} />
        </>
    );
}
