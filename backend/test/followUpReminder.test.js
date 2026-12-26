const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const stub = (rel, exports) => {
  const full = require.resolve(path.join("..", rel));
  require.cache[full] = { id: full, filename: full, loaded: true, exports };
};
const oid = (n) => String(n).padStart(24, "0");

// ---------- fakes ----------
const leads = [];
const reminders = [];
let settingsByUser = {};
let quotaLeft = 100;
const releases = [];

stub("models/Lead.js", {
  find: () => ({ select() { return this; }, limit() { return this; }, lean: async () => leads.map((l) => ({ ...l })) }),
  findOne: ({ _id, userId }) => ({
    select() { return this; },
    lean: async () => {
      const l = leads.find((x) => x._id === _id && x.userId === userId);
      return l ? { ...l } : null;
    },
  }),
});
stub("models/LeadWhatsAppSetting.js", {
  findOne: ({ userId }) => ({ lean: async () => settingsByUser[userId] || null }),
});
let seq = 0;
stub("models/FollowUpReminder.js", {
  create: async (d) => {
    if (reminders.some((r) => r.leadId === d.leadId && String(r.followUpId) === String(d.followUpId) &&
        new Date(r.scheduledFor).getTime() === new Date(d.scheduledFor).getTime())) {
      const e = new Error("dup"); e.code = 11000; throw e;
    }
    const row = { _id: `r${++seq}`, updatedAt: new Date(), ...d };
    reminders.push(row);
    return row;
  },
  updateOne: async ({ _id, status }, { $set }) => {
    const r = reminders.find((x) => x._id === _id && x.status === status);
    if (r) Object.assign(r, $set, { updatedAt: new Date() });
  },
  updateMany: async () => ({ modifiedCount: 0 }),
  findOneAndUpdate: async ({ status, retryAfter }, { $set, $inc }) => {
    const r = reminders.find((x) => x.status === status && x.retryAfter && x.retryAfter <= retryAfter.$lte);
    if (!r) return null;
    Object.assign(r, $set); r.attempts += $inc.attempts;
    return r;
  },
});
stub("services/leadWhatsAppService.js", {
  normalizePhone: (v) => String(v || "").replace(/\D/g, ""),
  reserveWhatsAppQuota: async () => (quotaLeft > 0 ? (quotaLeft--, { reserved: true, bucket: "free" }) : { reserved: false }),
  releaseWhatsAppQuota: async (u, b) => { releases.push([u, b]); },
});

const axios = require("axios");
const sent = [];
let sendBehaviour = async () => ({ data: { messages: [{ id: "wamid.X" }] } });
axios.post = async (url, body) => { sent.push(body); return sendBehaviour(body); };
process.env.WHATSAPP_ACCESS_TOKEN = "t";
process.env.WHATSAPP_PHONE_NUMBER_ID = "p";

const svc = require("../services/followUpReminderService");

const OWNER_A = oid(1), OWNER_B = oid(2);
const FIXED = 20; // placeholder digits assembled below, never a real number
const recipientA = "1".repeat(FIXED / 2) + "0".repeat(FIXED / 2 - 8);
const T = new Date("2026-12-25T08:30:00.000Z"); // 2:00 PM IST

function reset() {
  leads.length = 0; reminders.length = 0; sent.length = 0; releases.length = 0;
  quotaLeft = 100; seq = 0;
  sendBehaviour = async () => ({ data: { messages: [{ id: "wamid.X" }] } });
  settingsByUser = {
    [OWNER_A]: { enabled: true, recipientNumber: recipientA, timezone: "Asia/Kolkata" },
    [OWNER_B]: { enabled: true, recipientNumber: "9".repeat(11), timezone: "Asia/Kolkata" },
  };
}
const addLead = (over = {}, fu = {}) => {
  const lead = { _id: oid(10), userId: OWNER_A, name: "Rahul Sharma",
    followUps: [{ _id: oid(100), date: T, status: "Scheduled", reminder: true, completedAt: null, ...fu }], ...over };
  leads.push(lead);
  return lead;
};
const at = (ms) => new Date(T.getTime() + ms);

