const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getSpamReason,
  hasInvalidPhone,
  cleanService,
} = require("../utils/websiteSpamFilter");

test("blocks bot submissions", () => {
  assert.equal(getSpamReason({ email: "nnoxdfnl@CheckForm.email" }), "blocked_email_domain");
  assert.equal(getSpamReason({ company_website: "x" }), "honeypot");
});

test("lets real enquiries through", () => {
  assert.equal(getSpamReason({ name: "Dharmendra Kumar", email: "" }), "");
  assert.equal(getSpamReason({ email: "patient@gmail.com" }), "");
  for (const phone of ["9975134602", "+91 99751 34602", "+1-520-852-5472"]) {
    assert.equal(hasInvalidPhone(phone), false, phone);
  }
});

test("rejects impossible phone numbers", () => {
  assert.equal(hasInvalidPhone("+1-103-793-4372"), true);
  assert.equal(hasInvalidPhone("12345"), true);
});

test("drops dropdown placeholder text only", () => {
  assert.equal(cleanService("Select treatment"), "");
  assert.equal(cleanService("Select Service"), "");
  assert.equal(cleanService("Hair Transplant"), "Hair Transplant");
});
