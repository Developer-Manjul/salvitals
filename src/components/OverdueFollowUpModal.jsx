import { useCallback, useEffect, useRef, useState } from "react";
import { buildApiUrl } from "../config/api";
import {
  FOLLOW_UPS_CHANGED_EVENT,
  FOLLOW_UP_OUTCOMES,
  SURGERY_DONE,
  outcomeCompletes,
  summarizePendingFollowUps,
} from "../utils/followUpLifecycle";
import { useFollowUpOutcome } from "./FollowUpActivity";
import "../styles/overdue-followup-modal.scss";

const DISMISS_KEY = "salevitals:overdue-popup-dismissed";
const TICK_MS = 15000;
const RELOAD_MS = 60000;

const getToken = () =>
  sessionStorage.getItem("vitalsToken") ||
  sessionStorage.getItem("token") ||
  sessionStorage.getItem("salevitals_token") ||
  localStorage.getItem("token") ||
  localStorage.getItem("vitalsToken") ||
  localStorage.getItem("salevitals_token") ||
  "";

// Closing is temporary: the list lives in sessionStorage (cleared when the tab
// closes) and is tied to the login token (so a new login starts fresh).
const sessionSignature = () => getToken().slice(-24);

const readDismissed = () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DISMISS_KEY) || "null");

    return saved?.session === sessionSignature() &&
      Array.isArray(saved.keys)
      ? saved.keys
      : [];
  } catch {
    return [];
  }
};

const saveDismissed = (keys) =>
  sessionStorage.setItem(
    DISMISS_KEY,
    JSON.stringify({ session: sessionSignature(), keys })
  );

// A rescheduled or next-attempt follow-up gets a new key, so it can show again.
const keyOf = (item) => `${item.leadId}:${item._id}:${item.date}`;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function overdueDuration(date, now) {
  const minutes = Math.max(
    1,
    Math.floor((now - new Date(date).getTime()) / 60000)
  );

  if (minutes < 60) return plural(minutes, "minute");

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest
    ? `${plural(hours, "hour")} ${plural(rest, "minute")}`
    : plural(hours, "hour");
}

const timeLabel = (date) =>
  `Today, ${new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(date))}`;

const initialsOf = (name) =>
  String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "?";

