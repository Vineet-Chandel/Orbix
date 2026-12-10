import React from "react";
import { Check, UserPlus } from "lucide-react";
import { OrbixButton, type OrbixButtonProps, type OrbixButtonSize } from "../../ui/button/OrbixButton";
import {
    SLIDER_SHADER_CLASS,
    SLIDER_SHADER_CONFIRM_CLASS,
    SLIDER_SHADER_ICON_CLASS,
} from "./sliderShaderStyles";

export interface SliderShaderProps extends OrbixButtonProps {
    /**
     * Enables the diagonal sliding sheen sweep on hover/focus-visible. Defaults to true.
     */
    shader?: boolean;
    /**
     * Enables the leading icon tilt/scale hover transition. Defaults to true.
     */
    animateIcon?: boolean;
}

/**
 * SliderShader
 *
 * Reusable OrbixButton styled with a diagonal sliding light sheen (`after:`
 * pseudo-element) and optional hover/focus icon tilt-and-scale animation.
 */
export const SliderShader = React.forwardRef<HTMLButtonElement, SliderShaderProps>(
    (
        {
            shader = true,
            animateIcon = true,
            variant = "yellow",
            icon,
            className = "",
            ...props
        },
        ref
    ) => {
        const sheenColorClass = variant === "white" || variant === "ghost" ? "after:bg-black/10" : "after:bg-white/35";
        const shaderClasses = shader ? `${SLIDER_SHADER_CLASS} ${sheenColorClass}` : "";

        const resolvedIcon = icon
            ? animateIcon
                ? (
                    <span className={SLIDER_SHADER_ICON_CLASS} aria-hidden="true">
                        {React.isValidElement(icon)
                            ? icon
                            : React.createElement(icon as React.ComponentType<{ className?: string }>, {
                                className: "size-3.5 stroke-[2.5]",
                            })}
                    </span>
                )
                : icon
            : undefined;

        return (
            <OrbixButton
                ref={ref}
                variant={variant}
                icon={resolvedIcon}
                className={`${shaderClasses} ${className}`.trim()}
                {...props}
            />
        );
    }
);

SliderShader.displayName = "SliderShader";

export const SliderShaderButton = SliderShader;

export interface ConnectButtonProps {
    name: string;
    connecting: boolean;
    requested?: boolean;
    animateConfirmation?: boolean;
    onConnect: () => void;
    size?: OrbixButtonSize;
    className?: string;
    fullWidth?: boolean;
}

/**
 * ConnectButton
 *
 * Reusable connection action powered by SliderShader.
 */
export function ConnectButton({
    name,
    connecting,
    requested,
    animateConfirmation,
    onConnect,
    size = "sm",
    className = "",
    fullWidth = false,
}: ConnectButtonProps) {
    if (requested) {
        return (
            <span
                role="status"
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border-2 border-black bg-white px-3 py-1.5 text-xs font-black text-neutral-600 shadow-[1.5px_1.5px_0px_#000] ${animateConfirmation ? SLIDER_SHADER_CONFIRM_CLASS : ""}`}
            >
                <Check className="size-3.5 stroke-[3] text-emerald-600" aria-hidden="true" />
                Requested
            </span>
        );
    }

    return (
        <SliderShader
            size={size}
            fullWidth={fullWidth}
            variant="yellow"
            icon={<UserPlus aria-hidden="true" className="size-3.5 stroke-[2.5]" />}
            className={className}
            loading={connecting}
            loadingLabel="Connecting..."
            onClick={onConnect}
            title={`Send connection request to ${name}`}
        >
            Connect
        </SliderShader>
    );
}
