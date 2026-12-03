import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { razorpayOrderId, razorpayPaymentId, razorpayRequest, validRazorpaySignature } from "./notePaymentProvider.js";

test("Razorpay verification binds callback IDs and authenticates exact webhook bytes", () => {
    const order = "order_123";
    const payment = "pay_456";
    const secret = "test-only-secret";
    const callback = `${order}|${payment}`;
    const signature = createHmac("sha256", secret).update(callback).digest("hex");
    assert.ok(razorpayOrderId(order));
    assert.ok(razorpayPaymentId(payment));
    assert.equal(razorpayPaymentId("pay_/../../orders"), false);
    assert.equal(validRazorpaySignature(callback, signature, secret), true);
    assert.equal(validRazorpaySignature("order_other|pay_456", signature, secret), false);
    assert.equal(validRazorpaySignature(callback, "00", secret), false);

    const body = Buffer.from('{ "event": "payment.captured" }');
    const webhookSignature = createHmac("sha256", secret).update(body).digest("hex");
    assert.equal(validRazorpaySignature(body, webhookSignature, secret), true);
    assert.equal(validRazorpaySignature(Buffer.from('{"event":"payment.captured"}'), webhookSignature, secret), false);
});

test("Razorpay orders send the exact INR amount in paise and a server-side credential", async t => {
    const config = { key: "rzp_test_example", secret: "test-only-secret", webhookSecret: "test-only-webhook" };
    t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
        assert.equal(url, "https://api.razorpay.com/v1/orders");
        assert.equal(options.method, "POST");
        assert.equal(options.redirect, "error");
        assert.equal(new Headers(options.headers).get("Authorization"), `Basic ${Buffer.from(`${config.key}:${config.secret}`).toString("base64")}`);
        assert.deepEqual(JSON.parse(String(options.body)), { amount: 14950, currency: "INR", partial_payment: false });
        return Response.json({ id: "order_123" });
    });
    assert.deepEqual(await razorpayRequest("/orders", config, { amount: 14950, currency: "INR", partial_payment: false }), { id: "order_123" });
});
