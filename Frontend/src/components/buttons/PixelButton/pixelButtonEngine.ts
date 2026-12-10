import type { PixelButtonPalette } from "./pixelButtonThemes";

export type PixelButtonAnimation =
    | "sparkle"
    | "gather"
    | "wave"
    | "matrix"
    | "aurora"
    | "orbit";

export const PIXEL_BUTTON_ANIMATIONS: readonly PixelButtonAnimation[] = [
    "sparkle",
    "gather",
    "wave",
    "matrix",
    "aurora",
    "orbit",
] as const;

export interface PixelGridCell {
    x: number;
    y: number;
    cx: number;
    cy: number;
    col: number;
    row: number;
    baseIndex: number;
    phase: number;
    speed: number;
    threshold: number;
    spark: number;
}

export interface RippleWave {
    active: boolean;
    x: number;
    y: number;
    startTime: number;
    maxRadius: number;
}

export interface TrailSample {
    x: number;
    y: number;
    time: number;
}

export interface GatherParticle {
    active: boolean;
    x: number;
    y: number;
    angle: number;
    dist: number;
    targetDist: number;
    angularVel: number;
    alpha: number;
    phase: number;
}

export interface PixelSimulationState {
    width: number;
    height: number;
    dpr: number;
    cols: number;
    rows: number;
    cells: PixelGridCell[];
    gatherBuffer: Float32Array;
    pointerInside: boolean;
    pointerX: number;
    pointerY: number;
    hoverBlend: number;
    enterTime: number;
    lastMoveTime: number;
    lastPointerDownTime: number;
    trail: TrailSample[];
    ripples: RippleWave[];
    nextRippleIdx: number;
    gatherers: GatherParticle[];
    isVisible: boolean;
    isDocumentVisible: boolean;
    reducedMotion: boolean;
    lastFrameTime: number;
}

export interface PixelRenderConfig {
    palette: PixelButtonPalette;
    animation: PixelButtonAnimation;
    pixelSize: number;
    pixelGap: number;
    glowRadius: number;
    sparkRate: number;
    gatherOnStay: boolean;
    twinkling: boolean;
    copiedBoost: number;
}

export const MAX_RIPPLES = 4;
export const MAX_TRAIL = 10;
export const GATHER_POOL_SIZE = 30;

export function clamp(value: number, min: number, max: number): number {
    return value < min ? min : value > max ? max : value;
}

