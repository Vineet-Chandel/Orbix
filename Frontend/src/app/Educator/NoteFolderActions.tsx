import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { noteFolderPublicPath } from "../../../../shared/educatorNotes";
import { apiFetch } from "../../api/apiClient";
import { EngagementActionButtons } from "../../components/events/EventActionRow";
import { EventShareModal } from "../../components/events/EventShareModal";
import { useToast } from "../../context/ToastContext";

export const noteFolderApiPath = (id: string) => `/educators/marketplace/folders/${encodeURIComponent(id)}`;
const writeHeaders = { "X-Orbix-Educator": "1" };

export function NoteFolderActions({ folder, listed = true, initialLiked, trackShares = true }: {
    folder: { id: string; name: string; description: string; likeCount: number; shareCount: number };
    listed?: boolean;
    initialLiked?: boolean;
    trackShares?: boolean;
}) {
    const toast = useToast();
    const navigate = useNavigate();
    const [liked, setLiked] = useState(initialLiked ?? false);
    const [loading, setLoading] = useState(initialLiked === undefined && listed);
    const [likeCount, setLikeCount] = useState(folder.likeCount);
    const [shareCount, setShareCount] = useState(folder.shareCount);
    const [liking, setLiking] = useState(false);
    const [shareOpen, setShareOpen] = useState(false);
    const path = noteFolderPublicPath(folder.id);
    const url = typeof window === "undefined" ? path : new URL(path, window.location.origin).href;
    const endpoint = noteFolderApiPath(folder.id);

    useEffect(() => { setShareCount(folder.shareCount); }, [folder.shareCount]);
    useEffect(() => { setLikeCount(folder.likeCount); }, [folder.likeCount]);
    useEffect(() => {
        if (!listed || initialLiked !== undefined) {
            setLoading(false);
            return;
        }
        const controller = new AbortController();
        setLoading(true);
        void apiFetch<{ liked: boolean; likeCount: number; shareCount: number }>(endpoint, { signal: controller.signal })
            .then(result => {
                if (controller.signal.aborted) return;
                setLiked(result.liked);
                setLikeCount(result.likeCount);
                setShareCount(result.shareCount);
            })
            .catch(() => { /* The workspace counts remain available. */ })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [endpoint, initialLiked, listed]);

    async function toggleLike() {
        if (liking || loading) return;
        if (!listed) {
            toast.info("List the folder publicly to enable likes.");
            return;
        }
        setLiking(true);
        const next = !liked;
        setLiked(next);
        setLikeCount(count => Math.max(0, count + (next ? 1 : -1)));
        try {
            const result = await apiFetch<{ liked: boolean; likeCount: number }>(`${endpoint}/like`, {
                method: "POST", headers: writeHeaders, body: JSON.stringify({ liked: next }),
            });
            setLiked(result.liked);
            setLikeCount(result.likeCount);
        } catch (error) {
            setLiked(!next);
            setLikeCount(likeCount);
            const failure = error as { status?: number; message?: string };
            if (failure.status === 401 || failure.status === 403) {
                toast.info("Sign in with a Personal account to like this folder.");
                navigate(`/auth/signin?returnUrl=${encodeURIComponent(path)}`);
            } else toast.error(failure.message || "Could not update the folder like.");
        } finally {
            setLiking(false);
        }
    }

    async function copy() {
        try {
            await navigator.clipboard.writeText(url);
            return true;
        } catch {
            toast.error("Could not copy automatically. Select the folder link to copy it.");
            return false;
        }
    }

    async function share() {
        if (typeof navigator.share !== "function") return copy();
        try {
            await navigator.share({ title: folder.name, url });
        } catch (error) {
            return (error as { name?: string }).name === "AbortError" ? false : copy();
        }
        if (listed && trackShares) {
            try {
                const result = await apiFetch<{ shareCount: number }>(`${endpoint}/share`, {
                    method: "POST", headers: writeHeaders, body: JSON.stringify({ requestId: crypto.randomUUID() }),
                });
                setShareCount(result.shareCount);
            } catch { /* Sharing has already completed on the device. */ }
        }
        return true;
    }

    return <>
        <EngagementActionButtons resource="folder" likeCount={likeCount} likedByViewer={liked} shareCount={shareCount}
            loading={loading} isLiking={liking || loading} onLike={() => void toggleLike()} onShare={() => setShareOpen(true)} />
        {shareOpen && <EventShareModal isOpen onClose={() => setShareOpen(false)} folderUrl={url}
            eventTitle={folder.name} eventSummary={folder.description || undefined} shareCount={shareCount}
            onNativeShare={share} onCopyLink={copy} />}
    </>;
}
