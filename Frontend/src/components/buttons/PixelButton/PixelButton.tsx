import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Sparkles, X } from "lucide-react";
import { resolvePixelPalette, type PixelButtonColor } from "./pixelButtonThemes";
import {
    MAX_TRAIL,
    PIXEL_BUTTON_ANIMATIONS,
    clamp,
    createInitialSimulation,
    rebuildPixelGrid,
    renderPixelFrame,
    type PixelButtonAnimation,
    type PixelRenderConfig,
} from "./pixelButtonEngine";

export { PIXEL_BUTTON_ANIMATIONS, type PixelButtonAnimation };

export type PixelButtonSize = "xs" | "sm" | "md" | "lg" | "nav" | "tag";
export type PixelButtonSurface = "glossy" | "brutal";
export type PixelButtonRounded = "full" | "xl";
export type PixelButtonCopyState = "idle" | "writing" | "copied" | "error";

export interface PixelButtonProps
    extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "color"> {
    /**
     * Color theme preset ("blue", "green", "red", "yellow", "black", "purple",
     * "orange", "cyan", "pink", "lime", "white") or any custom hex ("#2B5CFD").
     * Defaults to "blue".
     */
    color?: PixelButtonColor;

    /**
     * Background pixel animation style.
     * Every mode also lights up around the pointer, gathers pixels near the pointer
     * when stationary inside, and ripples outward on press.
     * Defaults to "sparkle".
     */
    animation?: PixelButtonAnimation;

    /**
     * Surface framing style:
     * - "glossy": Pill bevel & soft ambient shadow (matches Pixel Prompt Button showcase)
     * - "brutal": Orbix 2px black border & crisp hard shadow
     * Defaults to "glossy".
     */
    surface?: PixelButtonSurface;

    /**
     * Button size preset. Defaults to "md".
     */
    size?: PixelButtonSize;

    /**
     * Border radius preset for the button frame and pixel canvas layer. Defaults to "full".
     */
    rounded?: PixelButtonRounded;

    /**
     * Tiny pixel cell size in CSS pixels. Defaults to 4.
     */
    pixelSize?: number;

    /**
     * Gap between pixel cells in CSS pixels. Defaults to 1.
     */
    pixelGap?: number;

    /**
     * Radius in CSS pixels around the pointer where pixels illuminate. Defaults to 72.
     */
    glowRadius?: number;

    /**
     * Ambient pixel spark intensity (0 to 1). Defaults to 0.16.
     */
    sparkRate?: number;

    /**
     * When true, staying stationary inside the button attracts pixels to gather
     * around the cursor. Defaults to true.
     */
    gatherOnStay?: boolean;

    /**
     * When true, hovering/hitting or pressing the pill triggers a tactile left-and-right
     * elastic squash-and-stretch animation (respects prefers-reduced-motion). Defaults to true.
     */
    squashOnHit?: boolean;

    /**
     * Forces twinkling pixel animation (for active/loading/writing states).
     */
    twinkling?: boolean;

    /**
     * External loading state (keeps button non-interactive and activates pixel twinkle).
     */
    loading?: boolean;

    /**
     * Optional leading slot (avatar, icon, badge).
     */
    iconLeft?: React.ReactNode;

    /**
     * Optional trailing slot (arrow, sparkle). Automatically swaps to a Check / X icon
     * during clipboard copy feedback unless `disableStatusIconSwap` is set.
     */
    iconRight?: React.ReactNode;

    /**
     * Expand to 100% of parent width.
     */
    fullWidth?: boolean;

    /**
     * Optional text or async generator for prompt/clipboard mode.
     * When provided, clicking twinkles during writing, copies to clipboard, and swaps in a Check.
     */
    copyText?: string | (() => string | Promise<string>);

    /**
     * Async/sync prompt generator alias (same behavior as function `copyText`).
     */
    onGeneratePrompt?: () => string | Promise<string>;

    /**
     * Duration in seconds to twinkle while writing/preparing the prompt before copying.
     * Defaults to 0.85 when `onGeneratePrompt` is provided, or 0 when static `copyText` is used.
     */
    writeDuration?: number;

    /**
     * Duration in seconds to display the copied Check confirmation. Defaults to 2.0.
     */
    copiedDuration?: number;

    /**
     * Optional label override while writing a prompt.
     */
    writingLabel?: React.ReactNode;

    /**
     * Optional label override after copying to clipboard.
     */
    copiedLabel?: React.ReactNode;

    /**
     * Keep custom `iconRight` instead of swapping to Check / X on copy completion.
     */
    disableStatusIconSwap?: boolean;

    /**
     * Called when clipboard copy succeeds.
     */
    onCopySuccess?: (text: string) => void;

    /**
     * Called when clipboard copy fails.
     */
    onCopyError?: (error: unknown) => void;
}

