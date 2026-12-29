import { useEffect, useRef, useState } from "react";
import "../styles/dashboard.scss";
import "../styles/dashboard-layout.scss";
import "../styles/followup-alert.scss";
import { buildApiUrl } from "../config/api";
import {
  FOLLOW_UPS_CHANGED_EVENT,
  summarizePendingFollowUps,
} from "../utils/followUpLifecycle";
import Settings from "./Settings";
import Leads from "./Leads";
import LeadDetails from "./LeadDetails";
import ContactDetails from "./ContactDetails";
import Contacts from "./Contacts";
import FollowUps from "./FollowUps";
import Calendar from "./Calendar";
import Invoice from "./Invoice";
import PharmacyInvoice from "./PharmacyInvoice";
import Pharmacy from "../components/Pharmacy";
import AIAssistant from "./AIAssistant";
import MetaIntegrationPanel from "./MetaIntegrationPanel";
import SubscriptionExpiredModal from "../components/SubscriptionExpiredModal";
import PlanRequiredGate from "../components/PlanRequiredGate";

import MetaInbox from "./MetaInbox";
import WhatsAppInbox from "./WhatsAppInbox";
const navGroups = [
  {
    label: "Acquire",
    items: [
      ["Leads", "users"],
      ["Follow-ups", "calendar"],
      ["Ai Chat", "chat"],
     ["Social Messages", "message"],
    ],
  },
  {
    label: "People",
    items: [
      ["Contacts", "contact"],
      ["Calendar", "calendar"],
      ["AI Assistant", "spark"],
    ],
  },
  {
    label: "Engage",
    items: [
      ["WhatsApp Messages", "whatsapp"],
      ["WhatsApp Lead Notifications", "whatsapp"],
    ],
  },
  
  {
    label: "Revenue",
    items: [
      ["Invoices", "invoice"],
      ["Pharmacy Inventory", "pharmacy"],
      ["Pharmacy Invoice", "invoice"],
    ],
  },

  {
    label: "Manage",
    items: [
      ["Integrations", "integration"],
      ["Settings", "settings"],
    ],
  },
];

const NAV_PERMISSIONS = {
  Leads: "leads.view",
  "Follow-ups": "followups.view",
  Chat: "ai.view",
  "Social Inbox": "inbox.view",
  "Social Messages": "inbox.view",
  Contacts: "contacts.view",
  Calendar: "calendar.view",
  "AI Assistant": "ai.view",
  WhatsApp: "whatsapp.view",
  "WhatsApp Messages": "whatsapp.view",
  "WhatsApp Lead Notifications": "whatsapp.view",
  Invoices: "invoices.view",
  "Pharmacy Inventory": null,
  "Pharmacy Invoice": null,
  Integrations: "integrations.view",
  Settings: null,
};

// Visible only when the business speciality is Healthcare.
const HEALTHCARE_ONLY_NAV = ["Pharmacy Inventory", "Pharmacy Invoice"];

function normalizeSource(source = "") {
  const value = String(source || "").trim().toLowerCase();
  if (!value) return "Other";
  if (value.includes("instagram") || value === "ig") return "Instagram";
  if (value.includes("facebook") || value === "fb" || value === "facbook") return "Facebook";
  if (value.includes("google") || value.includes("gads") || value.includes("google ads")) return "Google";
  if (value.includes("whatsapp") || value === "wa") return "WhatsApp";
  if (value.includes("website") || value.includes("web")) return "Website";
  if (value.includes("referral")) return "Referral";
  if (value.includes("walk") || value.includes("walk-in") || value.includes("walkin")) return "Walk-in";
  if (value.includes("manual")) return "Manual";
  if (value.includes("campaign")) return "Campaign";
  return String(source).trim() || "Other";
}

function sourceTone(source) {
  const map = {
    Google: "blue",
    Instagram: "pink",
    Website: "sky",
    WhatsApp: "green",
    Referral: "purple",
    Facebook: "indigo",
    "Walk-in": "teal",
    Campaign: "orange",
    Manual: "slate",
    Other: "slate",
  };
  return map[source] || "slate";
}

function normalizeStage(stage = "") {
  const value = String(stage || "").trim().toLowerCase();
  if (!value) return "New";
  const map = {
    new: "New",
    contacted: "Contacted",
    qualified: "Qualified",
    "consultation scheduled": "Consultation Scheduled",
    "consultation done": "Consultation Done",
    proposal: "Treatment Proposed",
    "treatment proposed": "Treatment Proposed",
    converted: "Won",
    won: "Won",
    lost: "Lost",
  };
  return map[value] || String(stage).trim();
}

function stageTone(stage) {
  const map = {
    New: "slate",
    Contacted: "sky",
    Qualified: "blue",
    "Consultation Scheduled": "purple",
    "Consultation Done": "indigo",
    "Treatment Proposed": "orange",
    Won: "green",
    Lost: "red",
  };
  return map[stage] || "slate";
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function getDays() {
  const days = [];
  for (let index = 6; index >= 0; index -= 1) {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - index);
    days.push(date);
  }
  return days;
}

function getLeadDate(lead) {
  const value = lead?.createdAt || lead?.created_at || lead?.date;
  const date = new Date(value || "");
  return Number.isFinite(date.getTime()) ? date : null;
}

function buildDashboardData(leads = []) {
  const safeLeads = Array.isArray(leads) ? leads : [];
  const normalized = safeLeads.map((lead) => ({
    ...lead,
    source: normalizeSource(lead?.source),
    stage: normalizeStage(lead?.stage),
  }));
  const total = normalized.length;
  const qualified = normalized.filter((lead) =>
    ["Qualified", "Consultation Scheduled", "Consultation Done", "Treatment Proposed", "Won"].includes(lead.stage)
  ).length;
  const won = normalized.filter((lead) => lead.stage === "Won").length;
  const conversion = total ? (won / total) * 100 : 0;
  const sourceCounts = normalized.reduce((acc, lead) => {
    const source = lead.source || "Other";
    acc[source] = (acc[source] || 0) + 1;
    return acc;
  }, {});
  const sources = Object.entries(sourceCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => [name, count, total ? (count / total) * 100 : 0, sourceTone(name)]);
  const stageOrder = [
    "New",
    "Contacted",
    "Qualified",
    "Consultation Scheduled",
    "Consultation Done",
    "Treatment Proposed",
    "Won",
    "Lost",
  ];
  const pipeline = stageOrder.map((stage) => [
    stage,
    normalized.filter((lead) => lead.stage === stage).length,
    stageTone(stage),
  ]);
  const days = getDays();
  const performance = days.map((day) => {
    const dayLeads = normalized.filter((lead) => {
      const date = getLeadDate(lead);
      return date && date.getFullYear() === day.getFullYear() && date.getMonth() === day.getMonth() && date.getDate() === day.getDate();
    });
    const dayQualified = dayLeads.filter((lead) =>
      ["Qualified", "Consultation Scheduled", "Consultation Done", "Treatment Proposed", "Won"].includes(lead.stage)
    ).length;
    return [
      new Intl.DateTimeFormat("en-IN", { weekday: "short" }).format(day),
      dayLeads.length,
      dayQualified,
    ];
  });
  const maxPerformance = Math.max(1, ...performance.map(([, captured]) => captured));
  return { total, qualified, won, conversion, sources, pipeline, performance, maxPerformance };
}

function getRelativeTime(value) {
  const timestamp = new Date(value).getTime();

  if (!Number.isFinite(timestamp)) {
    return "—";
  }

  const seconds = Math.max(
    0,
    Math.floor((Date.now() - timestamp) / 1000)
  );

  if (seconds < 60) {
    return "Just now";
  }

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) {
    return `${minutes} min ago`;
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return `${hours} hr ago`;
  }

  const days = Math.floor(hours / 24);

  if (days < 7) {
    return `${days} day${days === 1 ? "" : "s"} ago`;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(timestamp));
}

