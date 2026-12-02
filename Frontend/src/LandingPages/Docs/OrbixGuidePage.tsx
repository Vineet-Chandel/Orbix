import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, BookOpen, ChevronDown, Compass, GraduationCap, PanelLeft, Store, UserRound, UsersRound } from "lucide-react";
import { OrbixLogo } from "../../components/OrbixLogo";
import { GuideAccountLinks, GuideAccountPreview, OrbixGuideTopicPreview } from "./OrbixGuidePreviews";
import { guideChapters, type GuideTopic } from "./orbixGuideContent";

const chapterStyles = {
    personal: { icon: UserRound, color: "bg-[#DDF8CB]", accent: "border-l-[#83BA5E]", choice: "personal", purpose: "Build your profile, track progress and learn" },
    community: { icon: UsersRound, color: "bg-[#EAE0FF]", accent: "border-l-[#A58BD2]", choice: "club", purpose: "Run a club, coordinate teammates and host events" },
    creator: { icon: GraduationCap, color: "bg-[#FFE4DF]", accent: "border-l-[#E9A293]", choice: "educator", purpose: "Teach, publish resources and grow an audience" },
    marketplace: { icon: Store, color: "bg-[#FFF0B8]", accent: "border-l-[#D4AE4B]" },
} as const;

const contents = [
    { id: "welcome", title: "Get started", topics: [{ id: "choose-account", title: "Choose your account" }] },
    ...guideChapters,
];
const sectionIds = contents.flatMap(chapter => [chapter.id, ...chapter.topics.map(topic => topic.id)]);
const sectionOffset = "scroll-mt-24 lg:scroll-mt-8";
const textLink = "inline-flex items-center gap-1.5 font-bold underline decoration-black/30 underline-offset-4 hover:decoration-black focus-visible:outline focus-visible:outline-offset-4";

function useGuideSection() {
    const [active, setActive] = useState("welcome");

    useEffect(() => {
        const sections = sectionIds.flatMap(id => {
            const section = document.getElementById(id);
            return section ? [section] : [];
        });
        let frame = 0;
        const update = () => {
            frame = 0;
            const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
            const hash = window.location.hash.slice(1);
            const lastTarget = sections.find(section => section.id === hash && section.getBoundingClientRect().top >= 0);
            const current = atBottom ? lastTarget ?? sections.at(-1) : sections.findLast(section => section.getBoundingClientRect().top <= 124);
            setActive(current?.id || "welcome");
        };
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(update);
        };
        update();
        window.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule);
        window.addEventListener("hashchange", schedule);
        return () => {
            window.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
            window.removeEventListener("hashchange", schedule);
            cancelAnimationFrame(frame);
        };
    }, []);

    return active;
}

function GuideContents({ active, onNavigate }: { active: string; onNavigate?: () => void }) {
    return <nav aria-label="Orbix guide contents">
        <ul className="space-y-3">
            {contents.map(({ id, title, topics }) => {
                const selected = id === active || topics.some(topic => topic.id === active);
                return <li key={id} className="min-w-0">
                    <a href={`#${id}`} onClick={onNavigate} aria-current={active === id ? "location" : undefined}
                        className={`block rounded-lg px-3 py-2 text-sm font-black focus-visible:outline focus-visible:outline-offset-2 ${selected ? "bg-[#DDF8CB]" : "hover:bg-[#F0EBE1]"}`}>{title}</a>
                    <ul className="ml-3 mt-1 space-y-0.5 border-l border-black/15 pl-1.5">
                        {topics.map(topic => <li key={topic.id}>
                            <a href={`#${topic.id}`} onClick={onNavigate} aria-current={active === topic.id ? "location" : undefined}
                                className={`block rounded-md px-2 py-1.5 text-sm leading-snug focus-visible:outline focus-visible:outline-offset-2 ${active === topic.id ? "bg-[#F0EBE1] font-bold text-black" : "text-neutral-700 hover:bg-[#F6F2EB] hover:text-black"}`}>{topic.title}</a>
                        </li>)}
                    </ul>
                </li>;
            })}
        </ul>
    </nav>;
}

