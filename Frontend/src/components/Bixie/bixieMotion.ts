/** Pure pose helpers used by the one-context renderer and deterministic studio. */
export const DEFAULT_LANDING_YAW = -.16;
export function smoothstep(t:number){t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);}
export function greetingPose(seconds:number,still=false){
    const t=Math.max(0,seconds);
    const raise=still?1:smoothstep(t/.42)*(1-smoothstep((t-1.78)/.56));
    const wave=still?.10:Math.sin(Math.PI*2*(t-.42)*2.45)*smoothstep((t-.37)/.18)*(1-smoothstep((t-1.52)/.24));
    return {shoulder:raise*1.93,elbow:raise*.46,wrist:raise*wave*.21};
}
export function blinkAmount(ms:number){
    // A deterministic irregular cadence (3–7 s), with a 180 ms blink.
    const intervals=[4300,6100,3500,5300,6800,4800],cycle=intervals.reduce((a,b)=>a+b,0);
    let time=((ms%cycle)+cycle)%cycle;
    for(const duration of intervals){if(time<duration)return 1-.97*Math.exp(-Math.pow((time-duration+180)/55,2));time-=duration;}
    return 1;
}
