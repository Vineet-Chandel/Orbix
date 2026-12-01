export const NOTE_DESCRIPTION_MIN_LENGTH = 20;
export const NOTE_DESCRIPTION_MAX_LENGTH = 2000;
export const NOTE_MIN_PRICE_PAISE = 100;
export const NOTE_MAX_PRICE_PAISE = 1_000_000;
export const NOTE_PREVIEW_MAX_PAGES = 3;
export const NOTE_UPLOAD_MAX_PAGES = 300;
export const noteFolderPublicPath = (id: string) => `/notes/folders/${id}`;
export const noteReaderPath = (id: string) => `/notes/${id}/read`;
export const notePublicPath = (id: string) => `/notes/${id}`;

export type NoteFormat = "pdf" | "doc" | "docx";
export const NOTE_UPLOAD_MAX_MB = 60;
export const NOTE_UPLOAD_MAX_BYTES = NOTE_UPLOAD_MAX_MB * 1024 * 1024;
export type NoteStatus = "draft" | "published" | "unlisted";

export interface NoteDetails {
    title: string;
    subject: string;
    course: string;
    description: string;
    sample: string;
    pricePaise: number;
}

export interface EducatorNote extends NoteDetails {
    id: string;
    folderId: string;
    revision: number;
    status: NoteStatus;
    verified: boolean;
    verificationRequestedAt: string | null;
    verificationRejectedAt: string | null;
    format: NoteFormat | null;
    fileSize: number | null;
    pageCount?: number | null;
    firstPublishedAt: string | null;
    publishedAt: string | null;
    updatedAt: string;
    previewPageCount: number;
}

export interface EducatorNoteFolder {
    id: string;
    key: string;
    name: string;
    description: string;
    listed: boolean;
    likeCount: number;
    shareCount: number;
}

export interface PublicNoteFolder {
    id: string;
    name: string;
    description: string;
    creatorName: string;
    likeCount: number;
    shareCount: number;
    liked: boolean;
    notes: PublicNoteListing[];
}

export interface PublicNoteListing {
    id: string;
    title: string;
    subject: string;
    course: string;
    creatorName: string;
    pricePaise: number;
    previewPageCount: number;
}

export interface PublicNote extends PublicNoteListing, NoteDetails {
    format: NoteFormat;
    pageCount: number | null;
    updatedAt: string;
    revision: number;
    creatorPublicId: string | null;
    creatorAvatar: string | null;
    creatorSubscriberCount: number | null;
    creatorVerified: boolean;
    likeCount: number;
    liked: boolean;
}

export const NOTE_LISTING_LIMIT = 100;
export const OTHER_NOTE_SUBJECT = "Others";
export const noteFolderSorts = ["name-asc", "name-desc", "newest", "most-notes", "manual"] as const;
export type NoteFolderSort = typeof noteFolderSorts[number];

export interface NoteCataloguePreferences {
    sort: NoteFolderSort;
    folderOrder: string[];
}

export const defaultNoteCatalogue: NoteCataloguePreferences = { sort: "name-asc", folderOrder: [] };

export function noteFolderKey(subject: string) {
    return subject.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase().normalize("NFC") || "others";
}
