const test = require("node:test");
const assert = require("node:assert/strict");

const {
    isCompletedFollowUp,
    planOutcome,
    planReschedule,
} = require("../utils/followUpLifecycle");

const NOW = new Date("2025-11-27T06:00:00.000Z");
const TOMORROW = "2025-11-28T05:30:00.000Z";

const pending = (extra = {}) => ({
    date: new Date("2025-11-27T05:30:00.000Z"),
    status: "Scheduled",
    attemptCount: 0,
    completedAt: null,
    ...extra,
});

// Pass `undefined` as the third argument to leave the next date out.
const record = (followUp, outcome, ...rest) =>
    planOutcome(followUp, {
        outcome,
        nextDate: rest.length ? rest[0] : TOMORROW,
        handledByName: "Agent",
        now: NOW,
    });

test("Not interested completes immediately without a next date", () => {
    for (const attemptCount of [0, 1, 2]) {
        const plan = record(pending({ attemptCount }), "Not interested", undefined);
        assert.equal(plan.completed, true);
        assert.equal(plan.changes.status, "Not interested");
        assert.ok(plan.changes.completedAt);
        assert.equal(plan.changes.date, undefined);
        assert.equal(plan.attempt.outcome, "Not interested");
    }
});

for (const outcome of ["No answer"]) {
    test(`${outcome}: attempts 1 and 2 stay pending, attempt 3 completes`, () => {
        let followUp = pending();

        for (const attempt of [1, 2]) {
            const plan = record(followUp, outcome);
            assert.equal(plan.completed, false);
            assert.equal(plan.changes.attemptCount, attempt);
            assert.equal(plan.changes.completedAt, null);
            assert.equal(plan.changes.date.toISOString(), TOMORROW);

            followUp = { ...followUp, ...plan.changes };
            assert.equal(isCompletedFollowUp(followUp), false);
        }

        const third = record(followUp, outcome, undefined);
        assert.equal(third.completed, true);
        assert.equal(third.changes.attemptCount, 3);
        assert.equal(third.changes.status, "Completed");
        assert.equal(third.changes.date, undefined);
        assert.equal(third.attempt.outcome, outcome);

        const fourth = record({ ...followUp, ...third.changes }, outcome);
        assert.equal(fourth.statusCode, 409);
    });
}

test("Surgery Done completes on any attempt without a next date", () => {
    for (const attemptCount of [0, 1, 2]) {
        const plan = record(
            pending({ attemptCount }),
            "Treatment completed",
            undefined
        );

        assert.equal(plan.completed, true);
        assert.equal(plan.changes.status, "Treatment completed");
        assert.equal(plan.changes.attemptCount, attemptCount + 1);
    }
});

test("a pending attempt needs a valid future next date", () => {
    for (const nextDate of [undefined, "", "nonsense", "2025-11-26T05:30:00Z", 5]) {
        assert.equal(record(pending(), "No answer", nextDate).statusCode, 400);
    }
});

test("unknown and retired outcomes are rejected", () => {
    for (const outcome of ["Changed mind", "Completed", "", undefined]) {
        assert.equal(record(pending(), outcome).statusCode, 400);
    }
});

test("more than three attempts is impossible", () => {
    const plan = record(pending({ attemptCount: 3 }), "No answer");
    assert.equal(plan.statusCode, 409);
});

test("follow-ups completed before attempt tracking stay completed", () => {
    for (const status of ["No answer", "Changed mind", "Not interested", "Completed"]) {
        const legacy = { date: new Date(), status };
        assert.equal(isCompletedFollowUp(legacy), true);
        assert.equal(record(legacy, "No answer").statusCode, 409);
    }
});

test("rescheduling keeps the attempt count and records old and new dates", () => {
    const followUp = pending({ attemptCount: 2, status: "No answer" });
    const plan = planReschedule(followUp, { date: TOMORROW, now: NOW });

    assert.equal("attemptCount" in plan.changes, false);
    assert.equal(plan.reschedule.previousDate, followUp.date);
    assert.equal(plan.reschedule.newDate.toISOString(), TOMORROW);
    assert.equal(
        isCompletedFollowUp({ ...followUp, ...plan.changes }),
        false
    );
});

test("reschedule rejects past, invalid and completed; ignores an unchanged date", () => {
    const followUp = pending();

    assert.equal(
        planReschedule(followUp, { date: "2025-11-20T05:30:00Z", now: NOW }).statusCode,
        400
    );
    assert.equal(planReschedule(followUp, { date: "x", now: NOW }).statusCode, 400);
    assert.equal(
        planReschedule(followUp, { date: followUp.date.toISOString(), now: NOW }).unchanged,
        true
    );
    assert.equal(
        planReschedule(pending({ completedAt: NOW }), { date: TOMORROW, now: NOW }).statusCode,
        409
    );
});
