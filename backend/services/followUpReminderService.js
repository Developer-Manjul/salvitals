const axios = require("axios");

const Lead = require("../models/Lead");
const LeadWhatsAppSetting = require("../models/LeadWhatsAppSetting");
const FollowUpReminder = require("../models/FollowUpReminder");
const {
    normalizePhone,
    reserveWhatsAppQuota,
    releaseWhatsAppQuota,
} = require("./leadWhatsAppService");
const { isCompletedFollowUp } = require("../utils/followUpLifecycle");
const { isValidTimezone } = require("../utils/leadWhatsAppSchedule");

// The approved (Active) Meta template. Fixed on purpose: a wrong value in
// .env must not silently break reminders.
const TEMPLATE_NAME = "followup_reminder";
const TEMPLATE_LANGUAGE = "en";

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 60 * 1000;
const STALE_PROCESSING_MS = 10 * 60 * 1000;
const SCAN_LIMIT = 500;

// How late a reminder may still be sent (e.g. after a server restart).
// Past this, the follow-up time is too stale for a reminder to be useful.
const catchUpMs = () =>
    Math.max(
        1,
        Number(process.env.FOLLOWUP_REMINDER_CATCHUP_MINUTES) || 120
    ) * 60 * 1000;

function sameInstant(first, second) {
    return new Date(first).getTime() === new Date(second).getTime();
}

// A follow-up needs a reminder only while it is still open and its
// reminder switch is on.
function isReminderEligible(followUp) {
    if (!followUp?.date) return false;
    if (followUp.reminder === false) return false;
    return !isCompletedFollowUp(followUp);
}

function getTimezone(settings) {
    return isValidTimezone(settings?.timezone)
        ? settings.timezone
        : "Asia/Kolkata";
}

// "24 Dec 2026, 02:00 PM" in the client's timezone (matches the template
// sample). Plain text only: Meta rejects line breaks in parameters.
function formatFollowUpDateTime(date, timeZone) {
    const day = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        day: "numeric",
        month: "short",
        year: "numeric",
    }).format(date);

    const time = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
    })
        .format(date)
        .replace(/\s+/g, " ")
        .trim();

    return `${day}, ${time}`;
}

function cleanParam(value, fallback, max = 100) {
    return (
        String(value || "")
            .replace(/[\r\n\t]+/g, " ")
            .replace(/\s{2,}/g, " ")
            .trim()
            .slice(0, max) || fallback
    );
}

// Approved template "followup_reminder" (en), body:
//   Follow-up Reminder 🔔
//   Name: {{1}}
//   Mobile Number: {{2}}
//   Treatment: {{3}}
//   Follow-up Time: {{4}}
//   Please ensure this follow-up is completed on time.
// Parameter order must match the template exactly.
function buildReminderParameters({ lead, scheduledFor, timeZone }) {
    return [
        cleanParam(lead?.name, "Lead"),
        cleanParam(lead?.phone, "Not provided"),
        cleanParam(lead?.service, "Not specified"),
        formatFollowUpDateTime(scheduledFor, timeZone),
    ];
}

async function sendReminderTemplate({ to, parameters }) {
    const accessToken =
        process.env.WHATSAPP_ACCESS_TOKEN ||
        process.env.META_WHATSAPP_ACCESS_TOKEN ||
        process.env.META_ACCESS_TOKEN;
    const phoneNumberId =
        process.env.WHATSAPP_PHONE_NUMBER_ID ||
        process.env.META_WHATSAPP_PHONE_NUMBER_ID;
    const graphVersion = process.env.META_GRAPH_VERSION || "v22.0";

    if (!accessToken || !phoneNumberId) {
        const error = new Error("WhatsApp API configuration is missing.");
        error.notConfigured = true;
        throw error;
    }

    const response = await axios.post(
        `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`,
        {
            messaging_product: "whatsapp",
            to,
            type: "template",
            template: {
                name: TEMPLATE_NAME,
                language: { code: TEMPLATE_LANGUAGE },
                components: [
                    {
                        type: "body",
                        parameters: parameters.map((text) => ({
                            type: "text",
                            text,
                        })),
                    },
                ],
            },
        },
        {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            timeout: 30000,
        }
    );

    return response.data?.messages?.[0]?.id || "";
}

