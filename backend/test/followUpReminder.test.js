const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const stub = (rel, exports) => {
  const full = require.resolve(path.join("..", rel));
  require.cache[full] = { id: full, filename: full, loaded: true, exports };
};
const oid = (n) => String(n).padStart(24, "0");
const MIN = 60000;

// ---------- tiny in-memory Mongo: enough operators for the service ----------
const val = (v) => (v instanceof Date ? v.getTime() : v == null ? null : String(v));
function matches(doc, query) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === "$or") return cond.some((q) => matches(doc, q));
    const v = doc[key];
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      return Object.entries(cond).every(([op, c]) => {
        if (op === "$lte") return v != null && val(v) <= val(c);
        if (op === "$lt") return v != null && val(v) < val(c);
        if (op === "$gt") return v != null && val(v) > val(c);
        throw new Error("unsupported op " + op);
      });
    }
    return val(v) === val(cond);
  });
}
function applyUpdate(doc, update) {
  Object.assign(doc, update.$set || {});
  for (const [k, v] of Object.entries(update.$push || {})) (doc[k] = doc[k] || []).push(v);
}

const leads = [];
const reminders = [];
let settingsByUser = {};
let quotaLeft = 100;
const releases = [];
let seq = 0;
let indexOk = true;

stub("models/Lead.js", {
  find: () => ({ select() { return this; }, limit() { return this; }, lean: async () => leads.map((l) => ({ ...l })) }),
  findOne: ({ _id, userId }) => ({
    select() { return this; },
    lean: async () => {
      const l = leads.find((x) => x._id === _id && x.userId === userId);
      return l ? JSON.parse(JSON.stringify(l), (k, v) => (k === "date" || k === "completedAt") && v ? new Date(v) : v) : null;
    },
  }),
});
stub("models/LeadWhatsAppSetting.js", {
  findOne: ({ userId }) => ({ lean: async () => settingsByUser[userId] || null }),
});
stub("models/FollowUpReminder.js", {
  create: async (d) => {
    if (reminders.some((r) => r.leadId === d.leadId && String(r.followUpId) === String(d.followUpId) && val(r.scheduledFor) === val(d.scheduledFor))) {
      const e = new Error("dup"); e.code = 11000; throw e;
    }
    const row = { _id: `r${++seq}`, messageCount: 0, inFlight: 0, attempts: 0, messageIds: [], lockedUntil: null, lockOwner: "", ...d };
    reminders.push(row);
    return row;
  },
  findOneAndUpdate: async (filter, update) => {
    const found = reminders.filter((r) => matches(r, filter)).sort((a, b) => val(a.nextDueAt) - val(b.nextDueAt))[0];
    if (!found) return null;
    applyUpdate(found, update);
    return { ...found, toObject() { return { ...found }; } };
  },
  updateOne: async (filter, update) => {
    const found = reminders.find((r) => matches(r, filter));
    if (!found) return { modifiedCount: 0 };
    applyUpdate(found, update);
    return { modifiedCount: 1 };
  },
  updateMany: async (filter, update) => {
    const rows = reminders.filter((r) => matches(r, filter));
    rows.forEach((r) => applyUpdate(r, update));
    return { modifiedCount: rows.length };
  },
  aggregate: async () => {
    const groups = {};
    for (const r of reminders) {
      const k = [r.leadId, r.followUpId, val(r.scheduledFor)].join("|");
      (groups[k] = groups[k] || []).push(r._id);
    }
    return Object.values(groups).filter((ids) => ids.length > 1).map((ids) => ({ ids, count: ids.length }));
  },
  deleteMany: async ({ _id }) => {
    for (const id of _id.$in) { const i = reminders.findIndex((r) => r._id === id); if (i > -1) reminders.splice(i, 1); }
  },
  createIndexes: async () => { if (!indexOk) throw new Error("index build failed"); },
  collection: { indexes: async () => (indexOk ? [{ unique: true, key: { leadId: 1, followUpId: 1, scheduledFor: 1 } }] : []) },
});
stub("services/leadWhatsAppService.js", {
  normalizePhone: (v) => String(v || "").replace(/\D/g, ""),
  reserveWhatsAppQuota: async () => (quotaLeft > 0 ? (quotaLeft--, { reserved: true, bucket: "free" }) : { reserved: false }),
  releaseWhatsAppQuota: async (u, b) => { releases.push([u, b]); },
});

