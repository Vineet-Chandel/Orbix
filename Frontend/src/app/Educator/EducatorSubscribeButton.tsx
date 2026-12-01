import { Check, Plus } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import type { EducatorSubscription } from "../../../../shared/educatorWorkspace";
import { useToast } from "../../context/ToastContext";
import { useAppSelector } from "../../store";
import { useEducatorSubscriptionQuery, useSetEducatorSubscriptionMutation } from "../../store/educatorApi";

const countFormat = new Intl.NumberFormat(undefined, { notation: "compact" });

export function EducatorSubscribeButton({ id, name, initial }: { id: string; name: string; initial?: EducatorSubscription }) {
    const viewer = useAppSelector(state => state.user.isAuthenticated && state.user.user?.accountType !== "club"
        ? state.user.user?.id ?? null : null);
    return <SubscribeControl key={viewer ?? "visitor"} id={id} name={name} viewer={viewer} initial={initial} />;
}

function SubscribeControl({ id, name, viewer, initial }: {
    id: string; name: string; viewer: string | null; initial?: EducatorSubscription;
}) {
    const location = useLocation();
    const navigate = useNavigate();
    const toast = useToast();
    const status = useEducatorSubscriptionQuery({ id, viewer }, { skip: initial !== undefined, refetchOnMountOrArgChange: true });
    const [update, mutation] = useSetEducatorSubscriptionMutation();
    const state = status.currentData ?? initial;
    const subscribed = Boolean(viewer && state?.subscribed);

    function signIn() {
        navigate(`/auth/signin?returnUrl=${encodeURIComponent(location.pathname + location.search)}`);
    }

    async function toggle() {
        if (!viewer) return signIn();
        if (mutation.isLoading) return;
        if (!state) {
            await status.refetch();
            return;
        }
        try {
            await update({ id, viewer, subscribed: !subscribed }).unwrap();
        } catch (error) {
            const failure = error as { status?: number; message?: string };
            if (failure.status === 401 || failure.status === 403) signIn();
            else toast.error(failure.message || "Could not update your subscription. Try again.");
        }
    }

    return <div className="inline-flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={subscribed} aria-label={subscribed ? `Unsubscribe from ${name}` : `Subscribe to ${name}`}
            disabled={mutation.isLoading || Boolean(viewer && status.isFetching && !state)}
            className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border-2 border-black px-3 text-sm font-black focus-visible:outline focus-visible:outline-offset-4 disabled:opacity-60 ${subscribed ? "bg-white hover:bg-neutral-100" : "bg-[#a2ff86] hover:bg-[#8cf374]"}`}
            onClick={() => void toggle()}>
            {subscribed ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
            {viewer && status.isError && !state ? "Retry" : subscribed ? "Subscribed" : "Subscribe"}
        </button>
        {state && <span className="whitespace-nowrap text-xs font-semibold text-neutral-700" aria-live="polite">
            {countFormat.format(state.subscriberCount)} {state.subscriberCount === 1 ? "subscriber" : "subscribers"}
        </span>}
    </div>;
}
