import type { Geometry } from "./bixieGeometry";

export const BIXIE_MODEL_URL = "/assets/bixie/bixie-v5.glb";
export type BixiePart = {
    name: string;
    geometry: Geometry;
    color: [number, number, number];
    roughness: number;
    head: boolean;
};
type Accessor = { bufferView: number; componentType: number; count: number; type: string; byteOffset?: number };
type View = { byteOffset?: number; byteLength: number; byteStride?: number; buffer: number };
type Material = { pbrMetallicRoughness: { baseColorFactor: number[]; roughnessFactor: number; metallicFactor: number } };
type Primitive = { attributes: { POSITION: number; NORMAL: number }; indices: number; material: number };
type Model = {
    asset: { version: string }; nodes: Array<{ name: string; mesh: number; extras?: { head?: boolean } }>;
    meshes: Array<{ primitives: Primitive[] }>; materials: Material[];
    accessors: Accessor[]; bufferViews: View[];
};

/** Deliberately narrow GLB reader for the reproducible Bixie asset contract.
 * Rejects unsupported layouts instead of silently interpreting a bad model. */
export function parseBixieGlb(buffer: ArrayBuffer): BixiePart[] {
    const header = new DataView(buffer);
    if (buffer.byteLength < 28 || header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4,true)!==2 || header.getUint32(8,true)!==buffer.byteLength)
        throw new Error("Invalid Bixie GLB");
    const jsonBytes = header.getUint32(12,true), binHeader = 20+jsonBytes, binOffset = binHeader+8;
    if (binOffset>buffer.byteLength || header.getUint32(16,true)!==0x4e4f534a || header.getUint32(binHeader+4,true)!==0x004e4942)
        throw new Error("Missing GLB chunks");
    const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,jsonBytes))) as Model;
    if(doc.asset.version!=="2.0") throw new Error("Unsupported model version");
    const read = (id:number,type:number,shape:string) => {
        const a=doc.accessors[id], v=doc.bufferViews[a.bufferView];
        const width=shape==="VEC3"?3:1, bytes=type===5126?4:2, start=binOffset+(v.byteOffset??0)+(a.byteOffset??0), length=a.count*width;
        if(a.componentType!==type||a.type!==shape||v.buffer!==0||v.byteStride||start+length*bytes>buffer.byteLength||length*bytes>v.byteLength) throw new Error("Unsupported Bixie mesh accessor");
        return type===5126?new Float32Array(buffer,start,length):new Uint16Array(buffer,start,length);
    };
    return doc.nodes.flatMap(node=>doc.meshes[node.mesh].primitives.map(primitive=>{
        const p=read(primitive.attributes.POSITION,5126,"VEC3"), n=read(primitive.attributes.NORMAL,5126,"VEC3");
        const indices=read(primitive.indices,5123,"SCALAR") as Uint16Array;
        if(p.length!==n.length||p.length/3>65535||indices.some(i=>i>=p.length/3))throw new Error("Invalid Bixie mesh topology");
        const vertices=new Float32Array(p.length*2);
        for(let i=0;i<p.length;i+=3){vertices.set(p.subarray(i,i+3),i*2);vertices.set(n.subarray(i,i+3),i*2+3);}
        const m=doc.materials[primitive.material].pbrMetallicRoughness;
        return {name:node.name, geometry:{vertices,indices},color:m.baseColorFactor.slice(0,3) as [number,number,number],roughness:m.roughnessFactor,head:!!node.extras?.head};
    }));
}

let modelPromise: Promise<BixiePart[]> | undefined;
export function loadBixieModel() {
    if(!modelPromise) modelPromise=fetch(BIXIE_MODEL_URL).then(r=>{
        if(!r.ok) throw new Error("Bixie model could not load");
        return r.arrayBuffer();
    }).then(parseBixieGlb).catch(error=>{modelPromise=undefined;throw error;});
    return modelPromise;
}

export function armSide(name:string):number { return /^body\.(sleeve|cuff|cuffstripe|glove)\./.test(name) ? (name.endsWith(".-1")?-1:1) : 0; }

/** Combine materials without exceeding WebGL1's 16-bit vertex-index limit. */
export function batchBixieParts(parts:BixiePart[]):BixiePart[]{
    const groups=new Map<string,BixiePart[]>();
    for(const part of parts){
        const arm=armSide(part.name);
        const key=JSON.stringify([part.color,part.roughness,part.head,arm,part.name.startsWith("head.face"),part.name.startsWith("head.wool")]);
        const group=groups.get(key)??[];group.push(part);groups.set(key,group);
    }
    return [...groups.values()].flatMap(group=>{
        const batches:BixiePart[]=[];let current:BixiePart[]=[];let count=0;
        const flush=()=>{
            if(!current.length)return;
            const vertices=new Float32Array(current.reduce((n,p)=>n+p.geometry.vertices.length,0));
            const indices=new Uint16Array(current.reduce((n,p)=>n+p.geometry.indices.length,0));
            let v=0,i=0;
            for(const p of current){vertices.set(p.geometry.vertices,v);for(const index of p.geometry.indices)indices[i++]=index+v/6;v+=p.geometry.vertices.length;}
            batches.push({...current[0],name:current.map(p=>p.name).join("+"),geometry:{vertices,indices}});
            current=[];count=0;
        };
        for(const p of group){const size=p.geometry.vertices.length/6;if(count+size>65535)flush();current.push(p);count+=size;}flush();return batches;
    });
}
