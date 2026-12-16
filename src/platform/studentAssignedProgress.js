import { normalizeItemStatus } from "./activityItemProgress.js";
import { deriveAssignedProgressBySection, deriveAssignedProgressMetrics } from "./assignedProgressMetrics.js";

/** Only derive percentages from a complete read for this session and activity. */
export function deriveStudentAssignedProgress({ activityId, userId, read, progressMap, snapshotItems }) {
  if (!activityId || !userId || read?.verified !== true || read.activityId !== activityId ||
      read.userId !== userId || !progressMap || !snapshotItems?.length) return null;

  const statuses = new Map();
  for (const [id, row] of Object.entries(progressMap)) {
    if (row?.activity_id !== activityId || row.user_id !== userId ||
        (row.snapshot_item_id || row.snapshotItemId) !== id) return null;
    statuses.set(id, row.status);
  }
  const learningItems=Object.fromEntries(snapshotItems.map(item => [
    item.snapshotItemId, { progress: { status: normalizeItemStatus(statuses.get(item.snapshotItemId)) } },
  ]));
  const metrics=deriveAssignedProgressMetrics(snapshotItems,learningItems);
  return metrics ? {...metrics,sections:deriveAssignedProgressBySection(snapshotItems,learningItems)} : null;
}
