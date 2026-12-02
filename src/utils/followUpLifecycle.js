// One definition of the follow-up lifecycle for the Follow-ups page, Calendar,
// Dashboard widget, Lead details and Contact details.
//
// Days are the user's local calendar days (the browser timezone). Nothing is
// written to the database when a day changes: an unfinished follow-up is shown
// under "Today" because of the date it is viewed on.
//
// The server enforces the completion rules in backend/utils/followUpLifecycle.js.

export const MAX_ATTEMPTS = 3;

export const SURGERY_DONE = "Treatment completed";

export const FOLLOW_UP_OUTCOMES = [
  { value: "No answer", label: "Not Answered" },
  { value: "Not interested", label: "Not Interested" },
  { value: SURGERY_DONE, label: "Surgery Done" },
];

// Sent on window after follow-ups are created, updated or deleted.
export const FOLLOW_UPS_CHANGED_EVENT = "salevitals:follow-ups-changed";

const ALWAYS_COMPLETED_STATUSES = ["Completed", SURGERY_DONE, "Converted"];

// Before attempts were tracked, saving one of these closed the follow-up.
const LEGACY_COMPLETED_STATUSES = [
  "No answer",
  "Changed mind",
  "Not interested",
];

const STATUS_LABELS = {
  "No answer": "Not Answered",
  "Not interested": "Not Interested",
  "Changed mind": "Not Interested",
  [SURGERY_DONE]: "Surgery Done",
};

export function notifyFollowUpsChanged() {
  window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED_EVENT));
}

export function getAttemptCount(followUp) {
  return Number(followUp?.attemptCount) || 0;
}

export function isCompletedFollowUp(followUp) {
  if (followUp?.completedAt) return true;

  const status = String(followUp?.status || "").trim();

  if (ALWAYS_COMPLETED_STATUSES.includes(status)) return true;

  return (
    LEGACY_COMPLETED_STATUSES.includes(status) &&
    getAttemptCount(followUp) === 0
  );
}

export function dateKey(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

/*
 * "completed" - finished; never listed anywhere else.
 * "upcoming"  - scheduled for a later day.
 * "today"     - due later today, or left unfinished on an earlier day.
 * "overdue"   - due today and the time has passed.
 */
export function getFollowUpBucket(followUp, now = new Date()) {
  if (isCompletedFollowUp(followUp)) return "completed";

  const day = dateKey(followUp?.date);

  if (!day) return "upcoming";

  const today = dateKey(now);

  if (day > today) return "upcoming";
  if (day < today) return "today";

  return new Date(followUp.date).getTime() < now.getTime()
    ? "overdue"
    : "today";
}

// Unfinished from an earlier day, so now listed under Today.
export function isCarriedOver(followUp, now = new Date()) {
  const day = dateKey(followUp?.date);

  return Boolean(day) && day < dateKey(now) && !isCompletedFollowUp(followUp);
}

// The calendar day a follow-up is shown on.
export function getCalendarDateKey(followUp, now = new Date()) {
  return isCarriedOver(followUp, now)
    ? dateKey(now)
    : dateKey(followUp?.date);
}

export function followUpStatusLabel(status) {
  const value = String(status || "").trim();

  return STATUS_LABELS[value] || value || "Scheduled";
}

export function completionLabel(followUp) {
  const status = String(followUp?.status || "").trim();

  if (status !== "Completed") return followUpStatusLabel(status);

  const attempts = followUp?.attempts || [];
  const lastOutcome = attempts[attempts.length - 1]?.outcome;

  return lastOutcome
    ? `Completed · ${followUpStatusLabel(lastOutcome)}`
    : "Completed";
}

// Whether saving this outcome would finish the follow-up.
export function outcomeCompletes(followUp, outcome) {
  return (
    outcome === SURGERY_DONE ||
    outcome === "Not interested" ||
    getAttemptCount(followUp) + 1 >= MAX_ATTEMPTS
  );
}

// Value for an <input type="datetime-local">, in local time.
export function toDateTimeInput(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${dateKey(date)}T${hours}:${minutes}`;
}

// Suggested next follow-up: tomorrow, at the same time of day.
export function defaultNextDateTime(followUp, now = new Date()) {
  const scheduled = new Date(followUp?.date);
  const base = Number.isNaN(scheduled.getTime()) ? now : scheduled;

  return toDateTimeInput(
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      base.getHours(),
      base.getMinutes()
    )
  );
}

/*
 * Pending follow-ups across leads: those due now (overdue first, then oldest),
 * plus the total number still pending.
 */
export function summarizePendingFollowUps(leads, now = new Date()) {
  const due = [];
  let pendingCount = 0;

  (leads || []).forEach((lead) => {
    (lead?.followUps || []).forEach((followUp, index) => {
      const bucket = getFollowUpBucket(followUp, now);

      if (bucket === "completed") return;

      pendingCount += 1;

      if (bucket === "upcoming") return;

      due.push({
        ...followUp,
        _id: followUp._id || `${lead._id}-followup-${index}`,
        leadId: lead._id,
        leadName: lead.name || "Unnamed lead",
        phone: lead.phone || "",
        service: followUp.service || lead.service || "",
        owner: followUp.assignedTo || lead.owner || "Unassigned",
        purpose: followUp.purpose || followUp.note || "Follow-up",
        bucket,
        carriedOver: isCarriedOver(followUp, now),
      });
    });
  });

  due.sort(
    (a, b) =>
      Number(b.bucket === "overdue") - Number(a.bucket === "overdue") ||
      new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  return { due, pendingCount };
}
