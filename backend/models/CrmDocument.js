const mongoose = require("mongoose");

// A file attached by CRM staff to a Lead and/or Contact.
// The binary lives in private storage; see services/aiDocumentService.js.
const crmDocumentSchema = new mongoose.Schema(
  {
    // Tenant isolation: every query is scoped by ownerId (workspace owner).
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null, index: true },
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: "Contact", default: null, index: true },

    originalName: { type: String, trim: true, required: true },
    mimeType: { type: String, default: "" },
    size: { type: Number, default: 0 },
    sha256: { type: String, required: true },
    storageKey: { type: String, required: true },

    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    uploadedByName: { type: String, trim: true, default: "" },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("CrmDocument", crmDocumentSchema);
