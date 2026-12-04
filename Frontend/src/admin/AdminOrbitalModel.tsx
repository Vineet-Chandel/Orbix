import { useEffect, useRef } from "react";
import { OrbixLogo } from "../components/OrbixLogo";

type Vec = readonly [number, number, number];
type Projected = { x: number; y: number; z: number; scale: number };
const TAU = Math.PI * 2;
const RING_SEGMENTS = 128;
const CORE_RADIUS = 0.68;

function rotate([x, y, z]: Vec, pitch: number, yaw: number, roll: number): Vec {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const v = y * cp - z * sp, w = y * sp + z * cp;
    const u = x * cy + w * sy, depth = -x * sy + w * cy;
    return [u * cr - v * sr, u * sr + v * cr, depth];
}

const rings = [
    { radius: 1.55, pitch: 1.12, yaw: 0.16, roll: -0.38, speed: 0.34, tint: "191,184,242" },
    { radius: 1.32, pitch: 0.82, yaw: -0.7, roll: 0.85, speed: -0.26, tint: "133,151,207" },
    { radius: 1.13, pitch: 1.38, yaw: 0.9, roll: -1.05, speed: 0.19, tint: "181,171,218" },
] as const;

export function AdminOrbitalModel() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const logoRef = useRef<SVGSVGElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        // Rasterize the authoritative SVG once, together with the wordmark.
        // The decal is sampled in sphere-local coordinates, never positioned as an overlay.
        const texture = document.createElement("canvas");
        texture.width = texture.height = 384;
        const ink = texture.getContext("2d");
        const decal = document.createElement("canvas");
        decal.width = decal.height = 320;
        const surface = decal.getContext("2d");
        if (!ink || !surface) return;
        ink.fillStyle = "#fff";
        // Center the complete horizontal brand lockup on the sphere's equator.
        ink.font = "700 76px system-ui, sans-serif";
        ink.textBaseline = "alphabetic";
        const letters = Array.from("ORBIX");
        const spacing = 4;
        const wordWidth = letters.reduce((sum, letter) => sum + ink.measureText(letter).width, 0) + spacing * (letters.length - 1);
        const logoSize = 90;
        const gap = 14;
        const lockupWidth = logoSize + gap + wordWidth;
        const lockupX = (texture.width - lockupWidth) / 2;
        const centerY = texture.height / 2;
        ink.save();
        ink.translate(lockupX, centerY - logoSize / 2);
        ink.scale(logoSize / 271, logoSize / 270);
        logoRef.current?.querySelectorAll("path").forEach(path => {
            const d = path.getAttribute("d");
            if (d) ink.fill(new Path2D(d));
        });
        ink.restore();
        const bounds = ink.measureText("ORBIX");
        const baseline = centerY + (bounds.actualBoundingBoxAscent - bounds.actualBoundingBoxDescent) / 2;
        let letterX = lockupX + logoSize + gap;
        for (const letter of letters) {
            ink.fillText(letter, letterX, baseline);
            letterX += ink.measureText(letter).width + spacing;
        }
        const texturePixels = ink.getImageData(0, 0, texture.width, texture.height).data;
        const decalFrame = surface.createImageData(decal.width, decal.height);
        // Precompute the visible sphere normals using the same perspective camera.
        const normals = new Float32Array(decal.width * decal.height * 3);
        const silhouette = CORE_RADIUS / Math.sqrt(1 - CORE_RADIUS ** 2 / 25);
        for (let y = 0; y < decal.height; y++) {
            for (let x = 0; x < decal.width; x++) {
                const qx = ((x + .5) / decal.width * 2 - 1) * silhouette;
                const qy = ((y + .5) / decal.height * 2 - 1) * silhouette;
                const q2 = qx * qx + qy * qy;
                const a = 1 + q2 / 25;
                const discriminant = CORE_RADIUS ** 2 * a - q2;
                if (discriminant < 0) continue;
                const z = (q2 / 5 + Math.sqrt(discriminant)) / a;
                const i = (y * decal.width + x) * 3;
                normals[i] = qx * (1 - z / 5) / CORE_RADIUS;
                normals[i + 1] = qy * (1 - z / 5) / CORE_RADIUS;
                normals[i + 2] = z / CORE_RADIUS;
            }
        }
        const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
        let width = 0, height = 0, dpr = 1, raf = 0, elapsed = 0, last = 0;
        let visible = false;
        let disposed = false;
        let viewPitch = 0, viewYaw = 0, targetPitch = 0, targetYaw = 0;
        let pointerId: number | null = null, pointerX = 0, pointerY = 0;
        const clampPitch = (value: number) => Math.max(-Math.PI / 2, Math.min(Math.PI / 2, value));

        const draw = (t: number) => {
            if (!width || !height) return;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);
            const cx = width / 2, cy = height / 2;
            const unit = Math.min(width / 3.9, height / 3.6);
            const project = (point: Vec): Projected => {
                const [x, y, z] = rotate(point, viewPitch, viewYaw, 0);
                const scale = 5 / (5 - z);
                return { x: cx + x * unit * scale, y: cy + y * unit * scale, z, scale };
            };
            const line = (a: Projected, b: Projected, color: string, weight: number) => {
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
                ctx.strokeStyle = color; ctx.lineWidth = weight; ctx.stroke();
            };

            // Subtle atmospheric glow and calibrated orbital guides.
            const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, unit * 1.9);
            halo.addColorStop(0, "rgba(118,105,181,.17)");
            halo.addColorStop(0.52, "rgba(87,77,143,.07)");
            halo.addColorStop(1, "rgba(87,77,143,0)");
            ctx.fillStyle = halo; ctx.fillRect(0, 0, width, height);
            ctx.setLineDash([1, 7]);
            for (const r of [1.05, 1.57]) {
                ctx.beginPath(); ctx.arc(cx, cy, unit * r, 0, TAU);
                ctx.strokeStyle = "rgba(160,151,198,.13)"; ctx.lineWidth = 1; ctx.stroke();
            }
            ctx.setLineDash([]);

            type Segment = { a: Projected; b: Projected; tint: string; glow: number; z: number };
            const segments: Segment[] = [];
            const satellites: { p: Projected; tint: string; radius: number }[] = [];
            rings.forEach((ring, index) => {
                const angle = t * ring.speed + index * 2.1;
                const pitch = ring.pitch + Math.sin(t * .25 + index) * .16;
                const yaw = ring.yaw + t * .08;
                const point = (a: number) => project(rotate([Math.cos(a) * ring.radius, Math.sin(a) * ring.radius, 0], pitch, yaw, ring.roll));
                let previous = point(0);
                for (let i = 1; i <= RING_SEGMENTS; i++) {
                    const a = i * TAU / RING_SEGMENTS;
                    const next = point(a);
                    const distance = ((Math.sign(ring.speed) * (angle - a)) % TAU + TAU) % TAU;
                    const glow = distance < 0.7 ? Math.pow(1 - distance / .7, 2) : 0;
                    segments.push({ a: previous, b: next, tint: ring.tint, glow, z: (previous.z + next.z) / 2 });
                    previous = next;
                }
                satellites.push({ p: point(angle), tint: ring.tint, radius: index === 0 ? 4.5 : 3 });
            });

            const drawOrbitLayer = (front: boolean) => {
                for (const s of segments) {
                    if ((s.z >= 0) !== front) continue;
                    const alpha = (front ? .48 : .18) + s.glow * .43;
                    line(s.a, s.b, `rgba(${s.tint},${alpha})`, .8 + s.glow * 1.5);
                }
                for (const { p, tint, radius } of satellites) {
                    if ((p.z >= 0) !== front) continue;
                    const r = radius * p.scale;
                    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4);
                    glow.addColorStop(0, `rgba(${tint},.65)`);
                    glow.addColorStop(1, `rgba(${tint},0)`);
                    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, r * 4, 0, TAU); ctx.fill();
                    ctx.fillStyle = `rgb(${tint})`; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
                }
            };
            drawOrbitLayer(false);

            // A solid illuminated sphere occludes the far-side orbit geometry.
            const radius = unit * silhouette;
            const body = ctx.createRadialGradient(cx - radius * .36, cy - radius * .48, radius * .04, cx, cy, radius * 1.12);
            body.addColorStop(0, "#85849f");
            body.addColorStop(.23, "#49495f");
            body.addColorStop(.55, "#242638");
            body.addColorStop(.85, "#11121d");
            body.addColorStop(1, "#34354c");
            ctx.beginPath(); ctx.arc(cx, cy, radius, 0, TAU); ctx.fillStyle = body; ctx.fill();
            ctx.strokeStyle = "rgba(184,180,223,.40)"; ctx.lineWidth = 1.15; ctx.stroke();
            ctx.save(); ctx.clip();

            // Rotating 3D spherical lattice: front-facing segments only.
            const spin = (point: Vec) => rotate(point, -.12, t * .23, -.10);
            const meshPoint = (lat: number, lon: number) => project(spin([
                CORE_RADIUS * Math.cos(lat) * Math.cos(lon),
                CORE_RADIUS * Math.sin(lat),
                CORE_RADIUS * Math.cos(lat) * Math.sin(lon),
            ]));
            const meshLine = (a: Projected, b: Projected) => {
                if (a.z >= 0 && b.z >= 0) line(a, b, `rgba(202,204,239,${.07 + .18 * (a.z + b.z) / (2 * CORE_RADIUS)})`, .75);
            };
            for (let lat = -Math.PI / 3; lat <= Math.PI / 3 + .01; lat += Math.PI / 6) {
                let a = meshPoint(lat, 0);
                for (let i = 1; i <= 64; i++) { const b = meshPoint(lat, i * TAU / 64); meshLine(a, b); a = b; }
            }
            for (let lon = 0; lon < TAU - .01; lon += Math.PI / 6) {
                let a = meshPoint(-Math.PI / 2, lon);
                for (let i = 1; i <= 32; i++) { const b = meshPoint(-Math.PI / 2 + i * Math.PI / 32, lon); meshLine(a, b); a = b; }
            }
            // Invert the combined sphere/view rotation via its orthonormal basis.
            // Each visible screen pixel intersects the sphere, then samples its
            // local surface decal. The back hemisphere is never rendered.
            const basis = (axis: Vec) => rotate(spin(axis), viewPitch, viewYaw, 0);
            const bx = basis([1, 0, 0]), by = basis([0, 1, 0]), bz = basis([0, 0, 1]);
            const pixels = decalFrame.data;
            pixels.fill(0);
            for (let i = 0, n = 0; i < pixels.length; i += 4, n += 3) {
                const x = normals[n], y = normals[n + 1], z = normals[n + 2];
                if (!z) continue;
                const localZ = x * bz[0] + y * bz[1] + z * bz[2];
                if (localZ <= 0) continue;
                const localX = x * bx[0] + y * bx[1] + z * bx[2];
                const localY = x * by[0] + y * by[1] + z * by[2];
                const u = localX / 1.35 + .5;
                const v = localY / 1.35 + .5;
                if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
                const tx = Math.floor(u * texture.width), ty = Math.floor(v * texture.height);
                const alpha = texturePixels[(ty * texture.width + tx) * 4 + 3];
                if (!alpha) continue;
                // The inlaid silver shares the planet's lighting and falls off at the limb.
                const light = Math.max(0, -.35 * x - .45 * y + .82 * z);
                pixels[i] = 130 + 94 * light;
                pixels[i + 1] = 129 + 92 * light;
                pixels[i + 2] = 156 + 85 * light;
                pixels[i + 3] = alpha * Math.min(1, Math.max(0, (z - CORE_RADIUS / 5) * 5));
            }
            surface.putImageData(decalFrame, 0, 0);
            ctx.drawImage(decal, cx - radius, cy - radius, radius * 2, radius * 2);
            ctx.restore();

            drawOrbitLayer(true);
        };

        const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; };
        const tick = (now: number) => {
            raf = 0;
            if (disposed || !visible || document.hidden || motion.matches) return;
            const dt = last ? Math.min((now - last) / 1000, .05) : 1 / 60;
            if (pointerId === null) elapsed += dt;
            const easing = 1 - Math.exp(-dt * 24);
            viewPitch += (targetPitch - viewPitch) * easing;
            viewYaw += (targetYaw - viewYaw) * easing;
            last = now;
            draw(elapsed);
            raf = requestAnimationFrame(tick);
        };
        const sync = () => {
            stop();
            if (disposed || !visible || document.hidden || !width || !height) return;
            draw(elapsed);
            if (!motion.matches) raf = requestAnimationFrame(tick);
        };
        const resize = () => {
            const bounds = canvas.getBoundingClientRect();
            width = bounds.width; height = bounds.height;
            if (!width || !height) { stop(); return; }
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
            sync();
        };
        const rotateView = (dx: number, dy: number) => {
            targetYaw += dx * .008;
            targetPitch = clampPitch(targetPitch + dy * .008);
            if (motion.matches) {
                viewPitch = targetPitch; viewYaw = targetYaw;
                draw(elapsed);
            }
        };
        const onPointerDown = (event: PointerEvent) => {
            if (pointerId !== null || event.button !== 0) return;
            pointerId = event.pointerId;
            pointerX = event.clientX; pointerY = event.clientY;
            canvas.setPointerCapture(event.pointerId);
            canvas.style.cursor = "grabbing";
        };
        const onPointerMove = (event: PointerEvent) => {
            if (pointerId !== event.pointerId) return;
            rotateView(event.clientX - pointerX, event.clientY - pointerY);
            pointerX = event.clientX; pointerY = event.clientY;
        };
        const endDrag = (event: PointerEvent) => {
            if (pointerId !== event.pointerId) return;
            pointerId = null;
            canvas.style.cursor = "";
            if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            const directions: Record<string, [number, number]> = {
                ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24],
            };
            const direction = directions[event.key];
            if (direction) { event.preventDefault(); rotateView(...direction); }
        };
        canvas.addEventListener("pointerdown", onPointerDown);
        canvas.addEventListener("pointermove", onPointerMove);
        canvas.addEventListener("pointerup", endDrag);
        canvas.addEventListener("pointercancel", endDrag);
        canvas.addEventListener("lostpointercapture", endDrag);
        canvas.addEventListener("keydown", onKeyDown);
        const observer = new ResizeObserver(resize);
        observer.observe(canvas);
        const intersection = new IntersectionObserver(([entry]) => { visible = Boolean(entry?.isIntersecting); sync(); });
        intersection.observe(canvas);
        motion.addEventListener("change", sync);
        document.addEventListener("visibilitychange", sync);
        resize();
        return () => {
            disposed = true; stop(); observer.disconnect(); intersection.disconnect();
            canvas.removeEventListener("pointerdown", onPointerDown);
            canvas.removeEventListener("pointermove", onPointerMove);
            canvas.removeEventListener("pointerup", endDrag);
            canvas.removeEventListener("pointercancel", endDrag);
            canvas.removeEventListener("lostpointercapture", endDrag);
            canvas.removeEventListener("keydown", onKeyDown);
            motion.removeEventListener("change", sync); document.removeEventListener("visibilitychange", sync);
        };
    }, []);

    return <div className="relative mx-auto w-full max-w-[680px] flex-1 min-h-[260px] max-h-[540px] overflow-hidden">
        <canvas ref={canvasRef} tabIndex={0} aria-label="Interactive Orbix orbital model. Drag or use arrow keys to rotate."
            className="absolute inset-0 h-full w-full cursor-grab touch-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#b8b5e8]/50" />
        <OrbixLogo ref={logoRef} className="hidden" />
    </div>;
}
