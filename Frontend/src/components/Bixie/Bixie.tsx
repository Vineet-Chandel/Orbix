import { useCallback, useEffect, useId, useRef, useState } from "react";
import { BixieCanvas } from "./BixieCanvas";
import { BixieStateController, bixieLook, type BixieMood } from "./bixieBehavior";

export function Bixie() {
    const [mood, setMood] = useState<BixieMood>("neutral");
    const root = useRef<HTMLButtonElement>(null);
    const [ready3d, setReady3d] = useState(false);
    const [fallbackReady,setFallbackReady] = useState(false);
    const lookRef = useRef({x:0,y:0});
    const moodRef = useRef<BixieMood>("neutral");
    const controller = useRef(new BixieStateController());
    const id = useId().replace(/:/g, "");
    const grad = (name: string) => `url(#${id}-${name})`;

    const show = useCallback((next: BixieMood) => {
        if (moodRef.current !== next) {
            moodRef.current = next;
            setMood(next);
        }
    }, []);

    useEffect(() => {
        let visible = true;
        let frame = 0;
        let pointer = { x: 0, y: 0 };
        let hasPointer = false;
        const el = root.current;
        if (!el) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
        const behavior = controller.current;
        behavior.reset(performance.now());
        const observer = typeof IntersectionObserver !== "undefined"
            ? new IntersectionObserver(([entry]) => {
                visible = entry.isIntersecting;
                if (visible) behavior.reset(performance.now());
            }, { rootMargin: "100px" })
            : null;
        observer?.observe(el);

        const draw = () => {
            frame = 0;
            if (!visible || !hasPointer || reduced.matches || document.hidden) return;
            const rect = el.getBoundingClientRect();
            const look = bixieLook(pointer.x - (rect.left + rect.width * .5), pointer.y - (rect.top + rect.height * .46));
            lookRef.current = look;
            el.style.setProperty("--bixie-eye-x", `${look.x}px`);
            el.style.setProperty("--bixie-eye-y", `${look.y}px`);

        };
        const scheduleDraw = () => { if (!frame && visible) frame = requestAnimationFrame(draw); };
        const move = (event: PointerEvent) => {
            if (event.pointerType === "touch") return;
            if (hasPointer && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 2) return;
            pointer = { x: event.clientX, y: event.clientY };
            hasPointer = true;
            behavior.move(performance.now());
            scheduleDraw();
        };
        const tick = window.setInterval(() => {
            if (!visible || document.hidden) return;
            show(behavior.tick(performance.now(),reduced.matches));
        }, 180);
        const context = (event: Event) => {
            if (!visible || document.hidden || !(event.target instanceof Element)) return;
            const target=event.target.closest<HTMLElement>("[data-bixie-context]");
            if(!target || !el.closest("[data-bixie-scope]")?.contains(target))return;
            if(event instanceof PointerEvent && event.relatedTarget instanceof Node && target.contains(event.relatedTarget))return;
            behavior.context(target.dataset.bixieContext??"",performance.now());
            show(behavior.tick(performance.now(),reduced.matches));
        };
        document.addEventListener("pointerover",context,{passive:true});
        document.addEventListener("focusin",context);
        document.addEventListener("click",context);
        window.addEventListener("pointermove", move, { passive: true });
        window.addEventListener("scroll", scheduleDraw, { passive: true });
        window.addEventListener("resize", scheduleDraw, { passive: true });
        return () => {
            observer?.disconnect();
            document.removeEventListener("pointerover",context);
            document.removeEventListener("focusin",context);
            document.removeEventListener("click",context);
            window.clearInterval(tick);
            if (frame) cancelAnimationFrame(frame);
            window.removeEventListener("pointermove", move);
            window.removeEventListener("scroll", scheduleDraw);
            window.removeEventListener("resize", scheduleDraw);
        };
    }, [show]);

    const tap = () => show(controller.current.tap(performance.now()));

    const sad = mood === "sad" || mood === "crying";
    const delighted = mood === "love" || mood === "excited" || mood === "amazed";
    const activity = mood === "coding" || mood === "working";
    return (
        <button
            ref={root}
            type="button"
            aria-label="Bixie, Orbix mascot. Tap to interact."
            data-bixie-mood={mood}
            data-bixie-3d-ready={ready3d}
            data-bixie-fallback-ready={fallbackReady}
            onClick={tap}
            onPointerDown={(event) => { event.currentTarget.dataset.pointerFocus = "true"; }}
            onKeyDown={(event) => { delete event.currentTarget.dataset.pointerFocus; }}
            onBlur={(event) => { delete event.currentTarget.dataset.pointerFocus; }}
            onPointerEnter={(event) => {
                if (event.pointerType === "touch") return;
                const now=performance.now();
                controller.current.hover(true,now);
                show(controller.current.tick(now));
            }}
            onPointerLeave={() => {
                const now=performance.now();
                controller.current.hover(false,now);
                show(controller.current.tick(now));
            }}
            className="bixie-peek relative block w-[208px] sm:w-[272px] lg:w-[312px] p-0 border-0 bg-transparent cursor-pointer touch-manipulation"
        >
            <svg viewBox="0 0 260 236" className="bixie-fallback block w-full h-auto overflow-visible" aria-hidden="true" fill="none">
                <defs>
                    <linearGradient id={`${id}-hair`} x1="0" y1="0" x2=".8" y2="1"><stop stopColor="#FFFDF9"/><stop offset=".55" stopColor="#F5E8E3"/><stop offset="1" stopColor="#C5A8A0"/></linearGradient>
                    <radialGradient id={`${id}-skin`} cx=".38" cy=".34" r=".75"><stop stopColor="#FFFDF9"/><stop offset=".62" stopColor="#F8EDE5"/><stop offset="1" stopColor="#D9BFB1"/></radialGradient>
                    <linearGradient id={`${id}-red`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#FF5264"/><stop offset=".38" stopColor="#E62039"/><stop offset="1" stopColor="#830D25"/></linearGradient>
                    <linearGradient id={`${id}-dark`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#484044"/><stop offset="1" stopColor="#171217"/></linearGradient>
                </defs>
                {/* Jacket and shoulders tuck behind the scalloped edge. */}
                <g className="bixie-breathe">
                    <path d="M52 236 Q51 194 77 181 L105 170 H155 L183 181 Q209 194 208 236Z" fill={grad("red")} stroke="#51252C" strokeWidth="2.5"/>
                    <path d="M52 236 Q52 200 77 190 L91 236 M208 236 Q208 200 183 190 L169 236" fill={grad("hair")} stroke="#51252C" strokeWidth="2"/>
                    <path d="M102 176 L130 197 L158 176 L153 236 H107Z" fill="#FFF9F2" stroke="#51252C" strokeWidth="2"/>
                    <path d="M99 177 L114 192 L104 200 L83 183 M161 177 L146 192 L156 200 L177 183" fill="#F8EDE5" stroke="#51252C" strokeWidth="2"/>
                    <circle cx="165" cy="211" r="3.5" fill="#FFF9F2"/><circle cx="161" cy="226" r="3.5" fill="#FFF9F2"/>

                    <g className="bixie-head">
                        {/* Headband, soft curls and outer headphone shells. */}
                        <path d="M53 113 C39 24 96 7 130 7 C185 7 219 51 207 112" stroke="#3A2027" strokeWidth="17" strokeLinecap="round"/>
                        <path d="M53 111 C42 30 96 11 130 11 C181 11 214 52 205 111" stroke={grad("red")} strokeWidth="10" strokeLinecap="round"/>
                        <path d="M63 52 Q102 3 160 24" stroke="#FF8B96" strokeWidth="3" strokeLinecap="round"/>
                        <ellipse cx="55" cy="152" rx="32" ry="26" fill={grad("hair")}/><ellipse cx="205" cy="152" rx="32" ry="26" fill={grad("hair")}/>
                        <path d="M65 78 Q65 40 130 39 Q194 40 195 83 V129 Q195 178 130 187 Q65 178 65 129Z" fill={grad("skin")} stroke="#84665E" strokeWidth="1.8"/>
                        <g>
                            <rect x="34" y="86" width="36" height="64" rx="17" fill={grad("dark")} stroke="#21171D" strokeWidth="2"/>
                            <rect x="22" y="92" width="37" height="55" rx="18" fill={grad("red")} stroke="#7D1025" strokeWidth="2"/>
                            <ellipse cx="38" cy="118" rx="12" ry="19" fill="#B8112E"/><path d="M31 107 Q32 100 38 100" stroke="#FFADB3" strokeWidth="3" strokeLinecap="round"/>
                            <rect x="190" y="86" width="36" height="64" rx="17" fill={grad("dark")} stroke="#21171D" strokeWidth="2"/>
                            <rect x="201" y="92" width="37" height="55" rx="18" fill={grad("red")} stroke="#7D1025" strokeWidth="2"/>
                            <ellipse cx="222" cy="118" rx="10" ry="18" fill="#B8112E"/><path d="M215 105 Q216 100 222 100" stroke="#FFADB3" strokeWidth="3" strokeLinecap="round"/>
                        </g>
                        <g stroke="#D6B9AF" strokeWidth=".9">
                            <path d="M67 87 C47 60 64 29 87 27 C96 13 123 9 140 23 C173 8 207 35 199 65 C218 86 188 104 172 87 C147 109 123 91 123 83 C103 106 80 102 67 87Z" fill={grad("hair")}/>
                            <path d="M71 78 C61 52 82 27 110 31 C133 26 150 43 140 65 C130 92 92 100 71 78Z" fill={grad("hair")}/>
                            <path d="M133 58 C118 40 132 17 154 20 C181 15 194 40 187 60 C204 78 187 96 167 91 C145 89 130 76 133 58Z" fill={grad("hair")}/>
                            <path d="M83 43 Q96 34 111 38 M147 30 Q163 22 174 35" stroke="white" strokeOpacity=".75" strokeWidth="4" strokeLinecap="round"/>
                        </g>

                        {/* Pupil group follows window pointer using CSS variables; expressions remain readable. */}
                        {mood === "love" ? <g className="bixie-gaze" fill="#E62B48"><path d="M99 111 C85 95 75 120 99 137 C123 120 113 95 99 111Z"/><path d="M161 111 C147 95 137 120 161 137 C185 120 175 95 161 111Z"/></g>
                            : mood === "excited" || mood === "amazed" ? <g className="bixie-gaze" fill="#FFE566" stroke="#5D3925" strokeWidth="2"><path d="M99 101 L104 115 L118 120 L104 125 L99 139 L94 125 L80 120 L94 115Z"/><path d="M161 101 L166 115 L180 120 L166 125 L161 139 L156 125 L142 120 L156 115Z"/></g>
                            : <g className="bixie-gaze bixie-blink" fill="#292027"><ellipse cx="99" cy="120" rx="8" ry={sad ? 13 : 14}/><ellipse cx="161" cy="120" rx="8" ry={sad ? 13 : 14}/><ellipse cx="96" cy="115" rx="2.2" ry="4" fill="#FFF" opacity=".75"/><ellipse cx="158" cy="115" rx="2.2" ry="4" fill="#FFF" opacity=".75"/></g>}
                        {mood === "cool" && <g stroke="#261D25" strokeWidth="3"><rect x="78" y="104" width="42" height="30" rx="10" fill="#302A32" fillOpacity=".72"/><rect x="140" y="104" width="42" height="30" rx="10" fill="#302A32" fillOpacity=".72"/><path d="M120 114 Q130 108 140 114 M84 111 L95 107 M146 111 L157 107" stroke="#B6A8B2" strokeWidth="2" strokeLinecap="round"/></g>}
                        {sad && <g stroke="#54403C" strokeWidth="3" strokeLinecap="round"><path d="M90 102 L105 108 M155 108 L170 102"/></g>}
                        <ellipse cx="83" cy="145" rx="10" ry="5" fill="#F28D9D" opacity={delighted ? ".7" : ".25"}/><ellipse cx="177" cy="145" rx="10" ry="5" fill="#F28D9D" opacity={delighted ? ".7" : ".25"}/>
                        {sad ? <path d="M121 154 Q130 145 139 154" stroke="#4E3339" strokeWidth="3" strokeLinecap="round"/> : delighted ? <path d="M119 145 Q130 150 141 145 Q139 162 130 162 Q121 162 119 145Z" fill="#74313A" stroke="#4E3339" strokeWidth="2"/> : <path d="M127 146 Q130 150 133 146 M130 150 Q126 157 121 152 M130 150 Q134 157 139 152" stroke="#4E3339" strokeWidth="2.5" strokeLinecap="round"/>}
                        {mood === "crying" && <g className="bixie-tears" fill="#83CAFF" stroke="#367CAC" strokeWidth="1.5"><path d="M91 130 Q86 151 91 165 Q100 170 103 158 L105 130Z"/><path d="M155 130 L157 158 Q160 170 169 165 Q174 151 169 130Z"/></g>}
                    </g>
                    {activity && <g transform="translate(77 157)" className="bixie-prop"><path d="M4 3 H102 Q108 3 109 10 L116 47 H-8 L-1 10 Q0 3 4 3Z" fill="#242227" stroke="#0A090A" strokeWidth="2.5"/><text x="54" y="31" fill="#A2FF86" fontSize="18" fontWeight="800" textAnchor="middle">{mood === "coding" ? "</>" : "• • •"}</text><path d="M-11 49 H118 V54 H-11Z" fill="#777071"/></g>}
                    {mood === "reading" && <g className="bixie-prop" transform="translate(67 157)"><path d="M0 0 Q37 -6 63 10 Q89 -6 126 0 V50 Q89 44 63 56 Q37 44 0 50Z" fill="#EC364C" stroke="#702235" strokeWidth="2.5"/><path d="M63 10 V56 M10 10 Q37 9 52 20 M74 20 Q94 9 116 10" stroke="#FFB5B5" strokeWidth="2"/></g>}
                    {mood === "drinking" && <g className="bixie-prop" transform="translate(105 151)"><path d="M4 5 H49 L44 52 H9Z" fill="#E9384D" stroke="#742436" strokeWidth="2"/><path d="M48 13 Q71 9 67 30 Q64 41 46 38" stroke="#E9384D" strokeWidth="6"/><ellipse cx="26" cy="5" rx="23" ry="8" fill="#FDE9D7" stroke="#742436" strokeWidth="2"/><path className="bixie-steam" d="M19 -5 Q10 -15 21 -25 M32 -5 Q42 -15 32 -25" stroke="#A79789" strokeWidth="2" strokeLinecap="round"/></g>}
                </g>
                {mood === "question" && <g className="bixie-symbol"><circle cx="218" cy="32" r="20" fill="#FFE566" stroke="#191919" strokeWidth="2"/><text x="218" y="42" textAnchor="middle" fill="#191919" fontWeight="900" fontSize="29">?</text></g>}
                {delighted && <g className="bixie-symbol" fill={mood === "love" ? "#E9384D" : "#FFE566"} stroke="#6D3540" strokeWidth="1.5">{mood === "love" ? <path d="M222 25 C208 10 194 34 222 51 C250 34 236 10 222 25Z"/> : <path d="M223 10 L230 28 L248 35 L230 42 L223 60 L216 42 L198 35 L216 28Z"/>}</g>}
            </svg>
            <img className="bixie-static-render" src="/assets/bixie/bixie-v5-fallback.webp" width={800} height={726} alt="" aria-hidden="true" loading="lazy" decoding="async" onLoad={()=>setFallbackReady(true)} onError={()=>setFallbackReady(false)}/>
            <BixieCanvas mood={moodRef} look={lookRef} onReady={setReady3d} />
        </button>
    );
}
