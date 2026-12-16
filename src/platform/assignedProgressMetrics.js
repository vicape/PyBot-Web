import { isSnapshotItemRequired, ITEM_PROGRESS_STATUS } from "./activityItemProgress.js";

const newBucket = () => ({ completed: 0, total: 0 });
const finish = ({ completed, total }) => ({
  completed,
  total,
  percent: total ? Math.round(completed * 1000 / total) / 10 : null,
});

/** Read-only progress for one verified assignment; never extrapolates to its course. */
export function deriveAssignedProgressMetrics(snapshotItems, learningItems) {
  if (!Array.isArray(snapshotItems) || !learningItems) return null;
  const ids = new Map();
  for (const item of snapshotItems) {
    const id = item?.snapshotItemId;
    if (typeof id !== "string" || !id) return null;
    const required = isSnapshotItemRequired(item);
    const type = item.type || "material";
    const previous = ids.get(id);
    if (previous && (previous.required !== required || previous.type !== type)) return null;
    if (!previous) ids.set(id, { required, type });
  }

  const enabled = newBucket(), required = newBucket(), optional = newBucket(), byType = new Map();
  for (const [id, item] of ids) {
    const status = Object.hasOwn(learningItems, id) ? learningItems[id]?.progress?.status : null;
    if (!Object.values(ITEM_PROGRESS_STATUS).includes(status)) return null;
    const done = status === ITEM_PROGRESS_STATUS.COMPLETED;
    if (!byType.has(item.type)) byType.set(item.type, newBucket());
    for (const bucket of [enabled, item.required ? required : optional, byType.get(item.type)]) {
      bucket.total++;
      if (done) bucket.completed++;
    }
  }

  return {
    enabled: finish(enabled),
    required: finish(required),
    optional: finish(optional),
    byType: Object.fromEntries([...byType].map(([type, bucket]) => [type, finish(bucket)])),
  };
}
