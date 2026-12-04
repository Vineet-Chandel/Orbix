import { ArrowLeft, Settings } from "lucide-react";
import type { SettingsViewKey } from "./types";

export function isAccountCenterSubview(view: SettingsViewKey) {
    return view === "verify-account" || view === "account-privacy" || view === "password-security" || view === "manage-account";
}

export function SettingsHeader({ description = "Manage your account center, privacy controls, activity history, and platform preferences." }: { description?: string }) {
    return (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b-2 border-black/15">
            <div className="flex items-start gap-3">
                <div className="space-y-1">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FFE566] border-2 border-black text-black font-black text-xs shadow-[2px_2px_0px_#000] uppercase tracking-wider">
                        <Settings className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Settings & Preferences</span>
                    </div>
                    <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-black tracking-tight pt-1">
                        Settings
                    </h1>
                    <p className="text-xs sm:text-sm text-neutral-600 font-bold">
                        {description}
                    </p>
                </div>
            </div>
        </div>
    );
}

export function SettingsBreadcrumbs({ view, label, onSelectView, onOpenSidebar }: {
    view: SettingsViewKey;
    label?: string;
    onSelectView: (view: SettingsViewKey) => void;
    onOpenSidebar?: () => void;
}) {
    return (
        <nav aria-label="Settings breadcrumb" className="flex items-center justify-between gap-3 text-xs font-bold text-neutral-600 pb-2">
            <div className="flex items-center gap-2 flex-wrap">
                {onOpenSidebar && <button
                    type="button"
                    onClick={onOpenSidebar}
                    className="lg:hidden p-2 bg-white text-black rounded-lg border-2 border-black shadow-[2px_2px_0px_#000] hover:bg-neutral-100 cursor-pointer shrink-0"
                    aria-label="Open sidebar"
                >
                    <svg className="w-4 h-4 stroke-[2.5]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <line x1="3" y1="12" x2="21" y2="12" />
                        <line x1="3" y1="6" x2="21" y2="6" />
                        <line x1="3" y1="18" x2="21" y2="18" />
                    </svg>
                </button>}
                <button
                    type="button"
                    onClick={() => onSelectView("hub")}
                    className="hover:text-black hover:underline cursor-pointer flex items-center gap-1 font-black text-black"
                >
                    <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Settings</span>
                </button>
                <span>/</span>
                {isAccountCenterSubview(view) && (
                    <>
                        <button
                            type="button"
                            onClick={() => onSelectView("account-center")}
                            className="hover:text-black hover:underline cursor-pointer"
                        >
                            Account Center
                        </button>
                        <span>/</span>
                    </>
                )}
                <span aria-current="page" className="text-black font-black capitalize">
                    {label ?? view.replace(/-/g, " ")}
                </span>
            </div>
        </nav>
    );
}
