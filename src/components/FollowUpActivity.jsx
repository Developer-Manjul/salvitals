import { useEffect, useState } from "react";
import { buildApiUrl } from "../config/api";
import {
  MAX_ATTEMPTS,
  FOLLOW_UP_OUTCOMES,
  defaultNextDateTime,
  followUpStatusLabel,
  getAttemptCount,
  notifyFollowUpsChanged,
  outcomeCompletes,
} from "../utils/followUpLifecycle";

function formatDateTime(value) {
  const date = new Date(value);

  if (!value || Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/*
 * State and saving for recording a follow-up outcome. onSaved receives the
 * updated lead, or null when the screen is out of date and should reload.
 */
export function useFollowUpOutcome({
  item,
  token,
  initialOutcome = "",
  onSaved,
}) {
  const [outcome, setOutcome] = useState(initialOutcome);
  const [nextDate, setNextDate] = useState(() => defaultNextDateTime(item));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const attemptCount = getAttemptCount(item);

  // Reset the inputs once the follow-up moves on. Messages are left alone so
  // the result of the save stays visible.
  useEffect(() => {
    setOutcome(initialOutcome);
    setNextDate(defaultNextDateTime(item));
  }, [item?._id, attemptCount, item?.date, initialOutcome]);

  const completes = Boolean(outcome) && outcomeCompletes(item, outcome);
  const needsNextDate = Boolean(outcome) && !completes;

  const submit = async () => {
    if (saving) return false;

    if (!outcome) {
      setError("Please select a status.");
      return false;
    }

    const next = needsNextDate ? new Date(nextDate) : null;

    if (
      needsNextDate &&
      (Number.isNaN(next.getTime()) || next.getTime() <= Date.now())
    ) {
      setError("Choose a future date and time for the next follow-up.");
      return false;
    }

    if (!token) {
      setError("Your session has expired.");
      return false;
    }

    try {
      setSaving(true);
      setError("");
      setMessage("");

      const response = await fetch(
        buildApiUrl(
          `/api/leads/${item.leadId}/follow-ups/${item._id}/outcome`
        ),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            outcome,
            attemptCount,
            nextDate: next ? next.toISOString() : undefined,
          }),
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 409) await onSaved?.(null);

        throw new Error(
          data?.message || "Unable to update follow-up status."
        );
      }

      notifyFollowUpsChanged();
      await onSaved?.(data.lead);
      setMessage(data.message || "Status updated successfully.");
      return true;
    } catch (saveError) {
      setError(saveError.message || "Unable to update follow-up status.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  return {
    outcome,
    setOutcome: (value) => {
      setOutcome(value);
      setError("");
      setMessage("");
    },
    nextDate,
    setNextDate,
    needsNextDate,
    completes,
    attemptCount,
    saving,
    error,
    message,
    submit,
  };
}

function outcomeHint(form) {
  if (!form.outcome) {
    return `${form.attemptCount} of ${MAX_ATTEMPTS} attempts used.`;
  }

  const attempt = `Attempt ${form.attemptCount + 1} of ${MAX_ATTEMPTS}.`;

  return form.completes
    ? `${attempt} Saving completes this follow-up.`
    : `${attempt} The follow-up stays pending until the next date.`;
}

function OutcomeFields({ form, idPrefix }) {
  return (
    <>
      <label htmlFor={`${idPrefix}-status`}>Status</label>
      <select
        id={`${idPrefix}-status`}
        value={form.outcome}
        onChange={(event) => form.setOutcome(event.target.value)}
        disabled={form.saving}
      >
        <option value="">Change status</option>
        {FOLLOW_UP_OUTCOMES.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      {form.needsNextDate && (
        <>
          <label htmlFor={`${idPrefix}-next`}>Next follow-up</label>
          <input
            id={`${idPrefix}-next`}
            type="datetime-local"
            value={form.nextDate}
            onChange={(event) => form.setNextDate(event.target.value)}
            disabled={form.saving}
          />
        </>
      )}
    </>
  );
}

// "Update status" card body on the follow-up details page.
export function FollowUpOutcomeCard({ item, token, onSaved }) {
  const form = useFollowUpOutcome({ item, token, onSaved });

  return (
    <div className="followup-status-body">
      <OutcomeFields form={form} idPrefix="followup" />
      <div className="followup-status-hint">{outcomeHint(form)}</div>
      {form.error && (
        <div className="followup-status-error">{form.error}</div>
      )}
      {form.message && (
        <div className="followup-status-success">{form.message}</div>
      )}
      <button
        type="button"
        className="followup-status-save"
        onClick={form.submit}
        disabled={form.saving}
      >
        {form.saving ? "Saving..." : "Save status"}
      </button>
    </div>
  );
}

// Confirmation dialog for the status dropdown in the follow-ups list.
export function FollowUpOutcomeModal({
  item,
  initialOutcome,
  token,
  onSaved,
  onClose,
}) {
  const form = useFollowUpOutcome({ item, token, initialOutcome, onSaved });

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (await form.submit()) onClose();
  };

  return (
    <div
      className="followup-modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !form.saving) onClose();
      }}
    >
      <div className="followup-modal">
        <div className="followup-modal-head">
          <div>
            <span>FOLLOW-UP</span>
            <h2>Update status</h2>
            <p>{item.name}</p>
          </div>
          <button type="button" onClick={onClose} disabled={form.saving}>
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="followup-modal-body">
            <div className="followup-form-group">
              <OutcomeFields form={form} idPrefix="followup-modal" />
            </div>
            <div className="followup-status-hint">{outcomeHint(form)}</div>
            {form.error && (
              <div className="followup-form-error">{form.error}</div>
            )}
          </div>

          <div className="followup-modal-footer">
            <button
              type="button"
              className="followup-cancel-btn"
              onClick={onClose}
              disabled={form.saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="followup-save-btn"
              disabled={form.saving}
            >
              {form.saving ? "Saving..." : "Save status"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Attempts and reschedules, read from the server. `version` changes whenever
// the follow-up does, which reloads the history.
export function FollowUpHistoryCard({ leadId, followUpId, token, version }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const response = await fetch(
          buildApiUrl(
            `/api/leads/${leadId}/follow-ups/${followUpId}/history`
          ),
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          }
        );

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            data?.message || "Unable to load follow-up history."
          );
        }

        if (!cancelled) {
          setHistory(data.history);
          setError("");
        }
      } catch (loadError) {
        if (!cancelled) setError(loadError.message);
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [leadId, followUpId, token, version]);

  const events = history
    ? [
        ...history.attempts.map((attempt) => ({
          type: "attempt",
          key: attempt._id,
          at: attempt.recordedAt,
          ...attempt,
        })),
        ...history.reschedules.map((entry) => ({
          type: "reschedule",
          key: entry._id,
          at: entry.changedAt,
          ...entry,
        })),
      ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    : [];

  return (
    <section className="followup-detail-card followup-history-card">
      <div className="followup-detail-card-head">
        <div>
          <h2>Follow-up History</h2>
          {history && (
            <p>
              Total attempts: {history.attemptCount} of {history.maxAttempts}
            </p>
          )}
        </div>
      </div>

      <div className="followup-detail-timeline">
        {error ? (
          <p className="followup-history-empty followup-status-error">
            {error}
          </p>
        ) : !history ? (
          <p className="followup-history-empty">Loading history...</p>
        ) : events.length === 0 ? (
          <p className="followup-history-empty">
            {history.completed
              ? "Completed before attempt history was recorded."
              : "No attempts or reschedules yet."}
          </p>
        ) : (
          events.map((event) => (
            <div className="followup-timeline-item" key={event.key}>
              <span className="followup-timeline-dot" />
              <div className="followup-activity-content">
                {event.type === "attempt" ? (
                  <>
                    <strong>
                      Attempt {event.attemptNumber} ·{" "}
                      {followUpStatusLabel(event.outcome)}
                    </strong>
                    <p>Recorded {formatDateTime(event.recordedAt)}</p>
                    <p>Was due {formatDateTime(event.scheduledFor)}</p>
                    {event.nextScheduledFor && (
                      <p>
                        Next follow-up{" "}
                        {formatDateTime(event.nextScheduledFor)}
                      </p>
                    )}
                    <small>
                      Handled by {event.handledByName || "Unknown user"}
                    </small>
                  </>
                ) : (
                  <>
                    <strong>Rescheduled</strong>
                    <p>From {formatDateTime(event.previousDate)}</p>
                    <p>To {formatDateTime(event.newDate)}</p>
                    <small>
                      {event.changedByName || "Unknown user"} ·{" "}
                      {formatDateTime(event.changedAt)}
                    </small>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
