import { sphereGeometry, sparkleGeometry, tubeGeometry, type Geometry, type Vec3 } from "./bixieGeometry";
import { armSide, batchBixieParts, type BixiePart } from "./bixieAsset";
import { FACE_DEPTH_GLSL, blendContour, eyeContour, mouthContour, patchGeometry, tearGeometry, glassesGeometry, blushContour, type Contour } from "./bixieRig";
import { DEFAULT_LANDING_YAW, greetingPose, blinkAmount } from "./bixieMotion";
import { EXPRESSION, type BixieMood } from "./bixieExpressions";

type Mesh = { vertices: WebGLBuffer; indices: WebGLBuffer; count: number; source: Uint16Array; wire?: WebGLBuffer; wireCount?:number };
export type BixieInspection = { mode: 0|1|2|3; fullBust:boolean; zoom?:number; greetingTime?:number };
type Material = [number, number, number, number];
const mat = (hex: string, shine = .15): Material => [Number.parseInt(hex.slice(0,2),16)/255, Number.parseInt(hex.slice(2,4),16)/255, Number.parseInt(hex.slice(4,6),16)/255, shine];
const face=mat("f8e6dd",.19), red=mat("d90e34",.78), dark=mat("29242e",.38), ink=mat("211b24",.32), white=mat("fffaf4",.25), gold=mat("ffcf45",.65), pink=mat("f18b9c",.22), water=mat("70caff",.95);

