import "./authShowcase.css";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { landmarkPixels } from "./authLandmarks";

const overviewCaption = "Explore what you can do with each account.";

const workspaces = [
    {
        id: "personal",
        label: "Personal",
        caption: "Connect your coding accounts and share your work from one profile.",
        position: [108, 172],
    },
    {
        id: "club",
        label: "Community",
        caption: "Run campus events, manage registrations, and issue verifiable certificates.",
        position: [260, 117],
    },
    {
        id: "educator",
        label: "Creator",
        caption: "Connect the platforms where you teach or publish and verify ownership.",
        position: [412, 172],
    },
] as const;

type Workspace = (typeof workspaces)[number];

interface WorldGesture {
    pointer: number;
    x: number;
    y: number;
    pitch: number;
    yaw: number;
    island?: Workspace["id"];
    dragged: boolean;
}

const dragThreshold = 6;

function limitTilt(angle: number) {
    return Math.max(-28, Math.min(28, angle));
}

const terrain = Array.from({ length: 16 }, (_, index) => [
    index % 4, Math.floor(index / 4),
] as const).sort(([x, y], [nextX, nextY]) => x + y - nextX - nextY);

const spring = { type: "spring", stiffness: 310, damping: 30 } as const;
const focusPosition = { left: "50%", top: "57%" };

function VoxelIsland({ workspace, active, side, reducedMotion }: {
    workspace: Workspace;
    active: boolean;
    side?: "left" | "right";
    reducedMotion: boolean;
}) {
    const { id, position } = workspace;
    const location = active ? focusPosition : side
        ? { left: side === "left" ? "16%" : "84%", top: "65%" }
        : { left: `${position[0] / 5.2}%`, top: `${position[1] / 2.7}%` };

    return (
        <motion.div
            className="auth-island"
            data-world={id}
            data-active={active}
            style={{ zIndex: active ? 2 : 1, transformOrigin: "0 0" }}
            initial={false}
            animate={{ ...location, scale: active ? 1.45 : side ? 0.78 : 1, opacity: side ? 0.55 : 1 }}
            transition={reducedMotion ? { duration: 0 } : spring}
        >
            <div className="auth-island-shadow" />
            {terrain.map(([x, y]) => (
                <div
                    key={`${x}-${y}`}
                    className="auth-voxel"
                    data-material={(x + y * 2) % 3 === 0 ? "moss" : "stone"}
                    style={{
                        "--voxel-x": (x - y) * 18 - 18,
                        "--voxel-y": (x + y - 3) * 9,
                    } as CSSProperties}
                >
                    <i /><i /><i />
                </div>
            ))}
            <div className="auth-landmark">
                {landmarkPixels[id].map(({ shade, shadows }) => shade === "S" ? (
                    <motion.i key={shade} data-shade={shade} style={{ boxShadow: shadows }}
                        initial={false}
                        animate={{ opacity: active ? (reducedMotion ? 1 : [0.55, 1, 0.8, 1]) : 0.58 }}
                        transition={{ duration: reducedMotion ? 0 : 0.44 }} />
                ) : <i key={shade} data-shade={shade} style={{ boxShadow: shadows }} />)}
            </div>
            <div className="auth-island-hit" />
        </motion.div>
    );
}

