const crypto = require("crypto");
const mongoose = require("mongoose");

const Lead = require("../models/Lead");
const Contact = require("../models/Contact");
const AIDocument = require("../models/AIDocument");
const CrmDocument = require("../models/CrmDocument");

const { getWorkspaceContext, hasPermission } = require("../utils/workspace");
const {
  CRM_ALLOWED,
  parseUpload,
  storeFile,
  openStoredFile,
  removeStoredFile,
} = require("../services/aiDocumentService");

const MAX_DOCUMENTS_PER_RECORD = 50;

const isId = (value) => mongoose.isValidObjectId(String(value || ""));

function deny(res, status, message) {
  return res.status(status).json({ success: false, message });
}

// Resolves a Lead page id or a Contact page id into the pair
// {lead, contact}, always inside the caller's workspace.
// A Contact page may also be a lead-only record, so the id can be a Lead.
async function resolveScope(ownerId, { leadId, contactId }) {
  let lead = null;
  let contact = null;

  if (isId(leadId)) {
    lead = await Lead.findOne({ _id: leadId, userId: ownerId })
      .select("_id")
      .lean();
    if (!lead) return null;
    contact = await Contact.findOne({
      userId: ownerId,
      leadId: lead._id,
      deletedAt: null,
    })
      .select("_id leadId")
      .lean();
  } else if (isId(contactId)) {
    contact = await Contact.findOne({
      _id: contactId,
      userId: ownerId,
      deletedAt: null,
    })
      .select("_id leadId")
      .lean();

    if (contact?.leadId) {
      lead = await Lead.findOne({ _id: contact.leadId, userId: ownerId })
        .select("_id")
        .lean();
    }

    if (!contact) {
      lead = await Lead.findOne({ _id: contactId, userId: ownerId })
        .select("_id")
        .lean();
      if (!lead) return null;
      contact = await Contact.findOne({
        userId: ownerId,
        leadId: lead._id,
        deletedAt: null,
      })
        .select("_id leadId")
        .lean();
    }
  } else {
    return null;
  }

  return { lead, contact };
}

// A document belongs to the record if it points at the lead OR at the
// linked contact, so uploads show on both pages without copying files.
function scopeMatch(scope) {
  const or = [];
  if (scope.lead) or.push({ leadId: scope.lead._id });
  if (scope.contact) or.push({ contactId: scope.contact._id });
  return or;
}

function present(doc, source = "crm") {
  return {
    _id: String(doc._id),
    name: doc.originalName,
    mimeType: doc.mimeType,
    size: doc.size,
    uploadedAt: doc.createdAt,
    uploadedBy: doc.uploadedByName || (source === "ai_chat" ? "AI Chat" : ""),
    source,
  };
}

async function authorize(req, res, permissionSuffix, scopeSource) {
  const context = await getWorkspaceContext(req);
  if (!context) {
    deny(res, 401, "Authentication required");
    return null;
  }

  const prefix = scopeSource === "contact" ? "contacts" : "leads";
  if (!hasPermission(context, `${prefix}.${permissionSuffix}`)) {
    deny(res, 403, "You do not have permission to perform this action.");
    return null;
  }
  return context;
}

exports.listDocuments = async (req, res) => {
  try {
    const scopeSource = req.query.contactId ? "contact" : "lead";
    const context = await authorize(req, res, "view", scopeSource);
    if (!context) return;

    const ownerId = context.workspaceOwnerId;
    const scope = await resolveScope(ownerId, req.query);
    if (!scope) return deny(res, 404, "Record not found");

    const or = scopeMatch(scope);
    const [crmDocs, aiDocs] = await Promise.all([
      CrmDocument.find({ ownerId, deletedAt: null, $or: or })
        .sort({ createdAt: -1 })
        .lean(),
      scope.lead
        ? AIDocument.find({ ownerId, leadId: scope.lead._id })
            .sort({ createdAt: -1 })
            .lean()
        : [],
    ]);

    const documents = [
      ...crmDocs.map((doc) => present(doc, "crm")),
      ...aiDocs.map((doc) => present(doc, "ai_chat")),
    ].sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));

    return res.json({ success: true, documents });
  } catch (error) {
    console.error("LIST CRM DOCUMENTS ERROR:", error?.message || error);
    return deny(res, 500, "Unable to load documents");
  }
};

