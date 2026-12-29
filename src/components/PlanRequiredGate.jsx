import "../styles/plan-required.scss";
import IconSymbols from "./IconSymbols";
import Pricing from "./Pricing";

// Shown instead of the dashboard for accounts that never bought a plan.
// It reuses the website's pricing cards so the plans look the same.
export default function PlanRequiredGate({ userName, canPurchase, onLogout }) {
  return (
    <div className="plan-gate">
      <IconSymbols />

      <header className="plan-gate-bar">
        <img src="/logo.png" alt="SaleVitals" className="plan-gate-logo" />
        <div className="plan-gate-user">
          {userName && <span>{userName}</span>}
          <button type="button" onClick={onLogout}>
            Log out
          </button>
        </div>
      </header>

      <main className="plan-gate-main">
        <h1>Choose a plan to get started</h1>
        <p className="plan-gate-sub">
          Your account is ready. Pick a plan to unlock leads, contacts,
          follow-ups, WhatsApp notifications and the AI assistant.
        </p>
      </main>

      {canPurchase ? (
        <Pricing />
      ) : (
        <div className="plan-gate-note">
          This workspace does not have an active plan yet. Please ask the
          workspace owner to choose a plan.
        </div>
      )}
    </div>
  );
}