const axios = require("axios");
const sent = [];
let sendBehaviour = async () => ({ data: { messages: [{ id: `wamid.${sent.length}` }] } });
axios.post = async (url, body) => { sent.push(body); return sendBehaviour(body); };
process.env.WHATSAPP_ACCESS_TOKEN = "t";
process.env.WHATSAPP_PHONE_NUMBER_ID = "p";

const svc = require("../services/followUpReminderService");

// The plan check reads the database; these tests use in-memory fakes.
const planAccess = require("../utils/subscriptionAccess");
let planActive = true;
planAccess.isWorkspacePlanActive = async () => planActive;
const setPlanActive = (value) => {
  planActive = value;
};

const OWNER_A = oid(1), OWNER_B = oid(2);
const recipientA = "1111111111" + "00";
const T = new Date("2026-12-26T06:32:00.000Z"); // 12:02 PM IST
const at = (ms) => new Date(T.getTime() + ms);
const cycle = (ms, owner) => svc.runFollowUpReminderCycle(at(ms), owner, () => at(ms));

function reset() {
  leads.length = 0; reminders.length = 0; sent.length = 0; releases.length = 0;
  quotaLeft = 100; seq = 0; indexOk = true; planActive = true;
  sendBehaviour = async () => ({ data: { messages: [{ id: `wamid.${sent.length}` }] } });
  settingsByUser = {
    [OWNER_A]: { enabled: true, recipientNumber: recipientA, timezone: "Asia/Kolkata" },
    [OWNER_B]: { enabled: true, recipientNumber: "9".repeat(11), timezone: "Asia/Kolkata" },
  };
}
const addLead = (over = {}, fu = {}) => {
  const lead = { _id: oid(10), userId: OWNER_A, name: "Testing Manjul", phone: "8".repeat(10), service: "Tummy tuck-surgery",
    followUps: [{ _id: oid(100), date: T, status: "Scheduled", reminder: true, completedAt: null, attemptCount: 0, ...fu }], ...over };
  leads.push(lead);
  return lead;
};

// ---------- 1. first message ----------
test("1st reminder at the scheduled time with the approved 4-parameter template", async () => {
  reset(); addLead();
  await cycle(-60000);
  assert.equal(sent.length, 0, "not due yet");
  await cycle(3000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].template.name, "followup_reminder");
  assert.equal(sent[0].template.language.code, "en");
  assert.deepEqual(
    sent[0].template.components[0].parameters.map((p) => p.text),
    ["Testing Manjul", "8".repeat(10), "Tummy tuck-surgery", "26 Dec 2026, 12:02 PM"]
  );
  assert.equal(sent[0].to, recipientA);
  assert.ok(!JSON.stringify(sent[0].template).includes(recipientA), "client's number never in the text");
  assert.equal(reminders[0].messageCount, 1);
  assert.ok(reminders[0].firstSentAt);
});

// ---------- the reported bug: same reminder sent 4 times ----------
test("REGRESSION: many scheduler ticks and many processes never repeat a message", async () => {
  reset(); addLead();
  // 3 PM2 workers, each ticking every 10s for a minute, around the due time
  const workers = ["w1", "w2", "w3"];
  for (let s = 0; s <= 60; s += 10) {
    await Promise.all(workers.map((w) => cycle(s * 1000, w)));
  }
  assert.equal(sent.length, 1, "exactly one message before the 5-minute mark");
  assert.equal(reminders.length, 1, "one reminder record only");
});

