// Single place that decides whether a workspace's subscription has expired.
// Statuses follow User.subscription.status: none | active | expired | cancelled.
// "none" with no plan history is a workspace that never subscribed. It is
// not "expired" (noPlan: true instead): paid API routes stay blocked for it,
// while billing, payment and auth routes stay open so it can pick a plan.

const User = require("../models/User");
const Order = require("../models/Order");
const { getWorkspaceContext } = require("./workspace");

const toTime = (value) => {
    if (!value) return null;
    const time = new Date(value).getTime();
    return Number.isFinite(time) ? time : null;
};

const isSubscriptionActive = (subscription, now = Date.now()) => {
    const expiresAt = toTime(subscription?.expiresAt);

    return (
        String(subscription?.status || "").toLowerCase() === "active" &&
        expiresAt !== null &&
        expiresAt > now
    );
};

const hadSubscription = (subscription) =>
    Boolean(
        subscription?.planId ||
        subscription?.expiresAt ||
        subscription?.startedAt
    );

// Pure check on an owner document. Admin accounts are exempt.
const evaluateSubscription = (owner, now = Date.now()) => {
    const subscription = owner?.subscription || {};

    if (owner?.role === "admin") {
        return { expired: false, exempt: true };
    }

    if (isSubscriptionActive(subscription, now)) {
        const msLeft = toTime(subscription.expiresAt) - now;

        return {
            expired: false,
            active: true,
            planId: subscription.planId || "",
            planName: subscription.planName || "",
            expiresAt: subscription.expiresAt,
            daysRemaining: Math.ceil(msLeft / (1000 * 60 * 60 * 24)),
        };
    }

    // Never bought a plan: not "expired", but the workspace only gets plan
    // selection until a plan is bought.
    if (!hadSubscription(subscription)) {
        return { expired: false, noPlan: true };
    }

    return {
        expired: true,
        status: String(subscription.status || "expired").toLowerCase(),
        planId: subscription.planId || "",
        planName: subscription.planName || "",
        expiresAt: subscription.expiresAt || null,
    };
};

// Same recovery rule as billing: a paid subscription order that is still
// within its period means access should be restored.
const recoverFromPaidOrder = async (ownerId) => {
    const { buildSubscriptionFromOrder } = require("../controllers/billingController");

    const latestPaidOrder = await Order.findOne({
        userId: ownerId,
        paymentStatus: "paid",
        $or: [
            { orderType: "subscription" },
            { orderType: { $exists: false } },
            { orderType: null },
            { orderType: "" },
        ],
    })
        .sort({ createdAt: -1 })
        .lean();

    const recovered = buildSubscriptionFromOrder(latestPaidOrder);

    if (!recovered) return false;

    await User.findByIdAndUpdate(ownerId, {
        $set: { subscription: recovered },
    });

    return true;
};

const getWorkspaceSubscriptionAccess = async (ownerId) => {
    let owner = await User.findById(ownerId)
        .select("role subscription")
        .lean();

    if (!owner) return { expired: false };

    let result = evaluateSubscription(owner);

    if ((result.expired || result.noPlan) && (await recoverFromPaidOrder(ownerId))) {
        owner = await User.findById(ownerId).select("role subscription").lean();
        result = evaluateSubscription(owner);
    }

    return result;
};

// For background work (automatic WhatsApp messages, reminders, ...): true
// while the workspace has an active plan. Expired or never-bought workspaces
// get false and the work simply does not run; renewing turns it back on.
// A lookup failure never blocks anything.
const isWorkspacePlanActive = async (ownerId) => {
    try {
        const access = await getWorkspaceSubscriptionAccess(ownerId);

        return !access.expired && !access.noPlan;
    } catch (error) {
        console.error("PLAN ACTIVE CHECK ERROR:", error.message);
        return true;
    }
};

// Blocks paid API routes for workspaces with an expired subscription.
// Requests without a valid token fall through so controllers keep returning
// their own 401 responses.
const requireActiveSubscription = async (req, res, next) => {
    try {
        if (req.method === "OPTIONS") return next();

        const context = await getWorkspaceContext(req);

        if (!context) return next();

        if (context.user?.role === "admin") return next();

        const access = await getWorkspaceSubscriptionAccess(
            context.workspaceOwnerId
        );

        if (access.noPlan) {
            return res.status(403).json({
                success: false,
                code: "SUBSCRIPTION_REQUIRED",
                message: "Please choose a plan to continue.",
            });
        }

        if (!access.expired) return next();

        return res.status(403).json({
            success: false,
            code: "SUBSCRIPTION_EXPIRED",
            message:
                "Your subscription has expired. Renew your plan to continue.",
            subscription: {
                planId: access.planId,
                planName: access.planName,
                expiresAt: access.expiresAt,
            },
        });
    } catch (error) {
        console.error("SUBSCRIPTION GUARD ERROR:", error);
        return next();
    }
};

module.exports = {
    evaluateSubscription,
    getWorkspaceSubscriptionAccess,
    isWorkspacePlanActive,
    requireActiveSubscription,
};
