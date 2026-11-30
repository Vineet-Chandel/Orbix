import { noteFolderKey, OTHER_NOTE_SUBJECT } from "../../../../shared/educatorNotes";
import type { EducatorNote, NoteCataloguePreferences } from "../../../../shared/educatorNotes";

export const noteStatusLabels = { draft: "Unlisted", published: "Published", unlisted: "Unlisted" };
export const othersKey = noteFolderKey(OTHER_NOTE_SUBJECT);

export interface NoteFolder {
    key: string;
    label: string;
    notes: EducatorNote[];
    latestPublication: string;
}

const names = new Intl.Collator("en-IN", { numeric: true, sensitivity: "base" });

export function latestPublishedNotes(notes: EducatorNote[]) {
    return notes.filter(note => note.status === "published" && note.verified)
        .sort((a, b) => (b.publishedAt ?? b.firstPublishedAt ?? "").localeCompare(a.publishedAt ?? a.firstPublishedAt ?? "")
            || a.id.localeCompare(b.id))
        .slice(0, 6);
}

export function buildNoteFolders(notes: EducatorNote[], preferences: NoteCataloguePreferences): NoteFolder[] {
    const otherFolder = { key: othersKey, label: OTHER_NOTE_SUBJECT, notes: [], latestPublication: "" };
    const groups = new Map<string, NoteFolder>([[othersKey, otherFolder]]);
    for (const note of notes) {
        const key = noteFolderKey(note.subject);
        const label = note.subject.trim().replace(/\s+/gu, " ");
        const folder = groups.get(key) ?? { key, label, notes: [], latestPublication: "" };
        folder.notes.push(note);
        if (note.status === "published") {
            const publishedAt = note.publishedAt ?? note.firstPublishedAt ?? "";
            if (publishedAt > folder.latestPublication) folder.latestPublication = publishedAt;
        }
        groups.set(key, folder);
    }

    const manualRanks = new Map(preferences.folderOrder.map((key, index) => [key, index]));
    return [...groups.values()].sort((a, b) => {
        const nameOrder = names.compare(a.label, b.label) || a.key.localeCompare(b.key);
        switch (preferences.sort) {
            case "manual":
                return (manualRanks.get(a.key) ?? manualRanks.size) - (manualRanks.get(b.key) ?? manualRanks.size) || nameOrder;
            case "newest":
                return b.latestPublication.localeCompare(a.latestPublication) || nameOrder;
            case "most-notes":
                return b.notes.length - a.notes.length || nameOrder;
            case "name-desc":
                return -nameOrder;
            default:
                return nameOrder;
        }
    });
}