function hash2d(col: number, row: number): number {
    let n = (col * 374761393 + row * 668265263) ^ 0x5bd1e995;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function hexToRgbTuple(hex: string): [number, number, number] {
    const clean = hex.trim().replace(/^#/, "");
    if (clean.length === 3) {
        return [
            parseInt(clean[0] + clean[0], 16),
            parseInt(clean[1] + clean[1], 16),
            parseInt(clean[2] + clean[2], 16),
        ];
    }
    return [
        parseInt(clean.slice(0, 2), 16) || 0,
        parseInt(clean.slice(2, 4), 16) || 0,
        parseInt(clean.slice(4, 6), 16) || 0,
    ];
}

function mixColorString(a: string, b: string, t: number): string {
    const [r1, g1, b1] = hexToRgbTuple(a);
    const [r2, g2, b2] = hexToRgbTuple(b);
    const w = clamp(t, 0, 1);
    return `rgb(${Math.round(r1 + (r2 - r1) * w)}, ${Math.round(g1 + (g2 - g1) * w)}, ${Math.round(b1 + (b2 - b1) * w)})`;
}

function pickPaletteColor(palette: PixelButtonPalette, baseColor: string, intensity: number): string {
    const clamped = clamp(intensity, 0, 1);
    if (clamped <= 0.015) return baseColor;
    if (clamped >= 0.96) return palette.pixelSparkColor;

    const glowColors = palette.pixelGlowColors;
    const index = Math.min(glowColors.length - 1, Math.floor(clamped * glowColors.length));
    const mixWeight = clamp(0.24 + clamped * 0.56, 0, 0.82);
    return mixColorString(baseColor, glowColors[index], mixWeight);
}

export function createInitialSimulation(): PixelSimulationState {
    return {
        width: 0,
        height: 0,
        dpr: 1,
        cols: 0,
        rows: 0,
        cells: [],
        gatherBuffer: new Float32Array(0),
        pointerInside: false,
        pointerX: 0,
        pointerY: 0,
        hoverBlend: 0,
        enterTime: 0,
        lastMoveTime: 0,
        lastPointerDownTime: 0,
        trail: [],
        ripples: Array.from({ length: MAX_RIPPLES }, (): RippleWave => ({
            active: false,
            x: 0,
            y: 0,
            startTime: 0,
            maxRadius: 100,
        })),
        nextRippleIdx: 0,
        gatherers: Array.from({ length: GATHER_POOL_SIZE }, (): GatherParticle => ({
            active: false,
            x: 0,
            y: 0,
            angle: 0,
            dist: 0,
            targetDist: 8,
            angularVel: 1.4,
            alpha: 0,
            phase: 0,
        })),
        isVisible: true,
        isDocumentVisible: true,
        reducedMotion: false,
        lastFrameTime: 0,
    };
}

export function rebuildPixelGrid(
    sim: PixelSimulationState,
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    cfg: Pick<PixelRenderConfig, "palette" | "pixelSize" | "pixelGap">
): void {
    if (width <= 0 || height <= 0) return;

    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const pitch = cfg.pixelSize + cfg.pixelGap;
    const cols = Math.max(1, Math.ceil(width / pitch));
    const rows = Math.max(1, Math.ceil(height / pitch));
    const offsetX = Math.floor((width - (cols * pitch - cfg.pixelGap)) * 0.5);
    const offsetY = Math.floor((height - (rows * pitch - cfg.pixelGap)) * 0.5);

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const cells: PixelGridCell[] = new Array(cols * rows);
    const paletteCount = cfg.palette.pixelBaseColors.length;

    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            const idx = row * cols + col;
            const r1 = hash2d(col + 17, row + 31);
            const r2 = hash2d(col * 3 + 7, row * 5 + 13);
            const x = offsetX + col * pitch;
            const y = offsetY + row * pitch;
            cells[idx] = {
                x,
                y,
                cx: x + cfg.pixelSize * 0.5,
                cy: y + cfg.pixelSize * 0.5,
                col,
                row,
                baseIndex: Math.floor(r1 * paletteCount) % paletteCount,
                phase: r2 * Math.PI * 2,
                speed: 0.7 + r1 * 1.1,
                threshold: r2,
                spark: 0,
            };
        }
    }

    sim.width = width;
    sim.height = height;
    sim.dpr = dpr;
    sim.cols = cols;
    sim.rows = rows;
    sim.cells = cells;
    sim.gatherBuffer = new Float32Array(cols * rows);
}

