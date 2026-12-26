const mongoose = require("mongoose");

// One row per (follow-up, scheduled time). The unique index is what
// guarantees a reminder can never be sent twice, even with several
// server instances or after a restart.
const followUpReminderSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        leadId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Lead",
            required: true,
        },
        followUpId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
        },

        // The follow-up date this reminder is for. A reschedule changes the
        // date, which naturally produces a new reminder for the new time.
        scheduledFor: {
            type: Date,
            required: true,
        },

        status: {
            type: String,
            enum: ["pending", "processing", "sent", "failed", "skipped", "cancelled"],
            default: "processing",
            index: true,
        },

        attempts: { type: Number, default: 0 },
        retryAfter: { type: Date, default: null },
        sentAt: { type: Date, default: null },
        messageId: { type: String, default: "" },
        reason: { type: String, default: "" },
    },
    { timestamps: true }
);

followUpReminderSchema.index(
    { leadId: 1, followUpId: 1, scheduledFor: 1 },
    { unique: true }
);
followUpReminderSchema.index({ status: 1, retryAfter: 1 });

module.exports = mongoose.model("FollowUpReminder", followUpReminderSchema);