test("sends one reminder at the scheduled time using the approved 4-parameter template", async () => {
  reset(); addLead({ phone: "8".repeat(10), service: "Gynecomastia" });
  await svc.runFollowUpReminderCycle(at(-60000));
  assert.equal(sent.length, 0, "not due yet");

  await svc.runFollowUpReminderCycle(at(5000));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].template.name, "followup_reminder");
  assert.equal(sent[0].template.language.code, "en");
  assert.deepEqual(
    sent[0].template.components[0].parameters.map((p) => p.text),
    ["Rahul Sharma", "8".repeat(10), "Gynecomastia", "25 Dec 2026, 02:00 PM"]
  );
  assert.equal(sent[0].to, recipientA); // the client's configured number, not the lead's
  assert.equal(reminders[0].status, "sent");
});

test("Meta payload is exactly the approved template call; client's own number is never in the text", async () => {
  reset(); addLead({ phone: "8".repeat(10), service: "Gynecomastia" });
  await svc.runFollowUpReminderCycle(at(1000));
  const body = sent[0];
  assert.deepEqual(Object.keys(body).sort(), ["messaging_product", "template", "to", "type"]);
  assert.equal(body.messaging_product, "whatsapp");
  assert.equal(body.type, "template");
  assert.equal(body.template.name, svc.TEMPLATE_NAME);
  assert.equal(svc.TEMPLATE_NAME, "followup_reminder");
  assert.equal(svc.TEMPLATE_LANGUAGE, "en");
  assert.equal(body.template.components.length, 1);
  assert.equal(body.template.components[0].type, "body");
  assert.equal(body.template.components[0].parameters.length, 4);
  assert.ok(body.template.components[0].parameters.every((p) => p.type === "text"));
  const everything = JSON.stringify(body.template);
  assert.ok(!everything.includes(recipientA), "client's number must not be in the message");
});

test("a rejected template (e.g. wrong parameters) is final, not retried", async () => {
  reset(); addLead();
  let calls = 0;
  sendBehaviour = async () => { calls++; const e = new Error("bad"); e.response = { status: 400, data: { error: { message: "(#132000) Number of parameters does not match" } } }; throw e; };
  await svc.runFollowUpReminderCycle(at(1000));
  await svc.runFollowUpReminderCycle(at(10 * 60000));
  assert.equal(calls, 1);
  assert.equal(reminders[0].status, "failed");
  assert.match(reminders[0].reason, /132000/);
});

test("empty lead fields get safe fallbacks (Meta rejects empty parameters)", async () => {
  reset(); addLead({ name: "  Asha\nKumar ", phone: "", service: undefined });
  await svc.runFollowUpReminderCycle(at(1000));
  const params = sent[0].template.components[0].parameters.map((p) => p.text);
  assert.deepEqual(params.slice(0, 3), ["Asha Kumar", "Not provided", "Not specified"]);
  assert.ok(params.every((text) => text.length > 0 && !/[\r\n]/.test(text)));
});

test("never sends the same reminder twice (repeated cycles, two schedulers)", async () => {
  reset(); addLead();
  await Promise.all([svc.runFollowUpReminderCycle(at(1000)), svc.runFollowUpReminderCycle(at(1000))]);
  await svc.runFollowUpReminderCycle(at(30000));
  await svc.runFollowUpReminderCycle(at(60000));
  assert.equal(sent.length, 1);
});

test("rescheduling cancels the old time and fires at the new time once", async () => {
  reset(); const lead = addLead();
  lead.followUps[0].date = new Date(T.getTime() + 3 * 3600000); // moved +3h before it fired
  lead.followUps[0].status = "Rescheduled";
  await svc.runFollowUpReminderCycle(at(1000));
  assert.equal(sent.length, 0, "old time must not fire");
  await svc.runFollowUpReminderCycle(at(3 * 3600000 + 1000));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].template.components[0].parameters[3].text, "25 Dec 2026, 05:00 PM");
});

