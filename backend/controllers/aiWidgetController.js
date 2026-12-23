const AIAssistant = require("../models/AIAssistant");

function normalizeColor(value) {
  const color = String(value || "").trim();

  if (/^#[0-9A-Fa-f]{6}$/.test(color)) {
    return color.toUpperCase();
  }

  return "#00656A";
}

function getClientName(assistant) {
  return String(
    assistant.clientName ||
      assistant.businessName ||
      assistant.companyName ||
      assistant.clinicName ||
      assistant.fromName ||
      ""
  ).trim();
}

function getAssistantName(assistant) {
  return String(
    assistant.assistantName || "AI Assistant"
  ).trim();
}

function getFromName(assistant) {
  return String(
    assistant.fromName || ""
  ).trim();
}

function getDefaultWelcomeMessage(assistant) {
  const assistantName =
    getAssistantName(assistant);

  const fromName =
    getFromName(assistant);

  if (fromName) {
    return `Hi 👋 I'm ${assistantName} from ${fromName}. How can I help you today?`;
  }

  return `Hi 👋 I'm ${assistantName}. How can I help you today?`;
}

function getChatMessageParts(message) {
  const text = String(message || "");
  const parts = [];
  const linkPattern = /https?:\/\/[^\s<>"'`]+/gi;
  const context = text.toLowerCase();
  const linkLabel =
    /before[\s&/-]*(?:and[\s&/-]*)?after|\bgallery\b/i.test(context)
      ? "View Before & After Gallery"
      : /\bpatient\s+results?\b/i.test(context)
        ? "View Patient Results"
        : /\btreatment\s+results?\b/i.test(context)
          ? "View Treatment Results"
          : "Open website page";
  let cursor = 0;
  let match;

  while ((match = linkPattern.exec(text))) {
    const matchedUrl = match[0];
    const trailingPunctuation =
      matchedUrl.match(/[),.!?;:]+$/)?.[0] || "";
    const url = trailingPunctuation
      ? matchedUrl.slice(0, -trailingPunctuation.length)
      : matchedUrl;

    let isHttpUrl = false;
    try {
      const parsed = new URL(url);
      isHttpUrl =
        parsed.protocol === "http:" ||
        parsed.protocol === "https:";
    } catch (_) {}

    if (!isHttpUrl) {
      continue;
    }

    if (match.index > cursor) {
      parts.push({
        type: "text",
        value: text.slice(cursor, match.index),
      });
    }

    parts.push({
      type: "link",
      value: url,
      label: linkLabel,
    });

    if (trailingPunctuation) {
      parts.push({
        type: "text",
        value: trailingPunctuation,
      });
    }

    cursor = match.index + matchedUrl.length;
  }

  if (cursor < text.length) {
    parts.push({
      type: "text",
      value: text.slice(cursor),
    });
  }

  if (!parts.length) {
    return [{
      type: "text",
      value: text,
    }];
  }

  return parts;
}

function renderChatMessage(element, message) {
  element.textContent = "";

  getChatMessageParts(message).forEach(function (part) {
    if (part.type !== "link") {
      element.appendChild(
        document.createTextNode(part.value)
      );
      return;
    }

    const link = document.createElement("a");
    link.setAttribute("href", part.value);
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
    link.textContent = part.label;
    element.appendChild(link);
  });
}

exports.getConfig = async (req, res) => {
  try {
    const assistant =
      await AIAssistant.findById(
        req.params.assistantId
      ).lean();

    if (
      !assistant ||
      !assistant.enabled ||
      assistant.status !== "active"
    ) {
      return res.status(404).json({
        success: false,
        message: "AI Assistant is unavailable",
      });
    }

    const assistantName =
      getAssistantName(assistant);

    const fromName =
      getFromName(assistant);

    const clientName =
      getClientName(assistant);

    let welcomeMessage =
      String(
        assistant.welcomeMessage || ""
      ).trim();

    if (!welcomeMessage) {
      welcomeMessage =
        getDefaultWelcomeMessage(
          assistant
        );
    }

    return res.json({
      success: true,
      assistant: {
        id: assistant._id,
        assistantName,
        fromName,
        clientName,
        logoUrl: String(
          assistant.logoUrl || ""
        ).trim(),
        primaryColor:
          normalizeColor(
            assistant.primaryColor
          ),
        welcomeMessage,
        enabled: assistant.enabled,
        popupEnabled: assistant.popupEnabled !== false,
      popupMessage: String(
        assistant.popupMessage || ""
      ).trim(),
      popupDelaySeconds: Number(
        assistant.popupDelaySeconds ?? 3
      ),
      popupRepeatMinutes: Number(
        assistant.popupRepeatMinutes ?? 30
      ),
      },
    });
  } catch (error) {
    console.error(
      "AI WIDGET CONFIG ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to load AI widget",
    });
  }
};

