const AIKnowledge = require("../models/AIKnowledge");

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, " and ")
    .replace(/&quot;/gi, " ")
    .replace(/&#39;/gi, " ")
    .replace(/&#x27;/gi, " ")
    .replace(/[₹$€£]/g, " currency ")
    .replace(/[^a-z0-9\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(value) {
  return [
    ...new Set(
      normalizeText(value)
        .split(/\s+/)
        .filter((word) => word.length >= 2)
    ),
  ];
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "am",
  "was",
  "were",
  "be",
  "been",
  "being",
  "do",
  "does",
  "did",
  "can",
  "could",
  "would",
  "should",
  "will",
  "shall",
  "may",
  "might",
  "must",
  "please",
  "tell",
  "me",
  "give",
  "show",
  "know",
  "want",
  "need",
  "i",
  "we",
  "you",
  "your",
  "my",
  "our",
  "this",
  "that",
  "these",
  "those",
  "it",
  "its",
  "to",
  "of",
  "for",
  "in",
  "on",
  "at",
  "from",
  "with",
  "and",
  "or",
  "but",
  "about",
  "there",
  "here",
  "what",
  "which",
  "who",
  "where",
  "when",
  "why",
  "how",
  "has",
  "have",
  "had",
  "not",
  "no",
  "yes",
  "if",
  "then",
  "than",
  "also",
  "very",
  "just",
  "more",
  "some",
  "any",
  "all",
  "hello",
  "hi",
  "hey",
  "hai",
  "hain",
  "tha",
  "thi",
  "h",
  "kya",
  "ka",
  "ki",
  "ke",
  "ko",
  "se",
  "me",
  "mein",
  "mai",
  "par",
  "pe",
  "aur",
  "ya",
  "ye",
  "wo",
  "woh",
  "mujhe",
  "mujhko",
  "aap",
  "apka",
  "apki",
  "apke",
  "mera",
  "meri",
  "mere",
  "batao",
  "bata",
  "bataye",
  "chahiye",
  "kar",
  "karo",
  "kr",
]);

function meaningfulTokens(value) {
  return tokenize(value).filter(
    (token) => !STOP_WORDS.has(token)
  );
}

function buildKnowledgeSearchQuery(currentMessage, previousMessages = [], memoryContext = []) {
  const clean = (value, limit) => String(value || "").trim().slice(0, limit);
  const visitorContext = (Array.isArray(previousMessages) ? previousMessages : [])
    .filter((message) => message?.sender === "visitor" || message?.direction === "inbound")
    .slice(-4)
    .map((message) => clean(message?.message || message?.text, 500))
    .filter(Boolean);
  const memory = (Array.isArray(memoryContext) ? memoryContext : [])
    .map((value) => clean(value, 300))
    .filter(Boolean);
  return [...new Set([...visitorContext, ...memory, clean(currentMessage, 1200)])]
    .filter(Boolean)
    .join(" ")
    .trim()
    .slice(0, 2500);
}

function getWebsiteHost(value) {
  try {
    const url = new URL(String(value || ""));

    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      return "";
    }

    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch (_) {
    return "";
  }
}

function isVerifiedWebsiteUrl(sourceUrl, websiteUrl) {
  const connectedHost = getWebsiteHost(websiteUrl);

  return Boolean(
    connectedHost &&
    getWebsiteHost(sourceUrl) === connectedHost
  );
}

function extractUrlsFromText(value) {
  return [
    ...String(value || "").matchAll(/https?:\/\/[^\s<>"'`]+/gi),
  ]
    .map(([url]) => url.replace(/[),.;!?]+$/g, ""))
    .filter(Boolean);
}

function getVerifiedKnowledgeUrls(item, websiteUrl) {
  return [
    ...new Set([
      item?.sourceUrl,
      item?.metadata?.pageUrl,
      ...extractUrlsFromText(item?.content),
    ]
      .map((value) => String(value || "").trim())
      .filter((url) => isVerifiedWebsiteUrl(url, websiteUrl))),
  ];
}

function isVisualResultsRequest(value) {
  const normalized = normalizeText(value);
  const asksBeforeAfter =
    /\bbefore\s+(?:and\s+)?after\b/i.test(normalized);
  const asksGallery =
    /\bgaller(?:y|ies)\b/i.test(normalized);
  const asksTreatmentOrPatientResults =
    /\b(?:treatment|patient|case)\s+results?\b/i.test(normalized);
  const asksToSeeImagesOrResults =
    /\b(image|images|photo|photos|picture|pictures|pic|pics|gallery|galleries|result|results|show|see|view|send|share)\b/i.test(normalized);

  return (
    ((asksBeforeAfter || asksGallery) &&
      asksToSeeImagesOrResults) ||
    asksTreatmentOrPatientResults
  );
}

function isBeforeAfterImageRequest(value) {
  return isVisualResultsRequest(value);
}

function isVisualResultsKnowledge(item) {
  const pageText = normalizeText([
    item?.title,
    item?.metadata?.pageTitle,
    item?.sourceUrl,
    item?.metadata?.pageUrl,
    item?.content,
  ].join(" "));

  return (
    /\bbefore\s+(?:and\s+)?after\b/i.test(pageText) ||
    /\bgaller(?:y|ies)\b/i.test(pageText) ||
    /\b(?:treatment|patient|case)\s+results?\b/i.test(pageText)
  );
}

async function findBeforeAfterPageUrl({
  ownerId,
  assistantId,
  websiteUrl,
}) {
  if (!getWebsiteHost(websiteUrl)) {
    return "";
  }

  const items = await AIKnowledge.find({
    ownerId,
    assistantId,
    active: true,
    type: { $in: ["website", "custom"] },
  })
    .sort({ updatedAt: -1 })
    .lean();

  const candidates = items
    .map((item) => {
      if (!isVisualResultsKnowledge(item)) {
        return null;
      }

      const urls = getVerifiedKnowledgeUrls(item, websiteUrl);

      if (!urls.length) {
        return null;
      }

      return urls.map((sourceUrl) => {
        const pathname = normalizeText(new URL(sourceUrl).pathname);
        const title = normalizeText(item?.title);
        const score =
          (/\bbefore\b[\s\S]*\bafter\b/i.test(pathname) ? 4 : 0) +
          (/\bbefore\b[\s\S]*\bafter\b/i.test(title) ? 3 : 0) +
          (/\bgaller(?:y|ies)\b/i.test(pathname) ? 3 : 0) +
          (/\bgaller(?:y|ies)\b/i.test(title) ? 2 : 0) +
          (/\b(?:treatment|patient|case)\s+results?\b/i.test(`${title} ${pathname}`) ? 2 : 0);

        return { sourceUrl, score };
      });
    })
    .filter(Boolean)
    .flat()
    .sort((a, b) => b.score - a.score);

  return candidates[0]?.sourceUrl || "";
}

const CONCEPTS = {
  price: [
    "price",
    "pricing",
    "cost",
    "fee",
    "fees",
    "charge",
    "charges",
    "rate",
    "rates",
    "amount",
    "rupees",
    "rs",
    "inr",
    "currency",
    "kitna",
    "kitne",
    "paisa",
    "paise",
  ],

  availability: [
  "available",
  "availability",
  "timing",
  "timings",
  "time",
  "opening",
  "opening hours",
  "opening time",
  "closing",
  "closing time",
  "working",
  "working hours",
  "clinic hours",
  "clinic timings",
  "business hours",
  "office hours",
  "operating hours",
  "consultation hours",
  "hours of operation",
  "open",
  "opened",
  "closed",
  "schedule",
  "today",
  "tomorrow",
  "morning",
  "afternoon",
  "evening",
  "night",
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "weekend",
  "is the clinic open",
  "clinic open",
  "clinic closed",
  "what time do you open",
  "what time do you close",
  "kab",
  "samay",
],

  appointment: [
    "appointment",
    "booking",
    "book",
    "reserve",
    "reservation",
    "schedule",
    "consultation",
    "consult",
    "meeting",
    "demo",
    "call",
    "enquiry",
    "inquiry",
    "register",
    "registration",
  ],

  credentials: [
    "qualification",
    "qualifications",
    "qualified",
    "education",
    "educational",
    "degree",
    "degrees",
    "study",
    "studied",
    "graduate",
    "graduation",
    "postgraduate",
    "background",
    "experience",
    "experienced",
    "years of experience",
    "training",
    "trained",
    "certification",
    "certifications",
    "certificate",
    "certified",
    "fellowship",
    "fellowships",
    "membership",
    "memberships",
    "credential",
    "credentials",
  ],

  person: [
    "person",
    "people",
    "team",
    "member",
    "owner",
    "founder",
    "expert",
    "specialist",
    "consultant",
    "manager",
    "staff",
    "employee",
    "doctor",
    "lawyer",
    "agent",
    "advisor",
    "director",
    "name",
  ],

  location: [
    "location",
    "address",
    "where",
    "located",
    "place",
    "office",
    "branch",
    "branches",
    "area",
    "city",
    "directions",
    "map",
    "near",
  ],

  service: [
    "service",
    "services",
    "product",
    "products",
    "solution",
    "solutions",
    "treatment",
    "treatments",
    "package",
    "packages",
    "plan",
    "plans",
    "offering",
    "offerings",
  ],

  contact: [
    "contact",
    "phone",
    "mobile",
    "number",
    "email",
    "whatsapp",
    "call",
    "reach",
    "connect",
  ],

  policy: [
    "policy",
    "policies",
    "refund",
    "cancellation",
    "cancel",
    "return",
    "returns",
    "terms",
    "condition",
    "conditions",
    "rules",
    "guarantee",
    "warranty",
  ],

  process: [
    "process",
    "procedure",
    "steps",
    "step",
    "how",
    "working",
    "works",
    "method",
    "way",
    "documents",
    "requirement",
    "requirements",
  ],
};

function escapeRegExp(value) {
  return String(value).replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );
}

function hasConcept(text, concept) {
  const normalized =
    normalizeText(text);

  const words =
    CONCEPTS[concept] || [];

  return words.some((word) => {
    const normalizedWord =
      normalizeText(word);

    if (!normalizedWord) {
      return false;
    }

    const pattern =
      new RegExp(
        `(^|\\s)${escapeRegExp(
          normalizedWord
        )}(?=\\s|$)`,
        "i"
      );

    return pattern.test(
      normalized
    );
  });
}

function getQueryConcepts(query) {
  const concepts = [];

  for (
    const concept of Object.keys(
      CONCEPTS
    )
  ) {
    if (
      hasConcept(
        query,
        concept
      )
    ) {
      concepts.push(
        concept
      );
    }
  }

  return concepts;
}

function getIntent(query) {
  const concepts =
    getQueryConcepts(query);

  if (
    concepts.includes(
      "credentials"
    )
  ) {
    return "credentials";
  }

  if (
    concepts.includes(
      "availability"
    )
  ) {
    return "availability";
  }

  if (
    concepts.includes("price")
  ) {
    return "price";
  }

  if (
    concepts.includes(
      "appointment"
    )
  ) {
    return "appointment";
  }

  if (
    concepts.includes("person")
  ) {
    return "person";
  }

  if (
    concepts.includes("location")
  ) {
    return "location";
  }

  if (
    concepts.includes("contact")
  ) {
    return "contact";
  }

  if (
    concepts.includes("policy")
  ) {
    return "policy";
  }

  if (
    concepts.includes("process")
  ) {
    return "process";
  }

  if (
    concepts.includes("service")
  ) {
    return "service";
  }

  return "general";
}

function getQueryTerms(query) {
  return [
    ...new Set(
      meaningfulTokens(query)
    ),
  ];
}

function buildDocumentFrequency(items) {
  const frequency =
    new Map();

  for (const item of items) {
    const text =
      normalizeText(
        `${item.title || ""} ${
          item.content || ""
        }`
      );

    const tokens =
      new Set(
        meaningfulTokens(text)
      );

    for (
      const token of tokens
    ) {
      frequency.set(
        token,
        (frequency.get(token) || 0) + 1
      );
    }
  }

  return frequency;
}

function getTokenWeight(
  token,
  documentFrequency,
  totalDocuments
) {
  const frequency =
    documentFrequency.get(
      token
    ) || 0;

  if (!frequency) {
    return 8;
  }

  const ratio =
    totalDocuments /
    frequency;

  let weight =
    Math.log(ratio + 1) * 5;

  const genericWords =
    new Set([
      "clinic",
      "hospital",
      "doctor",
      "service",
      "services",
      "product",
      "products",
      "company",
      "business",
      "team",
      "care",
      "best",
      "india",
      "delhi",
      "gurgaon",
      "office",
      "contact",
      "about",
    ]);

  if (
    genericWords.has(token)
  ) {
    weight *= 0.25;
  }

  return Math.max(
    Math.min(weight, 15),
    1
  );
}

function getImportantPhrases(query) {
  const normalized =
    normalizeText(query);

  const phrases = [];

  const phrasePatterns = [
    /\bhow much\b/g,
    /\bhow many\b/g,
    /\bhow long\b/g,
    /\bwhat time\b/g,
    /\bwhat is\b/g,
    /\bwho is\b/g,
    /\bwhere is\b/g,
    /\bwhen can\b/g,
    /\bwhen is\b/g,
    /\bcan i\b/g,
    /\bdo you\b/g,
    /\bis there\b/g,
    /\bkitne baje\b/g,
    /\bkitne ka\b/g,
    /\bkitne ki\b/g,
    /\bkitne ke\b/g,
    /\bkaise\b/g,
  ];

  for (
    const pattern of phrasePatterns
  ) {
    const matches =
      normalized.match(
        pattern
      );

    if (matches) {
      phrases.push(
        ...matches
      );
    }
  }

  return [
    ...new Set(phrases),
  ];
}

const CREDENTIAL_SIGNALS = [
  "qualification",
  "qualifications",
  "education",
  "educational",
  "degree",
  "degrees",
  "college",
  "university",
  "school",
  "studied",
  "graduate",
  "graduated",
  "postgraduate",
  "training",
  "trained",
  "certification",
  "certified",
  "certificate",
  "experience",
  "experienced",
  "fellowship",
  "membership",
  "credential",
  "credentials",
];

const PERSON_SIGNALS = [
  "doctor",
  "dr",
  "surgeon",
  "lawyer",
  "founder",
  "owner",
  "director",
  "manager",
  "specialist",
  "expert",
  "consultant",
  "advisor",
  "team",
  "staff",
  "member",
];

function scoreKnowledge(
  query,
  item,
  documentFrequency,
  totalDocuments,
  intentQuery = query
) {
  const queryText =
    normalizeText(query);

  if (!queryText) {
    return 0;
  }

  const originalTitle =
    String(
      item.title || ""
    );

  const originalContent =
    String(
      item.content || ""
    );

  const title =
    normalizeText(
      originalTitle
    );

  const content =
    normalizeText(
      originalContent
    );

  const intent =
    getIntent(intentQuery);

  const queryTerms =
    getQueryTerms(query);

  const queryTokens =
    meaningfulTokens(query);

  const importantPhrases =
    getImportantPhrases(query);

  let score = 0;

  if (
    title === queryText
  ) {
    score += 200;
  }

  if (
    title.includes(queryText)
  ) {
    score += 120;
  }

  if (
    content.includes(queryText)
  ) {
    score += 45;
  }

  for (
    const phrase of importantPhrases
  ) {
    if (
      title.includes(phrase)
    ) {
      score += 20;
    }

    if (
      content.includes(phrase)
    ) {
      score += 8;
    }
  }

  let titleMatches = 0;
  let contentMatches = 0;

  for (
    const token of queryTerms
  ) {
    const weight =
      getTokenWeight(
        token,
        documentFrequency,
        totalDocuments
      );

    if (
      title.includes(token)
    ) {
      score += weight * 6;
      titleMatches++;
    }

    if (
      content.includes(token)
    ) {
      score += weight;
      contentMatches++;
    }
  }

  if (
    queryTokens.length
  ) {
    const titleCoverage =
      titleMatches /
      queryTokens.length;

    const contentCoverage =
      contentMatches /
      queryTokens.length;

    if (
      titleCoverage >= 0.25
    ) {
      score += 15;
    }

    if (
      titleCoverage >= 0.5
    ) {
      score += 30;
    }

    if (
      contentCoverage >= 0.5
    ) {
      score += 20;
    }

    if (
      contentCoverage >= 0.75
    ) {
      score += 35;
    }

    if (
      contentCoverage >= 0.9
    ) {
      score += 45;
    }
  }

  if (
    intent === "credentials"
  ) {
    for (
      const signal of CREDENTIAL_SIGNALS
    ) {
      if (
        title.includes(signal)
      ) {
        score += 75;
      }
    }

    let credentialMatches = 0;

    for (
      const signal of CREDENTIAL_SIGNALS
    ) {
      if (
        content.includes(signal)
      ) {
        credentialMatches++;
      }
    }

    if (
      credentialMatches >= 1
    ) {
      score += 45;
    }

    if (
      credentialMatches >= 2
    ) {
      score += 35;
    }

    if (
      credentialMatches >= 3
    ) {
      score += 30;
    }

    const educationPatterns = [
      /\bcollege\b/i,
      /\buniversity\b/i,
      /\bdegree\b/i,
      /\bqualification\b/i,
      /\beducation\b/i,
      /\bgraduat/i,
      /\bpostgraduat/i,
      /\bcertif/i,
      /\btraining\b/i,
      /\bfellowship\b/i,
      /\bmembership\b/i,
    ];

    let educationPatternMatches =
      0;

    for (
      const pattern of educationPatterns
    ) {
      if (
        pattern.test(
          originalContent
        )
      ) {
        educationPatternMatches++;
      }
    }

    if (
      educationPatternMatches >= 1
    ) {
      score += 50;
    }

    if (
      educationPatternMatches >= 2
    ) {
      score += 35;
    }

    if (
      educationPatternMatches >= 3
    ) {
      score += 30;
    }

    if (
      /\b\d+\+?\s*(years?|yrs?)\s*(of)?\s*experience\b/i.test(
        originalContent
      )
    ) {
      score += 45;
    }

    if (
      /\bexperience\b/i.test(
        originalContent
      )
    ) {
      score += 20;
    }
  }

  if (
    intent === "person"
  ) {
    let titlePersonSignals = 0;

    for (
      const signal of PERSON_SIGNALS
    ) {
      if (
        title.includes(signal)
      ) {
        titlePersonSignals++;
      }
    }

    if (
      titlePersonSignals >= 1
    ) {
      score += 70;
    }

    if (
      titlePersonSignals >= 2
    ) {
      score += 25;
    }

    let contentPersonSignals = 0;

    for (
      const signal of PERSON_SIGNALS
    ) {
      if (
        content.includes(signal)
      ) {
        contentPersonSignals++;
      }
    }

    if (
      contentPersonSignals >= 1
    ) {
      score += 30;
    }

    if (
      contentPersonSignals >= 2
    ) {
      score += 20;
    }

    if (
      /\b[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}\b/.test(
        originalContent
      )
    ) {
      score += 25;
    }

    if (
      /\b[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}\b/.test(
        originalTitle
      )
    ) {
      score += 40;
    }
  }

  if (
    intent === "availability"
  ) {
    if (
      hasConcept(
        title,
        "availability"
      )
    ) {
      score += 70;
    }

    if (
      hasConcept(
        content,
        "availability"
      )
    ) {
      score += 35;
    }

    const availabilitySignals = [
        "working hours",
        "opening hours",
        "clinic hours",
        "business hours",
        "timings",
        "timing",
        "monday",
        "sunday",
        "open",
        "closed",
      ];

      if (
        availabilitySignals.some((signal) =>
          title.includes(normalizeText(signal))
        )
      ) {
        score += 70;
      }

      if (
        availabilitySignals.some((signal) =>
          content.includes(normalizeText(signal))
        )
      ) {
        score += 50;
      }

    const days = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ];

    for (
      const day of days
    ) {
      if (
        queryText.includes(day) &&
        content.includes(day)
      ) {
        score += 70;
      }
    }

    if (
      /\b\d{1,2}(:\d{2})?\s?(am|pm)\b/i.test(
        originalContent
      )
    ) {
      score += 30;
    }

    if (
      content.includes("open") ||
      content.includes("closed") ||
      content.includes("opening") ||
      content.includes("closing")
    ) {
      score += 30;
    }
  }

  if (
    intent === "price"
  ) {
    if (
      hasConcept(
        title,
        "price"
      )
    ) {
      score += 65;
    }

    if (
      hasConcept(
        content,
        "price"
      )
    ) {
      score += 35;
    }

    if (
      /₹\s?\d[\d,]*/i.test(
        originalContent
      ) ||
      /\b\d[\d,]*\s?(rs|inr|rupees)\b/i.test(
        originalContent
      )
    ) {
      score += 40;
    }
  }

  if (
    intent === "appointment"
  ) {
    if (
      hasConcept(
        title,
        "appointment"
      )
    ) {
      score += 60;
    }

    if (
      hasConcept(
        content,
        "appointment"
      )
    ) {
      score += 35;
    }
  }

  if (
    intent === "location"
  ) {
    if (
      hasConcept(
        title,
        "location"
      )
    ) {
      score += 60;
    }

    if (
      hasConcept(
        content,
        "location"
      )
    ) {
      score += 30;
    }
  }

  if (
    intent === "contact"
  ) {
    if (
      hasConcept(
        title,
        "contact"
      )
    ) {
      score += 60;
    }

    if (
      hasConcept(
        content,
        "contact"
      )
    ) {
      score += 35;
    }

    if (
      /\b\d{7,15}\b/.test(
        content
      )
    ) {
      score += 20;
    }

    if (
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(
        originalContent
      )
    ) {
      score += 20;
    }
  }

  if (
    intent === "policy"
  ) {
    if (
      hasConcept(
        title,
        "policy"
      )
    ) {
      score += 60;
    }

    if (
      hasConcept(
        content,
        "policy"
      )
    ) {
      score += 35;
    }
  }

  if (
    intent === "process"
  ) {
    if (
      hasConcept(
        title,
        "process"
      )
    ) {
      score += 60;
    }

    if (
      hasConcept(
        content,
        "process"
      )
    ) {
      score += 30;
    }
  }

  if (
    intent === "service"
  ) {
    if (
      hasConcept(
        title,
        "service"
      )
    ) {
      score += 55;
    }

    if (
      hasConcept(
        content,
        "service"
      )
    ) {
      score += 30;
    }
  }

  if (
    title.length > 0 &&
    queryTokens.some(
      (token) =>
        title.includes(token)
    )
  ) {
    score += 20;
  }

  const genericPages = [
    "home",
    "homepage",
    "welcome",
    "about us",
    "contact us",
  ];

  if (
    genericPages.includes(title) &&
    queryTokens.length < 3
  ) {
    score -= 20;
  }

  return Math.max(
    Math.round(score),
    0
  );
}

function diversifyResults(
  scoredResults,
  limit
) {
  const selected = [];
  const sourceCounts =
    new Map();

  for (
    const result of scoredResults
  ) {
    if (
      selected.length >= limit
    ) {
      break;
    }

    const source =
      String(
        result.item?.sourceUrl ||
          "manual"
      )
        .trim()
        .toLowerCase();

    const count =
      sourceCounts.get(
        source
      ) || 0;

    if (count === 0) {
      selected.push(result);

      sourceCounts.set(
        source,
        1
      );
    }
  }

  if (
    selected.length < limit
  ) {
    for (
      const result of scoredResults
    ) {
      if (
        selected.length >= limit
      ) {
        break;
      }

      if (
        selected.includes(result)
      ) {
        continue;
      }

      const source =
        String(
          result.item?.sourceUrl ||
            "manual"
        )
          .trim()
          .toLowerCase();

      const count =
        sourceCounts.get(
          source
        ) || 0;

      if (count >= 2) {
        continue;
      }

      selected.push(result);

      sourceCounts.set(
        source,
        count + 1
      );
    }
  }

  return selected;
}

async function searchKnowledge({
  ownerId,
  assistantId,
  query,
  intentQuery = query,
  limit = 5,
}) {
  const cleanQuery =
    String(query || "").trim();

  if (!cleanQuery) {
    return [];
  }

  const items =
    await AIKnowledge.find({
      ownerId,
      assistantId,
      active: true,
    })
      .sort({
        updatedAt: -1,
      })
      .lean();

  if (!items.length) {
    console.log(
      "KNOWLEDGE SEARCH:",
      {
        query: cleanQuery,
        intent: "general",
        totalKnowledgeItems: 0,
        matchedItems: 0,
        results: [],
      }
    );

    return [];
  }

  const documentFrequency =
    buildDocumentFrequency(
      items
    );

  const totalDocuments =
    items.length;

  const intent =
    getIntent(
      intentQuery
    );
  const visualResultsRequest =
    isVisualResultsRequest(intentQuery);

  const scoredResults =
  items
    .map((item) => {
      let score = scoreKnowledge(
        cleanQuery,
        item,
        documentFrequency,
        totalDocuments,
        intentQuery
      );

      const title = normalizeText(item.title || "");
      const content = normalizeText(item.content || "");
      const sourceUrl = normalizeText(item.sourceUrl || "");

      const asksAboutHours =
        /\b(hours?|timings?|open|closed|working)\b/i.test(intentQuery);

      const hasTime =
        /\b\d{1,2}(:\d{2})?\s?(am|pm)\b/i.test(content);

      const hasWorkingHours =
      (
        content.includes("monday") ||
        content.includes("mon - sat") ||
        content.includes("mon sat")
      ) &&
      content.includes("sunday") &&
      hasTime;

      const isContactPage =
        sourceUrl.includes("contact-us") ||
        title.includes("contact us");

      if (asksAboutHours && hasWorkingHours) {
        score += 100;
      }

      if (asksAboutHours && isContactPage && hasTime) {
        score += 60;
      }

      if (
        visualResultsRequest &&
        isVisualResultsKnowledge(item)
      ) {
        score += 120;
      }

      return { item, score };
    })
    .filter(
      ({ score }) => score >= 15
    )
    .sort(
      (a, b) => {
        if (visualResultsRequest) {
          const aIsVisualResults =
            isVisualResultsKnowledge(a.item);
          const bIsVisualResults =
            isVisualResultsKnowledge(b.item);

          if (aIsVisualResults !== bIsVisualResults) {
            return aIsVisualResults ? -1 : 1;
          }
        }

        return b.score - a.score;
      }
    );

  const results =
    diversifyResults(
      scoredResults,
      limit
    ).map(
      ({ item, score }) => ({
        ...item,
        _knowledgeScore:
          score,
      })
    );

  console.log(
    "KNOWLEDGE SEARCH:",
    {
      query: cleanQuery,
      intent,
      totalKnowledgeItems:
        items.length,
      matchedItems:
        scoredResults.length,
      results:
        results.map(
          (item) => ({
            title:
              item.title,
            type:
              item.type,
            score:
              item._knowledgeScore,
            sourceUrl:
              item.sourceUrl,
          })
        ),
    }
  );

  return results;
}

module.exports = {
  searchKnowledge,
  buildKnowledgeSearchQuery,
  isBeforeAfterImageRequest,
  findBeforeAfterPageUrl,
  isVerifiedWebsiteUrl,
  getVerifiedKnowledgeUrls,
};