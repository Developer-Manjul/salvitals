// Business rules for follow-up outcomes and rescheduling.
// The frontend copy of the completion rule lives in src/utils/followUpLifecycle.js.

const MAX_ATTEMPTS = 3;

const OUTCOMES = {
    NOT_ANSWERED: "No answer",
    NOT_INTERESTED: "Not interested",
    SURGERY_DONE: "Treatment completed",
};

const OUTCOME_VALUES = Object.values(OUTCOMES);

// These statuses always mean the follow-up is finished.
const ALWAYS_COMPLETED_STATUSES = [
    "Completed",
    "Treatment completed",
    "Converted",
];

// Before attempts were tracked, saving one of these closed the follow-up.
const LEGACY_COMPLETED_STATUSES = [
    "No answer",
    "Changed mind",
    "Not interested",
];

// A scheduled time may be this far in the past, to allow for request delays
// and the minute precision of date/time inputs.
const PAST_TOLERANCE_MS = 60 * 1000;

const getAttemptCount = (followUp) =>
    Number(followUp?.attemptCount) || 0;

const isCompletedFollowUp = (followUp) => {
    if (followUp?.completedAt) return true;

    const status = String(followUp?.status || "").trim();

    if (ALWAYS_COMPLETED_STATUSES.includes(status)) return true;

    return (
        LEGACY_COMPLETED_STATUSES.includes(status) &&
        getAttemptCount(followUp) === 0
    );
};

const parseFutureDate = (value, now) => {
    if (typeof value !== "string" && !(value instanceof Date)) return null;

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return null;
    if (date.getTime() < now.getTime() - PAST_TOLERANCE_MS) return null;

    return date;
};

const sameMinute = (first, second) =>
    Math.floor(new Date(first).getTime() / 60000) ===
    Math.floor(new Date(second).getTime() / 60000);

/*
 * Works out what saving an outcome changes. Returns either
 * { error, statusCode } or { changes, attempt, completed }.
 */
const planOutcome = (
    followUp,
    { outcome, nextDate, handledById = null, handledByName = "", now = new Date() }
) => {
    if (!OUTCOME_VALUES.includes(outcome)) {
        return {
            statusCode: 400,
            error: "Select a valid outcome: Not Answered, Not Interested or Surgery Done.",
        };
    }

    if (isCompletedFollowUp(followUp)) {
        return {
            statusCode: 409,
            error: "This follow-up is already completed.",
        };
    }

    const attemptNumber = getAttemptCount(followUp) + 1;

    if (attemptNumber > MAX_ATTEMPTS) {
        return {
            statusCode: 409,
            error: `A follow-up can have at most ${MAX_ATTEMPTS} attempts.`,
        };
    }

    const completed =
        outcome === OUTCOMES.SURGERY_DONE ||
        outcome === OUTCOMES.NOT_INTERESTED ||
        attemptNumber >= MAX_ATTEMPTS;

    let next = null;

    if (!completed) {
        next = parseFutureDate(nextDate, now);

        if (!next) {
            return {
                statusCode: 400,
                error: "Choose a future date and time for the next follow-up.",
            };
        }
    }

    const changes = {
        attemptCount: attemptNumber,
        status:
            completed &&
            outcome !== OUTCOMES.SURGERY_DONE &&
            outcome !== OUTCOMES.NOT_INTERESTED
                ? "Completed"
                : outcome,
        completedAt: completed ? now : null,
    };

    if (next) changes.date = next;

    return {
        completed,
        changes,
        attempt: {
            attemptNumber,
            outcome,
            scheduledFor: followUp.date,
            nextScheduledFor: next,
            recordedAt: now,
            handledById,
            handledByName,
        },
    };
};

/*
 * Works out what a new date means for an existing follow-up. Returns
 * { error, statusCode }, { unchanged: true } or { changes, reschedule }.
 */
const planReschedule = (
    followUp,
    { date, changedById = null, changedByName = "", now = new Date() }
) => {
    const parsed = new Date(date);

    if (!date || Number.isNaN(parsed.getTime())) {
        return { statusCode: 400, error: "Valid follow-up date is required" };
    }

    if (followUp.date && sameMinute(followUp.date, parsed)) {
        return { unchanged: true };
    }

    if (isCompletedFollowUp(followUp)) {
        return {
            statusCode: 409,
            error: "A completed follow-up cannot be rescheduled.",
        };
    }

    if (!parseFutureDate(parsed, now)) {
        return {
            statusCode: 400,
            error: "Choose a future date and time to reschedule.",
        };
    }

    return {
        changes: { date: parsed, status: "Rescheduled" },
        reschedule: {
            previousDate: followUp.date,
            newDate: parsed,
            changedById,
            changedByName,
            changedAt: now,
        },
    };
};

module.exports = {
    MAX_ATTEMPTS,
    OUTCOMES,
    OUTCOME_VALUES,
    getAttemptCount,
    isCompletedFollowUp,
    planOutcome,
    planReschedule,
};
