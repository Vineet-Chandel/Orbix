export const educatorPlatforms = {
    youtube: { label: "YouTube", input: "Channel handle or URL", proofField: "channel description" },
    instagram: { label: "Instagram", input: "Username or profile URL", proofField: "profile bio" },
    linkedin: { label: "LinkedIn", input: "Profile URL" },
    x: { label: "X / Twitter", input: "Username or profile URL", proofField: "profile bio" },
    facebook: { label: "Facebook Page", input: "Page URL" },
    tiktok: { label: "TikTok", input: "Username or profile URL" },
    twitch: { label: "Twitch", input: "Channel username or URL", proofField: "channel bio" },
    substack: { label: "Substack", input: "Publication or profile URL" },
    medium: { label: "Medium", input: "Profile URL" },
    website: { label: "Personal website", input: "Website URL" },
    other: { label: "Other", input: "Public profile URL" },
} as const;

export const EDUCATOR_PLATFORM_LIMIT = 12;

export type EducatorPlatform = keyof typeof educatorPlatforms;
export const registrationPlatforms = ["youtube", "instagram", "facebook", "twitch"] as const;
export type RegistrationPlatform = typeof registrationPlatforms[number];
export interface FacebookSignupPage { id: string; name: string }
export type RegistrationCapabilities = Record<RegistrationPlatform, boolean>;
export type VerificationProvider = "youtube" | "instagram" | "twitch";
export type PlatformCapabilities = Record<VerificationProvider | "facebook", boolean>;

export interface EducatorPlatformPreview {
    name: string;
    handle?: string;
    description?: string | undefined;
    url: string;
    avatar: string | null;
    count: number | null;
    metric: "subscribers" | "followers";
    countStatus: "approximate" | "available" | "hidden" | "unavailable";
}

export interface AlreadyLinkedEducatorPlatform {
    alreadyLinked: true;
    profile: EducatorPlatformPreview;
}

export interface EducatorPlatformAccount {
    id: string;
    platform: EducatorPlatform;
    reference: string;
    verifiedAt: string | null;
    canonicalUrl: string | null;
}

export interface EducatorConnectedPlatform extends EducatorPlatformAccount {
    isPrimary: boolean;
    showOnPublicProfile?: boolean;
}

export interface PublicEducatorPlatform extends Omit<EducatorConnectedPlatform, "showOnPublicProfile"> {
    profile?: Omit<EducatorPlatformPreview, "description">;
}

export interface EducatorStatus {
    loginOtp?: boolean;
    status?: "active" | "verification_required";
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    creatorName: string;
    username?: string;
    avatarUrl?: string | null;
    category?: string;
    emailVerifiedAt: string;
    platform: EducatorPlatformAccount | null;
    capabilities: PlatformCapabilities;
}

export const teachingCategories = ["Academics", "Technology", "Career", "Finance", "Languages", "Creative skills", "Health and fitness", "Other"];
