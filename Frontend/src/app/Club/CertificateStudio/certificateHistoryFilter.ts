import type { CertificateEventItem, CertificateItem } from "../../../api/clubCertificatesApi";
import type { CertificateBatchRecord } from "../../../types/certificateStudio";

export const ALL_EVENTS_FILTER_VALUE = "__all__";
export const GENERAL_NO_EVENT_FILTER_VALUE = "__general__";

export interface CertificateHistoryEventOption {
    filterValue: string;
    eventId: string | null;
    title: string;
    eventDate: string | null;
    sortTimestamp: number;
    latestActivityTimestamp: number;
    certificateCount: number;
    batchCount: number;
}

function parseTimestamp(raw?: string | null): number {
    if (!raw) return 0;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
}

function normalizeTitleKey(title?: string | null): string {
    return String(title || "").trim().toLowerCase();
}

/**
 * Formats the tab/heading label when scoped to a specific event perspective.
 */
export function formatEventCertificatesLabel(eventTitle?: string | null): string {
    const trimmed = String(eventTitle || "").trim();
    if (!trimmed) return "All Certificates";
    return `${trimmed} Certificates`;
}

/**
 * Builds deduplicated event filter options sorted with the most recent event at the top.
 */
export function buildCertificateHistoryEventOptions(params: {
    certificates: CertificateItem[];
    batches: CertificateBatchRecord[];
    events?: CertificateEventItem[];
}): CertificateHistoryEventOption[] {
    const { certificates, batches, events = [] } = params;

    const eventById = new Map<string, CertificateEventItem>();
    const uniqueEventIdByTitle = new Map<string, string>();
    const ambiguousTitles = new Set<string>();

    for (const ev of events) {
        if (!ev?.id) continue;
        eventById.set(ev.id, ev);
        const titleKey = normalizeTitleKey(ev.title);
        if (!titleKey) continue;
        if (uniqueEventIdByTitle.has(titleKey)) {
            ambiguousTitles.add(titleKey);
        } else {
            uniqueEventIdByTitle.set(titleKey, ev.id);
        }
    }

    const optionMap = new Map<string, CertificateHistoryEventOption>();

    const upsertEventBucket = (input: {
        eventId?: string | null;
        eventTitle?: string | null;
        eventDate?: string | null;
        activityTimestamp: number;
        kind: "cert" | "batch";
    }) => {
        const rawId = input.eventId ? String(input.eventId).trim() : "";
        const rawTitle = input.eventTitle ? String(input.eventTitle).trim() : "";
        const titleKey = normalizeTitleKey(rawTitle);

        let resolvedId: string | null = rawId || null;
        if (!resolvedId && titleKey && !ambiguousTitles.has(titleKey)) {
            resolvedId = uniqueEventIdByTitle.get(titleKey) || null;
        }

        if (!resolvedId && !titleKey) {
            return;
        }

        const matchedEvent = resolvedId ? eventById.get(resolvedId) : undefined;
        const resolvedTitle = matchedEvent?.title?.trim() || rawTitle || "Untitled Event";
        const resolvedDate = matchedEvent?.startsAt || input.eventDate || null;
        const mapKey = resolvedId ? `id:${resolvedId}` : `title:${normalizeTitleKey(resolvedTitle)}`;

        const existing = optionMap.get(mapKey);
        const activityMs = input.activityTimestamp;

        if (!existing) {
            optionMap.set(mapKey, {
                filterValue: mapKey,
                eventId: resolvedId,
                title: resolvedTitle,
                eventDate: resolvedDate,
                sortTimestamp: parseTimestamp(resolvedDate) || activityMs,
                latestActivityTimestamp: activityMs,
                certificateCount: input.kind === "cert" ? 1 : 0,
                batchCount: input.kind === "batch" ? 1 : 0,
            });
            return;
        }

        if (!existing.eventDate && resolvedDate) {
            existing.eventDate = resolvedDate;
        }
        if (activityMs > existing.latestActivityTimestamp) {
            existing.latestActivityTimestamp = activityMs;
        }
        if (input.kind === "cert") {
            existing.certificateCount += 1;
        } else {
            existing.batchCount += 1;
        }
    };

    for (const cert of certificates) {
        const activityMs = Math.max(parseTimestamp(cert.issueDate), parseTimestamp(cert.createdAt));
        upsertEventBucket({
            eventId: cert.eventId,
            eventTitle: cert.eventTitle,
            eventDate: cert.eventDate,
            activityTimestamp: activityMs,
            kind: "cert",
        });
    }

    for (const batch of batches) {
        const activityMs = Math.max(parseTimestamp(batch.createdAt), parseTimestamp(batch.updatedAt));
        upsertEventBucket({
            eventId: batch.eventId,
            eventTitle: batch.eventTitle,
            eventDate: null,
            activityTimestamp: activityMs,
            kind: "batch",
        });
    }

    // Compute authoritative sortTimestamp uniformly after merging all metadata,
    // sorting with the most recent event at the top.
    return Array.from(optionMap.values())
        .map((opt) => ({
            ...opt,
            sortTimestamp: parseTimestamp(opt.eventDate) || opt.latestActivityTimestamp,
        }))
        .sort((a, b) => {
            if (b.sortTimestamp !== a.sortTimestamp) {
                return b.sortTimestamp - a.sortTimestamp;
            }
            if (b.latestActivityTimestamp !== a.latestActivityTimestamp) {
                return b.latestActivityTimestamp - a.latestActivityTimestamp;
            }
            return a.title.localeCompare(b.title);
        });
}

function matchesEventOption(
    item: { eventId?: string | null; eventTitle?: string | null },
    selectedOption: CertificateHistoryEventOption | null,
    filterValue: string
): boolean {
    if (filterValue === ALL_EVENTS_FILTER_VALUE) return true;
    if (filterValue === GENERAL_NO_EVENT_FILTER_VALUE) {
        return !item.eventId && !String(item.eventTitle || "").trim();
    }
    if (!selectedOption) return true;

    const itemEventId = item.eventId ? String(item.eventId).trim() : "";
    if (selectedOption.eventId && itemEventId) {
        return itemEventId === selectedOption.eventId;
    }

    const itemTitleKey = normalizeTitleKey(item.eventTitle);
    const selectedTitleKey = normalizeTitleKey(selectedOption.title);
    return Boolean(itemTitleKey && selectedTitleKey && itemTitleKey === selectedTitleKey);
}

export function filterCertificatesByEvent(
    certificates: CertificateItem[],
    filterValue: string,
    selectedOption: CertificateHistoryEventOption | null
): CertificateItem[] {
    if (filterValue === ALL_EVENTS_FILTER_VALUE) return certificates;
    return certificates.filter((c) => matchesEventOption(c, selectedOption, filterValue));
}

export function filterBatchesByEvent(
    batches: CertificateBatchRecord[],
    filterValue: string,
    selectedOption: CertificateHistoryEventOption | null
): CertificateBatchRecord[] {
    if (filterValue === ALL_EVENTS_FILTER_VALUE) return batches;
    return batches.filter((b) => matchesEventOption(b, selectedOption, filterValue));
}
