const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("os");
const path = require("path");
const fs = require("fs");

process.env.AI_DOCUMENT_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "crm-docs-"));

const stub = (rel, exports) => {
  const full = require.resolve(path.join("..", rel));
  require.cache[full] = { id: full, filename: full, loaded: true, exports };
};

// ---- tiny in-memory model: equality, $or, $ne, null checks
function matches(doc, query) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === "$or") return cond.some((q) => matches(doc, q));
    const value = doc[key];
    if (cond && typeof cond === "object" && "$ne" in cond) return String(value) !== String(cond.$ne);
    if (cond === null) return value == null;
    return String(value) === String(cond);
  });
}
function model(rows) {
  const chain = (list) => ({
    select: () => chain(list),
    sort: () => chain(list),
    lean: async () => list.map((r) => ({ ...r })),
    then: (res, rej) => Promise.resolve(list).then(res, rej),
  });
  let n = 0;
  return {
    rows,
    find: (q) => chain(rows.filter((r) => matches(r, q))),
    findOne: (q) => {
      const found = rows.find((r) => matches(r, q));
      const c = chain(found ? [found] : []);
      c.select = () => c;
      c.lean = async () => (found ? { ...found } : null);
      c.then = (res, rej) => Promise.resolve(found || null).then(res, rej);
      return c;
    },
    countDocuments: async (q) => rows.filter((r) => matches(r, q)).length,
    exists: async (q) => rows.find((r) => matches(r, q)) || null,
    deleteOne: async (q) => { const i = rows.findIndex((r) => matches(r, q)); if (i > -1) rows.splice(i, 1); },
    updateOne: async () => {},
    create: async (d) => {
      const row = { _id: String(++n).padStart(24, "a"), createdAt: new Date(), deletedAt: null, ...d, async save() {} };
      rows.push(row);
      return row;
    },
  };
}

const OWNER = "507f1f77bcf86cd799439011";
const OTHER = "507f1f77bcf86cd799439012";
const LEAD = "507f1f77bcf86cd799439021";
const CONTACT = "507f1f77bcf86cd799439031";

const Lead = model([{ _id: LEAD, userId: OWNER }]);
const Contact = model([{ _id: CONTACT, userId: OWNER, leadId: LEAD, deletedAt: null }]);
const CrmDocument = model([]);
const AIDocument = model([]);
stub("models/Lead.js", Lead);
stub("models/Contact.js", Contact);
stub("models/CrmDocument.js", CrmDocument);
stub("models/AIDocument.js", AIDocument);

let perms = ["leads.view", "leads.edit", "leads.delete", "contacts.view", "contacts.edit", "contacts.delete"];
let ctx = { workspaceOwnerId: OWNER, user: { _id: "u1", name: "Asha" } };
stub("utils/workspace.js", {
  getWorkspaceContext: async () => ctx,
  hasPermission: (_c, p) => perms.includes(p),
});

const controller = require("../controllers/crmDocumentController");

const PDF = (text) => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`);
const call = (fn, { body = {}, query = {}, params = {} } = {}) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ s: this.statusCode, b }); },
      setHeader() {},
    };
    fn({ body, query, params }, res);
  });
const upload = (target, name, buf) =>
  call(controller.uploadDocument, { body: { ...target, fileName: name, data: buf.toString("base64") } });

test("lead upload shows on the linked contact, and vice versa", async () => {
  let r = await upload({ leadId: LEAD }, "a.pdf", PDF("one"));
  assert.equal(r.s, 201);
  r = await upload({ contactId: CONTACT }, "b.pdf", PDF("two"));
  assert.equal(r.s, 201);

  const fromLead = await call(controller.listDocuments, { query: { leadId: LEAD } });
  const fromContact = await call(controller.listDocuments, { query: { contactId: CONTACT } });
  assert.deepEqual(fromLead.b.documents.map((d) => d.name).sort(), ["a.pdf", "b.pdf"]);
  assert.deepEqual(fromContact.b.documents.map((d) => d.name).sort(), ["a.pdf", "b.pdf"]);
});

test("same file is not stored twice, even via the other page", async () => {
  const r = await upload({ contactId: CONTACT }, "copy.pdf", PDF("one"));
  assert.equal(r.s, 409);
  assert.equal(r.b.duplicate, true);
  assert.equal(CrmDocument.rows.length, 2);
});

test("lead-only record (no contact) works from the contact page id", async () => {
  const L2 = "507f1f77bcf86cd799439022";
  Lead.rows.push({ _id: L2, userId: OWNER });
  const r = await upload({ contactId: L2 }, "x.pdf", PDF("three"));
  assert.equal(r.s, 201);
  const list = await call(controller.listDocuments, { query: { leadId: L2 } });
  assert.equal(list.b.documents.length, 1);
});

test("AI chat documents appear in the lead's list", async () => {
  AIDocument.rows.push({ _id: "bbbbbbbbbbbbbbbbbbbbbbbb", ownerId: OWNER, leadId: LEAD, originalName: "chat.jpg", mimeType: "image/jpeg", size: 5, createdAt: new Date(), storageKey: "k" });
  const list = await call(controller.listDocuments, { query: { leadId: LEAD } });
  assert.ok(list.b.documents.some((d) => d.source === "ai_chat"));
});

test("other workspaces cannot see, upload to, or open these records", async () => {
  ctx = { workspaceOwnerId: OTHER, user: { _id: "u2" } };
  assert.equal((await call(controller.listDocuments, { query: { leadId: LEAD } })).s, 404);
  assert.equal((await upload({ leadId: LEAD }, "z.pdf", PDF("z"))).s, 404);
  assert.equal((await call(controller.downloadDocument, { params: { id: CrmDocument.rows[0]._id } })).s, 404);
  assert.equal((await call(controller.deleteDocument, { params: { id: CrmDocument.rows[0]._id } })).s, 404);
  ctx = { workspaceOwnerId: OWNER, user: { _id: "u1", name: "Asha" } };
});

test("type, size and permission checks", async () => {
  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(40)]);
  assert.equal((await upload({ leadId: LEAD }, "evil.pdf", exe)).s, 415);
  // .webp/.txt are chat-only types, not allowed in CRM documents
  assert.equal((await upload({ leadId: LEAD }, "n.txt", Buffer.from("plain text here"))).s, 415);
  const big = Buffer.concat([PDF("big"), Buffer.alloc(5 * 1024 * 1024)]);
  assert.equal((await upload({ leadId: LEAD }, "big.pdf", big)).s, 413);

  perms = ["leads.view", "contacts.view"];
  assert.equal((await upload({ leadId: LEAD }, "ro.pdf", PDF("ro"))).s, 403);
  assert.equal((await call(controller.deleteDocument, { params: { id: CrmDocument.rows[0]._id } })).s, 403);
  perms = ["leads.view", "leads.edit", "leads.delete", "contacts.view", "contacts.edit", "contacts.delete"];
});

test("docx accepted only with real docx structure", async () => {
  const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("[Content_Types].xml word/document.xml")]);
  assert.equal((await upload({ leadId: LEAD }, "cv.docx", docx)).s, 201);
  const fakeZip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("just a zip archive")]);
  assert.equal((await upload({ leadId: LEAD }, "fake.docx", fakeZip)).s, 415);
});

test("delete removes the document from both pages", async () => {
  const id = CrmDocument.rows[0]._id;
  assert.equal((await call(controller.deleteDocument, { params: { id } })).s, 200);
  const fromContact = await call(controller.listDocuments, { query: { contactId: CONTACT } });
  assert.ok(!fromContact.b.documents.some((d) => d._id === id));
});
