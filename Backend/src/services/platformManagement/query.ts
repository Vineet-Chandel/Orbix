import type { PoolClient } from 'pg';
import { escapeCsvCell } from '../adminAnalytics/analyticsQueryUtils.js';
import { ManagementError, type DirectoryRow, type Domain, type Filters } from './types.js';

const sorts = {
    created: 'created',
    title: 'lower(title)',
    status: 'status',
    rank: "(fields->>'Global rank')::integer",
} as const;

function readText(value: unknown, max: number): string {
    if (value === undefined) return '';
    if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f]/.test(value)) {
        throw new ManagementError(400, 'Invalid directory filter.');
    }
    return value.trim();
}

function readDate(value: unknown, inclusive: boolean): string | null {
    const input = readText(value, 32);
    if (!input) return null;
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(input);
    const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(input);
    const ts = new Date(input);
    if ((!dateOnly && !isoTime) || !Number.isFinite(ts.valueOf()) || ts.toISOString().slice(0, 10) !== input.slice(0, 10)) {
        throw new ManagementError(400, 'Enter a valid reporting date.');
    }
    if (dateOnly && inclusive) ts.setUTCDate(ts.getUTCDate() + 1);
    return ts.toISOString();
}

export function parseManagementFilters(query: Record<string, unknown>): Filters {
    const from = readDate(query.from, false);
    const to = readDate(query.to, true);
    const search = readText(query.search, 120);
    const status = readText(query.status, 64);
    const group = readText(query.group, 120);
    const view = readText(query.view, 40);
    const sort = readText(query.sort, 12) || 'created';
    const direction = readText(query.direction, 4) || 'desc';
    const page = Number(readText(query.page, 4) || '1');
    const limit = Number(readText(query.limit, 3) || '25');
    if ((from && to && from >= to) || (direction !== 'asc' && direction !== 'desc') ||
        (sort !== 'created' && sort !== 'title' && sort !== 'status' && sort !== 'rank') ||
        !Number.isInteger(page) || page < 1 || page > 1000 || ![25, 50, 100].includes(limit)) {
        throw new ManagementError(400, 'Invalid directory sort, page or date range.');
    }
    return { from, to, search, status, group, view: view === 'all' ? '' : view, sort, direction, page, limit };
}

export async function readDirectory(db: PoolClient, domain: Domain, filters: Filters, exporting = false) {
    const { search, status, group, view, from, to, sort, direction, page, limit } = filters;
    const sql = view && domain.views && Object.hasOwn(domain.views, view) ? domain.views[view] : view ? null : domain.directory;
    if (sort === 'rank' && !domain.rankSort) throw new ManagementError(400, 'Ranking sort is unavailable.');
    if (!sql) throw new ManagementError(404, 'This directory view is unavailable.');
    const cap = exporting ? 500 : limit;
    const searchPattern = search.replace(/[\\%_]/g, '\\$&');
    const result = await db.query<DirectoryRow>(`
        SELECT id, title, status, "group", created::text AS created, fields
        FROM (${sql}) directory
        WHERE ($1 = '' OR id = $1 OR title ILIKE '%' || $2 || '%' OR "group" ILIKE '%' || $2 || '%'
              OR fields->>'Username' ILIKE '%' || $2 || '%'
              OR fields->>'Institution' ILIKE '%' || $2 || '%'
              OR fields->>'Creator' ILIKE '%' || $2 || '%'
              OR fields->>'Subject' ILIKE '%' || $2 || '%')
          AND ($3 = '' OR status ILIKE $3)
          AND ($4 = '' OR lower("group") = lower($4))
          AND ($5::timestamptz IS NULL OR created >= $5)
          AND ($6::timestamptz IS NULL OR created < $6)
        ORDER BY ${sorts[sort]} ${direction === 'asc' ? 'ASC' : 'DESC'} NULLS LAST, id ASC
        LIMIT $7 OFFSET $8
    `, [search, searchPattern, status.replace(/[\\%_]/g, '\\$&'), group, from, to, cap + 1, exporting ? 0 : (page - 1) * limit]);
    return { rows: result.rows.slice(0, cap), hasMore: result.rows.length > cap, asOf: new Date().toISOString() };
}

export function buildDirectoryCsv(rows: DirectoryRow[]): string {
    return ['Identifier,Record,Status,Group,Recorded at',
        ...rows.map(({ id, title, status, group, created }) => [id, title, status, group, created].map((value) => {
            const clean = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ') : value;
            return escapeCsvCell(typeof clean === 'string' && /^\s+[=+\-@]/.test(clean) ? `'${clean}` : clean);
        }).join(',')),
    ].join('\r\n');
}
