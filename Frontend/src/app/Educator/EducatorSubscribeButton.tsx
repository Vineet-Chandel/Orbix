import { Check, LoaderCircle, Plus } from "lucide-react";
import { useId, type CSSProperties } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { EducatorSubscription } from "../../../../shared/educatorWorkspace";
import { useToast } from "../../context/ToastContext";
import { useAppSelector } from "../../store";
import { useEducatorSubscriptionQuery, useSetEducatorSubscriptionMutation } from "../../store/educatorApi";

const countFormat = new Intl.NumberFormat(undefined, { notation: "compact" });
const subscriberCountFormat = new Intl.NumberFormat();
const subscriptionParticles = [
    ["12%", "22%", "-13px", "-10px", "#a2ff86"],
    ["28%", "8%", "-7px", "-12px", "#ffe34a"],
    ["69%", "8%", "6px", "-13px", "#c084fc"],
    ["91%", "25%", "11px", "-10px", "#ffe34a"],
    ["92%", "70%", "12px", "8px", "#a2ff86"],
    ["72%", "92%", "6px", "12px", "#38bdf8"],
    ["30%", "92%", "-5px", "12px", "#c084fc"],
    ["7%", "72%", "-11px", "9px", "#ffe34a"],
];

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
    const countId = useId();
    const status = useEducatorSubscriptionQuery({ id, viewer }, { skip: initial !== undefined, refetchOnMountOrArgChange: true });
    const [update, mutation] = useSetEducatorSubscriptionMutation();
    const state = status.currentData ?? initial;
    const subscribed = Boolean(viewer && state?.subscribed);
    const celebrate = subscribed && mutation.isSuccess && mutation.data.subscribed;
    const label = viewer && status.isError && !state ? "Retry" : subscribed ? "Subscribed" : "Subscribe";
    const Icon = mutation.isLoading ? LoaderCircle : subscribed ? Check : Plus;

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

    return <div className="relative inline-flex">
        <button type="button" aria-pressed={subscribed} aria-label={subscribed ? `Unsubscribe from ${name}` : `Subscribe to ${name}`}
            aria-busy={mutation.isLoading} aria-describedby={state ? countId : undefined}
            disabled={mutation.isLoading || Boolean(viewer && status.isFetching && !state)}
            className={`inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border-2 border-black px-2 text-xs font-black focus-visible:outline focus-visible:outline-offset-2 disabled:opacity-60 sm:gap-1.5 ${subscribed ? "bg-white hover:bg-neutral-100" : "bg-[#a2ff86] hover:bg-[#8cf374]"}`}
            onClick={() => void toggle()}>
            <Icon size={14} aria-hidden="true" className={mutation.isLoading ? "shrink-0 motion-safe:animate-spin" : "shrink-0"} />
            {label}
            {state && <span aria-hidden="true" className="min-w-4 border-l border-black/25 pl-1 font-bold tabular-nums sm:pl-1.5">
                {countFormat.format(state.subscriberCount)}
            </span>}
        </button>
        <span id={countId} className="sr-only" aria-live="polite">
            {state && `${subscriberCountFormat.format(state.subscriberCount)} ${state.subscriberCount === 1 ? "subscriber" : "subscribers"}`}
        </span>
        {celebrate && <span key={mutation.requestId} aria-hidden="true" className="pointer-events-none absolute inset-0 motion-reduce:hidden">
            <span className="absolute inset-0 rounded-xl border-2 border-[#64bc4e] opacity-0 animate-[orbix-subscribe-ring_560ms_ease-out]" />
            {subscriptionParticles.map(([left, top, x, y, backgroundColor]) => <span
                key={left}
                className="absolute size-1.5 rounded-full border border-black/25 opacity-0 animate-[orbix-subscribe-particle_620ms_ease-out]"
                style={{ left, top, backgroundColor, "--burst-x": x, "--burst-y": y } as CSSProperties}
            />)}
        </span>}
    </div>;
}
