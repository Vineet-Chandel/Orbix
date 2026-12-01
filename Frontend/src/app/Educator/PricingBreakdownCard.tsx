import {
    PLATFORM_COMMISSION_PERCENT,
    formatNoteRupees,
    notePricingBreakdown,
} from "./noteCatalogueHelpers";

export function PricingBreakdownCard({
    pricePaise,
    subjectLabel = "Listing price",
}: {
    pricePaise: number | null;
    subjectLabel?: string;
}) {
    if (pricePaise === null || !Number.isFinite(pricePaise) || pricePaise < 100) {
        return (
            <div className="rounded-2xl border-2 border-dashed border-black/25 bg-[#FCFBF7] p-4 text-xs font-medium text-neutral-600">
                Enter a listing price of ₹1 or more to preview Orbix platform commission and creator payout.
            </div>
        );
    }

    const breakdown = notePricingBreakdown(pricePaise);
    return (
        <div className="rounded-2xl border-2 border-black bg-[#FCFBF7] p-4 shadow-[3px_3px_0_#000]">
            <div className="flex items-center justify-between border-b border-black/10 pb-2.5">
                <span className="text-xs font-black uppercase tracking-wider text-neutral-700">{subjectLabel}</span>
                <span className="text-base font-black text-neutral-950">{formatNoteRupees(breakdown.pricePaise)}</span>
            </div>
            <div className="mt-2.5 space-y-1.5 text-xs font-medium text-neutral-700">
                <div className="flex items-center justify-between">
                    <span>Orbix platform commission ({PLATFORM_COMMISSION_PERCENT}%)</span>
                    <span className="font-bold text-neutral-900">-{formatNoteRupees(breakdown.platformFeePaise)}</span>
                </div>
                <div className="flex items-center justify-between">
                    <span>Estimated payment gateway (~2.36%)</span>
                    <span className="font-bold text-neutral-900">-{formatNoteRupees(breakdown.processingFeePaise)}</span>
                </div>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-black/15 pt-2.5">
                <span className="text-xs font-black uppercase tracking-wider text-neutral-900">Estimated creator earnings</span>
                <span className="rounded-lg border border-black bg-[#E4FF8F] px-2.5 py-0.5 text-sm font-black text-neutral-950">
                    {formatNoteRupees(breakdown.estimatedNetPaise)}
                </span>
            </div>
        </div>
    );
}
