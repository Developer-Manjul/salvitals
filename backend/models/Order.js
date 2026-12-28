const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        orderType: {
            type: String,
            enum: ["subscription", "addon"],
            default: "subscription",
            index: true,
        },

        planId: {
            type: String,
            required: true,
        },

        planName: {
            type: String,
            default: "",
        },

       addonType: {
            type: String,
            enum: [
                "",
                "whatsapp_leads",
                "contacts",
                "ai_chat",
                "pharmacy_invoice",
                ],
            default: "",
            index: true,
        },

        addonName: {
            type: String,
            default: "",
        },

        addons: {
            type: [
                {
                    addonType: {
                        type: String,
                        enum: [
                        "whatsapp_leads",
                        "contacts",
                        "ai_chat",
                        "pharmacy_invoice",
                    ],
                        required: true,
                    },
                    quantity: {
                        type: Number,
                        default: 1,
                    },
                    unitPrice: {
                        type: Number,
                        default: 0,
                    },
                    quota: {
                        type: Number,
                        default: 0,
                    },
                    amount: {
                        type: Number,
                        default: 0,
                    },
                },
            ],
            default: [],
        },

        addonMonths: {
            type: Number,
            default: 0,
        },

        addonUnitPrice: {
            type: Number,
            default: 0,
        },

        addonQuota: {
            type: Number,
            default: 0,
        },

        addonQuotaUsed: {
            type: Number,
            default: 0,
        },

        addonStartsAt: {
            type: Date,
            default: null,
        },

        addonExpiresAt: {
            type: Date,
            default: null,
        },

        amount: {
            type: Number,
            default: 0,
        },

        amountInINR: {
        type: Number,
        default: 0,
    },

        planAmount: {
            type: Number,
            default: 0,
        },

        // Voucher / Coupon discount
        voucherCode: {
            type: String,
            trim: true,
            uppercase: true,
            default: "",
        },

        voucherDiscount: {
            type: Number,
            default: 0,
            min: 0,
        },

        setupFee: {
            type: Number,
            default: 0,
        },

        tax: {
            type: Number,
            default: 0,
        },

        currency: {
            type: String,
            default: "INR",
        },

        period: {
            type: Number,
            default: 1,
        },

        periodLabel: {
            type: String,
            default: "",
        },

        invoiceNumber: {
            type: String,
            default: "",
            index: true,
        },

        paymentStatus: {
            type: String,
            enum: [
                "pending",
                "paid",
                "failed",
            ],
            default: "pending",
            index: true,
        },

        addonActivationStatus: {
            type: String,
            enum: ["pending", "activated"],
            default: "pending",
        },

        razorpayOrderId: {
            type: String,
            default: "",
            index: true,
        },

        razorpayPaymentId: {
            type: String,
            default: "",
        },

        razorpaySignature: {
            type: String,
            default: "",
        },

                // AutoPay / recurring billing
        isAutoRenewal: {
            type: Boolean,
            default: false,
            index: true,
        },

        razorpaySubscriptionId: {
            type: String,
            trim: true,
            default: "",
            index: true,
        },

        // Short lock so the browser verify and the webhook cannot both
        // activate the same single-checkout order.
        // Set once this order's free WhatsApp credits were added.
        whatsappFreeGranted: {
            type: Boolean,
            default: false,
        },

        settlementLockedAt: {
            type: Date,
            default: null,
        },

        billingPeriodStart: {
            type: Date,
            default: null,
        },

        billingPeriodEnd: {
            type: Date,
            default: null,
        },

        invoiceEmailSentAt: {
            type: Date,
            default: null,
        },

        invoiceEmailError: {
            type: String,
            default: "",
        },

        country: {
            type: String,
            default: "",
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model(
    "Order",
    orderSchema
);