import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Inbox, Send } from "lucide-react";
import { ConfirmationModal } from "../../components/ConfirmationModal";
import { VerifiedBadge } from "../../components/VerifiedBadge";
import { ProfileCardActionMenu } from "../../components/media/ProfileCardActionMenu";
import { EnlargeableAvatar } from "../../components/media/EnlargeableAvatar";
import { OrbixButton, OrbixLoader } from "../../components/ui/loader";
import { useToast } from "../../context/ToastContext";
import { useAppDispatch, useAppSelector } from "../../store";
import {
    acceptPendingRequestThunk,
    blockUserThunk,
    cancelPendingRequestThunk,
    declinePendingRequestThunk,
    fetchPendingRequestsThunk,
} from "../../store/networkSlice";
import { DEFAULT_AVATAR_URL } from "../../utils/avatarConstants";
import type { PendingRequestItem } from "../../api/relationshipApi";

const requestTabs = [
    { id: "incoming", label: "Received", Icon: Inbox },
    { id: "outgoing", label: "Sent", Icon: Send },
] as const;

type RequestAction = "accept" | "decline" | "withdraw";

const requestActions = {
    accept: acceptPendingRequestThunk,
    decline: declinePendingRequestThunk,
    withdraw: cancelPendingRequestThunk,
};

export function ConnectionRequestsPanel() {
    const dispatch = useAppDispatch();
    const toast = useToast();
    const requests = useAppSelector((state) => state.network.requests);
    const [direction, setDirection] = useState<"incoming" | "outgoing">("incoming");
    const [retryCount, setRetryCount] = useState(0);
    const [busyRequest, setBusyRequest] = useState<string | null>(null);
    const [openMenuId, setOpenMenuId] = useState<string | null>(null);
    const [confirmation, setConfirmation] = useState<{ item: PendingRequestItem; action: "withdraw" | "block" } | null>(null);

    useEffect(() => {
        const task = dispatch(fetchPendingRequestsThunk());
        return () => task.abort();
    }, [dispatch, retryCount]);

    const handleRequest = async (item: PendingRequestItem, action: RequestAction | "block") => {
        if (busyRequest) return;
        setBusyRequest(item.relationshipId);
        try {
            if (action === "block") {
                await dispatch(blockUserThunk({
                    targetUserId: item.userId,
                    reason: "Blocked from connection requests",
                    userPreview: item,
                })).unwrap();
            } else {
                await dispatch(requestActions[action]({
                    relationshipId: item.relationshipId,
                    targetUserId: item.userId,
                    peerUser: item,
                })).unwrap();
            }
            setConfirmation(null);
            toast.success({
                accept: `You are now connected with @${item.username}.`,
                decline: `Request from @${item.username} declined.`,
                withdraw: `Request to @${item.username} withdrawn.`,
                block: `User @${item.username} blocked.`,
            }[action]);
        } catch (error) {
            toast.error(typeof error === "string" ? error : `Could not ${action} the request.`);
        } finally {
            setBusyRequest(null);
        }
    };

    const items = requests[direction];
    const isBlockConfirmation = confirmation?.action === "block";

    return (
        <section aria-label="Connection requests" className="space-y-4">
            <div role="group" aria-label="Request direction" className="flex flex-wrap gap-2">
                {requestTabs.map(({ id, label, Icon }) => (
                    <button
                        key={id}
                        type="button"
                        aria-pressed={direction === id}
                        onClick={() => {
                            setOpenMenuId(null);
                            setDirection(id);
                        }}
                        className={`inline-flex items-center gap-2 rounded-xl border-2 border-black px-4 py-2 text-xs font-black shadow-[2px_2px_0px_#000] focus-visible:outline focus-visible:outline-offset-4 ${direction === id ? "bg-black text-[#a2ff86]" : "bg-white text-black hover:bg-[#FFE566]"}`}
                    >
                        <Icon className="size-4" aria-hidden="true" />
                        {label}
                        <span className="font-mono">{id === "incoming" ? requests.totalIncoming : requests.totalOutgoing}</span>
                    </button>
                ))}
            </div>

            {requests.isLoading ? (
                <div className="flex justify-center py-12"><OrbixLoader size="md" /></div>
            ) : requests.error ? (
                <div className="space-y-3 rounded-2xl border-2 border-black bg-white p-6 text-center shadow-[3px_3px_0px_#000]">
                    <p role="alert" className="text-sm font-bold">{requests.error}</p>
                    <OrbixButton size="sm" variant="black" onClick={() => setRetryCount((count) => count + 1)}>Try again</OrbixButton>
                </div>
            ) : items.length === 0 ? (
                <p className="rounded-2xl border-2 border-black bg-white p-8 text-center text-sm font-black shadow-[3px_3px_0px_#000]">
                    {direction === "incoming" ? "No received requests." : "No sent requests."}
                </p>
            ) : (
                <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {items.map((item) => (
                        <li key={item.relationshipId} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0px_#000]">
                            <div className="flex min-w-0 items-center gap-3">
                                <EnlargeableAvatar
                                    src={(item.photoUrl !== DEFAULT_AVATAR_URL && item.photoUrl) || item.avatarUrl || DEFAULT_AVATAR_URL}
                                    alt={item.displayName}
                                    displayName={item.displayName}
                                    username={item.username}
                                    className="size-12 shrink-0 rounded-xl border-2 border-black object-cover"
                                />
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                        <Link to={`/profile/u/${encodeURIComponent(item.username)}`} className="truncate text-sm font-black hover:underline">
                                            {item.displayName}
                                        </Link>
                                        {item.isVerifiedCoder && <VerifiedBadge size="xs" />}
                                    </div>
                                    <p className="truncate font-mono text-xs font-bold text-neutral-600">@{item.username}</p>
                                    {item.headline && <p className="truncate text-xs font-bold text-neutral-700">{item.headline}</p>}
                                    {item.college && <p className="truncate text-xs text-neutral-600">{item.college}</p>}
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-2" aria-busy={busyRequest === item.relationshipId}>
                                {item.type === "incoming" ? (
                                    <>
                                        <OrbixButton size="sm" variant="black" disabled={!!busyRequest} onClick={() => void handleRequest(item, "accept")}>Accept</OrbixButton>
                                        <OrbixButton size="sm" variant="white" disabled={!!busyRequest} onClick={() => void handleRequest(item, "decline")}>Decline</OrbixButton>
                                    </>
                                ) : (
                                    <OrbixButton size="sm" variant="white" disabled={!!busyRequest} onClick={() => setConfirmation({ item, action: "withdraw" })}>Withdraw</OrbixButton>
                                )}
                                <ProfileCardActionMenu
                                    username={item.username}
                                    open={openMenuId === item.relationshipId}
                                    onOpenChange={(open) => setOpenMenuId(open ? item.relationshipId : null)}
                                    onBlock={() => setConfirmation({ item, action: "block" })}
                                />
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            <ConfirmationModal
                isOpen={!!confirmation}
                title={isBlockConfirmation ? "Block Account" : "Withdraw Connection Request"}
                message={isBlockConfirmation
                    ? `Blocking @${confirmation?.item.username} will cancel the request and stop them from contacting you.`
                    : `Withdraw your connection request to @${confirmation?.item.username}?`}
                confirmLabel={isBlockConfirmation ? "Block Account" : "Withdraw Request"}
                isLoading={!!busyRequest}
                onConfirm={() => { if (confirmation) return handleRequest(confirmation.item, confirmation.action); }}
                onCancel={() => setConfirmation(null)}
            />
        </section>
    );
}
