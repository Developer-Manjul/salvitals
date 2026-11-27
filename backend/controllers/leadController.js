const Lead = require("../models/Lead");
const Contact = require("../models/Contact");
const User = require("../models/User");
const { processNewLead } = require("../services/leadProcessingService");
const { planReschedule } = require("../utils/followUpLifecycle");
const {
    findFollowUp,
    applyFollowUpChange,
} = require("../utils/followUpStore");

const {
    getWorkspaceContext,
    hasPermission,
} = require("../utils/workspace");

const getContext = async (req) => {
    return await getWorkspaceContext(req);
};

const requirePermission = (
    context,
    permission,
    res
) => {
    if (!context) {
        res.status(401).json({
            success: false,
            message: "Authentication required",
        });

        return false;
    }

    if (!hasPermission(context, permission)) {
        res.status(403).json({
            success: false,
            message:
                "You do not have permission to perform this action.",
            permission,
        });

        return false;
    }

    return true;
};

exports.getLeads = async (req, res) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "leads.view",
                res
            )
        ) {
            return;
        }

        const leads = await Lead.find({
            userId: context.workspaceOwnerId,
        }).sort({
            createdAt: -1,
        });

        return res.status(200).json({
            success: true,
            leads,
        });
    } catch (error) {
        console.error("GET LEADS ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load leads",
        });
    }
};

exports.createLead = async (req, res) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "leads.create",
                res
            )
        ) {
            return;
        }

        const {
            name,
            email,
            phone,
            source,
            service,
            owner,
            stage,
            preferredDoctor,
            landingPage,
            pageUrl,
            utmSource,
            utmMedium,
            utmCampaign,
            utmTerm,
            utmContent,
            ipAddress,
            firstNote,
        } = req.body;

        if (!name?.trim()) {
            return res.status(400).json({
                success: false,
                message: "Lead name is required",
            });
        }

        if (!phone?.trim()) {
            return res.status(400).json({
                success: false,
                message: "Phone number is required",
            });
        }

        const lead = await Lead.create({
            userId:
                context.workspaceOwnerId,

            name: name.trim(),

            email:
                email?.trim() || "",

            phone:
                phone.trim(),

            source:
                source?.trim() || "Manual",

            service:
                service?.trim() || "",

            owner:
                owner?.trim() || "",

            stage:
                stage?.trim() || "New",

            preferredDoctor:
                preferredDoctor?.trim() || "",

            landingPage:
                landingPage?.trim() || "",

            pageUrl:
                pageUrl?.trim() || "",

            utmSource:
                utmSource?.trim() || "",

            utmMedium:
                utmMedium?.trim() || "",

            utmCampaign:
                utmCampaign?.trim() || "",

            utmTerm:
                utmTerm?.trim() || "",

            utmContent:
                utmContent?.trim() || "",

            ipAddress:
                ipAddress?.trim() || "",

            firstNote:
                firstNote?.trim() || "",
        });

        console.log(
    "MANUAL LEAD PROCESSING START:",
    String(lead._id)
);

        await processNewLeadSafely(lead, {
            sendCustomerWelcome: false,
        });

        return res.status(201).json({
            success: true,
            message:
                "Lead created successfully",
            lead,
        });
    } catch (error) {
        console.error(
            "CREATE LEAD ERROR:",
            error
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to create lead",
        });
    }
};

