import type { ComponentType } from "react";
import type { PageData } from "../../../shared/seo/metadata";
import type { ProfileCardSectionProps } from "../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Card/Card";
import type { ClubEcosystemShowcaseProps } from "../LandingPages/Main-Landing-Pages/Club-Account-Landing-Pages/ClubEcosystem/ClubEcosystemShowcase";

export const loadMainLanding = () =>
    import("../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Landing");

export const loadProfileShowcase = () =>
    import("../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/ProfileShowcase");

export const loadCardShowcase = () =>
    import("../LandingPages/Main-Landing-Pages/Personal-Account-Landing-Pages/Card");

export const loadClubLanding = () =>
    import("../LandingPages/Main-Landing-Pages/Club-Account-Landing-Pages/Landing");

export const loadPublicClubProfile = () =>
    import("../app/Club/PublicClubProfilePage");

export const loadClubEcosystem = () =>
    import("../LandingPages/Main-Landing-Pages/Club-Account-Landing-Pages/ClubEcosystem");

export interface PreloadedLandingModules {
    MainLanding?: ComponentType;
    ProfileShowcase?: ComponentType;
    Card?: ComponentType<ProfileCardSectionProps>;
    ClubLanding?: ComponentType<{ initialData?: PageData }>;
    PublicClubProfilePage?: ComponentType<{
        overrideSlug?: string;
        isEmbedded?: boolean;
        initialClubData?: unknown;
    }>;
    ClubEcosystemShowcase?: ComponentType<ClubEcosystemShowcaseProps>;
}

export const preloadedLanding: PreloadedLandingModules = {};
