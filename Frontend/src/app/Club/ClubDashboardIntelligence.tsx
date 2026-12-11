import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Calendar, Users, UserCheck, TrendingUp, AlertTriangle, ArrowRight, Activity, CheckCircle2 } from "lucide-react";
import { useClubDashboardQuery } from "../../store/personalDataApi";
import { formatEventDateInTimezone, formatPercent } from "./EventTracking/analyticsFormatters";
import { PixelButton } from "../../components/buttons/PixelButton/PixelButton";
import type { EventPerformanceRow, MonthlyTrendPoint } from "../../api/clubAnalyticsApi";

const surface = "min-w-0 rounded-2xl bg-white border-2 border-black shadow-[4px_4px_0px_#000] p-3 sm:p-5";
const series = [
    { key: "registrationsCount", label: "Registrations", color: "#38BDF8" },
    { key: "confirmedCount", label: "Confirmed", color: "#FFE566" },
    { key: "attendeesCount", label: "Verified attendees", color: "#86EFAC" },
] as const;
type SeriesKey = typeof series[number]["key"];
const rate = (a: number, b: number) => b > 0 ? formatPercent(a / b * 100) : "N/A";
const eventRoute = (id: string) => `/club/analytics?eventId=${encodeURIComponent(id)}`;

function Participation({ trends, recentCohorts }: { trends: MonthlyTrendPoint[]; recentCohorts?: Omit<MonthlyTrendPoint, "eventsCount">[] }) {
    const [months, setMonths] = useState(6);
    const [hidden, setHidden] = useState<SeriesKey[]>([]);
    const [selected, setSelected] = useState<string | null>(null);
    const points = useMemo(() => months === 0 ? recentCohorts ?? [] : trends.slice(-months), [months, recentCohorts, trends]);
    const totals = points.reduce((acc, p) => ({ registrationsCount: acc.registrationsCount + p.registrationsCount, confirmedCount: acc.confirmedCount + p.confirmedCount, attendeesCount: acc.attendeesCount + p.attendeesCount }), { registrationsCount: 0, confirmedCount: 0, attendeesCount: 0 });
    const maximum = Math.max(1, ...points.flatMap(p => series.filter(s => !hidden.includes(s.key)).map(s => p[s.key])));
    const step = Math.max(1, Math.ceil(maximum / 4));
    const ceiling = step * 4;
    const focus = points.find(p => p.monthKey === selected);
    const best = (months === 0 ? [] : trends.slice(-months).slice(0, -1)).reduce<MonthlyTrendPoint | undefined>((a,b) => !a || b.registrationsCount > a.registrationsCount ? b : a, undefined);
    // Compare equal-duration, fully elapsed seven-day buckets only. The latest partial bucket is excluded.
    const comparison = months === 0 && points.length === 5 ? (() => {
        const previous = points[0].registrationsCount + points[1].registrationsCount;
        const current = points[2].registrationsCount + points[3].registrationsCount;
        const delta = current - previous;
        return previous > 0
            ? `Registrations ${delta >= 0 ? "increased" : "decreased"} by ${formatPercent(Math.abs(delta / previous * 100))} across the latest two complete weeks vs the preceding two.`
            : `${current} registrations in the latest two complete weeks vs 0 in the preceding two.`;
    })() : null;
    return <section className={surface} aria-label="Participation and growth intelligence">
        <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="font-black text-lg">Participation &amp; Growth Intelligence</h2><p className="text-xs text-neutral-600">Registration cohorts · current outcomes by registration date (UTC)</p></div>
            <select aria-label="Participation period" value={months} onChange={e => {setMonths(Number(e.target.value)); setSelected(null);}} className="rounded-xl border-2 border-black bg-[#FAF6EE] p-2 text-xs font-bold">
                {recentCohorts?.length ? <option value={0}>Last 30 days</option> : null}
                {[3,6,12].filter(n => n <= trends.length).map(n => <option key={n} value={n}>Last {n} months</option>)}
            </select>
        </div>
        {!points.length ? <p className="py-8 text-sm text-neutral-500">Historical analytics unavailable.</p> : <>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-4 border-b border-black/15">
            {series.map(s => <div key={s.key}><p className="text-xs text-neutral-600">{s.label}</p><p className="text-xl font-black tabular-nums">{totals[s.key].toLocaleString()}</p></div>)}
            <div><p className="text-xs text-neutral-600">Conversion to date</p><p className="text-xl font-black tabular-nums">{rate(totals.attendeesCount, totals.confirmedCount)}</p></div>
        </div>
        <div className="flex gap-2 pt-5">
            <div className="h-48 flex flex-col justify-between text-[10px] text-neutral-500 tabular-nums text-right">{[4,3,2,1,0].map(n => <span key={n}>{(step*n).toLocaleString()}</span>)}</div>
            <div className="relative flex-1 min-w-0">
                <div className="absolute inset-x-0 top-0 h-48 flex flex-col justify-between pointer-events-none">{[4,3,2,1,0].map(n => <div key={n} className={n ? "border-t border-dashed border-black/15" : "border-t-2 border-black"} />)}</div>
                <div className="relative grid gap-0.5 sm:gap-2" style={{gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))`}}>
                    {points.map((p,i) => <button key={p.monthKey} type="button" onFocus={() => setSelected(p.monthKey)} onMouseEnter={() => setSelected(p.monthKey)} onClick={() => setSelected(p.monthKey)} aria-label={`${p.label} ${p.year}: ${p.registrationsCount} registrations, ${p.confirmedCount} confirmed, ${p.attendeesCount} verified attendees`} className="min-w-0 focus-visible:outline-2 focus-visible:outline-black rounded-sm">
                        <span className="flex h-48 items-end justify-center gap-px sm:gap-1">{series.filter(s => !hidden.includes(s.key)).map(s => <span key={s.key} className="flex-1 max-w-7 rounded-t-sm motion-safe:transition-all motion-safe:duration-300" style={{height: `${p[s.key]/ceiling*100}%`, backgroundColor:s.color, border:p[s.key] > 0 ? "1px solid black" : "none"}} />)}</span>
                        <span className={`block text-[10px] font-bold mt-2 ${points.length > 6 && i%2 ? "invisible lg:visible" : ""}`}>{p.label}</span>
                    </button>)}
                </div>
            </div>
        </div>
        <div aria-live="polite" className="mt-3 min-h-10 rounded-lg bg-[#FAF6EE] px-2 py-2 text-xs font-medium">{focus ? <><strong>{focus.label} {focus.year}:</strong> {focus.registrationsCount} registered · {focus.confirmedCount} confirmed · {focus.attendeesCount} attended · {rate(focus.attendeesCount,focus.confirmedCount)} conversion</> : "Select or hover a month to inspect exact counts."}</div>
        <div className="flex flex-wrap gap-2 mt-3">{series.map(s => <button key={s.key} type="button" aria-pressed={!hidden.includes(s.key)} onClick={() => setHidden(v => v.includes(s.key) ? v.filter(k => k !== s.key) : v.length < 2 ? [...v,s.key] : v)} className={`inline-flex items-center gap-1.5 text-xs font-bold rounded-md px-1 py-1 ${hidden.includes(s.key) ? "opacity-40 line-through" : ""}`}><span className="w-3 h-3 border border-black rounded-sm" style={{background:s.color}}/>{s.label}</button>)}</div>
        <p className="mt-3 border-t border-black/10 pt-3 text-xs text-neutral-600">{best && best.registrationsCount > 0 ? `${best.label} ${best.year} led completed months with ${best.registrationsCount} registrations. ` : ""}{months === 0 ? "Final bucket is partial; " : "Current month is partial; "}cohort attendance may still change. Registration-to-confirmation: {rate(totals.confirmedCount, totals.registrationsCount)}.</p>{comparison && <p className="text-xs font-bold text-neutral-700 mt-2">{comparison}</p>}
        </>}
    </section>;
}

function Performance({ events }: { events: EventPerformanceRow[] }) {
    const [sort, setSort] = useState("recent");
    const [table, setTable] = useState(false);
    const rows = useMemo(() => {
        const list = [...events];
        if (sort === "top" || sort === "low") return list.filter(e => e.isEnded && e.attendanceRate !== null && e.registeredOnlyCount === 0).sort((a,b) => sort === "top" ? b.attendanceRate!-a.attendanceRate! : a.attendanceRate!-b.attendanceRate!).slice(0,6);
        if (sort === "volume") list.sort((a,b) => b.attendeesCount-a.attendeesCount);
        if (sort === "registrations") list.sort((a,b) => b.registrationsCount-a.registrationsCount);
        return list.slice(0,6);
    }, [events,sort]);
    const max = Math.max(1,...rows.flatMap(e => [e.confirmedCount,e.attendeesCount]));
    const status = (e: EventPerformanceRow) => e.isEnded ? "Completed" : e.lifecycle === "upcoming" ? "Upcoming" : e.lifecycle === "ongoing" ? "Ongoing" : e.status === "published" ? "Scheduled / ongoing" : e.status;
    const description = (e: EventPerformanceRow) => `${e.title} · ${status(e)} · ${e.registrationsCount} registrations · ${e.confirmedCount} confirmed · ${e.attendeesCount} attended · ${e.isEnded ? e.registeredOnlyCount : 0} unreconciled`;
    const strongest = rows.filter(e => e.isEnded && e.attendanceRate !== null && e.registeredOnlyCount === 0).sort((a,b) => b.attendanceRate!-a.attendanceRate!)[0];
    const unresolved = rows.filter(e => e.isEnded && e.registeredOnlyCount > 0);
    const conversion = (e: EventPerformanceRow) => e.isEnded && e.attendanceRate !== null ? `${formatPercent(e.attendanceRate)}${e.registeredOnlyCount > 0 ? "*" : ""}` : "N/A";
    return <section className={surface}>
        <div className="flex flex-wrap justify-between items-start gap-3"><div><h2 className="text-lg font-black">Event Performance Intelligence</h2><p className="text-xs text-neutral-600">Turnout = verified attendance / confirmed registrations.</p></div><div className="flex flex-wrap gap-2 items-center"><PixelButton size="xs" surface="brutal" color={table ? "white" : "yellow"} aria-pressed={!table} onClick={() => setTable(false)}>Chart</PixelButton><PixelButton size="xs" surface="brutal" color={table ? "yellow" : "white"} aria-pressed={table} onClick={() => setTable(true)}>Table</PixelButton><select className="rounded-lg border-2 border-black bg-[#FAF6EE] p-1.5 text-xs font-bold" value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort event performance"><option value="recent">Recent</option><option value="top">Top turnout</option><option value="low">Low turnout</option><option value="volume">Verified attendance</option><option value="registrations">Registration volume</option></select></div></div>
        {!rows.length ? <p className="py-8 text-xs text-neutral-500">No events match this view.</p> : table ? <div className="overflow-x-auto mt-4"><table className="w-full text-xs text-left"><thead className="bg-[#FAF6EE]"><tr>{["Event","Regs","Confirmed","Attended","Rate","Status"].map(h => <th className="p-2" key={h}>{h}</th>)}</tr></thead><tbody className="divide-y divide-black/10">{rows.map(e => <tr key={e.eventId}><td className="p-2"><Link className="font-bold hover:underline" to={eventRoute(e.eventId)} title={description(e)}>{e.title}</Link></td>{[e.registrationsCount,e.confirmedCount,e.attendeesCount,conversion(e),status(e)].map((v,i) => <td key={i} className="p-2 tabular-nums">{v}</td>)}</tr>)}</tbody></table></div> : <><div className="flex gap-4 text-xs py-3"><span className="inline-flex items-center gap-1"><span className="w-3 h-3 bg-[#38BDF8] border border-black rounded-sm"/>Confirmed</span><span className="inline-flex items-center gap-1"><span className="w-3 h-3 bg-[#86EFAC] border border-black rounded-sm"/>Verified attendees</span></div><div className="divide-y divide-black/10">{rows.map(e => <Link to={eventRoute(e.eventId)} key={e.eventId} title={description(e)} aria-label={description(e)} className="block py-3 hover:bg-[#FAF6EE] focus-visible:outline-2 focus-visible:outline-black"><div className="flex justify-between items-center gap-2 text-xs mb-2"><div className="min-w-0"><strong className="block truncate text-sm">{e.title}</strong><span className="text-neutral-500">{formatEventDateInTimezone(e.startsAt,e.timezone,false)} · {status(e)}</span></div><span className="shrink-0 tabular-nums">{e.attendeesCount}/{e.confirmedCount} <strong className="ml-1">{conversion(e)}</strong></span></div>{[[e.confirmedCount,"#38BDF8"],[e.attendeesCount,"#86EFAC"]].map(([n,c],i) => <div key={i} className="h-2.5 mb-1 rounded-full bg-[#FAF6EE] overflow-hidden"><div className="h-full rounded-full motion-safe:transition-all" style={{width:`${Number(n)/max*100}%`,background:String(c),border:Number(n)>0?"1px solid black":"none"}}/></div>)}</Link>)}</div></>}
        <div className="mt-3 pt-3 border-t border-black/10 text-xs space-y-1">{strongest && <p><strong>Highest reconciled conversion in view:</strong> {strongest.title} · {formatPercent(strongest.attendanceRate)}</p>}{unresolved.length > 0 && <p><strong>{unresolved.length} ended event{unresolved.length === 1 ? "" : "s"}</strong> in this view need attendance reconciliation.</p>}</div><p className="text-xs text-neutral-600 mt-3">* Provisional: attendance reconciliation pending. Turnout rankings exclude unreconciled and zero-confirmation events.</p>
    </section>;
}

export function ClubDashboardIntelligence({clubId,secondary,onSchedule}: {clubId:string; secondary:{label:string;value:number|undefined;action:()=>void}[];onSchedule:()=>void}) {
    const {currentData:data,isFetching,isError,refetch}=useClubDashboardQuery(clubId);
    if (!data) return <section className={surface} aria-busy={isFetching}>{isError ? <div role="alert">Club analytics unavailable. <button className="underline font-bold" onClick={()=>void refetch()}>Retry</button></div> : <div className="h-40 bg-[#FAF6EE] rounded-xl motion-safe:animate-pulse" aria-label="Loading club overview"/>}</section>;
    const {kpis,trends,attentionRequired,upcomingEvents,recentActivity,eventPerformance}=data;
    const invites = secondary.find(m => m.label === "Pending invitations");
    const metrics = [{label:"Total events",value:kpis.totalEvents,icon:Calendar,detail:`${kpis.completedEvents} completed · ${kpis.draftEvents} drafts`},{label:"Registrations",value:kpis.totalRegistrations,icon:Users,detail:`${kpis.confirmedParticipants} confirmed`},{label:"Verified attendees",value:kpis.totalActualAttendees,icon:UserCheck,detail:"Recorded check-ins"},{label:"Attendance rate",value:formatPercent(kpis.averageAttendanceRate),icon:TrendingUp,detail:"Ended events · provisional if unreconciled"}];
    return <div className="space-y-5 min-w-0">
        <section className={surface}><h2 className="text-lg font-black">Club Overview</h2>{isError && <p role="status" className="text-xs text-amber-800">Showing last available analytics. <button className="underline" onClick={()=>void refetch()}>Retry</button></p>}<div className="grid grid-cols-2 lg:grid-cols-4 gap-3 py-4">{metrics.map(m=><div key={m.label} className="min-w-0 border-l-2 border-black/10 pl-3"><m.icon className="w-5 h-5 mb-1"/><p className="text-xs font-bold text-neutral-600">{m.label}</p><p className="text-2xl sm:text-3xl font-black tabular-nums break-words">{m.value.toLocaleString()}</p><p className="text-xs text-neutral-500">{m.detail}</p></div>)}</div><div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2 border-t border-black/15 pt-3">{[{label:"Upcoming events",value:kpis.upcomingEvents,action:onSchedule},...secondary].map(m=><button key={m.label} onClick={m.action} className="text-left rounded-lg p-2 hover:bg-[#FAF6EE] focus-visible:outline-2 focus-visible:outline-black"><span className="block text-xs text-neutral-600">{m.label}</span><strong className="text-lg tabular-nums">{m.value ?? "—"}</strong></button>)}</div></section>
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-5 items-start"><Participation trends={trends} recentCohorts={data.recentCohorts}/><section className={surface}><h2 className="text-lg font-black flex gap-2 items-center"><AlertTriangle className="w-5 h-5 shrink-0"/>Needs Your Attention</h2><div className="divide-y divide-black/10">{attentionRequired.slice(0,4).map(item=><Link key={item.id} to={item.actionRoute} className="block py-3 hover:bg-[#FAF6EE]"><div className="flex justify-between gap-2 items-center text-xs"><strong className="break-words min-w-0">{item.eventTitle}</strong><ArrowRight className="w-4 h-4 shrink-0"/></div><p className="text-xs text-neutral-600 mt-1">{item.message}</p><span className="text-xs font-bold">{item.metricLabel} · Review</span></Link>)}{invites && (invites.value ?? 0) > 0 && <button onClick={invites.action} className="block w-full text-left py-3 hover:bg-[#FAF6EE]"><strong className="text-xs">{invites.value} pending invitations</strong><p className="text-xs text-neutral-600">Review outstanding club invitations</p></button>}{attentionRequired.length===0&&!(invites && (invites.value ?? 0) > 0)&&<p className="py-4 text-xs flex gap-2 items-center"><CheckCircle2 className="w-4 h-4 text-emerald-700"/>No urgent actions recorded.</p>}</div><div className="border-t border-black/10 pt-3 text-xs"><div className="flex justify-between gap-2"><strong>Next upcoming event</strong><button className="underline font-bold" onClick={onSchedule}>Schedule</button></div>{upcomingEvents[0]?<Link className="block mt-2" to={eventRoute(upcomingEvents[0].eventId)}><strong>{upcomingEvents[0].title}</strong><p>{formatEventDateInTimezone(upcomingEvents[0].startsAt,upcomingEvents[0].timezone,true)}</p></Link>:<p className="mt-2 text-neutral-500">No upcoming published events.</p>}</div></section></div>
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-5 items-start"><Performance events={eventPerformance}/><section className={surface}><h2 className="font-black text-lg flex gap-2 items-center"><Activity className="w-5 h-5"/>Recent Club Activity</h2><ul className="divide-y divide-black/10">{recentActivity.slice(0,5).map(a=><li key={a.id}><Link to={eventRoute(a.eventId)} className="flex gap-2 py-3 hover:bg-[#FAF6EE]"><span className="mt-1 w-2.5 h-2.5 border border-black rounded-full bg-[#38BDF8] shrink-0"/><div className="min-w-0"><p className="text-xs font-bold break-words">{a.description}</p><p className="text-xs text-neutral-500">{formatEventDateInTimezone(a.occurredAt,"Asia/Kolkata",true)}</p></div></Link></li>)}</ul>{!recentActivity.length&&<p className="text-xs text-neutral-500 py-4">No recent activity recorded.</p>}</section></div>
    </div>;
}