test("REGRESSION: duplicate records cannot be created; old duplicates are cleaned and index is verified", async () => {
  reset(); addLead();
  const lead = leads[0];
  const key = { userId: OWNER_A, leadId: lead._id, followUpId: lead.followUps[0]._id, scheduledFor: T };
  const FR = require("../models/FollowUpReminder");
  await FR.create({ ...key });
  await assert.rejects(() => FR.create({ ...key }), (e) => e.code === 11000);

  // simulate 3 leftover duplicates from the old version
  reminders.push({ _id: "d1", ...key }, { _id: "d2", ...key });
  assert.equal(reminders.length, 3);
  const result = await svc.ensureReminderIndexes();
  assert.equal(reminders.length, 1);
  assert.equal(result.removedDuplicateGroups, 1);
});

test("scheduler refuses to start when the unique index cannot be guaranteed", async () => {
  reset(); addLead(); indexOk = false;
  const timer = await svc.startFollowUpReminderScheduler({ intervalMs: 1000 });
  assert.equal(timer, null);
  assert.equal(sent.length, 0);
});

// ---------- 2. second message ----------
test("2nd reminder is due exactly 5 minutes after Meta's successful response (not after the cycle started)", async () => {
  reset(); addLead();
  // Meta takes 4 seconds to answer: cycle starts at +2s, response arrives at +6s
  let simNow = at(2000);
  const clock = () => new Date(simNow);
  sendBehaviour = async () => { simNow = at(6000); return { data: { messages: [{ id: "wamid.first" }] } }; };

  await svc.runFollowUpReminderCycle(at(2000), "w1", clock);
  assert.equal(sent.length, 1);
  const responseTime = at(6000).getTime();
  assert.equal(reminders[0].firstSentAt.getTime(), responseTime, "timestamp = Meta response time");
  assert.equal(reminders[0].nextDueAt.getTime(), responseTime + 5 * MIN);

  sendBehaviour = async () => ({ data: { messages: [{ id: "wamid.second" }] } });
  await svc.runFollowUpReminderCycle(new Date(responseTime + 5 * MIN - 1), "w1", () => new Date(responseTime + 5 * MIN - 1));
  assert.equal(sent.length, 1, "1 ms early: must not send");
  // the old (cycle-start based) time would already have fired by now
  await svc.runFollowUpReminderCycle(at(2000 + 5 * MIN), "w1", () => at(2000 + 5 * MIN));
  assert.equal(sent.length, 1, "5 min after cycle start is NOT 5 min after the response");

  await svc.runFollowUpReminderCycle(new Date(responseTime + 5 * MIN), "w1", () => new Date(responseTime + 5 * MIN));
  assert.equal(sent.length, 2, "exactly 5 minutes after the response");
  assert.equal(reminders[0].status, "done");
  assert.equal(reminders[0].secondSentAt.getTime() - reminders[0].firstSentAt.getTime(), 5 * MIN);
  assert.equal(reminders[0].messageIds.length, 2);
});

// ---------- 4. never a third ----------
test("never more than 2 messages, however long the scheduler keeps running", async () => {
  reset(); addLead();
  for (let s = 0; s <= 40 * 60; s += 10) await Promise.all([cycle(s * 1000, "a"), cycle(s * 1000, "b")]);
  assert.equal(sent.length, 2);
  assert.equal(reminders[0].messageCount, 2);
});

test("hard cap: a record that already has 2 messages is closed, not sent again", async () => {
  reset(); const lead = addLead();
  reminders.push({ _id: "capped", userId: OWNER_A, leadId: lead._id, followUpId: lead.followUps[0]._id, scheduledFor: T,
    status: "active", messageCount: 2, inFlight: 0, nextDueAt: at(0), lockOwner: "x", followUpStatus: "Scheduled", attemptSnapshot: 0 });
  await svc.deliverReminder(reminders[0], at(1000), "x");
  assert.equal(sent.length, 0);
  assert.equal(reminders[0].status, "done");
});

