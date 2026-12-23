const crypto = require("crypto");
const mongoose = require("mongoose");

const User = require("../models/User");
const AIAssistant = require("../models/AIAssistant");
const AIConversation = require("../models/AIConversation");
const AIMessage = require("../models/AIMessage");
const AIDocument = require("../models/AIDocument");

const { searchKnowledge } = require("../services/aiKnowledgeService");
const { syncAILead } = require("../services/aiLeadService");
const {
  MAX_DOCUMENTS_PER_CONVERSATION,
  isHealthcareCategory,
  parseUpload,
  storeFile,
  openStoredFile,
  removeStoredFile,
  analyzeDocument,
  composeReply,
} = require("../services/aiDocumentService");

const conversationController = require("./aiConversationController");

const helpers = () => conversationController.internals;

// POST /api/ai-widget/upload  (public, called by the chat widget)
exports.publicUploadDocument = async (req, res) => {
  const { getOrCreatePublicConversation, saveAIReply, reserveUsage, safeText } =
    helpers();
  let storageKey = "";

  try {
    const assistantId = String(req.body?.assistantId || "");
    const sessionId = safeText(req.body?.sessionId || "", 200);
    const userNote = safeText(req.body?.message || "", 500);

    if (!mongoose.isValidObjectId(assistantId) || !sessionId) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid assistant or session" });
    }

    let upload;
    try {
      upload = parseUpload({
        fileName: req.body?.fileName,
        data: req.body?.data,
      });
    } catch (error) {
      if (error.userSafe) {
        return res
          .status(error.status || 400)
          .json({ success: false, message: error.message });
      }
      throw error;
    }

    const assistant = await AIAssistant.findById(assistantId);
    if (!assistant || !assistant.enabled || assistant.status !== "active") {
      return res
        .status(404)
        .json({ success: false, message: "AI Assistant is unavailable" });
    }

    // The CRM account's business category drives all behaviour.
    const owner = await User.findById(assistant.ownerId)
      .select("speciality")
      .lean();
    const category = String(owner?.speciality || "").trim();
    const isHealthcare = isHealthcareCategory(category);

    const conversation = await getOrCreatePublicConversation({
      assistant,
      sessionId,
      visitor: req.body?.visitor || {},
    });

    if (conversation.status === "closed") {
      return res
        .status(409)
        .json({ success: false, message: "This conversation is closed" });
    }

    const existingCount = await AIDocument.countDocuments({
      ownerId: assistant.ownerId,
      conversationId: conversation._id,
    });
    if (existingCount >= MAX_DOCUMENTS_PER_CONVERSATION) {
      return res.status(429).json({
        success: false,
        message: `You can upload up to ${MAX_DOCUMENTS_PER_CONVERSATION} documents in one chat.`,
      });
    }

    const humanHandling =
      conversation.mode === "human" || conversation.status === "waiting_human";

    if (!humanHandling) {
      const usage = await reserveUsage(assistant.ownerId);
      if (!usage.allowed) {
        return res.status(429).json({
          success: false,
          code: usage.plan.limit ? "MONTHLY_LIMIT_REACHED" : "NO_ACTIVE_PLAN",
          message: usage.plan.limit
            ? `Your monthly AI chatbot limit of ${usage.plan.limit} messages has been reached.`
            : "An active Starter, Growth or Scale plan is required to use the AI chatbot.",
        });
      }
    }

    storageKey = await storeFile({
      ownerId: assistant.ownerId,
      buffer: upload.buffer,
      type: upload.type,
    });

    const document = await AIDocument.create({
      ownerId: assistant.ownerId,
      assistantId: assistant._id,
      conversationId: conversation._id,
      originalName: upload.fileName,
      mimeType: upload.type.mime,
      size: upload.buffer.length,
      sha256: crypto.createHash("sha256").update(upload.buffer).digest("hex"),
      storageKey,
      category,
      status: "stored",
    });

    const visitorMessage = await AIMessage.create({
      ownerId: assistant.ownerId,
      assistantId: assistant._id,
      conversationId: conversation._id,
      sender: "visitor",
      message: userNote || `Uploaded document: ${upload.fileName}`,
      metadata: {
        type: "document",
        documentId: String(document._id),
        name: upload.fileName,
        mimeType: upload.type.mime,
        size: upload.buffer.length,
      },
    });

    // A human agent is handling this chat: store the file for the team
    // and stay silent, exactly like text messages do.
    if (humanHandling) {
      conversation.mode = "human";
      conversation.status = "waiting_human";
      conversation.unreadForTeam = true;
      conversation.lastMessage = visitorMessage.message;
      conversation.lastMessageAt = new Date();
      await conversation.save();

      if (conversation.visitorName && conversation.visitorPhone) {
        await syncAILead({
          ownerId: assistant.ownerId,
          conversation: conversation.toObject(),
        });
      }

      return res.json({
        success: true,
        message: null,
        conversation: await AIConversation.findById(conversation._id).lean(),
        visitorMessage,
        silent: true,
      });
    }

    let knowledge = [];
    try {
      knowledge = await searchKnowledge({
        ownerId: assistant.ownerId,
        assistantId: assistant._id,
        query: userNote || "services products pricing",
        limit: 5,
      });
    } catch (error) {
      console.error("AI DOCUMENT KNOWLEDGE ERROR:", error?.message || error);
    }

    const analysis = await analyzeDocument({
      assistant,
      category,
      isHealthcare,
      knowledge,
      buffer: upload.buffer,
      type: upload.type,
      fileName: upload.fileName,
      userNote,
    });

    if (analysis.ok) {
      document.analysisSummary = analysis.summary || "";
      document.status = "analyzed";
    } else {
      document.status = "failed";
    }
    await document.save();

    const haveContact = Boolean(
      conversation.visitorName && conversation.visitorPhone
    );

    if (haveContact) {
      const lead = await syncAILead({
        ownerId: assistant.ownerId,
        conversation: conversation.toObject(),
      });
      if (lead) {
        conversation.leadId = lead._id;
        conversation.contactDetailsCaptured = true;
      }
    } else {
      // Hands over to the existing name + mobile capture flow, which
      // creates the CRM lead (and links this document) once both arrive.
      conversation.contactCollectionRequested = true;
      conversation.contactOfferPending = false;
    }
    await conversation.save();

    const reply = await saveAIReply({
      assistant,
      conversation,
      text: composeReply({ isHealthcare, analysis, haveContact }),
      metadata: { type: "document_analysis", documentId: String(document._id) },
    });

    return res.json({
      success: true,
      message: reply,
      conversation: await AIConversation.findById(conversation._id).lean(),
      visitorMessage,
    });
  } catch (error) {
    console.error("AI DOCUMENT UPLOAD ERROR:", error?.message || error);
    if (storageKey) {
      const stillReferenced = await AIDocument.exists({ storageKey }).catch(
        () => true
      );
      if (!stillReferenced) await removeStoredFile(storageKey);
    }
    return res.status(500).json({
      success: false,
      message: "Unable to upload the document. Please try again.",
    });
  }
};