function GuideSidebar() {
    const active = useGuideSection();
    const mobileMenu = useRef<HTMLDetailsElement>(null);
    const activeTitle = contents.flatMap(chapter => [chapter, ...chapter.topics]).find(item => item.id === active)?.title;

    return <>
        <details ref={mobileMenu} className="group sticky top-2 z-30 min-w-0 rounded-xl border-2 border-black bg-[#FFFDF7] shadow-[3px_3px_0_#000] lg:hidden">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-black focus-visible:outline focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
                <PanelLeft size={17} aria-hidden="true" />
                <span>In this guide</span>
                <span className="ml-auto min-w-0 truncate text-xs font-semibold text-neutral-700">{activeTitle}</span>
                <ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180" />
            </summary>
            <div className="max-h-[min(62dvh,28rem)] overflow-y-auto overscroll-contain border-t border-black/15 p-2">
                <GuideContents active={active} onNavigate={() => { if (mobileMenu.current) mobileMenu.current.open = false; }} />
            </div>
        </details>
        <aside className="hidden lg:block">
            <div className="sticky top-5 max-h-[calc(100dvh-2.5rem)] overflow-y-auto overscroll-contain rounded-2xl border-2 border-black bg-[#FFFDF7] p-3 shadow-[4px_4px_0_#000]">
                <div className="mb-2 flex items-center gap-2 border-b border-black/15 px-3 pb-3 pt-1 font-black">
                    <PanelLeft size={17} aria-hidden="true" /> In this guide
                </div>
                <GuideContents active={active} />
            </div>
        </aside>
    </>;
}

function GuideTopicContent({ topic }: { topic: GuideTopic }) {
    const { id, title, summary, points, steps, links } = topic;
    return <section id={id} tabIndex={-1} className={`${sectionOffset} min-w-0 space-y-4 border-t border-black/15 py-7 first-of-type:border-t-0`}>
        <h3 className="text-xl font-black tracking-tight sm:text-2xl">{title}</h3>
        <p className="max-w-[66ch] leading-relaxed text-neutral-700">{summary}</p>
        {points && (steps
            ? <ol className="max-w-[66ch] list-decimal space-y-3 pl-6 text-neutral-700 marker:font-black marker:text-black">
                {points.map(point => <li key={point.title} className="pl-1 leading-relaxed"><strong className="block text-black">{point.title}</strong>{point.detail}</li>)}
            </ol>
            : <dl className="max-w-[66ch] space-y-3 border-l-2 border-black/15 pl-4 leading-relaxed text-neutral-700">
                {points.map(point => <div key={point.title}><dt className="font-bold text-black">{point.title}</dt><dd>{point.detail}</dd></div>)}
            </dl>)}
        <OrbixGuideTopicPreview id={id} />
        {links && <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {links.map(link => <Link key={link.to} to={link.to} className={textLink}>{link.label}</Link>)}
        </div>}
    </section>;
}

