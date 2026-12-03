export const PRICING_ARITHMETIC_VERSION = "1.0.0";

export interface PricingPolicySpec {
    version: string;
    name: string;
    configured: boolean;
    /** Basis points (100 bps = 1%). 0 when unconfigured/awaiting owner policy approval. */
    listingDiscountBps: number;
    /** Basis points (100 bps = 1%). 0 when unconfigured/awaiting owner policy approval. */
    platformCommissionBps: number;
    /** Estimated/recorded payment processor fee in basis points (e.g., 200 = 2.00%). 0 when unconfigured. */
    processingFeeBps: number;
    /** Tax rate on commission/fee in basis points (e.g., GST 1800 = 18% on commission). 0 when unconfigured. */
    taxOnCommissionBps: number;
    feeBearer: "creator" | "platform" | "split" | "unconfigured";
    roundingStrategy: "half_even_paise";
    currency: "INR";
}

/**
 * Authoritative default policy reflects current repository reality:
 * no marketplace commission, discount, processing-fee split, or tax liability
 * has been ratified in Orbix checkout code or schema yet.
 */
export const UNCONFIGURED_PRICING_POLICY: PricingPolicySpec = {
    version: "unconfigured-v1",
    name: "No Platform Commission Configured (100% Captured Gross Held Pending Policy)",
    configured: false,
    listingDiscountBps: 0,
    platformCommissionBps: 0,
    processingFeeBps: 0,
    taxOnCommissionBps: 0,
    feeBearer: "unconfigured",
    roundingStrategy: "half_even_paise",
    currency: "INR",
};

export interface MonetarySnapshot {
    originalPricePaise: number;
    listingPricePaise: number;
    discountPaise: number;
    netSalesPaise: number;
    commissionBps: number;
    commissionPaise: number;
    processingFeePaise: number;
    taxPaise: number;
    creatorEarningsPaise: number;
    currency: "INR";
    policyVersion: string;
    policyConfigured: boolean;
}

/**
 * Exact integer half-to-even (banker's rounding) for (amount * bps) / 10_000.
 * Never uses floating point numbers for money.
 */
export function mulBpsHalfEven(amountPaise: number, bps: number): number {
    if (!Number.isSafeInteger(amountPaise) || !Number.isSafeInteger(bps) || amountPaise < 0 || bps < 0) {
        throw new RangeError("Monetary values and basis points must be non-negative safe integers.");
    }
    const numerator = BigInt(amountPaise) * BigInt(bps);
    const divisor = 10_000n;
    const quotient = numerator / divisor;
    const remainder = numerator % divisor;
    const twiceRemainder = remainder * 2n;
    if (twiceRemainder > divisor) return Number(quotient + 1n);
    if (twiceRemainder < divisor) return Number(quotient);
    return Number(quotient % 2n === 0n ? quotient : quotient + 1n);
}

/**
 * Computes an exact reconciling transaction-time financial snapshot in integer paise.
 * Invariants guaranteed:
 *   - originalPricePaise - discountPaise === netSalesPaise (or listingPricePaise when already discounted)
 *   - commissionPaise + processingFeePaise + taxPaise + creatorEarningsPaise === netSalesPaise
 */
export function computeMonetarySnapshot(
    listingPricePaise: number,
    policy: PricingPolicySpec = UNCONFIGURED_PRICING_POLICY,
    actualProviderFeePaise?: number | null,
    actualDiscountPaise?: number | null,
): MonetarySnapshot {
    if (!Number.isSafeInteger(listingPricePaise) || listingPricePaise < 0) {
        throw new RangeError("listingPricePaise must be a non-negative safe integer.");
    }
    const discountPaise =
        actualDiscountPaise !== undefined && actualDiscountPaise !== null
            ? Math.min(listingPricePaise, Math.max(0, Math.trunc(actualDiscountPaise)))
            : mulBpsHalfEven(listingPricePaise, policy.listingDiscountBps);

    const netSalesPaise = listingPricePaise - discountPaise;
    const commissionPaise = mulBpsHalfEven(netSalesPaise, policy.platformCommissionBps);

    let processingFeePaise = 0;
    if (actualProviderFeePaise !== undefined && actualProviderFeePaise !== null) {
        if (!Number.isSafeInteger(actualProviderFeePaise) || actualProviderFeePaise < 0) {
            throw new RangeError("actualProviderFeePaise must be a non-negative safe integer.");
        }
        processingFeePaise = Math.min(netSalesPaise - commissionPaise, actualProviderFeePaise);
    } else if (policy.processingFeeBps > 0) {
        processingFeePaise = Math.min(
            netSalesPaise - commissionPaise,
            mulBpsHalfEven(netSalesPaise, policy.processingFeeBps),
        );
    }

    const taxPaise = Math.min(
        netSalesPaise - commissionPaise - processingFeePaise,
        mulBpsHalfEven(commissionPaise, policy.taxOnCommissionBps),
    );

    const creatorEarningsPaise =
        policy.feeBearer === "platform"
            ? netSalesPaise - commissionPaise - taxPaise
            : netSalesPaise - commissionPaise - processingFeePaise - taxPaise;

    return {
        originalPricePaise: listingPricePaise,
        listingPricePaise,
        discountPaise,
        netSalesPaise,
        commissionBps: policy.platformCommissionBps,
        commissionPaise,
        processingFeePaise,
        taxPaise,
        creatorEarningsPaise,
        currency: "INR",
        policyVersion: policy.version,
        policyConfigured: policy.configured,
    };
}