function finish(reminderId, fields) {
    return FollowUpReminder.updateOne(
        { _id: reminderId, status: "processing" },
        { $set: fields }
    );
}

// Sends one claimed (status "processing") reminder. Everything is
// re-checked against the database first, so a follow-up that was completed,
// deleted or rescheduled since it was picked up never produces a message.
async function deliverReminder(reminder, now = new Date()) {
    const lead = await Lead.findOne({
        _id: reminder.leadId,
        userId: reminder.userId,
    })
        .select("name phone service followUps")
        .lean();

    const followUp = lead?.followUps?.find(
        (item) => String(item._id) === String(reminder.followUpId)
    );

    if (!followUp) {
        return finish(reminder._id, { status: "cancelled", reason: "follow_up_removed" });
    }
    if (!sameInstant(followUp.date, reminder.scheduledFor)) {
        return finish(reminder._id, { status: "cancelled", reason: "rescheduled" });
    }
    if (!isReminderEligible(followUp)) {
        return finish(reminder._id, { status: "cancelled", reason: "completed_or_disabled" });
    }
    if (now.getTime() - new Date(reminder.scheduledFor).getTime() > catchUpMs()) {
        return finish(reminder._id, { status: "skipped", reason: "missed_window" });
    }

    // Always the owner's own settings: reminders never cross workspaces.
    const settings = await LeadWhatsAppSetting.findOne({
        userId: reminder.userId,
    }).lean();
    const recipient = normalizePhone(settings?.recipientNumber);

    // The single "Enable lead notifications" switch controls reminders too.
    if (!settings?.enabled) {
        return finish(reminder._id, { status: "skipped", reason: "disabled" });
    }
    if (!recipient) {
        return finish(reminder._id, { status: "skipped", reason: "invalid_recipient" });
    }

    const reservation = await reserveWhatsAppQuota(reminder.userId);
    if (!reservation.reserved) {
        return finish(reminder._id, { status: "skipped", reason: "quota_exhausted" });
    }

    try {
        const messageId = await sendReminderTemplate({
            to: recipient,
            parameters: buildReminderParameters({
                lead,
                scheduledFor: new Date(reminder.scheduledFor),
                timeZone: getTimezone(settings),
            }),
        });

        return finish(reminder._id, {
            status: "sent",
            sentAt: new Date(),
            messageId,
            reason: "",
        });
    } catch (error) {
        const status = error.response?.status;
        const message = String(
            error.response?.data?.error?.message ||
                error.message ||
                "WhatsApp send failed."
        ).slice(0, 500);

        // Meta answered with a rejection: nothing was sent, give the credit back.
        if (error.response || error.notConfigured) {
            try {
                await releaseWhatsAppQuota(reminder.userId, reservation.bucket);
            } catch (releaseError) {
                console.error("FOLLOW-UP REMINDER QUOTA RELEASE ERROR:", releaseError.message);
            }
        }

        // Missing API credentials: nothing to retry until the server is configured.
        if (error.notConfigured) {
            return finish(reminder._id, { status: "skipped", reason: "api_not_configured" });
        }

        const transient = status === 429 || status >= 500;
        if (transient && reminder.attempts < MAX_ATTEMPTS) {
            return finish(reminder._id, {
                status: "pending",
                reason: message,
                retryAfter: new Date(now.getTime() + RETRY_DELAY_MS * reminder.attempts),
            });
        }

        // A timeout / network drop (no response) is deliberately NOT retried:
        // the message may already have been delivered, and duplicates are worse.
        console.error("FOLLOW-UP REMINDER SEND ERROR:", message);
        return finish(reminder._id, {
            status: "failed",
            reason: error.response ? message : `uncertain: ${message}`,
        });
    }
}

