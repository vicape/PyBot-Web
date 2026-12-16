import { normalizeItemStatus } from "./activityItemProgress.js";
import { deriveAssignedProgressMetrics } from "./assignedProgressMetrics.js";

export function indexMatrixProgress(rows, activityIds) {
  if (!Array.isArray(rows)) return null;
  const byActivity = new Map();
  for (const row of rows) {
    if (!row?.user_id || !activityIds.has(row.activity_id)) continue;
    const itemId = row.snapshot_item_id || row.snapshotItemId;
    if (!itemId) continue;
    if (!byActivity.has(row.activity_id)) byActivity.set(row.activity_id, new Map());
    const users = byActivity.get(row.activity_id);
    if (!users.has(row.user_id)) users.set(row.user_id, new Map());
    users.get(row.user_id).set(itemId, row.status);
  }
  return byActivity;
}

export function resolveAssignedMatrixCell({ activityId, studentId, snapshotItems, audience, progress }) {
  if (!audience) return { state: "loading" };
  if (audience.scope !== "all" && audience.scope !== "subset") return { state: "unavailable" };
  if (audience.scope === "subset" && !audience.ids.has(studentId)) return { state: "unassigned" };
  if (!progress) return { state: "unavailable" };
  const rows = progress.get(activityId)?.get(studentId);
  const statuses = Object.fromEntries(snapshotItems.map(item => [item.snapshotItemId, {
    progress: { status: normalizeItemStatus(rows?.get(item.snapshotItemId)) },
  }]));
  const metric = deriveAssignedProgressMetrics(snapshotItems, statuses)?.enabled;
  if (!metric) return { state: "unavailable" };
  if (metric.percent === null) return { state: "not_applicable" };
  return { state: "available", ...metric };
}
