import { AtSign, UserCog } from "lucide-react";

export function UsernameManagementCard({ username, updatedAt, quotaLabel, disabled, description, onChange }: {
    username?: string;
    updatedAt?: string | null;
    quotaLabel: string;
    description: string;
    disabled: boolean;
    onChange: () => void;
}) {
    return (
        <div className="p-5 sm:p-6 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] space-y-5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-xl bg-sky-200 border-2 border-black flex items-center justify-center text-black shadow-[2px_2px_0px_#000] shrink-0">
                        <AtSign className="w-5 h-5 stroke-[2.5]" />
                    </div>
                    <div>
                        <h3 className="text-base sm:text-lg font-semibold text-black">
                            Username Management
                        </h3>
                        <p className="text-xs text-neutral-600 font-medium">
                            {description}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-neutral-100 border-2 border-black text-xs font-black text-neutral-800 shadow-[1px_1px_0px_#000]">
                        {quotaLabel}
                    </span>
                </div>
            </div>

            <div className="p-4 rounded-xl bg-[#FAF6EE] border-2 border-black flex items-center justify-between flex-wrap gap-2">
                <div className="space-y-0.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                        Registered Username
                    </span>
                    <div className="font-mono text-sm sm:text-base font-black text-black">
                        @{username}
                    </div>
                </div>

                {updatedAt && (
                    <span className="text-[11px] font-medium text-neutral-500">
                        Updated: {new Date(updatedAt).toLocaleDateString()}
                    </span>
                )}
            </div>

            <div>
                <button
                    type="button"
                    disabled={disabled}
                    onClick={onChange}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-black text-white hover:bg-neutral-900 border-2 border-black text-xs sm:text-sm font-black uppercase tracking-wider shadow-[3px_3px_0px_#000] hover:shadow-[5px_5px_0px_#000] hover:-translate-y-0.5 active:translate-x-[1px] active:translate-y-[1px] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                    <UserCog className="w-4 h-4 stroke-[2.5]" />
                    <span>Change Username</span>
                </button>
            </div>
        </div>
    );
}
