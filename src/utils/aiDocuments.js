import { buildApiUrl } from "../config/api";

// Documents are private: they are fetched with the CRM auth token and
// opened from a temporary blob URL (never a public link).
export async function openAIDocument(documentId, token) {
  const response = await fetch(
    buildApiUrl(`/api/ai-conversations/documents/${documentId}/file`),
    { headers: { Authorization: `Bearer ${token}` } }
  );

  if (!response.ok) {
    throw new Error("Unable to open document");
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank", "noopener");

  if (!win) {
    const link = document.createElement("a");
    link.href = url;
    link.download = "document";
    link.click();
  }

  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
