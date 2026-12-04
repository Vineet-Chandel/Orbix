// GPU-rendered analytic sphere: exact ray/sphere intersection and material-space
// branding. The Canvas2D scene remains the fallback and composites orbit geometry.
type Vec = readonly [number, number, number];

const vertex = `attribute vec2 position;
void main(){ gl_Position=vec4(position,0.,1.); }`;
const fragment = `
precision highp float;
uniform sampler2D brand;
uniform vec3 bx, by, bz;
uniform vec2 parallax;
uniform float resolution;
const float R=.68;
const float D=5.;
const float PI=3.14159265;
void main(){
  float silhouette=R/sqrt(1.-R*R/(D*D));
  vec2 q=(vec2(gl_FragCoord.x,resolution-gl_FragCoord.y)/resolution*2.-1.)*silhouette;
  float q2=dot(q,q), a=1.+q2/(D*D);
  float discriminant=R*R*a-q2;
  if(discriminant<0.) discard;
  float z=(q2/D+sqrt(discriminant))/a;
  vec3 n=vec3(q*(1.-z/D),z)/R;
  vec3 local=vec3(dot(n,bx),dot(n,by),dot(n,bz));
  bool back=local.z<0.;
  vec2 uv=vec2(back ? -local.x : local.x,local.y)/2.025+.5;
  vec4 decal=vec4(0.);
  if(min(uv.x,uv.y)>0. && max(uv.x,uv.y)<1.) {
    decal=texture2D(brand,vec2(uv.x*.5+(back ? .5 : 0.),uv.y));
  }
  vec3 view=normalize(vec3(-q*(1.-z/D),D-z));
  vec3 key=normalize(vec3(-.55+parallax.x*.07,-.65+parallax.y*.07,.95));
  vec3 fill=normalize(vec3(.80,-.05,.65));
  vec3 halfVector=normalize(key+view);
  float diffuse=max(dot(n,key),0.);
  float fillLight=max(dot(n,fill),0.);
  float facing=max(dot(n,view),0.);
  float fresnel=pow(1.-facing,3.);
  // Broad rough reflection plus a controlled, tight clearcoat highlight.
  float spec=pow(max(dot(n,halfVector),0.),12.);
  float coat=pow(max(dot(n,halfVector),0.),64.);
  float rim=pow(1.-facing,2.4)*max(dot(n,normalize(vec3(.75,.35,.15))),0.);
  float lat=asin(clamp(local.y,-1.,1.));
  float lon=atan(local.x,local.z);
  float gridLat=1.-smoothstep(.006,.019,abs(sin(lat*6.)));
  float gridLon=(1.-smoothstep(.006,.019,abs(sin(lon*6.))))*smoothstep(.03,.25,cos(lat));
  float grid=max(gridLat,gridLon)*.035;
  float grain=sin(local.x*510.+sin(local.y*390.))*sin(local.z*490.)*.006;
  vec3 titanium=vec3(.035,.037,.045);
  vec3 color=titanium+vec3(.105,.109,.12)*diffuse+vec3(.025,.028,.035)*fillLight
    +vec3(.18,.19,.21)*spec+vec3(.075,.078,.085)*coat
    +vec3(.085,.065,.14)*rim+vec3(.035,.036,.045)*fresnel+grid+grain;
  vec3 silver=vec3(.31,.32,.36)+vec3(.40,.40,.43)*diffuse
    +vec3(.16,.17,.19)*spec+vec3(.045,.043,.08)*rim;
  color=mix(color,back ? decal.rgb*(.55+.45*diffuse) : silver,decal.a*.93);
  // Analytic antialiasing at silhouette; the material itself is opaque.
  float edge=clamp(discriminant*resolution*1.5,0.,1.);
  gl_FragColor=vec4(color,edge);
}`;

export function createOrbitalMaterial(texture: HTMLCanvasElement, size: number) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    let lost = false;
    const onLost = () => { lost = true; };
    canvas.addEventListener("webglcontextlost", onLost);
    const shaders: WebGLShader[] = [];
    const program = gl.createProgram();
    const buffer = gl.createBuffer();
    const map = gl.createTexture();
    const dispose = () => {
        canvas.removeEventListener("webglcontextlost", onLost);
        for (const shader of shaders) gl.deleteShader(shader);
        if (program) gl.deleteProgram(program);
        if (buffer) gl.deleteBuffer(buffer);
        if (map) gl.deleteTexture(map);
    };
    if (!program || !buffer || !map) { dispose(); return null; }
    function compile(type: number, source: string) {
        const shader = gl!.createShader(type);
        if (!shader) return null;
        shaders.push(shader);
        gl!.shaderSource(shader, source);
        gl!.compileShader(shader);
        return gl!.getShaderParameter(shader, gl!.COMPILE_STATUS) ? shader : null;
    }
    const vs = compile(gl.VERTEX_SHADER, vertex), fs = compile(gl.FRAGMENT_SHADER, fragment);
    if (!vs || !fs) { dispose(); return null; }
    gl.attachShader(program, vs); gl.attachShader(program, fs); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { dispose(); return null; }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texture);
    gl.uniform1i(gl.getUniformLocation(program, "brand"), 0);
    gl.uniform1f(gl.getUniformLocation(program, "resolution"), size);
    const x = gl.getUniformLocation(program, "bx"), y = gl.getUniformLocation(program, "by"), z = gl.getUniformLocation(program, "bz");
    const light = gl.getUniformLocation(program, "parallax");
    gl.viewport(0, 0, size, size);
    gl.clearColor(0,0,0,0);
    return {
        canvas,
        render(bx: Vec, by: Vec, bz: Vec, px: number, py: number) {
            if (lost || gl.isContextLost()) return false;
            gl.uniform3f(x, ...bx); gl.uniform3f(y, ...by); gl.uniform3f(z, ...bz);
            gl.uniform2f(light, px, py);
            gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
            return true;
        },
        dispose,
    };
}
