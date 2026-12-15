const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getChatMessageParts,
  renderChatMessage,
  script,
} = require("../controllers/aiWidgetController");

test("gallery URLs render as labeled links with safe new-tab attributes", () => {
  const message =
    "You can view the verified Before & After page here: https://customer.example/before-after.";
  const originalDocument = global.document;
  const createdNodes = [];

  global.document = {
    createTextNode(value) {
      return { type: "text", value };
    },
    createElement(tagName) {
      return {
        type: "element",
        tagName,
        attributes: {},
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        textContent: "",
      };
    },
  };

  try {
    const element = {
      textContent: "",
      appendChild(node) {
        createdNodes.push(node);
      },
    };

    renderChatMessage(element, message);

    const link = createdNodes.find((node) => node.tagName === "a");
    assert.ok(link);
    assert.equal(link.attributes.href, "https://customer.example/before-after");
    assert.equal(link.attributes.target, "_blank");
    assert.equal(link.attributes.rel, "noopener noreferrer");
    assert.equal(link.textContent, "View Before & After Gallery");
    assert.ok(
      createdNodes.some(
        (node) => node.type === "text" && node.value === "."
      )
    );
  } finally {
    if (originalDocument === undefined) {
      delete global.document;
    } else {
      global.document = originalDocument;
    }
  }
});

test("link parsing leaves unsafe schemes as plain text", () => {
  assert.deepEqual(
    getChatMessageParts("Open javascript:alert(1)"),
    [{ type: "text", value: "Open javascript:alert(1)" }]
  );
});

test("served widget script includes the link renderer and compiles", () => {
  let widgetScript = "";

  script(
    {},
    {
      setHeader() {},
      send(value) {
        widgetScript = value;
      },
    }
  );

  assert.match(widgetScript, /target", "_blank"/);
  assert.match(widgetScript, /noopener noreferrer/);
  assert.doesNotThrow(() => new Function(widgetScript));
});
