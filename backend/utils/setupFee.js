// The one-time Setup & Integration fee is charged on a customer's first
// purchase only. subscription.setupFeePaid is the primary record, but it can
// be missing on older accounts or after a subscription was rebuilt from an
// order, so past paid orders are checked as well.

const Order = require("../models/Order");

const hasPaidSetupFee = async (userId, subscription = {}) => {
    if (subscription?.setupFeePaid) return true;

    if (!userId) return false;

    const paidSetupOrder = await Order.exists({
        userId,
        paymentStatus: "paid",
        setupFee: { $gt: 0 },
    });

    if (paidSetupOrder) return true;

    // Any earlier paid subscription purchase means this is a renewal.
    return Boolean(
        await Order.exists({
            userId,
            paymentStatus: "paid",
            $or: [
                { orderType: "subscription" },
                { orderType: { $exists: false } },
                { orderType: null },
                { orderType: "" },
            ],
        })
    );
};

module.exports = { hasPaidSetupFee };
