const express = require("express");
const { getConfig, script } = require("../controllers/aiWidgetController");
const {
  publicStart,
  publicMessage,
  publicMessages,
  publicSubmitAppointment,
} = require("../controllers/aiConversationController");

const { publicUploadDocument } = require("../controllers/aiDocumentController");

const router = express.Router();
router.get("/config/:assistantId", getConfig);
router.get("/script.js", script);
router.post("/start", publicStart);
router.post("/message", publicMessage);
router.get("/messages", publicMessages);
router.post("/upload", publicUploadDocument);
router.post("/appointment", publicSubmitAppointment);
module.exports = router;
