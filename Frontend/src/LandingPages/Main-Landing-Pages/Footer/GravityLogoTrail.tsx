import React, { useCallback, useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import { getPortalIcon } from "../../../utils/portalIcons";
import { OrbixLogo } from "../../../components/OrbixLogo";

const TRAIL_LOGOS = [
    "leetcode",
    "github",
    "codeforces",
    "codechef",
    "geeksforgeeks",
    "hackerrank",
    "atcoder",
    "code360",
    "interviewbit",
    "topcoder",
    "hackerearth",
    "kaggle",
    "medium",
    "substack",
    "spoj",
    "cses",
    "orbix",
] as const;

type TrailLogoId = (typeof TRAIL_LOGOS)[number];

const POOL_SIZE = 34; // 2x TRAIL_LOGOS.length for smooth continuous fast sweeps
const SPAWN_SPACING_PX = 88;
const GRAVITY_PX_S2 = 2600;
const THROW_FACTOR = 0.35;
const LIFT_PX_S = 260;
const MAX_SPIN_DEG_S = 250;
const POP_IN_SECONDS = 0.095;

interface TrailParticle {
    active: boolean;
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;
    spin: number;
    age: number;
    logoIndex: number;
}

export interface GravityLogoTrailHandle {
    handlePointerEnter: (e: React.PointerEvent<HTMLElement>) => void;
    handlePointerMove: (e: React.PointerEvent<HTMLElement>) => void;
    handlePointerLeave: () => void;
}

interface GravityLogoTrailProps {
    containerRef: React.RefObject<HTMLDivElement | null>;
}

function renderTrailLogo(id: TrailLogoId) {
    if (id === "orbix") {
        return <OrbixLogo className="w-8 h-8 sm:w-10 sm:h-10 text-black" />;
    }
    return getPortalIcon(id, "w-8 h-8 sm:w-10 sm:h-10 text-neutral-900");
}

/**
 * High-FPS, zero-re-render gravity trail overlay for the Footer CTA banner.
 * Spawns coding platform logo tiles at the pointer that inherit cursor velocity,
 * pop upward briefly, and fall freely out of the container under gravity (no walls, no bounce).
 */
export const GravityLogoTrail = forwardRef<GravityLogoTrailHandle, GravityLogoTrailProps>(
    ({ containerRef }, ref) => {
        const tileRefs = useRef<(HTMLDivElement | null)[]>([]);
        const particlesRef = useRef<TrailParticle[]>(
            Array.from({ length: POOL_SIZE }, (_, idx) => ({
                active: false,
                x: -9999,
                y: -9999,
                vx: 0,
                vy: 0,
                angle: 0,
                spin: 0,
                age: 0,
                logoIndex: idx % TRAIL_LOGOS.length,
            }))
        );

        const rafIdRef = useRef<number | null>(null);
        const lastFrameTimeRef = useRef<number>(0);
        const nextSlotRef = useRef<number>(0);

        const pointerStateRef = useRef({
            hasPrev: false,
            hasSpawnedInHover: false,
            prevX: 0,
            prevY: 0,
            prevTime: 0,
            lastSpawnX: 0,
            lastSpawnY: 0,
            velX: 0,
            velY: 0,
        });

        const prefersReducedMotion = useCallback(() => {
            if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
                return false;
            }
            return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        }, []);

        const stepAnimation = useCallback((now: number) => {
            const container = containerRef.current;
            if (!container) {
                rafIdRef.current = null;
                return;
            }

            const rawDt = lastFrameTimeRef.current ? (now - lastFrameTimeRef.current) / 1000 : 0.016;
            const dt = Math.min(Math.max(rawDt, 0.001), 0.045);
            lastFrameTimeRef.current = now;

            const boundsWidth = container.clientWidth;
            const boundsHeight = container.clientHeight;
            const tileSize = boundsWidth < 640 ? 68 : 82;
            const exitMargin = tileSize * 1.75;

            let anyActive = false;
            const particles = particlesRef.current;

            for (let i = 0; i < particles.length; i++) {
                const p = particles[i];
                if (!p.active) continue;

                const el = tileRefs.current[i];
                if (!el) {
                    p.active = false;
                    continue;
                }

                p.age += dt;
                p.vy += GRAVITY_PX_S2 * dt;
                // Gentle air resistance on horizontal throw so trajectories arc cleanly
                p.vx *= Math.pow(0.988, dt * 60);
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.angle += p.spin * dt;

                // Free-fall exit out of the box — no walls, no bounce
                if (
                    p.y > boundsHeight + exitMargin ||
                    p.x < -exitMargin ||
                    p.x > boundsWidth + exitMargin
                ) {
                    p.active = false;
                    el.style.opacity = "0";
                    el.style.transform = "translate3d(-9999px, -9999px, 0)";
                    continue;
                }

                anyActive = true;
                const popProgress = Math.min(p.age / POP_IN_SECONDS, 1);
                const easedScale = 0.72 + 0.28 * (1 - Math.pow(1 - popProgress, 3));

                el.style.opacity = "1";
                el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(${p.angle.toFixed(1)}deg) scale(${easedScale.toFixed(3)})`;
            }

            if (anyActive) {
                rafIdRef.current = requestAnimationFrame(stepAnimation);
            } else {
                rafIdRef.current = null;
                lastFrameTimeRef.current = 0;
            }
        }, [containerRef]);

        const ensureAnimating = useCallback(() => {
            if (rafIdRef.current === null && typeof window !== "undefined") {
                lastFrameTimeRef.current = performance.now();
                rafIdRef.current = requestAnimationFrame(stepAnimation);
            }
        }, [stepAnimation]);

        const spawnTileAt = useCallback((localX: number, localY: number, vxInput: number, vyInput: number) => {
            const container = containerRef.current;
            if (!container) return;

            const tileSize = container.clientWidth < 640 ? 68 : 82;
            const halfSize = tileSize / 2;

            // Pick next inactive slot first, otherwise steal oldest round-robin slot
            const particles = particlesRef.current;
            let slot = -1;
            for (let offset = 0; offset < POOL_SIZE; offset++) {
                const candidate = (nextSlotRef.current + offset) % POOL_SIZE;
                if (!particles[candidate].active) {
                    slot = candidate;
                    break;
                }
            }
            if (slot === -1) {
                slot = nextSlotRef.current;
            }
            nextSlotRef.current = (slot + 1) % POOL_SIZE;

            const p = particles[slot];
            p.active = true;
            p.x = localX - halfSize;
            p.y = localY - halfSize;
            p.vx = vxInput * THROW_FACTOR + (Math.random() - 0.5) * 90;
            p.vy = vyInput * THROW_FACTOR - LIFT_PX_S - Math.random() * 65;
            p.angle = (Math.random() - 0.5) * 18;
            p.spin =
                (Math.random() - 0.5) * 2 * MAX_SPIN_DEG_S +
                Math.max(-160, Math.min(160, vxInput * 0.12));
            p.age = 0;

            const el = tileRefs.current[slot];
            if (el) {
                el.style.zIndex = String(20 + (nextSlotRef.current % POOL_SIZE));
                el.style.opacity = "1";
                el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(${p.angle.toFixed(1)}deg) scale(0.72)`;
            }

            ensureAnimating();
        }, [containerRef, ensureAnimating]);

        const updatePointer = useCallback((e: React.PointerEvent<HTMLElement>, isEntry: boolean) => {
            if (e.pointerType === "touch" || prefersReducedMotion()) return;
            const container = containerRef.current;
            if (!container) return;

            const rect = container.getBoundingClientRect();
            const localX = e.clientX - rect.left;
            const localY = e.clientY - rect.top;
            const now = performance.now();
            const state = pointerStateRef.current;

            if (isEntry || !state.hasPrev) {
                state.hasPrev = true;
                state.hasSpawnedInHover = false;
                state.prevX = localX;
                state.prevY = localY;
                state.prevTime = now;
                state.lastSpawnX = localX;
                state.lastSpawnY = localY;
                state.velX = 0;
                state.velY = 0;
                return;
            }

            const dt = Math.max((now - state.prevTime) / 1000, 0.004);
            const instantVx = Math.max(-1900, Math.min(1900, (localX - state.prevX) / dt));
            const instantVy = Math.max(-1900, Math.min(1900, (localY - state.prevY) / dt));

            state.velX = state.velX * 0.35 + instantVx * 0.65;
            state.velY = state.velY * 0.35 + instantVy * 0.65;
            state.prevX = localX;
            state.prevY = localY;
            state.prevTime = now;

            // Keep CTA link unobstructed when directly hovering the Login/Sign up button
            const targetEl = e.target as HTMLElement | null;
            if (targetEl?.closest("a, button")) {
                return;
            }

            const dx = localX - state.lastSpawnX;
            const dy = localY - state.lastSpawnY;
            const dist = Math.hypot(dx, dy);
            const requiredSpacing = state.hasSpawnedInHover ? SPAWN_SPACING_PX : 28;

            if (dist >= requiredSpacing) {
                state.hasSpawnedInHover = true;
                state.lastSpawnX = localX;
                state.lastSpawnY = localY;
                spawnTileAt(localX, localY, state.velX, state.velY);
            }
        }, [containerRef, prefersReducedMotion, spawnTileAt]);

        useImperativeHandle(ref, () => ({
            handlePointerEnter: (e) => updatePointer(e, true),
            handlePointerMove: (e) => updatePointer(e, false),
            handlePointerLeave: () => {
                pointerStateRef.current.hasPrev = false;
            },
        }), [updatePointer]);

        useEffect(() => {
            return () => {
                if (rafIdRef.current !== null) {
                    cancelAnimationFrame(rafIdRef.current);
                    rafIdRef.current = null;
                }
            };
        }, []);

        return (
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden z-20"
            >
                {particlesRef.current.map((particle, idx) => {
                    const logoId = TRAIL_LOGOS[particle.logoIndex];
                    return (
                        <div
                            key={`${logoId}-${idx}`}
                            ref={(el) => {
                                tileRefs.current[idx] = el;
                            }}
                            style={{
                                opacity: 0,
                                transform: "translate3d(-9999px, -9999px, 0)",
                                willChange: "transform, opacity",
                            }}
                            className="absolute top-0 left-0 w-[68px] h-[68px] sm:w-[82px] sm:h-[82px] rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] flex items-center justify-center select-none"
                        >
                            {renderTrailLogo(logoId)}
                        </div>
                    );
                })}
            </div>
        );
    }
);

GravityLogoTrail.displayName = "GravityLogoTrail";