exports.updateLead = async (req, res) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "leads.edit",
                res
            )
        ) {
            return;
        }

        const {
            name,
            email,
            phone,
            source,
            service,
            owner,
            stage,
            preferredDoctor,
            landingPage,
            pageUrl,
            utmSource,
            utmMedium,
            utmCampaign,
            utmTerm,
            utmContent,
            ipAddress,
            firstNote,
        } = req.body;

        if (!name?.trim()) {
            return res.status(400).json({
                success: false,
                message:
                    "Lead name is required",
            });
        }

        if (!phone?.trim()) {
            return res.status(400).json({
                success: false,
                message:
                    "Phone number is required",
            });
        }

        const lead =
            await Lead.findOneAndUpdate(
                {
                    _id: req.params.id,
                    userId:
                        context.workspaceOwnerId,
                },
                {
                    name: name.trim(),

                    email:
                        email?.trim() || "",

                    phone:
                        phone.trim(),

                    source:
                        source?.trim() ||
                        "Manual",

                    service:
                        service?.trim() || "",

                    owner:
                        owner?.trim() || "",

                    stage:
                        stage?.trim() || "New",

                    preferredDoctor:
                        preferredDoctor?.trim() ||
                        "",

                    landingPage:
                        landingPage?.trim() ||
                        "",

                    pageUrl:
                        pageUrl?.trim() || "",

                    utmSource:
                        utmSource?.trim() || "",

                    utmMedium:
                        utmMedium?.trim() || "",

                    utmCampaign:
                        utmCampaign?.trim() || "",

                    utmTerm:
                        utmTerm?.trim() || "",

                    utmContent:
                        utmContent?.trim() || "",

                    ipAddress:
                        ipAddress?.trim() || "",

                    firstNote:
                        firstNote?.trim() || "",
                },
                {
                    new: true,
                    runValidators: true,
                }
            );

        if (!lead) {
            return res.status(404).json({
                success: false,
                message:
                    "Lead not found",
            });
        }

        const updatedStage =
            String(stage || lead.stage || "")
                .toLowerCase()
                .replace(/[_-]+/g, " ")
                .replace(/\s+/g, " ")
                .trim();

        if (
            updatedStage === "junk" ||
            updatedStage === "junk lead"
        ) {
            await Contact.updateMany(
                {
                    userId:
                        context.workspaceOwnerId,
                    leadId: lead._id,
                    deletedAt: null,
                },
                {
                    $set: {
                        deletedAt: new Date(),
                    },
                }
            );
        }

        return res.status(200).json({
            success: true,
            message:
                "Lead updated successfully",
            lead,
        });
    } catch (error) {
        console.error(
            "UPDATE LEAD ERROR:",
            error
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to update lead",
        });
    }
};

exports.deleteLead = async (req, res) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "leads.delete",
                res
            )
        ) {
            return;
        }

        const lead =
            await Lead.findOneAndDelete({
                _id: req.params.id,
                userId:
                    context.workspaceOwnerId,
            });

        if (!lead) {
            return res.status(404).json({
                success: false,
                message:
                    "Lead not found",
            });
        }

        return res.status(200).json({
            success: true,
            message:
                "Lead deleted successfully",
        });
    } catch (error) {
        console.error(
            "DELETE LEAD ERROR:",
            error
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to delete lead",
        });
    }
};

exports.getLead = async (req, res) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "leads.view",
                res
            )
        ) {
            return;
        }

        const lead = await Lead.findOne({
            _id: req.params.id,
            userId:
                context.workspaceOwnerId,
        });

        if (!lead) {
            return res.status(404).json({
                success: false,
                message:
                    "Lead not found",
            });
        }

        return res.status(200).json({
            success: true,
            lead,
        });
    } catch (error) {
        console.error(
            "GET LEAD ERROR:",
            error
        );

        return res.status(404).json({
            success: false,
            message:
                "Lead not found",
        });
    }
};

exports.addLeadNote = async (req, res) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "leads.edit",
                res
            )
        ) {
            return;
        }

        const text = String(
            req.body?.text || ""
        ).trim();

        if (!text) {
            return res.status(400).json({
                success: false,
                message:
                    "Note is required",
            });
        }

        const lead =
            await Lead.findOneAndUpdate(
                {
                    _id: req.params.id,
                    userId:
                        context.workspaceOwnerId,
                },
                {
                    $push: {
                        notes: {
                            text,

                            userName:
                                String(
                                    req.body
                                        ?.userName ||
                                        ""
                                ).trim(),

                            editHistory: [],
                        },
                    },
                },
                {
                    new: true,
                    runValidators: true,
                }
            );

        if (!lead) {
            return res.status(404).json({
                success: false,
                message:
                    "Lead not found",
            });
        }

        return res.status(201).json({
            success: true,
            lead,
        });
    } catch (error) {
        console.error(
            "ADD LEAD NOTE ERROR:",
            error
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to add note",
        });
    }
};

