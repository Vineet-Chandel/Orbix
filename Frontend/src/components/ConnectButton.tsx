import { Check, UserPlus } from "lucide-react";
import { OrbixButton, type OrbixButtonSize } from "./OrbixButton";

export const connectConfirmationClass = "motion-safe:animate-[orbix-connect-confirm_300ms_ease-out]";

export function ConnectButton({ name, connecting, requested, animateConfirmation, onConnect, size = "sm", className = "", fullWidth = false }: {
    name: string;
    connecting: boolean;
    requested?: boolean;
    animateConfirmation?: boolean;
    onConnect: () => void;
    size?: OrbixButtonSize;
    className?: string;
    fullWidth?: boolean;
}) {
    if (requested) {
        return <span role="status" className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border-2 border-black bg-white px-3 py-1.5 text-xs font-black text-neutral-600 shadow-[1.5px_1.5px_0px_#000] ${animateConfirmation ? connectConfirmationClass : ""}`}>
            <Check className="size-3.5 stroke-[3] text-emerald-600" aria-hidden="true" />
            Requested
        </span>;
    }

    return <OrbixButton
        size={size}
        fullWidth={fullWidth}
        variant="yellow"
        icon={<UserPlus aria-hidden="true" className="size-3.5 stroke-[2.5] motion-safe:transition-transform motion-safe:group-hover/connect:-rotate-12 motion-safe:group-hover/connect:scale-125 motion-safe:group-focus-visible/connect:scale-125" />}
        className={`group/connect overflow-hidden after:pointer-events-none after:absolute after:inset-y-0 after:left-0 after:w-1/3 after:-translate-x-[150%] after:-skew-x-12 after:bg-white/35 motion-safe:after:transition-transform motion-safe:after:duration-500 motion-safe:hover:after:translate-x-[380%] motion-safe:focus-visible:after:translate-x-[380%] ${className}`}
        loading={connecting}
        loadingLabel="Connecting..."
        onClick={onConnect}
        title={`Send connection request to ${name}`}
    >
        Connect
    </OrbixButton>;
}
