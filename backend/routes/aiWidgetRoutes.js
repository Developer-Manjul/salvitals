const express = require("express");
const { getConfig, script } = require("../controllers/aiWidgetController");
const {
  publicStart,
  publicMessage,
  publicMessages,
  publicSubmitAppointment,
} = require("../controllers/aiConversationController");

const { publicUploadDocument } = require("../controllers/aiDocumentController");

const mongoose = require("mongoose");
const AIAssistant = require("../models/AIAssistant");
const {
  getWorkspaceSubscriptionAccess,
} = require("../utils/subscriptionAccess");

const router = express.Router();

// The chat widget stops working while the owner has no active plan (expired
// or never bought) and starts again as soon as a plan is active.
router.use(async (req, res, next) => {
  try {
    if (req.method === "OPTIONS" || req.path === "/script.js") {
      return next();
    }

    const assistantId = String(
      req.params?.assistantId ||
        req.body?.assistantId ||
        req.query?.assistantId ||
        (req.path.startsWith("/config/") ? req.path.slice(8) : "")
    ).trim();

    if (!mongoose.isValidObjectId(assistantId)) return next();

    const assistant = await AIAssistant.findById(assistantId)
      .select("ownerId")
      .lean();

    if (!assistant?.ownerId) return next();

    const access = await getWorkspaceSubscriptionAccess(assistant.ownerId);

    if (!access.expired && !access.noPlan) return next();

    return res.status(404).json({
      success: false,
      code: "AI_ASSISTANT_UNAVAILABLE",
      message: "AI Assistant is unavailable",
    });
  } catch (error) {
    // Never take the widget down because of a lookup problem.
    console.error("AI WIDGET PLAN CHECK ERROR:", error);
    return next();
  }
});

router.get("/config/:assistantId", getConfig);
router.get("/script.js", script);
router.post("/start", publicStart);
router.post("/message", publicMessage);
router.get("/messages", publicMessages);
router.post("/upload", publicUploadDocument);
router.post("/appointment", publicSubmitAppointment);
module.exports = router;
