import { AlertCircle, CheckCircle2, Clock, Mail } from "lucide-react";
import type { ReactNode } from "react";

export function PrimaryEmailCard({ email, verified, pending = false, quotaLabel, children, actions }: {
    email?: string;
    verified?: boolean;
    pending?: boolean;
    quotaLabel?: string;
    children?: ReactNode;
    actions?: ReactNode;
}) {
    return (
        <div className="p-5 sm:p-6 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-xl bg-[#FFE566] border-2 border-black flex items-center justify-center text-black shadow-[2px_2px_0px_#000] shrink-0">
                        <Mail className="w-5 h-5 stroke-[2.5]" />
                    </div>
                    <div>
                        <h3 className="text-base sm:text-lg font-semibold text-black">
                            Primary Email Address
                        </h3>
                        <p className="text-xs text-neutral-600 font-medium">
                            Used for account login, cryptographic authentication & security recovery.
                        </p>
                    </div>
                </div>

                {quotaLabel && <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-neutral-100 border-2 border-black text-xs font-black text-neutral-800 shadow-[1px_1px_0px_#000]">
                        {quotaLabel}
                    </span>
                </div>}
            </div>

            {/* Email Address & Verification Pill */}
            <div className="p-4 rounded-xl bg-[#FAF6EE] border-2 border-black space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="space-y-0.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                            Current Active Email
                        </span>
                        <div className="font-mono text-sm sm:text-base font-black text-black break-all">
                            {email ?? "Not set"}
                        </div>
                    </div>

                    {/* Verified / Unverified Pill */}
                    <div>
                        {pending ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border-2 border-black text-xs font-black text-amber-900 shadow-[2px_2px_0px_#000]">
                                <Clock className="w-3.5 h-3.5 stroke-[2.5] animate-pulse" />
                                <span>Pending Email Verification</span>
                            </span>
                        ) : verified ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#a2ff86] border-2 border-black text-xs font-black text-black shadow-[2px_2px_0px_#000]">
                                <CheckCircle2 className="w-3.5 h-3.5 stroke-[2.5]" />
                                <span>Email Verified</span>
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 border-2 border-black text-xs font-black text-rose-900 shadow-[2px_2px_0px_#000]">
                                <AlertCircle className="w-3.5 h-3.5 stroke-[2.5]" />
                                <span>Unverified</span>
                            </span>
                        )}
                    </div>
                </div>
                {children}
            </div>
            {actions}
        </div>
    );
}
