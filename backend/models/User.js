
const mongoose = require("mongoose");

const addonSchema = new mongoose.Schema(
    {
        enabled: {
            type: Boolean,
            default: false,
        },

        quota: {
            type: Number,
            default: 0,
        },

        used: {
            type: Number,
            default: 0,
        },

        months: {
            type: Number,
            default: 0,
        },

        unitPrice: {
            type: Number,
            default: 0,
        },

        startsAt: {
            type: Date,
            default: null,
        },

        expiresAt: {
            type: Date,
            default: null,
        },

        orderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null,
        },

        razorpayOrderId: {
            type: String,
            trim: true,
            default: "",
        },

        paymentId: {
            type: String,
            trim: true,
            default: "",
        },
    },
    {
        _id: false,
    }
);

// Separate schema for WhatsApp Lead Notifications
const whatsappLeadsSchema = new mongoose.Schema(
    {
        enabled: {
            type: Boolean,
            default: false,
        },

        // Paid add-on credits
        quota: {
            type: Number,
            default: 0,
        },

        used: {
            type: Number,
            default: 0,
        },

        // Free credits included with active CRM subscription
        freeQuota: {
            type: Number,
            default: 200,
        },

        freeUsed: {
            type: Number,
            default: 0,
        },

        // Months of paid plan that have already earned free credits
        // (200 credits per month; the first 200 are the base freeQuota).
        freeGrantedMonths: {
            type: Number,
            default: 0,
        },

        months: {
            type: Number,
            default: 0,
        },

        unitPrice: {
            type: Number,
            default: 0,
        },

        startsAt: {
            type: Date,
            default: null,
        },

        expiresAt: {
            type: Date,
            default: null,
        },

        orderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null,
        },

        razorpayOrderId: {
            type: String,
            trim: true,
            default: "",
        },

        paymentId: {
            type: String,
            trim: true,
            default: "",
        },
    },
    {
        _id: false,
    }
);

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        password: {
            type: String,
            required: true,
            minlength: 6,
        },

        clinicName: {
            type: String,
            trim: true,
            default: "",
        },

        phone: {
            type: String,
            trim: true,
            default: "",
        },

        phoneCountryCode: {
            type: String,
            trim: true,
            default: "",
        },

        emailVerified: {
            type: Boolean,
            default: false,
        },

        emailVerificationToken: {
            type: String,
            default: "",
        },

        emailVerificationExpires: {
            type: Date,
            default: null,
        },

        passwordResetToken: {
            type: String,
            default: "",
        },

        passwordResetExpires: {
            type: Date,
            default: null,
        },

        speciality: {
            type: String,
            trim: true,
            default: "",
        },

        numberOfDoctors: {
            type: String,
            trim: true,
            default: "",
        },

        displayName: {
            type: String,
            trim: true,
            default: "",
        },

        address: {
            type: String,
            trim: true,
            default: "",
        },

        gstin: {
            type: String,
            trim: true,
            uppercase: true,
            default: "",
        },

        zipCode: {
            type: String,
            trim: true,
            default: "",
        },

        website: {
            type: String,
            trim: true,
            default: "",
        },

        clinicLogo: {
            type: String,
            trim: true,
            default: "",
        },

        bankName: {
            type: String,
            trim: true,
            default: "",
        },

        accountHolderName: {
            type: String,
            trim: true,
            default: "",
        },

        accountNumber: {
            type: String,
            trim: true,
            default: "",
        },

        ifscCode: {
            type: String,
            trim: true,
            uppercase: true,
            default: "",
        },

        upiId: {
            type: String,
            trim: true,
            default: "",
        },

        accountSetupCompleted: {
            type: Boolean,
            default: false,
        },

        workspaceOwner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
            index: true,
        },

        role: {
            type: String,
            enum: ["user", "admin"],
            default: "user",
        },

        // Assigned voucher for subscription checkout
        assignedVoucher: {
            code: {
                type: String,
                trim: true,
                uppercase: true,
                default: "",
            },

            discountAmount: {
                type: Number,
                default: 500,
                min: 0,
            },

            isUsed: {
                type: Boolean,
                default: false,
            },

            assignedAt: {
                type: Date,
                default: null,
            },

            usedAt: {
                type: Date,
                default: null,
            },

            orderId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Order",
                default: null,
            },
        },

        isActive: {
            type: Boolean,
            default: true,
        },

        contactQuotaVersion: {
            type: Number,
            default: 0,
        },

        subscription: {
            planId: {
                type: String,
                trim: true,
                default: "",
            },

            planName: {
                type: String,
                trim: true,
                default: "",
            },

            status: {
                type: String,
                enum: [
                    "none",
                    "active",
                    "expired",
                    "cancelled",
                ],
                default: "none",
            },

            billingCycle: {
                type: String,
                trim: true,
                default: "monthly",
            },

            startedAt: {
                type: Date,
                default: null,
            },

            expiresAt: {
                type: Date,
                default: null,
            },

            nextBillingAt: {
                type: Date,
                default: null,
            },

            amount: {
                type: Number,
                default: 0,
            },

            currency: {
                type: String,
                trim: true,
                uppercase: true,
                default: "INR",
            },

            orderId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Order",
                default: null,
            },

            razorpayOrderId: {
                type: String,
                trim: true,
                default: "",
            },

            paymentId: {
                type: String,
                trim: true,
                default: "",
            },

            setupFeePaid: {
                type: Boolean,
                default: false,
            },

            // Razorpay AutoPay
            autoRenew: {
                type: Boolean,
                default: false,
            },

            razorpaySubscriptionId: {
                type: String,
                trim: true,
                default: "",
            },

            razorpayPlanId: {
                type: String,
                trim: true,
                default: "",
            },

            autoRenewStatus: {
                type: String,
                enum: [
                    "disabled",
                    "pending",
                    "authenticated",
                    "active",
                    "halted",
                    "cancelled",
                ],
                default: "disabled",
            },

            autoRenewAuthorizedAt: {
                type: Date,
                default: null,
            },

            lastRenewalPaymentId: {
                type: String,
                trim: true,
                default: "",
            },

            // Razorpay subscriptions replaced by a newer one. Kept for
            // reference; they are never cancelled automatically.
            previousRazorpaySubscriptionIds: {
                type: [String],
                default: [],
            },
        },

        addons: {
            // WhatsApp Lead Notifications
            whatsapp_leads: {
                type: whatsappLeadsSchema,
                default: () => ({}),
            },

            // Other add-ons remain unchanged
            contacts: {
                type: addonSchema,
                default: () => ({}),
            },

            ai_chat: {
                type: addonSchema,
                default: () => ({}),
            },

            pharmacy_invoice: {
                type: addonSchema,
                default: () => ({}),
            },
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model(
    "User",
    userSchema
);