// ---------- 3. cancellation of the 2nd reminder ----------
for (const [label, mutate, reason] of [
  ["completed", (fu) => { fu.completedAt = new Date(); fu.status = "Completed"; }, "completed_or_disabled"],
  ["status changed", (fu) => { fu.status = "Call attempted"; }, "status_changed"],
  ["attempt recorded", (fu) => { fu.attemptCount = 1; }, "status_changed"],
  ["rescheduled", (fu) => { fu.date = new Date(T.getTime() + 60 * MIN); fu.status = "Rescheduled"; }, "rescheduled"],
  ["deleted", (fu, lead) => { lead.followUps.length = 0; }, "follow_up_removed"],
  ["lead deleted", (fu, lead) => { leads.length = 0; }, "follow_up_removed"],
]) {
  test(`2nd reminder is cancelled when the follow-up is ${label}`, async () => {
    reset(); const lead = addLead();
    await cycle(2000);
    assert.equal(sent.length, 1);
    mutate(lead.followUps[0], lead);
    await cycle(2000 + 5 * MIN + 1000);
    assert.equal(sent.length, 1, "no second message");
    assert.equal(reminders[0].status, "cancelled");
    assert.equal(reminders[0].reason, reason);
    assert.equal(reminders[0].messageCount, 1);
  });
}

test("rescheduling fires a fresh pair for the new time and never touches the old one", async () => {
  reset(); const lead = addLead();
  lead.followUps[0].date = new Date(T.getTime() + 3 * 60 * MIN);
  lead.followUps[0].status = "Rescheduled";
  await cycle(1000);
  assert.equal(sent.length, 0, "old time must not fire");
  await cycle(3 * 60 * MIN + 1000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].template.components[0].parameters[3].text, "26 Dec 2026, 03:02 PM");
  await cycle(3 * 60 * MIN + 1000 + 5 * MIN);
  assert.equal(sent.length, 2);
});

test("completed / reminder-off / deleted follow-ups never get a first message", async () => {
  reset();
  addLead({ _id: oid(11) }, { completedAt: new Date(), status: "Completed" });
  addLead({ _id: oid(12) }, { reminder: false });
  addLead({ _id: oid(13) }, { status: "Treatment completed" });
  addLead({ _id: oid(14), followUps: [] });
  await cycle(1000);
  assert.equal(sent.length, 0);
});

// ---------- 6. locking / idempotency ----------
test("a leased reminder cannot be taken by another process until the lease expires", async () => {
  reset(); addLead();
  await cycle(0, "w1");          // sends the 1st
  assert.equal(sent.length, 1);
  // w1 crashes while holding the lock for the 2nd message
  const r = reminders[0];
  r.lockedUntil = at(5 * MIN + 2 * MIN); r.lockOwner = "w1";
  await cycle(5 * MIN + 1000, "w2");
  assert.equal(sent.length, 1, "w2 must wait while w1 holds the lease");
});

test("crash after 'send started' is never retried (would risk a duplicate)", async () => {
  reset(); addLead();
  await cycle(0, "w1");
  const r = reminders[0];
  Object.assign(r, { inFlight: 2, lockOwner: "w1", lockedUntil: at(5 * MIN) }); // died mid-send of the 2nd
  await cycle(5 * MIN + 3 * MIN, "w2");
  assert.equal(sent.length, 1);
  assert.equal(r.status, "failed");
  assert.equal(r.reason, "interrupted_uncertain");
});

// ---------- tenant / settings ----------
test("uses only the owning client's settings", async () => {
  reset();
  addLead({ _id: oid(20), userId: OWNER_B, name: "Other Client Lead" });
  await cycle(1000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "9".repeat(11));
  assert.notEqual(sent[0].to, recipientA);
});

test("lead notifications switched off, or no number: nothing sent (either message)", async () => {
  for (const patch of [{ enabled: false }, { recipientNumber: "" }]) {
    reset(); addLead();
    Object.assign(settingsByUser[OWNER_A], patch);
    await cycle(1000);
    assert.equal(sent.length, 0);
    assert.equal(reminders[0].status, "skipped");
  }
  // switched off between the 1st and 2nd message
  reset(); addLead();
  await cycle(1000);
  settingsByUser[OWNER_A].enabled = false;
  await cycle(1000 + 5 * MIN);
  assert.equal(sent.length, 1);
  assert.equal(reminders[0].status, "skipped");
});