function Icon({ name, size = 18 }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };

  const paths = {
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),

    help: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9.7 9a2.4 2.4 0 1 1 4.4 1.3c-.8 1.1-2.1 1.4-2.1 3" />
        <path d="M12 17h.01" />
      </>
    ),

    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-9-3-9" />
        <path d="M10 21h4" />
      </>
    ),

    chevron: <path d="m6 9 6 6 6-6" />,

    plus: (
      <>
        <path d="M12 5v14" />
        <path d="M5 12h14" />
      </>
    ),

    arrow: (
      <>
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </>
    ),

    trend: (
      <>
        <path d="M3 17 9 11l4 4 8-9" />
        <path d="M15 6h6v6" />
      </>
    ),

    users: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.9" />
        <path d="M16 3.1a4 4 0 0 1 0 7.8" />
      </>
    ),

    check: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 2.7 2.7L16.5 9" />
      </>
    ),

    calendar: (
      <>
        <rect x="3" y="4" width="18" height="17" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </>
    ),

    message: (
      <>
        <path d="M20 16a3 3 0 0 1-3 3H8l-5 3V7a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3z" />
      </>
    ),

    pipeline: (
      <>
        <path d="M4 5h16M7 12h10M10 19h4" />
      </>
    ),

    contact: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <circle cx="12" cy="10" r="2.5" />
        <path d="M8 17c.8-2 2.1-3 4-3s3.2 1 4 3" />
      </>
    ),

    patient: (
      <>
        <path d="M5 20v-2a7 7 0 0 1 14 0v2" />
        <circle cx="12" cy="7" r="4" />
      </>
    ),

    whatsapp: (
      <>
        <path d="M20.5 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-4.6A8.5 8.5 0 1 1 20.5 11.5Z" />
        <path d="M8.5 8.3c.2-.5.5-.5.8-.5h.5c.2 0 .4.1.5.4l.8 1.8c.1.3.1.5-.1.7l-.6.7c.7 1.2 1.7 2.1 3 2.7l.6-.7c.2-.2.4-.3.7-.1l1.8.8c.3.1.4.3.4.6v.5c0 .3 0 .6-.5.8-1 .5-2.2.2-3.2-.3-1.3-.7-3.1-2.4-4-3.6-.7-1-1.1-2.2-.7-3.8Z" />
      </>
    ),

    campaign: (
      <>
        <path d="m4 11 15-6v14L4 13z" />
        <path d="M4 11v2M19 9l2-1v8l-2-1" />
        <path d="M8 14l1.5 5h3L11 15" />
      </>
    ),

    spark: (
      <>
        <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
        <path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />
      </>
    ),

    form: (
      <>
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="M8 8h8M8 12h8M8 16h5" />
      </>
    ),

    invoice: (
      <>
        <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
        <path d="M9 8h6M9 12h6" />
      </>
    ),

    pharmacy: (
      <>
        <path d="m10.5 20.5 10-10a4.95 4.95 0 0 0-7-7l-10 10a4.95 4.95 0 0 0 7 7Z" />
        <path d="m8.5 8.5 7 7" />
      </>
    ),

    payment: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M3 10h18M7 15h3" />
      </>
    ),

    report: (
      <>
        <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />
      </>
    ),

    team: (
      <>
        <circle cx="9" cy="7" r="3" />
        <circle cx="17" cy="8" r="2.5" />
        <path d="M3 20v-1a6 6 0 0 1 12 0v1M16 14a5 5 0 0 1 5 5v1" />
      </>
    ),

    integration: (
      <>
        <path d="M8 12h8M12 8v8" />
        <rect x="3" y="3" width="7" height="7" rx="2" />
        <rect x="14" y="3" width="7" height="7" rx="2" />
        <rect x="3" y="14" width="7" height="7" rx="2" />
        <rect x="14" y="14" width="7" height="7" rx="2" />
      </>
    ),

    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-2.6V20a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1A1.7 1.7 0 0 0 8 15a1.7 1.7 0 0 0-1.6-1H6v-2.6h.4A1.7 1.7 0 0 0 8 10a1.7 1.7 0 0 0-.3-1.9l-.1-.1 1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6v-.2h2.6V5a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2V14h-.2a1.7 1.7 0 0 0-1.6 1Z" />
      </>
    ),
  };

  return <svg {...common}>{paths[name] || paths.users}</svg>;
}

function Brand({ mobile = false }) {
  return (
    <div className={mobile ? "dash-mobile-brand" : "dash-brand"}>
      <img
        src="/logo.png"
        alt="Vitals Clinic Growth CRM"
        className="dash-brand-logo"
      />
    </div>
  );
}

function Avatar({
  initials,
  logo,
  alt = "Clinic logo",
  tone = "",
}) {
  if (logo) {
    return (
      <span className={`dash-avatar dash-avatar-logo ${tone}`}>
        <img
          src={logo}
          alt={alt}
        />
      </span>
    );
  }

  return (
    <span className={`dash-avatar ${tone}`}>
      {initials}
    </span>
  );
}

function getInitials(name = "") {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((word) => word.charAt(0))
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U"
  );
}

// The widget and dashboard card list only follow-ups that are due now.
function followUpTimeLabel(item) {
  const date = new Date(item.date);
  const time = new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).format(date);

  if (!item.carriedOver) return time;

  return `${new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short" }).format(date)}, ${time}`;
}

function followUpLateLabel(item) {
  if (item.bucket === "overdue") return "Overdue";
  return item.carriedOver ? "Carried over" : "";
}

// Changes when a follow-up is rescheduled, so it can show again after closing.
function followUpDismissKey(item) {
  return `${item._id}:${item.date}`;
}

