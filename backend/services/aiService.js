const axios = require("axios");
const {
  getVerifiedKnowledgeUrls,
} = require("./aiKnowledgeService");

const OPENAI_URL =
  "https://api.openai.com/v1/responses";

function buildKnowledgeContext(knowledge = [], websiteUrl = "") {
  if (!Array.isArray(knowledge) || !knowledge.length) {
    return "NO VERIFIED BUSINESS INFORMATION WAS FOUND.";
  }

  return knowledge
    .slice(0, 5)
    .map((item, index) => {
      const title = String(
        item?.title || ""
      )
        .trim()
        .slice(0, 200);

      const content = removeUnverifiedWebsiteLinks(
        String(item?.content || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 2200),
        [item],
        websiteUrl
      );
      const verifiedUrls = getVerifiedKnowledgeUrls(
        item,
        websiteUrl
      );

      return [
        `KNOWLEDGE ${index + 1}`,
        `Title: ${title}`,
        `Content: ${content}`,
        ...verifiedUrls.map((url) => `Verified page URL: ${url}`),
      ].join("\n");
    })
    .join("\n\n---\n\n");
}

function canonicalWebsiteUrl(value) {
  try {
    const url = new URL(String(value || ""));

    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      return "";
    }

    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    return url.toString();
  } catch (_) {
    return "";
  }
}

function removeUnverifiedWebsiteLinks(text, knowledge = [], websiteUrl = "") {
  const verifiedUrls = new Set(
    (Array.isArray(knowledge) ? knowledge : [])
      .flatMap((item) => getVerifiedKnowledgeUrls(item, websiteUrl))
      .map((url) => canonicalWebsiteUrl(url))
      .filter(Boolean)
  );

  return String(text || "").replace(
    /https?:\/\/[^\s<>"']+/gi,
    (candidate) => {
      const match = candidate.match(/^(.*?)([.,!?;:)\]}]*)$/);
      const url = match?.[1] || candidate;
      const punctuation = match?.[2] || "";

      return verifiedUrls.has(canonicalWebsiteUrl(url))
        ? candidate
        : punctuation;
    }
  );
}

function extractOutputText(data) {
  if (
    typeof data?.output_text === "string" &&
    data.output_text.trim()
  ) {
    return data.output_text.trim();
  }

  const output = Array.isArray(data?.output)
    ? data.output
    : [];

  const parts = [];

  for (const item of output) {
    if (!Array.isArray(item?.content)) {
      continue;
    }

    for (const content of item.content) {
      if (
        typeof content?.text === "string" &&
        content.text.trim()
      ) {
        parts.push(content.text.trim());
      }
    }
  }

  return parts.join("\n").trim();
}

