const mongoose = require("mongoose");

// A file uploaded by a website visitor inside the AI chat widget.
// The binary lives on private disk storage (never served statically);
// this record holds the reference, AI analysis summary and lead link.
const aiDocumentSchema = new mongoose.Schema(
  {
    // Tenant isolation: every query must be scoped by ownerId.
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    assistantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AIAssistant",
      required: true,
    },

    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AIConversation",
      required: true,
      index: true,
    },

    leadId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Lead",
      default: null,
      index: true,
    },

    originalName: { type: String, trim: true, default: "" },
    mimeType: { type: String, trim: true, default: "" },
    size: { type: Number, default: 0 },
    sha256: { type: String, default: "" },

    // Relative path inside the private storage root.
    storageKey: { type: String, required: true },

    status: {
      type: String,
      enum: ["analyzed", "stored", "failed"],
      default: "stored",
    },

    // Business category (User.speciality) the analysis was done under.
    category: { type: String, trim: true, default: "" },

    // Short, non-diagnostic description of the document for the CRM.
    analysisSummary: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("AIDocument", aiDocumentSchema);