function ActualDashboardContent({ user, dashboardLeads, dashboardData, todayFollowUps, onNavigate, onAddLead }) {
  const firstName = user?.name ? user.name.trim() : "there";
  const greeting = getGreeting();
  const data = dashboardData || buildDashboardData([]);
  const maxPipeline = Math.max(1, ...data.pipeline.map(([, count]) => count));
  const recentLeads = dashboardLeads.slice(0, 15);
  const visibleFollowUps = todayFollowUps.slice(0, 5);

  return (
    <>
      <div className="dash-page-head">
        <div>
          <p className="dash-breadcrumb">Overview</p>
          <h1>{greeting}, {firstName}.</h1>
        </div>
        <div className="dash-head-actions">

        </div>
      </div>

      <div className="dash-kpis">
        {[
          { label: "Leads captured", value: data.total, change: "Live", tone: "blue", icon: "users" },
          { label: "Qualified leads", value: data.qualified, change: "Live", tone: "purple", icon: "check" },
          { label: "Consultations", value: data.pipeline.find(([name]) => name === "Consultation Scheduled")?.[1] || 0, change: "Live", tone: "green", icon: "calendar" },
        ].map((kpi) => (
          <div className="dash-kpi" key={kpi.label}>
            <div className={`dash-kpi-icon ${kpi.tone}`}><Icon name={kpi.icon} size={17} /></div>
            <div className="dash-kpi-label">{kpi.label}</div>
            <div className="dash-kpi-value">{kpi.value}</div>
            <span className="dash-kpi-change">{kpi.change}</span>
            <span className="dash-kpi-period">current workspace</span>
          </div>
        ))}
      </div>

      <div className="dash-grid-two">
        <section className="dash-card performance-card">
          <div className="dash-card-head">
            <div>
              <h2>Lead performance</h2>
              <p>Captured vs qualified over the last 7 days</p>
            </div>
            <span className="dash-card-action">Last 7 days</span>
          </div>
          <div className="dash-chart">
            <div className="dash-y-labels"><span>{data.maxPerformance}</span><span>{Math.ceil(data.maxPerformance * .75)}</span><span>{Math.ceil(data.maxPerformance * .5)}</span><span>{Math.ceil(data.maxPerformance * .25)}</span><span>0</span></div>
            <div className="dash-chart-area">
              {[0, 1, 2, 3, 4].map((i) => <i className="dash-grid-line" style={{ top: `${i * 25}%` }} key={i} />)}
              <div className="dash-bars">
                {data.performance.map(([day, captured, qualified]) => (
                  <div className="dash-bar-day" key={day}>
                    <div className="dash-bar-stack">
                      <span style={{ height: `${(captured / data.maxPerformance) * 180}px` }} />
                      <span style={{ height: `${(qualified / data.maxPerformance) * 180}px` }} />
                    </div>
                    <small>{day}</small>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="dash-legend"><span><i className="blue" />Leads captured</span><span><i className="purple" />Qualified</span></div>
        </section>

        <section className="dash-card">
          <div className="dash-card-head">
            <div><h2>Lead sources</h2><p>Where your enquiries are coming from</p></div>
            <button className="dash-card-action" type="button" onClick={() => onNavigate("Leads")}>View leads <Icon name="arrow" size={14} /></button>
          </div>
          <div className="dash-source-list">
            {data.sources.length === 0 ? <p className="dash-notification-empty">No leads yet</p> : data.sources.map(([name, count, pct, tone]) => (
              <div className="dash-source-row" key={name}><span className={`dash-source-dot ${tone}`} /><span className="dash-source-name">{name}</span><strong>{count}</strong><small>{pct.toFixed(1)}%</small></div>
            ))}
          </div>
        </section>
      </div>

      <div className="dash-grid-two lower">
        <section className="dash-card">
          <div className="dash-card-head">
            <div><h2>Recent leads</h2><p>Latest enquiries that need attention</p></div>
            <button className="dash-card-action" type="button" onClick={() => onNavigate("Leads")}>View all <Icon name="arrow" size={14} /></button>
          </div>
          <div className="dash-table-wrap">
            <table className="dash-table"><thead><tr><th>Lead</th><th>Interest</th><th>Source</th><th>Status</th><th>Owner</th><th>Added</th></tr></thead>
              <tbody>
                {recentLeads.length === 0 ? <tr><td colSpan="6">No leads found</td></tr> : recentLeads.map((lead) => <tr key={lead._id}>
                  <td><div className="dash-lead"><Avatar initials={getInitials(lead.name)} /><span><strong>{lead.name || "Unnamed lead"}</strong><small>{getRelativeTime(lead.createdAt)}</small></span></div></td>
                  <td>{lead.service || "—"}</td><td>{normalizeSource(lead.source)}</td>
                  <td><span className={`dash-status ${(normalizeStage(lead.stage) || "New").toLowerCase().replaceAll(" ", "-")}`}>{normalizeStage(lead.stage)}</span></td>
                  <td>{lead.owner || lead.preferredDoctor || "Unassigned"}</td><td className="muted">{getRelativeTime(lead.createdAt)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </section>

        <section className="dash-card">
          <div className="dash-card-head"><div><h2>Today’s follow-ups</h2><p>Keep your pipeline moving</p></div><button className="dash-card-action" type="button" onClick={() => onNavigate("Calendar")}>Calendar <Icon name="arrow" size={14} /></button></div>
          <div className="dash-follow-list">
            {visibleFollowUps.length === 0 ? <p className="dash-notification-empty">No pending follow-ups today</p> : visibleFollowUps.map((item) => <div className={`dash-follow ${followUpLateLabel(item) ? "overdue" : ""}`} key={String(item._id)}>
              <span className={`dash-priority ${String(item.priority || "medium").toLowerCase()}`} /><Avatar initials={getInitials(item.leadName)} /><div className="grow"><strong>{item.leadName}</strong><span>{item.purpose}</span><small>{followUpLateLabel(item) ? `${followUpLateLabel(item)} · ` : ""}{followUpTimeLabel(item)}</small></div><button type="button" className="dash-more" onClick={() => onNavigate("Follow-ups")}>•••</button>
            </div>)}
          </div>
          <button className="dash-full-btn" type="button" onClick={() => onNavigate("Follow-ups")}>View all follow-ups <Icon name="arrow" size={15} /></button>
        </section>
      </div>
    </>
  );
}

function TodayFollowUpPopup({ items, minimized, onOpen, onMinimize, onClose, onRestore }) {
  const controls = (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span className="today-followup-count">{items.length}</span>
      {minimized ? (
        <button type="button" aria-label="Restore follow-ups" onClick={onRestore} style={{ width: 30, height: 30, border: 0, borderRadius: 8, background: "rgba(255,255,255,.18)", color: "#fff", fontSize: 18, lineHeight: 1, cursor: "pointer" }}>+</button>
      ) : (
        <button type="button" aria-label="Minimize follow-ups" onClick={onMinimize} style={{ width: 30, height: 30, border: 0, borderRadius: 8, background: "rgba(255,255,255,.18)", color: "#fff", fontSize: 19, lineHeight: 1, cursor: "pointer" }}>−</button>
      )}
      <button type="button" aria-label="Close follow-ups" onClick={onClose} style={{ width: 30, height: 30, border: 0, borderRadius: 8, background: "rgba(255,255,255,.18)", color: "#fff", fontSize: 21, lineHeight: 1, cursor: "pointer" }}>×</button>
    </div>
  )

  return (
    <section className="today-followup-popup" aria-live="polite" style={minimized ? { width: 360, maxWidth: "calc(100vw - 24px)", overflow: "hidden" } : undefined}>
      <div className="today-followup-popup-head">
        <div className="today-followup-popup-title">
          <span className="today-followup-pulse" />
          <div>
            <strong>Today’s Follow-ups</strong>
            <small>{items.length} pending today</small>
          </div>
        </div>
        {controls}
      </div>

      {!minimized && (
        <>
          <div className="today-followup-popup-list">
            {items.map((item) => (
              <button type="button" className={`today-followup-popup-item ${followUpLateLabel(item) ? "overdue" : ""}`} key={String(item._id)} onClick={() => onOpen(item)}>
                <span className="today-followup-time">
                  {followUpTimeLabel(item)}
                </span>
                <span className="today-followup-item-body">
                  <strong>{item.leadName}</strong>
                  {followUpLateLabel(item) && <span className="today-followup-late">{followUpLateLabel(item)}</span>}
                  <small>{item.purpose}</small>
                  {item.service && <em>{item.service}</em>}
                </span>
                <Icon name="arrow" size={15} />
              </button>
            ))}
          </div>
          <div className="today-followup-popup-footer">
            <span>Click a follow-up to open it.</span>
            <span className="today-followup-live">LIVE</span>
          </div>
        </>
      )}
    </section>
  );
}

const DASHBOARD_HISTORY_KEY = "saleVitalsDashboard";

function makeDashboardHistoryState({
  active = "Dashboard",
  selectedLeadId = null,
  selectedContactId = null,
} = {}) {
  return {
    saleVitalsDashboard: DASHBOARD_HISTORY_KEY,
    active,
    selectedLeadId,
    selectedContactId,
  };
}

export default function Dashboard() {
  const contactPathMatch =
    window.location.pathname.match(/^\/contacts\/([^/]+)$/);

  const [active, setActive] =
    useState(contactPathMatch ? "ContactDetails" : "Dashboard");

  const [selectedContactId, setSelectedContactId] =
    useState(contactPathMatch ? contactPathMatch[1] : null);

  const [settingsTab, setSettingsTab] =
    useState("Business Profile");

  const [mobileOpen, setMobileOpen] =
    useState(false);

  const [profileOpen, setProfileOpen] =
    useState(false);

  const [user, setUser] =
    useState(null);

  const [showPlans, setShowPlans] =
    useState(true);

  const [selectedLeadId, setSelectedLeadId] =
    useState(null);

  const [notifications, setNotifications] =
    useState([]);

  const [unreadNotificationCount, setUnreadNotificationCount] =
    useState(0);

  const [notificationsOpen, setNotificationsOpen] =
    useState(false);

  const notificationRef = useRef(null);

  const [dashboardLeads, setDashboardLeads] =
    useState([]);

  const [allLeads, setAllLeads] =
    useState([]);

  const [searchTerm, setSearchTerm] =
    useState("");

  const [searchOpen, setSearchOpen] =
    useState(false);

  const [dashboardData, setDashboardData] =
    useState(buildDashboardData([]));

  const [pendingFollowUpCount, setPendingFollowUpCount] =
    useState(0);

  const [todayFollowUps, setTodayFollowUps] =
    useState([]);

  const [dismissedTodayFollowUps, setDismissedTodayFollowUps] =
    useState(() => new Set());

  const [todayFollowUpsMinimized, setTodayFollowUpsMinimized] =
    useState(false);

  const [focusFollowUpId, setFocusFollowUpId] =
    useState("");

  const [leadCount, setLeadCount] =
    useState(0);

  const [contactCount, setContactCount] =
    useState(0);

  const [aiUnreadCount, setAiUnreadCount] =
    useState(0);

  const [billing, setBilling] =
    useState(null);

  const [billingLoading, setBillingLoading] =
    useState(true);

  // Set only when the server reports a genuinely expired subscription.
  const [expiredSubscription, setExpiredSubscription] =
    useState(null);

  // True for accounts that never bought a plan: they only see plan selection.
  const [needsPlan, setNeedsPlan] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const checkSubscription = async () => {
      const token =
        sessionStorage.getItem("vitalsToken") ||
        sessionStorage.getItem("token") ||
        sessionStorage.getItem("salevitals_token") ||
        localStorage.getItem("token") ||
        localStorage.getItem("vitalsToken") ||
        localStorage.getItem("salevitals_token") ||
        "";

      if (!token) return;

      try {
        const response = await fetch(
          buildApiUrl("/api/billing/subscription-status"),
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          }
        );

        const data = await response.json();

        if (cancelled || !response.ok || !data.success) return;

        setExpiredSubscription(
          data.expired ? data.subscription || {} : null
        );
        setNeedsPlan(Boolean(data.noPlan));
      } catch (error) {
        console.error("SUBSCRIPTION STATUS ERROR:", error);
      }
    };

    checkSubscription();

    const onVisible = () => {
      if (document.visibilityState === "visible") checkSubscription();
    };

    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // The workspace owner's speciality, as returned by the profile API.
  const [workspaceSpeciality, setWorkspaceSpeciality] =
    useState(null);

  useEffect(() => {
    // This is an SPA: let Leads.jsx restore the selected row after React renders,
    // rather than allowing the browser's native scroll restoration to jump first.
    const previousScrollRestoration = window.history.scrollRestoration;
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }

    const currentState = window.history.state;

    if (!currentState?.saleVitalsDashboard) {
      window.history.replaceState(
        makeDashboardHistoryState({
          active,
          selectedLeadId,
          selectedContactId,
        }),
        "",
        window.location.pathname + window.location.search
      );
    }

    const handleDashboardPopState = (event) => {
      const state = event.state;

      if (!state?.saleVitalsDashboard) {
  setActive("Leads");
  setSelectedLeadId(null);
  setSelectedContactId(null);
  return;
}

      setActive(state.active || "Dashboard");
      setSelectedLeadId(state.selectedLeadId || null);
      setSelectedContactId(state.selectedContactId || null);

      setMobileOpen(false);
      setProfileOpen(false);
      setSearchOpen(false);
      setSearchTerm("");
    };

    window.addEventListener("popstate", handleDashboardPopState);

    return () => {
      window.removeEventListener("popstate", handleDashboardPopState);
      if ("scrollRestoration" in window.history && previousScrollRestoration) {
        window.history.scrollRestoration = previousScrollRestoration;
      }
    };
  }, []);

  useEffect(() => {
    const dashboardParams =
      new URLSearchParams(window.location.search);

    const sessionToken = ["token", "vitalsToken", "salevitals_token"]
      .map((key) => sessionStorage.getItem(key))
      .find(Boolean);
    const storedToken = sessionToken || ["token", "vitalsToken", "salevitals_token"]
      .map((key) => localStorage.getItem(key))
      .find(Boolean);

    if (!sessionToken && storedToken) {
      ["token", "vitalsToken", "salevitals_token"].forEach((key) =>
        sessionStorage.setItem(key, storedToken)
      );
    }

    const sessionUser = ["user", "vitalsUser", "salevitals_user"]
      .map((key) => sessionStorage.getItem(key))
      .find(Boolean);
    const savedUser = sessionUser || ["user", "vitalsUser", "salevitals_user"]
      .map((key) => localStorage.getItem(key))
      .find(Boolean);

    if (!sessionUser && savedUser) {
      ["user", "vitalsUser", "salevitals_user"].forEach((key) =>
        sessionStorage.setItem(key, savedUser)
      );
    }

  if (
    dashboardParams.get("metaSelectPage") === "true" ||
    dashboardParams.get("metaError")
) {
    setActive("Integrations");
}
    if (savedUser) {
      try {
        const parsedUser =
          JSON.parse(savedUser);

        setUser(parsedUser);
      } catch (error) {
        console.error(
          "User data error:",
          error
        );
      }
    }

    loadBilling();

  }, []);

  const getAuthToken = () =>
    sessionStorage.getItem("vitalsToken") ||
    sessionStorage.getItem("token") ||
    sessionStorage.getItem("salevitals_token") ||
    localStorage.getItem("token") ||
    localStorage.getItem("vitalsToken") ||
    localStorage.getItem("salevitals_token") ||
    "";

  const loadBilling = async () => {
    const token = getAuthToken();

    if (!token) {
      setBillingLoading(false);
      return;
    }

    try {
      const response = await fetch(
        buildApiUrl("/api/billing/current"),
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
        }
      );

      const data = await response.json();

      if (response.ok && data.success) {
        setBilling(data);

        const subscription = data.subscription || {};
        const hasActivePlan =
          subscription.status === "active" &&
          subscription.planId;

        setShowPlans(!hasActivePlan);
      }
    } catch (error) {
      console.error("LOAD BILLING ERROR:", error);
    } finally {
      setBillingLoading(false);
    }
  };

  const loadWorkspaceSpeciality = async () => {
    const token = getAuthToken();

    if (!token) {
      return;
    }

    try {
      const response = await fetch(
        buildApiUrl("/api/auth/profile"),
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
        }
      );

      const data = await response.json();

      if (response.ok && data.success) {
        setWorkspaceSpeciality(data.workspace?.speciality ?? null);
      }
    } catch (error) {
      console.error("LOAD WORKSPACE SPECIALITY ERROR:", error);
    }
  };

  useEffect(() => {
    loadWorkspaceSpeciality();

    window.addEventListener(
      "salevitals:profile-updated",
      loadWorkspaceSpeciality
    );

    return () => {
      window.removeEventListener(
        "salevitals:profile-updated",
        loadWorkspaceSpeciality
      );
    };
  }, []);

  const getLeadReadStorageKey = () => {
    let currentUser = null;

    try {
      currentUser = JSON.parse(
        sessionStorage.getItem("user") ||
        sessionStorage.getItem("vitalsUser") ||
        localStorage.getItem("user") ||
        "null"
      );
    } catch {
      currentUser = null;
    }

    const userId =
      currentUser?._id ||
      currentUser?.id ||
      currentUser?.email ||
      "current";

    return `saleVitalsReadLeadIds_v5_${String(userId).trim()}`;
  };

  const markLeadAsRead = (leadId) => {
    const id = String(leadId || "").trim();

    if (!id) {
      return;
    }

    const storageKey = getLeadReadStorageKey();

    let readLeadIds = [];

    try {
      readLeadIds = JSON.parse(
        localStorage.getItem(storageKey) || "[]"
      );
    } catch {
      readLeadIds = [];
    }

    if (!Array.isArray(readLeadIds)) {
      readLeadIds = [];
    }

    const alreadyRead = readLeadIds.some(
      (readId) => String(readId) === id
    );

    if (alreadyRead) {
      return;
    }

    const updatedReadIds = [
      ...readLeadIds,
      id,
    ];

    localStorage.setItem(
      storageKey,
      JSON.stringify(updatedReadIds)
    );

    setLeadCount((count) =>
      Math.max(0, count - 1)
    );
  };

  const processDashboardLeads = (rawLeads) => {
    const leads = Array.isArray(rawLeads) ? rawLeads : [];
    const normalized = leads.map((lead) => ({
      ...lead,
      source: normalizeSource(lead?.source),
      stage: normalizeStage(lead?.stage),
    }));

    setAllLeads(normalized);

    const sorted = [...normalized].sort((a, b) => {
      const aTime = getLeadDate(a)?.getTime() || 0;
      const bTime = getLeadDate(b)?.getTime() || 0;
      return bTime - aTime;
    });

    setDashboardLeads(sorted.slice(0, 5));
    setDashboardData(buildDashboardData(normalized));

    const storageKey = getLeadReadStorageKey();
    let readLeadIds = [];

    try {
      readLeadIds = JSON.parse(localStorage.getItem(storageKey) || "[]");
    } catch {
      readLeadIds = [];
    }

    if (!Array.isArray(readLeadIds)) readLeadIds = [];

    const currentLeadIdSet = new Set(
      leads.map((lead) => String(lead?._id || "")).filter(Boolean)
    );

    readLeadIds = readLeadIds.filter((id) => currentLeadIdSet.has(String(id)));
    localStorage.setItem(storageKey, JSON.stringify(readLeadIds));

    const readLeadIdSet = new Set(readLeadIds.map((id) => String(id)));

    const unreadNewLeadCount = leads.filter((lead) => {
      const id = String(lead?._id || "");
      const stage = String(lead?.stage || "New").trim().toLowerCase();
      return id && stage === "new" && !readLeadIdSet.has(id);
    }).length;

    setLeadCount(unreadNewLeadCount);
  };

  const loadInitialData = async () => {
    const token = getAuthToken();
    if (!token) return;

    const authHeaders = {
      Authorization: `Bearer ${token}`,
    };

    try {
      const [
        leadsResponse,
        contactsResponse,
        aiResponse,
        notificationsResponse,
        notificationCountResponse,
      ] = await Promise.all([
        fetch(buildApiUrl("/api/leads"), {
          headers: authHeaders,
          cache: "no-store",
        }),
        fetch(buildApiUrl("/api/contacts"), {
          headers: authHeaders,
          cache: "no-store",
        }),
        fetch(buildApiUrl("/api/ai-conversations/unread-count"), {
          headers: authHeaders,
          cache: "no-store",
        }),
        fetch(buildApiUrl("/api/notifications?limit=20"), {
          headers: authHeaders,
          cache: "no-store",
        }),
        fetch(buildApiUrl("/api/notifications/unread-count"), {
          headers: authHeaders,
          cache: "no-store",
        }),
      ]);

      const [
        leadsData,
        contactsData,
        aiData,
        notificationsData,
        notificationCountData,
      ] = await Promise.all([
        leadsResponse.json().catch(() => ({})),
        contactsResponse.json().catch(() => ({})),
        aiResponse.json().catch(() => ({})),
        notificationsResponse.json().catch(() => ({})),
        notificationCountResponse.json().catch(() => ({})),
      ]);

      if (leadsResponse.ok) {
        processDashboardLeads(Array.isArray(leadsData.leads) ? leadsData.leads : []);
      }

      if (contactsResponse.ok) {
        setContactCount(
          Number(
            contactsData?.total ??
            contactsData?.count ??
            contactsData?.usage?.used ??
            0
          )
        );
      }

      if (aiResponse.ok) {
        setAiUnreadCount(Number(aiData?.count || 0));
      }

      if (notificationsResponse.ok) {
        setNotifications(Array.isArray(notificationsData.notifications) ? notificationsData.notifications : []);
      }

      if (notificationCountResponse.ok) {
        setUnreadNotificationCount(Number(notificationCountData?.count) || 0);
      }
    } catch (error) {
      console.error("LOAD DASHBOARD DATA ERROR:", error);
    }
  };

  useEffect(() => {
    loadInitialData();
  }, []);

  // Recomputed on a timer so items turn overdue, and roll into a new day,
  // without reloading. State only changes when the result does.
  useEffect(() => {
    const refresh = () => {
      const { due, pendingCount } = summarizePendingFollowUps(allLeads);

      setTodayFollowUps((previous) =>
        JSON.stringify(previous) === JSON.stringify(due) ? previous : due
      );
      setPendingFollowUpCount(pendingCount);
    };

    refresh();

    const timer = window.setInterval(refresh, 30000);

    return () => window.clearInterval(timer);
  }, [allLeads]);

  // Reload after a follow-up changes, and when the tab becomes visible again.
  useEffect(() => {
    const reloadLeads = async () => {
      const token = getAuthToken();
      if (!token || document.visibilityState === "hidden") return;

      try {
        const response = await fetch(buildApiUrl("/api/leads"), {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));

        if (response.ok) {
          processDashboardLeads(data.leads);
        }
      } catch (error) {
        console.error("RELOAD FOLLOW-UPS ERROR:", error);
      }
    };

    window.addEventListener(FOLLOW_UPS_CHANGED_EVENT, reloadLeads);
    document.addEventListener("visibilitychange", reloadLeads);

    return () => {
      window.removeEventListener(FOLLOW_UPS_CHANGED_EVENT, reloadLeads);
      document.removeEventListener("visibilitychange", reloadLeads);
    };
  }, []);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target)) {
        setNotificationsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const markNotificationAsRead = async (
    notificationId
  ) => {
    const token = getAuthToken();

    if (!token) {
      return;
    }

    try {
      await fetch(
        buildApiUrl(
          `/api/notifications/${notificationId}/read`
        ),
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
    } catch (error) {
      console.error(
        "MARK NOTIFICATION READ ERROR:",
        error
      );
    }
  };

  const handleNotificationClick = async (
    notification
  ) => {
    if (!notification.isRead) {
      await markNotificationAsRead(
        notification._id
      );

      setNotifications(
        (previous) =>
          previous.map((item) =>
            item._id === notification._id
              ? {
                ...item,
                isRead: true,
              }
              : item
          )
      );

      setUnreadNotificationCount(
        (count) => Math.max(0, count - 1)
      );
    }

    setNotificationsOpen(false);

    if (notification.leadId) {
      markLeadAsRead(notification.leadId);

      window.history.pushState(
        makeDashboardHistoryState({
          active: "LeadDetails",
          selectedLeadId: notification.leadId,
          selectedContactId: null,
        }),
        "",
        "/dashboard"
      );

      setSelectedLeadId(
        notification.leadId
      );

      setSelectedContactId(null);
      setActive("LeadDetails");
    }
  };

  const markAllNotificationsAsRead =
    async () => {
      const token = getAuthToken();

      if (!token) {
        return;
      }

      try {
        const response = await fetch(
          buildApiUrl(
            "/api/notifications/read-all"
          ),
          {
            method: "PATCH",
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (response.ok) {
          setNotifications(
            (previous) =>
              previous.map((item) => ({
                ...item,
                isRead: true,
              }))
          );

          setUnreadNotificationCount(0);
        }
      } catch (error) {
        console.error(
          "MARK ALL NOTIFICATIONS READ ERROR:",
          error
        );
      }
    };

  const userPermissions = Array.isArray(user?.permissions)
    ? user.permissions
    : [];

  const isOwnerUser =
    user?.isOwner === true ||
    userPermissions.includes("*");

  const hasPermission = (permission) =>
    isOwnerUser ||
    !permission ||
    userPermissions.includes(permission);

  // Until the profile loads, only an owner's saved speciality can be trusted:
  // a team member's own record does not hold the business speciality.
  const isHealthcareBusiness =
    String(
      workspaceSpeciality ??
      (user?.workspaceOwner ? "" : user?.speciality) ??
      ""
    )
      .trim()
      .toLowerCase() === "healthcare";

  const canAccessNav = (name) =>
    (!HEALTHCARE_ONLY_NAV.includes(name) || isHealthcareBusiness) &&
    hasPermission(NAV_PERMISSIONS[name]);

  const visibleNavGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(([name]) => canAccessNav(name)),
    }))
    .filter((group) => group.items.length > 0);

  const selectNav = (name) => {
    if (!canAccessNav(name)) {
      return;
    }

    const nextState = makeDashboardHistoryState({
      active: name,
      selectedLeadId: null,
      selectedContactId: null,
    });

    const currentState = window.history.state;
    const alreadyHere =
      currentState?.saleVitalsDashboard === DASHBOARD_HISTORY_KEY &&
      currentState?.active === name &&
      !currentState?.selectedLeadId &&
      !currentState?.selectedContactId;

    if (!alreadyHere) {
      window.history.pushState(nextState, "", "/dashboard");
    }

    setSelectedLeadId(null);
    setSelectedContactId(null);
    setActive(name);

    if (name === "Settings") {
      setSettingsTab("Business Profile");
    }

    setMobileOpen(false);
    setProfileOpen(false);
    setSearchOpen(false);
    setSearchTerm("");
  };

  const searchResults = searchTerm.trim()
    ? allLeads
      .filter((lead) => {
        const query = searchTerm.trim().toLowerCase();
        const haystack = [
          lead?.name,
          lead?.phone,
          lead?.email,
          lead?.service,
          lead?.owner,
          lead?.preferredDoctor,
          normalizeSource(lead?.source),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(query);
      })
      .slice(0, 8)
    : [];

  const openSearchLead = (lead) => {
    if (!lead?._id) return;

    markLeadAsRead(lead._id);

    window.history.pushState(
      makeDashboardHistoryState({
        active: "LeadDetails",
        selectedLeadId: lead._id,
        selectedContactId: null,
      }),
      "",
      "/dashboard"
    );

    setSelectedLeadId(lead._id);
    setSelectedContactId(null);
    setActive("LeadDetails");
    setSearchTerm("");
    setSearchOpen(false);
    setMobileOpen(false);
  };

  const openTodayFollowUp = (item) => {
    // Move the widget out of the way; the item stays until it is completed.
    setTodayFollowUpsMinimized(true);

    const currentState = window.history.state;
    const alreadyOnFollowUps =
      currentState?.saleVitalsDashboard === DASHBOARD_HISTORY_KEY &&
      currentState?.active === "Follow-ups";

    if (!alreadyOnFollowUps) {
      window.history.pushState(
        makeDashboardHistoryState({
          active: "Follow-ups",
          selectedLeadId: null,
          selectedContactId: null,
        }),
        "",
        "/dashboard"
      );
    }

    setFocusFollowUpId(String(item._id));
    setActive("Follow-ups");
    setMobileOpen(false);
    setProfileOpen(false);
  };

  const visibleTodayFollowUps = todayFollowUps.filter(
    (item) =>
      !dismissedTodayFollowUps.has(followUpDismissKey(item))
  );

  const closeTodayFollowUps = () => {
    setDismissedTodayFollowUps((previous) => {
      const next = new Set(previous);
      todayFollowUps.forEach((item) => {
        next.add(followUpDismissKey(item));
      });
      return next;
    });
  };

  useEffect(() => {
    if (
      active === "Dashboard" ||
      active === "LeadDetails" ||
      active === "ContactDetails"
    ) {
      return;
    }

    if (!canAccessNav(active)) {
      setActive("Dashboard");
    }
  }, [active, user?.permissions, user?.isOwner, isHealthcareBusiness]);

  function ComingSoonPage({ type = "WhatsApp Messages" }) {
    const isWhatsApp = type === "WhatsApp Messages";
    const title = isWhatsApp ? "WhatsApp Messages" : "Social Messages";
    const accent = isWhatsApp ? "#0ca678" : "#6658e8";
    const accentSoft = isWhatsApp ? "#e8fbf4" : "#f1efff";
    const description = isWhatsApp
      ? "Your WhatsApp conversations, all in one place. We’re building a smarter way to manage customer messages directly from your SaleVitals workspace."
      : "Manage your Facebook and Instagram conversations from one unified inbox. Social messaging is coming soon to SaleVitals.";
    const features = isWhatsApp
      ? [
          ["All WhatsApp Chats", "message"],
          ["Conversation History", "calendar"],
          ["Customer Management", "users"],
          ["CRM Integration", "report"],
        ]
      : [
          ["Unified Inbox", "message"],
          ["Customer Conversations", "users"],
          ["Faster Responses", "spark"],
          ["Organized & Centralized", "integration"],
        ];

    return (
      <section className="sv-coming-page">
        <style>{`
          .sv-coming-page { width:100%; padding:18px 0 42px; }
          .sv-coming-card { position:relative; display:grid; grid-template-columns:minmax(0,1.05fr) minmax(360px,.95fr); align-items:center; gap:24px; min-height:430px; padding:42px 46px; overflow:hidden; border:1px solid ${isWhatsApp ? "#d7f0e7" : "#e5e0ff"}; border-radius:26px; background:linear-gradient(115deg, #fff 0%, ${isWhatsApp ? "#f7fffb" : "#fcfbff"} 100%); box-shadow:0 12px 34px rgba(25,45,75,.055); }
          .sv-coming-card:before { content:""; position:absolute; width:390px; height:390px; right:2%; top:50%; transform:translateY(-50%); border-radius:50%; background:radial-gradient(circle, ${isWhatsApp ? "rgba(16,185,129,.15)" : "rgba(124,92,255,.15)"} 0%, transparent 70%); pointer-events:none; }
          .sv-coming-copy,.sv-coming-preview { position:relative; z-index:1; }
          .sv-coming-brandrow { display:flex; align-items:center; flex-wrap:wrap; gap:13px; margin-bottom:22px; }
          .sv-coming-platforms { display:flex; align-items:center; gap:7px; }
          .sv-platform-icon { width:43px; height:43px; display:inline-flex; align-items:center; justify-content:center; border-radius:13px; color:#fff; font-size:21px; font-weight:900; box-shadow:0 6px 15px rgba(20,35,70,.12); }
          .sv-platform-icon.wa { border-radius:50%; background:#20bf68; font-size:23px; }
          .sv-platform-icon.ig { background:linear-gradient(135deg,#7655e8,#e44891,#ff9b42); }
          .sv-platform-icon.fb { background:#1877f2; }
          .sv-coming-pill { display:inline-flex; align-items:center; gap:8px; padding:9px 15px; border-radius:999px; background:#fff2d8; color:#b94c0a; font-size:13px; font-weight:850; white-space:nowrap; }
          .sv-coming-title { margin:0; color:#14213d; font-size:clamp(31px,3.5vw,46px); line-height:1.08; letter-spacing:-1.7px; font-weight:850; }
          .sv-coming-description { max-width:650px; margin:17px 0 22px; color:#52627a; font-size:15px; line-height:1.75; }
          .sv-coming-features { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:11px; margin-top:22px; }
          .sv-coming-feature { min-height:104px; padding:13px 9px 12px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:9px; text-align:center; border:1px solid ${isWhatsApp ? "#d4eee4" : "#e3defe"}; border-radius:17px; background:rgba(255,255,255,.82); color:#172644; font-size:12px; font-weight:800; line-height:1.35; }
          .sv-coming-feature-icon { color:${accent}; }
          .sv-coming-note { display:inline-flex; align-items:center; gap:10px; flex-wrap:wrap; margin-top:18px; padding:10px 16px; border:1px solid #ffdfaa; border-radius:999px; background:#fffaf0; color:#40506a; font-size:13px; }
          .sv-coming-note strong { color:#192b49; }
          .sv-coming-note-icon { color:#ed8500; font-size:18px; }
          .sv-coming-preview { min-height:330px; display:flex; align-items:center; justify-content:center; }
          .sv-preview-window { position:relative; width:min(100%,470px); height:285px; border:1px solid ${isWhatsApp ? "#a8e5d0" : "#c9c1ff"}; border-radius:25px; background:#fff; box-shadow:0 22px 45px rgba(63,74,130,.15); overflow:visible; transform:perspective(1000px) rotateY(-4deg); }
          .sv-preview-top { height:42px; display:flex; align-items:center; gap:7px; padding:0 16px; border-radius:24px 24px 0 0; background:${isWhatsApp ? "linear-gradient(90deg,#079b72,#24c58b)" : "linear-gradient(90deg,#6557e9,#9b78f4)"}; }
          .sv-preview-dot { width:8px; height:8px; border-radius:50%; background:rgba(255,255,255,.78); }
          .sv-preview-body { height:calc(100% - 42px); display:grid; grid-template-columns:37% 63%; overflow:hidden; border-radius:0 0 24px 24px; background:#fbfcff; }
          .sv-preview-list { padding:13px 10px; border-right:1px solid #edf0f5; background:#fff; }
          .sv-preview-person { display:flex; align-items:center; gap:8px; margin:7px 0 15px; }
          .sv-preview-avatar { width:24px; height:24px; flex:0 0 24px; border-radius:50%; background:${isWhatsApp ? "#b9f0dc" : "#e6e1ff"}; }
          .sv-preview-lines { flex:1; }
          .sv-preview-lines i { display:block; height:6px; margin:4px 0; border-radius:8px; background:#e7ebf3; }
          .sv-preview-lines i:last-child { width:62%; }
          .sv-preview-chat { padding:17px 15px; position:relative; }
          .sv-preview-chatline { width:70%; height:25px; margin:8px 0 13px; border-radius:10px 10px 10px 3px; background:#edf0fa; }
          .sv-preview-chatline.right { width:57%; margin-left:auto; border-radius:10px 10px 3px 10px; background:${isWhatsApp ? "#c9f3df" : "#e5ddff"}; }
          .sv-preview-lock { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:rgba(255,255,255,.34); }
          .sv-preview-lockbox { width:205px; padding:18px 15px 16px; text-align:center; border:1px solid rgba(255,255,255,.9); border-radius:22px; background:rgba(255,255,255,.9); box-shadow:0 12px 35px rgba(42,54,95,.14); backdrop-filter:blur(8px); }
          .sv-preview-lockicon { width:48px; height:48px; margin:0 auto 8px; display:flex; align-items:center; justify-content:center; border-radius:15px; color:${accent}; background:${accentSoft}; }
          .sv-preview-lockbox strong { display:block; color:#172644; font-size:19px; }
          .sv-preview-lockbox small { display:block; margin-top:5px; color:#77849a; font-size:11px; }
          .sv-preview-float { position:absolute; z-index:2; display:flex; align-items:center; gap:8px; padding:9px 12px; border:1px solid #e8edf3; border-radius:12px; background:#fff; box-shadow:0 8px 22px rgba(20,35,60,.1); color:#263650; font-size:10px; font-weight:850; white-space:nowrap; }
          .sv-preview-float.one { top:65px; left:-25px; }
          .sv-preview-float.two { bottom:48px; right:-22px; }
          .sv-preview-float span { width:25px; height:25px; display:flex; align-items:center; justify-content:center; border-radius:8px; color:${accent}; background:${accentSoft}; }
          @media(max-width:1050px) { .sv-coming-card { grid-template-columns:1fr; padding:34px; } .sv-coming-preview { min-height:300px; } .sv-preview-window { max-width:500px; } }
          @media(max-width:600px) { .sv-coming-page { padding:8px 0 25px; } .sv-coming-card { padding:25px 19px 20px; min-height:0; border-radius:19px; gap:4px; } .sv-coming-brandrow { gap:9px; margin-bottom:17px; } .sv-platform-icon { width:36px; height:36px; border-radius:11px; } .sv-coming-pill { padding:8px 11px; font-size:11px; } .sv-coming-title { font-size:31px; letter-spacing:-1px; } .sv-coming-description { font-size:13px; margin:13px 0 16px; } .sv-coming-features { grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px; margin-top:16px; } .sv-coming-feature { min-height:91px; font-size:11px; } .sv-coming-note { border-radius:14px; font-size:11px; line-height:1.5; margin-top:15px; } .sv-coming-preview { min-height:255px; padding:15px 7px 8px; } .sv-preview-window { height:220px; transform:none; } .sv-preview-float.one { left:-5px; top:5px; } .sv-preview-float.two { right:-5px; bottom:5px; } .sv-preview-lockbox { width:165px; padding:13px 10px; } .sv-preview-lockbox strong { font-size:16px; } }
        `}</style>

        <div className="sv-coming-card">
          <div className="sv-coming-copy">
            <div className="sv-coming-brandrow">
              {isWhatsApp ? (
                <div className="sv-coming-platforms">
                  <span className="sv-platform-icon wa"><Icon name="whatsapp" size={25} /></span>
                </div>
              ) : (
                <div className="sv-coming-platforms">
                  <span className="sv-platform-icon ig">◎</span>
                  <span className="sv-platform-icon fb">f</span>
                </div>
              )}
              <h1 className="sv-coming-title">{title}</h1>
              <span className="sv-coming-pill"><Icon name="spark" size={15} /> Coming Soon</span>
            </div>

            <p className="sv-coming-description">{description}</p>

            <div className="sv-coming-features">
              {features.map(([feature, icon]) => (
                <div className="sv-coming-feature" key={feature}>
                  <Icon className="sv-coming-feature-icon" name={icon} size={29} />
                  <span>{feature}</span>
                </div>
              ))}
            </div>

            <div className="sv-coming-note">
              <span className="sv-coming-note-icon"><Icon name="bell" size={19} /></span>
              <strong>We’re working on it!</strong>
              <span>Stay tuned for the launch.</span>
            </div>
          </div>

          <div className="sv-coming-preview">
            <div className="sv-preview-window">
              <div className="sv-preview-top">
                <span className="sv-preview-dot" /><span className="sv-preview-dot" /><span className="sv-preview-dot" />
              </div>
              <div className="sv-preview-body">
                <div className="sv-preview-list">
                  {[1, 2, 3, 4].map((item) => (
                    <div className="sv-preview-person" key={item}>
                      <span className="sv-preview-avatar" />
                      <span className="sv-preview-lines"><i /><i /></span>
                    </div>
                  ))}
                </div>
                <div className="sv-preview-chat">
                  <div className="sv-preview-chatline" />
                  <div className="sv-preview-chatline right" />
                  <div className="sv-preview-chatline" />
                  <div className="sv-preview-chatline right" />
                </div>
              </div>
              <div className="sv-preview-lock">
                <div className="sv-preview-lockbox">
                  <div className="sv-preview-lockicon"><Icon name="check" size={27} /></div>
                  <strong>Coming Soon</strong>
                  <small>This feature is under development</small>
                </div>
              </div>
              <div className="sv-preview-float one"><span><Icon name="message" size={14} /></span> Unified Inbox</div>
              <div className="sv-preview-float two"><span><Icon name="users" size={14} /></span> Customer Chats</div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const renderDashboardSection = () => {
    if (active === "Social Messages") {
      return <ComingSoonPage type="Social Messages" />;
    }

    if (active === "WhatsApp Messages") {
      return <ComingSoonPage type="WhatsApp Messages" />;
    }

    if (active === "WhatsApp") {
  return <WhatsAppInbox key="whatsapp-inbox" />;
}

    if (active === "Integrations") {
      return <MetaIntegrationPanel />;
    }

    if (active === "WhatsApp Lead Notifications") {
      return (
        <Settings
          user={user}
          billing={billing}
          initialTab="WhatsApp Lead Notifications"
          showPharmacy={isHealthcareBusiness}
        />
      );
    }

    if (active === "Settings") {
      return (
        <Settings
          user={user}
          billing={billing}
          initialTab={settingsTab}
          showPharmacy={isHealthcareBusiness}
        />
      );
    }

    if (active === "Leads") {
      return (
        <Leads
          user={user}
          onOpenLeadDetails={(leadId) => {
            markLeadAsRead(leadId);

            window.history.pushState(
              makeDashboardHistoryState({
                active: "LeadDetails",
                selectedLeadId: leadId,
                selectedContactId: null,
              }),
              "",
              "/dashboard"
            );

            setSelectedLeadId(leadId);
            setSelectedContactId(null);
            setActive("LeadDetails");
          }}
        />
      );
    }

    if (active === "Follow-ups") {
      return (
        <FollowUps
          user={user}
          focusFollowUpId={focusFollowUpId}
          onFocusComplete={() =>
            setFocusFollowUpId("")
          }
        />
      );
    }

    if (active === "Calendar") {
      return (
        <Calendar
          user={user}
          onOpenLeadDetails={(leadId) => {
            markLeadAsRead(leadId);

            window.history.pushState(
              makeDashboardHistoryState({
                active: "LeadDetails",
                selectedLeadId: leadId,
                selectedContactId: null,
              }),
              "",
              "/dashboard"
            );

            setSelectedLeadId(leadId);
            setSelectedContactId(null);
            setActive("LeadDetails");
          }}
        />
      );
    }

    if (active === "Contacts") {
      return <Contacts user={user} />;
    }

    if (active === "ContactDetails" && selectedContactId) {
      return (
        <ContactDetails
          contactId={selectedContactId}
          onBack={() => {
            window.history.back();
          }}
        />
      );
    }

    if (active === "Ai Chat") {
      return (
        <AIAssistant
          key="ai-chat"
          initialTab="conversations"
        />
      );
    }

    if (active === "Social Inbox") {
  return <MetaInbox key="social-inbox" />;
}

    if (active === "AI Assistant") {
      return (
        <AIAssistant
          key="ai-assistant"
          initialTab="settings"
        />
      );
    }

    if (active === "Invoices") {
      return <Invoice />;
    }

    if (active === "Pharmacy Inventory" && isHealthcareBusiness) {
      return <Pharmacy />;
    }

    if (active === "Pharmacy Invoice" && isHealthcareBusiness) {
      return <PharmacyInvoice />;
  }

    if (
      active === "LeadDetails" &&
      selectedLeadId
    ) {
      return (
        <LeadDetails
          leadId={selectedLeadId}
          user={user}
          onBack={() =>
            window.history.back()
          }
          onOpenInvoice={() =>
            setActive("Invoices")
          }
        />
      );
    }

    return (
      <ActualDashboardContent
        user={user}
        dashboardLeads={dashboardLeads}
        dashboardData={dashboardData}
        todayFollowUps={todayFollowUps}
        onNavigate={selectNav}
        onAddLead={() => selectNav("Leads")}
      />
    );
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");

    sessionStorage.removeItem("token");
    sessionStorage.removeItem("user");

    window.location.replace("/signin");
  };

  const userName =
    user?.name || "User";

  const clinicName =
    user?.clinicName ||
    "Clinic workspace";

  const initials =
    getInitials(userName);

  const clinicLogo =
    user?.clinicLogo ||
    user?.logo ||
    user?.businessLogo ||
    "";

  if (needsPlan) {
    return (
      <PlanRequiredGate
        userName={userName}
        canPurchase={hasPermission("billing.view")}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <>
      <style>{`
        .dash-help-btn {
          height: 36px;
          padding: 0 12px;
          border: 1px solid #d8e9e9;
          border-radius: 10px;
          background: #ffffff;
          color: #00656A;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          font-size: 13px;
          font-weight: 800;
          cursor: pointer;
          transition: .2s ease;
        }
        .dash-help-btn:hover {
          background: #e6f4f4;
          border-color: #b9dcdc;
          transform: translateY(-1px);
        }
        @media (max-width: 600px) {
          .dash-help-btn span {
            display: none;
          }
          .dash-help-btn {
            width: 36px;
            padding: 0;
          }
        }
      `}</style>
      <div className="dashboard-shell">

        <aside
          className={`dash-sidebar ${mobileOpen ? "open" : ""
            }`}
        >

          <Brand />

          <nav className="dash-nav">

            <button
              className={`dash-nav-item ${active === "Dashboard"
                ? "active"
                : ""
                }`}
              onClick={() =>
                selectNav("Dashboard")
              }
            >

              <Icon
                name="report"
                size={17}
              />

              <span>
                Dashboard
              </span>

            </button>

            {visibleNavGroups.map(
              (group) => (
                <div
                  className="dash-nav-group"
                  key={group.label}
                >

                  <div className="dash-nav-label">
                    {group.label}
                  </div>

                  {group.items.map(
                    ([
                      name,
                      icon,
                      count,
                      countTone,
                    ]) => (
                      <button
                        key={name}
                        className={`dash-nav-item ${active === name
                          ? "active"
                          : ""
                          }`}
                        onClick={() =>
                          selectNav(name)
                        }
                      >

                        <Icon
                          name={icon}
                          size={17}
                        />

                        <span
                          style={name === "WhatsApp Lead Notifications" ? {
                            fontSize: "15px",
                            whiteSpace: "nowrap",
                            letterSpacing: "-0.25px",
                            flex: "1 1 auto",
                            minWidth: 0,
                          } : undefined}
                        >
                          {name}
                        </span>

                        {(count ||
                          name === "Leads" ||
                          name === "Contacts" ||
                          name === "Follow-ups" ||
                          (name === "Ai Chat" && aiUnreadCount > 0)) && (
                            <em
                              className={
                                name === "Leads" && leadCount > 0
                                  ? "hot"
                                  : name === "Follow-ups"
                                    ? "hot"
                                    : name === "Ai Chat" && aiUnreadCount > 0
                                      ? "hot"
                                      : countTone === "hot"
                                        ? "hot"
                                        : ""
                              }
                            >
                              {name === "Leads"
                                ? leadCount
                                : name === "Contacts"
                                  ? contactCount
                                  : name === "Follow-ups"
                                    ? pendingFollowUpCount
                                    : name === "Ai Chat"
                                      ? aiUnreadCount
                                      : count}
                            </em>
                          )}

                      </button>
                    )
                  )}

                </div>
              )
            )}

          </nav>

          {hasPermission("billing.view") && (
            <div className="dash-plan">
              {showPlans || billingLoading ? (
                <>
                  <div className="dash-plan-top">
                    <strong>Choose your plan</strong>
                    <span>Get started</span>
                  </div>

                  <div className="dash-plan-copy">
                    Choose a plan to unlock your workspace
                  </div>

                  <div className="dash-plan-bar">
                    <i style={{ width: "0%" }} />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSettingsTab("Plan & Billing");
                      selectNav("Settings");
                    }}
                  >
                    Choose plan
                  </button>
                </>
              ) : (
                <>
                  <div className="dash-plan-top">
                    <strong>
                      {billing?.subscription?.planName ||
                        "Active plan"}
                    </strong>

                    <span>Active</span>
                  </div>

                  <div className="dash-plan-copy">
                    {billing?.subscription?.daysRemaining !==
                      undefined
                      ? `${billing.subscription.daysRemaining} days remaining`
                      : "Your Vitals workspace is active"}
                  </div>

                  <div className="dash-plan-usage">
                    <div className="dash-plan-usage-row">
                      <strong>
                        {(() => {
                          const used = Number(
                            billing?.usage?.contacts?.used || 0
                          );

                          const total =
                            billing?.usage?.contacts?.totalLimit ??
                            billing?.usage?.contacts?.planLimit ??
                            billing?.usage?.contacts?.limit;

                          return total === null ||
                            total === undefined
                            ? `${used} contacts`
                            : `${used} / ${Number(total) || 0}`;
                        })()}
                      </strong>
                    </div>

                    <div className="dash-plan-bar">
                      <i
                        style={{
                          width: `${(() => {
                            const used = Number(
                              billing?.usage?.contacts?.used || 0
                            );

                            const total =
                              billing?.usage?.contacts?.totalLimit ??
                              billing?.usage?.contacts?.planLimit ??
                              billing?.usage?.contacts?.limit;

                            if (
                              total === null ||
                              total === undefined ||
                              Number(total) <= 0
                            ) {
                              return 0;
                            }

                            return Math.min(
                              100,
                              Math.max(
                                0,
                                (used / Number(total)) * 100
                              )
                            );
                          })()}%`,
                        }}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSettingsTab("Plan & Billing");
                      selectNav("Settings");
                    }}
                  >
                    Upgrade plan
                  </button>
                </>
              )}
            </div>
          )}

        </aside>

        {mobileOpen && (
          <button
            className="dash-overlay"
            aria-label="Close menu"
            onClick={() =>
              setMobileOpen(false)
            }
          />
        )}

        <main className="dash-main">

          <header className="dash-topbar">

            <button
              className="dash-menu-btn"
              onClick={() =>
                setMobileOpen(true)
              }
              aria-label="Open menu"
            >

              <span />
              <span />
              <span />

            </button>

            <div
              className="dash-search"
              style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                gap: 9,
              }}
            >
              <Icon name="search" size={18} />

              <input
                type="search"
                value={searchTerm}
                onChange={(event) => {
                  setSearchTerm(event.target.value);
                  setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setSearchTerm("");
                    setSearchOpen(false);
                  }
                  if (event.key === "Enter" && searchResults[0]) {
                    openSearchLead(searchResults[0]);
                  }
                }}
                placeholder="Search patients, leads, invoices…"
                aria-label="Search patients, leads, invoices"
                style={{
                  width: "100%",
                  border: 0,
                  outline: 0,
                  background: "transparent",
                  font: "inherit",
                  color: "inherit",
                  minWidth: 0,
                }}
              />

              <kbd>⌘K</kbd>

              {searchOpen && searchTerm.trim() && (
                <div
                  style={{
                    position: "absolute",
                    top: "calc(100% + 8px)",
                    left: 0,
                    right: 0,
                    minWidth: 420,
                    maxHeight: 420,
                    overflowY: "auto",
                    background: "#fff",
                    border: "1px solid #e5e7eb",
                    borderRadius: 14,
                    boxShadow: "0 18px 45px rgba(15,23,42,.14)",
                    zIndex: 1000,
                    padding: 8,
                  }}
                >
                  {searchResults.length === 0 ? (
                    <div style={{ padding: "16px 14px", color: "#6b7280", fontSize: 13 }}>
                      No leads found for “{searchTerm.trim()}”
                    </div>
                  ) : (
                    searchResults.map((lead) => (
                      <button
                        type="button"
                        key={lead._id}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => openSearchLead(lead)}
                        style={{
                          width: "100%",
                          border: 0,
                          background: "transparent",
                          display: "flex",
                          alignItems: "center",
                          gap: 12,
                          padding: "11px 12px",
                          borderRadius: 10,
                          textAlign: "left",
                          cursor: "pointer",
                        }}
                      >
                        <Avatar initials={getInitials(lead.name)} />
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <strong style={{ display: "block", fontSize: 13, color: "#172033" }}>
                            {lead.name || "Unnamed lead"}
                          </strong>
                          <small style={{ display: "block", marginTop: 3, color: "#7b8798", fontSize: 11 }}>
                            {lead.service || "Lead"} · {normalizeSource(lead.source)} · {lead.phone || lead.email || ""}
                          </small>
                        </span>
                        <span style={{ fontSize: 11, color: "#2563eb", whiteSpace: "nowrap" }}>
                          Open lead →
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="dash-top-actions">

              <button
                type="button"
                className="dash-help-btn"
                onClick={() => {
                  const message =
                    "Hello SaleVitals Support, I need help with my CRM. Please assist me.";
                  window.open(
                    `https://wa.me/919625989258?text=${encodeURIComponent(message)}`,
                    "_blank",
                    "noopener,noreferrer"
                  );
                }}
                aria-label="Get help on WhatsApp"
                title="Get help on WhatsApp"
              >
                <Icon name="help" size={17} />
                <span>Help</span>
              </button>

              <div
                className="dash-notification-wrap"
                ref={notificationRef}
              >

                <button
                  className="dash-icon-btn notification"
                  onClick={() =>
                    setNotificationsOpen(true)
                  }
                  aria-label="Notifications"
                  aria-expanded={
                    notificationsOpen
                  }
                >

                  <Icon
                    name="bell"
                    size={18}
                  />

                  {unreadNotificationCount >
                    0 && (
                      <b>
                        {unreadNotificationCount >
                          99
                          ? "99+"
                          : unreadNotificationCount}
                      </b>
                    )}

                </button>

                {notificationsOpen && (
                  <div className="dash-notification-panel">

                    <div className="dash-notification-head">

                      <strong>
                        Notifications
                      </strong>

                      {unreadNotificationCount >
                        0 && (
                          <button
                            type="button"
                            onClick={
                              markAllNotificationsAsRead
                            }
                          >
                            Mark all as read
                          </button>
                        )}

                    </div>

                    <div className="dash-notification-list">

                      {notifications.length ===
                        0 ? (
                        <p className="dash-notification-empty">
                          No new notifications
                        </p>
                      ) : (
                        notifications.map(
                          (
                            notification
                          ) => (
                            <button
                              type="button"
                              className={`dash-notification-item ${notification.isRead
                                ? "read"
                                : "unread"
                                }`}
                              key={
                                notification._id
                              }
                              onClick={() =>
                                handleNotificationClick(
                                  notification
                                )
                              }
                            >

                              <span>

                                <strong>
                                  {
                                    notification.title
                                  }
                                </strong>

                                <b>
                                  {
                                    notification.message
                                  }
                                </b>

                                <small>
                                  {notification.source ||
                                    "Other"}{" "}
                                  ·{" "}
                                  {getRelativeTime(
                                    notification.createdAt
                                  )}
                                </small>

                              </span>

                            </button>
                          )
                        )
                      )}

                    </div>

                  </div>
                )}

              </div>

              <div className="dash-profile-wrap">

                <button
                  className="dash-profile"
                  onClick={() =>
                    setProfileOpen(
                      (value) =>
                        !value
                    )
                  }
                >

                  <Avatar
                    initials={initials}
                    logo={clinicLogo}
                    alt={
                      clinicName ||
                      "Clinic logo"
                    }
                  />

                  <span>

                    <strong>
                      {userName}
                    </strong>

                    <small>
                      {clinicName}
                    </small>

                  </span>

                  <Icon
                    name="chevron"
                    size={15}
                  />

                </button>

                {profileOpen && (
                  <div className="dash-profile-menu">

                    <button
                      type="button"
                      onClick={() => {
                        selectNav("Settings");
                        setProfileOpen(false);
                      }}
                    >
                      Profile & settings
                    </button>

                    <button
                      type="button"
                      onClick={
                        handleLogout
                      }
                    >
                      Sign out
                    </button>

                  </div>
                )}

              </div>

            </div>

          </header>

          <section className="dash-content">

            {renderDashboardSection()}

          </section>

        </main>

        {visibleTodayFollowUps.length > 0 && (
            <TodayFollowUpPopup
              items={visibleTodayFollowUps}
              minimized={todayFollowUpsMinimized}
              onOpen={openTodayFollowUp}
              onMinimize={() =>
                setTodayFollowUpsMinimized(true)
              }
              onRestore={() =>
                setTodayFollowUpsMinimized(false)
              }
              onClose={closeTodayFollowUps}
            />
          )}

        <nav className="dash-mobile-nav">

          <button
            className={
              active === "Dashboard"
                ? "on"
                : ""
            }
            onClick={() =>
              selectNav("Dashboard")
            }
          >

            <Icon
              name="report"
              size={18}
            />

            <span>
              Home
            </span>

          </button>

          {canAccessNav("Leads") && (
            <button
              className={
                active === "Leads"
                  ? "on"
                  : ""
              }
              onClick={() =>
                selectNav("Leads")
              }
            >

              <Icon
                name="users"
                size={18}
              />

              <span>
                Leads
              </span>

            </button>
          )}

          {canAccessNav("Follow-ups") && (
            <button
              className={
                active === "Follow-ups"
                  ? "on"
                  : ""
              }
              onClick={() =>
                selectNav("Follow-ups")
              }
            >

              <Icon
                name="pipeline"
                size={18}
              />

              <span>
                Follow-ups
              </span>

            </button>
          )}

          {canAccessNav("Calendar") && (
            <button
              className={
                active === "Calendar"
                  ? "on"
                  : ""
              }
              onClick={() =>
                selectNav("Calendar")
              }
            >

              <Icon
                name="calendar"
                size={18}
              />

              <span>
                Calendar
              </span>

            </button>
          )}

          <button
            onClick={() =>
              setMobileOpen(true)
            }
          >

            <Icon
              name="users"
              size={18}
            />

            <span>
              More
            </span>

          </button>

        </nav>

      </div>

      {expiredSubscription && (
        <SubscriptionExpiredModal subscription={expiredSubscription} />
      )}
    </>
  );
}
