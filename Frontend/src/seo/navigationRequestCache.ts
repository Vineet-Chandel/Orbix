/**
 * A short-lived cache for anonymous public metadata/content consumers sharing
 * one navigation. Never reused across navigation keys or for authenticated data.
 */
export function createNavigationRequestCache<T>(ttlMs = 10000, clock = Date.now) {
    let activeNavigation: string | undefined;
    const entries = new Map<string, { promise: Promise<T>; expires: number; controller: AbortController }>();
    function begin(navigation: string) {
        if (navigation !== activeNavigation) {
            activeNavigation = navigation;
            for (const entry of entries.values()) entry.controller.abort();
            entries.clear();
        }
    }
    function request(navigation: string, key: string, load: (signal: AbortSignal) => Promise<T>, reusable: (result: T) => boolean): Promise<T> {
        begin(navigation);
        const existing = entries.get(key);
        if (existing && existing.expires > clock()) return existing.promise;
        // Keep in-flight responses shareable; failures are not cached.
        const controller = new AbortController();
        const entry = { promise: Promise.resolve().then(() => load(controller.signal)), expires: Infinity, controller };
        entries.set(key, entry);
        entry.promise.then(result => {
            if (entries.get(key) !== entry) return;
            if (reusable(result)) entry.expires = clock() + ttlMs;
            else entries.delete(key);
        }, () => { if (entries.get(key) === entry) entries.delete(key); });
        // A navigation contains few public documents; bound unexpected usage.
        if (entries.size > 16) entries.delete(entries.keys().next().value!);
        return entry.promise;
    }
    return { begin, request };
}
