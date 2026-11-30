import { useState } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ArrowRight, CircleUserRound, ExternalLink } from "lucide-react";
import type { EducatorPlatformPreview } from "../../../../../shared/educatorPlatforms";
import { OrbixButton } from "../../../components/ui/button/OrbixButton";

export const cardClass = "rounded-2xl border-2 border-black bg-white p-4 shadow-[3px_3px_0px_#000] sm:p-5";
export const linkClass = "font-bold text-black underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4";

export function PrimaryButton({ busy, showArrow = true, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; showArrow?: boolean }) {
    return <button type="submit" {...props} disabled={busy || props.disabled}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-black bg-black px-4 py-2 text-sm font-black text-white shadow-[2px_2px_0px_#000] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 disabled:opacity-65">
        {busy && <img src="/orbix-pixel-loader.svg" alt="" className="h-5 w-5" />}
        {children}{showArrow && !busy && <ArrowRight size={16} aria-hidden="true" />}
    </button>;
}

export function VerificationActions({ children, busy, onCancel }: { children?: ReactNode; busy?: boolean; onCancel?: () => void }) {
    if (!onCancel) return children;

    return <div className={`grid gap-3 border-t border-black/15 pt-4 ${children ? "grid-cols-[auto_minmax(0,1fr)]" : "grid-cols-1"}`}>
        <OrbixButton variant="white" size="lg" fullWidth disabled={busy} onClick={onCancel}
            className="focus-visible:outline-2 focus-visible:outline-offset-2">
            Cancel
        </OrbixButton>
        {children}
    </div>;
}

export function VerificationPrimaryButton({ busy, children, type = "submit", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
    return <OrbixButton {...props} type={type} variant="primary" size="lg" loading={busy} fullWidth
        className="min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 [&_span.truncate]:whitespace-normal">
        {children}
    </OrbixButton>;
}

export function ErrorText({ message }: { message: string }) {
    return message ? <p role="alert" className="rounded-xl border-2 border-rose-700 bg-rose-50 p-3 text-sm font-semibold text-rose-900">{message}</p> : null;
}

export function OpenPlatformLink({ url, label }: { url: string; label: string }) {
    return (
        <a href={url} target="_blank" rel="noreferrer" aria-label={`Open link to ${label} (opens in a new tab)`}
            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border-2 border-black bg-white px-2.5 py-1 text-xs font-bold shadow-[2px_2px_0px_#000] hover:bg-[#FFE566] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
            Open link <ExternalLink size={13} aria-hidden="true" />
        </a>
    );
}

export function ProfilePreview({ profile, verified = false, compact = false }: {
    profile: EducatorPlatformPreview;
    verified?: boolean;
    compact?: boolean;
}) {
    const [failedAvatar, setFailedAvatar] = useState<string>();
    const audience = profile.count === null
        ? profile.countStatus === "hidden" ? `${profile.metric === "followers" ? "Follower" : "Subscriber"} count hidden` : "Audience count unavailable"
        : new Intl.NumberFormat().format(profile.count);

    return <div className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-black bg-[#FAF6EE] p-3 text-sm">
        <div className="flex min-w-0 flex-[1_1_10rem] items-start gap-3">
            {profile.avatar && profile.avatar !== failedAvatar
                ? <img src={profile.avatar} onError={() => setFailedAvatar(profile.avatar ?? undefined)} alt="" referrerPolicy="no-referrer" className="h-12 w-12 shrink-0 rounded-full border-2 border-black object-cover" />
                : <CircleUserRound size={44} className="shrink-0" aria-hidden="true" />}
            <div className="min-w-0">
                <p className="text-xs font-bold uppercase">{verified ? "Ownership verified" : "Profile found"}</p>
                <p className="break-words font-black">{profile.name}</p>
                {profile.handle && (!compact || profile.handle.replace(/^@/, "").toLowerCase() !== profile.name.toLowerCase()) &&
                    <p className="break-words text-xs">{profile.handle}</p>}
                <div className="mt-2"><OpenPlatformLink url={profile.url} label={profile.name} /></div>
            </div>
        </div>
        {(!compact || profile.count !== null) && <div className="ml-auto min-w-[7rem] rounded-lg border-2 border-black bg-[#FFF3BB] px-3 py-2 text-center">
            {profile.count === null ? <p className="max-w-[8rem] text-xs font-semibold">{audience}</p> : <>
                <p className="text-[10px] font-bold uppercase tracking-wide">Total {profile.metric}</p>
                <p className="text-2xl font-black tabular-nums leading-tight sm:text-3xl">{audience}</p>
                {profile.countStatus === "approximate" && <p className="text-[10px] font-medium text-neutral-700">Approximate</p>}
            </>}
        </div>}
        {profile.description && <p className="basis-full whitespace-pre-line break-words text-xs text-neutral-700">{profile.description}</p>}
    </div>;
}
