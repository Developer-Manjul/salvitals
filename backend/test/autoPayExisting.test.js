const test = require("node:test");
const assert = require("node:assert/strict");

const { planExistingSubscription } = require("../utils/autoPayExisting");

const act = (status, amountMatches = false) =>
    planExistingSubscription({ status, amountMatches }).action;

test("authorized mandates are reused", () => {
    assert.equal(act("active"), "already");
    assert.equal(act("authenticated"), "already");
});

test("an unauthorized subscription resumes when the amount matches", () => {
    assert.equal(act("created", true), "resume");
});

test("an unauthorized subscription with another amount is superseded, not blocking", () => {
    assert.equal(act("created", false), "supersede");
});

test("halted and paused subscriptions can be replaced", () => {
    assert.equal(act("halted"), "supersede");
    assert.equal(act("paused"), "supersede");
});

test("finished subscriptions are cleared", () => {
    for (const status of ["cancelled", "completed", "expired"]) {
        assert.equal(act(status), "clear");
    }
});

test("pending (retrying) and unknown statuses still block with a message", () => {
    for (const status of ["pending", "", "weird"]) {
        const plan = planExistingSubscription({ status });
        assert.equal(plan.action, "block");
        assert.ok(plan.message);
    }
});
