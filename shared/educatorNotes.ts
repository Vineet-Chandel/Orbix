export const NOTE_DESCRIPTION_MIN_LENGTH = 20;
export const NOTE_DESCRIPTION_MAX_LENGTH = 2000;
export const NOTE_MIN_PRICE_PAISE = 100;
export const NOTE_MAX_PRICE_PAISE = 1_000_000;
export const NOTE_FOLDER_MAX_PRICE_PAISE = 10_000_000;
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
    pricePaise?: number | null;
    status?: "unlisted" | "published";
    revision?: number;
    verified?: boolean;
    verificationRequestedAt?: string | null;
    verificationRejectedAt?: string | null;
    firstPublishedAt?: string | null;
    updatedAt?: string;
    likeCount: number;
    shareCount: number;
}

export interface PublicNoteFolder {
    id: string;
    name: string;
    description: string;
    creatorName: string;
    creatorPublicId?: string | null;
    creatorVerified?: boolean;
    pricePaise: number | null;
    bundleAvailable: boolean;
    purchased?: boolean;
    ownedNoteIds?: string[];
    likeCount: number;
    shareCount: number;
    liked: boolean;
    updatedAt?: string;
    notes: PublicNoteListing[];
    noteCount?: number;
    individualTotalPaise?: number;
}

export interface MarketplaceFolderListing {
    id: string;
    name: string;
    description: string;
    creatorName: string;
    pricePaise: number;
    noteCount: number;
    individualTotalPaise?: number;
    coverNotes?: NoteCoverMetadata[];
}

export type CreatorFolderListing = Omit<MarketplaceFolderListing, "pricePaise"> & { pricePaise: number | null };

export interface PublicCreatorCatalogue {
    folders: CreatorFolderListing[];
    notes: PublicNoteListing[];
    ownedNoteIds?: string[];
    ownedFolderIds?: string[];
    stats?: {
        publishedNotes: number;
        listedFolders: number;
        totalLikes: number;
    };
}

export interface MarketplaceCreatorProfile {
    publicId: string;
    creatorName: string;
    username: string;
    bio: string;
    avatarUrl: string | null;
    platform: string | null;
    platformVerified: boolean;
    listedFolderCount: number;
    bundleFolderCount: number;
    publishedNoteCount: number;
    totalLikes: number;
    subscriberCount: number;
}

export interface MarketplaceCreatorStorefront extends PublicCreatorCatalogue {
    creator: MarketplaceCreatorProfile;
}

export interface PurchasedLibraryNote {
    id: string;
    folderId: string;
    title: string;
    subject: string;
    course: string;
    format: NoteFormat;
    pageCount: number | null;
    pricePaise: number;
    purchasedAt: string;
    stillListed: boolean;
}

export interface PurchasedLibraryFolder {
    folderId: string;
    key: string;
    name: string;
    creatorName: string;
    creatorPublicId: string | null;
    purchasedAsFolder: boolean;
    stillListed: boolean;
    purchasedAt: string;
    notes: PurchasedLibraryNote[];
}

export interface NoteCoverMetadata {
    id: string;
    title: string;
    subject: string;
    previewPageCount: number;
    revision?: number;
}

export interface PublicNoteListing extends NoteCoverMetadata {
    course: string;
    creatorName: string;
    pricePaise: number;
    publishedAt?: string;
    liked?: boolean | null;
    format?: NoteFormat | null;
    folderId?: string;
    pageCount?: number | null;
}

export interface MarketplaceNotesPage {
    notes: PublicNoteListing[];
    hasMore: boolean;
    subjects?: string[];
    courses?: string[];
}

export interface MarketplaceNoteFilters {
    q?: string;
    subject?: string;
    course?: string;
    format?: string;
    sort?: string;
    minPrice?: number;
    maxPrice?: number;
    facets?: boolean;
}

export function collectionSavings(pricePaise: number | null, individualTotalPaise?: number) {
    if (pricePaise === null || pricePaise <= 0 || individualTotalPaise === undefined
        || !Number.isSafeInteger(individualTotalPaise) || individualTotalPaise <= pricePaise) return null;
    const amount = individualTotalPaise - pricePaise;
    return { amount, percent: Math.round(amount * 1000 / individualTotalPaise) / 10 };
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
    collectionName?: string | null;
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
