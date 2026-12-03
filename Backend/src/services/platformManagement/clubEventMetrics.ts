import type { PoolClient } from 'pg';
import type { Chart, Filters } from './types.js';

export const verifiedMembership = "status = 'active'";

export function reportingRange(filters: Filters): [string, string, string] {
    const to = new Date(filters.to ?? new Date());
    const from = new Date(filters.from ?? to.valueOf() - 30 * 86_400_000);
    const previous = new Date(2 * from.valueOf() - to.valueOf());
    return [from.toISOString(), to.toISOString(), previous.toISOString()];
}

export async function timeSeries(
    db: PoolClient,
    range: [string, string, string],
    source: string,
    title: string,
    names: string[],
    timezone: NonNullable<Filters['timezone']>,
    type: 'line' | 'area' | 'bar' = 'line',
): Promise<Chart> {
    // Each repository-owned source projects an occurrence timestamp and one series index.
    const result = await db.query<{ label: string; series: number; count: number }>(`
        WITH chart_window AS (
            SELECT $1::timestamptz AT TIME ZONE $4 AS starts,
                   ($2::timestamptz - interval '1 microsecond') AT TIME ZONE $4 AS ends,
                   CASE WHEN $2::timestamptz - $1::timestamptz <= interval '48 hours'
                        THEN 'hour' ELSE 'day' END AS granularity
        ), buckets AS (
            SELECT bucket, granularity
            FROM chart_window,
                 LATERAL generate_series(date_trunc(granularity, starts), date_trunc(granularity, ends),
                     CASE WHEN granularity = 'hour' THEN interval '1 hour' ELSE interval '1 day' END) bucket
        ), observations AS (${source}), counts AS (
            SELECT date_trunc(granularity, occurred AT TIME ZONE $4) AS bucket, series, count(*)::int AS count
            FROM observations CROSS JOIN chart_window
            WHERE occurred >= $1 AND occurred < $2
            GROUP BY 1, 2
        ), series_indices AS (
            SELECT generate_series(0, $3::int - 1) AS series
        )
        SELECT to_char(buckets.bucket, CASE WHEN granularity = 'hour'
                       THEN 'YYYY-MM-DD HH24:MI' ELSE 'YYYY-MM-DD' END) AS label,
               series_indices.series, coalesce(counts.count, 0) AS count
        FROM buckets CROSS JOIN series_indices
        LEFT JOIN counts ON counts.bucket = buckets.bucket AND counts.series = series_indices.series
        ORDER BY buckets.bucket, series_indices.series
    `, [range[0], range[1], names.length, timezone]);

    return {
        title,
        type,
        labels: result.rows.filter(row => row.series === 0).map(row => row.label),
        series: names.map((name, index) => ({
            name,
            values: result.rows.filter(row => row.series === index).map(row => row.count),
        })),
    };
}

export function distribution(
    title: string,
    type: Chart['type'],
    name: string,
    rows: { label: string; count: number }[],
): Chart {
    return { title, type, labels: rows.map(row => row.label), series: [{ name, values: rows.map(row => row.count) }] };
}
