import { useEffect, useRef, useState } from "react";
import { createOrbitalMaterial } from "./adminOrbitalMaterial";
import { OrbixLogo } from "../components/OrbixLogo";

import { increment, transform, type Quaternion, type Vec } from "./adminOrbitalMath";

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

const orbitGeometry = rings.map(ring => Array.from({ length: RING_SEGMENTS + 1 }, (_, i) => {
    const angle = i * TAU / RING_SEGMENTS;
    return rotate([Math.cos(angle) * ring.radius, Math.sin(angle) * ring.radius, 0], ring.pitch, ring.yaw, ring.roll);
}));

export function AdminOrbitalModel() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const logoRef = useRef<SVGSVGElement>(null);
    const [desktop, setDesktop] = useState(false);
    useEffect(() => {
        const query = window.matchMedia("(min-width: 1024px)");
        const sync = () => setDesktop(query.matches);
        sync();
        query.addEventListener("change", sync);
        return () => query.removeEventListener("change", sync);
    }, []);

    useEffect(() => {
        if (!desktop) return;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        // Rasterize the authoritative SVG once, together with the wordmark.
        // The decal is sampled in sphere-local coordinates, never positioned as an overlay.
        const texture = document.createElement("canvas");
        const tileSize = 384;
        texture.width = tileSize * 2; texture.height = tileSize;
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
        const lockupX = (tileSize - lockupWidth) / 2;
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
        // Opposite hemisphere: a rectangular Indian tricolour, matching the
        // wordmark's cap height, with its 24-spoke Ashoka Chakra.
        const flagHeight = bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent;
        const flagWidth = flagHeight * 1.5;
        const flagX = tileSize + (tileSize - flagWidth) / 2;
        const flagY = (tileSize - flagHeight) / 2;
        ["#FF9933", "#FFFFFF", "#138808"].forEach((color, index) => {
            ink.fillStyle = color;
            ink.fillRect(flagX, flagY + index * flagHeight / 3, flagWidth, flagHeight / 3);
        });
        const chakraX = flagX + flagWidth / 2, chakraY = flagY + flagHeight / 2;
        const chakraRadius = flagHeight * .135;
        ink.strokeStyle = "#000080";
        ink.lineWidth = Math.max(1, chakraRadius * .13);
        ink.beginPath(); ink.arc(chakraX, chakraY, chakraRadius, 0, TAU); ink.stroke();
        ink.lineWidth = Math.max(.6, chakraRadius * .075);
        for (let spoke = 0; spoke < 24; spoke++) {
            const angle = spoke * TAU / 24;
            ink.beginPath(); ink.moveTo(chakraX, chakraY);
            ink.lineTo(chakraX + Math.cos(angle) * chakraRadius, chakraY + Math.sin(angle) * chakraRadius); ink.stroke();
        }
        let material: ReturnType<typeof createOrbitalMaterial> = null;
        try { material = createOrbitalMaterial(texture, (navigator.hardwareConcurrency || 4) <= 4 ? 384 : 512); } catch { /* Canvas fallback remains usable. */ }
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
        let orientation: Quaternion = [0,0,0,1];
        let velocityX = 0, velocityY = 0, pendingX = 0, pendingY = 0;
        let parallaxX = 0, parallaxY = 0, targetLightX = 0, targetLightY = 0;
        let lastPointerTime = 0, releaseTime = 0;
        let pointerId: number | null = null, pointerX = 0, pointerY = 0;


        const draw = (t: number) => {
            if (!width || !height) return;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);
            const cx = width / 2, cy = height / 2;
            const unit = Math.min(width / 3.9, height / 3.6);
            const project = (point: Vec): Projected => {
                const [x, y, z] = transform(point, orientation);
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
                const pitch = ring.pitch;
                const yaw = ring.yaw;
                const point = (a: number) => project(rotate([Math.cos(a) * ring.radius, Math.sin(a) * ring.radius, 0], pitch, yaw, ring.roll));
                let previous = project(orbitGeometry[index][0]);
                for (let i = 1; i <= RING_SEGMENTS; i++) {
                    const a = i * TAU / RING_SEGMENTS;
                    const next = project(orbitGeometry[index][i]);
                    const distance = ((Math.sign(ring.speed) * (angle - a)) % TAU + TAU) % TAU;
                    const glow = distance < 0.7 ? Math.pow(1 - distance / .7, 2) : 0;
                    segments.push({ a: previous, b: next, tint: ring.tint, glow, z: (previous.z + next.z) / 2 });
                    previous = next;
                }
                satellites.push({ p: point(angle), tint: ring.tint, radius: index === 0 ? 3 : 2.3 });
            });

            const drawOrbitLayer = (front: boolean) => {
                for (const s of segments) {
                    if ((s.z >= 0) !== front) continue;
                    const alpha = (front ? .48 : .18) + s.glow * .43;
                    line(s.a, s.b, `rgba(${s.tint},${alpha})`, .8 + s.glow * .7);
                }
                for (const { p, tint, radius } of satellites) {
                    if ((p.z >= 0) !== front) continue;
                    const r = radius * p.scale;
                    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4);
                    glow.addColorStop(0, `rgba(${tint},.38)`);
                    glow.addColorStop(1, `rgba(${tint},0)`);
                    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, r * 4, 0, TAU); ctx.fill();
                    ctx.fillStyle = `rgb(${tint})`; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
                }
            };
            drawOrbitLayer(false);

            // A solid illuminated sphere occludes the far-side orbit geometry.
            const radius = unit * silhouette;
            const spin = (point: Vec) => rotate(point, -.12, 0, -.06);
            const basis = (axis: Vec) => transform(spin(axis), orientation);
            const bx = basis([1, 0, 0]), by = basis([0, 1, 0]), bz = basis([0, 0, 1]);
            if (material?.render(bx, by, bz, parallaxX, parallaxY)) {
                ctx.drawImage(material.canvas, cx - radius, cy - radius, radius * 2, radius * 2);
            } else {
                if (material) { material.dispose(); material = null; }
                const body = ctx.createRadialGradient(cx - radius * .36, cy - radius * .48, radius * .04, cx, cy, radius * 1.12);
                body.addColorStop(0, "#686a73");
                body.addColorStop(.23, "#393b43");
                body.addColorStop(.55, "#202128");
                body.addColorStop(.85, "#101116");
                body.addColorStop(1, "#292a34");
                ctx.beginPath(); ctx.arc(cx, cy, radius, 0, TAU); ctx.fillStyle = body; ctx.fill();
                ctx.strokeStyle = "rgba(184,180,223,.40)"; ctx.lineWidth = 1.15; ctx.stroke();
                ctx.save(); ctx.clip();

                // Rotating 3D spherical lattice: front-facing segments only.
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
                // local surface decal. Only the camera-visible surface is rendered.
                const pixels = decalFrame.data;
                pixels.fill(0);
                for (let i = 0, n = 0; i < pixels.length; i += 4, n += 3) {
                    const x = normals[n], y = normals[n + 1], z = normals[n + 2];
                    if (!z) continue;
                    const localZ = x * bz[0] + y * bz[1] + z * bz[2];
                    const back = localZ < 0;
                    const localX = x * bx[0] + y * bx[1] + z * bx[2];
                    const localY = x * by[0] + y * by[1] + z * by[2];
                    const u = (back ? -localX : localX) / 2.025 + .5;
                    const v = localY / 2.025 + .5;
                    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
                    const tx = (back ? tileSize : 0) + Math.min(tileSize - 1.001, u * (tileSize - 1)), ty = Math.min(texture.height - 1.001, v * (texture.height - 1));
                    const ix = Math.floor(tx), iy = Math.floor(ty);
                    const fx = tx - ix, fy = ty - iy;
                    const off = (iy * texture.width + ix) * 4 + 3;
                    const alpha = (texturePixels[off] * (1-fx) + texturePixels[off+4] * fx) * (1-fy)
                        + (texturePixels[off+texture.width*4] * (1-fx) + texturePixels[off+texture.width*4+4] * fx) * fy;
                    if (!alpha) continue;
                    // The inlaid silver shares the planet's lighting and falls off at the limb.
                    const light = Math.max(0, -.35 * x - .45 * y + .82 * z);
                    if (back) {
                        const shade = .55 + .45 * light;
                        pixels[i] = texturePixels[off - 3] * shade;
                        pixels[i + 1] = texturePixels[off - 2] * shade;
                        pixels[i + 2] = texturePixels[off - 1] * shade;
                    } else {
                        pixels[i] = 130 + 94 * light;
                        pixels[i + 1] = 129 + 92 * light;
                        pixels[i + 2] = 156 + 85 * light;
                    }
                    pixels[i + 3] = alpha * Math.min(1, Math.max(0, (z - CORE_RADIUS / 5) * 5));
                }
                surface.putImageData(decalFrame, 0, 0);
                ctx.drawImage(decal, cx - radius, cy - radius, radius * 2, radius * 2);
                ctx.restore();

            }
            drawOrbitLayer(true);
            canvas.dataset.ready = "true";
        };

        const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; };
        const tick = (now: number) => {
            raf = 0;
            if (disposed || !visible || document.hidden || motion.matches) return;
            const dt = last ? Math.min((now - last) / 1000, .05) : 1 / 60;
            elapsed += dt;
            const easing = 1 - Math.exp(-dt * 25);
            const dx = pendingX * easing, dy = pendingY * easing;
            pendingX -= dx; pendingY -= dy;
            if (pointerId === null) {
                const decay = Math.exp(-dt * 5);
                const idle = Math.min(1, Math.max(0, (now - releaseTime - 400) / 1200));
                orientation = increment(orientation, dy + velocityY * dt, dx + velocityX * dt + dt * TAU / 75 * idle);
                velocityX *= decay; velocityY *= decay;
            } else orientation = increment(orientation, dy, dx);
            parallaxX += (targetLightX-parallaxX)*easing;
            parallaxY += (targetLightY-parallaxY)*easing;
            last = now;
            draw(elapsed);
            if (material) raf = requestAnimationFrame(tick);
            else last = 0;
        };
        const sync = () => {
            stop();
            if (motion.matches) {
                orientation = increment(orientation, pendingY, pendingX);
                pendingX = pendingY = velocityX = velocityY = 0;
                parallaxX = parallaxY = targetLightX = targetLightY = 0;
            }
            if (disposed || !visible || document.hidden || !width || !height) return;
            draw(elapsed);
            if (!motion.matches && material) raf = requestAnimationFrame(tick);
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
            const yaw = dx * .0075, pitch = dy * .0075;
            if (motion.matches || !material) {
                orientation = increment(orientation, pitch, yaw);
                draw(elapsed);
            } else { pendingX += yaw; pendingY += pitch; }
        };
        const onPointerDown = (event: PointerEvent) => {
            if (pointerId !== null || event.button !== 0) return;
            pointerId = event.pointerId;
            pointerX = event.clientX; pointerY = event.clientY;
            velocityX = velocityY = 0; lastPointerTime = performance.now();
            canvas.setPointerCapture(event.pointerId);
            canvas.style.cursor = "grabbing";
        };
        const onPointerMove = (event: PointerEvent) => {
            if (!motion.matches) {
                const bounds = canvas.getBoundingClientRect();
                targetLightX = Math.max(-1, Math.min(1, (event.clientX - bounds.left) / bounds.width * 2 - 1));
                targetLightY = Math.max(-1, Math.min(1, (event.clientY - bounds.top) / bounds.height * 2 - 1));
            }
            if (pointerId !== event.pointerId) return;
            const dx = event.clientX - pointerX, dy = event.clientY - pointerY;
            const now = performance.now(), seconds = Math.max(.016, (now-lastPointerTime)/1000);
            velocityX = Math.max(-2, Math.min(2, dx * .0075 / seconds));
            velocityY = Math.max(-2, Math.min(2, dy * .0075 / seconds));
            lastPointerTime = now;
            rotateView(dx, dy);
            pointerX = event.clientX; pointerY = event.clientY;
        };
        const endDrag = (event: PointerEvent) => {
            if (pointerId !== event.pointerId) return;
            pointerId = null;
            releaseTime = performance.now();
            if (releaseTime-lastPointerTime > 100 || event.type !== "pointerup" || motion.matches) velocityX = velocityY = 0;
            canvas.style.cursor = "";
            if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
        };
        const onPointerLeave = () => { targetLightX = targetLightY = 0; };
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
        canvas.addEventListener("pointerleave", onPointerLeave);
        canvas.addEventListener("keydown", onKeyDown);
        const observer = new ResizeObserver(resize);
        observer.observe(canvas);
        const intersection = new IntersectionObserver(([entry]) => { visible = Boolean(entry?.isIntersecting); sync(); });
        intersection.observe(canvas);
        motion.addEventListener("change", sync);
        document.addEventListener("visibilitychange", sync);
        resize();
        return () => {
            disposed = true; stop(); observer.disconnect(); intersection.disconnect(); material?.dispose();
            delete canvas.dataset.ready;
            canvas.removeEventListener("pointerdown", onPointerDown);
            canvas.removeEventListener("pointermove", onPointerMove);
            canvas.removeEventListener("pointerup", endDrag);
            canvas.removeEventListener("pointercancel", endDrag);
            canvas.removeEventListener("lostpointercapture", endDrag);
            canvas.removeEventListener("pointerleave", onPointerLeave);
            canvas.removeEventListener("keydown", onKeyDown);
            motion.removeEventListener("change", sync); document.removeEventListener("visibilitychange", sync);
        };
    }, [desktop]);

    return <div className="admin-orbit-stage">
        <canvas ref={canvasRef} tabIndex={0} aria-label="Interactive Orbix orbital model. Drag or use arrow keys to rotate."
            className="absolute inset-0 h-full w-full cursor-grab touch-pan-y focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#b8b5e8]/50" />
        <OrbixLogo ref={logoRef} className="hidden" />
    </div>;
}
