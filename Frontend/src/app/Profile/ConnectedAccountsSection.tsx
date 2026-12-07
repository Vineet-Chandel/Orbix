import { useMemo } from "react";
import { ShieldCheck } from "lucide-react";
import type { PublicProfilePlatform } from "../../utils/profileApi";
import { getPortalIcon } from "../../utils/portalIcons";
import { getPlatformIcon } from "../../utils/platformLinks";
import {
    resolveConnectedAccounts,
    type ConnectedAccountItem,
    type RawConnectedPortalEntry,
} from "./connectedAccounts";

const PORTAL_ICON_IDS = new Set([
    "leetcode",
    "codeforces",
    "codechef",
    "geeksforgeeks",
    "hackerrank",
    "atcoder",
    "code360",
    "interviewbit",
    "topcoder",
    "hackerearth",
    "cses",
    "github",
    "spoj",
    "medium",
    "substack",
    "kaggle",
    "awsbuildercenter",
    "aws",
]);

function renderAccountLogo(portal: string, className: string) {
    if (PORTAL_ICON_IDS.has(portal)) {
        return getPortalIcon(portal, className);
    }
    return getPlatformIcon(portal, className);
}

function getStatusDescription(account: ConnectedAccountItem): string {
    if (account.isVerified) {
        return `${account.name}${account.username ? ` (@${account.username})` : ""} — Verified account ownership`;
    }
    if (account.ownershipStatus === "REVOKED") {
        return `${account.name}${account.username ? ` (@${account.username})` : ""} — Verification revoked (unverified)`;
    }
    return `${account.name}${account.username ? ` (@${account.username})` : ""} — Unverified account (ownership not verified)`;
}

export interface ConnectedAccountsSectionProps {
    platforms?: PublicProfilePlatform[] | null;
    connectedPortals?: Record<string, RawConnectedPortalEntry> | null;
    className?: string;
}

/**
 * Displays all connected platform accounts as square blocks colored by verification state
 * with each platform logo centered inside. Renders only when at least one account is connected.
 */
export function ConnectedAccountsSection({
    platforms,
    connectedPortals,
    className = "",
}: ConnectedAccountsSectionProps) {
    const accounts = useMemo(
        () => resolveConnectedAccounts(platforms, connectedPortals),
        [platforms, connectedPortals]
    );

    if (accounts.length === 0) {
        return null;
    }

    const verifiedCount = accounts.filter((acc) => acc.isVerified).length;
    const unverifiedCount = accounts.length - verifiedCount;

    return (
        <section
            aria-label="Connected Accounts"
            className={`w-full rounded-2xl bg-white border-2 border-black text-neutral-900 p-3.5 sm:p-6 lg:p-7 shadow-[4px_4px_0px_#000] relative overflow-hidden font-sans ${className}`}
        >
            {/* Header & Verification Color Legend */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b-2 border-black/15">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#FAF6EE] border-2 border-black flex items-center justify-center text-black shadow-[2px_2px_0px_#000] shrink-0">
                        <ShieldCheck className="w-5 h-5 text-black" aria-hidden="true" />
                    </div>
                    <div>
                        <h2 className="text-base sm:text-lg font-semibold text-black tracking-tight flex items-center gap-2">
                            <span>Accounts</span>

                        </h2>
                        <p className="text-xs text-neutral-600 font-bold">
                            Connected platform accounts and ownership verification transparency
                        </p>
                    </div>
                </div>

                {/* Color Legend */}
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[#FAF6EE] border-2 border-black shadow-[1.5px_1.5px_0px_#000] text-xs font-black text-black">
                        <span
                            className="w-3.5 h-3.5 rounded-[4px] bg-[#C7F9B6] border border-black shrink-0"
                            aria-hidden="true"
                        />
                        <span>Verified ({verifiedCount})</span>
                    </div>
                    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[#FECDD3]/40 border-2 border-black shadow-[1.5px_1.5px_0px_#000] text-xs font-black text-black">
                        <span
                            className="w-3.5 h-3.5 rounded-[4px] bg-[#FECDD3] border border-black shrink-0"
                            aria-hidden="true"
                        />
                        <span>Unverified ({unverifiedCount})</span>
                    </div>
                </div>
            </div>

            {/* Square Blocks Grid */}
            <div
                className="pt-5 flex flex-wrap items-start gap-4 sm:gap-5"
                role="list"
                aria-label="Connected platform verification status"
            >
                {accounts.map((account) => {
                    const statusLabel = account.isVerified
                        ? "Verified"
                        : account.ownershipStatus === "REVOKED"
                            ? "Revoked"
                            : "Unverified";
                    const blockBgClass = account.isVerified ? "bg-[#C7F9B6]" : "bg-[#FECDD3]";
                    const statusTextClass = account.isVerified ? "text-emerald-800" : "text-rose-800";
                    const description = getStatusDescription(account);

                    const squareClasses = `w-20 h-20 sm:w-24 sm:h-24 aspect-square rounded-2xl border-2 border-black shadow-[3px_3px_0px_#000] flex items-center justify-center transition-all ${blockBgClass}`;

                    return (
                        <div
                            key={account.portal}
                            role="listitem"
                            className="flex flex-col items-center gap-2 w-20 sm:w-24"
                        >
                            {account.link ? (
                                <a
                                    href={account.link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={description}
                                    aria-label={description}
                                    className={`${squareClasses} hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_#000] active:translate-y-0 active:shadow-[1px_1px_0px_#000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black cursor-pointer`}
                                >
                                    <span className="flex items-center justify-center text-neutral-900">
                                        {renderAccountLogo(account.portal, "w-9 h-9 sm:w-10 sm:h-10")}
                                    </span>
                                </a>
                            ) : (
                                <div
                                    title={description}
                                    aria-label={description}
                                    className={squareClasses}
                                >
                                    <span className="flex items-center justify-center text-neutral-900">
                                        {renderAccountLogo(account.portal, "w-9 h-9 sm:w-10 sm:h-10")}
                                    </span>
                                </div>
                            )}

                            <div className="w-full text-center min-w-0">
                                <span className="block text-xs font-black text-black leading-tight truncate">
                                    {account.name}
                                </span>
                                <span className={`block text-[10px] font-extrabold leading-tight mt-0.5 ${statusTextClass}`}>
                                    {statusLabel}
                                </span>
                            </div>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