exports.updateLeadNote = async (
    req,
    res
) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "leads.edit",
                res
            )
        ) {
            return;
        }

        const text = String(
            req.body?.text || ""
        ).trim();

        if (!text) {
            return res.status(400).json({
                success: false,
                message:
                    "Note is required",
            });
        }

        const lead = await Lead.findOne({
            _id: req.params.id,
            userId:
                context.workspaceOwnerId,
        });

        if (!lead) {
            return res.status(404).json({
                success: false,
                message:
                    "Lead not found",
            });
        }

        const note = lead.notes.id(
            req.params.noteId
        );

        if (!note) {
            return res.status(404).json({
                success: false,
                message:
                    "Note not found",
            });
        }

        const oldText = String(
            note.text || ""
        ).trim();

        if (oldText === text) {
            return res.status(400).json({
                success: false,
                message:
                    "No changes made to note",
            });
        }

        if (!Array.isArray(
            note.editHistory
        )) {
            note.editHistory = [];
        }

        note.editHistory.push({
            oldText,
            newText: text,

            editedBy: String(
                req.body?.userName ||
                    context?.user?.name ||
                    ""
            ).trim(),

            editedAt: new Date(),
        });

        note.text = text;

        await lead.save();

        return res.status(200).json({
            success: true,
            message:
                "Note updated successfully",
            lead,
        });
    } catch (error) {
        console.error(
            "UPDATE LEAD NOTE ERROR:",
            error
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to update note",
        });
    }
};

exports.addLeadFollowUp = async (
    req,
    res
) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "followups.create",
                res
            )
        ) {
            return;
        }

        const date = new Date(
            req.body?.date
        );

        if (Number.isNaN(
            date.getTime()
        )) {
            return res.status(400).json({
                success: false,
                message:
                    "Follow-up date is required",
            });
        }

        const purpose = String(
            req.body?.purpose || ""
        ).trim();

        const channel = String(
            req.body?.channel || "Call"
        ).trim();

        const assignedTo = String(
            req.body?.assignedTo || ""
        ).trim();

        const priority = String(
            req.body?.priority || "Medium"
        ).trim();

        const note = String(
            req.body?.note || ""
        ).trim();

        const reminder =
            req.body?.reminder !== false;

        const repeatWeekly =
            req.body?.repeatWeekly === true;

        const allowedPriorities = [
            "Low",
            "Medium",
            "High",
        ];

        const allowedChannels = [
            "Call",
            "WhatsApp",
            "Email",
            "In person",
        ];

        const finalPriority =
            allowedPriorities.includes(
                priority
            )
                ? priority
                : "Medium";

        const finalChannel =
            allowedChannels.includes(
                channel
            )
                ? channel
                : "Call";

        const lead =
            await Lead.findOneAndUpdate(
                {
                    _id: req.params.id,
                    userId:
                        context.workspaceOwnerId,
                },
                {
                    $push: {
                        followUps: {
                            date,
                            note,
                            purpose,

                            channel:
                                finalChannel,

                            assignedTo,

                            priority:
                                finalPriority,

                            reminder,

                            repeatWeekly,

                            status:
                                "Scheduled",
                        },
                    },
                },
                {
                    new: true,
                    runValidators: true,
                }
            );

        if (!lead) {
            return res.status(404).json({
                success: false,
                message:
                    "Lead not found",
            });
        }

        return res.status(201).json({
            success: true,
            message:
                "Follow-up scheduled successfully",
            lead,
        });
    } catch (error) {
        console.error(
            "ADD LEAD FOLLOW-UP ERROR:",
            error
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to schedule follow-up",
        });
    }
};

/*
|--------------------------------------------------------------------------
| UPDATE / RESCHEDULE FOLLOW-UP
|--------------------------------------------------------------------------
|
| Edits follow-up details. A changed date is a reschedule and is added to
| the reschedule history. Outcomes and completion are only recorded through
| POST /:id/follow-ups/:followUpId/outcome (see followUpController).
|
*/

