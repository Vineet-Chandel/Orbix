import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch, buildApiUrl } from "../../api/apiClient";
import { notePublicPath } from "../../../../shared/educatorNotes";
import { notePrice, notePurchasePrompt } from "./NoteBuyerView";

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

type Gateway = new (options: GatewayOptions) => { open(): void };
type CheckoutStatus = { enabled: boolean; purchased: boolean; pending: boolean; refunded: boolean; pendingPricePaise?: number };
type Order = { purchased: true } | { purchased: false; orderId: string; key: string; amount: number };
const action = "inline-flex min-h-10 items-center justify-center rounded-xl bg-black px-4 text-sm font-bold text-white focus-visible:outline focus-visible:outline-offset-4 disabled:opacity-60";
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

export function NoteCheckout({ id, endpoint, pricePaise }: { id: string; endpoint: string; pricePaise?: number }) {
    const [status, setStatus] = useState<CheckoutStatus | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [signIn, setSignIn] = useState(false);
    const checkout = `${endpoint}/checkout`;

    useEffect(() => {
        const controller = new AbortController();
        void apiFetch<CheckoutStatus>(checkout, { signal: controller.signal })
            .then(data => { if (!controller.signal.aborted) setStatus(data); })
            .catch(() => { if (!controller.signal.aborted) setMessage("Could not check checkout availability."); });
        return () => controller.abort();
    }, [checkout]);

    function showError(error: unknown) {
        const failure = error as { status?: number; message?: string };
        if (failure.status === 401) setSignIn(true);
        else setMessage(failure.status === 403 ? "Purchases are available to Personal accounts." : failure.message || "Could not complete checkout. Try again.");
    }

    async function confirm(proof?: Proof) {
        setBusy(true);
        setMessage("");
        try {
            const result = await apiFetch<{ purchased: boolean }>(`${checkout}/confirm`, {
                method: "POST", headers: { "X-Orbix-Educator": "1" }, body: JSON.stringify({ proof }),
            });
            setStatus(current => current && { ...current, purchased: result.purchased, pending: !result.purchased });
            if (!result.purchased) setMessage("Payment is awaiting confirmation. Check again shortly.");
        } catch (error) {
            showError(error);
        } finally {
            setBusy(false);
        }
    }

    async function buy() {
        if (busy || pricePaise === undefined) return;
        setBusy(true);
        setMessage("");
        setSignIn(false);
        try {
            const expectedPricePaise = status?.pendingPricePaise ?? pricePaise;
            const order = await apiFetch<Order>(checkout, { method: "POST", headers: { "X-Orbix-Educator": "1" },
                body: JSON.stringify({ expectedPricePaise }) });
            if (order.purchased) {
                setStatus(current => current && { ...current, purchased: true, pending: false });
                setBusy(false);
                return;
            }
            setStatus(current => current && { ...current, pending: true, pendingPricePaise: order.amount });
            const Razorpay = await loadGateway();
            new Razorpay({
                key: order.key, order_id: order.orderId, amount: order.amount, currency: "INR", name: "Orbix",
                description: "Notes Marketplace",
                handler: proof => { void confirm(proof); },
                modal: { ondismiss: () => setBusy(false) },
            }).open();
        } catch (error) {
            showError(error);
            setBusy(false);
        }
    }

    if (status?.purchased) return <a className={action} href={buildApiUrl(`${endpoint}/download`)} download>Download purchased note</a>;
    return <div className="space-y-2">
        {status && !status.refunded && pricePaise !== undefined && <p className="text-sm font-semibold">{notePurchasePrompt}</p>}
        {status?.refunded ? <p className="text-sm text-neutral-700">Payment refunded.</p> : status?.enabled ? (
            <div className="flex flex-wrap gap-3">
                {pricePaise !== undefined && <button type="button" className={action} disabled={busy} onClick={() => void buy()}>
                    {busy ? "Please wait…" : status.pending ? `Continue checkout · ${notePrice.format((status.pendingPricePaise ?? pricePaise) / 100)}` : "Buy note"}
                </button>}
                {status.pending && <button type="button" className="text-sm font-semibold underline underline-offset-4 disabled:opacity-60" disabled={busy}
                    onClick={() => void confirm()}>Check payment</button>}
            </div>
        ) : status && pricePaise !== undefined && <p className="text-sm text-neutral-700">Checkout is currently unavailable.</p>}
        {signIn && <Link className="block text-sm font-bold underline" to={`/auth/signin?redirect=${encodeURIComponent(notePublicPath(id))}`}>Sign in with a Personal account to buy this note</Link>}
        {message && <p className="text-sm" role="status">{message}</p>}
    </div>;
}
