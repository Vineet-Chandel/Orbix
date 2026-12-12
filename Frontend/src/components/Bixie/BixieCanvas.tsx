import { useEffect, useRef, type RefObject } from "react";
import type { createBixieRenderer, BixieInspection } from "./bixieRenderer";
import { DEFAULT_LANDING_YAW } from "./bixieMotion";
import type { BixieMood } from "./bixieExpressions";

type Props = {
    mood: RefObject<BixieMood>;
    look: RefObject<{ x: number; y: number }>;
    onReady: (ready: boolean) => void;
    onError?: (message: string | null) => void;
    view?: RefObject<number>;
    frozen?: RefObject<boolean>;
    inspection?: RefObject<BixieInspection>;
    replay?: RefObject<number>;
    capture?: RefObject<((canvas:HTMLCanvasElement) => void) | null>;
    metrics?: RefObject<{frames:number; elapsed:number; width:number; height:number}>;
};

/** Load the single renderer and GLB only as the mascot approaches the viewport. */
export function BixieCanvas({mood,look,onReady,onError,view,frozen,metrics,capture,inspection,replay}: Props) {
    const canvasRef=useRef<HTMLCanvasElement>(null);
    useEffect(()=>{
        const canvas=canvasRef.current;
        if(!canvas) return;
        let renderer: ReturnType<typeof createBixieRenderer>|null=null;
        let frame=0, visible=false, disposed=false, initializing=false, generation=0;
        let lastFrame=-Infinity, lastMood:BixieMood|null=null, lastView=Infinity, lastFrozen=false, start=0, frames=0,lastInspect="",lastReplay=-1;
        const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
        const mobile=window.matchMedia("(pointer: coarse)");
        let quality=mobile.matches?.85:1, sampleStart=0,sampleFrames=0;
        const stop=()=>{if(frame) cancelAnimationFrame(frame);frame=0;start=0;frames=0;sampleStart=0;sampleFrames=0;};
        const teardown=()=>{stop();renderer?.dispose();renderer=null;};
        const draw=(time:number)=>{
            frame=0;
            if(disposed||!renderer||!visible||document.hidden)return;
            const still=reduced.matches||!!frozen?.current;
            const angle=view?.current??DEFAULT_LANDING_YAW;
            const inspect=inspection?.current,inspectKey=JSON.stringify(inspect??null),replayId=replay?.current??0;
            const budget=mobile.matches?32:15;
            if(lastFrozen!==still){start=0;frames=0;sampleStart=0;sampleFrames=0;}
            if(time-lastFrame>=budget&&(!still||lastMood!==mood.current||lastView!==angle||lastFrozen!==still||capture?.current||lastInspect!==inspectKey||lastReplay!==replayId)){
                renderer.render(mood.current,still?{x:0,y:0}:look.current,still?0:time,still,angle,inspect,replayId);
                if(capture?.current){const callback=capture.current;capture.current=null;callback(canvas);}
                if(!start) start=time;
                if(!still){
                    if(!sampleStart)sampleStart=time;
                    sampleFrames++;
                    if(time-sampleStart>2200){
                        const rate=sampleFrames*1000/(time-sampleStart),target=mobile.matches?30:55;
                        if(rate<target*.72&&quality>.64){quality=Math.max(.64,quality*.88);renderer.resize(quality);}
                        sampleStart=time;sampleFrames=0;
                    }
                }
                frames++;
                if(metrics) metrics.current={frames,elapsed:time-start,width:canvas.width,height:canvas.height};
                lastFrame=time;lastMood=mood.current;lastView=angle;lastFrozen=still;lastInspect=inspectKey;lastReplay=replayId;
            }
            frame=requestAnimationFrame(draw);
        };
        const resume=()=>{if(!frame&&renderer&&visible&&!document.hidden&&!disposed)frame=requestAnimationFrame(draw);};
        const initialize=async()=>{
            if(initializing||renderer||disposed||!visible||document.hidden)return;
            initializing=true;const version=++generation;
            onError?.(null);
            try{
                const [{createBixieRenderer},{loadBixieModel}]=await Promise.all([import("./bixieRenderer"),import("./bixieAsset")]);
                const parts=await loadBixieModel();
                if(disposed||version!==generation)return;
                renderer=createBixieRenderer(canvas,parts);
                renderer.resize(quality);
                renderer.render(mood.current,{x:0,y:0},0,true,view?.current??DEFAULT_LANDING_YAW,inspection?.current,replay?.current??0);
                lastMood=null;onReady(true);resume();
            }catch(error){
                if(!disposed&&version===generation){
                    teardown();
                    onReady(false);
                    onError?.(error instanceof Error ? error.message : "Bixie renderer could not initialize");
                }
            }
            finally{if(version===generation)initializing=false;}
        };
        const lost=(event:Event)=>{event.preventDefault();generation++;initializing=false;teardown();onReady(false);onError?.("WebGL context lost. Waiting for restoration.");};
        const resize=()=>{renderer?.resize(quality);lastMood=null;resume();};
        const visibility=()=>{if(document.hidden)stop();else{void initialize();resume();}};
        const intersection=typeof IntersectionObserver==="undefined"?null:new IntersectionObserver(([entry])=>{
            visible=entry.isIntersecting;
            if(visible){lastMood=null;void initialize();resume();}else stop();
        },{rootMargin:"80px"});
        intersection?.observe(canvas);
        if(!intersection){visible=true;void initialize();}
        const ro=typeof ResizeObserver==="undefined"?null:new ResizeObserver(resize);ro?.observe(canvas);
        const restore=()=>{void initialize();};
        canvas.addEventListener("webglcontextlost",lost);
        canvas.addEventListener("webglcontextrestored",restore);
        window.addEventListener("resize",resize,{passive:true});
        document.addEventListener("visibilitychange",visibility);
        return ()=>{
            disposed=true;generation++;teardown();intersection?.disconnect();ro?.disconnect();
            canvas.removeEventListener("webglcontextlost",lost);canvas.removeEventListener("webglcontextrestored",restore);
            window.removeEventListener("resize",resize);document.removeEventListener("visibilitychange",visibility);
        };
    },[mood,look,onReady,onError,view,frozen,metrics,capture,inspection,replay]);
    return <canvas ref={canvasRef} aria-hidden="true" className="bixie-3d-stage" data-bixie-renderer="webgl" width={520} height={472}/>;
}
