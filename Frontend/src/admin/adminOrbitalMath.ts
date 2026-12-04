export type Vec = readonly [number, number, number];
export type Quaternion = readonly [number, number, number, number];
function multiply(a: Quaternion, b: Quaternion): Quaternion {
    const [x,y,z,w] = a, [X,Y,Z,W] = b;
    return [w*X+x*W+y*Z-z*Y, w*Y-x*Z+y*W+z*X, w*Z+x*Y-y*X+z*W, w*W-x*X-y*Y-z*Z];
}
export function increment(q: Quaternion, pitch: number, yaw: number): Quaternion {
    const angle = Math.hypot(pitch,yaw);
    if (angle < 1e-8) return q;
    const scale = Math.sin(angle/2)/angle;
    const result = multiply([pitch*scale,yaw*scale,0,Math.cos(angle/2)],q);
    const norm = Math.hypot(...result);
    return [result[0]/norm,result[1]/norm,result[2]/norm,result[3]/norm];
}
export function transform([x,y,z]: Vec, [a,b,c,w]: Quaternion): Vec {
    const u=2*(b*z-c*y), v=2*(c*x-a*z), t=2*(a*y-b*x);
    return [x+w*u+b*t-c*v,y+w*v+c*u-a*t,z+w*t+a*v-b*u];
}

