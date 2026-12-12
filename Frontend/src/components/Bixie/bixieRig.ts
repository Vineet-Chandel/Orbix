import type { Geometry } from "./bixieGeometry";
import type { Expression } from "./bixieExpressions";
import { FACE_PROFILE } from "./bixieFaceProfile";

export type Point = [number,number];
const TAU=Math.PI*2;
const SEGMENTS=64,RINGS=7;
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
export function faceDepth(x:number,y:number){
    let i=0;
    while(i<FACE_PROFILE.length-2&&y>FACE_PROFILE[i+1][0])i++;
    const a=FACE_PROFILE[i],b=FACE_PROFILE[i+1];
    const t=Math.max(0,Math.min(1,(y-a[0])/(b[0]-a[0])));
    const rx=mix(a[1],b[1],t),rz=mix(a[2],b[2],t),c=mix(a[3],b[3],t),exp=mix(a[4],b[4],t);
    return c+rz*Math.pow(Math.max(0,1-Math.pow(Math.abs(x)/Math.max(rx,.001),2/exp)),exp/2);
}
/** Shader lookup interpolates the same loft used to build the actual GLB. */
export const FACE_DEPTH_GLSL = `
float faceDepth(vec2 xy) {
    vec4 a=vec4(.001,.001,.07,1.), b=a;
    float ya=-.665,yb=-.664;
    ${FACE_PROFILE.slice(0,-1).map((row,i)=>{
        const next=FACE_PROFILE[i+1];
        const v=(r:readonly number[])=>`vec4(${r.slice(1).map(n=>n.toFixed(6)).join(",")})`;
        return `${i===0?"if":"else if"}(xy.y<=${next[0].toFixed(6)}${i===FACE_PROFILE.length-2?" || true":""}){a=${v(row)};b=${v(next)};ya=${row[0].toFixed(6)};yb=${next[0].toFixed(6)};}`;
    }).join("\n")}
    vec4 p=mix(a,b,clamp((xy.y-ya)/(yb-ya),0.,1.));
    return p.z+p.y*pow(max(0.,1.-pow(abs(xy.x)/max(p.x,.001),2./p.w)),p.w*.5);
}`;

export type Contour=(t:number)=>Point;
const oval=(rx:number,ry:number):Contour=>t=>[rx*Math.sin(t),ry*Math.cos(t)];
const arch=(width:number,curve:number,thickness:number):Contour=>t=>{
    const x=Math.sin(t), y=Math.cos(t);
    return [width*x,curve*(1-x*x)+thickness*y];
};
const heart:Contour=t=>{
    // A continuous stylized heart, not joined spheres; t=0 is the top cleft.
    const x=16*Math.sin(t)**3;
    const y=13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t);
    return [x*.0082,(y+2)*.0082];
};
const star:Contour=t=>{
    // Bevelled four-point star, with gentle concave edges.
    const x=Math.sin(t), ax=Math.abs(x), y=Math.cos(t);
    const h=ax<.24?1-ax*3.2:.232*(1-ax)/.76;
    return [.119*x,.139*Math.sign(y)*h];
};
export function eyeContour(eye:Expression["eye"],side:number,blink=1):Contour{
    if(eye==="heart")return heart;
    if(eye==="star")return star;
    if(eye==="smile"||(eye==="wink"&&side===1))return arch(.105,.055,.019);
    if(eye==="closed")return arch(.105,-.037,.018);
    if(eye==="distressed")return arch(.106,.035,.025);
    if(eye==="cross")return t=>{
        const x=Math.sin(t), y=Math.cos(t);return [.10*x,(Math.abs(x)*.56+.20)*.10*Math.sign(y)];
    };
    return oval(.075,Math.max(.015,(eye==="narrow"?.110:.195)*blink));
}
export function mouthContour(mouth:Expression["mouth"]):Contour{
    if(mouth==="round")return oval(.058,.086);
    if(mouth==="open")return t=>{
        const x=Math.sin(t), y=Math.cos(t);
        return [.145*x, -.025 + (y>0?.037:.109)*y + .035*x*x];
    };
    if(mouth==="distress")return t=>{const x=Math.sin(t),y=Math.cos(t);return [.112*x,.045*(1-x*x)+(y>0?.038:.065)*y-.020];};
    if(mouth==="grimace")return arch(.122,.032,.039);
    if(mouth==="sad")return arch(.115,.046,.015);
    if(mouth==="smile")return arch(.105,-.04,.014);
    if(mouth==="tongue")return oval(.09,.065);
    if(mouth==="speaking")return oval(.068,.041);
    // Two upward corners and a tiny central nose curve in a single mouth ribbon.
    return t=>{const x=Math.sin(t),y=Math.cos(t);return [.105*x,-.034*Math.sin(Math.PI*Math.abs(x))+.010*y];};
}
export function blendContour(a:Contour,b:Contour,t:number):Contour{
    return angle=>{const p=a(angle),q=b(angle);return [mix(p[0],q[0],t),mix(p[1],q[1],t)];};
}
/** Shared-topology bevelled patch for the expression morph engine.
 * x/y are surface parameters; z is the small displacement above the skin. */
