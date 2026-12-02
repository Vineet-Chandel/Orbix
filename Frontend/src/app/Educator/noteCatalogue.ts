import type { EducatorNote, EducatorNoteFolder, NoteCataloguePreferences } from "../../../../shared/educatorNotes";

export const notePrice = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
export const noteStatusLabels = { draft: "Unlisted", published: "Published", unlisted: "Unlisted" };
export const notePublishingSteps = ["Details", "Upload", "Verification", "Publish"] as const;

export function noteCheckoutStatusLabel(note: EducatorNote, folderListed: boolean) {
    if (note.verificationRejectedAt) return "Rejected";
    if (!note.verified && note.verificationRequestedAt) return "Under verification";
    if (note.status === "published" && note.verified && note.format && folderListed) return "Published";
    return "Unlisted";
}

export interface NoteFolder extends EducatorNoteFolder {
    label: string;
    notes: EducatorNote[];
    latestPublication: string;
}

const names = new Intl.Collator("en-IN", { numeric: true, sensitivity: "base" });

export function moveFolderKey(keys: string[], key: string, destination: number): string[] {
    const origin = keys.indexOf(key);
    if (origin === -1 || destination < 0 || destination >= keys.length || origin === destination) return keys;
    const order = [...keys];
    order.splice(origin, 1);
    order.splice(destination, 0, key);
    return order;
}

export function latestPublishedNotes(notes: EducatorNote[]) {
    return notes.filter(note => note.status === "published" && note.verified)
        .sort((a, b) => (b.publishedAt ?? b.firstPublishedAt ?? "").localeCompare(a.publishedAt ?? a.firstPublishedAt ?? "")
            || a.id.localeCompare(b.id))
        .slice(0, 6);
}

export function buildNoteFolders(notes: EducatorNote[], preferences: NoteCataloguePreferences, folders: EducatorNoteFolder[]): NoteFolder[] {
    const groups = new Map<string, NoteFolder>(folders.map(folder => [
        folder.id, { ...folder, label: folder.name, notes: [], latestPublication: "" },
    ]));
    for (const note of notes) {
        const folder = groups.get(note.folderId);
        if (!folder) continue;
        folder.notes.push(note);
        if (note.status === "published") {
            const publishedAt = note.publishedAt ?? note.firstPublishedAt ?? "";
            if (publishedAt > folder.latestPublication) folder.latestPublication = publishedAt;
        }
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