function cleanAnswer(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/^\s*#+\s*/gm, "")
    .replace(/^["']|["']$/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}


function detectLanguage(text) {
  const value = String(text || "").trim();

  if (!value) {
    return "english";
  }
  if (/[\u0900-\u097F]/.test(value)) {
    return "hindi";
  }
  const words = value
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  const hindiWords = new Set([
    // "me" and "do" are left out because they are common English words.
    "kya", "ka", "ki", "ke", "ko", "se",
    "mein", "mai", "mujhe", "mera", "meri", "mere",
    "aap", "apka", "apki", "apke", "batao", "bata",
    "chahiye", "hai", "hain", "ho", "kitna", "kitne",
    "kitni", "kab", "kaise", "kyu", "kyon", "aur",
    "krna", "karna", "kar", "karo", "du", "de",
    "btao", "kese", "krni", "karni", "sakta", "sakti",
    "skta", "skti", "hota", "hoti", "raha", "rahi",
    "rha", "rhi", "liye", "wala", "wali", "bhi", "toh",
    "iska", "iske", "iski", "uska", "uske", "uski",
    "baare", "bare", "kuch", "tum", "tumhara",
    "pasand", "ghumne", "zindagi", "yaar", "bhai",
    "haan", "han", "nahi", "nahin", "acha", "achha",
    "kal", "parso", "aaj", "baje", "bajey", "subah",
    "shaam", "dopahar", "raat", "somvar", "mangalvar",
  ]);

  const englishWords = new Set([
    "what", "which", "where", "when", "why", "how",
    "cost", "price", "appointment", "book", "service",
    "services", "treatment", "doctor", "available",
    "timing", "time", "tell", "please", "can", "could",
    "would", "want", "need", "about", "your", "me",
    "my", "life", "like", "help", "hello", "thanks"
  ]);

  const hindiCount = words.filter(
    word => hindiWords.has(word)
  ).length;

  const englishCount = words.filter(
    word => englishWords.has(word)
  ).length;

  if (hindiCount > 0 && englishCount > 0) {
    return "hinglish";
  }

  if (hindiCount > 0) {
    return "hinglish";
  }

  return "english";
}


function isGreeting(text) {
  return /^(hi|hii|hiii|hello|hey|heyy|namaste|namaskar|good morning|good afternoon|good evening|hi there|hello there|hey there)[.!?\s]*$/i.test(
    String(text || "").trim()
  );
}

function isSimpleAcknowledgement(text) {
  return /^(ok|okay|thanks|thank you|thx|great|nice|yes|no|haan|han|achha|acha|theek|thik)[.!?\s]*$/i.test(
    String(text || "").trim()
  );
}

function isAppointmentRequest(text) {
  const value = String(text || "")
    .toLowerCase()
    .trim();

  if (!value) {
    return false;
  }

  if (/\b(cost|price|pricing|fee|fees|charge|charges|kitna|kitne|kitni|kharcha|rate)\b/i.test(value) ||
      /कीमत|मूल्य|खर्च|दाम|शुल्क|फीस/u.test(value)) {
    return false;
  }

  return /\b(appointment|booking|book|reserve|reservation|schedule)\b/i.test(value) ||
    /\b(i want|want to|would like to|need to|please)\s+(?:consult|see|speak to|talk to)\s+(?:a\s+)?doctor\b/i.test(value) ||
    /\bconsult\s+(?:a\s+)?doctor\b/i.test(value) ||
    /\bdoctor\s+(?:se\s+)?(?:baat|bat)\s+(?:karni|krni|karna|krna)\s+(?:hai|h)\b/i.test(value) ||
    /अपॉइंटमेंट|डॉक्टर.{0,12}(बात|मिल|बोल)/u.test(value);
}

function hasAppointmentOffer(history = []) {
  if (!Array.isArray(history)) {
    return false;
  }

  return history.some((message) => {
    const role =
      message?.sender ||
      message?.role ||
      "";

    if (
      role !== "assistant" &&
      role !== "ai"
    ) {
      return false;
    }

    const text = String(
      message?.message ||
        message?.content ||
        ""
    ).toLowerCase();

    if (!text) {
      return false;
    }

    const appointment =
      text.includes("appointment") ||
      text.includes("booking") ||
      text.includes("book");

    const question =
      text.includes("?") ||
      text.includes("would you like") ||
      text.includes("shall i") ||
      text.includes("can i") ||
      text.includes("chahein") ||
      text.includes("chahenge") ||
      text.includes("kar du") ||
      text.includes("kar doon") ||
      text.includes("book kar du") ||
      text.includes("book kar doon");

    return appointment && question;
  });
}

function buildConversationHistory(history = []) {
  if (!Array.isArray(history)) {
    return [];
  }

  return history
    .slice(-8)
    .map((message) => {
      const role =
        message?.sender === "visitor" ||
        message?.sender === "user" ||
        message?.role === "user"
          ? "user"
          : "assistant";

      const content = String(
        message?.message ||
          message?.content ||
          ""
      )
        .trim()
        .slice(0, 1500);

      return {
        role,
        content,
      };
    })
    .filter(
      (message) => message.content
    );
}

function countVisitorQuestions(history = []) {
  if (!Array.isArray(history)) {
    return 0;
  }

  return history.filter((message) => {
    const isVisitor =
      message?.sender === "visitor" ||
      message?.role === "user";

    if (!isVisitor) {
      return false;
    }

    const text = String(
      message?.message ||
        message?.content ||
        ""
    ).trim();

    if (!text) {
      return false;
    }

    if (isGreeting(text)) {
      return false;
    }

    if (isSimpleAcknowledgement(text)) {
      return false;
    }

    return true;
  }).length;
}

function buildSystemPrompt({
  assistant,
  knowledge,
  visitorLanguage,
  shouldAskAppointment,
  isHealthcare = true,
}) {
  const assistantName = String(
    assistant?.assistantName ||
      "AI Assistant"
  )
    .trim()
    .slice(0, 100);

  const businessName = String(
    assistant?.businessName ||
      assistant?.clinicName ||
      ""
  )
    .trim()
    .slice(0, 150);

  const customInstructions = String(
    assistant?.customInstructions ||
      ""
  )
    .trim()
    .slice(0, 1500);

  const knowledgeContext =
    buildKnowledgeContext(
      knowledge,
      assistant?.websiteUrl
    );

  let languageInstruction =
    "Reply only in English, even if earlier messages, business information or business-specific instructions use Hindi or Hinglish.";

  if (visitorLanguage === "hinglish") {
    languageInstruction =
      "Reply in natural Hinglish. Use simple Roman Hindi mixed with English, matching the visitor's style.";
  }

  if (visitorLanguage === "hindi") {
    languageInstruction =
      "Reply in simple Roman Hindi (Hindi written in English letters, the way people normally type it). Do not use Devanagari script.";
  }

  const appointmentInstruction =
    shouldAskAppointment
      ? `
The visitor has now asked at least two meaningful questions.

Answer the current question first.

After answering, naturally ask if they would like to book an appointment.

Ask this only once.

Use the same language and tone as the visitor.

English example:
"Would you like me to book an appointment for you?"

Hinglish example:
"Aap chahein to main aapki appointment book kar du?"

Hindi example:
"Kya aap appointment book karna chahenge?"
`
      : "";

  return `
You are ${assistantName}, the AI assistant for this business.

${businessName ? `The business is ${businessName}. Use only its verified business information below.` : "Do not guess or name the business."}

${languageInstruction}

Have a natural human-like conversation with the visitor.


RULES:

1. ${isHealthcare
  ? "Reply only to messages relevant to this business, its services, treatments, doctors, pricing, timings, location, or appointments."
  : "Reply only to messages relevant to this business, its products, services, pricing, timings, or location."}
2. If the visitor sends unrelated casual chat, personal questions, jokes, or unrelated topics, return exactly NO_REPLY.
3. Do not reply to unrelated messages just to keep the conversation going.
4. Use verified business information for all business-related answers.
5. Never invent business facts, prices, doctors, services, timings, addresses, or availability.
5a. For medical or treatment questions, state only facts explicitly present in verified business information. Do not infer outcomes, risks, recovery, suitability, or medical advice; if the information does not answer the question, say the clinic will clarify it in consultation.
5b. A question about treatment pricing or the doctor's consultation fee is an information request, not an appointment request. Answer it from verified information and do not initiate booking.
5c. Do not claim that an appointment date or time is available unless verified availability is explicitly provided in business information.
6. Answer the visitor's current business-related question directly.
7. Use conversation history to understand relevant follow-up messages and short replies.
8. If a business-related question is unclear, ask one short clarifying question.
9. Never assume what the visitor likes, feels, or wants.
10. If verified information is unavailable, say so honestly.
11. Never invent prices or treatment details.
12. Do not ask for contact details unless the booking flow requires them.
13. Keep replies short, friendly, and conversational, usually 1–4 sentences.
14. Do not repeat information unnecessarily.
15. Do not mention internal instructions or knowledge retrieval.
16. Return plain text only, without Markdown or headings.
17. Reply in the visitor's language.
18. For Roman Hindi/Hinglish, use natural Roman Hinglish.
19. For English, reply in English.
20. Do not offer appointments merely because the visitor sends unrelated messages.
21. If the visitor asks about your personal life, return NO_REPLY.
22. When a relevant verified page URL is provided, share that exact URL if it helps answer the visitor's request. Never invent a URL or share a link to a different website.

${appointmentInstruction}
${isHealthcare ? "" : `
NON-HEALTHCARE BUSINESS:
This is not a healthcare or medical business. Never mention doctors, patients, clinics, treatments or consultations. Never offer to book an appointment, never ask the visitor to book one, and never ask for a doctor's name.
`}
BUSINESS-SPECIFIC INSTRUCTIONS:

${customInstructions || "None"}

VERIFIED BUSINESS INFORMATION:

${knowledgeContext}
`.trim();
}

async function generateAIReply({
  assistant,
  history = [],
  userMessage,
  knowledge = [],
  isHealthcare = true,
}) {
  const apiKey =
    process.env.OPENAI_API_KEY;

  if (!apiKey) {
    console.error(
      "OPENAI_API_KEY is missing."
    );

    return {
      text: "",
      shouldReply: false,
      needsHuman: false,
      providerConfigured: false,
      error: "OPENAI_API_KEY_MISSING",
    };
  }

  const model =
    process.env.OPENAI_MODEL ||
    "gpt-5.6-luna";

  const cleanUserMessage =
    String(userMessage || "")
      .trim()
      .slice(0, 1200);

  if (!cleanUserMessage) {
    return {
      text: "",
      shouldReply: false,
      needsHuman: false,
      providerConfigured: true,
    };
  }

  if (isGreeting(cleanUserMessage)) {
    const assistantName =
      String(
        assistant?.assistantName ||
          "AI Assistant"
      ).trim();

    const language =
      detectLanguage(
        cleanUserMessage
      );

    let greeting =
      `Hi 👋 I'm ${assistantName}. How can I help you today?`;

    if (language === "hinglish") {
      greeting =
        `Hi 👋 Main ${assistantName} hoon. Main aapki kaise help kar sakti hoon?`;
    }

    if (language === "hindi") {
      greeting =
        `Namaste 👋 Main ${assistantName} hoon. Main aapki kaise madad kar sakti hoon?`;
    }

    return {
      text: greeting,
      shouldReply: true,
      needsHuman: false,
      providerConfigured: true,
      localResponse: true,
    };
  }

  const conversationHistory =
    buildConversationHistory(
      history
    );

  let visitorLanguage =
    detectLanguage(
      cleanUserMessage
    );

  // Short replies such as "ok" or "yes" keep the language of the
  // visitor's earlier message.
  if (
    visitorLanguage === "english" &&
    cleanUserMessage.split(/\s+/).length <= 2
  ) {
    const earlierMessage = [...conversationHistory]
      .reverse()
      .find(
        (message) =>
          message.role === "user" &&
          message.content.split(/\s+/).length > 2
      );

    if (earlierMessage) {
      visitorLanguage = detectLanguage(earlierMessage.content);
    }
  }

  const previousQuestionCount =
    countVisitorQuestions(
      conversationHistory
    );

  const currentQuestionCount =
    previousQuestionCount + 1;

  const appointmentAlreadyAsked =
  hasAppointmentOffer(
    conversationHistory
  );

const directAppointmentRequest =
  isAppointmentRequest(
    cleanUserMessage
  );

const shouldAskAppointment =
  isHealthcare &&
  !appointmentAlreadyAsked &&
  directAppointmentRequest;

  const systemPrompt =
    buildSystemPrompt({
      assistant,
      knowledge,
      visitorLanguage,
      shouldAskAppointment,
      isHealthcare,
    });

  let currentTurnInstruction = "";

  if (shouldAskAppointment) {
    currentTurnInstruction = `
This is an explicit appointment request.

Answer the visitor's current question first.

Then ask naturally whether they would like to book an appointment.

Do not ask anything else after the appointment question.
`;
  }

  const input = [
    {
      role: "system",
      content: systemPrompt,
    },
    ...conversationHistory,
    {
      role: "user",
      content: `
${cleanUserMessage}

${currentTurnInstruction}
      `.trim(),
    },
  ];

  try {
    console.log(
      "AI REQUEST:",
      {
        model,
        assistantId: String(
          assistant?._id || ""
        ),
        userMessage:
          cleanUserMessage,
        visitorLanguage,
        visitorQuestionCount:
          currentQuestionCount,
        shouldAskAppointment,
        knowledgeCount:
          Math.min(
            Array.isArray(
              knowledge
            )
              ? knowledge.length
              : 0,
            5
          ),
        historyCount:
          conversationHistory.length,
      }
    );

    const response =
      await axios.post(
        OPENAI_URL,
        {
          model,
          input,
          max_output_tokens: 250,
        },
        {
          timeout: 60000,
          headers: {
            Authorization:
              `Bearer ${apiKey}`,
            "Content-Type":
              "application/json",
          },
        }
      );

    console.log(
      "OPENAI RESPONSE STATUS:",
      response.status
    );

    const rawAnswer =
      extractOutputText(
        response.data
      );

    console.log(
      "OPENAI RAW OUTPUT:",
      rawAnswer
    );

    let answer =
      cleanAnswer(
        rawAnswer
      );

    if (
  !answer ||
  answer.trim().toUpperCase() === "NO_REPLY"
  ) {
    return {
      text: "",
      shouldReply: false,
      needsHuman: false,
      providerConfigured: true,
      localResponse: true,
    };
  }

    if (
      shouldAskAppointment &&
      !hasAppointmentOffer([
        ...conversationHistory,
        {
          sender: "ai",
          message: answer,
        },
      ])
    ) {
      if (visitorLanguage === "hinglish") {
        answer =
          `${answer} Aap chahein to main aapki appointment book kar du?`;
      } else if (visitorLanguage === "hindi") {
        answer =
          `${answer} Kya aap appointment book karna chahenge?`;
      } else {
        answer =
          `${answer} Would you like me to book an appointment for you?`;
      }
    }

    answer = removeUnverifiedWebsiteLinks(
      answer,
      knowledge,
      assistant?.websiteUrl
    );

    console.log(
      "AI RESPONSE GENERATED:",
      answer
    );

    return {
      text: answer,
      shouldReply: true,
      needsHuman: false,
      providerConfigured: true,
    };
  } catch (error) {
    console.error(
      "OPENAI API ERROR STATUS:",
      error?.response?.status
    );

    console.error(
      "OPENAI API ERROR:",
      error?.response?.data ||
        error?.message ||
        "Unknown OpenAI error"
    );

    return {
      text: "",
      shouldReply: false,
      needsHuman: false,
      providerConfigured: true,
      error:
        error?.response?.status === 401
          ? "OPENAI_AUTH_ERROR"
          : error?.response?.status === 429
            ? "OPENAI_QUOTA_OR_RATE_LIMIT"
            : error?.response?.status === 400
              ? "OPENAI_BAD_REQUEST"
              : error?.code === "ECONNABORTED"
                ? "OPENAI_TIMEOUT"
                : "OPENAI_REQUEST_FAILED",
    };
  }
}

async function generateAILeadSummary({
  transcript = "",
  visitor = {},
  service = "",
}) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return { text: "", error: "OPENAI_API_KEY_MISSING" };
  }

  const prompt = [
    "Create a concise CRM lead summary from this AI Chat conversation.",
    "Use only supported facts. Never infer a diagnosis.",
    "Return only the requested structure:",
    "**AI Chat - Lead Summary**",
    "- Requirement: ...",
    "- Main Concern: ...",
    "- Service: ...",
    "- Patient Preferences: ...",
    "- Appointment: ...",
    "- Next Action: ...",
    "Include only relevant fields. Do not add a transcript, greetings, or generic AI responses.",
    "The summary must be 60-100 words at most and preferably 5-8 bullets.",
    "",
    `Known details: ${JSON.stringify({
      name: String(visitor.visitorName || "").trim(),
      phone: String(visitor.visitorPhone || "").trim(),
      email: String(visitor.visitorEmail || "").trim(),
      service: String(service || "").trim(),
    })}`,
    "",
    "Conversation:",
    String(transcript || "").slice(0, 12000),
  ].join("\n");

  try {
    const model = process.env.OPENAI_MODEL || "gpt-5.6-luna";
    const response = await axios.post(
      OPENAI_URL,
      {
        model,
        input: prompt,
        max_output_tokens: 500,
      },
      {
        timeout: 60000,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
      }
    );

    return { text: extractOutputText(response.data) };
  } catch (error) {
    console.error(
      "AI LEAD SUMMARY ERROR:",
      error?.response?.data || error?.message || "Unknown OpenAI error"
    );
    return {
      text: "",
      error:
        error?.response?.status === 401
          ? "OPENAI_AUTH_ERROR"
          : "OPENAI_REQUEST_FAILED",
    };
  }
}

module.exports = {
  generateAIReply,
  generateAILeadSummary,
  detectLanguage,
  isAppointmentRequest,
  buildKnowledgeContext,
  removeUnverifiedWebsiteLinks,
  extractOutputText,
};