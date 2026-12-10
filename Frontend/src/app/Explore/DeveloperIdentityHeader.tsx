import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { RankCrown } from "../../components/leaderboard/RankCrown";
import type { ExploreDeveloper } from "../../utils/profileApi";
import { DEFAULT_AVATAR_URL } from "../../utils/avatarConstants";

export function DeveloperIdentityHeader({ candidate, avatar, menu, rank }: {
    candidate: ExploreDeveloper; avatar: string; menu: ReactNode; rank?: number | null;
}) {
    const resolvedRank = rank !== undefined ? rank : candidate.leaderboardRank;

    return (
        <header className="explore-identity-header">
            <div className="explore-identity-avatar relative">
                <RankCrown rank={resolvedRank} size="sm" />
                <img src={avatar} alt="" referrerPolicy="no-referrer" width={72} height={72}
                    onError={({ currentTarget }) => {
                        if (currentTarget.getAttribute("src") !== DEFAULT_AVATAR_URL) currentTarget.src = DEFAULT_AVATAR_URL;
                    }}
                    className="rounded-2xl border-2 border-black shadow-[2.5px_2.5px_0px_#000]" />
                {candidate.isOpenToWork && <span title="Open to Work" className="absolute -top-1 -right-1 z-10 w-4 h-4 bg-emerald-400 rounded-full border-2 border-black" />}
            </div>
            <div className="explore-identity-text">
                <div className="flex items-start gap-1.5 min-w-0">
                    <h3 className="min-w-0 font-semibold text-base text-black tracking-tight [overflow-wrap:anywhere] group-hover:text-emerald-700 transition-colors">{candidate.displayName}</h3>
                    {Boolean(candidate.isVerifiedCoder) && <span title="Verified Developer (Email OTP Verified)" className="shrink-0 mt-0.5"><ShieldCheck className="w-4 h-4 text-emerald-600" /></span>}
                </div>
                <p className="text-xs font-mono font-bold text-neutral-500 [overflow-wrap:anywhere]">@{candidate.username}</p>
            </div>
            <div className="explore-identity-menu">{menu}</div>
        </header>
    );
}
