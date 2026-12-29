const axios = require("axios");
const subscriptionAccess = require("../utils/subscriptionAccess");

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

const crypto = require("crypto");

// Rules: 1st message at the follow-up time, 2nd exactly 5 minutes after the
// 1st one was sent (only if the follow-up is untouched), never a 3rd.
const MAX_MESSAGES = 2;
const SECOND_DELAY_MS = 5 * 60 * 1000;
const MAX_STAGE_ATTEMPTS = 3;
const RETRY_DELAY_MS = 60 * 1000;
// Longer than the 30s Meta request timeout, so a live send never loses its lock.
const LEASE_MS = 2 * 60 * 1000;
const SCAN_LIMIT = 500;
const MAX_PER_CYCLE = 200;

// Unique per process, so PM2 workers can be told apart in the lock field.
const INSTANCE_ID = `${process.pid}-${crypto.randomBytes(4).toString("hex")}`;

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

const wasChanged = (followUp, reminder) =>
    String(followUp.status || "") !== String(reminder.followUpStatus || "") ||
    (Number(followUp.attemptCount) || 0) !== (Number(reminder.attemptSnapshot) || 0);

// Ends the reminder for good (cancelled / skipped / failed).
function stop(reminder, owner, status, reason) {
    return FollowUpReminder.updateOne(
        { _id: reminder._id, lockOwner: owner },
        {
            $set: {
                status,
                reason: String(reason || "").slice(0, 500),
                nextDueAt: null,
                inFlight: 0,
                lockedUntil: null,
                lockOwner: "",
            },
        }
    );
}

// Sends the next message (1st or 2nd) of one reminder that this process has
// leased. Everything is re-checked against the database right before sending,
// so a follow-up that was completed, changed, rescheduled or deleted never
// produces a message.
// Lets the scheduler wake up exactly when a 2nd message falls due, instead of
// waiting for the next 10 second tick. Other processes still catch it on
// their regular tick, and the atomic claim keeps that safe.
let wakeUpAt = () => {};