export function patchGeometry(contour:Contour,depth=.018,edge=.008):Geometry{
    const vertices=new Float32Array((RINGS+1)*SEGMENTS*6);
    const indices=new Uint16Array(RINGS*SEGMENTS*6);
    // A strip between paired upper and lower outline points. This preserves
    // concave curls (smiles, winks, cat mouth) instead of filling their interior.
    for(let j=0;j<SEGMENTS;j++){
        const t=-Math.PI/2+Math.PI*j/(SEGMENTS-1),upper=contour(t),lower=contour(Math.PI-t);
        const edgeT=Math.sin(Math.PI*j/(SEGMENTS-1));
        for(let r=0;r<=RINGS;r++){
            const u=r/RINGS, cross=u*2-1, index=(r*SEGMENTS+j)*6;
            const z=edge+depth*Math.sqrt(Math.max(0,1-cross*cross))*edgeT;
            const nx=Math.sin(t)*.24,ny=-cross*.28,nz=Math.sqrt(Math.max(0,1-nx*nx-ny*ny));
            vertices.set([mix(upper[0],lower[0],u),mix(upper[1],lower[1],u),z,nx,ny,nz],index);
        }
    }
    let k=0;
    for(let r=0;r<RINGS;r++)for(let j=0;j<SEGMENTS-1;j++){
        const a=r*SEGMENTS+j,b=a+1,c=a+SEGMENTS,d=b+SEGMENTS;
        indices.set([a,b,c,b,d,c],k);k+=6;
    }
    return {vertices,indices:indices.subarray(0,k)};

}
export function tearGeometry(side:number,highlight=false):Geometry{
    const vertices:number[]=[],indices:number[]=[],rows=32,cols=16;
    for(let i=0;i<=rows;i++){
        const t=i/rows,y=-.111-.32*t,x=side*(.245+.032*Math.sin(t*Math.PI*.8));
        const width=.060*(.55+.45*Math.sin(Math.PI*t)**.60)*(1-.65*t);
        for(let j=0;j<=cols;j++){
            const u=j/cols*2-1,z=.008+.025*Math.sqrt(Math.max(0,1-u*u))*Math.sin(Math.PI*(.09+.86*t));
            if(highlight){
                const h=-.30+u*.16;
                vertices.push(x+h*width,y,z+.010,0,0,1);
            }else vertices.push(x+u*width,y,z,u*.55,0,Math.sqrt(1-u*u*.3025));
        }
    }
    for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
        const a=i*(cols+1)+j,b=a+1,c=a+cols+1,d=c+1;indices.push(a,b,c,b,d,c);
    }
    return {vertices:new Float32Array(vertices),indices:new Uint16Array(indices)};
}
export function glassesGeometry(frame:boolean):Geometry{
    const vertices:number[]=[],indices:number[]=[],rings=frame?2:7;
    for(let i=0;i<=rings;i++){
        const r=frame?.82+.18*i/rings:Math.max(.0001,i/rings);
        for(let j=0;j<SEGMENTS;j++){
            const t=j*TAU/SEGMENTS,s=Math.sin(t),c=Math.cos(t);
            const x=.188*Math.sign(s)*Math.abs(s)**.65,y=.135*Math.sign(c)*Math.abs(c)**.70;
            vertices.push(x*r,y*r,frame?.035+.010*Math.sin(Math.PI*i/rings):.029+.014*(1-r*r),s*.14,c*.14,.98);
        }
    }
    for(let i=0;i<rings;i++)for(let j=0;j<SEGMENTS;j++){
        const a=i*SEGMENTS+j,b=i*SEGMENTS+(j+1)%SEGMENTS,c=a+SEGMENTS,d=b+SEGMENTS;indices.push(a,b,c,b,d,c);
    }
    return {vertices:new Float32Array(vertices),indices:new Uint16Array(indices)};
}
export const blushContour=oval(.12,.056);
