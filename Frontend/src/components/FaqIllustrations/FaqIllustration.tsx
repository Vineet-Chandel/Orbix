import { useId } from "react";

import type { FaqModel } from "./models";

const ink = "#171717";

function Key({ x, y, w = 63, h = 63, color, depth, label, delay = 0 }: {
    x: number; y: number; w?: number; h?: number; color: string; depth: string; label: string; delay?: number;
}) {
    return <g transform={`translate(${x} ${y})`}>
        <g className="faq-art-key" style={{ animationDelay: `${delay}s` }}>
            <rect x="0" y="9" width={w} height={h} rx="14" fill={depth} stroke={ink} strokeWidth="2.5"/>
            <rect width={w} height={h - 9} rx="13" fill={color} stroke={ink} strokeWidth="2.5"/>
            <path d={`M10 17 Q10 7 21 7 H${w - 12}`} fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="3" strokeLinecap="round"/>
            <text x="13" y="30" fill={ink} fontSize={label.length > 2 ? 15 : 24} fontWeight="800" fontFamily="monospace">{label}</text>
        </g>
    </g>;
}

function Spark({ x, y, color = "#FFE566", size = 10 }: { x: number; y: number; color?: string; size?: number }) {
    return <g transform={`translate(${x} ${y})`}><path className="faq-art-spark" d={`M0 -${size} Q2 -2 ${size} 0 Q2 2 0 ${size} Q-2 2 -${size} 0 Q-2 -2 0 -${size}Z`} fill={color}/></g>;
}

