import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch } from "../../api/apiClient";
import { notePublicPath, noteReaderPath } from "../../../../shared/educatorNotes";
import { useToast } from "../../context/ToastContext";
import { useAppDispatch } from "../../store";
import { marketplaceQueries } from "./marketplaceQueries";
import type { BuyerCheckout } from "./NoteBuyerView";

type Proof = {
    razorpay_payment_id: string;
    razorpay_order_id: string;
    razorpay_signature: string;
};

type GatewayOptions = {
    key: string;
    order_id: string;
    amount: number;
    currency: "INR";
    name: string;
    description: string;
    handler: (proof: Proof) => void;
    modal: { ondismiss: () => void };
};

type Gateway = new (options: GatewayOptions) => { open(): void; on(event: "payment.failed", callback: () => void): void };
type CheckoutStatus = { account: "personal" | "guest" | "other"; enabled: boolean; purchased: boolean; pending: boolean; refunded: boolean; pendingPricePaise?: number };
type Order = { purchased: true } | { purchased: false; orderId: string; key: string; amount: number };
let checkoutScript: Promise<Gateway> | undefined;

function loadGateway() {
    const browser = window as Window & { Razorpay?: Gateway };
    if (browser.Razorpay) return Promise.resolve(browser.Razorpay);
    checkoutScript ??= new Promise<Gateway>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        const failure = () => {
            window.clearTimeout(timer);
            script.remove();
            reject(new Error("Could not load Razorpay. Try again."));
        };
        const timer = window.setTimeout(failure, 8000);
        script.onload = () => {
            window.clearTimeout(timer);
            if (browser.Razorpay) resolve(browser.Razorpay);
            else failure();
        };
        script.onerror = failure;
        document.head.appendChild(script);
    }).catch(error => {
        checkoutScript = undefined;
        throw error;
    });
    return checkoutScript;
}