export default function OrbixGuidePage() {
    return <div className="min-h-screen bg-[#FAF6EE] text-neutral-950 selection:bg-black selection:text-[#A2FF86]">
        <header className="border-b border-black/15 bg-[#FFFDF7]">
            <nav aria-label="Orbix documentation" className="mx-auto flex max-w-[85rem] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-8">
                <Link to="/" className="inline-flex items-center gap-2 text-lg font-black focus-visible:outline focus-visible:outline-offset-4">
                    <OrbixLogo className="size-8" /> Orbix
                </Link>
                <Link to="/docs" className={`text-sm ${textLink}`}><BookOpen size={17} aria-hidden="true" /> Docs Explorer</Link>
            </nav>
        </header>
        <div className="mx-auto flex max-w-[85rem] min-w-0 flex-col gap-5 px-4 pb-16 pt-4 sm:px-8 sm:pt-6 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8 lg:pt-8 xl:grid-cols-[17rem_minmax(0,1fr)] xl:gap-10">
            <GuideSidebar />
            <main className="min-w-0 space-y-8 sm:space-y-12">
                <section id="welcome" tabIndex={-1} className={`${sectionOffset} relative isolate overflow-hidden rounded-2xl border-2 border-black bg-[#20231E] p-5 text-white shadow-[4px_4px_0_#000] sm:rounded-3xl sm:p-9 xl:p-12`}>
                    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 opacity-30 [background-image:radial-gradient(#6D7B63_1px,transparent_1px)] [background-size:18px_18px] [mask-image:linear-gradient(105deg,transparent_15%,black)]" />
                    <OrbixLogo className="pointer-events-none absolute -bottom-24 -right-20 -z-10 size-64 -rotate-12 text-[#A2FF86]/15 sm:-bottom-28 sm:-right-12 sm:size-96" />
                    <p className="mb-4 inline-flex items-center gap-2 font-bold text-[#A2FF86]"><Compass size={17} aria-hidden="true" /> About Orbix</p>
                    <h1 className="max-w-3xl text-4xl font-black leading-[0.98] tracking-[-0.055em] min-[375px]:text-5xl sm:text-6xl xl:text-7xl">Welcome to Orbix</h1>
                    <p className="mt-5 max-w-[60ch] text-base leading-relaxed text-white/90 sm:text-lg">
                        Orbix, also known as The Orbix World, is a platform where developers can show what they’ve built, campus communities can run events, and creators can share what they teach.
                    </p>
                    <p className="mt-3 max-w-[60ch] text-base leading-relaxed text-white/80">
                        Our aim is to make skills, work, and participation easier to show and verify, and to help people find others to build and learn with. The official website is <Link to="/" className="font-bold text-[#A2FF86] underline underline-offset-4">theorbix.world</Link>.
                    </p>
                </section>

                <section id="choose-account" tabIndex={-1} className={`${sectionOffset} space-y-5`}>
                    <div className="space-y-2">
                        <h2 className="text-2xl font-black tracking-tight sm:text-4xl">Choose your account</h2>
                        <p className="max-w-[66ch] leading-relaxed text-neutral-700">Choose Personal for your own profile and learning. Choose Partner to register a Community account for a club or a Creator account for publishing.</p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                        {(["personal", "community", "creator"] as const).map(id => {
                            const { icon: Icon, color, purpose } = chapterStyles[id];
                            const chapter = guideChapters.find(item => item.id === id)!;
                            return <a key={id} href={`#${id}`} className={`group min-w-0 rounded-xl border-2 border-black p-3.5 shadow-[2px_2px_0_#000] hover:shadow-[4px_4px_0_#000] focus-visible:outline focus-visible:outline-offset-4 motion-safe:transition-shadow sm:p-4 ${color}`}>
                                <div className="mb-2 flex items-center justify-between"><Icon size={22} aria-hidden="true" /><ArrowUpRight size={17} aria-hidden="true" /></div>
                                <h3 className="font-black leading-tight">{chapter.title}</h3>
                                <p className="mt-1 text-sm leading-snug text-neutral-800">{purpose}.</p>
                            </a>;
                        })}
                    </div>
                    <GuideAccountPreview />
                </section>

                {guideChapters.map(chapter => {
                    const style = chapterStyles[chapter.id as keyof typeof chapterStyles];
                    const Icon = style.icon;
                    return <section key={chapter.id} id={chapter.id} tabIndex={-1} className={`${sectionOffset} min-w-0 overflow-hidden rounded-2xl border-2 border-black bg-[#FFFDF7] shadow-[3px_3px_0_#000] sm:rounded-3xl sm:shadow-[5px_5px_0_#000]`}>
                        <header className={`space-y-3 border-l-[6px] border-b-2 border-b-black px-4 py-5 sm:px-7 sm:py-7 ${style.color} ${style.accent}`}>
                            <h2 className="flex items-center gap-2.5 text-2xl font-black tracking-tight sm:text-4xl"><Icon className="size-6 shrink-0 sm:size-8" aria-hidden="true" />{chapter.title}</h2>
                            <p className="max-w-[64ch] leading-relaxed text-neutral-800">{chapter.summary}</p>
                            {"choice" in style && <GuideAccountLinks choice={style.choice} />}
                        </header>
                        <div className="px-4 sm:px-7">
                            {chapter.topics.map(topic => <GuideTopicContent key={topic.id} topic={topic} />)}
                        </div>
                    </section>;
                })}

                <footer className="flex flex-wrap gap-x-5 gap-y-3 border-t border-black/20 pt-5 text-sm">
                    <Link to="/docs" className={textLink}>Browse technical documentation</Link>
                    <Link to="/privacy" className={textLink}>Privacy policy</Link>
                    <a href="#welcome" className={textLink}>Back to the top</a>
                </footer>
            </main>
        </div>
    </div>;
}