export function FaqIllustration({ model }: { model: FaqModel }) {
    const id = useId().replace(/:/g, "");
    const url = (name: string) => `url(#${id}-${name})`;
    return (
        <svg aria-hidden="true" data-faq-model={model} className="faq-art-svg w-full h-auto max-w-[300px] sm:max-w-[340px] block" viewBox="0 0 360 270" fill="none" xmlns="http://www.w3.org/2000/svg">
            <defs>
                <linearGradient id={`${id}-cream`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#FFF9E8"/><stop offset="1" stopColor="#BCB5A3"/></linearGradient>
                <linearGradient id={`${id}-screen`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#6477D9"/><stop offset="1" stopColor="#293779"/></linearGradient>
                <linearGradient id={`${id}-mint`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#D0FFF1"/><stop offset="1" stopColor="#4DBA9B"/></linearGradient>
                <linearGradient id={`${id}-tea`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#FFCA54"/><stop offset=".45" stopColor="#F98934"/><stop offset="1" stopColor="#E7432F"/></linearGradient>
                <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#FFF7C8" stopOpacity=".8"/><stop offset=".45" stopColor="#FFE566" stopOpacity=".05"/><stop offset="1" stopColor="#FFB068" stopOpacity=".55"/></linearGradient>
                <radialGradient id={`${id}-halo`}><stop stopColor="#A2FF86" stopOpacity=".12"/><stop offset="1" stopColor="#A2FF86" stopOpacity="0"/></radialGradient>
            </defs>
            <ellipse cx="180" cy="145" rx="165" ry="118" fill={url("halo")}/>
            <ellipse cx="180" cy="242" rx="122" ry="9" fill="#000" opacity=".6"/>
            <g className="faq-art-float">
                {model === "keyboard" && <>
                    <g transform="translate(26 38) rotate(-5 150 90)">
                        <Key x={42} y={0} color="#FF9178" depth="#B8432E" label="H" delay={0}/>
                        <Key x={109} y={0} color="#8BC9FF" depth="#3566AC" label="E" delay={.12}/>
                        <Key x={210} y={0} w={80} h={130} color="#FFE566" depth="#C79A29" label="↵" delay={.65}/>
                        <Key x={8} y={67} color="#8BC9FF" depth="#3566AC" label="L" delay={.24}/>
                        <Key x={75} y={67} color="#A2FF86" depth="#399A4C" label="L" delay={.36}/>
                        <Key x={142} y={67} color="#8BC9FF" depth="#3566AC" label="O" delay={.48}/>
                    </g>
                    <Spark x={38} y={36}/><Spark x={314} y={180} color="#A2FF86" size={13}/>
                    <path d="M70 206 Q180 228 290 202" stroke="#777" strokeDasharray="3 8" strokeWidth="2"/>
                </>}
                {model === "key-characters" && <>
                    <g transform="translate(33 35) rotate(-7 80 80)" stroke={ink} strokeWidth="2.7" strokeLinejoin="round">
                        <path d="M40 140 V192 Q54 202 68 191 V139 M100 140 V192 Q114 202 128 191 V139" fill={url("mint")}/>
                        <rect x="8" y="4" width="141" height="139" rx="34" fill="#429D87"/>
                        <rect x="18" y="13" width="138" height="130" rx="30" fill={url("mint")}/>
                        <text x="87" y="69" textAnchor="middle" fontSize="32" fontWeight="900" fill={ink} stroke="none">Ctrl</text>
                        <path d="M25 104 Q65 136 111 108 L134 97" stroke="#153D33" strokeWidth="10" strokeLinecap="round"/>
                        <g className="faq-art-wiggle"><circle cx="132" cy="96" r="8" fill="#E0FFE9"/><circle cx="144" cy="104" r="7" fill="#E0FFE9"/><path d="M138 99 L183 70 M138 99 L187 100" stroke="#E0FFE9" strokeWidth="4" strokeLinecap="round"/></g>
                    </g>
                    <g transform="translate(168 84)" stroke={ink} strokeWidth="2.8" strokeLinejoin="round">
                        <path d="M41 124 Q37 154 74 154 H97 Q103 143 91 136 L82 120 M101 122 Q105 157 146 151 Q156 140 136 134 L125 120" fill="#87D9C3"/>
                        <rect x="5" y="9" width="141" height="131" rx="28" fill="#419C86"/>
                        <rect x="18" y="13" width="128" height="123" rx="28" fill={url("mint")}/>
                        <path d="M5 64 Q-2 8 53 2 Q100 -26 142 19 L157 44 Q130 37 120 24 L117 54 L93 32 L72 62 L60 40 Q30 69 5 64Z" fill="#163D36"/>
                        <path d="M17 42 Q51 5 86 12 M91 3 Q120 3 136 24" stroke="#62CCAE" strokeWidth="5"/>
                        <text x="75" y="96" fontSize="54" fontWeight="900" fill="#163D36" stroke="none">X</text>
                        <g className="faq-art-wiggle"><path d="M45 97 L92 110 L140 92 V143 L92 158 L45 144Z" fill="#173D36"/><path d="M92 110 V158" stroke="#9BF4CC"/><path d="M56 114 L79 120 M56 124 L79 130 M102 120 L130 111 M102 130 L130 121" stroke="#C8F8DB" strokeWidth="2"/></g>
                    </g>
                    <Spark x={310} y={39} color="#A2FF86"/>
                </>}
                {model === "retro-terminal" && <>
                    <g transform="translate(53 24)" stroke={ink} strokeWidth="3" strokeLinejoin="round">
                        <path d="M15 17 L39 0 L205 3 Q217 4 218 16 L226 142 Q226 154 213 156 L39 164 L15 143Z" fill="#928C7D"/>
                        <rect x="36" y="4" width="183" height="151" rx="13" fill={url("cream")}/>
                        <rect x="56" y="23" width="143" height="108" rx="10" fill={url("screen")}/>
                        <path d="M67 34 H185" stroke="#B7C3FC" strokeOpacity=".6" strokeWidth="3" strokeLinecap="round"/>
                        <g fill="#E5EDFF" stroke="none" className="faq-art-blink"><rect x="95" y="58" width="8" height="20"/><rect x="151" y="58" width="8" height="20"/></g>
                        <path d="M104 91 h8 v8 h8 v7 h23 v-7 h9 v-8 h8" stroke="#E5EDFF" strokeWidth="5"/>
                        <path d="M68 144 H89" strokeWidth="4" strokeLinecap="round"/>
                        <path d="M10 170 L39 153 H204 L237 170 V207 L37 218 L10 200Z" fill="#948D7D"/>
                        <path d="M10 170 L37 186 H237 L204 153 H39Z" fill={url("cream")}/>
                        <path d="M37 186 H237 V207 L37 218Z" fill="#D8D1BC"/>
                        <rect x="153" y="191" width="62" height="7" rx="2" fill="#222"/>
                        <path d="M52 199 H94 M52 205 H85" stroke="#777" strokeWidth="2"/>
                        <g transform="rotate(9 52 30)"><rect x="24" y="10" width="55" height="60" rx="2" fill="#FFE566"/><text x="51" y="30" fontSize="11" textAnchor="middle" fill={ink} stroke="none" fontWeight="900">BUILD</text><text x="51" y="44" fontSize="11" textAnchor="middle" fill={ink} stroke="none" fontWeight="900">COOL</text><text x="51" y="58" fontSize="11" textAnchor="middle" fill={ink} stroke="none" fontWeight="900">STUFF</text></g>
                    </g>
                    <Spark x={30} y={74}/><Spark x={316} y={108} color="#A6E3E9"/>
                    <rect x="112" y="248" width="136" height="8" rx="2" fill="#262626" stroke="#777"/>
                    <g className="faq-art-load" fill="#A2FF86">{Array.from({length:6},(_,i)=><rect key={i} x={115+i*22} y="250" width="18" height="4" rx="1"/>)}</g>
                </>}
                {model === "undo" && <>
                    <g transform="translate(49 57) scale(.88) rotate(-12 130 80)" stroke={ink} strokeWidth="3" strokeLinejoin="round">
                        <path d="M0 135 L161 45 L276 112 V143 L117 223 L0 163Z" fill="#33418E"/>
                        <path d="M0 135 L161 45 L276 112 L117 197Z" fill="#7986D4"/>
                        <g className="faq-art-key"><path d="M20 106 L96 63 L171 106 V155 L93 199 L20 155Z" fill="#3E4DA4"/><path d="M20 106 L96 63 L171 106 L93 149Z" fill="#7384DF"/><path d="M93 149 V199" stroke="#202B73"/><text x="96" y="119" fill="white" stroke="none" textAnchor="middle" fontSize="27" fontWeight="800" transform="rotate(-28 96 119)">Ctrl</text></g>
                        <g className="faq-art-key faq-art-delay"><path d="M143 62 L216 21 L270 60 V110 L196 152 L143 111Z" fill="#3B49A5"/><path d="M143 62 L216 21 L270 60 L196 104Z" fill="#687BD7"/><path d="M196 104 V152" stroke="#202B73"/><text x="208" y="72" fill="white" stroke="none" fontSize="33" fontWeight="900">Z</text></g>
                    </g>
                    <g transform="translate(57 23) rotate(-8 99 22)"><rect width="205" height="44" rx="20" fill="#FFE566" stroke={ink} strokeWidth="3"/><text x="102" y="30" textAnchor="middle" fontSize="27" fontWeight="900" fill="#35418F" fontFamily="monospace">CTRL + Z</text></g>
                    <Spark x={52} y={107} color="#FF9572" size={21}/><Spark x={300} y={215} size={26}/>
                </>}
                {model === "macro-pad" && <>
                    <g transform="translate(85 14)" stroke={ink} strokeWidth="2.5">
                        <rect x="6" y="8" width="194" height="237" rx="24" fill="#9C9585"/>
                        <rect width="194" height="237" rx="23" fill={url("cream")}/>
                        <rect x="12" y="12" width="170" height="58" rx="11" fill="#202723"/>
                        <text x="22" y="31" fill="#A2FF86" stroke="none" fontSize="10" fontFamily="monospace">ORBIX / SHORTCUTS</text>
                        <text x="22" y="45" fill="#E4E8DB" stroke="none" fontSize="9" fontFamily="monospace">MAKE IT YOURS_</text>
                        <circle cx="172" cy="57" r="3" fill="#A2FF86" stroke="none" className="faq-art-blink"/>
                        {["⌘","2","3","☺","✦","●","↗","8","9"].map((label,i)=><Key key={label} x={12+(i%3)*57} y={83+Math.floor(i/3)*48} w={52} h={43} color={["#F6F4E8","#FFD9BC","#E8C6F6","#79C5FF","#FFE566","#F7F5E9","#A2FF86","#FFD1A3","#FF9B89"][i]} depth={["#AAA99E","#B88C79","#A38AB7","#367FBE","#C19E2F","#AAA99E","#459C5A","#B78863","#B64B40"][i]} label={label} delay={i*.1}/>)}
                        <g className="faq-art-wiggle"><circle cx="191" cy="27" r="31" fill="#C2B8A5"/><circle cx="188" cy="23" r="29" fill="#FFF8E7"/><circle cx="188" cy="23" r="23" stroke="#6E60BB" strokeWidth="2"/><path d="M176 23 L182 11 H195 L200 23 L194 35 H181Z" stroke="#2A2926" strokeWidth="2"/></g>
                    </g>
                    <Spark x={46} y={77} color="#A6E3E9"/><Spark x={311} y={194}/>
                </>}
                {model === "design-tea" && <>
                    <g transform="translate(64 24)" stroke="#392217" strokeWidth="3" strokeLinejoin="round">
                        <path d="M217 58 C300 29 293 151 221 163 L221 142 C271 120 272 63 220 79Z" fill="#F7AA44" stroke="#392217"/>
                        <ellipse cx="118" cy="207" rx="125" ry="24" fill="#302419"/>
                        <path d="M9 49 V181 C9 217 223 217 223 181 V49" fill={url("tea")}/>
                        <ellipse cx="116" cy="49" rx="107" ry="38" fill="#FFCF55"/>
                        <ellipse cx="116" cy="49" rx="97" ry="29" fill="#F9A333" stroke="#FFF0A2" strokeWidth="2"/>
                        <path d="M15 91 C55 117 175 119 217 91 V181 C217 210 15 210 15 181Z" fill={url("tea")} stroke="none"/>
                        <path d="M14 89 Q112 123 218 89" stroke="#F5CA77" strokeWidth="2" className="faq-art-liquid"/>
                        <path d="M19 72 Q40 91 58 90 L28 168 Q15 155 19 72Z" fill={url("glass")} stroke="none"/>
                        <path d="M112 120 L147 91 L170 113 L151 149 L89 170Z" fill="#FFE566"/><path d="M89 170 L132 126" stroke="#A94524"/><circle cx="132" cy="126" r="4" fill="#A94524" stroke="none"/>
                        <g className="faq-art-bubbles" fill="#FFE566" stroke="#D26A35" strokeWidth="1.5"><circle cx="55" cy="130" r="5"/><circle cx="176" cy="76" r="4"/><circle cx="72" cy="90" r="3"/><circle cx="174" cy="172" r="6"/></g>
                        <path d="M169 47 Q205 12 199 86 L194 120" stroke="#3A291C" strokeWidth="2" fill="none"/>
                        <g transform="translate(169 105) rotate(-8 32 35)"><g className="faq-art-wiggle"><rect width="66" height="67" rx="5" fill="#3A261F" stroke="#FFCC5F" strokeWidth="3"/><text x="33" y="43" textAnchor="middle" fill="#FFB947" stroke="none" fontSize="34" fontWeight="800">Ai</text></g></g>
                    </g>
                    <g className="faq-art-steam" stroke="#FFE5A5" strokeWidth="3" strokeLinecap="round" opacity=".7"><path d="M125 22 Q112 9 126 0"/><path d="M181 19 Q168 7 182 -3"/></g>
                    <Spark x={35} y={94} color="#FFE566"/>
                </>}
            </g>
        </svg>
    );
}