function stepGatherParticles(
    sim: PixelSimulationState,
    cfg: PixelRenderConfig,
    now: number,
    dt: number,
    tSec: number
): boolean {
    const { cols, rows, width, height, gatherBuffer } = sim;
    gatherBuffer.fill(0);

    const dwellMs = sim.pointerInside
        ? Math.max(0, now - Math.max(sim.lastMoveTime, sim.enterTime))
        : 0;
    const baseStay = cfg.animation === "gather" ? 0.45 : 0;
    const stayFactor = sim.pointerInside
        ? clamp(baseStay + (1 - baseStay) * clamp((dwellMs - 70) / 480, 0, 1), 0, 1)
        : 0;

    const targetCount =
        cfg.gatherOnStay && sim.pointerInside
            ? Math.round((cfg.animation === "gather" ? 12 : 4) + stayFactor * (cfg.animation === "gather" ? 18 : 16))
            : 0;

    const pitch = cfg.pixelSize + cfg.pixelGap;
    let anyActive = false;

    for (let i = 0; i < sim.gatherers.length; i++) {
        const g = sim.gatherers[i];
        if (!g.active) {
            if (i < targetCount && sim.pointerInside) {
                const angle = Math.random() * Math.PI * 2;
                const spawnDist = cfg.glowRadius * (0.75 + Math.random() * 0.85);
                g.active = true;
                g.angle = angle;
                g.dist = spawnDist;
                g.targetDist = 3 + Math.random() * (18 - stayFactor * 9);
                g.angularVel = (Math.random() > 0.5 ? 1 : -1) * (1.1 + Math.random() * 1.8);
                g.alpha = 0.05;
                g.phase = Math.random() * Math.PI * 2;
                g.x = clamp(sim.pointerX + Math.cos(angle) * spawnDist, 2, width - 2);
                g.y = clamp(sim.pointerY + Math.sin(angle) * spawnDist, 2, height - 2);
            } else {
                continue;
            }
        }

        anyActive = true;
        if (!sim.pointerInside || i >= targetCount + 4) {
            g.alpha -= dt * 4.2;
            if (g.alpha <= 0.01) {
                g.active = false;
                continue;
            }
        } else {
            g.alpha = Math.min(1, g.alpha + dt * 5.0);
            g.targetDist = 3 + (1 - stayFactor) * 14 + Math.sin(tSec * 2.4 + g.phase) * 3;
            g.dist += (g.targetDist - g.dist) * clamp(dt * (3.2 + stayFactor * 3.8), 0, 1);
            g.angle += g.angularVel * (0.75 + stayFactor * 0.65) * dt;
        }

        const destX = clamp(sim.pointerX + Math.cos(g.angle) * g.dist, 1, width - 1);
        const destY = clamp(sim.pointerY + Math.sin(g.angle) * g.dist, 1, height - 1);
        g.x += (destX - g.x) * clamp(dt * 10, 0, 1);
        g.y += (destY - g.y) * clamp(dt * 10, 0, 1);

        const col = clamp(Math.floor(g.x / pitch), 0, cols - 1);
        const row = clamp(Math.floor(g.y / pitch), 0, rows - 1);
        const strength = g.alpha * (0.44 + 0.28 * stayFactor);
        const centerIdx = row * cols + col;
        gatherBuffer[centerIdx] = Math.max(gatherBuffer[centerIdx], strength);

        const bleed = strength * 0.30;
        if (col > 0) gatherBuffer[centerIdx - 1] = Math.max(gatherBuffer[centerIdx - 1], bleed);
        if (col + 1 < cols) gatherBuffer[centerIdx + 1] = Math.max(gatherBuffer[centerIdx + 1], bleed);
        if (row > 0) gatherBuffer[centerIdx - cols] = Math.max(gatherBuffer[centerIdx - cols], bleed);
        if (row + 1 < rows) gatherBuffer[centerIdx + cols] = Math.max(gatherBuffer[centerIdx + cols], bleed);
    }

    return anyActive;
}

