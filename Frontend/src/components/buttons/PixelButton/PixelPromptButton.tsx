import React from "react";
import { Zap } from "lucide-react";
import { PixelButton, type PixelButtonProps } from "./PixelButton";

export interface PixelPromptButtonProps extends PixelButtonProps {
    /**
     * Prompt text to copy when clicked (alias for `copyText`).
     */
    prompt?: string;
}

/**
 * PixelPromptButton
 *
 * Pre-configured PixelButton tailored for prompt generation & clipboard copy:
 * lights up around the pointer, gathers pixels when hovered, ripples out on press,
 * twinkles while writing/generating, copies to clipboard, and swaps in a Check.
 */
export const PixelPromptButton = React.forwardRef<HTMLButtonElement, PixelPromptButtonProps>(
    (
        {
            prompt = "Build a responsive pill button made of animated micro-pixels.",
            copyText,
            children = "Generate & copy prompt",
            color = "blue",
            animation = "sparkle",
            writeDuration = 1.8,
            glowRadius = 72,
            sparkRate = 0.16,
            iconRight,
            ...props
        },
        ref
    ) => {
        const defaultIcon = (
            <Zap className="w-4 h-4 stroke-[2]" aria-hidden="true" />
        );

        return (
            <PixelButton
                ref={ref}
                color={color}
                animation={animation}
                writeDuration={writeDuration}
                glowRadius={glowRadius}
                sparkRate={sparkRate}
                copyText={copyText ?? prompt}
                iconRight={iconRight ?? defaultIcon}
                {...props}
            >
                {children}
            </PixelButton>
        );
    }
);

PixelPromptButton.displayName = "PixelPromptButton";
