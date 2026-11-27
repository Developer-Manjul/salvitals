const {
    getWorkspaceContext,
    hasPermission,
} = require("../utils/workspace");

const {
    MAX_ATTEMPTS,
    getAttemptCount,
    isCompletedFollowUp,
    planOutcome,
} = require("../utils/followUpLifecycle");

const {
    findFollowUp,
    applyFollowUpChange,
} = require("../utils/followUpStore");

// Resolves the caller and the follow-up, sending the error response itself.
const loadAuthorizedFollowUp = async (req, res, permission) => {
    const context = await getWorkspaceContext(req);

    if (!context) {
        res.status(401).json({
            success: false,
            message: "Authentication required",
        });
        return null;
    }

    if (!hasPermission(context, permission)) {
        res.status(403).json({
            success: false,
            message: "You do not have permission to perform this action.",
            permission,
        });
        return null;
    }

    const result = await findFollowUp(
        req.params.id,
        req.params.followUpId,
        context.workspaceOwnerId
    );

    if (result.error) {
        res.status(result.statusCode).json({
            success: false,
            message: result.error,
        });
        return null;
    }

    return { context, ...result };
};

// POST /api/leads/:id/follow-ups/:followUpId/outcome
exports.saveFollowUpOutcome = async (req, res) => {
    try {
        const loaded = await loadAuthorizedFollowUp(
            req,
            res,
            "followups.edit"
        );

        if (!loaded) return;

        const { context, lead, followUp } = loaded;
        const { outcome, nextDate, attemptCount } = req.body || {};

        // The attempt count the user was looking at. Rejects stale screens
        // and repeated submissions.
        if (
            attemptCount !== undefined &&
            Number(attemptCount) !== getAttemptCount(followUp)
        ) {
            return res.status(409).json({
                success: false,
                message:
                    "This follow-up was already updated. Refresh and try again.",
            });
        }

        const plan = planOutcome(followUp, {
            outcome,
            nextDate,
            handledById: context.userId,
            handledByName: context.user?.name || "",
        });

        if (plan.error) {
            return res.status(plan.statusCode).json({
                success: false,
                message: plan.error,
            });
        }

        const updatedLead = await applyFollowUpChange({
            lead,
            followUp,
            changes: plan.changes,
            push: { attempts: plan.attempt },
        });

        if (!updatedLead) {
            return res.status(409).json({
                success: false,
                message:
                    "This follow-up was already updated. Refresh and try again.",
            });
        }

        return res.status(200).json({
            success: true,
            message: plan.completed
                ? "Outcome saved. Follow-up completed."
                : "Outcome saved. Next follow-up scheduled.",
            completed: plan.completed,
            followUp: updatedLead.followUps.id(req.params.followUpId),
            lead: updatedLead,
        });
    } catch (error) {
        console.error("SAVE FOLLOW-UP OUTCOME ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to save follow-up outcome",
        });
    }
};

// GET /api/leads/:id/follow-ups/:followUpId/history
exports.getFollowUpHistory = async (req, res) => {
    try {
        const loaded = await loadAuthorizedFollowUp(
            req,
            res,
            "followups.view"
        );

        if (!loaded) return;

        const { followUp } = loaded;

        return res.status(200).json({
            success: true,
            history: {
                attemptCount: getAttemptCount(followUp),
                maxAttempts: MAX_ATTEMPTS,
                completed: isCompletedFollowUp(followUp),
                completedAt: followUp.completedAt || null,
                status: followUp.status,
                scheduledFor: followUp.date,
                attempts: followUp.attempts || [],
                reschedules: followUp.reschedules || [],
            },
        });
    } catch (error) {
        console.error("GET FOLLOW-UP HISTORY ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load follow-up history",
        });
    }
};
