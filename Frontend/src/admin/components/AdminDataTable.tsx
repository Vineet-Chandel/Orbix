import { useId, useMemo, useState } from "react";
import { ArrowDownUp } from "lucide-react";
import type { AnalyticsTableSpec } from "../adminPhase2Api";

export function AdminDataTable({
    table,
    dark,
}: {
    table: AnalyticsTableSpec;
    dark: boolean;
}) {
    const captionId = useId();
    const [sortKey, setSortKey] = useState<string | null>(null);
    const [sortAsc, setSortAsc] = useState<boolean>(false);

    const sortedRows = useMemo(() => {
        if (!sortKey) return table.rows;
        return [...table.rows].sort((a, b) => {
            const av = a[sortKey];
            const bv = b[sortKey];
            if (av === null || av === undefined) return 1;
            if (bv === null || bv === undefined) return -1;
            if (typeof av === "number" && typeof bv === "number") {
                return sortAsc ? av - bv : bv - av;
            }
            return sortAsc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
        });
    }, [table.rows, sortKey, sortAsc]);

    const toggleSort = (key: string) => {
        if (sortKey === key) {
            setSortAsc((prev) => !prev);
        } else {
            setSortKey(key);
            setSortAsc(false);
        }
    };

    const border = dark ? "border-zinc-800/90" : "border-zinc-200";
    const card = dark ? "bg-[#111114] text-zinc-100" : "bg-white text-zinc-900 shadow-sm";
    const thBg = dark ? "bg-[#16161B] text-zinc-300 border-b border-zinc-800" : "bg-zinc-50 text-zinc-700 border-b border-zinc-200";
    const rowCls = dark ? "border-b border-zinc-800/60 hover:bg-zinc-900/60" : "border-b border-zinc-100 hover:bg-zinc-50";

    return (
        <section className={`rounded-xl border ${border} ${card} overflow-hidden`}>
            <header className={`flex items-center justify-between px-4 py-3 border-b ${border}`}>
                <h3 id={captionId} className="text-sm font-semibold tracking-tight">
                    {table.title}
                </h3>
                <span className={`text-xs ${dark ? "text-zinc-400" : "text-zinc-500"}`}>
                    {table.rows.length} row(s)
                </span>
            </header>

            {table.rows.length === 0 ? (
                <p className={`px-4 py-8 text-center text-xs ${dark ? "text-zinc-400" : "text-zinc-500"}`}>
                    {table.emptyMessage || "No records recorded for the selected window."}
                </p>
            ) : (
                <div tabIndex={0} role="region" aria-labelledby={captionId} className="orbix-admin-table-region">
                    <table className="orbix-admin-table text-xs">
                        <thead>
                            <tr>
                                {table.columns.map((col) => {
                                    const active = sortKey === col.key;
                                    return (
                                        <th
                                            key={col.key}
                                            scope="col"
                                            aria-sort={active ? (sortAsc ? "ascending" : "descending") : "none"}
                                            className={`px-4 py-2.5 font-semibold whitespace-nowrap ${thBg} ${col.align === "right" ? "text-right" : "text-left"}`}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => toggleSort(col.key)}
                                                className={`inline-flex items-center gap-1 hover:opacity-80 ${col.align === "right" ? "flex-row-reverse" : ""}`}
                                            >
                                                <span>{col.label}</span>
                                                <ArrowDownUp className="h-3 w-3 opacity-50" aria-hidden="true" />
                                            </button>
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody>
                            {sortedRows.map((row, idx) => (
                                <tr key={idx} className={rowCls}>
                                    {table.columns.map((col) => {
                                        const val = row[col.key];
                                        const formatted = val === null || val === undefined
                                            ? "—"
                                            : typeof val === "number"
                                                ? val.toLocaleString("en-IN")
                                                : String(val);
                                        return (
                                            <td
                                                key={col.key}
                                                data-label={col.label}
                                                className={`px-4 py-2.5 whitespace-nowrap tabular-nums ${col.align === "right" ? "text-right" : "text-left"}`}
                                            >
                                                {formatted}
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}
