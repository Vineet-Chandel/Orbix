import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Activity, AlertTriangle, ArrowRight, BarChart3, Calendar, CheckCircle2, TrendingUp, UserCheck, Users } from "lucide-react";
import { useClubDashboardQuery } from "../../store/personalDataApi";
import { formatEventDateInTimezone, formatPercent } from "./EventTracking/analyticsFormatters";
import { PixelButton } from "../../components/buttons/PixelButton/PixelButton";
import { NeoSelect } from "../../components/NeoSelect";
import type { EventPerformanceRow, MonthlyTrendPoint } from "../../api/clubAnalyticsApi";

const surface = "min-w-0 rounded-2xl border-2 border-black p-3 shadow-[4px_4px_0px_#000] sm:p-5";
const tile = "min-w-0 rounded-xl border border-black/15 p-3 sm:p-4 xl:p-5";
const interactiveRow = "rounded-lg motion-safe:transition-colors hover:bg-[#FAF6EE] focus-visible:outline-2 focus-visible:outline-black";
const series = [
    { key: "registrationsCount", label: "Registrations", color: "#38BDF8" },
    { key: "confirmedCount", label: "Confirmed", color: "#FFE566" },
    { key: "attendeesCount", label: "Verified attendees", color: "#86EFAC" },
] as const;
const performanceFilters = [
    { value: "recent", label: "Recent" },
    { value: "top", label: "Top turnout" },
    { value: "low", label: "Low turnout" },
    { value: "volume", label: "Verified attendance" },
    { value: "registrations", label: "Registration volume" },
];
const confirmedSeries = { label: "Confirmed", color: series[0].color };
const attendeeSeries = series[2];

type SeriesKey = typeof series[number]["key"];
const rate = (a: number, b: number) => b > 0 ? formatPercent(a / b * 100) : "N/A";
const eventRoute = (id: string) => `/club/analytics?eventId=${encodeURIComponent(id)}`;

