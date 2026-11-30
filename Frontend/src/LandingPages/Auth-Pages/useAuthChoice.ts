import { useEffect } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useToast } from "../../context/ToastContext";
import { authParams, parseAccountChoice, type AccountChoiceValue, type PartnerRegistrationType } from "./authChoice";

export function useAuthChoice() {
    const [params, setParams] = useSearchParams();
    const location = useLocation();
    const toast = useToast();
    const choice = parseAccountChoice(params.get("tab"));
    const recovering = ["forgot_password", "forgot-password"].includes(params.get("view") || "");
    const error = params.get("error");
    useEffect(() => {
        if (!error) return;
        toast.error(error, { title: "Authentication Notice" });
        const next = new URLSearchParams(params);
        next.delete("error");
        setParams(next, { replace: true, state: location.state });
    }, [error, params, setParams, toast, location.state]);

    function select(next: AccountChoiceValue, options: { view?: string; replace?: boolean; acceptedRegistration?: PartnerRegistrationType } = {}) {
        setParams(authParams(params, next, options.view), {
            replace: options.replace,
            state: options.acceptedRegistration ? { acceptedRegistration: options.acceptedRegistration } : null,
        });
    }
    return { params, choice, recovering, acceptedRegistration: location.state?.acceptedRegistration, select };
}
