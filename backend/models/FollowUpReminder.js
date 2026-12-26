const mongoose = require("mongoose");

// One row per (follow-up, scheduled time). It carries the whole life of the
// reminders for that follow-up: up to 2 WhatsApp messages (the 2nd one 5
// minutes after the 1st), the lease lock that stops two server processes
// from working on it at once, and the timestamps of what was sent.
const followUpReminderSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        leadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", required: true },
        followUpId: { type: mongoose.Schema.Types.ObjectId, required: true },

        // The follow-up date this row is for. A reschedule changes the date,
        // which naturally produces a new row for the new time.
        scheduledFor: { type: Date, required: true },

        // active  = more messages may still be sent
        // done    = both messages sent
        // cancelled / skipped / failed = stopped (see `reason`)
        // pending / processing / sent = legacy values from the first version
        status: {
            type: String,
            enum: [
                "active", "done", "cancelled", "skipped", "failed",
                "pending", "processing", "sent",
            ],
            default: "active",
            index: true,
        },

        // Follow-up state when the reminder was created. If the status or
        // attempt count changes afterwards, the 2nd reminder is cancelled.
        followUpStatus: { type: String, default: "" },
        attemptSnapshot: { type: Number, default: 0 },

        // Hard cap: never more than 2 successful messages.
        messageCount: { type: Number, default: 0, min: 0, max: 2 },
        firstSentAt: { type: Date, default: null },
        secondSentAt: { type: Date, default: null },
        messageIds: { type: [String], default: [] },

        // When the next message is due (1st: the follow-up time, 2nd: 5 min
        // after the 1st was sent). null once nothing more is due.
        nextDueAt: { type: Date, default: null },

        // Lease lock + "send started" marker (idempotency across processes).
        lockedUntil: { type: Date, default: null },
        lockOwner: { type: String, default: "" },
        inFlight: { type: Number, default: 0 },

        attempts: { type: Number, default: 0 },
        reason: { type: String, default: "" },
    },
    { timestamps: true }
);

followUpReminderSchema.index(
    { leadId: 1, followUpId: 1, scheduledFor: 1 },
    { unique: true }
);
followUpReminderSchema.index({ status: 1, nextDueAt: 1 });

module.exports = mongoose.model("FollowUpReminder", followUpReminderSchema);
