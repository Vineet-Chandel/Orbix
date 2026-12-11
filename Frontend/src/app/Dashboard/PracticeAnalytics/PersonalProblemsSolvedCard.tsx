import React, { useId } from "react";
import { Target } from "lucide-react";
import type { PracticeAnalyticsData } from "../../../store";
import { getPortalIcon } from "../../../utils/portalIcons";

interface PersonalProblemsSolvedCardProps {
    data?: PracticeAnalyticsData | null;
    isLoading?: boolean;
}

const difficultyColors = [
    { key: "easy", label: "Easy", color: "#38BDF8" },
    { key: "medium", label: "Medium", color: "#F59E0B" },
    { key: "hard", label: "Hard", color: "#EF4444" },
] as const;

const platformColors = ["#86EFAC", "#BAE6FD", "#FDE047"];

const safeCount = (count?: number) => typeof count === "number" && Number.isFinite(count) && count > 0 ? count : 0;
const share = (count: number, total: number) => total > 0 ? Math.min(100, count / total * 100) : 0;

// Each slice is a closed annular path, with real gaps and a crisp outline.
function annularSlice(start: number, end: number) {
    const point = (radius: number, angle: number) => {
        const radians = (angle - 90) * Math.PI / 180;
        return `${70 + radius * Math.cos(radians)} ${70 + radius * Math.sin(radians)}`;
    };
    const large = end - start > 180 ? 1 : 0;
    return `M ${point(62, start)} A 62 62 0 ${large} 1 ${point(62, end)} L ${point(46, end)} A 46 46 0 ${large} 0 ${point(46, start)} Z`;
}

