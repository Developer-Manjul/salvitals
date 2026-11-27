import test from "node:test";
import assert from "node:assert/strict";
import {
  completionLabel,
  defaultNextDateTime,
  followUpStatusLabel,
  getCalendarDateKey,
  getFollowUpBucket,
  isCarriedOver,
  isCompletedFollowUp,
  summarizePendingFollowUps,
} from "./followUpLifecycle.js";

// Local-time constructors, so these hold in any timezone.
const at = (day, hour, minute = 0) => new Date(2025, 10, day, hour, minute);
const followUp = (day, hour, extra = {}) => ({
  date: at(day, hour).toISOString(),
  status: "Scheduled",
  ...extra,
});

test("before the time it is Today, after it Overdue", () => {
  const item = followUp(27, 11);

  assert.equal(getFollowUpBucket(item, at(27, 0, 0)), "today");
  assert.equal(getFollowUpBucket(item, at(27, 10, 59)), "today");
  assert.equal(getFollowUpBucket(item, at(27, 11, 1)), "overdue");
  assert.equal(getFollowUpBucket(item, at(27, 23, 59)), "overdue");
});

test("an unfinished follow-up rolls into Today at midnight and stays there", () => {
  const item = followUp(27, 11);

  for (const now of [at(28, 0, 0), at(28, 15), at(30, 23, 59)]) {
    assert.equal(getFollowUpBucket(item, now), "today");
    assert.equal(isCarriedOver(item, now), true);
  }

  assert.equal(getCalendarDateKey(item, at(28, 9)), "2025-11-28");
  assert.equal(getCalendarDateKey(item, at(27, 9)), "2025-11-27");
});

test("a future date is Upcoming until that day", () => {
  const item = followUp(29, 0, { status: "Rescheduled" });

  assert.equal(getFollowUpBucket(item, at(27, 12)), "upcoming");
  assert.equal(getFollowUpBucket(item, at(28, 23, 59)), "upcoming");
  assert.equal(
    getFollowUpBucket(followUp(29, 9), at(29, 0, 0)),
    "today"
  );
});

test("completed follow-ups are never Today, Upcoming or Overdue", () => {
  const completed = [
    followUp(27, 11, { status: "Completed", completedAt: at(27, 12) }),
    followUp(29, 11, { status: "Treatment completed", attemptCount: 1 }),
    followUp(20, 11, { status: "Converted" }),
    // Saved before attempts were tracked.
    followUp(20, 11, { status: "No answer" }),
    followUp(20, 11, { status: "Changed mind", attemptCount: 0 }),
    followUp(20, 11, { status: "Not interested" }),
  ];

  for (const item of completed) {
    assert.equal(getFollowUpBucket(item, at(27, 12)), "completed");
    assert.equal(getCalendarDateKey(item, at(30, 9)).length, 10);
    assert.equal(isCarriedOver(item, at(30, 9)), false);
  }
});

test("first and second unsuccessful attempts stay pending", () => {
  for (const attemptCount of [1, 2]) {
    for (const status of ["No answer", "Not interested"]) {
      assert.equal(isCompletedFollowUp({ status, attemptCount }), false);
    }
  }
});

test("labels replace Mind Changed with Not Interested", () => {
  assert.equal(followUpStatusLabel("Changed mind"), "Not Interested");
  assert.equal(followUpStatusLabel("Not interested"), "Not Interested");
  assert.equal(followUpStatusLabel("No answer"), "Not Answered");
  assert.equal(followUpStatusLabel("Treatment completed"), "Surgery Done");
  assert.equal(
    completionLabel({
      status: "Completed",
      attempts: [{ outcome: "No answer" }],
    }),
    "Completed · Not Answered"
  );
});

test("the suggested next follow-up is tomorrow at the same time", () => {
  assert.equal(
    defaultNextDateTime(followUp(20, 11), at(30, 18)),
    "2025-12-01T11:00"
  );
});

test("due list holds overdue first, then carried over and later today", () => {
  const leads = [
    {
      _id: "lead",
      name: "Patient",
      followUps: [
        followUp(27, 17, { _id: "later" }),
        followUp(26, 9, { _id: "carried" }),
        followUp(27, 9, { _id: "overdue" }),
        followUp(29, 9, { _id: "upcoming" }),
        followUp(27, 8, { _id: "done", status: "Completed" }),
      ],
    },
  ];

  const { due, pendingCount } = summarizePendingFollowUps(leads, at(27, 12));

  assert.deepEqual(
    due.map((item) => item._id),
    ["overdue", "carried", "later"]
  );
  assert.equal(pendingCount, 4);
});
