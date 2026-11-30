import { ArrowRight, Check, User, Users } from "lucide-react";

import type { AccountChoiceValue } from "./authChoice";

const partnerTypes = [
    {
        key: "club",
        label: "Community",
        description: "For college clubs and student communities that host activities and events.",
        artwork: "/assets/auth/community.svg",
        background: "from-[#FCFAFF] to-[#EDE3FF]",
    },
    {
        key: "educator",
        label: "Creator",
        description: "For teachers, creators, and community builders who share knowledge online.",
        artwork: "/assets/auth/youtube.svg",
        background: "from-[#FFFCF8] to-[#FFE4E5]",
    },
] as const;

export function AccountChoice({ value, onSelect }: { value: AccountChoiceValue; onSelect: (choice: AccountChoiceValue) => void }) {
    const partner = value !== "personal";
    return <>
        <div role="group" aria-label="Account type" className="grid grid-cols-2 gap-1 rounded-full border-2 border-black bg-white p-1 shadow-[2px_2px_0px_#000]">
            {([{ key: "personal", label: "Personal", Icon: User }, { key: "partner", label: "Partner", Icon: Users }] as const).map(({ key, label, Icon }) => {
                const selected = key === "partner" ? partner : !partner;
                return <button key={key} type="button" aria-pressed={selected}
                    onClick={() => { if (!selected) onSelect(key); }}
                    className={`flex min-h-9 items-center justify-center gap-2 rounded-full px-2 text-xs font-black uppercase tracking-wider focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${selected ? "bg-black text-white" : "text-neutral-700 hover:bg-neutral-100"}`}>
                    <Icon size={15} aria-hidden="true" />{label}
                </button>;
            })}
        </div>
        {partner && <div role="group" aria-label="Partner type" className="grid gap-3 sm:grid-cols-2">
            {partnerTypes.map(({ key, label, description, artwork, background }) => {
                const selected = value === key;
                const expanded = value === "partner";
                return (
                    <button key={key} type="button" data-partner-type={key} aria-pressed={selected}
                        onClick={() => { if (!selected) onSelect(key); }}
                        className={`group relative isolate flex min-w-0 items-center overflow-hidden rounded-2xl border-2 border-black bg-gradient-to-br text-left text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 motion-safe:transition-[transform,box-shadow] motion-safe:duration-200 ${background} ${expanded ? "min-h-32 py-4 pl-3.5 pr-[5.75rem]" : "min-h-14 py-2 pl-3 pr-[4.5rem]"} ${selected ? "cursor-default shadow-[3px_3px_0_#000] ring-1 ring-inset ring-black" : "cursor-pointer shadow-[3px_3px_0_#000] hover:shadow-[5px_5px_0_#000] active:shadow-[1px_1px_0_#000] motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-px"}`}>
                        <img src={artwork} alt="" aria-hidden="true" draggable={false}
                            className={`pointer-events-none absolute -z-10 select-none motion-safe:transition-transform motion-safe:duration-200 ${expanded ? "-bottom-2 -right-1 h-24 w-24 -rotate-6" : "right-5 top-1/2 h-12 w-12 -translate-y-1/2 -rotate-6 opacity-80"} ${!selected ? "motion-safe:group-hover:rotate-0 motion-safe:group-hover:scale-110 motion-safe:group-focus-visible:rotate-0 motion-safe:group-focus-visible:scale-110" : ""}`} />
                        <span className="min-w-0">
                            <span className="block text-sm font-black leading-tight">{label}</span>
                            {expanded && <span className="mt-1.5 block text-xs font-medium leading-relaxed text-neutral-800">{description}</span>}
                        </span>
                        <span aria-hidden="true"
                            className={`absolute flex items-center justify-center rounded-full border border-black ${expanded ? "right-2.5 top-2.5 size-7" : "right-2 top-1/2 size-5 -translate-y-1/2"} ${selected ? "bg-black text-white" : "bg-white text-black group-hover:bg-black group-hover:text-white group-focus-visible:bg-black group-focus-visible:text-white"}`}>
                            {selected ? <Check size={12} /> : <ArrowRight size={12} />}
                        </span>
                    </button>
                );
            })}
        </div>}
    </>;
}
