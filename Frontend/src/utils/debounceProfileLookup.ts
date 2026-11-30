export function debounceProfileLookup(lookup: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    const timer = setTimeout(() => void lookup(controller.signal), 400);

    return () => {
        clearTimeout(timer);
        controller.abort();
    };
}
