const BLOCKED_EMAIL_DOMAINS = ["checkform.email"];

const HONEYPOT_FIELD = "company_website";

const PLACEHOLDER_SERVICE = /^(--\s*)?select\s+(a\s+|an\s+|your\s+)?(service|treatment)s?(\s*--)?$/i;

function hasInvalidPhone(phone) {
  const raw = String(phone || "").trim();
  const digits = raw.replace(/\D/g, "");

  if (digits.length < 8 || digits.length > 15) return true;

  if (raw.startsWith("+1")) {
    return !/^1[2-9]\d{2}[2-9]\d{6}$/.test(digits);
  }

  return false;
}

function getSpamReason(body = {}) {
  if (String(body[HONEYPOT_FIELD] || "").trim()) return "honeypot";

  const domain = String(body.email || "").trim().toLowerCase().split("@")[1];
  if (domain && BLOCKED_EMAIL_DOMAINS.includes(domain)) {
    return "blocked_email_domain";
  }

  return "";
}

function cleanService(service) {
  const value = String(service || "").trim();
  return PLACEHOLDER_SERVICE.test(value) ? "" : value;
}

module.exports = { getSpamReason, hasInvalidPhone, cleanService };
