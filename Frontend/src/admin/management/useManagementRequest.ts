import { useEffect, useState } from "react";
import { AdminApiRequestError } from "../adminAuthApi";
import { useAdminAuth } from "../adminAuthState";

type Result<T> = { data: T; error?: never } | { error: string; data?: never };

export function useManagementRequest<T>(load: (signal: AbortSignal) => Promise<T>) {
    const { resetToUnauthenticated } = useAdminAuth();
    const [retry, setRetry] = useState(0);
    const [result, setResult] = useState<{ load: typeof load; retry: number; value: Result<T> }>();

    useEffect(() => {
        const controller = new AbortController();
        load(controller.signal).then((data) => {
            if (!controller.signal.aborted) setResult({ load, retry, value: { data } });
        }).catch((error: unknown) => {
            if (controller.signal.aborted) return;
            if (error instanceof AdminApiRequestError && error.status === 401) resetToUnauthenticated();
            setResult({ load, retry, value: { error: error instanceof Error ? error.message : "Unable to load this view." } });
        });
        return () => controller.abort();
    }, [load, retry, resetToUnauthenticated]);

    const current = result?.load === load && result.retry === retry ? result.value : undefined;
    return {
        data: current?.data,
        error: current?.error,
        reload: () => setRetry((current) => current + 1),
    };
}
