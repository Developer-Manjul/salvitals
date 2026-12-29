const test = require("node:test");
const assert = require("node:assert/strict");

const access = require("../utils/subscriptionAccess");
const AIAssistant = require("../models/AIAssistant");

let current = { expired: false };
access.getWorkspaceSubscriptionAccess = async () => current;
AIAssistant.findById = () => ({
    select: () => ({ lean: async () => ({ ownerId: "owner1" }) }),
});

const router = require("../routes/aiWidgetRoutes");
const gate = router.stack[0].handle;
const ID = "64b000000000000000000001";

const run = (req) =>
    new Promise((resolve) => {
        const res = {
            status(code) {
                this.code = code;
                return this;
            },
            json(body) {
                resolve({ code: this.code, body });
            },
        };
        gate({ method: "POST", query: {}, params: {}, body: {}, ...req }, res, () =>
            resolve("next")
        );
    });

test("active plan: widget keeps working", async () => {
    current = { expired: false, active: true };
    assert.equal(await run({ path: "/message", body: { assistantId: ID } }), "next");
});

test("expired plan: config, start, message and upload are all blocked", async () => {
    current = { expired: true };
    for (const [path, extra] of [
        ["/config/" + ID, {}],
        ["/start", { body: { assistantId: ID } }],
        ["/message", { body: { assistantId: ID } }],
        ["/upload", { body: { assistantId: ID } }],
        ["/messages", { query: { assistantId: ID } }],
    ]) {
        const result = await run({ path, ...extra });
        assert.equal(result.code, 404, path);
        assert.equal(result.body.code, "AI_ASSISTANT_UNAVAILABLE");
    }
});

test("never bought a plan: widget is blocked too", async () => {
    current = { expired: false, noPlan: true };
    const result = await run({ path: "/message", body: { assistantId: ID } });
    assert.equal(result.code, 404);
});

test("renewed plan: widget works again", async () => {
    current = { expired: false, active: true };
    assert.equal(await run({ path: "/start", body: { assistantId: ID } }), "next");
});

test("script.js stays reachable", async () => {
    current = { expired: true };
    assert.equal(await run({ path: "/script.js" }), "next");
});