function TileHeading({ title, icon, accent, detail }: { title: string; icon: ReactNode; accent: string; detail?: string }) {
    return (
        <div className="flex min-w-0 items-start gap-2.5">
            <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-lg border border-black/25 [&>svg]:size-4 ${accent}`}>
                {icon}
            </span>
            <div className="min-w-0">
                <h4 className="font-black leading-tight text-neutral-950 sm:text-lg">{title}</h4>
                {detail && <p className="mt-0.5 text-xs leading-relaxed text-neutral-600">{detail}</p>}
            </div>
        </div>
    );
}

function Participation({ trends, recentCohorts, registrationsChangePct }: {
    trends: MonthlyTrendPoint[];
    recentCohorts?: Omit<MonthlyTrendPoint, "eventsCount">[];
    registrationsChangePct?: number | null;
}) {
    const [requestedMonths, setMonths] = useState(6);
    const [hidden, setHidden] = useState<SeriesKey[]>([]);
    const [selected, setSelected] = useState<string | null>(null);
    const periods = [3, 6, 12].filter(n => n <= trends.length);
    if (!periods.length && trends.length) periods.push(trends.length);
    const periodOptions = [
        ...(recentCohorts?.length ? [{ value: 0, label: "Last 30 days" }] : []),
        ...periods.map(n => ({ value: n, label: `Last ${n} ${n === 1 ? "month" : "months"}` })),
    ];
    const months = periodOptions.some(option => option.value === requestedMonths)
        ? requestedMonths
        : periods[periods.length - 1] ?? 0;
    const points = months === 0 ? recentCohorts ?? [] : trends.slice(-months);
    const totals = points.reduce((acc, point) => ({
        registrationsCount: acc.registrationsCount + point.registrationsCount,
        confirmedCount: acc.confirmedCount + point.confirmedCount,
        attendeesCount: acc.attendeesCount + point.attendeesCount,
    }), { registrationsCount: 0, confirmedCount: 0, attendeesCount: 0 });
    const visibleSeries = series.filter(item => !hidden.includes(item.key));
    const maximum = Math.max(1, ...points.flatMap(point => visibleSeries.map(item => point[item.key])));
    const step = Math.max(1, Math.ceil(maximum / 4));
    const ticks = [4, 3, 2, 1, 0];
    const focus = points.find(point => point.monthKey === selected);
    const best = months > 0 ? points.slice(0, -1).reduce<(typeof points)[number] | undefined>(
        (leading, point) => !leading || point.registrationsCount > leading.registrationsCount ? point : leading,
        undefined,
    ) : undefined;
    const thirtyDayChange = typeof registrationsChangePct === "number" && Number.isFinite(registrationsChangePct)
        ? `${registrationsChangePct > 0 ? "+" : ""}${formatPercent(registrationsChangePct)} registrations over the last 30 days vs. the prior 30.`
        : null;
    let registrationChange = thirtyDayChange;
    if (months === 0 && points.length === 5) {
        const earlier = points[0].registrationsCount + points[1].registrationsCount;
        const later = points[2].registrationsCount + points[3].registrationsCount;
        registrationChange = `${later.toLocaleString()} registrations in the latest two complete weeks vs. ${earlier.toLocaleString()} in the preceding two.`;
    }

    return (
        <section className={`${tile} bg-gradient-to-b from-sky-50/70 via-white to-white`} aria-label="Participation and growth intelligence">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <TileHeading title="Participation & Growth Intelligence" icon={<TrendingUp />} accent="bg-[#BDEBFF]" detail="Registration cohorts by date (UTC)" />
                {periodOptions.length > 0 && (
                    <NeoSelect
                        aria-label="Participation period"
                        size="sm"
                        className="max-w-[9rem]"
                        align="right"
                        portal
                        value={months}
                        options={periodOptions}
                        onChange={value => { setMonths(Number(value)); setSelected(null); }}
                    />
                )}
            </div>
            {!points.length ? <p className="py-8 text-sm text-neutral-600">Historical analytics unavailable.</p> : (
                <>
                    <div className="my-4 grid grid-cols-2 gap-2 min-[500px]:grid-cols-4">
                        {series.map(item => (
                            <div key={item.key} className="min-w-0 rounded-lg border border-black/10 bg-white p-2 sm:p-2.5">
                                <p className="text-xs font-medium text-neutral-600">{item.label}</p>
                                <p className="break-words text-xl font-black tabular-nums">{totals[item.key].toLocaleString()}</p>
                            </div>
                        ))}
                        <div className="min-w-0 rounded-lg border border-black/10 bg-white p-2 sm:p-2.5">
                            <p className="text-xs font-medium text-neutral-600">Conversion to date</p>
                            <p className="text-xl font-black tabular-nums">{rate(totals.attendeesCount, totals.confirmedCount)}</p>
                        </div>
                    </div>
                    <div className="flex gap-2 pt-1">
                        <div aria-hidden="true" className="flex h-36 flex-col justify-between text-right text-[10px] tabular-nums text-neutral-500 sm:h-40">
                            {ticks.map(n => <span key={n}>{(step * n).toLocaleString()}</span>)}
                        </div>
                        <div className="relative min-w-0 flex-1">
                            <div className="pointer-events-none absolute inset-x-0 top-0 flex h-36 flex-col justify-between sm:h-40">
                                {ticks.map(n => <div key={n} className={n ? "border-t border-dashed border-black/15" : "border-t-2 border-black"} />)}
                            </div>
                            <div className="relative grid gap-0.5 sm:gap-1" style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}>
                                {points.map((point, index) => (
                                    <button
                                        key={point.monthKey}
                                        type="button"
                                        onFocus={() => setSelected(point.monthKey)}
                                        onMouseEnter={() => setSelected(point.monthKey)}
                                        onClick={() => setSelected(point.monthKey)}
                                        aria-label={`${point.label} ${point.year}: ${point.registrationsCount} registrations, ${point.confirmedCount} confirmed, ${point.attendeesCount} verified attendees`}
                                        aria-pressed={focus === point}
                                        className={`min-w-0 rounded-t-md focus-visible:outline-2 focus-visible:outline-black ${focus === point ? "bg-sky-100/60" : "hover:bg-sky-50"}`}
                                    >
                                        <span className="flex h-36 items-end justify-center gap-px px-px sm:h-40 sm:gap-1 sm:px-1">
                                            {visibleSeries.map(item => (
                                                <span key={item.key} className="max-w-7 flex-1 rounded-t-sm motion-safe:transition-[height] motion-safe:duration-200" style={{
                                                    height: `${point[item.key] / (step * 4) * 100}%`,
                                                    backgroundColor: item.color,
                                                    border: point[item.key] > 0 ? "1px solid black" : undefined,
                                                }} />
                                            ))}
                                        </span>
                                        <span className={`mt-2 block truncate text-[10px] font-bold ${points.length > 6 && index % 2 ? "invisible sm:visible" : ""}`}>{point.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div aria-live="polite" className="mt-3 min-h-9 rounded-lg bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-950">
                        {focus ? <><strong>{focus.label} {focus.year}</strong> · {focus.registrationsCount} registered · {focus.confirmedCount} confirmed · {focus.attendeesCount} attended · {rate(focus.attendeesCount, focus.confirmedCount)} conversion</> : "Hover over or select a period to view counts."}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                        {series.map(item => (
                            <button key={item.key} type="button" aria-pressed={!hidden.includes(item.key)} onClick={() => setHidden(current => current.includes(item.key) ? current.filter(key => key !== item.key) : current.length < 2 ? [...current, item.key] : current)} className={`${interactiveRow} inline-flex items-center gap-1.5 px-1.5 py-1 text-xs font-bold ${hidden.includes(item.key) ? "opacity-50 line-through" : ""}`}>
                                <span className="size-3 rounded-sm border border-black/75" style={{ backgroundColor: item.color }} />{item.label}
                            </button>
                        ))}
                    </div>
                    <div className="mt-3 border-t border-black/10 pt-3 text-xs leading-relaxed text-neutral-600">
                        {registrationChange && <p className="mb-1 font-bold text-neutral-900">{registrationChange}</p>}
                        <p>{best && best.registrationsCount > 0 ? `${best.label} ${best.year} led completed months with ${best.registrationsCount} registrations. ` : ""}Registration-to-confirmation is {rate(totals.confirmedCount, totals.registrationsCount)}. Cohort outcomes may change.</p>
                    </div>
                </>
            )}
        </section>
    );
}

const eventStatus = (event: EventPerformanceRow) => {
    if (event.isEnded) return "Completed";
    if (event.lifecycle === "upcoming") return "Upcoming";
    if (event.lifecycle === "ongoing") return "Ongoing";
    if (event.status === "published") return "Scheduled / ongoing";
    return event.status === "draft" ? "Draft" : "Cancelled";
};

const isRankable = (event: EventPerformanceRow): event is EventPerformanceRow & { attendanceRate: number } =>
    event.isEnded && event.confirmedCount > 0 && event.attendanceRate !== null && event.registeredOnlyCount === 0;

const turnout = (event: EventPerformanceRow) => event.isEnded && event.attendanceRate !== null
    ? `${formatPercent(event.attendanceRate)}${event.registeredOnlyCount > 0 ? "*" : ""}`
    : "N/A";

function Performance({ events }: { events: EventPerformanceRow[] }) {
    const [sort, setSort] = useState("recent");
    const [table, setTable] = useState(false);
    const rows = useMemo(() => {
        if (sort === "top" || sort === "low") {
            return events.filter(isRankable).sort((a, b) => sort === "top" ? b.attendanceRate - a.attendanceRate : a.attendanceRate - b.attendanceRate).slice(0, 6);
        }
        if (sort === "volume") return [...events].sort((a, b) => b.attendeesCount - a.attendeesCount).slice(0, 6);
        if (sort === "registrations") return [...events].sort((a, b) => b.registrationsCount - a.registrationsCount).slice(0, 6);
        return events.slice(0, 6);
    }, [events, sort]);
    const max = Math.max(1, ...rows.flatMap(event => [event.confirmedCount, event.attendeesCount]));
    const strongest = rows.filter(isRankable).sort((a, b) => b.attendanceRate - a.attendanceRate)[0];
    const unresolved = rows.filter(event => event.isEnded && event.registeredOnlyCount > 0);
    const pendingCheckIns = unresolved.reduce((total, event) => total + event.registeredOnlyCount, 0);

    return (
        <section className={`${tile} bg-white`} aria-label="Event performance intelligence">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <TileHeading title="Event Performance Intelligence" icon={<BarChart3 />} accent="bg-[#C6F7D5]" detail="Turnout is verified attendance divided by confirmed registrations." />
                <div className="flex w-full flex-wrap items-center gap-2 min-[500px]:w-auto">
                    <div role="group" aria-label="Event performance view" className="flex gap-1.5">
                        <PixelButton size="xs" surface="brutal" color={table ? "white" : "yellow"} aria-pressed={!table} onClick={() => setTable(false)}>Chart</PixelButton>
                        <PixelButton size="xs" surface="brutal" color={table ? "yellow" : "white"} aria-pressed={table} onClick={() => setTable(true)}>Table</PixelButton>
                    </div>
                    <NeoSelect aria-label="Sort event performance" size="sm" className="max-w-[10.75rem]" align="right" portal value={sort} options={performanceFilters} onChange={setSort} />
                </div>
            </div>
            {!rows.length ? (
                <p className="mt-4 rounded-lg bg-[#FAF6EE] px-3 py-5 text-xs text-neutral-600">
                    {sort === "top" || sort === "low" ? "No completed events with reconciled attendance and confirmed registrations." : "No events match this view."}
                </p>
            ) : table ? (
                <div className="mt-4 overflow-x-auto rounded-lg border border-black/10" tabIndex={0} role="region" aria-label="Event performance table">
                    <table className="w-full min-w-[28rem] text-left text-xs">
                        <thead className="bg-[#FAF6EE]"><tr>{["Event", "Registrations", "Confirmed", "Attended", "Turnout", "Status"].map(label => <th scope="col" className="px-2.5 py-2.5" key={label}>{label}</th>)}</tr></thead>
                        <tbody className="divide-y divide-black/10">
                            {rows.map(event => (
                                <tr key={event.eventId} className="hover:bg-[#FAF6EE] focus-within:bg-[#FAF6EE] motion-safe:transition-colors">
                                    <th scope="row" className="px-2.5 py-2.5"><Link className="break-words font-bold hover:underline focus-visible:underline" to={eventRoute(event.eventId)}>{event.title}</Link></th>
                                    <td className="px-2.5 py-2.5 tabular-nums">{event.registrationsCount}</td>
                                    <td className="px-2.5 py-2.5 tabular-nums">{event.confirmedCount}</td>
                                    <td className="px-2.5 py-2.5 tabular-nums">{event.attendeesCount}</td>
                                    <td className="px-2.5 py-2.5 tabular-nums">{turnout(event)}</td>
                                    <td className="px-2.5 py-2.5">{eventStatus(event)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 py-3 text-xs">
                        {[confirmedSeries, attendeeSeries].map(item => <span key={item.label} className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm border border-black/75" style={{ backgroundColor: item.color }} />{item.label}</span>)}
                    </div>
                    <ul className="grid gap-1">
                        {rows.map(event => {
                            const status = eventStatus(event);
                            const pending = event.isEnded ? event.registeredOnlyCount : 0;
                            const detail = `${event.registrationsCount} registered · ${event.confirmedCount} confirmed · ${event.attendeesCount} attended${pending > 0 ? ` · ${pending} unreconciled` : ""}`;
                            return (
                                <li key={event.eventId}>
                                    <Link
                                        to={eventRoute(event.eventId)}
                                        aria-label={`${event.title} · ${status} · ${detail} · Turnout ${turnout(event)}`}
                                        className="group relative block rounded-lg border border-transparent bg-[#FAF9F6] px-3 py-2.5 hover:z-10 hover:border-black/15 hover:bg-[#F4F0E6] focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-black motion-safe:transition-colors"
                                    >
                                        <div className="mb-2 flex items-start justify-between gap-2 text-xs">
                                            <div className="min-w-0">
                                                <strong className="block break-words text-sm leading-tight">{event.title}</strong>
                                                <span className="text-neutral-600">{formatEventDateInTimezone(event.startsAt, event.timezone, false)} · {status}</span>
                                            </div>
                                            <span className="shrink-0 whitespace-nowrap rounded-md border border-black/10 bg-white px-1.5 py-0.5 tabular-nums">
                                                {event.attendeesCount}/{event.confirmedCount} <strong className="ml-1">{turnout(event)}</strong>
                                            </span>
                                        </div>
                                        <div aria-hidden="true" className="grid gap-1">
                                            {([[event.confirmedCount, confirmedSeries.color], [event.attendeesCount, attendeeSeries.color]] as const).map(([count, color]) => (
                                                <div key={color} className="h-1.5 overflow-hidden rounded-full bg-black/[0.06]">
                                                    <div className="h-full rounded-full motion-safe:transition-[width] motion-safe:duration-200" style={{ width: `${count / max * 100}%`, backgroundColor: color }} />
                                                </div>
                                            ))}
                                        </div>
                                        <span aria-hidden="true" className="pointer-events-none invisible absolute bottom-full left-0 mb-1 w-max max-w-full rounded-lg border border-black bg-neutral-950 px-3 py-2 text-xs font-medium leading-relaxed text-white opacity-0 shadow-md group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 motion-safe:transition-opacity">
                                            {detail}
                                        </span>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
            {(strongest || unresolved.length > 0) && (
                <div className="mt-3 space-y-1 rounded-lg border border-black/10 bg-white px-3 py-2 text-xs leading-relaxed">
                    {strongest && <p><strong>Highest reconciled turnout:</strong> {strongest.title} · {formatPercent(strongest.attendanceRate)}</p>}
                    {unresolved.length > 0 && <p><strong>{pendingCheckIns} unreconciled {pendingCheckIns === 1 ? "registration" : "registrations"}</strong> across {unresolved.length} ended {unresolved.length === 1 ? "event" : "events"} in this view.</p>}
                </div>
            )}
            {unresolved.length > 0 && <p className="mt-2 text-xs leading-relaxed text-neutral-600">* Provisional turnout. Rankings require reconciled attendance and confirmed registrations.</p>}
        </section>
    );
}

export function ClubDashboardIntelligence({ clubId, secondary, onSchedule }: {
    clubId: string;
    secondary: { label: string; value: number | undefined; action: () => void }[];
    onSchedule: () => void;
}) {
    const { currentData: data, isFetching, isError, refetch } = useClubDashboardQuery(clubId);
    if (!data) {
        return <section className={`${surface} bg-white`} aria-busy={isFetching}>
            {isError ? <div role="alert">Club analytics unavailable. <button className="font-bold underline" onClick={() => void refetch()}>Retry</button></div> : <div className="h-40 rounded-xl bg-[#FAF6EE] motion-safe:animate-pulse" aria-label="Loading club overview" />}
        </section>;
    }
    const { kpis, trends, attentionRequired, upcomingEvents, recentActivity, eventPerformance } = data;
    const invites = secondary.find(metric => metric.label === "Pending invitations");
    const hasPendingInvites = invites && (invites.value ?? 0) > 0;
    const nextEvent = upcomingEvents[0];
    const metrics = [
        { label: "Total events", value: kpis.totalEvents, icon: Calendar, accent: "border-l-[#FF7676]", detail: `${kpis.completedEvents} completed · ${kpis.draftEvents} drafts` },
        { label: "Registrations", value: kpis.totalRegistrations, icon: Users, accent: "border-l-[#38BDF8]", detail: `${kpis.confirmedParticipants} confirmed` },
        { label: "Verified attendees", value: kpis.totalActualAttendees, icon: UserCheck, accent: "border-l-[#56D994]", detail: "Recorded check-ins" },
        { label: "Attendance rate", value: formatPercent(kpis.averageAttendanceRate), icon: TrendingUp, accent: "border-l-[#F6C844]", detail: "Ended events · provisional if unreconciled" },
    ];

    return (
        <section className={`${surface} bg-white`} aria-labelledby="club-overview-heading">
            <div>
                <h2 id="club-overview-heading" className="text-lg font-black">Club Overview</h2>
                {isError && <p role="status" className="text-xs text-amber-800">Showing last available analytics. <button className="underline" onClick={() => void refetch()}>Retry</button></p>}
                <div className="grid grid-cols-2 gap-x-3 gap-y-4 py-4 sm:gap-x-4 lg:grid-cols-4">
                    {metrics.map(metric => (
                        <div key={metric.label} className={`min-w-0 border-l-[3px] pl-2.5 sm:pl-3 ${metric.accent}`}>
                            <metric.icon className="mb-1 size-5" aria-hidden="true" />
                            <p className="text-xs font-bold text-neutral-700">{metric.label}</p>
                            <p className="break-words text-2xl font-black tabular-nums sm:text-3xl">{metric.value.toLocaleString()}</p>
                            <p className="text-xs leading-relaxed text-neutral-600">{metric.detail}</p>
                        </div>
                    ))}
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-black/15 pt-3 sm:grid-cols-3 xl:grid-cols-5">
                    {[{ label: "Upcoming events", value: kpis.upcomingEvents, action: onSchedule }, ...secondary].map(metric => (
                        <button key={metric.label} type="button" onClick={metric.action} className={`${interactiveRow} p-2 text-left`}>
                            <span className="block text-xs text-neutral-600">{metric.label}</span>
                            <strong className="text-lg tabular-nums">{metric.value ?? "—"}</strong>
                        </button>
                    ))}
                </div>
            </div>
            <section className="mt-4 border-t border-black/15 pt-4 sm:mt-5 sm:pt-5" aria-labelledby="club-intelligence-heading">
                <h3 id="club-intelligence-heading" className="mb-3 text-lg font-black sm:mb-4">Club Intelligence</h3>
                <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:gap-4">
                    <Participation trends={trends} recentCohorts={data.recentCohorts} registrationsChangePct={kpis.comparisons?.registrationsChangePct} />
                    <section className={`${tile} flex flex-col bg-gradient-to-b from-amber-50 to-white`} aria-label="Needs your attention">
                        <TileHeading title="Needs Your Attention" icon={<AlertTriangle />} accent="bg-[#FFE78A]" />
                        <div className="mt-3 grid gap-1">
                            {attentionRequired.slice(0, 4).map(item => (
                                <Link key={item.id} to={item.actionRoute} className={`${interactiveRow} block border border-transparent px-2.5 py-2 hover:border-black/10`}>
                                    <div className="flex items-start justify-between gap-2 text-xs">
                                        <strong className="min-w-0 break-words">{item.eventTitle}</strong>
                                        <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                                    </div>
                                    <p className="mt-1 text-xs leading-relaxed text-neutral-600">{item.message}</p>
                                    <span className="text-xs font-bold">{item.metricLabel} · Review</span>
                                </Link>
                            ))}
                            {hasPendingInvites && (
                                <button type="button" onClick={invites.action} className={`${interactiveRow} w-full border border-transparent px-2.5 py-2 text-left text-xs hover:border-black/10`}>
                                    <strong>{invites.value} pending {invites.value === 1 ? "invitation" : "invitations"}</strong>
                                    <span className="mt-1 block text-neutral-600">Review outstanding club invitations</span>
                                </button>
                            )}
                            {attentionRequired.length === 0 && !hasPendingInvites && <p className="flex items-center gap-2 px-2.5 py-3 text-xs"><CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />No urgent actions recorded.</p>}
                        </div>
                        <div className="mt-auto pt-3">
                            <div className="rounded-lg border border-black/10 bg-white p-2.5 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <strong>Next upcoming event</strong>
                                    <button type="button" className="font-bold underline underline-offset-2" onClick={onSchedule}>Schedule</button>
                                </div>
                                {nextEvent ? (
                                    <Link className="mt-2 block break-words hover:underline" to={eventRoute(nextEvent.eventId)}>
                                        <strong>{nextEvent.title}</strong>
                                        <p>{formatEventDateInTimezone(nextEvent.startsAt, nextEvent.timezone, true)}</p>
                                    </Link>
                                ) : <p className="mt-2 text-neutral-600">No upcoming published events.</p>}
                            </div>
                        </div>
                    </section>
                    <Performance events={eventPerformance} />
                    <section className={`${tile} bg-gradient-to-b from-violet-50 to-white`} aria-label="Recent club activity">
                        <TileHeading title="Recent Club Activity" icon={<Activity />} accent="bg-[#E8DDFF]" />
                        {recentActivity.length > 0 ? (
                            <ol className="mt-3 divide-y divide-black/10">
                                {recentActivity.slice(0, 5).map(item => (
                                    <li key={item.id}>
                                        <Link to={eventRoute(item.eventId)} className={`${interactiveRow} flex items-start gap-2.5 px-2 py-3`}>
                                            <span aria-hidden="true" className="mt-1 size-2.5 shrink-0 rounded-full border border-violet-900/35 bg-[#C4B5FD]" />
                                            <div className="min-w-0 text-xs leading-relaxed">
                                                <p className="break-words font-bold">{item.description}</p>
                                                <time className="text-neutral-600" dateTime={item.occurredAt}>{formatEventDateInTimezone(item.occurredAt, "Asia/Kolkata", true)}</time>
                                            </div>
                                        </Link>
                                    </li>
                                ))}
                            </ol>
                        ) : <p className="px-2 py-4 text-xs text-neutral-600">No recent activity recorded.</p>}
                    </section>
                </div>
            </section>
        </section>
    );
}
