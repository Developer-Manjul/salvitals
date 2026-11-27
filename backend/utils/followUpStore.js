const mongoose = require("mongoose");
const Lead = require("../models/Lead");

// Loads a follow-up only if its lead belongs to the given workspace.
const findFollowUp = async (leadId, followUpId, workspaceOwnerId) => {
    if (
        !mongoose.Types.ObjectId.isValid(leadId) ||
        !mongoose.Types.ObjectId.isValid(followUpId)
    ) {
        return { statusCode: 404, error: "Follow-up not found" };
    }

    const lead = await Lead.findOne({
        _id: leadId,
        userId: workspaceOwnerId,
    });

    if (!lead) {
        return { statusCode: 404, error: "Lead not found" };
    }

    const followUp = lead.followUps.id(followUpId);

    if (!followUp) {
        return { statusCode: 404, error: "Follow-up not found" };
    }

    return { lead, followUp };
};

/*
 * Updates one follow-up atomically. The write only happens if the follow-up
 * still has the date, status and attempt count that the caller checked, so two
 * simultaneous requests cannot both record an attempt. Returns the updated
 * lead, or null if the follow-up changed in the meantime.
 */
const applyFollowUpChange = async ({ lead, followUp, changes, push }) => {
    const attemptCount = Number(followUp.attemptCount) || 0;

    const update = {
        $set: Object.fromEntries(
            Object.entries(changes).map(([field, value]) => [
                `followUps.$.${field}`,
                value,
            ])
        ),
    };

    if (push) {
        update.$push = Object.fromEntries(
            Object.entries(push).map(([field, value]) => [
                `followUps.$.${field}`,
                value,
            ])
        );
    }

    return Lead.findOneAndUpdate(
        {
            _id: lead._id,
            userId: lead.userId,
            followUps: {
                $elemMatch: {
                    _id: followUp._id,
                    date: followUp.date,
                    status:
                        followUp.status === "Scheduled"
                            ? { $in: [null, "Scheduled"] }
                            : followUp.status,
                    completedAt: followUp.completedAt || null,
                    // Older follow-ups have no attemptCount stored.
                    attemptCount: attemptCount || { $in: [null, 0] },
                },
            },
        },
        update,
        { returnDocument: "after", runValidators: true }
    );
};

module.exports = {
    findFollowUp,
    applyFollowUpChange,
};
