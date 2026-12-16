const RANGE_MS = 72 * 60 * 60 * 1000;
const OFFSET_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const asTime = (value) => typeof value === "string" && OFFSET_DATE.test(value) && Number.isFinite(Date.parse(value))
  ? Date.parse(value) : null;

/** A reminder from a confirmed date and a currently authorized, pending activity. */
export function decideOwnDeadlineReminder(activity, { submission, reopenActive, now } = {}) {
  if (!activity?.id || typeof activity.title !== "string" || !Number.isFinite(now)
      || !["task", "exercise"].includes(activity.activity_kind)
      || reopenActive || submission) return null;
  // The normal course read projects both fields. An unrecognized close time must
  // not be interpreted as an open submission window.
  const close = asTime(activity.submission_close_at);
  if (close === null && activity.submission_close_at !== null) return null;
  const due = asTime(activity.due_at);
  const item = { id: activity.id, title: activity.title,
    dueAt: due === null ? null : new Date(due).toISOString(),
    closeAt: close === null ? null : new Date(close).toISOString() };
  if (close !== null && now > close) return { ...item, type: "closed", orderAt: close };
  if (due !== null && now > due) return { ...item, type: "overdue", orderAt: due };
  if (close !== null && close <= now + RANGE_MS && (due === null || close <= due))
    return { ...item, type: "close_soon", orderAt: close };
  if (due !== null && due <= now + RANGE_MS) return { ...item, type: "due_soon", orderAt: due };
  return null;
}

const PRIORITY = { overdue: 0, close_soon: 1, due_soon: 1, closed: 2 };
export function summarizeOwnDeadlineReminders(reminders) {
  const ordered = reminders.slice().sort((a,b) => PRIORITY[a.type] - PRIORITY[b.type] ||
    (a.type === "closed" && b.type === "closed" ? b.orderAt - a.orderAt : a.orderAt - b.orderAt) ||
    a.title.localeCompare(b.title));
  return { total: ordered.length, shown: ordered.slice(0,3) };
}