exports.updateLeadFollowUp = async (
    req,
    res
) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "followups.edit",
                res
            )
        ) {
            return;
        }

        const { lead, followUp, error, statusCode } =
            await findFollowUp(
                req.params.id,
                req.params.followUpId,
                context.workspaceOwnerId
            );

        if (error) {
            return res.status(statusCode).json({
                success: false,
                message: error,
            });
        }

        const body = req.body || {};

        if (
            body.status !== undefined &&
            String(body.status).trim() !== followUp.status
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "Record a follow-up outcome to change its status.",
            });
        }

        const changes = {};
        let reschedule = null;

        if (body.date !== undefined) {
            const plan = planReschedule(followUp, {
                date: body.date,
                changedById: context.userId,
                changedByName: context.user?.name || "",
            });

            if (plan.error) {
                return res.status(plan.statusCode).json({
                    success: false,
                    message: plan.error,
                });
            }

            if (!plan.unchanged) {
                Object.assign(changes, plan.changes);
                reschedule = plan.reschedule;
            }
        }

        ["purpose", "assignedTo", "note"].forEach((field) => {
            if (body[field] !== undefined) {
                changes[field] = String(body[field] || "").trim();
            }
        });

        if (body.channel !== undefined) {
            const channel = String(body.channel || "Call").trim();

            if (
                ["Call", "WhatsApp", "Email", "In person"].includes(
                    channel
                )
            ) {
                changes.channel = channel;
            }
        }

        if (body.priority !== undefined) {
            const priority = String(body.priority || "").trim();

            if (["Low", "Medium", "High"].includes(priority)) {
                changes.priority = priority;
            }
        }

        ["reminder", "repeatWeekly"].forEach((field) => {
            if (body[field] !== undefined) {
                changes[field] = body[field] === true;
            }
        });

        let updatedLead = lead;

        if (Object.keys(changes).length > 0) {
            updatedLead = await applyFollowUpChange({
                lead,
                followUp,
                changes,
                push: reschedule ? { reschedules: reschedule } : null,
            });
        }

        if (!updatedLead) {
            return res.status(409).json({
                success: false,
                message:
                    "This follow-up was changed by someone else. Refresh and try again.",
            });
        }

        return res.status(200).json({
            success: true,

            message: reschedule
                ? "Follow-up rescheduled successfully"
                : "Follow-up updated successfully",

            followUp: updatedLead.followUps.id(
                req.params.followUpId
            ),

            lead: updatedLead,
        });
    } catch (error) {
        console.error(
            "UPDATE LEAD FOLLOW-UP ERROR:",
            error
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to update follow-up",
        });
    }
};

exports.deleteLeadFollowUp = async (
    req,
    res
) => {
    try {
        const context = await getContext(req);

        if (
            !requirePermission(
                context,
                "followups.delete",
                res
            )
        ) {
            return;
        }

        const lead = await Lead.findOne({
            _id: req.params.id,
            userId:
                context.workspaceOwnerId,
        });

        if (!lead) {
            return res.status(404).json({
                success: false,
                message:
                    "Lead not found",
            });
        }

        const followUp =
            lead.followUps.id(
                req.params.followUpId
            );

        if (!followUp) {
            return res.status(404).json({
                success: false,
                message:
                    "Follow-up not found",
            });
        }

        followUp.deleteOne();

        await lead.save();

        return res.status(200).json({
            success: true,
            message:
                "Follow-up deleted successfully",
            lead,
        });
    } catch (error) {
        console.error(
            "DELETE LEAD FOLLOW-UP ERROR:",
            error
        );

        return res.status(500).json({
            success: false,
            message:
                "Unable to delete follow-up",
        });
    }
};

async function processNewLeadSafely(
    lead,
    options
) {
    try {
        await processNewLead(lead, options);
    } catch (error) {
        console.error(
            "PROCESS NEW LEAD ERROR:",
            error
        );
    }
}