function evaluateAmbientIntensity(
    cell: PixelGridCell,
    sim: PixelSimulationState,
    cfg: PixelRenderConfig,
    effectiveSparkRate: number,
    dt: number,
    tSec: number
): number {
    const { cols, rows, width, height } = sim;
    const mode = cfg.animation;

    if (mode === "sparkle" || mode === "gather") {
        const wave = 0.5 + 0.5 * Math.sin(tSec * (1.8 * cell.speed) + cell.phase);
        if (cell.threshold < effectiveSparkRate * (cfg.twinkling ? 1.35 : 1.0)) {
            const targetSpark = Math.pow(wave, 2.2) * (cfg.twinkling ? 0.92 : 0.46);
            cell.spark += (targetSpark - cell.spark) * clamp(dt * 8, 0, 1);
        } else {
            cell.spark *= Math.pow(0.2, dt);
        }
        return cell.spark;
    }

    if (mode === "wave") {
        const nx = cell.col / Math.max(1, cols);
        const ny = cell.row / Math.max(1, rows);
        const band = Math.sin((nx * 2.6 + ny * 0.9 - tSec * 1.15) * Math.PI * 2);
        const shimmer = 0.5 + 0.5 * Math.sin(tSec * 2.1 * cell.speed + cell.phase);
        return Math.max(0, band) * (0.34 + 0.16 * shimmer);
    }

    if (mode === "matrix") {
        const colSeed = hash2d(cell.col + 9, 3);
        const fallSpeed = 0.9 + colSeed * 1.1;
        const head = ((tSec * fallSpeed + colSeed * 4.5) % 1.45) * rows;
        const distFromHead = head - cell.row;
        const tailLength = Math.max(3.5, rows * 0.72);
        if (distFromHead >= 0 && distFromHead < tailLength) {
            const tailFade = 1 - distFromHead / tailLength;
            return Math.pow(tailFade, 1.8) * (distFromHead < 1.1 ? 0.65 : 0.36);
        }
        return 0;
    }

    if (mode === "aurora") {
        const nx = cell.col / Math.max(1, cols);
        const ny = cell.row / Math.max(1, rows);
        const plasma =
            (Math.sin(nx * 5.2 + tSec * 1.35) +
                Math.cos(ny * 4.8 - tSec * 1.05 + nx * 2.1) +
                Math.sin((nx + ny) * 6.0 + tSec * 0.85)) /
            3;
        return Math.max(0, plasma) * 0.46;
    }

    // "orbit": drifting luminous constellations across the pill
    const orbitRadius = Math.max(34, cfg.glowRadius * 0.68);
    const orb1X = width * (0.5 + 0.36 * Math.cos(tSec * 1.1));
    const orb1Y = height * (0.5 + 0.28 * Math.sin(tSec * 1.5));
    const orb2X = width * (0.5 + 0.34 * Math.cos(-tSec * 0.9 + Math.PI));
    const orb2Y = height * (0.5 + 0.26 * Math.sin(-tSec * 1.3 + 1.2));
    const d1 = Math.hypot(cell.cx - orb1X, cell.cy - orb1Y);
    const d2 = Math.hypot(cell.cx - orb2X, cell.cy - orb2Y);
    let boost = 0;
    if (d1 < orbitRadius) boost += Math.pow(1 - d1 / orbitRadius, 1.8) * 0.48;
    if (d2 < orbitRadius) boost += Math.pow(1 - d2 / orbitRadius, 1.8) * 0.42;
    return boost;
}

/**
 * Renders one frame of the pixel canvas and returns `true` when animation should continue.
 */