const VERT = `
attribute vec3 aPosition; attribute vec3 aNormal;
uniform vec3 uCenter; uniform vec3 uScale; uniform float uAngle;
uniform vec2 uHead; uniform float uTilt; uniform float uIsHead; uniform float uView; uniform vec4 uArm;
uniform float uFit; uniform float uBob; uniform float uFrame;
varying float vPatchDepth;
${FACE_DEPTH_GLSL}
varying vec3 vNormal; varying vec3 vPosition; varying vec3 vLocal;
mat3 yaw(float t){float c=cos(t),s=sin(t);return mat3(c,0.,-s,0.,1.,0.,s,0.,c);}
mat3 roll(float t){float c=cos(t),s=sin(t);return mat3(c,s,0.,-s,c,0.,0.,0.,1.);}
mat3 pitch(float t){float c=cos(t),s=sin(t);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);}
void main(){
  float c=cos(uAngle),s=sin(uAngle);
  mat3 r=mat3(c,s,0.,-s,c,0.,0.,0.,1.);
  vec3 p=r*(aPosition*uScale)+uCenter;
  vec3 n=normalize(r*(aNormal/max(uScale,vec3(.001))));
  vPatchDepth=aPosition.z;
  if(uFit>.5){
    vec2 xy=p.xy-vec2(0.,uBob);
    p.z+=faceDepth(xy);
    vec3 fitted=normalize(vec3(-(faceDepth(xy+vec2(.002,0.))-faceDepth(xy-vec2(.002,0.)))/.004,-(faceDepth(xy+vec2(0.,.002))-faceDepth(xy-vec2(0.,.002)))/.004,1.));
    n=normalize(fitted+vec3(n.xy*.55,0.));
  }
  vLocal=p;
  if(abs(uArm.x)>.5){
    float side=uArm.x;
    vec3 shoulder=vec3(side*.48,-.88+uBob,.02), elbow=vec3(side*.58,-1.19+uBob,.05), wrist=vec3(side*.61,-1.51+uBob,.08);
    float hand=smoothstep(1.49,1.58,-p.y+uBob), fore=smoothstep(1.08,1.31,-p.y+uBob);
    mat3 wr=roll(side*uArm.w*hand); p=wr*(p-wrist)+wrist; n=wr*n;
    mat3 er=roll(side*uArm.z*fore); p=er*(p-elbow)+elbow; n=er*n;
    float root=smoothstep(.78,1.04,-vLocal.y+uBob);
    mat3 sr=roll(side*uArm.y*root); p=sr*(p-shoulder)+shoulder; n=sr*n;
    p.z+=sin(uArm.y)*root*.10;
  }
  mat3 h=roll(uTilt*uIsHead)*yaw(uHead.x*uIsHead)*pitch(uHead.y*uIsHead);
  p=h*(p-vec3(0.,.05,0.))+vec3(0.,.05,0.);
  p=yaw(uView)*p;
  vNormal=normalize(yaw(uView)*h*n); vPosition=p;
  gl_Position=vec4(p.x/(1.43*uFrame),(p.y+.10+.40*(uFrame-1.))/(1.51*uFrame),-p.z/5.,1.);
}`;
const FRAG = `
precision mediump float;
varying vec3 vNormal; varying vec3 vPosition; varying vec3 vLocal;
uniform vec4 uMaterial; uniform float uOpacity; uniform float uSoft;
uniform float uLinear; uniform float uSkin; uniform float uPart; uniform float uInspect;
varying float vPatchDepth;
const float PI=3.14159265;
vec3 srgbToLinear(vec3 c){return pow(c,vec3(2.2));}
vec3 studio(vec3 N,vec3 V,vec3 L,vec3 base,float rough,vec3 light){
  vec3 H=normalize(V+L);
  float nl=max(dot(N,L),0.), nv=max(dot(N,V),.001), nh=max(dot(N,H),0.), vh=max(dot(V,H),0.);
  float a=rough*rough, a2=a*a, d=a2/(PI*pow(nh*nh*(a2-1.)+1.,2.)+.00001);
  float k=(rough+1.)*(rough+1.)/8.;
  float g=nl/(nl*(1.-k)+k)*nv/(nv*(1.-k)+k);
  vec3 F=vec3(.04)+vec3(.96)*pow(1.-vh,5.);
  vec3 spec=d*g*F/max(4.*nl*nv,.001);
  return (base*(1.-F)/PI+spec)*light*nl;
}
void main(){
  vec3 n=normalize(vNormal), v=vec3(0.,0.,1.);
  vec3 base=mix(srgbToLinear(uMaterial.rgb),uMaterial.rgb,uLinear);
  float rough=clamp(1.-uMaterial.a,.14,.95);
  // Broad warm diffuse hemispheric fill; two area-light approximations and a subtle rim.
  vec3 color=base*mix(vec3(.49,.42,.40),vec3(.78,.74,.72),n.y*.5+.5);
  color+=studio(n,v,normalize(vec3(-.55,.85,1.7)),base,rough,vec3(1.43,1.32,1.24));
  color+=studio(n,v,normalize(vec3(.95,.22,1.2)),base,rough,vec3(.53,.55,.58));
  color+=studio(n,v,normalize(vec3(.3,.9,-1.)),base,rough,vec3(.17));
  // White-preserving soft shoulder, no bloom or emissive outline.
  // Subtle contact shading where the sculpted fringe approaches the face.
  if(uSkin>.5){
    float fringe=exp(-pow((vLocal.y-.30)/.145,2.))*smoothstep(.18,.56,vLocal.z);
    float sides=smoothstep(.50,.73,abs(vLocal.x))*.11;
    color*=1.-.21*fringe-sides;
  }
  if(uPart==1.) color*=1.-.13*(1.-smoothstep(.13,.26,vLocal.y))*smoothstep(.2,.6,vLocal.z);
  if(uPart==2.) color*=1.-.12*exp(-pow((vLocal.y+.77)/.18,2.));
  // Analytic large softbox reflection for glossy lacquer and eyes. No
  // environment texture, bloom, or emissive halo.
  vec3 R=reflect(-v,n);
  float coat=pow(max(dot(R,normalize(vec3(-.48,.62,1.))),0.),mix(12.,45.,1.-rough))*pow(1.-rough,3.);
  color+=vec3(.20,.19,.18)*coat;
  color=color/(vec3(1.)+.12*color);
  color=pow(clamp(color,0.,1.),vec3(1./2.2));
  if(uInspect==1.)color=pow(base,vec3(1./2.2));
  if(uInspect==2.)color=n*.5+.5;
  if(uInspect==3.)color=vec3(.26,.21,.25);
  float edge=uSoft>.5?smoothstep(.008,.026,vPatchDepth):1.;
  gl_FragColor=vec4(color,uOpacity*edge);
}`;

