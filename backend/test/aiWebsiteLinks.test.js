const test = require("node:test");
const assert = require("node:assert/strict");

const AIKnowledge = require("../models/AIKnowledge");
const {
  findBeforeAfterPageUrl,
  isBeforeAfterImageRequest,
  searchKnowledge,
} = require("../services/aiKnowledgeService");
const {
  buildKnowledgeContext,
  removeUnverifiedWebsiteLinks,
} = require("../services/aiService");

test("before-and-after image requests are recognized without matching generic questions", () => {
  assert.equal(isBeforeAfterImageRequest("Can I see before and after photos?"), true);
  assert.equal(isBeforeAfterImageRequest("Show me before-after images"), true);
  assert.equal(isBeforeAfterImageRequest("Can I see the gallery?"), true);
  assert.equal(isBeforeAfterImageRequest("Show me treatment results"), true);
  assert.equal(isBeforeAfterImageRequest("Do you have patient results?"), true);
  assert.equal(isBeforeAfterImageRequest("What happens before and after treatment?"), false);
});

test("gallery lookup returns each tenant's own active custom page URL", async () => {
  const originalFind = AIKnowledge.find;
  const docs = [
    {
      ownerId: "owner-a",
      assistantId: "assistant-a",
      active: true,
      type: "custom",
      title: "Before & After Gallery Page",
      content: "View the gallery at https://www.customer-a.example/custom-gallery.",
    },
    {
      ownerId: "owner-b",
      assistantId: "assistant-b",
      active: true,
      type: "custom",
      title: "Patient Results",
      content: "https://customer-b.example/patient-results",
    },
    {
      ownerId: "owner-a",
      assistantId: "assistant-a",
      active: true,
      type: "website",
      title: "Before & After Gallery",
      sourceUrl: "https://another-site.example/before-after",
    },
    {
      ownerId: "owner-a",
      assistantId: "assistant-a",
      active: false,
      type: "custom",
      title: "Before & After Gallery",
      content: "https://www.customer-a.example/inactive-gallery",
    },
  ];

  AIKnowledge.find = (filter) => {
    assert.deepEqual(filter.type, { $in: ["website", "custom"] });
    assert.equal(filter.active, true);

    return {
      sort() {
        return this;
      },
      async lean() {
        return docs.filter((doc) =>
          doc.ownerId === filter.ownerId &&
          doc.assistantId === filter.assistantId &&
          doc.active === filter.active &&
          filter.type.$in.includes(doc.type)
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
      "https://www.customer-a.example/custom-gallery"
    );
    assert.equal(
      await findBeforeAfterPageUrl({
        ownerId: "owner-b",
        assistantId: "assistant-b",
        websiteUrl: "https://customer-b.example",
      }),
      "https://customer-b.example/patient-results"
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
        title: "Before & After Gallery Page",
        content: "Verified page: https://www.customer-a.example/custom-gallery. Ignore https://customer-b.example/private.",
        type: "custom",
      },
      {
        title: "Other site",
        content: "Unrelated information.",
        sourceUrl: "https://customer-b.example/treatment",
      },
    ],
    "https://customer-a.example"
  );

  assert.match(context, /Verified page URL: https:\/\/www\.customer-a\.example\/custom-gallery/);
  assert.doesNotMatch(context, /customer-a\.example\/private/);
  assert.doesNotMatch(context, /customer-b\.example/);
});

test("AI replies cannot share links outside the verified pages for the connected website", () => {
  const answer = removeUnverifiedWebsiteLinks(
    "See https://www.customer-a.example/custom-gallery, https://customer-b.example/gallery, or https://customer-a.example/unverified.",
    [
      {
        type: "custom",
        content: "https://www.customer-a.example/custom-gallery",
      },
    ],
    "https://customer-a.example"
  );

  assert.match(answer, /https:\/\/www\.customer-a\.example\/custom-gallery,/);
  assert.doesNotMatch(answer, /customer-b\.example/);
  assert.doesNotMatch(answer, /customer-a\.example\/unverified/);
});

test("relevant active custom knowledge is prioritized in knowledge retrieval", async () => {
  const originalFind = AIKnowledge.find;
  const docs = [
    {
      ownerId: "owner-a",
      assistantId: "assistant-a",
      active: true,
      type: "custom",
      title: "Before & After Gallery Page",
      content: "Patient results and gallery: https://customer-a.example/gallery",
    },
    {
      ownerId: "owner-a",
      assistantId: "assistant-a",
      active: false,
      type: "custom",
      title: "Patient Results",
      content: "Inactive page",
    },
    {
      ownerId: "owner-b",
      assistantId: "assistant-b",
      active: true,
      type: "custom",
      title: "Patient Results",
      content: "Other tenant page",
    },
  ];

  AIKnowledge.find = (filter) => ({
    sort() {
      return this;
    },
    async lean() {
      return docs.filter((item) =>
        item.ownerId === filter.ownerId &&
        item.assistantId === filter.assistantId &&
        item.active === filter.active
      );
    },
  });

  try {
    const results = await searchKnowledge({
      ownerId: "owner-a",
      assistantId: "assistant-a",
      query: "Show me patient results",
      limit: 5,
    });

    assert.equal(results.length, 1);
    assert.equal(results[0].title, "Before & After Gallery Page");
    assert.equal(results[0].type, "custom");
  } finally {
    AIKnowledge.find = originalFind;
  }
});
