import { Link } from 'react-router-dom';
import { ArrowUpRight, Code2, Calendar, Trophy, BookOpen } from 'lucide-react';
import { OrbixLogo } from '../components/OrbixLogo';

const FEATURE_LINKS = [
    {
        to: '/platforms',
        label: 'Supported coding platforms',
        icon: Code2,
        accent: 'bg-[#FFE566]',
    },
    {
        to: '/events',
        label: 'Public campus events',
        icon: Calendar,
        accent: 'bg-[#a2ff86]',
    },
    {
        to: '/leaderboard',
        label: 'Global and college leaderboards',
        icon: Trophy,
        accent: 'bg-[#A6E3E9]',
    },
    {
        to: '/about',
        label: 'About The Orbix World',
        icon: BookOpen,
        accent: 'bg-white',
    },
];

export function OrbixOverview() {
    return (
        <section
            aria-labelledby="orbix-overview"
            className="w-[96%] sm:w-[94%] max-w-[1550px] mx-auto pt-12 sm:pt-16 relative z-10 font-sans"
        >
            <div className="rounded-[20px] sm:rounded-[28px] bg-white border-2 border-black shadow-[8px_8px_0px_#000] p-6 sm:p-8 lg:p-10 space-y-6">
                <div className="space-y-3 max-w-4xl">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FFE566] border-2 border-black shadow-[2px_2px_0px_#000] text-[11px] font-black uppercase tracking-wider text-black">
                        <OrbixLogo className="w-3.5 h-3.5 text-black" />
                        <span>The Orbix World</span>
                    </div>

                    <h2
                        id="orbix-overview"
                        className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-black tracking-tight"
                    >
                        What is Orbix?
                    </h2>

                    <p className="max-w-3xl text-sm sm:text-base font-medium leading-relaxed text-neutral-700">
                        Orbix, also known as The Orbix World, lets developers connect coding accounts like GitHub and LeetCode in one shareable profile. Use it to track coding progress, compare global and college rankings, find campus events, and explore educator notes.
                    </p>
                </div>

                <nav
                    aria-label="Orbix features"
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t-2 border-black/10"
                >
                    {FEATURE_LINKS.map((item) => {
                        const Icon = item.icon;
                        return (
                            <Link
                                key={item.to}
                                to={item.to}
                                className="group flex items-center justify-between gap-2.5 p-3.5 rounded-2xl bg-[#FAF6EE] hover:bg-[#a2ff86] border-2 border-black shadow-[3px_3px_0px_#000] hover:shadow-[4px_4px_0px_#000] hover:-translate-y-0.5 active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0px_#000] transition-all text-black"
                            >
                                <span className="flex items-center gap-2.5 min-w-0">
                                    <span className={`w-8 h-8 rounded-xl ${item.accent} border-2 border-black shadow-[1.5px_1.5px_0px_#000] flex items-center justify-center shrink-0`}>
                                        <Icon className="w-4 h-4 text-black stroke-[2.5]" aria-hidden="true" />
                                    </span>
                                    <span className="text-xs sm:text-sm font-black tracking-tight truncate">
                                        {item.label}
                                    </span>
                                </span>
                                <ArrowUpRight className="w-4 h-4 text-black shrink-0 stroke-[2.5] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" aria-hidden="true" />
                            </Link>
                        );
                    })}
                </nav>
            </div>
        </section>
    );
}