function program(gl: WebGLRenderingContext) {
    const p = gl.createProgram();
    if (!p) throw new Error("WebGL program unavailable");
    for (const [type, source] of [[gl.VERTEX_SHADER,VERT],[gl.FRAGMENT_SHADER,FRAG]] as const) {
        const shader = gl.createShader(type);
        if (!shader) throw new Error("WebGL shader unavailable");
        gl.shaderSource(shader,source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) { const message=gl.getShaderInfoLog(shader); gl.deleteShader(shader); gl.deleteProgram(p); throw new Error(message || "Shader compile failed"); }
        gl.attachShader(p,shader); gl.deleteShader(shader);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p,gl.LINK_STATUS)) { const message=gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error(message || "Shader link failed"); }
    return p;
}

const curve = (fn: (t:number)=>Vec3) => tubeGeometry(Array.from({length:25},(_,i)=>fn(i/24)),.018);
export function createBixieRenderer(canvas: HTMLCanvasElement, parts:BixiePart[]) {
    const context=canvas.getContext("webgl",{alpha:true,antialias:true,premultipliedAlpha:false,preserveDrawingBuffer:false});
    if(!context) throw new Error("WebGL unavailable");
    const gl: WebGLRenderingContext = context;
    const p=program(gl);
    const meshes: Mesh[]=[];
    const upload=(g:Geometry,dynamic=false):Mesh=>{
        const v=gl.createBuffer(), i=gl.createBuffer(); if(!v||!i) throw new Error("Mesh allocation failed");
        gl.bindBuffer(gl.ARRAY_BUFFER,v); gl.bufferData(gl.ARRAY_BUFFER,g.vertices,dynamic?gl.DYNAMIC_DRAW:gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,g.indices,gl.STATIC_DRAW);
        const mesh:Mesh={vertices:v,indices:i,count:g.indices.length,source:g.indices}; meshes.push(mesh); return mesh;
    };
    const baseMeshes=batchBixieParts(parts).map(part=>({part,mesh:upload(part.geometry)}));
    const optional=new Map<string,Mesh>();
    function lazy(name:string,build:()=>Geometry){let mesh=optional.get(name);if(!mesh){mesh=upload(build());optional.set(name,mesh);}return mesh;}
    const facePatch=upload(patchGeometry(eyeContour("open",1)),true);
    const blushPatch=upload(patchGeometry(blushContour,.024),false);
    const brow=upload(curve(t=>[(t-.5)*.17,.024*Math.sin(Math.PI*t),.015]));
    const bridge=()=>lazy("bridge",()=>curve(t=>[(t-.5)*.15,.032*Math.sin(Math.PI*t),.038]));
    const sphere=()=>lazy("propSphere",()=>sphereGeometry(28,20));
    const star=()=>lazy("sparkle",()=>sparkleGeometry());
    const pos=gl.getAttribLocation(p,"aPosition"), normal=gl.getAttribLocation(p,"aNormal");
    const uniforms=Object.fromEntries(["uCenter","uScale","uAngle","uMaterial","uOpacity","uSoft","uHead","uIsHead","uView","uTilt","uArm","uPart","uFrame","uInspect","uLinear","uFit","uBob","uSkin"].map(n=>[n,gl.getUniformLocation(p,n)]));
    gl.useProgram(p); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.enableVertexAttribArray(pos); gl.enableVertexAttribArray(normal);
    const draw=(mesh:Mesh, center:Vec3, scale:Vec3, material:Material, angle=0, opacity=1, soft=0, head=true, linear=false, fit=false, skin=false, arm=0, part=0)=>{
        gl.bindBuffer(gl.ARRAY_BUFFER,mesh.vertices); gl.vertexAttribPointer(pos,3,gl.FLOAT,false,24,0); gl.vertexAttribPointer(normal,3,gl.FLOAT,false,24,12);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,mesh.indices);
        gl.uniform3fv(uniforms.uCenter,center); gl.uniform3fv(uniforms.uScale,scale); gl.uniform1f(uniforms.uAngle,angle);
        gl.uniform4f(uniforms.uArm,arm,arm===1?wave.shoulder:0,arm===1?wave.elbow:0,arm===1?wave.wrist:0); gl.uniform1f(uniforms.uPart,part);
        gl.uniform1f(uniforms.uFit,fit?1:0);gl.uniform1f(uniforms.uSkin,skin?1:0);
        gl.uniform1f(uniforms.uIsHead,head?1:0); gl.uniform1f(uniforms.uLinear,linear?1:0);
        gl.uniform4fv(uniforms.uMaterial,material); gl.uniform1f(uniforms.uOpacity,opacity); gl.uniform1f(uniforms.uSoft,soft);
        if(inspection.mode===3){
            if(!mesh.wire){
                const wire=gl.createBuffer();
                if(wire){
                    const src=mesh.source,out=new Uint16Array(src.length*2);
                    for(let i=0;i<src.length;i+=3)out.set([src[i],src[i+1],src[i+1],src[i+2],src[i+2],src[i]],i*2);
                    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,wire);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,out,gl.STATIC_DRAW);
                    mesh.wire=wire;mesh.wireCount=out.length;
                }
            }
            if(mesh.wire){gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,mesh.wire);gl.drawElements(gl.LINES,mesh.wireCount!,gl.UNSIGNED_SHORT,0);}
        }else gl.drawElements(gl.TRIANGLES,mesh.count,gl.UNSIGNED_SHORT,0);
    };
    let bob=0; let wave=greetingPose(3);let inspection:BixieInspection={mode:0,fullBust:false};
    const ball=(x:number,y:number,z:number,rx:number,ry:number,rz:number,m:Material,angle=0,opacity=1,soft=0)=>draw(sphere(),[x,y+bob,z],[rx,ry,rz],m,angle,opacity,soft,y>-.55);
    let lastReplay=0; let gx=0,gy=0, hx=0,hy=0,lastTime=0, previous:BixieMood="neutral", current:BixieMood="neutral", changed=0;
    const shape=(mood:BixieMood)=>EXPRESSION[mood];
    const spark=(x:number,y:number,z:number,s:number,phase:number)=>{
        draw(star(),[x,y+bob,z],[.105*s,.135*s,.065*s],gold,phase);
    };
    function patch(contour:Contour,x:number,y:number,material:Material,depth=.018,opacity=1,z=0){
        if(opacity<=.001)return;
        const data=patchGeometry(contour,depth);
        gl.bindBuffer(gl.ARRAY_BUFFER,facePatch.vertices);gl.bufferSubData(gl.ARRAY_BUFFER,0,data.vertices);
        draw(facePatch,[x,y+bob,z],[1,1,1],material,0,opacity,0,true,false,true);
    }
    const snapshot=(c:Contour):Contour=>{
        const points=Array.from({length:128},(_,i)=>c(i*Math.PI*2/128));
        return t=>{
            const f=((t/(2*Math.PI)*128)%128+128)%128,i=Math.floor(f),d=f-i;
            const p=points[i],q=points[(i+1)%128];
            return [p[0]+(q[0]-p[0])*d,p[1]+(q[1]-p[1])*d];
        };
    };
    let sourceEyes=[eyeContour("open",-1),eyeContour("open",1)],sourceMouth=mouthContour("cat");
    let lastEyes=sourceEyes,lastMouth=sourceMouth;
    const colorMix=(a:Material,b:Material,t:number):Material=>a.map((x,i)=>x+(b[i]-x)*t) as Material;
    const eyeMaterial=(eye:string)=>eye==="heart"?mat("e6103f",.75):eye==="star"?gold:mat("20151a",.58);
    const resize=(quality=1)=>{
        const rect=canvas.getBoundingClientRect(), scale=Math.min(window.devicePixelRatio||1,2);
        const w=Math.max(1,Math.min(800,Math.round(rect.width*scale*quality))),h=Math.max(1,Math.round(w*236/260));
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;} gl.viewport(0,0,w,h);
    };
    function render(mood:BixieMood,look:{x:number;y:number},time:number,reduced:boolean,view=DEFAULT_LANDING_YAW,inspect:BixieInspection={mode:0,fullBust:false},replay=0) {
        if(gl.isContextLost()) return;
        inspection=inspect;gl.uniform1f(uniforms.uFrame,(inspect.fullBust?1.25:1)/(inspect.zoom??1));gl.uniform1f(uniforms.uInspect,inspect.mode);
        if(mood!==current||lastReplay!==replay){lastReplay=replay;
            sourceEyes=lastEyes.map(snapshot);sourceMouth=snapshot(lastMouth);
            previous=current;current=mood;changed=time;
        }
        const elapsed=reduced?1:Math.min(1,Math.max(0,(time-changed)/360));
        const mix=elapsed*elapsed*(3-2*elapsed), a=shape(previous), b=shape(current);
        const expression=mix<.5?a:b;
        const blink=reduced?1:blinkAmount(time);
        const dt=Math.min(.1,Math.max(0,(time-lastTime)/1000));lastTime=time;
        const eyeAlpha=reduced?1:1-Math.exp(-dt*12), headAlpha=reduced?1:1-Math.exp(-dt*4);
        gx+=(look.x*.009-gx)*eyeAlpha; gy+=(-look.y*.008-gy)*eyeAlpha;
        hx+=(look.x*.026-hx)*headAlpha;hy+=(look.y*.014-hy)*headAlpha;
        const sadness=(a.tear??0)*(1-mix)+(b.tear??0)*mix;
        const tilt=(previous==="love"?.06:0)*(1-mix)+(current==="love"?.06:0)*mix;
        gl.uniform2f(uniforms.uHead,reduced?0:hx,reduced?-.04*sadness:hy+.06*sadness);gl.uniform1f(uniforms.uTilt,tilt);gl.uniform1f(uniforms.uView,view);
        if (current==="greeting") {
            const scrubTime = reduced ? inspect.greetingTime : undefined;
            wave = scrubTime === undefined ? greetingPose((time-changed)/1000, reduced) : greetingPose(scrubTime);
        } else {
            wave=previous==="greeting"?{shoulder:wave.shoulder*(1-mix),elbow:wave.elbow*(1-mix),wrist:wave.wrist*(1-mix)}:greetingPose(3);
        }
        bob=reduced?0:Math.sin(time/650)*.012+(current==="laughing"?Math.sin(time/100)*.012*mix:0); gl.uniform1f(uniforms.uBob,bob);
        gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        // Loaded offline-authored continuous meshes; batches share dielectric PBR values.
        for(const {part,mesh} of baseMeshes)
            draw(mesh,[0,bob,0],[1,1,1],[...part.color,1-part.roughness],0,1,0,part.head,true,false,part.name.includes("head.face"),armSide(part.name),part.name.includes("head.wool")?1:part.name.startsWith("body.")?2:0);
        const blush=a.blush+(b.blush-a.blush)*mix;
        gl.depthMask(false);
        for(const side of [-1,1])draw(blushPatch,[side*.40,-.215+bob,0],[1,1,1],pink,0,blush*.45,1,true,false,true);
        gl.depthMask(true);
        // Shared topology morphs, projected onto the face's actual loft. The shape
        // remains attached even at a three-quarter or side camera angle.
        lastEyes=[-1,1].map((side,i)=>{
            const target=eyeContour(b.eye,side,blink);
            const contour=mix===1?target:blendContour(sourceEyes[i],target,mix);
            const open=b.eye==="open"||b.eye==="narrow"||b.eye==="wink";
            patch(contour,side*.245+(open?gx:gx*.45),.025+(open?gy:gy*.45),colorMix(eyeMaterial(a.eye),eyeMaterial(b.eye),mix),.022,1-(a.accessory==="glasses"?1-mix:0)-(b.accessory==="glasses"?mix:0));
            const browTilt=a.brow+(b.brow-a.brow)*mix;
            if(Math.abs(browTilt)>.15)draw(brow,[side*.245,.255+bob,.003],[.9,.8,1],ink,side*browTilt*.48,Math.min(1,Math.abs(browTilt)*2),0,true,false,true);
            return contour;
        });
        const targetMouth=mouthContour(b.mouth);
        lastMouth=mix===1?targetMouth:blendContour(sourceMouth,targetMouth,mix);
        patch(lastMouth,0,-.265,b.mouth==="open"||b.mouth==="distress"||b.mouth==="tongue"||b.mouth==="speaking"?mat("421821",.38):ink,.012);
        if(b.mouth==="cat"&&mix>.5){
            patch(t=>[.022*Math.sin(t),.012*Math.cos(t)],0,-.228,ink,.006,mix,.003);
            patch(t=>[.008*Math.sin(t),.017*Math.cos(t)],0,-.248,ink,.006,mix,.003);
        }
        // Small tongue and teeth follow the fitted mouth; no floating black curves.
        const openOpacity=b.mouth==="open"||b.mouth==="tongue"||b.mouth==="grimace"?mix:0;
        if(openOpacity>.01){
            const tongue=b.mouth!=="grimace";
            patch(t=>{const x=Math.sin(t),y=Math.cos(t);return [.076*x,-.013*x*x+(y>0?.026:.016)*y];},0,tongue?-.327:-.255,tongue?mat("ef7183",.36):white,.009,openOpacity,.021);
        }
        const prop=expression.accessory;
        const strength=prop===a.accessory&&prop===b.accessory?1:mix<.5?1-mix*2:(mix-.5)*2;
        if(prop==="glasses"&&strength>.01){
            for(const side of [-1,1]){
                draw(lazy("lens",()=>glassesGeometry(false)),[side*.255,.045+bob,.015],[1,1,1],mat("29232e",.78),0,strength,0,true,false,true);
                draw(lazy("frame",()=>glassesGeometry(true)),[side*.255,.045+bob,.018],[1,1,1],dark,0,strength,0,true,false,true);
                const temple=lazy("temple"+side,()=>tubeGeometry([[side*.40,.06,.58],[side*.55,.07,.48],[side*.68,.06,.31],[side*.76,.03,.17]],.027,12));
                draw(temple,[0,bob,0],[1,1,1],dark,0,strength);
            }
            draw(bridge(),[0,.05+bob,.015],[1,1,1],dark,0,strength,0,true,false,true);
        }
        const tear=a.tear??0, nextTear=b.tear??0, wet=tear+(nextTear-tear)*mix;
        if(wet>.005){
            gl.depthMask(false);
            for(const side of [-1,1]){
                if(wet>.25&&wet<.8&&side===1)continue;
                const mesh=lazy("tear"+side,()=>tearGeometry(side));
                const flow=reduced?1:.94+.06*Math.sin(time/240+side);
                // Scale about the eyelid, retaining the continuous source.
                const length=Math.min(1.08,wet*1.15)*flow;
                const startY=b.eye==="distressed"?.014:b.eye==="smile"?.045:-.17;
                draw(mesh,[0,bob+startY+.111*length,.004],[1,length,1],water,0,Math.min(.92,wet*1.7),0,true,false,true);
                const highlight=lazy("tearGleam"+side,()=>tearGeometry(side,true));
                draw(highlight,[0,bob+startY+.111*length,.010],[1,length,1],white,0,Math.min(.55,wet),0,true,false,true);
            }
            gl.depthMask(true);
        }
        if(prop==="sparkles"&&strength>.01){
            const pulse=reduced?1:.9+.1*Math.sin(time/450);
            spark(.90,.91,.30,.8*pulse*strength,.1);spark(-.93,.61,.28,.48*pulse*strength,-.1);
        }
        if(prop==="question"||prop==="idea"||prop==="warning"||prop==="check"||prop==="anger"||prop==="sleep"||prop==="loading"){
            const y=.98,x=.94;
            if(prop==="loading"){for(let i=0;i<3;i++) ball(x-.12+i*.105,y,.32,.033,.033,.025,i===Math.floor(time/350)%3?gold:white);}
            else if(prop==="anger"){for(const i of [-1,1]){ball(x+i*.06,y,.3,.023,.105,.028,red);ball(x,y+i*.06,.3,.105,.023,.028,red);}}
            else if(prop==="idea"){ball(x,y,.35,.095,.115,.082,gold);ball(x,y-.109,.35,.05,.039,.054,dark);spark(x+.14,y+.13,.35,.45,0);}
            else if(prop==="sleep"){for(let i=0;i<3;i++)ball(x+i*.04,y+i*.075,.3,.055-i*.01,.032,.025,white,.5);}
            else {
                ball(x,y,.30,.13,.13,.05,prop==="check"?mat("8adf70",.45):gold);
                if(prop==="check"){ball(x-.035,y-.015,.356,.025,.06,.015,ink,.8);ball(x+.026,y+.014,.356,.025,.085,.015,ink,-.7);}
                else if(prop==="question"){draw(lazy("questionMark",()=>curve(t=>[.041*Math.sin(t*Math.PI*1.7),.02+.054*Math.cos(t*Math.PI*1.7),0])),[x,y+bob,.365],[1,1,1],ink);ball(x,y-.022,.365,.012,.030,.012,ink);ball(x,y-.075,.36,.018,.018,.012,ink);}
                else {ball(x,y+.028,.36,.018,.06,.013,ink);ball(x,y-.065,.36,.018,.018,.013,ink);}
            }
        }
        if(prop==="laptop"||prop==="book"||prop==="cup"||prop==="cookie"||prop==="gamepad"){
            if(prop==="laptop"){
                ball(0,-.80,.52,.37,.235,.065,dark); ball(0,-.81,.584,.32,.192,.022,mat("3a424d",.4)); ball(0,-.80,.612,.06,.06,.016,white);
                ball(0,-1.02,.51,.4,.045,.13,mat("78747a",.4));
            }else if(prop==="book"){
                for(const side of [-1,1]){ball(side*.18,-.78,.56,.22,.24,.06,red,side*.12);ball(side*.18,-.68,.60,.19,.14,.025,white,side*.12);}
            }else if(prop==="cookie"){
                ball(0,-.67,.54,.18,.17,.06,mat("c99b61",.2));
                for(const [x,y] of [[-.06,-.63],[.06,-.72],[.045,-.60],[-.08,-.75]])ball(x,y,.60,.023,.023,.013,mat("6f3b27",.2));
            }else if(prop==="gamepad"){
                ball(0,-.77,.53,.32,.16,.08,dark);ball(-.16,-.75,.62,.065,.022,.012,white);ball(-.16,-.75,.62,.022,.065,.012,white);
                for(const x of [.13,.21])ball(x,-.75,.62,.028,.028,.013,red);
            }else {
                ball(0,-.68,.63,.16,.20,.13,red);ball(0,-.49,.63,.16,.045,.13,white);ball(0,-.49,.65,.13,.03,.10,mat("9b633f",.3));ball(.18,-.67,.63,.055,.097,.05,red);
            }
            ball(-.37,-.86,.60,.10,.085,.09,face);ball(.37,-.86,.60,.10,.085,.09,face);
        }
        if(prop==="music"){
            const note=lazy("music",()=>tubeGeometry([[0,0,0],[0,.16,0],[.10,.13,0]],.016,10));
            for(const [x,y] of [[.99,.95],[-.95,.72]]){draw(note,[x,y+bob,.31],[1,1,1],gold);ball(x-.026,y,.32,.043,.03,.02,gold);}
        }
        // Greeting uses the connected GLB sleeve/cuff/glove hierarchy above.
    }
    return {resize,render,dispose(){for(const m of meshes){gl.deleteBuffer(m.vertices);gl.deleteBuffer(m.indices);if(m.wire)gl.deleteBuffer(m.wire);}gl.deleteProgram(p);}};
}