exports.uploadDocument = async (req, res) => {
  let storageKey = "";
  try {
    const scopeSource = req.body?.contactId ? "contact" : "lead";
    const context = await authorize(req, res, "edit", scopeSource);
    if (!context) return;

    const ownerId = context.workspaceOwnerId;
    const scope = await resolveScope(ownerId, req.body || {});
    if (!scope) return deny(res, 404, "Record not found");

    let upload;
    try {
      upload = parseUpload({
        fileName: req.body?.fileName,
        data: req.body?.data,
        allowed: CRM_ALLOWED,
      });
    } catch (error) {
      if (error.userSafe) return deny(res, error.status || 400, error.message);
      throw error;
    }

    const sha256 = crypto.createHash("sha256").update(upload.buffer).digest("hex");
    const or = scopeMatch(scope);

    // Duplicate protection: same content already on this lead/contact.
    const existing = await CrmDocument.findOne({
      ownerId,
      deletedAt: null,
      sha256,
      $or: or,
    }).lean();
    if (existing) {
      return res.status(409).json({
        success: false,
        duplicate: true,
        message: `"${existing.originalName}" is already uploaded for this record.`,
        document: present(existing),
      });
    }

    const count = await CrmDocument.countDocuments({
      ownerId,
      deletedAt: null,
      $or: or,
    });
    if (count >= MAX_DOCUMENTS_PER_RECORD) {
      return deny(res, 429, `A record can hold up to ${MAX_DOCUMENTS_PER_RECORD} documents.`);
    }

    storageKey = await storeFile({
      ownerId,
      buffer: upload.buffer,
      type: upload.type,
    });

    const user = context.user || {};
    const document = await CrmDocument.create({
      ownerId,
      leadId: scope.lead?._id || null,
      contactId: scope.contact?._id || null,
      originalName: upload.fileName,
      mimeType: upload.type.mime,
      size: upload.buffer.length,
      sha256,
      storageKey,
      uploadedBy: user._id || null,
      uploadedByName: String(user.name || user.fullName || user.displayName || "").slice(0, 120),
    });

    return res.status(201).json({ success: true, document: present(document) });
  } catch (error) {
    console.error("UPLOAD CRM DOCUMENT ERROR:", error?.message || error);
    if (storageKey) await removeStoredFile(storageKey);
    return deny(res, 500, "Unable to upload the document. Please try again.");
  }
};

// Finds a document (CRM upload or AI chat upload) inside the workspace.
async function findDocument(ownerId, id) {
  if (!isId(id)) return null;
  const crm = await CrmDocument.findOne({ _id: id, ownerId, deletedAt: null });
  if (crm) return { kind: "crm", doc: crm };
  const ai = await AIDocument.findOne({ _id: id, ownerId });
  if (ai) return { kind: "ai_chat", doc: ai };
  return null;
}

// A staff member may open a file only if they may view the record it is
// attached to (leads.view or contacts.view).
function canView(context) {
  return hasPermission(context, "leads.view") || hasPermission(context, "contacts.view");
}

exports.downloadDocument = async (req, res) => {
  try {
    const context = await getWorkspaceContext(req);
    if (!context) return deny(res, 401, "Authentication required");
    if (!canView(context)) {
      return deny(res, 403, "You do not have permission to perform this action.");
    }

    const found = await findDocument(context.workspaceOwnerId, req.params.id);
    if (!found) return deny(res, 404, "Document not found");

    const { doc } = found;
    const stream = openStoredFile(doc.storageKey);
    stream.on("error", () => {
      if (!res.headersSent) deny(res, 404, "File is no longer available");
      else res.destroy();
    });

    const name = encodeURIComponent(doc.originalName || "document");
    const asAttachment = req.query.download === "1";
    res.setHeader("Content-Type", doc.mimeType || "application/octet-stream");
    res.setHeader("Content-Length", String(doc.size || 0));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader(
      "Content-Disposition",
      `${asAttachment ? "attachment" : "inline"}; filename*=UTF-8''${name}`
    );
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
    stream.pipe(res);
  } catch (error) {
    console.error("DOWNLOAD CRM DOCUMENT ERROR:", error?.message || error);
    return deny(res, 500, "Unable to open document");
  }
};

exports.deleteDocument = async (req, res) => {
  try {
    const context = await getWorkspaceContext(req);
    if (!context) return deny(res, 401, "Authentication required");

    if (
      !hasPermission(context, "leads.delete") &&
      !hasPermission(context, "contacts.delete")
    ) {
      return deny(res, 403, "You do not have permission to delete documents.");
    }

    const found = await findDocument(context.workspaceOwnerId, req.params.id);
    if (!found) return deny(res, 404, "Document not found");

    if (found.kind === "crm") {
      found.doc.deletedAt = new Date();
      await found.doc.save();
    } else {
      await AIDocument.deleteOne({ _id: found.doc._id, ownerId: found.doc.ownerId });
      await Lead.updateOne(
        { userId: found.doc.ownerId, _id: found.doc.leadId },
        { $pull: { aiDocuments: { documentId: found.doc._id } } }
      );
    }

    // The bytes are removed only when no other record still uses them.
    const model = found.kind === "crm" ? CrmDocument : AIDocument;
    const stillUsed = await model.exists({
      storageKey: found.doc.storageKey,
      _id: { $ne: found.doc._id },
      ...(found.kind === "crm" ? { deletedAt: null } : {}),
    });
    if (!stillUsed) await removeStoredFile(found.doc.storageKey);

    return res.json({ success: true });
  } catch (error) {
    console.error("DELETE CRM DOCUMENT ERROR:", error?.message || error);
    return deny(res, 500, "Unable to delete document");
  }
};