export function useNoteCheckout({ id, endpoint, pricePaise, openPath, returnUrl, purchaseLabel = "Get full access", expectedNoteIds, expectedOwnedNoteCount, onPriceChanged }: {
    id: string; endpoint: string; pricePaise?: number; openPath?: string; returnUrl?: string; purchaseLabel?: string; expectedNoteIds?: string[]; expectedOwnedNoteCount?: number; onPriceChanged: () => void;
}): BuyerCheckout {
    const navigate = useNavigate();
    const dispatch = useAppDispatch();
    const toast = useToast();
    const [status, setStatus] = useState<CheckoutStatus | null>(null);
    const [statusError, setStatusError] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [busy, setBusy] = useState<"opening" | "verifying" | null>(null);
    const [awaitingVerification, setAwaitingVerification] = useState(false);
    const locked = useRef(false);
    const checkout = `${endpoint}/checkout`;

    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<CheckoutStatus>(checkout, { signal: controller.signal })
            .then(data => { if (!controller.signal.aborted) setStatus(data); })
            .catch(() => { if (!controller.signal.aborted) setStatusError(true); });
        return () => controller.abort();
    }, [checkout, attempt]);

    function openReader() {
        void navigate(openPath ?? noteReaderPath(id));
    }

    function signIn() {
        void navigate(`/auth/signin?tab=personal&redirect=${encodeURIComponent(returnUrl ?? notePublicPath(id))}`);
    }

    function showError(error: unknown) {
        const failure = error as { status?: number; code?: string };
        if (failure.status === 401) signIn();
        else if (failure.code === "NOTE_PRICE_CHANGED" || failure.code === "NOTE_FOLDER_CONTENT_CHANGED") {
            toast.info("The listing changed. Review it before continuing.");
            onPriceChanged();
        } else if (failure.status === 403) toast.error("Switch to a Personal account to purchase notes.");
        else if (failure.code === "NOTE_FOLDER_ALL_NOTES_OWNED") toast.info("You already own every published note in this folder.");
        else if (failure.code === "NOTE_PAYMENT_REFUNDED") toast.info("This purchase was refunded.");
        else toast.error("Checkout couldn’t finish. Try again.");
    }

    function release() {
        locked.current = false;
        setBusy(null);
    }

    function finish() {
        dispatch(marketplaceQueries.util.invalidateTags(["PurchasedNotes"]));
        setStatus(current => current && { ...current, purchased: true, pending: false });
        setAwaitingVerification(false);
        toast.success("Payment verified. Your notes are ready in My Notes.");
        void navigate(openPath ?? noteReaderPath(id));
    }

    async function confirm(proof?: Proof) {
        if (!proof && locked.current) return;
        locked.current = true;
        setBusy("verifying");
        if (proof) setAwaitingVerification(true);
        try {
            const result = await apiFetch<{ purchased: boolean }>(`${checkout}/confirm`, {
                method: "POST", headers: { "X-Orbix-Educator": "1" }, body: JSON.stringify({ proof }),
            });
            if (result.purchased) finish();
            else if (!proof) {
                setAwaitingVerification(false);
                toast.info("Payment is still unconfirmed. You can check again or resume the same order.");
            } else toast.info("Payment is awaiting verification. Check payment before trying again.");
        } catch (error) {
            showError(error);
        } finally {
            release();
        }
    }

    async function buy() {
        if (locked.current || !status) return;
        if (status.purchased) return openReader();
        if (status.account !== "personal") return signIn();
        if (awaitingVerification) return confirm();
        if (pricePaise === undefined) return;
        locked.current = true;
        setBusy("opening");
        try {
            const expectedPricePaise = expectedNoteIds ? pricePaise : status.pendingPricePaise ?? pricePaise;
            const order = await apiFetch<Order>(checkout, { method: "POST", headers: { "X-Orbix-Educator": "1" },
                body: JSON.stringify({ expectedPricePaise, expectedNoteIds, expectedOwnedNoteCount }) });
            if (order.purchased) {
                finish();
                release();
                return;
            }
            setStatus(current => current && { ...current, pending: true, pendingPricePaise: order.amount });
            const Razorpay = await loadGateway();
            let submitted = false;
            let failed = false;
            const gateway = new Razorpay({
                key: order.key, order_id: order.orderId, amount: order.amount, currency: "INR", name: "Orbix",
                description: "Notes Marketplace",
                handler: proof => {
                    if (submitted) return;
                    submitted = true;
                    void confirm(proof);
                },
                modal: { ondismiss: () => {
                    if (submitted) return;
                    release();
                    if (!failed) toast.info("Checkout closed. You can resume the same order.");
                } },
            });
            gateway.on("payment.failed", () => {
                failed = true;
                toast.error("Payment failed. Try another payment method in Razorpay or resume checkout.");
            });
            gateway.open();
        } catch (error) {
            showError(error);
            release();
        }
    }

    const ready = Boolean(status?.enabled && !status.refunded);
    let label = purchaseLabel;
    let notice: string | undefined;
    if (status?.purchased) label = "Continue reading";
    else if (busy) label = busy === "verifying" ? "Verifying payment…" : "Opening checkout…";
    else if (statusError) notice = "Checkout status could not be checked.";
    else if (!status) label = "Checking access…";
    else if (status.refunded) notice = "This purchase was refunded.";
    else if (!ready) { label = "Checkout unavailable"; notice = "Checkout is currently unavailable."; }
    else if (awaitingVerification) {
        label = "Check payment";
        notice = "Payment is awaiting verification.";
    } else if (status.pending) label = "Resume checkout";

    const retryStatus = () => {
        setStatusError(false);
        setAttempt(value => value + 1);
    };
    return {
        label, notice, ready, purchased: status?.purchased, busy: Boolean(busy),
        disabled: !status?.purchased && (!ready || pricePaise === undefined),
        pricePaise: (expectedNoteIds ? pricePaise : status?.pendingPricePaise ?? pricePaise) ?? null,
        onPurchase: () => { void buy(); },
        ...(statusError ? { onRecover: retryStatus } : status?.pending && !awaitingVerification && ready
            ? { onRecover: () => { void confirm(); }, recoverLabel: "Check payment status" } : {}),
    };
}
