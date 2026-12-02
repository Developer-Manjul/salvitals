import { useEffect, useState } from "react";
import { buildApiUrl } from "../config/api";
import "../styles/subscription-expiry-banner.scss";

const WARN_DAYS = 5;

const getToken = () =>
  sessionStorage.getItem("vitalsToken") ||
  sessionStorage.getItem("token") ||
  sessionStorage.getItem("salevitals_token") ||
  localStorage.getItem("token") ||
  localStorage.getItem("vitalsToken") ||
  localStorage.getItem("salevitals_token") ||
  "";

const formatDate = (value) => {
  const date = new Date(value);

  if (!value || Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
};

export default function SubscriptionExpiryBanner() {
  const [info, setInfo] = useState(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const token = getToken();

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

        const subscription = data.subscription;

        if (!subscription) {
          setInfo(null);
          return;
        }

        const expired = Boolean(data.expired);
        const days = Number(subscription.daysRemaining);

        if (!expired && !(Number.isFinite(days) && days <= WARN_DAYS)) {
          setInfo(null);
          return;
        }

        const next = {
          expired,
          planId: subscription.planId || "",
          planName: subscription.planName || "",
          expiresAt: subscription.expiresAt || "",
          daysRemaining: expired ? 0 : days,
          status: expired ? "expired" : "active",
        };

        setInfo(next);
      } catch (error) {
        console.error("EXPIRY BANNER ERROR:", error);
      }
    };

    load();

    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };

    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const visible = Boolean(info);

  // Lets page layouts make room for the fixed strip.
  useEffect(() => {
    document.body.classList.toggle("has-expiry-banner", visible);

    return () => document.body.classList.remove("has-expiry-banner");
  }, [visible]);

  if (!visible) return null;

  const renewHref = info.planId
    ? `/cart?plan=${encodeURIComponent(info.planId)}&renew=true`
    : "/cart";

  const date = formatDate(info.expiresAt);

  return (
    <div className="expiry-banner" role="alert">
      <svg className="expiry-banner-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2" />
        <path d="M12 7v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12" cy="16.5" r="1.2" fill="currentColor" />
      </svg>

      <p className="expiry-banner-text">
        {info.expired ? (
          <>
            Your{info.planName && <strong> SaleVitals {info.planName}</strong>} plan expired
            {date && <> on <strong className="expiry-banner-date">{date}</strong></>}.
            Renew your subscription to restore access.
          </>
        ) : (
          <>
            Your <strong>SaleVitals{info.planName && ` ${info.planName}`}</strong> plan will expire
            {date && <> on <strong className="expiry-banner-date">{date}</strong></>}.
            Renew your subscription within{" "}
            <span className="expiry-banner-days">
              {info.daysRemaining} {info.daysRemaining === 1 ? "day" : "days"}
            </span>{" "}
            to continue uninterrupted access.
          </>
        )}
      </p>

      <a className="expiry-banner-renew" href={renewHref}>
        Renew
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
          <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </a>
    </div>
  );
}
