import { OrbixRouteErrorCard } from "../../components/ui/error/OrbixErrorBoundary";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams, useLocation } from "react-router-dom";
import { EDUCATOR_PUBLIC_ID, educatorPublicPath } from "../../../../shared/educatorWorkspace";
import type { PublicCreatorCatalogue } from "../../../../shared/educatorNotes";
import { PublicEducatorIdentity, type CreatorCatalogueState } from "./PublicEducatorIdentity";
import { EducatorSubscribeButton } from "./EducatorSubscribeButton";
import { useAppSelector } from "../../store";
import { loadPublicData, initialSeoData } from "../../seo/client";
import { apiFetch } from "../../api/apiClient";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";

function PublicProfile({ id }: { id: string }) {
    const path = educatorPublicPath(id);
    const { key } = useLocation();
    const [searchParams] = useSearchParams();
    const demo = import.meta.env?.DEV && searchParams.get("demo") === "notes";
    const [profile, setProfile] = useState(() => initialSeoData(path)?.entity?.educator);
    const [status, setStatus] = useState<number>();
    const [attempt, tryAgain] = useState(0);
    const [catalogue, setCatalogue] = useState<CreatorCatalogueState>({ status: "loading" });
    const [catalogueAttempt, retryCatalogue] = useState(0);
    const profileId = profile?.publicId;
    const viewer = useAppSelector(state => state.user.isAuthenticated && state.user.user?.accountType !== "club" ? state.user.user?.id : undefined);
    useEffect(() => {
        let live = true;
        const initial = attempt === 0 ? initialSeoData(path)?.entity?.educator : undefined;
        if (initial) { setProfile(initial); setStatus(200); return () => { live = false; }; }
        loadPublicData(path, 1, attempt === 0 ? key : undefined).then(result => {
            if (!live) return;
            setProfile(result.data?.entity?.educator);
            setStatus(result.status);
        }).catch(() => { if (live) { setProfile(undefined); setStatus(503); } });
        return () => { live = false; };
    }, [path, attempt, key]);

    useEffect(() => {
        if (!profileId) return;
        const controller = new AbortController();
        void apiFetch<PublicCreatorCatalogue>(`/educators/public/${encodeURIComponent(profileId)}/resources`, {
            signal: controller.signal, ...(demo ? { params: { demo: "notes" } } : {}),
        })
            .then(data => { if (!controller.signal.aborted) setCatalogue({ status: "ready", data }); })
            .catch(() => { if (!controller.signal.aborted) setCatalogue({ status: "failed" }); });
        return () => controller.abort();
    }, [profileId, catalogueAttempt, viewer, demo]);

    useEffect(() => {
        if (demo || status !== 200 || !profile || !viewer) return;
        void apiFetch(`/educators/public/${id}/visit`, {
            method: "POST", headers: { "X-Orbix-Educator": "1" }, body: "{}",
        }).catch(() => { /* Recording never gates profile reading. */ });
    }, [id, profile, status, viewer, demo]);
    if (profile) return <PublicEducatorIdentity profile={profile} catalogue={catalogue}
        onRetryCatalogue={() => { setCatalogue({ status: "loading" }); retryCatalogue(value => value + 1); }}
        subscription={<EducatorSubscribeButton id={profile.publicId} name={profile.creatorName} />} />;
    if (status === undefined) return <main className="flex min-h-screen bg-[#FAF6EE]"><WorkspacePanelLoader label="Loading educator profile…" /></main>;
    return <Unavailable unavailable={status === 404} retry={() => { setStatus(undefined); tryAgain(value => value + 1); }} />;
}

function Unavailable({ unavailable, retry }: { unavailable: boolean; retry?: () => void }) {
    return <main className="grid min-h-dvh place-items-center bg-[#FAF6EE] bg-[radial-gradient(#d3cbbe_1.2px,transparent_1.2px)] [background-size:18px_18px]">
        <OrbixRouteErrorCard
            label={unavailable ? "Profile unavailable" : "Profile load interrupted"}
            title={unavailable ? "Educator profile unavailable" : "Could not load educator profile"}
            description={unavailable
                ? "This profile may be private or the link may have changed."
                : "Try loading the profile again, or reload the page."}
            onRetry={unavailable ? undefined : retry}
            onReload={unavailable ? undefined : () => window.location.reload()}
            secondaryAction={<Link to="/" className="inline-flex items-center justify-center rounded-xl border-2 border-black bg-white px-4 py-2.5 text-xs font-black uppercase tracking-wider shadow-[2px_2px_0px_#000] hover:bg-neutral-100">
                Orbix Home
            </Link>}
        />
    </main>;
}

export default function PublicEducatorPage() {
    const { publicId } = useParams();
    return publicId && EDUCATOR_PUBLIC_ID.test(publicId) ? <PublicProfile key={publicId} id={publicId} /> : <Unavailable unavailable />;
}
