import { ExternalLink, ShieldCheck } from "lucide-react";

interface PrimaryEmailVerificationCardProps {
    email?: string | null;
    verified: boolean;
    onManageEmail: () => void;
}

export function PrimaryEmailVerificationCard({ email, verified, onManageEmail }: PrimaryEmailVerificationCardProps) {
    return (
        <div className="p-6 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-4">
            <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-[#FFE566] text-black text-xs font-black uppercase border border-black shadow-[1px_1px_0px_#000]">
                        <ShieldCheck className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Account Email Security</span>
                    </div>
                    <h3 className="text-xl font-semibold text-black">
                        Primary Email Verification & Management
                    </h3>
                    <p className="text-xs sm:text-sm text-neutral-600 font-medium">
                        Primary email verification, cryptographic OTP challenges, and 2-step email changes are centrally managed in Manage Accounts.
                    </p>
                </div>
                <span
                    className={`px-3 py-1 rounded-xl text-xs font-black uppercase border-2 border-black shrink-0 shadow-[2px_2px_0px_#000] ${
                        verified
                            ? "bg-[#a2ff86] text-black"
                            : "bg-amber-100 text-amber-900 border-amber-300"
                    }`}
                >
                    {verified ? "Verified" : "Unverified"}
                </span>
            </div>

            <div className="p-4 rounded-xl bg-[#FAF6EE] border-2 border-black flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                    <p className="text-[11px] font-black uppercase text-neutral-500 font-bold">Registered Primary Email</p>
                    <p className="text-sm font-mono font-bold text-black">{email || "No email on record"}</p>
                </div>
                <button
                    type="button"
                    onClick={onManageEmail}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-black text-[#a2ff86] font-black text-xs border-2 border-black shadow-[2px_2px_0px_#000] hover:bg-neutral-900 transition-all cursor-pointer shrink-0"
                >
                    <span>Manage Email in Account Center</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                </button>
            </div>
        </div>
    );
}