export const PersonalProblemsSolvedCard: React.FC<PersonalProblemsSolvedCardProps> = ({ data, isLoading }) => {
    const id = useId();
    const stripeId = `${id}-difficulty-stripes`;
    const total = safeCount(data?.totalSolved);
    const difficulty = difficultyColors.map(item => ({ ...item, count: safeCount(data?.difficulty?.[item.key]) }));
    const categorized = difficulty.reduce((sum, item) => sum + item.count, 0);
    const unavailable = total > 0 && categorized === 0;
    const loading = isLoading && !data;
    const platforms = [...(data?.platformBreakdown ?? [])]
        .map(platform => ({ ...platform, count: safeCount(platform.count) }))
        .sort((a, b) => b.count - a.count);
    const platformTotal = total || platforms.reduce((sum, item) => sum + item.count, 0);
    let offset = 0;
    const segments = difficulty.filter(item => item.count > 0).map(item => {
        const angle = item.count / categorized * 360;
        const gap = Math.min(2, angle / 4);
        const path = annularSlice(offset + gap, offset + angle - gap);
        offset += angle;
        return { ...item, path };
    });

    return (
        <div aria-labelledby={`${id}-title`} className="personal-problems-solved w-full min-w-0 text-neutral-900">
            <header className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-black/15">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 shrink-0 rounded-xl bg-white border-2 border-black shadow-[2px_2px_0px_#000] flex items-center justify-center">
                        <Target className="w-5 h-5 text-black" aria-hidden="true" />
                    </div>
                    <h3 id={`${id}-title`} className="text-lg sm:text-xl font-black tracking-tight text-neutral-950">Problems solved</h3>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#FDE047] border-2 border-black shadow-[2px_2px_0px_#000] text-xs font-extrabold tabular-nums whitespace-nowrap">
                    {loading ? "Loading…" : `${total.toLocaleString()} total`}
                </span>
            </header>

            {loading ? (
                <div role="status" className="py-10 text-center text-xs font-bold text-neutral-500 animate-pulse motion-reduce:animate-none">Loading problem analytics…</div>
            ) : (
                <div className="personal-problems-grid grid grid-cols-1 gap-6 pt-5 items-center">
                    <section className="personal-problems-difficulty min-w-0" aria-label="Difficulty breakdown">
                        <h4 className="mb-3 text-xs font-extrabold text-neutral-700">Difficulty breakdown</h4>
                        <div className="personal-problems-donut-layout flex flex-col items-center gap-5">
                            <div className="relative w-36 h-36 sm:w-40 sm:h-40 shrink-0">
                                <svg className="w-full h-full" viewBox="0 0 140 140" aria-hidden="true">
                                    <defs>
                                        <pattern id={stripeId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                                            <rect width="6" height="6" fill="#FAF8F5" />
                                            <path d="M 0 0 V 6" stroke="#111827" strokeOpacity=".12" strokeWidth="2" />
                                        </pattern>
                                    </defs>
                                    <circle cx="70" cy="70" r="54" fill="none" stroke={unavailable ? `url(#${stripeId})` : "#FAF8F5"} strokeWidth="16" />
                                    <circle cx="70" cy="70" r="62" fill="none" stroke="#000" strokeWidth="1.5" />
                                    <circle cx="70" cy="70" r="46" fill="none" stroke="#000" strokeWidth="1.5" />
                                    {segments.length === 1 ? (
                                        <circle cx="70" cy="70" r="54" fill="none" stroke={segments[0].color} strokeWidth="14.5" />
                                    ) : segments.map(segment => (
                                        <path key={segment.key} d={segment.path} fill={segment.color} stroke="#000" strokeWidth="1.5" strokeLinejoin="round" />
                                    ))}
                                </svg>
                                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                                    <span className="text-3xl font-black tabular-nums leading-none">{total.toLocaleString()}</span>
                                    <span className="mt-1 text-[10px] font-extrabold uppercase tracking-widest text-neutral-500">Solved</span>
                                </div>
                            </div>
                            <div className="w-full flex-1 min-w-0 space-y-2">
                                {difficulty.map(item => (
                                    <div key={item.key} className="px-3 py-1.5 rounded-xl bg-[#FAF8F5] border border-black/15 flex items-center justify-between gap-2 text-xs sm:text-sm">
                                        <span className="flex items-center gap-2 font-bold">
                                            <span className="w-3 h-3 shrink-0 rounded-full border-[1.5px] border-black" style={{ backgroundColor: item.color }} />
                                            {item.label}
                                        </span>
                                        <span className="flex items-center gap-1 tabular-nums whitespace-nowrap">
                                            <strong>{item.count.toLocaleString()}</strong>
                                            <span className="text-xs text-neutral-500">({Math.round(share(item.count, categorized))}%)</span>
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                        {unavailable ? (
                            <p className="mt-3 text-xs leading-relaxed text-neutral-500">Difficulty breakdown unavailable for current platforms</p>
                        ) : categorized > 0 && categorized < total ? (
                            <p className="mt-3 text-xs leading-relaxed text-neutral-500">Difficulty available for {categorized.toLocaleString()} of {total.toLocaleString()} solved problems. Percentages use categorized problems.</p>
                        ) : null}
                    </section>

                    <section aria-label="Platform breakdown" className="personal-problems-platforms min-w-0 space-y-3.5">
                        <h4 className="text-xs font-extrabold text-neutral-700">Platform breakdown</h4>
                        {platforms.length === 0 ? (
                            <p className="py-5 text-center text-xs text-neutral-500 font-bold">No platform problem data available</p>
                        ) : platforms.map((platform, index) => {
                            const percentage = share(platform.count, platformTotal);
                            return (
                                <div key={platform.portal} title={`${platform.platformName}: ${platform.count.toLocaleString()} problems solved`}>
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <span className="w-6 h-6 shrink-0 rounded-lg border-[1.5px] border-black bg-white flex items-center justify-center shadow-[1px_1px_0px_#000] p-1" aria-hidden="true">
                                                {getPortalIcon(platform.portal, "w-full h-full object-contain")}
                                            </span>
                                            <span className="text-xs sm:text-sm font-bold text-neutral-900 truncate">{platform.platformName}</span>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                            <span className="text-xs font-semibold text-neutral-500">{Math.round(percentage)}%</span>
                                            <span className="text-xs sm:text-sm font-black text-neutral-950">{platform.count.toLocaleString()}</span>
                                        </div>
                                    </div>
                                    <div role="meter" aria-label={`${platform.platformName} share of solved problems`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percentage)} className="h-3.5 w-full rounded-full bg-[#FAF8F5] border-[1.5px] border-black overflow-hidden">
                                        {platform.count > 0 && (
                                            <div className="h-full rounded-full border-r-[1.5px] border-black transition-all duration-500 motion-reduce:transition-none" style={{ width: `${percentage}%`, backgroundColor: platformColors[Math.min(index, platformColors.length - 1)] }} />
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </section>
                </div>
            )}
        </div>
    );
};
