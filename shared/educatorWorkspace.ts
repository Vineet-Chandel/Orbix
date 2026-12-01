import type { EducatorPlatform, PublicEducatorPlatform } from "./educatorPlatforms.js";

export const EDUCATOR_WORKSPACE_PATH = "/educator";
export const EDUCATOR_PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const EDUCATOR_BIO_MAX_LENGTH = 6500;
export const EDUCATOR_BANNER_MAX_BYTES = 5 * 1024 * 1024;
export const EDUCATOR_BANNER_MIME_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];
export const educatorPublicPath = (id: string) => `/educators/${id}`;
export const educatorAnalyticsRanges = [7, 30, 90] as const;
export type EducatorAnalyticsRange = typeof educatorAnalyticsRanges[number];

export interface PublicEducator {
    publicId: string;
    creatorName: string;
    username?: string;
    category?: string;
    bio: string;
    bannerUrl?: string;
    platforms?: PublicEducatorPlatform[];
    platform: { name: EducatorPlatform; url: string; verifiedAt: string | null } | null;
}

export interface EducatorVisibility {
    publicId: string | null;
    bio: string;
    bannerUrl?: string;
    visible: boolean;
    showPlatform: boolean;
    platformId: string | null;
}

export type EducatorVisibilityUpdate = Pick<EducatorVisibility, "bio" | "visible"> & Partial<Pick<EducatorVisibility, "showPlatform" | "platformId">>
    & { removeBanner?: boolean; names?: { firstName: string; lastName: string } };

export interface EducatorDirectoryPage {
    educators: (PublicEducator & { subscription?: EducatorSubscription })[];
    nextCursor: string | null;
}

export interface EducatorSubscription {
    subscribed: boolean;
    subscriberCount: number;
}

export interface EducatorAnalytics {
    days: EducatorAnalyticsRange;
    profileVisits: number;
    series: { date: string; visits: number }[];
}