exports.script = (req, res) => {
const apiOrigin = "https://salevitals.com";

  const widgetHtml = `
<style>
* {
  box-sizing: border-box;
}

:host {
  --ai-color: #00656A;
  --ai-text: #FFFFFF;
}

#launcher {
  position: fixed;
  right: 22px;
  bottom: 22px;
  width: 60px;
  height: 60px;
  border: 0;
  border-radius: 50%;
  background-color: var(--ai-color);
  color: var(--ai-text);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow:
    0 0 0 1px rgba(15, 23, 42, 0.08),
    0 12px 30px rgba(16, 24, 40, 0.22),
    0 4px 12px rgba(16, 24, 40, 0.1);
  cursor: pointer;
  z-index: 2147483646;
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease;
}


/* Greeting popup. The card is solid: no blur, filter or transparency is ever
   applied to it or to the text inside it. */
#popup-message {
  position: fixed;
  right: 22px;
  bottom: 102px;
  width: max-content;
  max-width: min(360px, calc(100vw - 44px));
  border: 1.5px solid var(--ai-color);
  border-radius: 22px;
  background-color: #ffffff;
  color: #0f172a;
  box-shadow:
    0 22px 50px rgba(15, 23, 42, 0.16),
    0 6px 16px rgba(15, 23, 42, 0.08);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 14.5px;
  font-style: normal;
  font-weight: 500;
  line-height: 1.5;
  /* Stop the host website's text styles leaking into the widget. */
  letter-spacing: normal;
  word-spacing: normal;
  text-align: left;
  text-indent: 0;
  text-shadow: none;
  text-transform: none;
  white-space: normal;
  overflow-wrap: anywhere;
  cursor: pointer;
  z-index: 2147483646;
  display: none;
  transform-origin: bottom right;
  /* "backwards" leaves no transform behind, so resting text stays sharp. */
  animation:
    popupSlideIn 0.45s cubic-bezier(0.22, 1, 0.36, 1) backwards,
    popupFloat 2.5s ease-in-out 0.45s infinite;
}

#popup-message.show {
  display: block;
}

/* Hold still while someone is reading or aiming at it. */
#popup-message:hover,
#popup-message:focus-within {
  animation-play-state: running, paused;
}

#popup-message.closing {
  pointer-events: none;
  animation: popupClose 0.22s cubic-bezier(0.4, 0, 0.7, 0.2) forwards;
}

#popup-message.closing * {
  pointer-events: none;
}

#popup-message-open {
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  padding: 15px 24px 15px 15px;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  text-align: left;
  cursor: pointer;
}

#popup-message-open:focus-visible {
  outline: 2px solid var(--ai-color);
  outline-offset: 3px;
  box-shadow: 0 0 0 6px rgba(15, 23, 42, 0.28);
}

#popup-message-avatar {
  flex: 0 0 46px;
  width: 46px;
  height: 46px;
  border-radius: 50%;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--ai-color);
  color: var(--ai-text);
  box-shadow:
    0 0 0 1px rgba(15, 23, 42, 0.1),
    0 4px 10px rgba(15, 23, 42, 0.14);
}

#popup-message-avatar.has-logo {
  background: #ffffff;
}

#popup-message-avatar img {
  width: 100%;
  height: 100%;
  padding: 5px;
  object-fit: contain;
}

#popup-message-avatar svg {
  width: 25px;
  height: 25px;
}

.popup-message-divider {
  flex: 0 0 1px;
  align-self: stretch;
  margin: 5px 0;
  background: rgba(15, 23, 42, 0.12);
}

#popup-message-text {
  display: block;
  min-width: 0;
  max-height: 40vh;
  overflow-y: auto;
}

#popup-message-close {
  position: absolute;
  top: -13px;
  right: -9px;
  z-index: 2;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-radius: 50%;
  background-color: #ffffff;
  color: #475569;
  box-shadow: 0 6px 14px rgba(15, 23, 42, 0.16);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    transform 0.25s cubic-bezier(0.22, 1, 0.36, 1),
    background-color 0.2s ease,
    color 0.2s ease,
    box-shadow 0.2s ease;
}

/* A 44px touch target around the 30px circle. */
#popup-message-close::before {
  content: "";
  position: absolute;
  inset: -8px;
  border-radius: 50%;
}

#popup-message-close svg {
  width: 13px;
  height: 13px;
}

#popup-message-close:hover {
  background-color: var(--ai-color);
  color: var(--ai-text);
  box-shadow: 0 8px 18px rgba(15, 23, 42, 0.26);
  transform: rotate(90deg) scale(1.08);
}

#popup-message-close:active {
  transform: rotate(90deg) scale(0.92);
}

#popup-message-close:focus-visible {
  outline: 2px solid var(--ai-color);
  outline-offset: 2px;
  box-shadow: 0 0 0 5px rgba(15, 23, 42, 0.28);
}

/* Speech pointer toward the launcher. */
#popup-message::after {
  content: "";
  position: absolute;
  right: 22px;
  bottom: -8px;
  width: 16px;
  height: 16px;
  background-color: #ffffff;
  border-right: 1.5px solid var(--ai-color);
  border-bottom: 1.5px solid var(--ai-color);
  border-bottom-right-radius: 4px;
  pointer-events: none;
  transform: rotate(45deg);
}

/* Moved above a website button, so there is nothing to point at. */
#popup-message.lifted::after {
  display: none;
}

/* Gradients and glows built from the assistant's own theme colour. */
@supports (color: color-mix(in srgb, red 10%, white)) {
  #popup-message {
    border-color: transparent;
    background:
      radial-gradient(
          circle at 100% 0%,
          color-mix(in srgb, var(--ai-color) 17%, transparent) 0 34px,
          color-mix(in srgb, var(--ai-color) 7%, transparent) 35px 62px,
          transparent 63px
        )
        padding-box,
      radial-gradient(
          130px 90px at 0% 100%,
          color-mix(in srgb, var(--ai-color) 11%, transparent),
          transparent 72%
        )
        padding-box,
      linear-gradient(
          135deg,
          #ffffff 45%,
          color-mix(in srgb, var(--ai-color) 7%, #ffffff)
        )
        padding-box,
      linear-gradient(
          135deg,
          color-mix(in srgb, var(--ai-color) 72%, #ffffff),
          color-mix(in srgb, var(--ai-color) 18%, #ffffff) 50%,
          color-mix(in srgb, var(--ai-color) 58%, #ffffff)
        )
        border-box;
    box-shadow:
      /* Neutral edge, so very light themes still show on a white page. */
      0 0 0 1px rgba(15, 23, 42, 0.07),
      0 0 0 4px color-mix(in srgb, var(--ai-color) 8%, transparent),
      0 10px 24px color-mix(in srgb, var(--ai-color) 17%, transparent),
      0 24px 60px color-mix(in srgb, var(--ai-color) 24%, transparent),
      0 6px 18px rgba(15, 23, 42, 0.09),
      inset 0 1px 0 #ffffff;
  }

  #popup-message::after {
    background-color: color-mix(in srgb, var(--ai-color) 7%, #ffffff);
    border-color: color-mix(in srgb, var(--ai-color) 55%, #ffffff);
  }

  .popup-message-divider {
    background: linear-gradient(
      transparent,
      color-mix(in srgb, var(--ai-color) 34%, transparent),
      transparent
    );
  }

  #popup-message-close {
    border-color: color-mix(in srgb, var(--ai-color) 24%, #ffffff);
  }

  #launcher {
    background-image: linear-gradient(
      145deg,
      color-mix(in srgb, var(--ai-color) 82%, #ffffff),
      var(--ai-color) 48%,
      color-mix(in srgb, var(--ai-color) 72%, #000000)
    );
    box-shadow:
      0 0 0 1px rgba(15, 23, 42, 0.06),
      0 0 0 5px color-mix(in srgb, var(--ai-color) 17%, transparent),
      0 0 0 10px color-mix(in srgb, var(--ai-color) 7%, transparent),
      0 12px 30px color-mix(in srgb, var(--ai-color) 46%, transparent),
      0 4px 12px rgba(16, 24, 40, 0.14),
      inset 0 1px 1px rgba(255, 255, 255, 0.45);
  }

  #launcher:hover {
    box-shadow:
      0 0 0 1px rgba(15, 23, 42, 0.06),
      0 0 0 6px color-mix(in srgb, var(--ai-color) 22%, transparent),
      0 0 0 12px color-mix(in srgb, var(--ai-color) 9%, transparent),
      0 18px 40px color-mix(in srgb, var(--ai-color) 56%, transparent),
      0 6px 16px rgba(16, 24, 40, 0.16),
      inset 0 1px 1px rgba(255, 255, 255, 0.45);
  }
}

@keyframes popupSlideIn {
  from {
    opacity: 0;
    transform: translateY(16px) scale(0.95);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes popupClose {
  to {
    opacity: 0;
    transform: translateY(8px) scale(0.93);
  }
}

/* A margin, not a transform, so the text moves in whole pixels and stays
   sharp. Upward only, so it never drops onto the launcher. */
@keyframes popupFloat {
  0%, 100% {
    margin-bottom: 0;
  }
  50% {
    margin-bottom: 3px;
  }
}

@media (max-width: 520px) {
  #popup-message {
    right: 14px;
    bottom: 92px;
    max-width: min(320px, calc(100vw - 28px));
    border-radius: 19px;
    font-size: 13.5px;
  }

  #popup-message-open {
    gap: 10px;
    padding: 12px 22px 12px 12px;
  }

  #popup-message-avatar {
    flex-basis: 38px;
    width: 38px;
    height: 38px;
  }

  #popup-message-avatar svg {
    width: 21px;
    height: 21px;
  }
}

#launcher::after {
  content: "";
  position: absolute;
  inset: 0;
  border: 2px solid var(--ai-color);
  border-radius: inherit;
  opacity: 0;
  pointer-events: none;
  animation: launcherPulse 2s cubic-bezier(0.22, 0.61, 0.36, 1) infinite;
}

#launcher.chat-open::after {
  animation: none;
}

@keyframes launcherPulse {
  0% {
    opacity: 0.55;
    transform: scale(1);
  }
  75%, 100% {
    opacity: 0;
    transform: scale(1.4);
  }
}

#launcher:hover {
  transform: translateY(-2px);
}

#launcher:active {
  transform: scale(0.96);
}

#launcher svg {
  width: 28px;
  height: 28px;
}

#panel {
  position: fixed;
  right: 22px;
  bottom: 94px;
  width: 390px;
  max-width: calc(100vw - 28px);
  height: 590px;
  max-height: calc(100vh - 120px);
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 22px;
  box-shadow:
    0 24px 70px rgba(16, 24, 40, 0.18),
    0 6px 20px rgba(16, 24, 40, 0.07);
  overflow: hidden;
  font-family: Arial, Helvetica, sans-serif;
  z-index: 2147483645;
  display: none;
}

#panel.open {
  display: flex;
  flex-direction: column;
}

.head {
  background: var(--ai-color);
  color: var(--ai-text);
  min-height: 78px;
  padding: 15px 17px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.brand {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.avatar {
  width: 46px;
  height: 46px;
  border-radius: 13px;
  background: #ffffff;
  color: var(--ai-color);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
}

.avatar img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  padding: 4px;
  background: #ffffff;
}

.avatar svg {
  width: 24px;
  height: 24px;
}

.name {
  font-size: 17px;
  line-height: 1.2;
  font-weight: 700;
  color: var(--ai-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 245px;
}

.online {
  margin-top: 5px;
  font-size: 10px;
  line-height: 1;
  color: var(--ai-text);
  opacity: 0.78;
  font-weight: 500;
}

.close {
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ai-text);
  font-size: 25px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.9;
  flex-shrink: 0;
  transition:
    background 0.2s ease,
    opacity 0.2s ease;
}

.close:hover {
  background: rgba(255, 255, 255, 0.13);
  opacity: 1;
}

.body {
  flex: 1;
  overflow-y: auto;
  background: #f7f9fb;
  padding: 16px;
}

.body::-webkit-scrollbar {
  width: 5px;
}

.body::-webkit-scrollbar-thumb {
  background: #cbd5e1;
  border-radius: 10px;
}

.welcome {
  width: fit-content;
  max-width: 88%;
  margin: 0 0 14px 0;
  padding: 11px 13px;
  border-radius: 14px;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  color: #3f4858;
  font-size: 12px;
  line-height: 1.55;
  box-shadow:
    0 2px 6px rgba(16, 24, 40, 0.03);
}

.msg {
  display: flex;
  width: 100%;
  margin: 10px 0;
}

.msg.user {
  justify-content: flex-end;
}

.msg.ai,
.msg.system {
  justify-content: flex-start;
}

.ai-message-wrap {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  max-width: 90%;
}

.message-logo {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: #ffffff;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ai-color);
  flex-shrink: 0;
}

.message-logo img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  padding: 3px;
}

.message-logo svg {
  width: 18px;
  height: 18px;
}

.bubble {
  max-width: 86%;
  padding: 11px 13px;
  border-radius: 14px;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  color: #374151;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  box-shadow:
    0 1px 4px rgba(16, 24, 40, 0.03);
}

.bubble a {
  color: var(--ai-color);
  font-weight: 600;
  text-decoration: underline;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.user .bubble {
  background: var(--ai-color);
  color: var(--ai-text);
  border-color: var(--ai-color);
  border-bottom-right-radius: 5px;
}

.ai-appointment-card {
  width: min(320px, calc(100vw - 90px));
  padding: 18px;
  background: #ffffff;
  border: 1px solid #e3e7eb;
  border-radius: 18px;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
  color: #172b4d;
}

.ai-appointment-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 17px;
  font-weight: 700;
  margin-bottom: 6px;
}

.ai-appointment-icon {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--ai-color);
  color: #ffffff;
  flex-shrink: 0;
}

.ai-appointment-description {
  margin: 0 0 15px;
  color: #64748b;
  font-size: 13px;
  line-height: 1.45;
}

.ai-appointment-card label {
  display: block;
  margin-bottom: 6px;
  color: #334155;
  font-size: 12px;
  font-weight: 700;
}

.ai-appointment-field {
  display: block;
  margin-top: 14px;
}

.ai-appointment-field:first-of-type {
  margin-top: 0;
}

.ai-appointment-card input {
  width: 100%;
  height: 42px;
  border: 1px solid #d9dee7;
  border-radius: 10px;
  padding: 0 12px;
  font: inherit;
  outline: none;
}

.ai-appointment-card input:focus {
  border-color: var(--ai-color);
  box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.08);
}

.ai-appointment-optin {
  display: flex !important;
  align-items: flex-start;
  gap: 8px;
  margin: 14px 0 4px !important;
  font-weight: 400 !important;
  line-height: 1.4;
}

.ai-appointment-optin input {
  width: 16px !important;
  height: 16px !important;
  margin: 1px 0 0;
  flex: 0 0 auto;
}

.ai-appointment-error {
  min-height: 18px;
  margin: 8px 0 0;
  color: #dc2626;
  font-size: 12px;
}

.ai-appointment-submit {
  width: 100%;
  border: none;
  border-radius: 10px;
  padding: 15px 20px;
  margin-top: 4px;
  background: var(--client-primary-gradient, var(--ai-color)) !important;
  color: #fff !important;
  font-weight: 600;
  cursor: pointer;
}

.ai-appointment-submit:disabled {
  opacity: 0.65;
  cursor: wait;
}

.ai-appointment-success {
  text-align: center;
}

.ai-appointment-success .ai-appointment-icon {
  margin: 0 auto 10px;
  width: 42px;
  height: 42px;
  background: #16a34a;
}

.system .bubble {
  background: #fff7ed;
  border-color: #f5dfc4;
  color: #765a3c;
}

.error {
  font-size: 11px;
  line-height: 1.4;
  color: #b42318;
  padding: 9px 12px;
  background: #fff1f1;
  border-bottom: 1px solid #f3d4d4;
}

.typing-indicator {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 12px 14px;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 14px;
  width: fit-content;
}

.typing-indicator span {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #89939f;
  animation: typingBounce 1.2s infinite ease-in-out;
}

.typing-indicator span:nth-child(2) {
  animation-delay: 0.15s;
}

.typing-indicator span:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes typingBounce {
  0%, 60%, 100% {
    transform: translateY(0);
    opacity: 0.45;
  }

  30% {
    transform: translateY(-4px);
    opacity: 1;
  }
}

.foot {
  border-top: 1px solid #edf0f3;
  background: #ffffff;
  padding: 9px 11px 11px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex-shrink: 0;
}

.powered {
  width: 100%;
  text-align: center;
  font-size: 11px;
  line-height: 1.4;
  font-weight: 600;
  letter-spacing: 0.1px;
  color: #8b95a3;
  padding: 1px 3px 2px;
  background: #ffffff;
}

.input-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
}

.foot input {
  flex: 1;
  width: 100%;
  height: 42px;
  border: 1px solid #dfe4ea;
  border-radius: 11px;
  padding: 0 12px;
  font-size: 12px;
  outline: none;
  color: #263142;
  background: #ffffff;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;
}

.foot input::placeholder {
  color: #98a1ad;
}

.foot input:focus {
  border-color: var(--ai-color);
  box-shadow:
    0 0 0 3px rgba(0, 101, 106, 0.08);
}

.attach-btn {
  width: 42px;
  height: 42px;
  flex: 0 0 42px;
  border: 1px solid #dfe4ea;
  border-radius: 11px;
  background: #ffffff;
  color: #5b6573;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: border-color 0.2s ease, color 0.2s ease;
}

.attach-btn:hover {
  border-color: var(--ai-color);
  color: var(--ai-color);
}

.attach-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.attach-btn svg {
  width: 18px;
  height: 18px;
}

.file-preview {
  display: none;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 7px 9px;
  border: 1px solid #dfe4ea;
  border-radius: 11px;
  background: #f7f9fb;
}

.file-preview.show {
  display: flex;
}

.file-preview.error {
  border-color: #f0b4b4;
  background: #fff6f6;
}

.file-thumb {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  border-radius: 8px;
  background: #e8eef2;
  color: var(--ai-color);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
  overflow: hidden;
}

.file-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.file-meta {
  flex: 1;
  min-width: 0;
}

.file-name {
  font-size: 12px;
  font-weight: 600;
  color: #263142;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-status {
  font-size: 11px;
  color: #6b7686;
}

.file-preview.error .file-status {
  color: #b42318;
}

.file-remove {
  border: 0;
  background: transparent;
  color: #6b7686;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  padding: 2px 6px;
}

.file-remove:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.doc-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  font-weight: 600;
}

.doc-chip span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send {
  width: 42px;
  height: 42px;
  flex: 0 0 42px;
  border: 0;
  border-radius: 11px;
  background: var(--ai-color);
  color: var(--ai-text);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  transition:
    transform 0.2s ease,
    opacity 0.2s ease;
}

.send:hover {
  transform: translateY(-1px);
}

.send:active {
  transform: scale(0.96);
}

.send:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}


@media (max-width: 520px) {
   #launcher {
    right: 14px;
    bottom: 14px;
    width: 58px;
    height: 58px;
  }

  #launcher.chat-open {
    display: none !important;
  }

  #panel {
    position: fixed;
    top: 8px;
    right: 8px;
    bottom: auto;
    left: auto;
    width: calc(100% - 16px);
    height: calc(100vh - 16px);
    height: calc(100dvh - 16px);
    max-width: none;
    max-height: none;
    min-height: 0;
    border-radius: 18px;
    overflow: hidden;
  }

  .head {
    min-height: 66px;
    padding: 10px 12px;
  }

  .avatar {
    width: 40px;
    height: 40px;
  }

  .name {
    font-size: 16px;
    max-width: calc(100vw - 125px);
  }

  .online {
    font-size: 9px;
  }

  .body {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: 12px;
  }

  .foot {
    flex-shrink: 0;
    padding: 8px 10px max(10px, env(safe-area-inset-bottom));
  }

  .input-row {
    gap: 8px;
  }

  .foot input {
    min-width: 0;
    height: 46px;
    font-size: 16px;
    border-radius: 12px;
  }

  .send {
    width: 44px;
    height: 44px;
    flex-basis: 44px;
  }

  .bubble {
    font-size: 13px;
  }

  .powered {
    font-size: 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  #launcher::after,
  #popup-message,
  #popup-message.closing {
    animation: none;
  }

  #launcher,
  #popup-message-close {
    transition: none;
  }
}

</style>

<button
  id="launcher"
  type="button"
  aria-label="Open AI Assistant"
  title="Chat with AI Assistant"
>
  <span id="launcherIcon"></span>
</button>

<div id="popup-message">
  <button
    id="popup-message-open"
    type="button"
    aria-label="Open chat"
  >
    <span id="popup-message-avatar" aria-hidden="true"></span>
    <span class="popup-message-divider" aria-hidden="true"></span>
    <span id="popup-message-text"></span>
  </button>
  <button
    id="popup-message-close"
    type="button"
    aria-label="Dismiss welcome message"
  >
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  </button>
</div>

<section id="panel" aria-live="polite">
  <div class="head">
    <div class="brand">
      <div class="avatar" id="brandLogo"></div>

      <div class="brand-text">
        <div class="name" id="assistantName">
          AI Assistant
        </div>

        <div class="online">
          ● Online
        </div>
      </div>
    </div>

    <button
      class="close"
      id="close"
      type="button"
      aria-label="Close AI Assistant"
    >
      ×
    </button>
  </div>

  <div
    id="error"
    class="error"
    style="display:none"
  ></div>

  <div id="body" class="body"></div>

  <div class="foot">
    <div class="powered">
      Powered by SaleVitals
    </div>

    <div id="filePreview" class="file-preview"></div>

    <div class="input-row">
      <input
        id="fileInput"
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,application/pdf,image/jpeg,image/png,image/webp,text/plain"
        style="display:none"
      />

      <button
        id="attach"
        class="attach-btn"
        type="button"
        aria-label="Attach a document"
        title="Attach a document (PDF, JPG, PNG)"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
      </button>

      <input
        id="input"
        type="text"
        placeholder="Write a message..."
        autocomplete="off"
      />

      <button
        id="send"
        class="send"
        type="button"
        aria-label="Send message"
      >
        ↑
      </button>
    </div>
  </div>
</section>
`;

  const aiIcon = `
<svg
  width="24"
  height="24"
  viewBox="0 0 24 24"
  fill="none"
  xmlns="http://www.w3.org/2000/svg"
  aria-hidden="true"
>
  <path
    d="M7.5 17.5L5 20V15.8C3.76 14.55 3 12.84 3 11C3 7.13 6.58 4 11 4H13C17.42 4 21 7.13 21 11C21 14.87 17.42 18 13 18H10.5L7.5 17.5Z"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <path
    d="M16.5 7.5L17.15 9.35L19 10L17.15 10.65L16.5 12.5L15.85 10.65L14 10L15.85 9.35L16.5 7.5Z"
    fill="currentColor"
  />
</svg>
`;

  const script = `
(function () {
  "use strict";

  var getChatMessageParts = ${getChatMessageParts.toString()};
  var renderChatMessage = ${renderChatMessage.toString()};

  var scriptEl = document.currentScript;

  if (!scriptEl) {
    return;
  }

  var assistantId =
    scriptEl.getAttribute("data-assistant") ||
    new URL(scriptEl.src).searchParams.get("assistantId");

  if (!assistantId) {
    return;
  }

  var apiBase =
    ${JSON.stringify(apiOrigin)};

  var sessionKey =
    "salevitals_ai_session_" +
    assistantId;

  var sessionId =
    localStorage.getItem(sessionKey);

  if (!sessionId) {
    sessionId =
      window.crypto &&
      crypto.randomUUID
        ? crypto.randomUUID()
        : String(Date.now()) +
          Math.random()
            .toString(36)
            .slice(2);

    localStorage.setItem(
      sessionKey,
      sessionId
    );
  }

  var state = {
    open: false,
    sending: false,
    conversation: null,
    messages: [],
    assistant: null,
    poll: null,
    started: false
  };

  var root =
    document.createElement("div");

  root.id =
    "salevitals-ai-widget";

  document.body.appendChild(root);

  var shadow =
    root.attachShadow
      ? root.attachShadow({
          mode: "open"
        })
      : root;

  shadow.innerHTML =
    ${JSON.stringify(widgetHtml)};

  var launcher =
    shadow.getElementById(
      "launcher"
    );

  var popupMessage =
    shadow.getElementById("popup-message");

  var popupMessageOpen =
    shadow.getElementById("popup-message-open");

  var popupMessageText =
    shadow.getElementById("popup-message-text");

  var popupMessageClose =
    shadow.getElementById("popup-message-close");

  var popupMessageAvatar =
    shadow.getElementById("popup-message-avatar");

  var popupAvatarSource = null;
  var popupCloseTimer = null;

  var welcomeTooltipDismissKey =
    "salevitals_ai_welcome_tooltip_dismissed_" +
    assistantId;

  var welcomeTooltipDismissed = false;
  var popupTimer = null;
  var popupRepeatTimer = null;

  function wasWelcomeTooltipDismissed() {
    if (welcomeTooltipDismissed) {
      return true;
    }

    try {
      return window.sessionStorage.getItem(
        welcomeTooltipDismissKey
      ) === "1";
    } catch (error) {
      console.warn(
        "AI WIDGET DISMISS STATE READ ERROR:",
        error
      );
      return false;
    }
  }

  function hidePopupMessage() {
    clearTimeout(popupCloseTimer);

    if (popupMessage) {
      popupMessage.classList.remove("show", "closing");
    }
  }

  // Fades the popup out when someone dismisses it.
  function closePopupMessage() {
    if (
      !popupMessage.classList.contains("show") ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      hidePopupMessage();
      return;
    }

    popupMessage.classList.add("closing");
    popupCloseTimer = setTimeout(hidePopupMessage, 220);
  }

  // The assistant's logo, or the chat icon if it has none or it fails to load.
  function renderPopupAvatar(logoUrl) {
    if (popupAvatarSource === logoUrl) {
      return;
    }

    popupAvatarSource = logoUrl;
    popupMessageAvatar.innerHTML = "";
    popupMessageAvatar.classList.toggle("has-logo", Boolean(logoUrl));

    if (!logoUrl) {
      popupMessageAvatar.innerHTML = iconHtml;
      return;
    }

    var image = document.createElement("img");
    image.alt = "";
    image.onerror = function () {
      popupMessageAvatar.classList.remove("has-logo");
      popupMessageAvatar.innerHTML = iconHtml;
    };
    image.src = logoUrl;
    popupMessageAvatar.appendChild(image);
  }

  function dismissWelcomeTooltip() {
    welcomeTooltipDismissed = true;

    try {
      window.sessionStorage.setItem(
        welcomeTooltipDismissKey,
        "1"
      );
    } catch (error) {
      console.warn(
        "AI WIDGET DISMISS STATE SAVE ERROR:",
        error
      );
    }

    closePopupMessage();

    if (popupTimer) {
      clearTimeout(popupTimer);
      popupTimer = null;
    }

    if (popupRepeatTimer) {
      clearInterval(popupRepeatTimer);
      popupRepeatTimer = null;
    }
  }

  function showPopupMessage() {
    var assistant = state.assistant || {};

    if (
      !popupMessage ||
      wasWelcomeTooltipDismissed() ||
      assistant.popupEnabled === false ||
      !String(assistant.popupMessage || "").trim() ||
      state.open
    ) {
      return;
    }

    popupMessageText.textContent =
      String(assistant.popupMessage).trim();

    popupMessage.classList.add("show");
    avoidPageButtons();

    // Some websites add their floating buttons after the page has loaded.
    setTimeout(recheckPageButtons, 1500);
    setTimeout(recheckPageButtons, 4000);
  }

  function recheckPageButtons() {
    if (popupMessage.classList.contains("show")) {
      avoidPageButtons();
    }
  }

  // Fixed or sticky elements on the host website, such as WhatsApp and Call
  // buttons. Tall elements (full-screen overlays, side panels) are ignored.
  function getFixedPageElements() {
    var found = [];
    var elements = document.body.getElementsByTagName("*");

    for (var i = 0; i < elements.length; i++) {
      var element = elements[i];

      if (element === root) {
        continue;
      }

      var style = window.getComputedStyle(element);

      if (
        (style.position !== "fixed" && style.position !== "sticky") ||
        style.visibility === "hidden" ||
        style.opacity === "0"
      ) {
        continue;
      }

      var rect = element.getBoundingClientRect();

      if (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.height < window.innerHeight * 0.4
      ) {
        found.push(rect);
      }
    }

    return found;
  }

  // Lifts the popup above any website button it would otherwise cover.
  function avoidPageButtons() {
    popupMessage.style.bottom = "";
    popupMessage.classList.remove("lifted");

    // offset values ignore the entrance animation's transform.
    var left = popupMessage.offsetLeft;
    var right = left + popupMessage.offsetWidth;
    var top = popupMessage.offsetTop;
    var bottom = top + popupMessage.offsetHeight;
    var obstacles = getFixedPageElements();
    var gap = 12;
    var lift = 0;

    for (var pass = 0; pass < obstacles.length; pass++) {
      var highest = null;

      for (var i = 0; i < obstacles.length; i++) {
        var rect = obstacles[i];

        if (
          rect.left < right &&
          rect.right > left &&
          rect.top < bottom - lift &&
          rect.bottom > top - lift &&
          (highest === null || rect.top < highest)
        ) {
          highest = rect.top;
        }
      }

      if (highest === null) {
        break;
      }

      lift = bottom - highest + gap;
    }

    // Keep the normal position if there is no room higher up.
    if (lift > 0 && top - lift >= gap) {
      var base = parseFloat(
        window.getComputedStyle(popupMessage).bottom
      );

      popupMessage.style.bottom = base + lift + "px";
      popupMessage.classList.add("lifted");
    }
  }

  window.addEventListener("resize", recheckPageButtons);

  var launcherIcon =
    shadow.getElementById(
      "launcherIcon"
    );

  var panel =
    shadow.getElementById(
      "panel"
    );

  var close =
    shadow.getElementById(
      "close"
    );

  var body =
    shadow.getElementById(
      "body"
    );

  var input =
    shadow.getElementById(
      "input"
    );

  var send =
    shadow.getElementById(
      "send"
    );

  var errorBox =
    shadow.getElementById(
      "error"
    );

  var attachBtn = shadow.getElementById("attach");
  var fileInput = shadow.getElementById("fileInput");
  var filePreview = shadow.getElementById("filePreview");

  var brandLogo =
    shadow.getElementById(
      "brandLogo"
    );

  var assistantName =
    shadow.getElementById(
      "assistantName"
    );

  var iconHtml =
    ${JSON.stringify(aiIcon)};

  launcherIcon.innerHTML =
    iconHtml;

  function getContrastColor(hex) {
    var value =
      String(hex || "")
        .replace("#", "");

    if (value.length !== 6) {
      return "#FFFFFF";
    }

    var r =
      parseInt(
        value.substring(0, 2),
        16
      );

    var g =
      parseInt(
        value.substring(2, 4),
        16
      );

    var b =
      parseInt(
        value.substring(4, 6),
        16
      );

    var brightness =
      (
        r * 299 +
        g * 587 +
        b * 114
      ) / 1000;

    return brightness > 165
      ? "#172033"
      : "#FFFFFF";
  }

  function getWelcomeMessage() {
    var assistant =
      state.assistant || {};

    var configured =
      String(
        assistant.welcomeMessage || ""
      ).trim();

    if (configured) {
      return configured;
    }

    var aiName =
      String(
        assistant.assistantName ||
          "AI Assistant"
      ).trim();

    var fromName =
      String(
        assistant.fromName || ""
      ).trim();

    if (fromName) {
      return (
        "Hi 👋 I'm " +
        aiName +
        " from " +
        fromName +
        ". How can I help you today?"
      );
    }

    return (
      "Hi 👋 I'm " +
      aiName +
      ". How can I help you today?"
    );
  }

  function applyBranding() {
    var assistant =
      state.assistant || {};

    var rawColor =
      String(
        assistant.primaryColor || ""
      ).trim();

    var color =
      /^#[0-9A-Fa-f]{6}$/.test(
        rawColor
      )
        ? rawColor
        : "#00656A";

    var textColor =
      getContrastColor(color);

    shadow.host.style.setProperty(
      "--ai-color",
      color
    );

    shadow.host.style.setProperty(
      "--ai-text",
      textColor
    );

    shadow.host.style.setProperty(
      "--client-primary-gradient",
      color
    );

    assistantName.textContent =
      String(
        assistant.assistantName ||
          "AI Assistant"
      ).trim();

    brandLogo.innerHTML = "";

    var logoUrl =
      String(
        assistant.logoUrl || ""
      ).trim();

    renderPopupAvatar(logoUrl);

    if (logoUrl) {
      var logo =
        document.createElement("img");

      logo.src = logoUrl;

      logo.alt =
        String(
          assistant.assistantName ||
            "Assistant"
        ).trim();

      logo.onerror =
        function () {
          brandLogo.innerHTML =
            iconHtml;
        };

      brandLogo.appendChild(
        logo
      );
    } else {
      brandLogo.innerHTML =
        iconHtml;
    }
  }

  function createAppointmentSuccess() {
    var card =
      document.createElement("div");
    card.className =
      "ai-appointment-card ai-appointment-success";
    card.innerHTML =
      '<div class="ai-appointment-icon">✓</div>' +
      '<div class="ai-appointment-title" style="justify-content:center">Appointment Request Received!</div>' +
      '<strong>Thank You!</strong>' +
      '<p class="ai-appointment-description" style="margin-top:8px;margin-bottom:0">' +
      'Your details have been submitted successfully. Our team will contact you shortly to assist with your appointment.' +
      '</p>';
    return card;
  }

  async function submitAppointment(card) {
    if (card.dataset.submitting === "true") {
      return;
    }

    var name =
      card.querySelector("[name=name]").value.trim();
    var phone =
      card.querySelector("[name=phone]").value.trim();
    var whatsappOptIn =
      card.querySelector("[name=whatsappOptIn]").checked;
    var error =
      card.querySelector(".ai-appointment-error");
    var button =
      card.querySelector(".ai-appointment-submit");
    var phoneDigits =
      phone.replace(/\D/g, "");

    if (name.length < 2) {
      error.textContent =
        "Please enter your full name.";
      return;
    }

    if (
      phoneDigits.length < 8 ||
      phoneDigits.length > 15
    ) {
      error.textContent =
        "Please enter a valid mobile number.";
      return;
    }

    card.dataset.submitting = "true";
    button.disabled = true;
    button.textContent =
      "Submitting...";
    error.textContent = "";

    var visitorMessages =
      state.messages
        .filter(function (item) {
          return item.sender === "visitor";
        })
        .map(function (item) {
          return item.message;
        })
        .slice(-8)
        .join(" ");

    var treatmentMatch =
      visitorMessages.match(
        /(breast augmentation|rhinoplasty|liposuction|hair transplant|facial plastic surgery|plastic surgery|cosmetic surgery)/gi
      );

    try {
      var response =
        await fetch(
          apiBase +
            "/api/ai-widget/appointment",
          {
            method: "POST",
            headers: {
              "Content-Type":
                "application/json",
            },
            body: JSON.stringify({
              assistantId: assistantId,
              sessionId: sessionId,
              name: name,
              phone: phone,
              whatsappOptIn: whatsappOptIn,
              treatment:
                treatmentMatch
                  ? treatmentMatch
                      .join(", ")
                  : visitorMessages,
            }),
          }
        );

      var data =
        await response.json();

      if (
        !response.ok ||
        !data.success
      ) {
        throw new Error(
          data.message ||
            "Unable to submit appointment request."
        );
      }

      card.replaceWith(
        createAppointmentSuccess()
      );
    } catch (requestError) {
      card.dataset.submitting = "false";
      button.disabled = false;
      button.textContent =
        "Confirm Appointment Request";
      error.textContent =
        requestError.message ||
        "Submission failed. Please try again.";
    }
  }

  function createAppointmentCard() {
    var conversation =
      state.conversation || {};
    var card =
      document.createElement("div");
    card.className =
      "ai-appointment-card";
    card.innerHTML =
      '<div class="ai-appointment-title">' +
        '<span class="ai-appointment-icon">✓</span>' +
        '<span>Book Your Appointment</span>' +
      '</div>' +
      '<p class="ai-appointment-description">Please share your details so our team can assist you.</p>' +
      '<div class="ai-appointment-field">' +
        '<label for="aiAppointmentName">Full Name</label>' +
        '<input id="aiAppointmentName" name="name" autocomplete="name" maxlength="120" placeholder="Enter your full name">' +
      '</div>' +
      '<div class="ai-appointment-field">' +
        '<label for="aiAppointmentPhone">Mobile Number</label>' +
        '<input id="aiAppointmentPhone" name="phone" autocomplete="tel" inputmode="tel" maxlength="20" placeholder="Enter your mobile number">' +
      '</div>' +
      '<label class="ai-appointment-optin">' +
        '<input type="checkbox" name="whatsappOptIn">' +
        '<span>I agree to receive WhatsApp messages about this appointment request.</span>' +
      '</label>' +
      '<p class="ai-appointment-error"></p>' +
      '<button type="button" class="ai-appointment-submit">Confirm Appointment Request</button>';

    card.querySelector("[name=name]").value =
      String(conversation.visitorName || "");
    card.querySelector("[name=phone]").value =
      String(conversation.visitorPhone || "");

    card.querySelector(
      ".ai-appointment-submit"
    ).addEventListener(
      "click",
      function () {
        submitAppointment(card);
      }
    );

    return card;
  }

  function render() {
    body.innerHTML = "";

    if (
      !Array.isArray(
        state.messages
      ) ||
      !state.messages.length
    ) {
      var welcome =
        document.createElement(
          "div"
        );

      welcome.className =
        "welcome";

      welcome.textContent =
        getWelcomeMessage();

      body.appendChild(
        welcome
      );
    }

    (
      Array.isArray(state.messages)
        ? state.messages
        : []
    ).forEach(
      function (message) {
        var row =
          document.createElement(
            "div"
          );

        var sender =
          String(
            message.sender || ""
          ).toLowerCase();

        if (
          sender === "visitor"
        ) {
          row.className =
            "msg user";

          var userBubble =
            document.createElement(
              "div"
            );

          userBubble.className =
            "bubble";

          var userMeta = message.metadata || {};

          if (userMeta.type === "document") {
            var chip = document.createElement("div");
            chip.className = "doc-chip";
            var chipName = document.createElement("span");
            chipName.textContent = "\uD83D\uDCCE " + String(userMeta.name || "Document");
            chip.appendChild(chipName);
            userBubble.appendChild(chip);

            var chipNote = String(message.message || "");
            if (chipNote && chipNote.indexOf("Uploaded document:") !== 0) {
              var noteEl = document.createElement("div");
              noteEl.textContent = chipNote;
              userBubble.appendChild(noteEl);
            }
          } else {
            userBubble.textContent =
              String(
                message.message || ""
              );
          }

          row.appendChild(
            userBubble
          );
        } else {
          row.className =
            sender === "system"
              ? "msg system"
              : "msg ai";

          var wrapper =
            document.createElement(
              "div"
            );

          wrapper.className =
            "ai-message-wrap";

          var logoWrap =
            document.createElement(
              "div"
            );

          logoWrap.className =
            "message-logo";

          var assistant =
            state.assistant || {};

          var logoUrl =
            String(
              assistant.logoUrl || ""
            ).trim();

          if (logoUrl) {
            var messageLogo =
              document.createElement(
                "img"
              );

            messageLogo.src =
              logoUrl;

            messageLogo.alt = "";

            messageLogo.onerror =
              function () {
                logoWrap.innerHTML =
                  iconHtml;
              };

            logoWrap.appendChild(
              messageLogo
            );
          } else {
            logoWrap.innerHTML =
              iconHtml;
          }

          var bubble =
            document.createElement(
              "div"
            );

          bubble.className =
            "bubble";

          renderChatMessage(
            bubble,
            message.message || ""
          );

          wrapper.appendChild(
            logoWrap
          );

          wrapper.appendChild(
            bubble
          );

          var metadata =
            message.metadata || {};

          if (
            metadata.type === "appointment_form"
          ) {
            wrapper.removeChild(
              bubble
            );
            wrapper.appendChild(
              createAppointmentCard()
            );
          }

          if (
            metadata.type === "appointment_success"
          ) {
            wrapper.removeChild(
              bubble
            );
            wrapper.appendChild(
              createAppointmentSuccess()
            );
          }

          row.appendChild(
            wrapper
          );
        }

        body.appendChild(
          row
        );
      }
    );

       if (state.sending) {
      var typingRow = document.createElement("div");
      typingRow.className = "msg ai";

      var typingWrapper = document.createElement("div");
      typingWrapper.className = "ai-message-wrap";

      var typingLogo = document.createElement("div");
      typingLogo.className = "message-logo";

      var assistant = state.assistant || {};
      var logoUrl = String(assistant.logoUrl || "").trim();

      if (logoUrl) {
        var logoImage = document.createElement("img");
        logoImage.src = logoUrl;
        logoImage.alt = "";
        logoImage.onerror = function () {
          typingLogo.innerHTML = iconHtml;
        };
        typingLogo.appendChild(logoImage);
      } else {
        typingLogo.innerHTML = iconHtml;
      }

      var typingBubble = document.createElement("div");
      typingBubble.className = "typing-indicator";
      typingBubble.innerHTML = "<span></span><span></span><span></span>";

      typingWrapper.appendChild(typingLogo);
      typingWrapper.appendChild(typingBubble);
      typingRow.appendChild(typingWrapper);
      body.appendChild(typingRow);
    }

    body.scrollTop = body.scrollHeight;
  }

  function setError(message) {
    var value =
      String(
        message || ""
      ).trim();

    errorBox.textContent =
      value;

    errorBox.style.display =
      value
        ? "block"
        : "none";
  }

  async function loadConfig() {
    try {
      var response =
        await fetch(
          apiBase +
            "/api/ai-widget/config/" +
            encodeURIComponent(
              assistantId
            ),
          {
            method: "GET",
            cache: "no-store"
          }
        );

      var data =
        await response.json();

      if (
        response.ok &&
        data.success &&
        data.assistant
      ) {
        state.assistant =
          data.assistant;

        applyBranding();
        hidePopupMessage();

        if (popupTimer) {
          clearTimeout(popupTimer);
        }

        if (popupRepeatTimer) {
          clearInterval(popupRepeatTimer);
        }

        if (
          !wasWelcomeTooltipDismissed() &&
          data.assistant.popupEnabled !== false &&
          String(data.assistant.popupMessage || "").trim()
        ) {
          var delaySeconds = Math.min(
            120,
            Math.max(0, Number(data.assistant.popupDelaySeconds ?? 3))
          );

          var repeatMinutes = Math.min(
            1440,
            Math.max(0, Number(data.assistant.popupRepeatMinutes ?? 30))
          );

          popupTimer = setTimeout(function () {
            showPopupMessage();

            if (repeatMinutes > 0) {
              popupRepeatTimer = setInterval(function () {
                showPopupMessage();
              }, repeatMinutes * 60 * 1000);
            }
          }, delaySeconds * 1000);
        }

        return true;
      }

      return false;
    } catch (error) {
      return false;
    }
  }

  async function start() {
    if (state.started) {
      return;
    }

    state.started = true;

    setError("");

    try {
      var configLoaded =
        await loadConfig();

      if (!configLoaded) {
        state.started = false;

        setError(
          "AI Assistant is currently unavailable."
        );

        return;
      }

      var response =
        await fetch(
          apiBase +
            "/api/ai-widget/start",
          {
            method: "POST",
            headers: {
              "Content-Type":
                "application/json"
            },
            body: JSON.stringify({
            assistantId: assistantId,
            sessionId: sessionId,
            visitor: {
              pageUrl: window.location.href
            }
          })
          }
        );

      var data =
        await response.json();

      if (
        !response.ok ||
        !data.success
      ) {
        throw new Error(
          data.message ||
            "Unable to load chat"
        );
      }

      state.assistant =
        Object.assign(
          {},
          state.assistant || {},
          data.assistant || {}
        );

      state.conversation =
        data.conversation ||
        null;

      state.messages =
        Array.isArray(
          data.messages
        )
          ? data.messages
          : [];

      applyBranding();

      render();

      startPolling();
    } catch (error) {
      state.started = false;

      setError(
        error.message ||
          "Unable to load chat"
      );

      render();
    }
  }

  var MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
  var ALLOWED_EXT = ["pdf", "jpg", "jpeg", "png", "webp", "txt"];

  function formatSize(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    return Math.max(1, Math.round(bytes / 1024)) + " KB";
  }

  function renderFilePreview(statusText, isError) {
    var file = state.pendingFile;
    filePreview.innerHTML = "";
    filePreview.className = "file-preview";

    if (!file) return;

    filePreview.className = "file-preview show" + (isError ? " error" : "");

    var thumb = document.createElement("div");
    thumb.className = "file-thumb";
    if (String(file.type || "").indexOf("image/") === 0 && window.URL && URL.createObjectURL) {
      var img = document.createElement("img");
      img.alt = "";
      img.src = URL.createObjectURL(file);
      thumb.appendChild(img);
    } else {
      thumb.textContent = (file.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase();
    }

    var meta = document.createElement("div");
    meta.className = "file-meta";
    var nameEl = document.createElement("div");
    nameEl.className = "file-name";
    nameEl.textContent = file.name;
    var statusEl = document.createElement("div");
    statusEl.className = "file-status";
    statusEl.textContent = statusText || (formatSize(file.size) + " \u2022 Ready to send");
    meta.appendChild(nameEl);
    meta.appendChild(statusEl);

    var remove = document.createElement("button");
    remove.type = "button";
    remove.className = "file-remove";
    remove.setAttribute("aria-label", "Remove file");
    remove.innerHTML = "&times;";
    remove.disabled = state.sending;
    remove.onclick = clearPendingFile;

    filePreview.appendChild(thumb);
    filePreview.appendChild(meta);
    filePreview.appendChild(remove);
  }

  function clearPendingFile() {
    state.pendingFile = null;
    fileInput.value = "";
    renderFilePreview();
    setError("");
  }

  function onFileChosen() {
    var file = fileInput.files && fileInput.files[0];
    if (!file) return;

    var ext = (file.name.split(".").pop() || "").toLowerCase();

    if (ALLOWED_EXT.indexOf(ext) === -1) {
      fileInput.value = "";
      setError("Unsupported file. Please upload a PDF, JPG, PNG, WEBP or TXT file.");
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      fileInput.value = "";
      setError("File is too large. Maximum size is 5 MB.");
      return;
    }

    if (file.size === 0) {
      fileInput.value = "";
      setError("The selected file is empty.");
      return;
    }

    setError("");
    state.pendingFile = file;
    renderFilePreview();
    input.focus();
  }

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || "")); };
      reader.onerror = function () { reject(new Error("Unable to read the file")); };
      reader.readAsDataURL(file);
    });
  }

  async function sendDocument(note) {
    var file = state.pendingFile;
    if (!file || state.sending) return;

    setError("");
    state.sending = true;
    send.disabled = true;
    attachBtn.disabled = true;
    renderFilePreview("Uploading and reading your document...", false);

    var optimistic = {
      sender: "visitor",
      message: note || ("Uploaded document: " + file.name),
      metadata: { type: "document", name: file.name }
    };
    state.messages.push(optimistic);
    input.value = "";
    render();

    var typingRow = document.createElement("div");
    typingRow.className = "msg ai";
    typingRow.id = "aiTypingIndicator";
    var typingWrapper = document.createElement("div");
    typingWrapper.className = "ai-message-wrap";
    var typingLogo = document.createElement("div");
    typingLogo.className = "message-logo";
    typingLogo.innerHTML = iconHtml;
    var typingBubble = document.createElement("div");
    typingBubble.className = "typing-indicator";
    typingBubble.innerHTML = "<span></span><span></span><span></span>";
    typingWrapper.appendChild(typingLogo);
    typingWrapper.appendChild(typingBubble);
    typingRow.appendChild(typingWrapper);
    body.appendChild(typingRow);
    body.scrollTop = body.scrollHeight;

    try {
      var dataUrl = await readFileAsDataUrl(file);

      var response = await fetch(apiBase + "/api/ai-widget/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assistantId: assistantId,
          sessionId: sessionId,
          fileName: file.name,
          data: dataUrl,
          message: note || "",
          visitor: { pageUrl: window.location.href }
        })
      });

      var data = await response.json().catch(function () { return {}; });

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to upload the document");
      }

      state.messages = state.messages.filter(function (m) { return m !== optimistic; });
      if (data.visitorMessage) state.messages.push(data.visitorMessage);
      state.conversation = data.conversation || state.conversation;
      if (data.message) state.messages.push(data.message);

      state.pendingFile = null;
      fileInput.value = "";
      renderFilePreview();
    } catch (error) {
      state.messages = state.messages.filter(function (m) { return m !== optimistic; });
      renderFilePreview("Upload failed. Remove the file or try again.", true);
      setError(error.message || "Unable to upload the document");
    } finally {
      var activeTyping = body.querySelector("#aiTypingIndicator");
      if (activeTyping) activeTyping.remove();
      state.sending = false;
      send.disabled = false;
      attachBtn.disabled = false;
      if (state.pendingFile) renderFilePreview(
        filePreview.querySelector(".file-status") ? filePreview.querySelector(".file-status").textContent : "",
        filePreview.className.indexOf("error") > -1
      );
      input.focus();
      render();
    }
  }

  async function sendMessage() {
    var text =
      String(
        input.value || ""
      ).trim();

    if (state.pendingFile && !state.sending) {
      return sendDocument(text);
    }

    if (
      !text ||
      state.sending
    ) {
      return;
    }

    setError("");

    state.sending = true;

    var typingRow = document.createElement("div");
typingRow.className = "msg ai";
typingRow.id = "aiTypingIndicator";

var typingWrapper = document.createElement("div");
typingWrapper.className = "ai-message-wrap";

var typingLogo = document.createElement("div");
typingLogo.className = "message-logo";
typingLogo.innerHTML = iconHtml;

var typingBubble = document.createElement("div");
typingBubble.className = "typing-indicator";
typingBubble.innerHTML = "<span></span><span></span><span></span>";

typingWrapper.appendChild(typingLogo);
typingWrapper.appendChild(typingBubble);
typingRow.appendChild(typingWrapper);

    send.disabled = true;

    state.messages.push({
      sender: "visitor",
      message: text
    });

    input.value = "";

    render();

    body.appendChild(typingRow);
body.scrollTop = body.scrollHeight;

    try {
      var response =
        await fetch(
          apiBase +
            "/api/ai-widget/message",
          {
            method: "POST",
            headers: {
              "Content-Type":
                "application/json"
            },
           body: JSON.stringify({
            assistantId: assistantId,
            sessionId: sessionId,
            message: text,
            visitor: {
              pageUrl: window.location.href
            }
          })
          }
        );

      var data =
        await response.json();

      if (
        !response.ok ||
        !data.success
      ) {
        state.messages =
          state.messages.filter(
            function (
              message,
              index
            ) {
              return !(
                index ===
                  state.messages.length - 1 &&
                message.sender ===
                  "visitor" &&
                message.message ===
                  text
              );
            }
          );

        throw new Error(
          data.message ||
            "Unable to send message"
        );
      }

      state.conversation =
        data.conversation ||
        state.conversation;

      if (data.message) {
        var appointmentFormActionValid =
          data.action === "open_appointment_form" &&
          data.conversation &&
          data.conversation.appointmentFormOpen === true;

        if (
          data.action === "open_appointment_form" &&
          appointmentFormActionValid &&
          !data.message.metadata
        ) {
          data.message.metadata = {
            type: "appointment_form",
          };
        }

        if (
          data.action === "open_appointment_form" &&
          !appointmentFormActionValid &&
          data.message.metadata &&
          data.message.metadata.type === "appointment_form"
        ) {
          delete data.message.metadata.type;
        }

        if (
          data.action === "appointment_success" &&
          !data.message.metadata
        ) {
          data.message.metadata = {
            type: "appointment_success",
          };
        }

        state.messages.push(
          data.message
        );
      }

      render();
    } catch (error) {
      setError(
        error.message ||
          "Unable to send message"
      );
      
    } finally {
    var activeTyping = body.querySelector("#aiTypingIndicator");
    if (activeTyping) {
      activeTyping.remove();
    }

    state.sending = false;
    send.disabled = false;
    input.focus();
    render();
  }
    }

  function startPolling() {
    if (state.poll) {
      clearInterval(
        state.poll
      );
    }

    state.poll =
      setInterval(
        async function () {
          if (
            !state.open ||
            !state.started
          ) {
            return;
          }

          try {
            var response =
              await fetch(
                apiBase +
                  "/api/ai-widget/messages?assistantId=" +
                  encodeURIComponent(
                    assistantId
                  ) +
                  "&sessionId=" +
                  encodeURIComponent(
                    sessionId
                  ),
                {
                  method: "GET",
                  cache: "no-store"
                }
              );

            var data =
              await response.json();

            if (
              data.success &&
              Array.isArray(
                data.messages
              )
            ) {
              state.conversation =
                data.conversation ||
                state.conversation;

              var oldMessages =
                JSON.stringify(
                  state.messages
                );

              var newMessages =
                JSON.stringify(
                  data.messages
                );

              if (
                oldMessages !==
                newMessages
              ) {
                state.messages =
                  data.messages;

                render();
              }
            }
          } catch (error) {}
        },
        2000
      );
  }

  
 
  // iPhone Safari: handle visual viewport when keyboard opens
  var viewport = window.visualViewport;

  function syncMobileViewport() {
    if (!panel || !window.matchMedia("(max-width: 520px)").matches) {
      return;
    }

    if (!state.open) {
      return;
    }

    var visibleTop = viewport ? viewport.offsetTop : 0;
    var visibleHeight = viewport
      ? viewport.height
      : window.innerHeight;

    panel.style.position = "fixed";
    panel.style.top = Math.max(visibleTop + 6, 6) + "px";
    panel.style.bottom = "auto";
   panel.style.height = Math.max(visibleHeight - 12, 240) + "px";
    panel.style.maxHeight = "none";
    panel.style.boxSizing = "border-box";
    panel.style.visibility = "visible";
    panel.style.zIndex = "2147483000";
  }

  if (viewport) {
    viewport.addEventListener("resize", syncMobileViewport);
    viewport.addEventListener("scroll", syncMobileViewport);
  }

  window.addEventListener("resize", syncMobileViewport);

  input.addEventListener("focus", function () {
    requestAnimationFrame(syncMobileViewport);
    setTimeout(syncMobileViewport, 150);
    setTimeout(syncMobileViewport, 400);
    setTimeout(syncMobileViewport, 700);
  });

  input.addEventListener("blur", function () {
    setTimeout(syncMobileViewport, 150);
    setTimeout(syncMobileViewport, 400);
  });

launcher.onclick = async function () {
  state.open = true;
  hidePopupMessage();

if (popupTimer) {
  clearTimeout(popupTimer);
  popupTimer = null;
}

  launcher.classList.add("chat-open");
  panel.classList.add("open");

  syncMobileViewport();

  if (!state.started) {
    await start();
  } else {
    applyBranding();
    render();
  }

  setTimeout(syncMobileViewport, 100);
  setTimeout(syncMobileViewport, 350);
  setTimeout(syncMobileViewport, 700);

  // Keep keyboard opening behavior unchanged for now.
  setTimeout(function () {
    input.focus();
    syncMobileViewport();
  }, 100);
};

function openChatFromPopup() {
  hidePopupMessage();
  launcher.click();
}

popupMessageOpen.addEventListener("click", function () {
  openChatFromPopup();
});

popupMessageClose.addEventListener("click", function (event) {
  event.preventDefault();
  event.stopPropagation();
  dismissWelcomeTooltip();
});

close.onclick = function () {
  state.open = false;

  panel.classList.remove("open");
  launcher.classList.remove("chat-open");

  panel.style.position = "";
  panel.style.top = "";
  panel.style.bottom = "";
  panel.style.left = "";
  panel.style.right = "";
  panel.style.height = "";
  panel.style.maxHeight = "";
  panel.style.visibility = "";
  panel.style.zIndex = "";
};


  send.onclick =
    sendMessage;

  attachBtn.onclick = function () {
    if (!state.sending) fileInput.click();
  };
  fileInput.addEventListener("change", onFileChosen);

  input.addEventListener(
    "keydown",
    function (event) {
      if (
        event.key === "Enter" &&
        !event.shiftKey
      ) {
        event.preventDefault();

        sendMessage();
      }
    }
  );

  loadConfig();
})();
`;

  res.setHeader(
    "Content-Type",
    "application/javascript; charset=utf-8"
  );

  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, proxy-revalidate"
  );

  return res.send(script);
};

exports.getChatMessageParts = getChatMessageParts;
exports.renderChatMessage = renderChatMessage;