// Decides what to do with a Razorpay subscription already stored on a
// workspace when a new AutoPay authorization is requested. Nothing here
// cancels or deletes anything at Razorpay.
//
//   already   - mandate is authorized; reuse it
//   resume    - authorization was never completed and the amount matches
//   supersede - safe to create a new subscription; the old id is kept in
//               subscription.previousRazorpaySubscriptionIds
//   clear     - finished subscription; create a new one
//   block     - could still charge the customer, so do not create another

const planExistingSubscription = ({ status, amountMatches }) => {
    const value = String(status || "").toLowerCase();

    if (["active", "authenticated"].includes(value)) {
        return { action: "already" };
    }

    if (value === "created") {
        // Never authorized, so it can not charge anyone.
        return amountMatches
            ? { action: "resume" }
            : { action: "supersede", reason: "unauthorized-amount-mismatch" };
    }

    if (["halted", "paused"].includes(value)) {
        // Charging has stopped; a replacement is safe.
        return { action: "supersede", reason: value };
    }

    if (["cancelled", "completed", "expired"].includes(value)) {
        return { action: "clear" };
    }

    if (value === "pending") {
        return {
            action: "block",
            message:
                "The existing AutoPay subscription has a payment in progress. Please try again after Razorpay finishes processing it.",
        };
    }

    return {
        action: "block",
        message:
            "The existing AutoPay status could not be confirmed. Please contact support before creating another subscription.",
    };
};

module.exports = { planExistingSubscription };
