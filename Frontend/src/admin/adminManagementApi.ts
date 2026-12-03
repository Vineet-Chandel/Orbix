import type { Detail, DirectoryRow, Filters, Summary } from "../../../shared/platformManagement/contracts";
import { AdminApiRequestError, clearInMemoryAdminCsrf, ensureAdminCsrfToken } from "./adminAuthApi";
import type { AnalyticsFilterQuery } from "./adminPhase2Api";
import type { ManagementModule } from "./managementWorkspaces";

const API = (import.meta.env?.VITE_API_BASE_URL || "/api").replace(/\/$/, "");

type Query = Partial<Filters> & Partial<Omit<AnalyticsFilterQuery, "from" | "to">>;
type Options = { signal?: AbortSignal; body?: object };

export interface ManagementRecords {
    rows: DirectoryRow[];
    hasMore: boolean;
    asOf: string;
}

function managementUrl(module: ManagementModule, suffix: string, filters?: Query) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters ?? {})) {
        if (value !== "" && value !== undefined && value !== null) query.set(key, String(value));
    }
    return `${API}/admin/management/${module}/${suffix}${query.size ? `?${query}` : ""}`;
}

async function request(url: string, { signal, body }: Options = {}) {
    const headers = new Headers({ Accept: "application/json" });
    if (body) {
        headers.set("Content-Type", "application/json");
        headers.set("x-admin-csrf-token", await ensureAdminCsrfToken(false));
    }

    const timeout = AbortSignal.timeout(18_000);
    const response = await fetch(url, {
        method: body ? "POST" : "GET",
        credentials: "include",
        cache: "no-store",
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
        if (response.status === 401) clearInMemoryAdminCsrf();
        const error = await response.json().catch(() => null) as { message?: string; code?: string } | null;
        throw new AdminApiRequestError(error?.message ?? "The administrative request failed.", response.status, error?.code);
    }
    return response;
}

async function json<T>(module: ManagementModule, suffix: string, filters?: Query, options?: Options) {
    const response = await request(managementUrl(module, suffix, filters), options);
    const body = await response.json() as { success: boolean; data: T; message?: string };
    if (!body.success) throw new Error(body.message || "The administrative request failed.");
    return body.data;
}

export function loadManagementRecords(module: ManagementModule, filters: Filters, signal: AbortSignal) {
    return json<ManagementRecords>(module, "records", filters, { signal });
}

export function loadManagementSummary(module: ManagementModule, filters: AnalyticsFilterQuery, signal: AbortSignal) {
    return json<Summary & { asOf: string }>(module, "summary", filters, { signal });
}

export function loadManagementDetail(module: ManagementModule, id: string, signal: AbortSignal) {
    return json<Detail>(module, `records/${encodeURIComponent(id)}`, undefined, { signal });
}

export function reauthenticateManagementAction(
    module: ManagementModule,
    id: string,
    body: { action: string; version: string; password: string; code: string },
) {
    return json<{ proof: string }>(module, `records/${encodeURIComponent(id)}/reauthenticate`, undefined, { body });
}

export function executeManagementAction(
    module: ManagementModule,
    id: string,
    action: string,
    body: { version: string; reason: string; checklist: string[]; confirmation: string; proof: string },
) {
    return json<{ message?: string }>(module, `records/${encodeURIComponent(id)}/actions/${encodeURIComponent(action)}`,
        undefined, { body });
}

export async function exportManagementRecords(module: ManagementModule, filters: Filters) {
    const response = await request(managementUrl(module, "export", filters), { body: {} });
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `orbix-${module}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return response.headers.get("X-Export-Truncated") === "true";
}

export function getManagementPreviewUrl(module: ManagementModule, id: string, version: string, page: number) {
    return `${managementUrl(module, `records/${encodeURIComponent(id)}/preview/${page}`)}?version=${encodeURIComponent(version)}`;
}
