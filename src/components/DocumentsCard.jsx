import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Trash2,
  Upload,
} from "lucide-react";
import { buildApiUrl } from "../config/api";
import "../styles/documents-card.scss";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT = ["pdf", "jpg", "jpeg", "png", "doc", "docx"];

function getToken() {
  return (
    localStorage.getItem("token") ||
    sessionStorage.getItem("token") ||
    localStorage.getItem("vitalsToken") ||
    sessionStorage.getItem("vitalsToken") ||
    ""
  );
}

function formatSize(bytes) {
  const size = Number(bytes) || 0;
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}

function formatDate(value) {
  if (!value) return "";
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function kindOf(doc) {
  const mime = String(doc.mimeType || "");
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return "image";
  return "doc";
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Unable to read the file"));
    reader.readAsDataURL(file);
  });
}

async function fetchFile(id, download) {
  const response = await fetch(
    buildApiUrl(`/api/documents/${id}/file${download ? "?download=1" : ""}`),
    { headers: { Authorization: `Bearer ${getToken()}` } }
  );
  if (!response.ok) throw new Error("Unable to open this document");
  return response.blob();
}

// Shared by the Lead and Contact pages. Pass either leadId or contactId;
// the server resolves the linked record so both pages show the same files.
export default function DocumentsCard({ leadId = "", contactId = "" }) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: "", error: false });
  const inputRef = useRef(null);

  const query = leadId
    ? `leadId=${encodeURIComponent(leadId)}`
    : `contactId=${encodeURIComponent(contactId)}`;

  const load = useCallback(async () => {
    if (!leadId && !contactId) return;
    try {
      const response = await fetch(buildApiUrl(`/api/documents?${query}`), {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to load documents");
      setDocuments(data.documents || []);
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setLoading(false);
    }
  }, [leadId, contactId, query]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  async function handleFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) {
      setMessage({ text: "Unsupported file. Please upload a PDF, JPG, PNG, DOC or DOCX file.", error: true });
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage({ text: "File is too large. Maximum size is 5 MB.", error: true });
      return;
    }

    setBusy(true);
    setMessage({ text: `Uploading ${file.name}...`, error: false });

    try {
      const response = await fetch(buildApiUrl("/api/documents"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({
          [leadId ? "leadId" : "contactId"]: leadId || contactId,
          fileName: file.name,
          data: await readAsDataUrl(file),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Upload failed");

      setMessage({ text: "Document uploaded.", error: false });
      await load();
    } catch (error) {
      setMessage({ text: error.message || "Upload failed", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function view(doc) {
    // Word files cannot be previewed in a browser tab: download instead.
    if (kindOf(doc) === "doc") return save(doc);

    // Open the tab first (inside the click) so popup blockers allow it,
    // then point it at the file once it has loaded.
    const tab = window.open("", "_blank");
    if (tab) {
      tab.opener = null;
      tab.document.title = doc.name || "Document";
      tab.document.body.innerHTML = "<p style='font-family:sans-serif;padding:20px'>Loading document...</p>";
    }

    try {
      const blob = await fetchFile(doc._id, false);
      const url = URL.createObjectURL(blob);
      if (tab) {
        tab.location.href = url;
      } else {
        setMessage({ text: "Please allow pop-ups to view documents, or use Download.", error: true });
      }
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    } catch (error) {
      if (tab) tab.close();
      setMessage({ text: error.message, error: true });
    }
  }

  async function save(doc, existingBlob) {
    try {
      const blob = existingBlob || (await fetchFile(doc._id, true));
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = doc.name || "document";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      setMessage({ text: error.message, error: true });
    }
  }

  async function remove(doc) {
    if (!window.confirm(`Delete "${doc.name}"? This cannot be undone.`)) return;
    try {
      const response = await fetch(buildApiUrl(`/api/documents/${doc._id}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Unable to delete document");
      setDocuments((current) => current.filter((item) => item._id !== doc._id));
      setMessage({ text: "Document deleted.", error: false });
    } catch (error) {
      setMessage({ text: error.message, error: true });
    }
  }

  return (
    <section className="docs-card">
      <header className="docs-card__head">
        <div className="docs-card__title">
          <FileText size={18} />
          <h2>Documents</h2>
          <span className="docs-card__count">{documents.length}</span>
        </div>

        <button
          type="button"
          className="docs-card__upload"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          <Upload size={14} />
          {busy ? "Uploading..." : "Upload Document"}
        </button>

        <input
          ref={inputRef}
          type="file"
          hidden
          accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
          onChange={handleFile}
        />
      </header>

      {message.text && (
        <p className={`docs-card__msg${message.error ? " is-error" : ""}`}>
          {message.text}
        </p>
      )}

      {loading ? (
        <p className="docs-card__empty">Loading documents...</p>
      ) : documents.length === 0 ? (
        <p className="docs-card__empty">
          No documents yet. PDF, JPG, PNG, DOC or DOCX up to 5 MB.
        </p>
      ) : (
        <ul className="docs-card__list">
          {documents.map((doc) => {
            const kind = kindOf(doc);
            return (
              <li key={doc._id} className="docs-card__row">
                <span className={`docs-card__icon is-${kind}`}>
                  {kind === "image" ? <ImageIcon size={18} /> : <FileText size={18} />}
                </span>

                <div className="docs-card__meta">
                  <strong title={doc.name}>{doc.name}</strong>
                  <small>
                    {formatSize(doc.size)} • {formatDate(doc.uploadedAt)}
                    {doc.source === "ai_chat" ? " • AI Chat" : ""}
                  </small>
                </div>

                <div className="docs-card__actions">
                  <button type="button" onClick={() => view(doc)}>
                    <Eye size={14} /> <span>View</span>
                  </button>
                  <button type="button" onClick={() => save(doc)}>
                    <Download size={14} /> <span>Download</span>
                  </button>
                  <button
                    type="button"
                    className="is-danger"
                    aria-label={`Delete ${doc.name}`}
                    onClick={() => remove(doc)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
