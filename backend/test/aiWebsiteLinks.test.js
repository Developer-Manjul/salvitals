const test = require("node:test");
const assert = require("node:assert/strict");

const AIKnowledge = require("../models/AIKnowledge");
const {
  findBeforeAfterPageUrl,
  isBeforeAfterImageRequest,
} = require("../services/aiKnowledgeService");
const {
  buildKnowledgeContext,
  removeUnverifiedWebsiteLinks,
} = require("../services/aiService");

test("before-and-after image requests are recognized without matching generic questions", () => {
  assert.equal(isBeforeAfterImageRequest("Can I see before and after photos?"), true);
  assert.equal(isBeforeAfterImageRequest("Show me before-after images"), true);
  assert.equal(isBeforeAfterImageRequest("What happens before and after treatment?"), false);
});

test("before-and-after fallback only returns a crawled page from the assistant's connected site", async () => {
  const originalFind = AIKnowledge.find;
  const docs = [
    {
      ownerId: "owner-a",
      assistantId: "assistant-a",
      active: true,
      type: "website",
      title: "Before & After Gallery",
      sourceUrl: "https://www.customer-a.example/before-after",
      metadata: { pageTitle: "Before & After Gallery" },
    },
    {
      ownerId: "owner-b",
      assistantId: "assistant-b",
      active: true,
      type: "website",
      title: "Before & After Gallery",
      sourceUrl: "https://customer-b.example/before-after",
    },
    {
      ownerId: "owner-a",
      assistantId: "assistant-a",
      active: true,
      type: "website",
      title: "Before & After Gallery",
      sourceUrl: "https://another-site.example/before-after",
    },
  ];

  AIKnowledge.find = (filter) => {
    assert.deepEqual(filter, {
      ownerId: "owner-a",
      assistantId: "assistant-a",
      active: true,
      type: "website",
    });

    return {
      sort() {
        return this;
      },
      async lean() {
        return docs.filter((doc) =>
          doc.ownerId === filter.ownerId &&
          doc.assistantId === filter.assistantId &&
          doc.active === filter.active &&
          doc.type === filter.type
        );
      },
    };
  };

  try {
    assert.equal(
      await findBeforeAfterPageUrl({
        ownerId: "owner-a",
        assistantId: "assistant-a",
        websiteUrl: "https://customer-a.example",
      }),
      "https://www.customer-a.example/before-after"
    );
    assert.equal(
      await findBeforeAfterPageUrl({
        ownerId: "owner-a",
        assistantId: "assistant-a",
        websiteUrl: "",
      }),
      ""
    );
    assert.equal(
      await findBeforeAfterPageUrl({
        ownerId: "owner-a",
        assistantId: "assistant-a",
        websiteUrl: "https://customer-b.example",
      }),
      ""
    );
  } finally {
    AIKnowledge.find = originalFind;
  }
});

test("AI context includes only verified URLs from the connected website", () => {
  const context = buildKnowledgeContext(
    [
      {
        title: "Treatment page",
        content: "Verified treatment information.",
        sourceUrl: "https://www.customer-a.example/treatment",
      },
      {
        title: "Other site",
        content: "Unrelated information.",
        sourceUrl: "https://customer-b.example/treatment",
      },
    ],
    "https://customer-a.example"
  );

  assert.match(context, /Verified page URL: https:\/\/www\.customer-a\.example\/treatment/);
  assert.doesNotMatch(context, /customer-b\.example/);
});

test("AI replies cannot share links outside the verified pages for the connected website", () => {
  const answer = removeUnverifiedWebsiteLinks(
    "See https://customer-a.example/treatment, https://customer-b.example/gallery, or https://customer-a.example/unverified.",
    [
      {
        sourceUrl: "https://www.customer-a.example/treatment",
      },
    ],
    "https://customer-a.example"
  );

  assert.match(answer, /https:\/\/customer-a\.example\/treatment,/);
  assert.doesNotMatch(answer, /customer-b\.example/);
  assert.doesNotMatch(answer, /customer-a\.example\/unverified/);
});
