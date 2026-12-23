const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("os");
const path = require("path");
const fs = require("fs");

process.env.AI_DOCUMENT_STORAGE_DIR = fs.mkdtempSync(
  path.join(os.tmpdir(), "ai-docs-")
);

const {
  parseUpload,
  detectType,
  composeReply,
  isHealthcareCategory,
  storeFile,
  openStoredFile,
  sanitizeFileName,
  HEALTHCARE_CTA,
} = require("../services/aiDocumentService");

const b64 = (buffer) => buffer.toString("base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF");
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32),
]);

test("accepts valid PDF/PNG by signature, ignoring client name", () => {
  assert.equal(parseUpload({ fileName: "r.pdf", data: b64(PDF) }).type.mime, "application/pdf");
  const png = parseUpload({
    fileName: "x.pdf",
    data: "data:image/png;base64," + b64(PNG),
  });
  assert.equal(png.type.mime, "image/png");
});

test("rejects executables renamed as pdf, empty and non-base64 input", () => {
  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(40)]);
  assert.throws(() => parseUpload({ fileName: "a.pdf", data: b64(exe) }), /Unsupported/);
  assert.throws(() => parseUpload({ fileName: "a.pdf", data: "" }), /valid file/);
  assert.throws(() => parseUpload({ fileName: "a.pdf", data: "not base64!!" }), /valid file/);
});

test("rejects files over 5 MB", () => {
  const big = Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]);
  assert.throws(() => parseUpload({ fileName: "a.pdf", data: b64(big) }), /too large/);
});

test("txt only accepted when it is text", () => {
  assert.ok(detectType(Buffer.from("hello world, this is text"), "n.txt"));
  assert.equal(detectType(Buffer.from([1, 2, 0, 4, 5, 6, 7, 8, 9]), "n.txt"), null);
  assert.equal(detectType(Buffer.from("hello world, this is text"), "n.bin"), null);
});

test("file names are sanitised", () => {
  assert.equal(sanitizeFileName("../../etc/passwd"), "passwd");
  assert.equal(sanitizeFileName("a<b>.pdf"), "ab.pdf");
});

test("storage round-trips and blocks path traversal", async () => {
  const key = await storeFile({
    ownerId: "owner1",
    buffer: PDF,
    type: { ext: "pdf" },
  });
  const chunks = [];
  for await (const c of openStoredFile(key)) chunks.push(c);
  assert.deepEqual(Buffer.concat(chunks), PDF);
  assert.throws(() => openStoredFile("../../secret"), /Invalid storage key/);
});

test("category drives healthcare behaviour", () => {
  assert.equal(isHealthcareCategory("Healthcare"), true);
  assert.equal(isHealthcareCategory("Real Estate"), false);
  assert.equal(isHealthcareCategory(""), false);
});

test("healthcare reply uses the required consultation wording", () => {
  const text = composeReply({
    isHealthcare: true,
    analysis: { ok: true, reply: "Thanks for sharing your report." },
    haveContact: false,
  });
  assert.ok(text.endsWith(HEALTHCARE_CTA));
});

test("non-healthcare replies never mention healthcare terms", () => {
  const banned = /doctor|prescription|appointment|consultation|patient|clinic|medical/i;
  for (const analysis of [{ ok: true, reply: "Thanks for the brief." }, { ok: false }]) {
    for (const haveContact of [true, false]) {
      const text = composeReply({ isHealthcare: false, analysis, haveContact });
      assert.doesNotMatch(text, banned);
    }
  }
});

test("unreadable healthcare document does not claim it was reviewed", () => {
  const text = composeReply({ isHealthcare: true, analysis: { ok: false }, haveContact: false });
  assert.doesNotMatch(text, /reviewed/);
  assert.doesNotMatch(text, /confirmed|booked/i);
});
