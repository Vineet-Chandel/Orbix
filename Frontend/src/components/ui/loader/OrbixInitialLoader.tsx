import React, { useState, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { RefreshCw, ArrowRight } from "lucide-react";
import {
    ToastActionButton,
    ToastReloadButton,
    useOptionalToast,
} from "../../../context/ToastContext";

export interface OrbixInitialLoaderProps {
    message?: string;
    subMessage?: string;
    timeoutMs?: number;
    onTimeout?: () => void;
    onRetry?: () => void;
    onBypass?: () => void;
    className?: string;
    fullscreen?: boolean;
    usePortal?: boolean;
    zIndex?: number | string;
}

/**
 * OrbixInitialLoader
 *
 * Authoritative startup, authentication resolution, and redirection loading screen.
 * Shares the lightweight branded intro with the pre-JavaScript startup screen.
 * Renders full-screen at high z-index via React Portal (by default) to break out of
 * local form containers, panels, or nested stacking contexts.
 */
export const OrbixInitialLoader: React.FC<OrbixInitialLoaderProps> = ({
    message = "Initializing Orbix...",
    timeoutMs = 6000,
    onTimeout,
    onRetry,
    onBypass,
    className = "",
    fullscreen = true,
    usePortal = true,
    zIndex = 99990,
}) => {
    const [hasTimedOut, setHasTimedOut] = useState<boolean>(false);
    const [counter, setCounter] = useState(0);
    const toast = useOptionalToast();
    const loaderToastId = `orbix-initial-loader-${useId()}`;
    const onRetryRef = useRef(onRetry);
    const onBypassRef = useRef(onBypass);
    useEffect(() => {
        onRetryRef.current = onRetry;
        onBypassRef.current = onBypass;
    }, [onRetry, onBypass]);

    useEffect(() => {
        const start = performance.now();
        const timer = window.setInterval(() => {
            const next = Math.min(94, Math.round(94 * (1 - Math.exp(-(performance.now() - start) / 650))));
            setCounter(next);
            if (next === 94) window.clearInterval(timer);
        }, 60);
        return () => window.clearInterval(timer);
    }, []);

    // Lock body scroll when fullscreen loader is active
    useEffect(() => {
        if (!fullscreen || typeof document === "undefined") return;
        const originalOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = originalOverflow;
        };
    }, [fullscreen]);

    useEffect(() => {
        const timer = setTimeout(() => {
            setHasTimedOut(true);
            if (onTimeout) {
                onTimeout();
            }
        }, timeoutMs);

        return () => {
            clearTimeout(timer);
        };
    }, [timeoutMs, onTimeout]);

    useEffect(() => {
        if (!hasTimedOut || !toast) return;
        const retryHandler = onRetryRef.current;
        const bypassHandler = onBypassRef.current;

        toast.warning("Orbix is taking longer than expected.", {
            id: loaderToastId,
            title: "Loading Delayed",
            duration: 0,
            actions: (
                <>
                    {retryHandler ? (
                        <ToastActionButton
                            variant="primary"
                            onClick={() => {
                                toast.dismiss(loaderToastId);
                                retryHandler();
                            }}
                        >
                            <RefreshCw className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                            Try again
                        </ToastActionButton>
                    ) : (
                        <ToastReloadButton />
                    )}
                    {bypassHandler && (
                        <ToastActionButton
                            variant="secondary"
                            onClick={() => {
                                toast.dismiss(loaderToastId);
                                bypassHandler();
                            }}
                        >
                            Continue
                            <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                        </ToastActionButton>
                    )}
                </>
            ),
        });

        return () => {
            toast.dismiss(loaderToastId);
        };
    }, [hasTimedOut, toast, loaderToastId]);

    const loaderContent = (
        <div
            className={`orbix-intro ${fullscreen ? "" : "orbix-intro--contained"} ${className}`}
            style={{ zIndex }}
            role="status"
            aria-live="polite"
            aria-label={message}
        >
            <span className="orbix-intro__counter" aria-hidden="true">{String(counter).padStart(3, '0')}</span>
            <div className="orbix-intro__middle" aria-hidden="true">
                <img className="orbix-intro__pixels" src="/orbix-pixel-loader.svg" width="118" height="118" alt="" />
            </div>
            <div className="orbix-intro__word" aria-hidden="true">
                {'ORBIX'.split('').map(letter => <span key={letter}>{letter}</span>)}
            </div>
        </div>
    );

    if (fullscreen && usePortal && typeof document !== "undefined") {
        return createPortal(loaderContent, document.body);
    }

    return loaderContent;
};

export default OrbixInitialLoader;
