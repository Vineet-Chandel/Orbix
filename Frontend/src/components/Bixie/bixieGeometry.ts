export type Vec3 = [number, number, number];
export type Geometry = { vertices: Float32Array; indices: Uint16Array };

/** Smooth unit sphere, with normals derived directly from its surface. */
export function sphereGeometry(segments = 40, rings = 28): Geometry {
    const vertices: number[] = [], indices: number[] = [];
    for (let j = 0; j <= rings; j++) {
        const theta = Math.PI * j / rings;
        for (let i = 0; i <= segments; i++) {
            const phi = 2 * Math.PI * i / segments;
            const x = Math.sin(theta) * Math.cos(phi), y = Math.cos(theta), z = Math.sin(theta) * Math.sin(phi);
            vertices.push(x, y, z, x, y, z);
        }
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < segments; i++) {
        const a = j * (segments + 1) + i, b = a + segments + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
    return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

/** Rounded tube in the XY plane; used for the actual headphone band and facial curves. */
export function tubeGeometry(points: readonly Vec3[], radius: number, sides = 12): Geometry {
    const vertices: number[] = [], indices: number[] = [];
    for (let i = 0; i < points.length; i++) {
        const p = points[i], prev = points[Math.max(0, i - 1)], next = points[Math.min(points.length - 1, i + 1)];
        const dx = next[0] - prev[0], dy = next[1] - prev[1], len = Math.hypot(dx, dy) || 1;
        for (let j = 0; j <= sides; j++) {
            const t = j * 2 * Math.PI / sides;
            const nx = -dy / len * Math.cos(t), ny = dx / len * Math.cos(t), nz = Math.sin(t);
            vertices.push(p[0] + radius * nx, p[1] + radius * ny, p[2] + radius * nz, nx, ny, nz);
        }
    }
    for (let i = 0; i < points.length - 1; i++) for (let j = 0; j < sides; j++) {
        const a = i * (sides + 1) + j, b = a + sides + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

export function arcPoints(rx: number, ry: number, start: number, end: number, segments = 48): Vec3[] {
    return Array.from({length: segments + 1}, (_, i) => {
        const t = start + (end - start) * i / segments;
        return [rx * Math.cos(t), ry * Math.sin(t), 0];
    });
}

/** A faceted, bevel-like four-point jewel with front and rear volume. */
export function sparkleGeometry(): Geometry {
    const vertices: number[] = [], indices: number[] = [];
    const ring: Vec3[] = Array.from({length:8},(_,i)=>{
        const a = i * Math.PI / 4, r = i % 2 === 0 ? 1 : .28;
        return [Math.cos(a)*r, Math.sin(a)*r, 0];
    });
    for (const side of [1,-1]) for(let i=0;i<8;i++){
        const a=ring[i], b=ring[(i+1)%8], c:Vec3=[0,0,side*.42];
        const u=a.map((v,j)=>v-c[j]), v=b.map((v,j)=>v-c[j]);
        const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
        const len=Math.hypot(...n)||1, base=vertices.length/6;
        for(const p of [c,a,b]) vertices.push(...p,...n.map(x=>x/len*side));
        indices.push(base,base+1,base+2);
    }
    return {vertices:new Float32Array(vertices),indices:new Uint16Array(indices)};
}

/** Superellipsoid with rounded rectangular silhouette and analytic surface normals. */
export function cushionGeometry(exponent = .72): Geometry {
    const mesh = sphereGeometry(48, 36);
    for (let i=0;i<mesh.vertices.length;i+=6) {
        const p = [mesh.vertices[i],mesh.vertices[i+1],mesh.vertices[i+2]];
        const q = p.map(v=>Math.sign(v)*Math.pow(Math.abs(v),exponent));
        const n = q.map(v=>Math.sign(v)*Math.pow(Math.abs(v),2/exponent-1));
        const len = Math.hypot(...n)||1;
        mesh.vertices.set([...q,...n.map(v=>v/len)],i);
    }
    return mesh;
}