export function renderPixelFrame(
    sim: PixelSimulationState,
    canvas: HTMLCanvasElement,
    cfg: PixelRenderConfig,
    now: number,
    staticOnly: boolean
): boolean {
    if (sim.width <= 0 || sim.height <= 0) return false;

    const ctx = canvas.getContext("2d");
    if (!ctx) return false;

    const rawDt = sim.lastFrameTime ? (now - sim.lastFrameTime) / 1000 : 0.016;
    const dt = clamp(rawDt, 0.001, 0.05);
    sim.lastFrameTime = now;

    const { cells, width, height, dpr, gatherBuffer } = sim;
    const { palette: pal, pixelSize: cellSize, glowRadius: radius, sparkRate: rate } = cfg;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (staticOnly) {
        for (let i = 0; i < cells.length; i++) {
            const cell = cells[i];
            ctx.fillStyle = pal.pixelBaseColors[cell.baseIndex % pal.pixelBaseColors.length];
            ctx.fillRect(cell.x, cell.y, cellSize, cellSize);
        }
        return false;
    }

    const tSec = now * 0.001;
    const targetHover = sim.pointerInside ? 1 : 0;
    sim.hoverBlend += (targetHover - sim.hoverBlend) * clamp(dt * (sim.pointerInside ? 14 : 7), 0, 1);

    // Prune expired pointer wake samples
    if (sim.trail.length > 0) {
        let writeIdx = 0;
        for (let i = 0; i < sim.trail.length; i++) {
            if (now - sim.trail[i].time < 280) {
                sim.trail[writeIdx++] = sim.trail[i];
            }
        }
        sim.trail.length = writeIdx;
    }

    const anyGathererActive = stepGatherParticles(sim, cfg, now, dt, tSec);

    let anyRippleActive = false;
    const rippleSpeed = Math.max(240, width * 1.9);
    const rippleRingWidth = 26;
    for (let r = 0; r < sim.ripples.length; r++) {
        const rip = sim.ripples[r];
        if (!rip.active) continue;
        const currentRadius = ((now - rip.startTime) / 1000) * rippleSpeed;
        if (currentRadius - rippleRingWidth > rip.maxRadius) {
            rip.active = false;
        } else {
            anyRippleActive = true;
        }
    }

    const effectiveSparkRate = cfg.twinkling ? Math.max(0.68, rate) : rate;
    const maxIntensity = pal.isLightSurface ? 0.72 : 0.80;

    for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        let intensity =
            cfg.copiedBoost + evaluateAmbientIntensity(cell, sim, cfg, effectiveSparkRate, dt, tSec);

        if (cfg.twinkling && cell.threshold < 0.72) {
            const twinkleWave = 0.5 + 0.5 * Math.sin(tSec * 4.8 * cell.speed + cell.phase * 2.1);
            intensity += Math.pow(twinkleWave, 3.0) * 0.46;
        }

        if (sim.hoverBlend > 0.01) {
            const dist = Math.hypot(cell.cx - sim.pointerX, cell.cy - sim.pointerY);
            if (dist < radius) {
                const pointerGlow = Math.pow(1 - dist / radius, 1.75) * 0.68 * sim.hoverBlend;
                intensity = Math.max(intensity, pointerGlow) + pointerGlow * 0.18;
            }

            for (let t = 0; t < sim.trail.length; t++) {
                const sample = sim.trail[t];
                const age = (now - sample.time) / 280;
                const trailRadius = radius * 0.52;
                const td = Math.hypot(cell.cx - sample.x, cell.cy - sample.y);
                if (td < trailRadius) {
                    const wake = Math.pow(1 - td / trailRadius, 1.8) * (1 - age) * 0.34 * sim.hoverBlend;
                    intensity = Math.max(intensity, wake);
                }
            }
        }

        const gathered = gatherBuffer[i];
        if (gathered > 0) {
            intensity = Math.max(intensity, gathered);
        }

        if (anyRippleActive) {
            for (let r = 0; r < sim.ripples.length; r++) {
                const rip = sim.ripples[r];
                if (!rip.active) continue;
                const currentRadius = ((now - rip.startTime) / 1000) * rippleSpeed;
                const d = Math.hypot(cell.cx - rip.x, cell.cy - rip.y);
                const ringDist = Math.abs(d - currentRadius);
                if (ringDist < rippleRingWidth) {
                    const fadeOut = clamp(1 - currentRadius / (rip.maxRadius + rippleRingWidth), 0, 1);
                    const ringStrength = Math.pow(1 - ringDist / rippleRingWidth, 1.5) * (0.45 + 0.55 * fadeOut);
                    intensity = Math.max(intensity, ringStrength);
                }
            }
        }

        const baseColor = pal.pixelBaseColors[cell.baseIndex % pal.pixelBaseColors.length];
        ctx.fillStyle = pickPaletteColor(pal, baseColor, Math.min(maxIntensity, intensity));
        ctx.fillRect(cell.x, cell.y, cellSize, cellSize);
    }

    return (
        sim.isVisible &&
        sim.isDocumentVisible &&
        !sim.reducedMotion &&
        (effectiveSparkRate > 0 ||
            cfg.animation !== "sparkle" ||
            cfg.twinkling ||
            sim.pointerInside ||
            sim.hoverBlend > 0.015 ||
            anyGathererActive ||
            anyRippleActive ||
            sim.trail.length > 0)
    );
}
