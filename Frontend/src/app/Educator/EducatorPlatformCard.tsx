import { useToast } from "../../context/ToastContext";
import { Crown, Ellipsis, Eye, EyeOff, Pencil, RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { educatorPlatforms, type EducatorConnectedPlatform, type EducatorPlatform, type EducatorPlatformPreview } from "../../../../shared/educatorPlatforms";
import { OpenPlatformLink } from "../../LandingPages/Auth-Pages/Educator/EducatorFields";
import { EducatorPlatformLogo } from "../../LandingPages/Auth-Pages/Educator/EducatorPlatformLogo";
import { useEducatorSavedPreviewQuery, useRefreshEducatorPlatformMutation, useSetEducatorPlatformVisibilityMutation } from "../../store/educatorApi";
import { WorkspaceAvatar } from "../common/WorkspaceAvatar";

const accents: Partial<Record<EducatorPlatform, string>> = {
    youtube: "bg-[#FFF0F0]", instagram: "bg-[#FFF0F7]", facebook: "bg-[#ECF4FF]",
    twitch: "bg-violet-100",
};

const actionClass = "inline-flex size-10 shrink-0 items-center justify-center rounded-lg border-2 border-black bg-white hover:bg-[#FAF6EE] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60";
const menuActionClass = "flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-left text-sm font-bold hover:bg-[#FAF6EE] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset";

export function EducatorPlatformCard({ account, onEdit, onMakePrimary }: {
    account: EducatorConnectedPlatform;
    onEdit: () => void;
    onMakePrimary: () => void;
}) {
    const [actionsOpen, setActionsOpen] = useState(false);
    const actionsId = useId();
    const actionsRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const editRef = useRef<HTMLButtonElement>(null);
    const preview = useEducatorSavedPreviewQuery(account.id, {
        skip: !account.verifiedAt,
        pollingInterval: account.isPrimary ? undefined : 30_000,
        skipPollingIfUnfocused: true,
        refetchOnFocus: true,
        refetchOnReconnect: true,
    });
    const [refresh, refreshState] = useRefreshEducatorPlatformMutation();
    const profile = preview.currentData?.profile;
    const label = educatorPlatforms[account.platform].label;
    const name = profile?.name || profile?.handle || account.reference;
    const toast = useToast();
    const [setVisibility, visibilityState] = useSetEducatorPlatformVisibilityMutation();
    const isPublic = account.showOnPublicProfile !== false;

    async function toggleVisibility() {
        try {
            await setVisibility({ platformId: account.id, show: !isPublic }).unwrap();
        } catch (error) {
            void toast.handleError(error, "Couldn’t update platform visibility.");
        }
    }

    async function refreshPlatform() {
        try {
            await refresh(account.id).unwrap();
        } catch (error) {
            void toast.handleError(error, "Couldn’t refresh platform details.");
        }
    }

    useEffect(() => {
        if (!actionsOpen) return;
        editRef.current?.focus();

        function dismissOnOutsidePress(event: PointerEvent) {
            if (event.target instanceof Node && !actionsRef.current?.contains(event.target)) {
                setActionsOpen(false);
            }
        }

        document.addEventListener("pointerdown", dismissOnOutsidePress, true);
        return () => document.removeEventListener("pointerdown", dismissOnOutsidePress, true);
    }, [actionsOpen]);

    function closeActions() {
        setActionsOpen(false);
        triggerRef.current?.focus();
    }

    return <EducatorPlatformDisplayCard account={account} profile={profile} raised={actionsOpen} actions={
            <div className="ml-auto flex items-center gap-2">
                <div ref={actionsRef} className="relative"
                    onBlur={event => {
                        if (!event.currentTarget.contains(event.relatedTarget)) setActionsOpen(false);
                    }}
                    onKeyDown={event => {
                        if (actionsOpen && event.key === "Escape") {
                            event.stopPropagation();
                            closeActions();
                        }
                    }}>
                    <button ref={triggerRef} type="button" className={actionClass}
                        aria-label={`${label} platform actions for ${name}`} title="Platform actions"
                        aria-expanded={actionsOpen} aria-controls={actionsId}
                        onClick={() => setActionsOpen(open => !open)}>
                        <Ellipsis size={18} aria-hidden="true" />
                    </button>
                    <div id={actionsId} hidden={!actionsOpen}
                        className="absolute right-0 top-full z-10 mt-2 w-56 max-w-[75vw] rounded-lg border-2 border-black bg-white p-1 shadow-[3px_3px_0px_#000]">
                        <button ref={editRef} type="button" className={menuActionClass} onClick={() => { closeActions(); onEdit(); }}>
                            <Pencil size={16} aria-hidden="true" /> Edit platform
                        </button>
                        {!account.isPrimary && account.verifiedAt && <button type="button" className={menuActionClass}
                            onClick={() => { closeActions(); onMakePrimary(); }}>
                            <Crown size={16} aria-hidden="true" /> Make primary
                        </button>}
                        {!account.isPrimary && account.verifiedAt && <button type="button" className={menuActionClass}
                            disabled={visibilityState.isLoading}
                            onClick={() => { closeActions(); void toggleVisibility(); }}>
                            {isPublic ? <EyeOff size={16} className="shrink-0" aria-hidden="true" /> : <Eye size={16} className="shrink-0" aria-hidden="true" />}
                            {isPublic ? "Do not show on the public profile" : "Show in the public profile"}
                        </button>}
                    </div>
                </div>
                {account.verifiedAt && <button type="button" className={actionClass} aria-label={`Refresh ${label} platform for ${name}`} title="Refresh platform"
                    aria-busy={refreshState.isLoading}
                    disabled={refreshState.isLoading || preview.isFetching} onClick={() => void refreshPlatform()}>
                    <RefreshCw size={16} aria-hidden="true" className={refreshState.isLoading ? "motion-safe:animate-spin" : undefined} />
                </button>}
            </div>
    } notice={!profile && (preview.isError || preview.currentData?.refreshFailed)
        ? "Platform details couldn’t load. Use Refresh to try again." : undefined} />;
}

export function EducatorPlatformDisplayCard({ account, profile, raised, actions, notice }: {
    account: EducatorConnectedPlatform;
    profile?: Omit<EducatorPlatformPreview, "description"> & { syncedAt?: string } | null;
    raised?: boolean;
    actions?: React.ReactNode;
    notice?: string;
}) {
    const label = educatorPlatforms[account.platform].label;
    const url = profile?.url ?? account.canonicalUrl;
    const name = profile?.name || profile?.handle || account.reference;
    const handle = profile?.handle && profile.handle !== name ? profile.handle : null;

    return <article className={`relative isolate flex min-w-0 flex-col gap-3 rounded-2xl border-2 border-black p-3 shadow-[3px_3px_0px_#000] sm:p-4 ${accents[account.platform] ?? "bg-[#FAF6EE]"} ${raised ? "z-10" : ""}`}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center opacity-[0.13] [&>span]:w-1/2 [&>span]:max-w-40">
            <EducatorPlatformLogo platform={account.platform} className="h-auto w-full" />
        </div>
        <header className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-sm font-black">
                {label}
                {account.isPrimary && <span className="inline-flex items-center gap-1 rounded-full border border-black bg-[#FFE566] px-2 py-1 text-xs">
                    <Crown size={14} aria-hidden="true" /> Primary
                </span>}
                {!account.verifiedAt && <span className="rounded-full border border-black bg-white px-2 py-1 text-xs">Unverified</span>}
            </div>
            {actions}
        </header>
        <div className="flex min-w-0 items-center gap-3">
            <WorkspaceAvatar key={profile?.avatar} src={profile?.avatar} />
            <div className="min-w-0">
                <h3 className="break-words text-base font-semibold">{name}</h3>
                {handle && <p className="break-words text-sm">{handle}</p>}
            </div>
        </div>
        <footer className="mt-auto flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
                {url && <OpenPlatformLink url={url} label={name} />}
                {profile?.syncedAt && <time dateTime={profile.syncedAt} className="block text-[11px] text-neutral-600">
                    Last synced {new Date(profile.syncedAt).toLocaleString()}
                </time>}
            </div>
            {profile && <div className="ml-auto rounded-lg border-2 border-black bg-white px-2.5 py-1.5 text-right">
                <p className="text-xs font-bold">Total {profile.metric}</p>
                <p className="text-lg font-black leading-tight tabular-nums">{profile.count?.toLocaleString() ?? (profile.countStatus === "hidden" ? "Hidden" : "—")}</p>
                {profile.countStatus === "approximate" && <p className="text-[11px] text-neutral-600">Approximate</p>}
            </div>}
        </footer>
        {notice && <p className="text-sm text-neutral-700">{notice}</p>}
    </article>;
}