const SIZE_CLASSES: Record<PixelButtonSize, string> = {
    xs: "min-h-[28px] px-3 py-1 gap-1.5 text-[11px] font-bold",
    sm: "min-h-[32px] px-3.5 py-1.5 gap-1.5 text-xs font-bold",
    md: "min-h-[40px] px-4.5 py-2 gap-2 text-sm font-semibold",
    lg: "min-h-[44px] px-5.5 py-2.5 gap-2.5 text-base font-semibold",
    nav: "min-h-[34px] sm:min-h-[36px] lg:min-h-[40px] py-1 gap-2 sm:gap-2.5 lg:gap-3 text-xs lg:text-sm font-black",
    tag: "min-h-[34px] px-2.5 py-1.5 gap-1.5 text-xs font-black",
};

const ROUNDED_CLASSES: Record<PixelButtonRounded, string> = {
    full: "rounded-full",
    xl: "rounded-xl",
};

let lastLiveAnnouncement = "";

function legacyCopyText(text: string): boolean {
    if (typeof document === "undefined") return false;
    const previousFocus = document.activeElement as HTMLElement | null;
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.cssText =
        "position:fixed;inset-block-start:0;inset-inline-start:0;opacity:0;pointer-events:none;";
    document.body.append(field);
    field.select();
    try {
        return document.execCommand("copy");
    } catch {
        return false;
    } finally {
        field.remove();
        previousFocus?.focus?.({ preventScroll: true });
    }
}

async function copyStringToClipboard(text: string): Promise<void> {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return;
        } catch {
            if (legacyCopyText(text)) return;
            throw new Error("Clipboard write rejected");
        }
    }
    if (!legacyCopyText(text)) {
        throw new Error("Clipboard API unavailable");
    }
}

/**
 * PixelButton
 *
 * Pill button backed by an interactive 60fps micro-pixel canvas engine:
 * - Tiny pixel grid that illuminates smoothly around the pointer
 * - Multiple selectable background animation modes (sparkle, gather, wave, matrix, aurora, orbit)
 * - Pixels visibly drift and gather near the pointer when resting inside
 * - Radial pixel ripple expanding from click/tap or keyboard press coordinates
 * - Full color spectrum (blue, green, red, yellow, black, purple, orange, cyan, pink, lime, white, or any hex)
 * - Built-in optional prompt generation, clipboard copy, and Check swap with accessible live announcement
 */