// GET /api/ai-conversations/documents/:id/file  (authenticated CRM users)
exports.downloadDocument = async (req, res) => {
  const { getContext } = helpers();
  try {
    const context = await getContext(req);
    if (!context) {
      return res
        .status(401)
        .json({ success: false, message: "Authentication required" });
    }

    const { hasPermission } = require("../utils/workspace");
    if (
      !hasPermission(context, "ai.view") &&
      !hasPermission(context, "leads.view")
    ) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action.",
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res
        .status(404)
        .json({ success: false, message: "Document not found" });
    }

    // Always scoped to the caller's workspace: tenants stay isolated.
    const document = await AIDocument.findOne({
      _id: req.params.id,
      ownerId: context.workspaceOwnerId,
    }).lean();

    if (!document) {
      return res
        .status(404)
        .json({ success: false, message: "Document not found" });
    }

    const stream = openStoredFile(document.storageKey);
    stream.on("error", () => {
      if (!res.headersSent) {
        res
          .status(404)
          .json({ success: false, message: "File is no longer available" });
      } else {
        res.destroy();
      }
    });

    const safeName = encodeURIComponent(document.originalName || "document");
    res.setHeader("Content-Type", document.mimeType || "application/octet-stream");
    res.setHeader("Content-Length", String(document.size || 0));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader(
      "Content-Disposition",
      `${req.query.download === "1" ? "attachment" : "inline"}; filename*=UTF-8''${safeName}`
    );
    // Uploaded PDFs/images must never run scripts in the CRM origin.
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
    stream.pipe(res);
  } catch (error) {
    console.error("AI DOCUMENT DOWNLOAD ERROR:", error?.message || error);
    return res
      .status(500)
      .json({ success: false, message: "Unable to open document" });
  }
};
