import type { PoolClient } from 'pg';
import type { Detail, Filters, Summary } from '../../../../shared/platformManagement/contracts.js';
export type { Detail, Filters, Summary, Cell, Chart, DirectoryRow } from '../../../../shared/platformManagement/contracts.js';
export interface Domain {
    // Trusted SQL returning columns id (text), title, status, "group", created (timestamptz), fields (jsonb).
    directory: string;
    rankSort?: boolean;
    // Optional alternate directories for operational queues (same columns).
    views?: Record<string,string>;
    summary(db: PoolClient, f: Filters): Promise<Summary>;
    detail(db: PoolClient, id: string): Promise<Detail | null>;
    act?(db: PoolClient, id: string, action: string, input: ActionInput): Promise<string>;
}
export interface ActionInput {
    version: string; reason: string; adminId: string; checklist: string[];
}
export class ManagementError extends Error {
    constructor(public status: number, message: string) { super(message); }
}