export const PixelButton = React.forwardRef<HTMLButtonElement, PixelButtonProps>(
    (
        {
            color = "blue",
            animation = "sparkle",
            surface = "glossy",
            size = "md",
            rounded = "full",
            pixelSize = 4,
            pixelGap = 1,
            glowRadius = 72,
            sparkRate = 0.16,
            gatherOnStay = true,
            squashOnHit = true,
            twinkling = false,
            loading = false,
            iconLeft,
            iconRight,
            fullWidth = false,
            copyText,
            onGeneratePrompt,
            writeDuration,
            copiedDuration = 2.0,
            writingLabel,
            copiedLabel,
            disableStatusIconSwap = false,
            onCopySuccess,
            onCopyError,
            children,
            className = "",
            disabled = false,
            type = "button",
            onClick,
            onPointerEnter,
            onPointerMove,
            onPointerLeave,
            onPointerDown,
            style,
            ...rest
        },
        forwardedRef
    ) => {
        const buttonRef = useRef<HTMLButtonElement | null>(null);
        const canvasRef = useRef<HTMLCanvasElement | null>(null);
        const statusId = useId();

        const setMergedRef = useCallback(
            (node: HTMLButtonElement | null) => {
                buttonRef.current = node;
                if (typeof forwardedRef === "function") {
                    forwardedRef(node);
                } else if (forwardedRef) {
                    forwardedRef.current = node;
                }
            },
            [forwardedRef]
        );

        const palette = useMemo(() => resolvePixelPalette(color), [color]);
        const hasCopyMode = copyText !== undefined || onGeneratePrompt !== undefined;
        const [copyState, setCopyState] = useState<PixelButtonCopyState>("idle");
        const [liveMessage, setLiveMessage] = useState("");

        const copyVersionRef = useRef(0);
        const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
        const writeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
        const squashAnimRef = useRef<Animation | null>(null);
        const lastSquashAtRef = useRef(0);
        const edgeZoneRef = useRef<"left" | "middle" | "right">("middle");

        useEffect(() => {
            return () => {
                copyVersionRef.current += 1;
                if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
                if (writeTimerRef.current) clearTimeout(writeTimerRef.current);
                squashAnimRef.current?.cancel();
            };
        }, []);

        const announceStatus = useCallback((rawMessage: string) => {
            let msg = rawMessage;
            if (msg === lastLiveAnnouncement) {
                msg += "\u00A0";
            }
            lastLiveAnnouncement = msg;
            setLiveMessage("");
            if (typeof requestAnimationFrame === "function") {
                requestAnimationFrame(() => setLiveMessage(msg));
            } else {
                setLiveMessage(msg);
            }
        }, []);

        const effectiveTwinkling = Boolean(twinkling || loading || copyState === "writing");
        const isBusy = Boolean(loading || copyState === "writing");
        const isDisabled = Boolean(disabled || loading);

        const simRef = useRef(createInitialSimulation());
        const configRef = useRef<PixelRenderConfig>({
            palette,
            animation,
            pixelSize: Math.max(2, pixelSize),
            pixelGap: Math.max(0, pixelGap),
            glowRadius: Math.max(20, glowRadius),
            sparkRate: clamp(sparkRate, 0, 1),
            gatherOnStay,
            twinkling: effectiveTwinkling,
            copiedBoost: copyState === "copied" ? 0.22 : 0,
        });

        configRef.current = {
            palette,
            animation,
            pixelSize: Math.max(2, pixelSize),
            pixelGap: Math.max(0, pixelGap),
            glowRadius: Math.max(20, glowRadius),
            sparkRate: clamp(sparkRate, 0, 1),
            gatherOnStay,
            twinkling: effectiveTwinkling,
            copiedBoost: copyState === "copied" ? 0.22 : 0,
        };

        const rafIdRef = useRef<number | null>(null);

        const stopLoop = useCallback(() => {
            if (rafIdRef.current !== null && typeof cancelAnimationFrame === "function") {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
        }, []);

        const drawStatic = useCallback(() => {
            const canvas = canvasRef.current;
            if (!canvas || typeof performance === "undefined") return;
            renderPixelFrame(simRef.current, canvas, configRef.current, performance.now(), true);
        }, []);

        const ensureLoop = useCallback(() => {
            if (typeof window === "undefined") return;
            const canvas = canvasRef.current;
            const sim = simRef.current;
            if (!canvas) return;

            if (sim.reducedMotion || !sim.isVisible || !sim.isDocumentVisible) {
                stopLoop();
                drawStatic();
                return;
            }
            if (rafIdRef.current !== null) return;

            const tick = (now: number) => {
                const activeCanvas = canvasRef.current;
                if (!activeCanvas) {
                    rafIdRef.current = null;
                    return;
                }
                const keepGoing = renderPixelFrame(simRef.current, activeCanvas, configRef.current, now, false);
                if (keepGoing) {
                    rafIdRef.current = requestAnimationFrame(tick);
                } else {
                    rafIdRef.current = null;
                }
            };

            sim.lastFrameTime = performance.now();
            rafIdRef.current = requestAnimationFrame(tick);
        }, [drawStatic, stopLoop]);

        useEffect(() => {
            if (typeof window === "undefined") return;
            const btn = buttonRef.current;
            const canvas = canvasRef.current;
            if (!btn || !canvas) return;

            const sim = simRef.current;
            const reducedQuery =
                typeof window.matchMedia === "function"
                    ? window.matchMedia("(prefers-reduced-motion: reduce)")
                    : null;

            const syncLoopState = () => {
                sim.reducedMotion = Boolean(reducedQuery?.matches);
                sim.isDocumentVisible = typeof document !== "undefined" ? !document.hidden : true;
                if (sim.reducedMotion || !sim.isVisible || !sim.isDocumentVisible) {
                    stopLoop();
                    drawStatic();
                } else {
                    ensureLoop();
                }
            };

            const measureCanvasBox = () => ({
                width: canvas.clientWidth || btn.clientWidth,
                height: canvas.clientHeight || btn.clientHeight,
            });

            const initialBox = measureCanvasBox();
            rebuildPixelGrid(sim, canvas, initialBox.width, initialBox.height, configRef.current);
            syncLoopState();

            let resizeObserver: ResizeObserver | null = null;
            if (typeof ResizeObserver !== "undefined") {
                resizeObserver = new ResizeObserver(() => {
                    const { width: nextW, height: nextH } = measureCanvasBox();
                    if (nextW !== sim.width || nextH !== sim.height) {
                        rebuildPixelGrid(sim, canvas, nextW, nextH, configRef.current);
                        syncLoopState();
                    }
                });
                resizeObserver.observe(btn);
            }

            let intersectionObserver: IntersectionObserver | null = null;
            if (typeof IntersectionObserver !== "undefined") {
                intersectionObserver = new IntersectionObserver((entries) => {
                    const entry = entries[0];
                    sim.isVisible = entry ? entry.isIntersecting : true;
                    syncLoopState();
                });
                intersectionObserver.observe(btn);
            }

            document.addEventListener("visibilitychange", syncLoopState);
            reducedQuery?.addEventListener?.("change", syncLoopState);

            return () => {
                stopLoop();
                resizeObserver?.disconnect();
                intersectionObserver?.disconnect();
                document.removeEventListener("visibilitychange", syncLoopState);
                reducedQuery?.removeEventListener?.("change", syncLoopState);
            };
        }, [drawStatic, ensureLoop, stopLoop]);

        useEffect(() => {
            const btn = buttonRef.current;
            const canvas = canvasRef.current;
            if (!btn || !canvas || typeof window === "undefined") return;
            const nextW = canvas.clientWidth || btn.clientWidth;
            const nextH = canvas.clientHeight || btn.clientHeight;
            if (nextW > 0 && nextH > 0) {
                rebuildPixelGrid(simRef.current, canvas, nextW, nextH, configRef.current);
            }
            if (simRef.current.reducedMotion) {
                drawStatic();
            } else {
                ensureLoop();
            }
        }, [palette, animation, pixelSize, pixelGap, sparkRate, effectiveTwinkling, copyState, drawStatic, ensureLoop]);

        const triggerSquash = useCallback(
            (kind: "hit" | "press", localX: number) => {
                if (!squashOnHit || isDisabled || typeof window === "undefined") return;
                const btn = buttonRef.current;
                const sim = simRef.current;
                if (!btn || sim.reducedMotion || typeof btn.animate !== "function") return;

                const now = performance.now();
                if (kind === "hit" && now - lastSquashAtRef.current < 240) return;
                lastSquashAtRef.current = now;

                const width = sim.width || btn.clientWidth || 120;
                const ratio = clamp(localX / Math.max(1, width), 0, 1);
                const dir = ratio < 0.4 ? 1 : ratio > 0.6 ? -1 : 0;

                squashAnimRef.current?.cancel();

                const keyframes: Keyframe[] =
                    kind === "press"
                        ? [
                              { transform: "translateY(0px) scaleX(1) scaleY(1)" },
                              { transform: "translateY(1px) scaleX(1.048) scaleY(0.92)", offset: 0.28 },
                              { transform: "translateY(-0.5px) scaleX(0.978) scaleY(1.022)", offset: 0.62 },
                              { transform: "translateY(0px) scaleX(1.008) scaleY(0.994)", offset: 0.84 },
                              { transform: "translateY(0px) scaleX(1) scaleY(1)" },
                          ]
                        : [
                              { transform: "translateX(0px) scaleX(1) scaleY(1)" },
                              {
                                  transform: `translateX(${(dir * 1.6).toFixed(1)}px) scaleX(0.948) scaleY(1.046)`,
                                  offset: 0.24,
                              },
                              {
                                  transform: `translateX(${(dir * -0.9).toFixed(1)}px) scaleX(1.04) scaleY(0.96)`,
                                  offset: 0.55,
                              },
                              {
                                  transform: `translateX(${(dir * 0.4).toFixed(1)}px) scaleX(0.992) scaleY(1.008)`,
                                  offset: 0.82,
                              },
                              { transform: "translateX(0px) scaleX(1) scaleY(1)" },
                          ];

                squashAnimRef.current = btn.animate(keyframes, {
                    duration: kind === "press" ? 380 : 420,
                    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                });
            },
            [isDisabled, squashOnHit]
        );

        const triggerRipple = useCallback(
            (localX: number, localY: number) => {
                const sim = simRef.current;
                if (sim.reducedMotion || sim.width <= 0 || sim.height <= 0) return;

                const rip = sim.ripples[sim.nextRippleIdx];
                sim.nextRippleIdx = (sim.nextRippleIdx + 1) % sim.ripples.length;

                rip.active = true;
                rip.x = localX;
                rip.y = localY;
                rip.startTime = performance.now();
                rip.maxRadius = Math.hypot(
                    Math.max(localX, sim.width - localX),
                    Math.max(localY, sim.height - localY)
                );
                ensureLoop();
            },
            [ensureLoop]
        );

        const updatePointerCoordinates = useCallback(
            (clientX: number, clientY: number, isEnter: boolean) => {
                const btn = buttonRef.current;
                if (!btn) return;
                const rect = btn.getBoundingClientRect();
                const sim = simRef.current;
                const localX = clamp(clientX - rect.left, 0, rect.width);
                const localY = clamp(clientY - rect.top, 0, rect.height);
                const now = performance.now();

                if (isEnter) {
                    sim.pointerInside = true;
                    sim.enterTime = now;
                    sim.lastMoveTime = now;
                    sim.pointerX = localX;
                    sim.pointerY = localY;
                    sim.trail.length = 0;
                    const enterRatio = localX / Math.max(1, rect.width);
                    edgeZoneRef.current =
                        enterRatio < 0.22 ? "left" : enterRatio > 0.78 ? "right" : "middle";
                    triggerSquash("hit", localX);
                } else {
                    const moved = Math.hypot(localX - sim.pointerX, localY - sim.pointerY);
                    sim.pointerInside = true;
                    sim.pointerX = localX;
                    sim.pointerY = localY;
                    const moveRatio = localX / Math.max(1, rect.width);
                    const nextZone: "left" | "middle" | "right" =
                        moveRatio < 0.16 ? "left" : moveRatio > 0.84 ? "right" : "middle";
                    if (nextZone !== "middle" && nextZone !== edgeZoneRef.current) {
                        triggerSquash("hit", localX);
                    }
                    edgeZoneRef.current = nextZone;
                    if (moved > 1.2) {
                        sim.lastMoveTime = now;
                        sim.trail.push({ x: localX, y: localY, time: now });
                        if (sim.trail.length > MAX_TRAIL) {
                            sim.trail.shift();
                        }
                    }
                }
                ensureLoop();
            },
            [ensureLoop, triggerSquash]
        );

        const handlePointerEnter = useCallback(
            (e: React.PointerEvent<HTMLButtonElement>) => {
                if (e.pointerType !== "touch") {
                    updatePointerCoordinates(e.clientX, e.clientY, true);
                }
                onPointerEnter?.(e);
            },
            [onPointerEnter, updatePointerCoordinates]
        );

        const handlePointerMove = useCallback(
            (e: React.PointerEvent<HTMLButtonElement>) => {
                if (e.pointerType !== "touch") {
                    updatePointerCoordinates(e.clientX, e.clientY, false);
                }
                onPointerMove?.(e);
            },
            [onPointerMove, updatePointerCoordinates]
        );

        const handlePointerLeave = useCallback(
            (e: React.PointerEvent<HTMLButtonElement>) => {
                simRef.current.pointerInside = false;
                ensureLoop();
                onPointerLeave?.(e);
            },
            [ensureLoop, onPointerLeave]
        );

        const handlePointerDown = useCallback(
            (e: React.PointerEvent<HTMLButtonElement>) => {
                const btn = buttonRef.current;
                if (btn) {
                    const rect = btn.getBoundingClientRect();
                    const localX = clamp(e.clientX - rect.left, 0, rect.width);
                    const localY = clamp(e.clientY - rect.top, 0, rect.height);
                    simRef.current.pointerX = localX;
                    simRef.current.pointerY = localY;
                    simRef.current.lastPointerDownTime = performance.now();
                    triggerRipple(localX, localY);
                    triggerSquash("press", localX);
                }
                onPointerDown?.(e);
            },
            [onPointerDown, triggerRipple, triggerSquash]
        );

        const handleClick = useCallback(
            async (e: React.MouseEvent<HTMLButtonElement>) => {
                if (isDisabled || copyState === "writing") return;

                const sim = simRef.current;
                if (performance.now() - sim.lastPointerDownTime > 350 && sim.width > 0) {
                    triggerRipple(sim.width * 0.5, sim.height * 0.5);
                    triggerSquash("press", sim.width * 0.5);
                }

                onClick?.(e);
                if (e.defaultPrevented || !hasCopyMode) return;

                const version = ++copyVersionRef.current;
                if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
                if (writeTimerRef.current) clearTimeout(writeTimerRef.current);

                const effectiveWriteMs = Math.max(
                    0,
                    Math.round((writeDuration ?? (onGeneratePrompt || typeof copyText === "function" ? 0.85 : 0)) * 1000)
                );

                try {
                    if (effectiveWriteMs > 0 || typeof copyText === "function" || onGeneratePrompt) {
                        setCopyState("writing");
                    }

                    const resolveTextPromise = Promise.resolve(
                        onGeneratePrompt
                            ? onGeneratePrompt()
                            : typeof copyText === "function"
                                ? copyText()
                                : copyText ?? ""
                    );

                    const delayPromise =
                        effectiveWriteMs > 0
                            ? new Promise<void>((resolve) => {
                                  writeTimerRef.current = setTimeout(resolve, effectiveWriteMs);
                              })
                            : Promise.resolve();

                    const [resolvedText] = await Promise.all([resolveTextPromise, delayPromise]);
                    if (copyVersionRef.current !== version) return;

                    await copyStringToClipboard(resolvedText);
                    if (copyVersionRef.current !== version) return;

                    setCopyState("copied");
                    announceStatus("Copied");
                    onCopySuccess?.(resolvedText);

                    const resetMs = Math.max(500, Math.round(copiedDuration * 1000));
                    resetTimerRef.current = setTimeout(() => {
                        if (copyVersionRef.current !== version) return;
                        setCopyState("idle");
                        setLiveMessage("");
                    }, resetMs);
                } catch (err) {
                    if (copyVersionRef.current !== version) return;
                    setCopyState("error");
                    announceStatus("Copy failed");
                    onCopyError?.(err);

                    resetTimerRef.current = setTimeout(() => {
                        if (copyVersionRef.current !== version) return;
                        setCopyState("idle");
                        setLiveMessage("");
                    }, 2200);
                }
            },
            [
                announceStatus,
                copiedDuration,
                copyState,
                copyText,
                hasCopyMode,
                isDisabled,
                onClick,
                onCopyError,
                onCopySuccess,
                onGeneratePrompt,
                triggerRipple,
                triggerSquash,
                writeDuration,
            ]
        );

        const resolvedRightIcon = useMemo(() => {
            if (!disableStatusIconSwap && hasCopyMode) {
                if (copyState === "copied") {
                    return (
                        <span
                            className="inline-flex items-center justify-center w-5 h-5 rounded-full transition-transform duration-200 scale-100"
                            style={{ backgroundColor: palette.iconBadgeBg }}
                            aria-hidden="true"
                        >
                            <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                        </span>
                    );
                }
                if (copyState === "error") {
                    return (
                        <span
                            className="inline-flex items-center justify-center w-5 h-5 rounded-full"
                            style={{ backgroundColor: palette.iconBadgeBg }}
                            aria-hidden="true"
                        >
                            <X className="w-3.5 h-3.5 stroke-[2.75]" />
                        </span>
                    );
                }
                if (copyState === "writing") {
                    return (
                        <span
                            className="inline-flex items-center justify-center w-5 h-5 rounded-full animate-pulse"
                            style={{ backgroundColor: palette.iconBadgeBg }}
                            aria-hidden="true"
                        >
                            <Sparkles className="w-3.5 h-3.5 stroke-[2.4]" />
                        </span>
                    );
                }
            }
            return iconRight;
        }, [copyState, disableStatusIconSwap, hasCopyMode, iconRight, palette.iconBadgeBg]);

        const displayChildren =
            copyState === "writing" && writingLabel !== undefined
                ? writingLabel
                : copyState === "copied" && copiedLabel !== undefined
                    ? copiedLabel
                    : children;

        const roundedClass = ROUNDED_CLASSES[rounded];
        const isBrutal = surface === "brutal";
        const boxShadowValue = isBrutal
            ? undefined
            : `0 6px 20px -4px ${palette.shadowColor}, 0 2px 6px rgba(0, 0, 0, 0.14)`;

        const buttonElement = (
            <button
                ref={setMergedRef}
                type={type}
                disabled={isDisabled}
                aria-busy={isBusy ? "true" : undefined}
                aria-describedby={hasCopyMode && liveMessage ? statusId : rest["aria-describedby"]}
                data-pixel-color={palette.id}
                data-pixel-animation={animation}
                data-copied={copyState === "copied" ? "" : undefined}
                data-failed={copyState === "error" ? "" : undefined}
                onPointerEnter={handlePointerEnter}
                onPointerMove={handlePointerMove}
                onPointerLeave={handlePointerLeave}
                onPointerDown={handlePointerDown}
                onClick={handleClick}
                style={{
                    backgroundColor: palette.base,
                    backgroundImage: `linear-gradient(180deg, ${palette.base} 0%, ${palette.baseGradientEnd} 100%)`,
                    color: palette.text,
                    borderColor: isBrutal ? "#000000" : palette.border,
                    boxShadow: boxShadowValue,
                    ["--pixel-focus-ring" as string]: palette.focusRing,
                    ...style,
                }}
                className={`orbix-pixel-button orbix-square-press group relative inline-flex items-center justify-center ${roundedClass} tracking-tight select-none whitespace-nowrap transition-[transform,box-shadow,filter] duration-150 ${
                    isBrutal
                        ? "border-2 border-black shadow-[2px_2px_0px_#000] hover:shadow-[3px_3px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0px_#000]"
                        : "border hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.985]"
                } ${SIZE_CLASSES[size]} ${fullWidth ? "w-full" : "w-auto shrink-0"} ${
                    disabled
                        ? "cursor-not-allowed opacity-55 shadow-none"
                        : isBusy
                        ? "cursor-wait opacity-95"
                        : "cursor-pointer"
                } ${className}`}
                {...rest}
            >
                <span
                    aria-hidden="true"
                    className={`orbix-pixel-canvas-layer pointer-events-none absolute inset-0 overflow-hidden ${roundedClass}`}
                >
                    <canvas
                        ref={canvasRef}
                        aria-hidden="true"
                        className="block w-full h-full pointer-events-none"
                    />
                    <span
                        className={`pointer-events-none absolute inset-0 ${roundedClass}`}
                        style={{
                            boxShadow: `inset 0 1px 0 ${palette.innerHighlight}, inset 0 -1px 0 rgba(0, 0, 0, 0.22), inset 0 0 0 1px ${palette.innerRing}`,
                        }}
                    />
                </span>

                <span className="relative z-10 inline-flex items-center justify-center gap-[inherit] min-w-0">
                    {iconLeft && <span className="shrink-0 inline-flex items-center">{iconLeft}</span>}
                    {displayChildren !== undefined && displayChildren !== null && (
                        <span className="inline-flex items-center min-w-0 leading-none">{displayChildren}</span>
                    )}
                    {resolvedRightIcon && <span className="shrink-0 inline-flex items-center">{resolvedRightIcon}</span>}
                </span>
            </button>
        );

        if (!hasCopyMode) {
            return buttonElement;
        }

        return (
            <span className={`inline-flex items-center ${fullWidth ? "w-full" : ""}`}>
                {buttonElement}
                <span id={statusId} role="status" className="sr-only">
                    {liveMessage}
                </span>
            </span>
        );
    }
);

PixelButton.displayName = "PixelButton";
