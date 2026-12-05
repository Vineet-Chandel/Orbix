import { createNavigationRequestCache } from "./navigationRequestCache";
import { educatorPageData } from "../../../shared/seo/metadata";
import type { PublicEducator } from "../../../shared/educatorWorkspace";
import { buildApiUrl } from "../api/apiClient";
import type { PageData } from '../../../shared/seo/metadata';
import { indexableAtOrigin, type SiteConfig } from '../../../shared/seo/site';
declare const __PUBLIC_SITE_CONFIG__: SiteConfig;
function serverSite(): SiteConfig | undefined {
    if (typeof document === 'undefined') return undefined;
    const config = document.getElementById('orbix-site-config')?.textContent;
    if (!config) return undefined;
    try { return JSON.parse(config) as SiteConfig; } catch { return undefined; }
}
const configuredSite = serverSite() ?? __PUBLIC_SITE_CONFIG__;
export const publicSite = { ...configuredSite, indexable: typeof window === 'undefined' ? configuredSite.indexable : indexableAtOrigin(configuredSite,window.location.origin) };
function initialSeoPage(path: string): { data?: PageData; status?: number } | undefined {
    if (typeof document === 'undefined') return undefined;
    try { const payload = JSON.parse(document.getElementById('orbix-public-data')?.textContent || 'null'); return payload?.path === path ? payload : undefined; } catch { return undefined; }
}
export const initialSeoData = (path: string) => initialSeoPage(path)?.data;
export const initialSeoStatus = (path: string) => initialSeoPage(path)?.status;

interface PublicDataResult { status: number; data?: PageData }
const pending = new Map<string, Promise<PublicDataResult>>();
const navigationCache = createNavigationRequestCache<PublicDataResult>();
export const beginPublicNavigation = navigationCache.begin;
/** Deduplicate metadata/content requests without retaining withdrawn publication data. */
function requestPublicData(path: string, page: number, navigationSignal?: AbortSignal): Promise<PublicDataResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const signal = navigationSignal ? AbortSignal.any([controller.signal, navigationSignal]) : controller.signal;
    const publicId = path.startsWith("/educators/") ? path.slice("/educators/".length) : null;
    const endpoint = publicId ? buildApiUrl(`/educators/public/${encodeURIComponent(publicId)}`) : `/api/seo/page?path=${encodeURIComponent(path)}&page=${page}`;
    return fetch(endpoint, { credentials: 'omit', signal })
        .then(async response => {
            const payload = await response.json();
            const data = publicId ? response.ok ? educatorPageData(payload as PublicEducator) : undefined : payload.data as PageData | undefined;
            return data ? { status: response.status, data } : { status: response.status };
        })
        .finally(() => clearTimeout(timeout));
}

export function loadPublicData(path: string, page = 1, navigation?: string): Promise<PublicDataResult> {
    const key = `${path}?page=${page}`;
    if (navigation !== undefined) {
        return navigationCache.request(navigation, key, signal => requestPublicData(path, page, signal), result => result.status === 200);
    }
    const existing = pending.get(key);
    if (existing) return existing;
    const request = requestPublicData(path, page).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
}

export function discardOtherBootstrap(path: string): void {
    if (typeof document === 'undefined') return;
    const node = document.getElementById('orbix-public-data');
    try { if (node && JSON.parse(node.textContent || 'null')?.path !== path) node.remove(); } catch { node?.remove(); }
}