test("date-time is rendered in the client's own timezone", () => {
  assert.equal(svc.formatFollowUpDateTime(T, "Asia/Kolkata"), "26 Dec 2026, 12:02 PM");
  assert.equal(svc.formatFollowUpDateTime(T, "America/New_York"), "26 Dec 2026, 01:32 AM");
});

// ---------- restart / retry ----------
test("restart: a missed reminder is sent once after downtime; very old ones are not", async () => {
  reset(); addLead();
  await cycle(45 * MIN);
  assert.equal(sent.length, 1);

  reset(); addLead();
  await cycle(5 * 60 * MIN);
  assert.equal(sent.length, 0);
});

test("temporary Meta error is retried; the retry does not become an extra message", async () => {
  reset(); addLead();
  let calls = 0;
  sendBehaviour = async () => {
    calls++;
    if (calls === 1) { const e = new Error("x"); e.response = { status: 503, data: {} }; throw e; }
    return { data: { messages: [{ id: "ok" }] } };
  };
  await cycle(1000);
  assert.equal(reminders[0].messageCount, 0);
  assert.equal(releases.length, 1, "credit returned when Meta rejected");
  await cycle(1000 + 5 * MIN);       // retry succeeds -> 1st message
  assert.equal(reminders[0].messageCount, 1);
  assert.equal(calls, 2);
  await cycle(1000 + 5 * MIN + 5 * MIN);
  assert.equal(sent.length, 3, "2 attempts for message 1 (1 failed) + message 2");
  assert.equal(reminders[0].messageCount, 2);
});

test("timeout is not retried (message may have been delivered)", async () => {
  reset(); addLead();
  sendBehaviour = async () => { const e = new Error("timeout of 30000ms exceeded"); e.code = "ECONNABORTED"; throw e; };
  await cycle(1000);
  await cycle(10 * MIN);
  assert.equal(sent.length, 1);
  assert.equal(reminders[0].status, "failed");
});

test("a rejected template is final, not retried", async () => {
  reset(); addLead();
  let calls = 0;
  sendBehaviour = async () => { calls++; const e = new Error("bad"); e.response = { status: 400, data: { error: { message: "(#132000) Number of parameters does not match" } } }; throw e; };
  await cycle(1000);
  await cycle(10 * MIN);
  assert.equal(calls, 1);
  assert.match(reminders[0].reason, /132000/);
});

test("quota exhausted or missing API credentials: skipped, nothing sent", async () => {
  reset(); addLead(); quotaLeft = 0;
  await cycle(1000);
  assert.equal(sent.length, 0);
  assert.equal(reminders[0].reason, "quota_exhausted");

  reset(); addLead();
  const saved = process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  await cycle(1000);
  process.env.WHATSAPP_ACCESS_TOKEN = saved;
  assert.equal(reminders[0].reason, "api_not_configured");
  assert.equal(releases.length, 1);
});

test("empty lead fields get safe fallbacks (Meta rejects empty parameters)", async () => {
  reset(); addLead({ name: "  Asha\nKumar ", phone: "", service: undefined });
  await cycle(1000);
  const params = sent[0].template.components[0].parameters.map((p) => p.text);
  assert.deepEqual(params.slice(0, 3), ["Asha Kumar", "Not provided", "Not specified"]);
});

test("expired plan: no reminder is sent; after renewal old reminders are not sent late", async () => {
  reset(); addLead();
  setPlanActive(false);
  await cycle(3000);
  assert.equal(sent.length, 0, "nothing sent while the plan is inactive");
  setPlanActive(true);
  await cycle(6000);
  assert.equal(sent.length, 0, "the stopped reminder is not revived after renewal");
});
