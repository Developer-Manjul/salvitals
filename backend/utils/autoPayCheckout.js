const crypto = require("crypto");

// Single-checkout AutoPay: the customer pays and authorises the AutoPay
// mandate in ONE Razorpay subscription checkout. The first charge is the
// whole cart total (plan + setup fee + add-ons + GST); later charges are the
// recurring amount only.

const MIN_EXTRA_PAISE = 100; // Razorpay rejects add-on items below Rs. 1
const RECURRING_ADDONS = ["pharmacy_invoice", "whatsapp_leads"];
const TAX_RATE = 0.18; // same rate the renewal logic uses

const round2 = (value) => Math.round(Number(value) * 100) / 100;

/*
 * Decides whether this cart can use the single checkout, and works out the
 * recurring amount.
 *
 * How it works: the Razorpay subscription starts in the future (when the paid
 * period ends) at the ORIGINAL recurring price (no coupon), and today's
 * payment (whatever the customer actually owes: coupon discounts, setup fee,
 * add-ons, GST) is charged upfront as a subscription "addon" together with the
 * mandate authorisation. So coupons and renewals of an active plan both work
 * and the next AutoPay charge is never discounted.
 *
 * Anything unusual returns { eligible: false, reason } so the caller falls
 * back to the existing "pay, then authorise AutoPay" flow.
 */
function planCombinedAutoPay({
    currency,
    months,
    originalPlanAmount,
    totalAmount,
    addons = [],
    hasExistingAutoPay = false,
}) {
    const no = (reason) => ({ eligible: false, reason });

    if (String(currency).toUpperCase() !== "INR") return no("currency_not_supported");
    if (!Number.isInteger(months) || months < 1 || months > 12) return no("invalid_period");
    if (hasExistingAutoPay) return no("autopay_already_exists");

    const includedAddons = [];
    let recurringAddonsTotal = 0;

    for (const addon of addons) {
        if (!RECURRING_ADDONS.includes(addon.addonType)) continue;
        if (Number(addon.quantity) !== 1) return no("recurring_addon_quantity");
        const monthly = Number(addon.unitPrice);
        if (!Number.isFinite(monthly) || monthly < 0) return no("invalid_addon_price");
        recurringAddonsTotal += monthly * months;
        includedAddons.push({ addonType: addon.addonType, quantity: 1, monthlyAmount: monthly });
    }

    const subtotal = round2(Number(originalPlanAmount) + recurringAddonsTotal);
    const tax = round2(subtotal * TAX_RATE);
    const recurringAmount = round2(subtotal + tax);
    const recurringPaise = Math.round(recurringAmount * 100);
    const upfrontPaise = Math.round(Number(totalAmount) * 100);

    if (!Number.isFinite(recurringPaise) || recurringPaise <= 0) return no("invalid_amount");
    if (!Number.isFinite(upfrontPaise) || upfrontPaise < MIN_EXTRA_PAISE) return no("invalid_upfront_amount");

    return {
        eligible: true,
        recurringAmount,
        recurringPaise,
        subtotal,
        tax,
        upfrontPaise,
        includedAddons,
        totalCount: Math.floor(120 / months),
    };
}

function verifySubscriptionSignature({ paymentId, subscriptionId, signature, secret }) {
    if (!paymentId || !subscriptionId || !signature || !secret) return false;
    const expected = crypto
        .createHmac("sha256", secret)
        .update(`${paymentId}|${subscriptionId}`)
        .digest("hex");
    const received = Buffer.from(String(signature), "hex");
    const wanted = Buffer.from(expected, "hex");
    return received.length === wanted.length && crypto.timingSafeEqual(received, wanted);
}

// Checks what Razorpay itself says about the payment before an order is
// marked paid: the browser's word alone is never enough.
function validateCombinedPayment({ order, payment, subscription, subscriptionId }) {
    if (!payment) return { ok: false, reason: "payment_not_found" };
    if (String(payment.status || "").toLowerCase() !== "captured") {
        return { ok: false, reason: "payment_not_captured", retryable: true };
    }
    if (Math.round(Number(payment.amount)) !== Math.round(Number(order.amount) * 100)) {
        return { ok: false, reason: "amount_mismatch" };
    }
    if (String(payment.currency || "").toUpperCase() !== String(order.currency || "").toUpperCase()) {
        return { ok: false, reason: "currency_mismatch" };
    }
    if (!subscription || String(subscription.id) !== String(subscriptionId)) {
        return { ok: false, reason: "subscription_not_found" };
    }
    if (!["authenticated", "active"].includes(String(subscription.status || "").toLowerCase())) {
        return { ok: false, reason: "mandate_not_confirmed", retryable: true };
    }
    const notes = subscription.notes || {};
    if (String(notes.orderId || "") !== String(order._id) || String(notes.userId || "") !== String(order.userId)) {
        return { ok: false, reason: "order_mismatch" };
    }
    return { ok: true };
}

// A charge on a single-checkout subscription is either the first payment
// (which settles the cart order) or a later renewal.
function isFirstCharge({ initialOrder, paymentId }) {
    if (!initialOrder) return false;
    return (
        initialOrder.paymentStatus === "pending" ||
        String(initialOrder.razorpayPaymentId || "") === String(paymentId || "")
    );
}

module.exports = {
    planCombinedAutoPay,
    verifySubscriptionSignature,
    validateCombinedPayment,
    isFirstCharge,
    RECURRING_ADDONS,
};
