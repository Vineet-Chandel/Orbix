import { OrbixRouteErrorCard } from "../../components/ui/error/OrbixErrorBoundary";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { EDUCATOR_PUBLIC_ID, educatorPublicPath } from "../../../../shared/educatorWorkspace";
import { PublicEducatorIdentity } from "./PublicEducatorIdentity";
import { EducatorSubscribeButton } from "./EducatorSubscribeButton";
import { useAppSelector } from "../../store";
import { loadPublicData, initialSeoData } from "../../seo/client";
import { apiFetch } from "../../api/apiClient";
import { WorkspacePanelLoader } from "../../components/ui/loader/WorkspacePanelLoader";

function PublicProfile({ id }: { id: string }) {
    const path = educatorPublicPath(id);
    const [profile, setProfile] = useState(() => initialSeoData(path)?.entity?.educator);
    const [status, setStatus] = useState<number>();
    const [attempt, tryAgain] = useState(0);
    const viewer = useAppSelector(state => state.user.isAuthenticated && state.user.user?.accountType !== "club" ? state.user.user?.id : undefined);
    useEffect(() => {
        let live = true;
        loadPublicData(path).then(result => {
            if (!live) return;
            setProfile(result.data?.entity?.educator);
            setStatus(result.status);
        }).catch(() => { if (live) { setProfile(undefined); setStatus(503); } });
        return () => { live = false; };
    }, [path, attempt]);

    useEffect(() => {
        if (status !== 200 || !profile || !viewer) return;
        void apiFetch(`/educators/public/${id}/visit`, {
            method: "POST", headers: { "X-Orbix-Educator": "1" }, body: "{}",
        }).catch(() => { /* Recording never gates profile reading. */ });
    }, [id, profile, status, viewer]);
    if (profile) return <PublicEducatorIdentity profile={profile}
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