// Registers the reminder for this exact follow-up time. Returns the new
// row only for the one caller that created it; everyone else gets null.
async function claimNewReminder(lead, followUp) {
    try {
        return await FollowUpReminder.create({
            userId: lead.userId,
            leadId: lead._id,
            followUpId: followUp._id,
            scheduledFor: followUp.date,
            status: "processing",
            attempts: 1,
        });
    } catch (error) {
        if (error?.code === 11000) return null;
        throw error;
    }
}

async function runFollowUpReminderCycle(now = new Date()) {
    const summary = { claimed: 0, retried: 0, recovered: 0 };
    const from = new Date(now.getTime() - catchUpMs());

    // 1. Interrupted sends are not retried (they may have gone out).
    const stale = await FollowUpReminder.updateMany(
        {
            status: "processing",
            updatedAt: { $lt: new Date(now.getTime() - STALE_PROCESSING_MS) },
        },
        { $set: { status: "failed", reason: "interrupted" } }
    );
    summary.recovered = stale?.modifiedCount || 0;

    // 2. Follow-ups that have just become due (or were missed while the
    //    server was down, within the catch-up window).
    const leads = await Lead.find({
        followUps: {
            $elemMatch: {
                date: { $gte: from, $lte: now },
                completedAt: null,
            },
        },
    })
        .select("userId name followUps")
        .limit(SCAN_LIMIT)
        .lean();

    for (const lead of leads) {
        for (const followUp of lead.followUps || []) {
            const due = new Date(followUp.date);
            if (due < from || due > now) continue;
            if (!isReminderEligible(followUp)) continue;

            const reminder = await claimNewReminder(lead, followUp);
            if (!reminder) continue;

            summary.claimed += 1;
            try {
                await deliverReminder(reminder.toObject ? reminder.toObject() : reminder, now);
            } catch (error) {
                console.error("FOLLOW-UP REMINDER ERROR:", error?.message || error);
                await finish(reminder._id, { status: "failed", reason: "internal_error" });
            }
        }
    }

    // 3. Retries after a temporary Meta error.
    for (;;) {
        const retry = await FollowUpReminder.findOneAndUpdate(
            { status: "pending", retryAfter: { $lte: now } },
            { $set: { status: "processing", retryAfter: null }, $inc: { attempts: 1 } },
            { new: true }
        );
        if (!retry) break;

        summary.retried += 1;
        try {
            await deliverReminder(retry.toObject ? retry.toObject() : retry, now);
        } catch (error) {
            console.error("FOLLOW-UP REMINDER RETRY ERROR:", error?.message || error);
            await finish(retry._id, { status: "failed", reason: "internal_error" });
        }
    }

    return summary;
}

// Polls the database, so nothing lives in memory: a restart simply
// resumes from whatever is stored, including the catch-up window.
function startFollowUpReminderScheduler({ intervalMs = 20000 } = {}) {
    if (String(process.env.FOLLOWUP_REMINDERS_ENABLED).toLowerCase() === "false") {
        console.log("Follow-up WhatsApp reminders are disabled by configuration.");
        return null;
    }

    let running = false;
    const tick = async () => {
        if (running) return;
        running = true;
        try {
            await runFollowUpReminderCycle();
        } catch (error) {
            console.error("FOLLOW-UP REMINDER CYCLE ERROR:", error?.message || error);
        } finally {
            running = false;
        }
    };

    setTimeout(tick, 5000);
    const timer = setInterval(tick, intervalMs);
    console.log("Follow-up WhatsApp reminder scheduler started.");
    return timer;
}

module.exports = {
    runFollowUpReminderCycle,
    startFollowUpReminderScheduler,
    deliverReminder,
    TEMPLATE_NAME,
    TEMPLATE_LANGUAGE,
    isReminderEligible,
    formatFollowUpDateTime,
    buildReminderParameters,
};