async function deliverReminder(
    reminder,
    now = new Date(),
    owner = INSTANCE_ID,
    clock = () => new Date()
) {
    const stage = (Number(reminder.messageCount) || 0) + 1;

    // Hard cap: a 3rd message can never be sent.
    if (stage > MAX_MESSAGES) {
        return stop(reminder, owner, "done", "max_messages_reached");
    }

    const lead = await Lead.findOne({
        _id: reminder.leadId,
        userId: reminder.userId,
    })
        .select("name phone service followUps")
        .lean();

    const followUp = lead?.followUps?.find(
        (item) => String(item._id) === String(reminder.followUpId)
    );

    if (!followUp) return stop(reminder, owner, "cancelled", "follow_up_removed");
    if (!sameInstant(followUp.date, reminder.scheduledFor)) {
        return stop(reminder, owner, "cancelled", "rescheduled");
    }
    if (!isReminderEligible(followUp)) {
        return stop(reminder, owner, "cancelled", "completed_or_disabled");
    }
    if (wasChanged(followUp, reminder)) {
        return stop(reminder, owner, "cancelled", "status_changed");
    }

    const dueAt = stage === 1 ? reminder.scheduledFor : reminder.nextDueAt;
    if (now.getTime() - new Date(dueAt).getTime() > catchUpMs()) {
        return stop(reminder, owner, "skipped", "missed_window");
    }

    // No active plan (expired / never bought): nothing is sent. Renewing does
    // not send old reminders, they count as missed.
    if (!(await subscriptionAccess.isWorkspacePlanActive(reminder.userId))) {
        return stop(reminder, owner, "skipped", "plan_inactive");
    }

    // Always the owner's own settings: reminders never cross workspaces.
    // The existing "Enable lead notifications" switch controls reminders too.
    const settings = await LeadWhatsAppSetting.findOne({
        userId: reminder.userId,
    }).lean();
    const recipient = normalizePhone(settings?.recipientNumber);

    if (!settings?.enabled) return stop(reminder, owner, "skipped", "disabled");
    if (!recipient) return stop(reminder, owner, "skipped", "invalid_recipient");

    const reservation = await reserveWhatsAppQuota(reminder.userId);
    if (!reservation.reserved) {
        return stop(reminder, owner, "skipped", "quota_exhausted");
    }

    const giveBackCredit = async () => {
        try {
            await releaseWhatsAppQuota(reminder.userId, reservation.bucket);
        } catch (error) {
            console.error("FOLLOW-UP REMINDER QUOTA RELEASE ERROR:", error.message);
        }
    };

    // "Send started" marker. If this process dies after Meta accepted the
    // message but before we record it, the marker tells recovery NOT to send
    // again (a missed reminder is better than a duplicate).
    const marked = await FollowUpReminder.updateOne(
        {
            _id: reminder._id,
            lockOwner: owner,
            messageCount: stage - 1,
            inFlight: 0,
            status: "active",
        },
        { $set: { inFlight: stage } }
    );
    if (!marked?.modifiedCount) {
        await giveBackCredit(); // lost the lock: someone else owns it now
        return null;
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

        // The 5 minutes are counted from the moment Meta answered
        // successfully, not from when this cycle started.
        const sentAt = clock();
        const nextDueAt =
            stage >= MAX_MESSAGES
                ? null
                : new Date(sentAt.getTime() + SECOND_DELAY_MS);

        const set = {
            messageCount: stage,
            inFlight: 0,
            attempts: 0,
            reason: "",
            lockedUntil: null,
            lockOwner: "",
            status: stage >= MAX_MESSAGES ? "done" : "active",
            nextDueAt,
            [stage === 1 ? "firstSentAt" : "secondSentAt"]: sentAt,
        };

        const saved = await FollowUpReminder.updateOne(
            { _id: reminder._id, lockOwner: owner, inFlight: stage },
            { $set: set, $push: { messageIds: messageId } }
        );
        if (nextDueAt) wakeUpAt(nextDueAt);
        return saved;
    } catch (error) {
        const status = error.response?.status;
        const message = String(
            error.response?.data?.error?.message ||
                error.message ||
                "WhatsApp send failed."
        ).slice(0, 500);

        if (error.notConfigured) {
            await giveBackCredit();
            return stop(reminder, owner, "skipped", "api_not_configured");
        }

        // Meta answered with a rejection: nothing was sent, give the credit back.
        if (error.response) await giveBackCredit();

        const attempts = (Number(reminder.attempts) || 0) + 1;
        const transient = status === 429 || status >= 500;

        if (transient && attempts < MAX_STAGE_ATTEMPTS) {
            return FollowUpReminder.updateOne(
                { _id: reminder._id, lockOwner: owner, inFlight: stage },
                {
                    $set: {
                        inFlight: 0,
                        attempts,
                        reason: message,
                        lockedUntil: null,
                        lockOwner: "",
                        nextDueAt: new Date(now.getTime() + RETRY_DELAY_MS * attempts),
                    },
                }
            );
        }

        // A timeout / network drop (no response) is deliberately NOT retried:
        // the message may already have been delivered, and duplicates are worse.
        console.error("FOLLOW-UP REMINDER SEND ERROR:", message);
        return stop(
            reminder,
            owner,
            "failed",
            error.response ? message : `uncertain: ${message}`
        );
    }
}

// Creates the reminder row for a follow-up that has just become due.
// Only the one process that inserts it proceeds; the unique index makes
// every other attempt a harmless duplicate-key error.
async function seedReminder(lead, followUp) {
    try {
        await FollowUpReminder.create({
            userId: lead.userId,
            leadId: lead._id,
            followUpId: followUp._id,
            scheduledFor: followUp.date,
            status: "active",
            followUpStatus: String(followUp.status || ""),
            attemptSnapshot: Number(followUp.attemptCount) || 0,
            messageCount: 0,
            nextDueAt: followUp.date,
        });
        return true;
    } catch (error) {
        if (error?.code === 11000) return false;
        throw error;
    }
}

// Atomically takes the next due reminder. Two processes can never get the
// same one: the lease is written by the same operation that finds it.
function claimNext(now, owner) {
    return FollowUpReminder.findOneAndUpdate(
        {
            status: "active",
            messageCount: { $lt: MAX_MESSAGES },
            inFlight: 0,
            nextDueAt: { $lte: now },
            $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
        },
        {
            $set: {
                lockedUntil: new Date(now.getTime() + LEASE_MS),
                lockOwner: owner,
            },
        },
        { returnDocument: "after", sort: { nextDueAt: 1 } }
    );
}