export default function Right({ mode }: { mode: "signin" | "signup" }) {
    const [focused, setFocused] = useState<Workspace["id"] | null>(null);
    const options = useRef<HTMLDivElement>(null);
    const gesture = useRef<WorldGesture | null>(null);
    const active = workspaces.find(workspace => workspace.id === focused);
    const sideIslands = focused ? workspaces.filter(workspace => workspace.id !== focused) : [];
    const detailsId = useId();
    const reducedMotion = Boolean(useReducedMotion());
    const pointerX = useMotionValue(0);
    const pointerY = useMotionValue(0);
    const x = useSpring(pointerX, { stiffness: 125, damping: 22 });
    const y = useSpring(pointerY, { stiffness: 125, damping: 22 });
    const rotateX = useMotionValue(0);
    const rotateY = useMotionValue(0);

    function startWorld(event: PointerEvent<HTMLDivElement>) {
        if (gesture.current || !event.isPrimary || event.button !== 0) return;
        const hit = event.target instanceof Element && event.target.closest(".auth-island-hit");
        const world = hit ? hit.parentElement?.dataset.world : undefined;
        gesture.current = {
            pointer: event.pointerId, x: event.clientX, y: event.clientY,
            pitch: rotateX.get(), yaw: rotateY.get(), dragged: false,
            island: workspaces.find(workspace => workspace.id === world)?.id,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        resetWorld();
    }

    function moveWorld(event: PointerEvent<HTMLDivElement>) {
        const current = gesture.current;
        if (current) {
            if (current.pointer !== event.pointerId) return;
            const dx = event.clientX - current.x;
            const dy = event.clientY - current.y;
            if (!current.dragged && Math.hypot(dx, dy) < dragThreshold) return;
            current.dragged = true;
            rotateX.set(limitTilt(current.pitch - dy * 0.22));
            rotateY.set(limitTilt(current.yaw + dx * 0.22));
            return;
        }
        if (reducedMotion || event.pointerType !== "mouse") return;
        const bounds = event.currentTarget.getBoundingClientRect();
        pointerX.set(((event.clientX - bounds.left) / bounds.width - 0.5) * 18);
        pointerY.set(((event.clientY - bounds.top) / bounds.height - 0.5) * 12);
    }

    function finishWorld(event: PointerEvent<HTMLDivElement>) {
        const current = gesture.current;
        if (!current || current.pointer !== event.pointerId) return;
        gesture.current = null;
        const travel = Math.hypot(event.clientX - current.x, event.clientY - current.y);
        if (event.type === "pointerup" && !current.dragged && travel < dragThreshold && current.island) {
            setFocused(current.island);
        }
    }

    function resetWorld() {
        pointerX.set(0);
        pointerY.set(0);
    }

    return (
        <aside className="auth-showcase" data-theme={mode} aria-label="Orbix features">
            <div className="auth-showcase-inner">
                <div className="auth-world" aria-hidden="true" onPointerDown={startWorld} onPointerMove={moveWorld}
                    onPointerUp={finishWorld} onPointerCancel={finishWorld} onLostPointerCapture={finishWorld} onPointerLeave={resetWorld}>
                    <div className="auth-world-grid" />
                    <motion.div className="auth-world-map" style={{ x, y, rotateX, rotateY }}>
                        <motion.div
                            className="auth-world-beacon"
                            data-world={focused ?? undefined}
                            initial={false}
                            animate={{ ...focusPosition, opacity: focused ? 1 : 0 }}
                            transition={reducedMotion ? { duration: 0 } : spring}
                        />
                        <motion.div initial={false} animate={{ opacity: focused ? 0 : 1 }} transition={{ duration: reducedMotion ? 0 : 0.18 }}>
                            <div className="auth-world-trail auth-world-trail-left" />
                            <div className="auth-world-trail auth-world-trail-right" />
                        </motion.div>
                        <div className="auth-world-stars" />
                        {workspaces.map(workspace => (
                            <VoxelIsland key={workspace.id} workspace={workspace} active={workspace.id === focused}
                                side={focused && workspace.id !== focused ? (workspace.id === sideIslands[0]?.id ? "left" : "right") : undefined}
                                reducedMotion={reducedMotion} />
                        ))}
                    </motion.div>
                </div>

                <div ref={options} className="auth-showcase-options" role="group" aria-label="Explore Orbix workspaces">
                    {workspaces.map(({ id, label }) => (
                        <button
                            key={id}
                            type="button"
                            data-world={id}
                            aria-pressed={id === focused}
                            aria-controls={detailsId}
                            onClick={() => setFocused(current => current === id ? null : id)}
                            className="auth-showcase-option"
                        >
                            {label}
                        </button>
                    ))}
                </div>

                <div className="auth-showcase-caption" id={detailsId} aria-live="polite" aria-atomic="true">
                    <AnimatePresence initial={false}>
                        <motion.p
                            key={focused ?? "overview"}
                            initial={reducedMotion ? false : { opacity: 0.5 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: reducedMotion ? 0 : 0.16 }}
                        >
                            {active?.caption ?? overviewCaption}
                        </motion.p>
                    </AnimatePresence>
                </div>
                <div className="auth-showcase-navigation">
                    {focused ? <button className="auth-showcase-back" type="button" onClick={() => {
                        options.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
                        setFocused(null);
                    }}>Back to overview</button> : null}
                </div>
            </div>
        </aside>
    );
}
