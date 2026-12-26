const mongoose = require("mongoose");

const leadSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        name: {
            type: String,
            required: true,
            trim: true,
        },

        email: {
            type: String,
            trim: true,
            default: "",
        },

        phone: {
            type: String,
            required: true,
            trim: true,
        },

        whatsappOptIn: {
            type: Boolean,
            default: false,
        },

        whatsappOptInAt: {
            type: Date,
            default: null,
        },

        whatsappOptInSource: {
            type: String,
            trim: true,
            default: "",
        },

        source: {
            type: String,
            required: true,
            trim: true,
            default: "Manual",
        },

        service: {
            type: String,
            trim: true,
            default: "",
        },

        whatsappConversationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "MetaConversation",
            default: null,
            index: true,
        },

        owner: {
            type: String,
            trim: true,
            default: "",
        },

        stage: {
            type: String,
            trim: true,
            default: "New",
        },

        preferredDoctor: {
            type: String,
            trim: true,
            default: "",
        },

        landingPage: {
            type: String,
            trim: true,
            default: "",
        },

        pageUrl: {
            type: String,
            trim: true,
            default: "",
        },

        utmSource: {
            type: String,
            trim: true,
            default: "",
        },

        utmMedium: {
            type: String,
            trim: true,
            default: "",
        },

        utmCampaign: {
            type: String,
            trim: true,
            default: "",
        },

        utmTerm: {
            type: String,
            trim: true,
            default: "",
        },

        utmContent: {
            type: String,
            trim: true,
            default: "",
        },

        ipAddress: {
            type: String,
            trim: true,
            default: "",
        },

        firstNote: {
            type: String,
            trim: true,
            default: "",
        },

        /* =========================================
           META LEAD DATA
        ========================================== */

        metaLeadId: {
            type: String,
            default: "",
        },

        metaPageId: {
            type: String,
            default: "",
        },

        metaFormId: {
            type: String,
            default: "",
        },

        metaAdId: {
            type: String,
            default: "",
        },

        metaCampaignId: {
            type: String,
            default: "",
        },

        /* =========================================
           GOOGLE ADS LEAD DATA
        ========================================== */

        googleLeadId: {
            type: String,
            default: "",
        },

        googleCustomerId: {
            type: String,
            default: "",
        },

        googleCampaignId: {
            type: String,
            default: "",
        },

        googleAdGroupId: {
            type: String,
            default: "",
        },

        googleAdId: {
            type: String,
            default: "",
        },

        googleAssetId: {
            type: String,
            default: "",
        },

        googleGclid: {
            type: String,
            default: "",
        },

        /* =========================================
           NOTES
        ========================================== */

        notes: {
            type: [
                {
                    text: {
                        type: String,
                        trim: true,
                    },

                    userName: {
                        type: String,
                        trim: true,
                        default: "",
                    },

                    createdAt: {
                        type: Date,
                        default: Date.now,
                    },

                    editHistory: {
                        type: [
                            {
                                oldText: {
                                    type: String,
                                    trim: true,
                                    default: "",
                                },

                                newText: {
                                    type: String,
                                    trim: true,
                                    default: "",
                                },

                                editedBy: {
                                    type: String,
                                    trim: true,
                                    default: "",
                                },

                                editedAt: {
                                    type: Date,
                                    default: Date.now,
                                },
                            },
                        ],

                        default: [],
                    },
                },
            ],

            default: [],
        },

        /* =========================================
           AI CHAT DOCUMENTS (reference only; the
           file itself lives in private storage)
        ========================================== */

        aiDocuments: {
            type: [
                {
                    documentId: {
                        type: mongoose.Schema.Types.ObjectId,
                        ref: "AIDocument",
                    },
                    name: { type: String, trim: true, default: "" },
                    mimeType: { type: String, default: "" },
                    size: { type: Number, default: 0 },
                    summary: { type: String, default: "" },
                    uploadedAt: { type: Date, default: Date.now },
                },
            ],
            default: [],
        },

        /* =========================================
           FOLLOW UPS
        ========================================== */

        followUps: {
            type: [
                {
                    date: {
                        type: Date,
                        required: true,
                    },

                    note: {
                        type: String,
                        trim: true,
                        default: "",
                    },

                    purpose: {
                        type: String,
                        trim: true,
                        default: "",
                    },

                    channel: {
                        type: String,
                        trim: true,
                        default: "Call",
                    },

                    assignedTo: {
                        type: String,
                        trim: true,
                        default: "",
                    },

                    priority: {
                        type: String,
                        trim: true,
                        enum: [
                            "Low",
                            "Medium",
                            "High",
                        ],
                        default: "Medium",
                    },

                    reminder: {
                        type: Boolean,
                        default: true,
                    },

                    repeatWeekly: {
                        type: Boolean,
                        default: false,
                    },

                    /* =========================================
                       FOLLOW-UP STATUS
                    ========================================== */

                    status: {
                        type: String,
                        trim: true,

                        enum: [
                            "Scheduled",
                            "Call attempted",
                            "No answer",
                            "Rescheduled",
                            "Converted",
                            "Treatment completed",
                            "Changed mind",
                            "Not interested",
                            "Completed",
                        ],

                        default: "Scheduled",
                    },

                    /* =========================================
                       ATTEMPTS & HISTORY
                    ========================================== */

                    attemptCount: {
                        type: Number,
                        default: 0,
                        min: 0,
                        max: 3,
                    },

                    completedAt: {
                        type: Date,
                        default: null,
                    },

                    attempts: {
                        type: [
                            {
                                attemptNumber: {
                                    type: Number,
                                    required: true,
                                    min: 1,
                                    max: 3,
                                },

                                outcome: {
                                    type: String,
                                    required: true,
                                    trim: true,
                                },

                                // When the follow-up was due for this attempt.
                                scheduledFor: {
                                    type: Date,
                                    default: null,
                                },

                                // Next follow-up set by this attempt, if any.
                                nextScheduledFor: {
                                    type: Date,
                                    default: null,
                                },

                                recordedAt: {
                                    type: Date,
                                    default: Date.now,
                                },

                                handledById: {
                                    type: mongoose.Schema.Types.ObjectId,
                                    ref: "User",
                                    default: null,
                                },

                                handledByName: {
                                    type: String,
                                    trim: true,
                                    default: "",
                                },
                            },
                        ],

                        default: [],
                    },

                    reschedules: {
                        type: [
                            {
                                previousDate: {
                                    type: Date,
                                    default: null,
                                },

                                newDate: {
                                    type: Date,
                                    required: true,
                                },

                                changedAt: {
                                    type: Date,
                                    default: Date.now,
                                },

                                changedById: {
                                    type: mongoose.Schema.Types.ObjectId,
                                    ref: "User",
                                    default: null,
                                },

                                changedByName: {
                                    type: String,
                                    trim: true,
                                    default: "",
                                },
                            },
                        ],

                        default: [],
                    },

                    createdAt: {
                        type: Date,
                        default: Date.now,
                    },
                },
            ],

            default: [],
        },
    },

    {
        timestamps: true,
    }
);

// Used by the follow-up WhatsApp reminder scheduler.
leadSchema.index({ "followUps.date": 1 });

/* =========================================
   META LEAD DUPLICATE PROTECTION
========================================= */

leadSchema.index(
    {
        userId: 1,
        metaLeadId: 1,
    },
    {
        unique: true,

        partialFilterExpression: {
            metaLeadId: {
                $type: "string",
                $ne: "",
            },
        },
    }
);

/* =========================================
   GOOGLE ADS LEAD DUPLICATE PROTECTION
========================================= */

leadSchema.index(
    {
        userId: 1,
        googleLeadId: 1,
    },
    {
        unique: true,

        partialFilterExpression: {
            googleLeadId: {
                $type: "string",
                $ne: "",
            },
        },
    }
);

leadSchema.index(
    { userId: 1, whatsappConversationId: 1 },
    {
        unique: true,
        partialFilterExpression: {
            whatsappConversationId: { $type: "objectId" },
        },
    }
);

/* =========================================
   EXPORT MODEL
========================================= */

module.exports = mongoose.model(
    "Lead",
    leadSchema
);