async function runFollowUpReminderCycle(
    now = new Date(),
    owner = INSTANCE_ID,
    clock = () => new Date()
) {
    const summary = { seeded: 0, processed: 0, recovered: 0 };
    const from = new Date(now.getTime() - catchUpMs());

    // 1. A process died mid-send: we cannot know whether Meta got it, so
    //    stop this reminder instead of risking a duplicate.
    const stale = await FollowUpReminder.updateMany(
        { status: "active", inFlight: { $gt: 0 }, lockedUntil: { $lt: now } },
        { $set: { status: "failed", reason: "interrupted_uncertain", inFlight: 0, nextDueAt: null } }
    );
    summary.recovered = stale?.modifiedCount || 0;

    // 2. Follow-ups that just became due (or were missed during downtime,
    //    within the catch-up window) get their reminder row.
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
            if (await seedReminder(lead, followUp)) summary.seeded += 1;
        }
    }

    // 3. Send whatever is due: 1st messages and 2nd messages (5 min later).
    for (let i = 0; i < MAX_PER_CYCLE; i += 1) {
        const reminder = await claimNext(now, owner);
        if (!reminder) break;

        summary.processed += 1;
        try {
            await deliverReminder(
                reminder.toObject ? reminder.toObject() : reminder,
                now,
                owner,
                clock
            );
        } catch (error) {
            console.error("FOLLOW-UP REMINDER ERROR:", error?.message || error);
            await stop(reminder, owner, "failed", "internal_error");
        }
    }

    return summary;
}

const KEY_FIELDS = { leadId: 1, followUpId: 1, scheduledFor: 1 };

// The unique index is the last line of defence against duplicates, so the
// scheduler refuses to run without it. Rows duplicated by an earlier
// version (which would block building the index) are cleaned first.
async function ensureReminderIndexes() {
    const groups = await FollowUpReminder.aggregate([
        { $sort: { createdAt: 1 } },
        {
            $group: {
                _id: {
                    leadId: "$leadId",
                    followUpId: "$followUpId",
                    scheduledFor: "$scheduledFor",
                },
                ids: { $push: "$_id" },
                count: { $sum: 1 },
            },
        },
        { $match: { count: { $gt: 1 } } },
    ]);

    for (const group of groups) {
        await FollowUpReminder.deleteMany({ _id: { $in: group.ids.slice(1) } });
    }

    await FollowUpReminder.createIndexes();

    const indexes = await FollowUpReminder.collection.indexes();
    const present = indexes.some(
        (index) =>
            index.unique === true &&
            JSON.stringify(index.key) === JSON.stringify(KEY_FIELDS)
    );
    if (!present) {
        throw new Error("Unique reminder index is missing.");
    }
    return { removedDuplicateGroups: groups.length };
}

// Polls the database, so nothing lives in memory: a restart simply resumes
// from whatever is stored. Safe to run in every PM2 process.
async function startFollowUpReminderScheduler({ intervalMs = 10000 } = {}) {
    if (String(process.env.FOLLOWUP_REMINDERS_ENABLED).toLowerCase() === "false") {
        console.log("Follow-up WhatsApp reminders are disabled by configuration.");
        return null;
    }

    try {
        const result = await ensureReminderIndexes();
        if (result.removedDuplicateGroups) {
            console.log(
                `Follow-up reminders: removed ${result.removedDuplicateGroups} duplicate reminder record(s).`
            );
        }
    } catch (error) {
        console.error(
            "FOLLOW-UP REMINDERS NOT STARTED (duplicate protection unavailable):",
            error?.message || error
        );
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

    setTimeout(tick, 3000);
    const timer = setInterval(tick, intervalMs);

    // Extra one-off tick at the exact moment a 2nd message is due.
    wakeUpAt = (due) => {
        const delay = Math.max(0, new Date(due).getTime() - Date.now()) + 50;
        const fire = () => (running ? setTimeout(fire, 200) : tick());
        setTimeout(fire, delay);
    };
    console.log(`Follow-up WhatsApp reminder scheduler started (instance ${INSTANCE_ID}).`);
    return timer;
}

module.exports = {
    runFollowUpReminderCycle,
    startFollowUpReminderScheduler,
    ensureReminderIndexes,
    deliverReminder,
    isReminderEligible,
    formatFollowUpDateTime,
    buildReminderParameters,
    TEMPLATE_NAME,
    TEMPLATE_LANGUAGE,
    SECOND_DELAY_MS,
    MAX_MESSAGES,
};
