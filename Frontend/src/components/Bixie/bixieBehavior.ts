import type { BixieMood } from "./bixieExpressions";
export type { BixieMood } from "./bixieExpressions";

export const BIXIE_IDLE_MOODS = ["neutral","cute","neutral","happy","neutral","thinking","wink","neutral","reading","neutral","coding","neutral","relaxed","drinking","neutral","question","working"] as const;
export const BIXIE_HOVER_MOODS = ["love", "excited", "amazed"] as const;
export const BIXIE_CONTEXT_MOODS: Record<string,BixieMood> = {
    platforms:"focused", events:"excited", leaderboard:"confident", about:"thinking", faq:"thinking",
};
export function bixieLook(dx: number, dy: number) {
    const distance = Math.hypot(dx, dy);
    const strength = Math.min(1, distance / 160);
    return { x: distance ? dx / distance * 5 * strength : 0, y: distance ? dy / distance * 5 * strength : 0 };
}
export function bixieTapMood(taps: number): BixieMood {
    return taps >= 5 ? "heavy-crying" : taps >= 4 ? "crying" : taps >= 2 ? "sad" : "greeting";
}

/** Central, deterministic reaction controller. Context and direct interaction
 * hold their state; passive gaze never overrides a reaction. */
export class BixieStateController {
    private lastMove=0;
    private lastTap=-Infinity;
    private taps=0;
    private activeUntil=0;
    private activeMood:BixieMood="neutral";
    private contextUntil=0;
    private contextMood:BixieMood="neutral";
    private contextCooldown=0;
    private hoverSince=-1;
    private idleIndex=0;
    private idleSince=0;
    private idleMood:BixieMood="neutral";
    reset(now:number){this.lastMove=now;this.idleSince=0;this.idleMood="neutral";this.hoverSince=-1;}
    move(now:number){this.lastMove=now;this.idleSince=0;this.idleMood="neutral";}
    hover(entered:boolean,now:number){this.hoverSince=entered?now:-1;if(!entered)this.move(now);}
    tap(now:number){
        this.taps=now-this.lastTap<900?this.taps+1:1;this.lastTap=now;
        this.activeMood=bixieTapMood(this.taps);this.activeUntil=now+3000;
        return this.activeMood;
    }
    context(name:string,now:number){
        const mood=BIXIE_CONTEXT_MOODS[name];
        if(!mood||now<this.contextCooldown||now<this.activeUntil)return;
        this.contextMood=mood;this.contextUntil=now+2700;this.contextCooldown=now+3300;
    }
    tick(now:number,reduced=false):BixieMood{
        if(now<this.contextUntil&&now>=this.activeUntil)return this.contextMood;
        if(now<this.activeUntil)return this.activeMood;
        if(this.hoverSince>=0)return BIXIE_HOVER_MOODS[Math.min(BIXIE_HOVER_MOODS.length-1,Math.floor((now-this.hoverSince)/3600))];
        if(reduced||now-this.lastMove<6500)return "neutral";
        if(!this.idleSince||now-this.idleSince>=7600){
            this.idleMood=BIXIE_IDLE_MOODS[this.idleIndex++%BIXIE_IDLE_MOODS.length];this.idleSince=now;
        }
        return this.idleMood;
    }
}