test("completed, reminder-off and deleted follow-ups never send", async () => {
  reset();
  addLead({ _id: oid(11) }, { completedAt: new Date(), status: "Completed" });
  addLead({ _id: oid(12) }, { reminder: false });
  addLead({ _id: oid(13) }, { status: "Treatment completed" });
  addLead({ _id: oid(14), followUps: [] });
  await svc.runFollowUpReminderCycle(at(1000));
  assert.equal(sent.length, 0);
});

test("a follow-up completed right after pickup is cancelled before sending", async () => {
  reset(); const lead = addLead();
  const row = { _id: "rx", userId: OWNER_A, leadId: lead._id, followUpId: lead.followUps[0]._id,
    scheduledFor: T, status: "processing", attempts: 1 };
  reminders.push(row);
  lead.followUps[0].completedAt = new Date();
  await svc.deliverReminder(row, at(1000));
  assert.equal(sent.length, 0);
  assert.equal(row.status, "cancelled");
});

test("uses only the owning client's settings; other clients' leads are untouched", async () => {
  reset();
  addLead({ _id: oid(20), userId: OWNER_B, name: "Other Client Lead" });
  settingsByUser[OWNER_B].enabled = true;
  await svc.runFollowUpReminderCycle(at(1000));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "9".repeat(11));          // B's own number
  assert.notEqual(sent[0].to, recipientA);            // never A's
});

test("lead notifications switched off or no number: skipped, not sent", async () => {
  for (const patch of [{ enabled: false }, { recipientNumber: "" }]) {
    reset(); addLead();
    Object.assign(settingsByUser[OWNER_A], patch);
    await svc.runFollowUpReminderCycle(at(1000));
    assert.equal(sent.length, 0);
    assert.equal(reminders[0].status, "skipped");
  }
});

test("restart: a reminder missed during downtime is sent once; very old ones are not", async () => {
  reset(); addLead();
  await svc.runFollowUpReminderCycle(at(45 * 60000)); // server back 45 min late
  assert.equal(sent.length, 1);

  reset(); addLead();
  await svc.runFollowUpReminderCycle(at(5 * 3600000)); // 5h late: too stale
  assert.equal(sent.length, 0);
});

test("temporary Meta error is retried; a timeout is not (could duplicate)", async () => {
  reset(); addLead();
  let calls = 0;
  sendBehaviour = async () => {
    calls++;
    if (calls === 1) { const e = new Error("x"); e.response = { status: 503, data: {} }; throw e; }
    return { data: { messages: [{ id: "ok" }] } };
  };
  await svc.runFollowUpReminderCycle(at(1000));
  assert.equal(reminders[0].status, "pending");
  assert.equal(releases.length, 1, "credit returned when Meta rejected");
  await svc.runFollowUpReminderCycle(at(1000 + 5 * 60000));
  assert.equal(reminders[0].status, "sent");
  assert.equal(calls, 2);

  reset(); addLead();
  sendBehaviour = async () => { const e = new Error("timeout of 30000ms exceeded"); e.code = "ECONNABORTED"; throw e; };
  await svc.runFollowUpReminderCycle(at(1000));
  await svc.runFollowUpReminderCycle(at(10 * 60000));
  assert.equal(sent.length, 1, "no second attempt after a timeout");
  assert.equal(reminders[0].status, "failed");
});

test("quota exhausted: skipped, nothing sent", async () => {
  reset(); addLead(); quotaLeft = 0;
  await svc.runFollowUpReminderCycle(at(1000));
  assert.equal(sent.length, 0);
  assert.equal(reminders[0].reason, "quota_exhausted");
});

test("date-time is rendered in the client's own timezone", () => {
  assert.equal(svc.formatFollowUpDateTime(T, "Asia/Kolkata"), "25 Dec 2026, 02:00 PM");
  assert.equal(svc.formatFollowUpDateTime(T, "America/New_York"), "25 Dec 2026, 03:30 AM");
});

test("missing WhatsApp API credentials: skipped without retry storms", async () => {
  reset(); addLead();
  const saved = process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  await svc.runFollowUpReminderCycle(at(1000));
  process.env.WHATSAPP_ACCESS_TOKEN = saved;
  assert.equal(sent.length, 0);
  assert.equal(reminders[0].reason, "api_not_configured");
  assert.equal(releases.length, 1, "reserved credit returned");
});
