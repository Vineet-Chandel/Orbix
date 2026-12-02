import { notePrice } from "./noteCatalogue";

export const PLATFORM_COMMISSION_PERCENT = 5;
export const ESTIMATED_PROCESSING_FEE_BASIS_POINTS = 236;

export function formatNoteRupees(pricePaise: number) {
    return notePrice.format(pricePaise / 100);
}

export function notePricingBreakdown(pricePaise: number | null) {
    const safePrice = pricePaise !== null && Number.isFinite(pricePaise) && pricePaise > 0 ? pricePaise : 0;
    const platformFeePaise = Math.round((safePrice * PLATFORM_COMMISSION_PERCENT) / 100);
    const processingFeePaise = Math.round((safePrice * ESTIMATED_PROCESSING_FEE_BASIS_POINTS) / 10000);
    const estimatedNetPaise = Math.max(0, safePrice - platformFeePaise - processingFeePaise);
    return {
        pricePaise: safePrice,
        platformFeePaise,
        processingFeePaise,
        estimatedNetPaise,
    };
}

export const catalogueGrid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5";
export const artworkPanelClass = "block h-24 w-full overflow-hidden rounded-xl pt-1 sm:h-28";

export const folderPalette = [
    { bg: "#F4F1FA", fill: "#C5B4E8" },
    { bg: "#EAF6FC", fill: "#9AD2EE" },
    { bg: "#FDF3EC", fill: "#F5C69A" },
    { bg: "#EDF8F2", fill: "#9FE0BC" },
    { bg: "#FDF0F4", fill: "#F4B0C7" },
];

export function folderColor(name: string) {
    let hash = 0;
    for (let i = 0; i < name.length; i += 1) {
        hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
    }
    return folderPalette[hash % folderPalette.length] ?? folderPalette[0];
}

export const marketplaceGrid = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-3 min-[420px]:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:gap-5 lg:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] xl:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]";
export const collectionGrid = "grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3";
export const marketplacePrice = (price: number) => formatNoteRupees(price).replace(/\.00$/, "");
export const marketplaceSectionTitle = "text-xl font-black leading-tight tracking-tight sm:text-2xl";
export const marketplaceFocus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-800 dark:focus-visible:outline-white";
