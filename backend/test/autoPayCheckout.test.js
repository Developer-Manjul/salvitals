const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const {
    planCombinedAutoPay,
    verifySubscriptionSignature,
    validateCombinedPayment,
} = require("../utils/autoPayCheckout");

const base = { currency: "INR", months: 1, originalPlanAmount: 2453, totalAmount: 2539.36 };

test("recurring amount is the original price + GST, not today's discounted total", () => {
    const plan = planCombinedAutoPay({ ...base, totalAmount: 1000 }); // coupon cart
    assert.equal(plan.eligible, true);
    assert.equal(plan.recurringAmount, 2894.54);
    assert.equal(plan.upfrontPaise, 100000);
});

test("setup fee / extras are paid upfront, recurring excludes them", () => {
    const plan = planCombinedAutoPay({ ...base, originalPlanAmount: 1453, totalAmount: 2539.36 });
    assert.equal(plan.recurringAmount, 1714.54);
    assert.equal(plan.upfrontPaise, 253936);
});

test("recurring add-ons are included in the AutoPay amount", () => {
    const plan = planCombinedAutoPay({
        ...base,
        months: 3,
        addons: [{ addonType: "whatsapp_leads", quantity: 1, unitPrice: 100 }],
    });
    assert.equal(plan.subtotal, 2453 + 300);
    assert.equal(plan.totalCount, 40);
});

test("falls back for USD, existing AutoPay and odd add-on quantity", () => {
    assert.equal(planCombinedAutoPay({ ...base, currency: "USD" }).eligible, false);
    assert.equal(planCombinedAutoPay({ ...base, hasExistingAutoPay: true }).eligible, false);
    assert.equal(
        planCombinedAutoPay({
            ...base,
            addons: [{ addonType: "whatsapp_leads", quantity: 2, unitPrice: 100 }],
        }).eligible,
        false
    );
});

test("signature check is payment|subscription", () => {
    const secret = "s3cret";
    const signature = crypto.createHmac("sha256", secret).update("pay_1|sub_1").digest("hex");
    assert.equal(verifySubscriptionSignature({ paymentId: "pay_1", subscriptionId: "sub_1", signature, secret }), true);
    assert.equal(verifySubscriptionSignature({ paymentId: "pay_2", subscriptionId: "sub_1", signature, secret }), false);
    assert.equal(verifySubscriptionSignature({ paymentId: "pay_1", subscriptionId: "sub_1", signature: "zz", secret }), false);
});

test("payment is validated against Razorpay's own data", () => {
    const order = { _id: "o1", userId: "u1", amount: 2539.36, currency: "INR" };
    const payment = { status: "captured", amount: 253936, currency: "INR" };
    const subscription = { id: "sub_1", status: "authenticated", notes: { orderId: "o1", userId: "u1" } };
    const run = (p, s) => validateCombinedPayment({ order, payment: p, subscription: s, subscriptionId: "sub_1" });
    assert.equal(run(payment, subscription).ok, true);
    assert.equal(run({ ...payment, amount: 100 }, subscription).reason, "amount_mismatch");
    assert.equal(run({ ...payment, status: "failed" }, subscription).reason, "payment_not_captured");
    assert.equal(run(payment, { ...subscription, status: "created" }).reason, "mandate_not_confirmed");
    assert.equal(run(payment, { ...subscription, notes: { orderId: "x", userId: "u1" } }).reason, "order_mismatch");
});
