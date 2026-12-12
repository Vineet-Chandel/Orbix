import { useEffect, useRef, useState } from "react";
import type { BixieInspection } from "./bixieRenderer";
import { BixieCanvas } from "./BixieCanvas";
import { BIXIE_EXPRESSIONS, type BixieMood } from "./bixieExpressions";
import "./bixie.css";

const cameraAngles = {
    front: 0,
    left: -45,
    "left-profile": -90,
    "rear-left": -135,
    rear: 180,
    "rear-right": 135,
    side: 90,
    right: 45,
} as const;

type CameraAngle = keyof typeof cameraAngles | "manual";

const referenceSlots = ["Portrait and standing", "Expression sheet", "Standing and running views"] as const;
type ReferenceSlot = typeof referenceSlots[number];

function expressionLabel(mood: BixieMood) {
    if (mood === "yes") return "accept";
    if (mood === "no") return "reject";
    return mood.replaceAll("-", " ");
}

export function Preview(){
    const mood=useRef<BixieMood>("neutral"), look=useRef({x:0,y:0}), view=useRef(0), frozen=useRef(true);
    const inspection=useRef<BixieInspection>({mode:0,fullBust:false}),replay=useRef(0);
    const [manual,setManual]=useState(0),[renderMode,setRenderMode]=useState(0),[fullBust,setFullBust]=useState(false);
    const [png,setPng]=useState<{url:string;filename:string}|null>(null);
    const capture=useRef<((canvas:HTMLCanvasElement)=>void)|null>(null);
    const metrics=useRef({frames:0,elapsed:0,width:0,height:0});
    const [selected,setSelected]=useState<BixieMood>("neutral"),[angle,setAngle]=useState<CameraAngle>("front"),[animate,setAnimate]=useState(false),[ready,setReady]=useState(false),[perf,setPerf]=useState("");
    const [zoom,setZoom]=useState(100);
    const [reference,setReference]=useState("");
    const [referenceSlot,setReferenceSlot]=useState<ReferenceSlot>(referenceSlots[0]);
    const referenceFiles=useRef<Partial<Record<ReferenceSlot, File>>>({});
    const [referenceScale,setReferenceScale]=useState(100);
    const [overlay,setOverlay]=useState(false);
    const [greetingTime,setGreetingTime]=useState<number>();
    const [query,setQuery]=useState("");
    const [loadError,setLoadError]=useState<string|null>(null);
    const search=query.trim().toLowerCase().replaceAll("-", " ");
    const matchingExpressions=BIXIE_EXPRESSIONS.filter(state=>expressionLabel(state).includes(search));
    const selectExpression=(next: BixieMood)=>{mood.current=next;setSelected(next);setPng(null);};
    const showReference=(file: File | undefined)=>setReference(file ? URL.createObjectURL(file) : "");
    useEffect(()=>()=>{if(reference)URL.revokeObjectURL(reference);},[reference]);
    useEffect(()=>{const timer=window.setInterval(()=>{const m=metrics.current;setPerf(m.elapsed>500?`${(1000*(m.frames-1)/m.elapsed).toFixed(1)} submitted frames/s · ${m.width}×${m.height}`:`${m.width}×${m.height} · measuring`);},1000);return()=>clearInterval(timer);},[]);
    return <main style={{maxWidth:1100,margin:"auto",padding:"24px",fontFamily:"system-ui,sans-serif",color:"#281d20"}}>
        <header><h1 style={{margin:"0 0 6px"}}>Bixie · V5 expression studio</h1><p>Inspect and capture the V5 baseline for the authored character review.</p></header>
        <div style={{display:"flex",flexWrap:"wrap",gap:24,alignItems:"flex-start"}}>
            <div style={{flex:"1 1 350px",maxWidth:560,minWidth:0}}>
                <div style={{position:"relative",display:"grid",gridTemplateColumns:reference&&!overlay?"repeat(2, minmax(0, 1fr))":"1fr",gap:8}}>
                <div className="bixie-peek" data-bixie-3d-ready={ready} style={{position:"relative",width:"100%",aspectRatio:"260/236",background:"#faf6ee"}} onPointerMove={e=>{if(!animate)return;const r=e.currentTarget.getBoundingClientRect();look.current={x:Math.max(-5,Math.min(5,(e.clientX-r.left-r.width/2)/30)),y:Math.max(-5,Math.min(5,(e.clientY-r.top-r.height/2)/30))};}}>
                    {!ready&&<span role="status">{loadError??"Loading V5 mesh…"}</span>}
                    <BixieCanvas mood={mood} look={look} onReady={setReady} onError={setLoadError} view={view} frozen={frozen} metrics={metrics} capture={capture} inspection={inspection} replay={replay}/>
                </div>
                {reference&&<div style={{aspectRatio:"260/236",overflow:"hidden",...(overlay?{position:"absolute",inset:0,opacity:.45,pointerEvents:"none"}:{})}}><img src={reference} alt="Local Bixie comparison reference" style={{display:"block",width:"100%",height:"100%",objectFit:"contain",transform:`scale(${referenceScale/100})`}}/></div>}
                </div>
                <p>{expressionLabel(selected)} · {angle} · {ready?"V5 GLB ready":loadError?"unavailable":"loading"}{ready&&animate&&` · ${perf}`}</p>
            </div>
            <div style={{flex:"1 1 220px",display:"grid",gap:12,minWidth:0}}>
                <label>Expression <select value={selected} onChange={e=>selectExpression(e.target.value as BixieMood)}>{BIXIE_EXPRESSIONS.map(m=><option key={m} value={m}>{expressionLabel(m)}</option>)}</select></label>
                <label>Camera <select value={angle} onChange={e=>{
                    const next=e.target.value as CameraAngle;
                    const degrees=next==="manual"?manual:cameraAngles[next];
                    setAngle(next);
                    setManual(degrees);
                    view.current=degrees*Math.PI/180;
                }}>{Object.keys(cameraAngles).map(a=><option key={a}>{a}</option>)}<option>manual</option></select></label>
                <label>Manual yaw <input aria-label="Manual yaw" type="range" min="-180" max="180" value={manual} onChange={e=>{const value=Number(e.target.value);setManual(value);setAngle("manual");view.current=value*Math.PI/180;}}/> {manual}°</label>
                <label>Camera zoom <input type="range" min="70" max="150" value={zoom} onChange={e=>{const value=Number(e.target.value);setZoom(value);inspection.current={...inspection.current,zoom:value/100};}}/> {zoom}%</label>
                <label>Inspection mode <select value={renderMode} onChange={e=>{const mode=Number(e.target.value) as BixieInspection["mode"];setRenderMode(mode);inspection.current={...inspection.current,mode};}}><option value={0}>Studio lighting</option><option value={1}>Material base color</option><option value={2}>Surface normals</option><option value={3}>Wireframe</option></select></label>
                <label><input type="checkbox" checked={fullBust} onChange={e=>{setFullBust(e.target.checked);inspection.current={...inspection.current,fullBust:e.target.checked};}}/> Show full authored bust</label>
                <button type="button" onClick={()=>{replay.current++;setAnimate(true);frozen.current=false;}}>Replay selected animation</button>
                <label><input type="checkbox" checked={animate} onChange={e=>{setAnimate(e.target.checked);frozen.current=!e.target.checked;look.current={x:0,y:0};}}/> Animate gaze, blink and transitions</label>
                {selected==="greeting"&&<label>Greeting timeline <input type="range" min="0" max="2.34" step=".01" value={greetingTime??1} aria-label="Greeting timeline in seconds" onChange={e=>{
                    const seconds=Number(e.target.value);
                    setGreetingTime(seconds);
                    setAnimate(false);
                    frozen.current=true;
                    inspection.current={...inspection.current,greetingTime:seconds};
                }}/> {(greetingTime??1).toFixed(2)} s</label>}
                <button type="button" disabled={!ready} onClick={()=>{
                    capture.current=canvas=>setPng({url:canvas.toDataURL("image/png"),filename:`bixie-${selected}-${angle}.png`});
                }}>Render transparent PNG</button>
                {png&&<a id="bixie-png-export" href={png.url} download={png.filename}>Save transparent PNG</a>}
                <label>Reference <select value={referenceSlot} onChange={e=>{
                    const slot=e.target.value as ReferenceSlot;
                    setReferenceSlot(slot);
                    showReference(referenceFiles.current[slot]);
                }}>{referenceSlots.map(slot=><option key={slot}>{slot}</option>)}</select></label>
                <label>Load reference image <input type="file" accept="image/*" onChange={e=>{
                    const file=e.target.files?.[0];
                    if(file){
                        referenceFiles.current[referenceSlot]=file;
                        showReference(file);
                    }
                    e.target.value="";
                }}/></label>
                {reference&&<>
                    <label><input type="checkbox" checked={overlay} onChange={e=>setOverlay(e.target.checked)}/> Overlay reference</label>
                    <label>Reference zoom <input type="range" min="75" max="250" value={referenceScale} onChange={e=>setReferenceScale(Number(e.target.value))}/> {referenceScale}%</label>
                    <button type="button" onClick={()=>{delete referenceFiles.current[referenceSlot];showReference(undefined);setReferenceScale(100);setOverlay(false);}}>Clear reference</button>
                </>}
                <p>Static mode uses a fixed pose and lighting for visual comparisons. Animated frame rate is CPU submission cadence, not GPU presentation timing.</p>
                <label>Search expressions <input type="search" value={query} onChange={e=>setQuery(e.target.value)} /></label>
                {matchingExpressions.length===0&&<p role="status">No matching expressions.</p>}
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,100px),1fr))",gap:6}}>{matchingExpressions.map(m=><button key={m} type="button" aria-pressed={m===selected} onClick={()=>selectExpression(m)} style={{padding:7,border:"1px solid #b8a8a4",borderRadius:5,background:m===selected?"#d51b37":"#fff",color:m===selected?"white":"#241e20"}}>{expressionLabel(m)}</button>)}</div>
            </div>
        </div>
    </main>;
}

