import { useEffect } from "react";
import "../styles/subscription-expired.scss";

const formatDate = (value) => {
  const date = new Date(value);

  if (!value || Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
};

export default function SubscriptionExpiredModal({ subscription }) {
  const planName = subscription?.planName || "Your plan";
  const planId = subscription?.planId || "";

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const renew = () => {
    window.location.href = planId
      ? `/cart?plan=${encodeURIComponent(planId)}&renew=true`
      : "/cart";
  };

  const explorePlans = () => {
    window.location.href = "/#pricing";
  };

  return (
    <div
      className="sub-expired-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sub-expired-title"
    >
      <div className="sub-expired-modal">
        <div className="sub-expired-header">
          <svg className="sub-expired-icon" viewBox="0 0 48 48" width="46" height="46" fill="none" aria-hidden="true">
            <circle cx="24" cy="24" r="20" stroke="#fff" strokeWidth="3.5" />
            <path d="M24 13v14" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx="24" cy="34" r="2.2" fill="#fff" />
          </svg>
          <h2 id="sub-expired-title">Your Subscription Has Expired</h2>
        </div>

        <div className="sub-expired-body">
          <div className="sub-expired-details">
            <div>
              <span>Expired plan</span>
              <strong>{planName}</strong>
            </div>
            <div>
              <span>Expired on</span>
              <strong>{formatDate(subscription?.expiresAt)}</strong>
            </div>
          </div>

          <p>
            Your subscription has expired. Renew your plan to continue enjoying
            all the features of SaleVitals and keep your business running
            smoothly.
          </p>

          <div className="sub-expired-actions">
            <button type="button" className="sub-expired-primary" onClick={renew}>
              Renew Subscription
            </button>
            <button type="button" className="sub-expired-secondary" onClick={explorePlans}>
              Explore Plans
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
