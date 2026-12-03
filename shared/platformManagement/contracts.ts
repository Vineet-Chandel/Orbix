export type Cell = string | number | boolean | null;
export interface DirectoryRow {
    id: string;
    title: string;
    status: string;
    group: string;
    created: string | null;
    fields: Record<string, Cell>;
}
export interface Chart {
    title: string;
    type: 'line'|'bar'|'pie'|'scatter'|'radar'|'funnel'|'heatmap'|'boxplot'|'treemap'|'area'|'waterfall'|'histogram'|'stacked_bar'|'horizontal_bar';
    labels: string[];
    rowLabels?: string[];
    radarMaxima?: number[];
    series: { name: string; values: number[] | number[][] }[];
}
export interface Summary {
    kpis: { label: string; value: Cell; previous?: Cell }[];
    charts: Chart[];
    unavailable?: string[];
}
export interface Detail {
    title: string;
    status: string;
    version: string;
    preview?: { pages: number };
    charts?: Chart[];
    tabs: { title: string; rows: Record<string, Cell>[] }[];
    links: {label: string; path: string}[];
    actions: {id: string; label: string; impact: string; checklist?: string[]}[];
}
export interface Filters {
    search: string; status: string; group: string; view: string;
    from: string | null; to: string | null;
    timezone?: 'UTC' | 'Asia/Kolkata';
    compare?: boolean;
    sort: 'created'|'title'|'status'|'rank'; direction: 'asc'|'desc'; page: number; limit: number;
}