const Icon = ({ children, size = 20 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

const ClockIcon = (props) => (
  <Icon {...props}><circle cx="12" cy="12" r="9.5" /><path d="M12 7v5.5l3.5 2" /></Icon>
);

const OPTION_ICONS = {
  "No answer": (
    <span className="ofm-opt-icon ofm-green">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="#22c55e" />
        <path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  ),
  "Not interested": (
    <span className="ofm-opt-icon ofm-navy">
      <Icon><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M8 3v4M16 3v4M4 10h16" /></Icon>
    </span>
  ),
  [SURGERY_DONE]: (
    <span className="ofm-opt-icon ofm-navy">
      <Icon>
        <path d="M6 3v6a4 4 0 0 0 8 0V3" />
        <path d="M10 13v2a5 5 0 0 0 10 0v-1" />
        <circle cx="20" cy="12" r="2" />
      </Icon>
    </span>
  ),
};

function OverdueCard({ item, lead, now, onClose, onResolved }) {
  const token = getToken();
  const [menuOpen, setMenuOpen] = useState(false);
  const [auto, setAuto] = useState(false);
  const [needsDate, setNeedsDate] = useState(false);
  const menuRef = useRef(null);

  const form = useFollowUpOutcome({
    item,
    token,
    onSaved: async (updated) => {
      // null means the follow-up is out of date; either way it is resolved.
      if (updated !== undefined) onResolved();
    },
  });

  useEffect(() => {
    if (!auto || !form.outcome) return;

    setAuto(false);
    form.submit();
  }, [auto, form.outcome]);

  useEffect(() => {
    if (!menuOpen) return undefined;

    const onDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", onDown);

    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  const choose = (value) => {
    setMenuOpen(false);
    form.setOutcome(value);

    if (outcomeCompletes(item, value)) {
      setNeedsDate(false);
      setAuto(true);
    } else {
      setNeedsDate(true);
    }
  };

  const mobile = lead?.mobile || lead?.phone || item.phone || "";
  const phone = lead?.alternatePhone || lead?.landline || "";

  return (
    <div className="ofm-modal" role="dialog" aria-modal="true" aria-labelledby="ofm-title">
      <div className="ofm-header">
        <ClockIcon size={26} />
        <h2 id="ofm-title">{overdueDuration(item.date, now)} late for the Follow-up</h2>
        <button type="button" className="ofm-x" onClick={onClose} aria-label="Close" disabled={form.saving}>
          <Icon size={22}><path d="M5 5l14 14M19 5L5 19" /></Icon>
        </button>
      </div>

      <div className="ofm-body">
        <div className="ofm-avatar">{initialsOf(item.leadName)}</div>

        <div className="ofm-info">
          <h3>{item.leadName}</h3>

          <dl>
            <dt>Lead Owner</dt>
            <dd>{item.owner || "—"}</dd>

            <dt>Email</dt>
            <dd>{lead?.email ? <a href={`mailto:${lead.email}`}>{lead.email}</a> : "—"}</dd>

            <dt>Phone</dt>
            <dd>{phone || "—"}</dd>

            <dt>Mobile</dt>
            <dd>
              {mobile ? (
                <>
                  {mobile}
                  <a className="ofm-call" href={`tel:${mobile}`} aria-label="Call">
                    <Icon size={16}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></Icon>
                  </a>
                </>
              ) : "—"}
            </dd>

            <dt>Lead Status</dt>
            <dd>{lead?.stage ? <span className="ofm-pill">{lead.stage}</span> : "—"}</dd>

            <dt>Follow-up Time</dt>
            <dd className="ofm-icon-row">
              <Icon size={18}><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M8 3v4M16 3v4M4 10h16" /></Icon>
              {timeLabel(item.date)}
            </dd>

            <dt>Overdue By</dt>
            <dd className="ofm-late ofm-icon-row">
              <ClockIcon size={18} />
              {overdueDuration(item.date, now)}
            </dd>
          </dl>
        </div>
      </div>

      {needsDate && (
        <div className="ofm-next">
          <label htmlFor="ofm-next-date">Next follow-up for this “Not Answered”</label>
          <input
            id="ofm-next-date"
            type="datetime-local"
            value={form.nextDate}
            onChange={(event) => form.setNextDate(event.target.value)}
            disabled={form.saving}
          />
          <div className="ofm-next-actions">
            <button type="button" className="ofm-btn ofm-primary" onClick={form.submit} disabled={form.saving}>
              {form.saving ? "Saving..." : "Save"}
            </button>
            <button type="button" className="ofm-btn ofm-secondary" onClick={() => setNeedsDate(false)} disabled={form.saving}>
              Back
            </button>
          </div>
        </div>
      )}

      {form.error && <div className="ofm-error">{form.error}</div>}

      <div className="ofm-footer">
        <div className="ofm-menu-wrap" ref={menuRef}>
          <button
            type="button"
            className="ofm-btn ofm-primary"
            onClick={() => setMenuOpen((open) => !open)}
            disabled={form.saving}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            {form.saving ? "Saving..." : "Mark as Complete"}
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 4l4 4 4-4z" fill="currentColor" /></svg>
          </button>

          {menuOpen && (
            <ul className="ofm-menu" role="menu">
              {FOLLOW_UP_OUTCOMES.map((option) => (
                <li key={option.value} role="none">
                  <button type="button" role="menuitem" onClick={() => choose(option.value)}>
                    {OPTION_ICONS[option.value]}
                    {option.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button type="button" className="ofm-btn ofm-secondary" onClick={onClose} disabled={form.saving}>
          Close
        </button>
      </div>
    </div>
  );
}

// Global: mounted once in the authenticated layout, so it follows the user
// across Dashboard, Leads, Contacts, Settings and the rest.
export default function OverdueFollowUpModal() {
  const [leads, setLeads] = useState([]);
  const [now, setNow] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState(readDismissed);

  const loadLeads = useCallback(async () => {
    const token = getToken();

    if (!token || document.visibilityState === "hidden") return;

    try {
      const response = await fetch(buildApiUrl("/api/leads"), {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));

      if (response.ok && Array.isArray(data.leads)) setLeads(data.leads);
    } catch (error) {
      console.error("OVERDUE FOLLOW-UP LOAD ERROR:", error);
    }
  }, []);

  useEffect(() => {
    // Earlier versions kept this permanently; it no longer applies.
    localStorage.removeItem(DISMISS_KEY);

    loadLeads();

    const reload = window.setInterval(loadLeads, RELOAD_MS);
    const tick = window.setInterval(() => setNow(Date.now()), TICK_MS);

    window.addEventListener(FOLLOW_UPS_CHANGED_EVENT, loadLeads);
    document.addEventListener("visibilitychange", loadLeads);

    return () => {
      window.clearInterval(reload);
      window.clearInterval(tick);
      window.removeEventListener(FOLLOW_UPS_CHANGED_EVENT, loadLeads);
      document.removeEventListener("visibilitychange", loadLeads);
    };
  }, [loadLeads]);

  // Not shown over the payment page.
  if (window.location.pathname.toLowerCase().startsWith("/cart")) return null;

  const { due } = summarizePendingFollowUps(leads, new Date(now));
  const current = due.find(
    (item) => item.bucket === "overdue" && !dismissed.includes(keyOf(item))
  );

  if (!current) return null;

  const lead = leads.find((entry) => String(entry._id) === String(current.leadId));

  const close = () => {
    const next = [...dismissed, keyOf(current)].slice(-300);

    saveDismissed(next);
    setDismissed(next);
  };

  return (
    <div className="ofm-overlay">
      <OverdueCard
        key={keyOf(current)}
        item={current}
        lead={lead}
        now={now}
        onClose={close}
        onResolved={loadLeads}
      />
    </div>
  );
}
