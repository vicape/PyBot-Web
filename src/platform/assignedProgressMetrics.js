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

export const ASSIGNED_PROGRESS_TYPES = Object.freeze([
  ["material", "Lecturas"], ["video", "Videos"], ["exercise", "Ejercicios"],
  ["assignment", "Trabajos"], ["quiz", "Cuestionarios"], ["assessment", "Evaluaciones"],
  ["example", "Ejemplos"], ["other", "Otros recursos"],
]);

/** Labels and grouped legacy types are shared by the panel and report. */
export function listAssignedProgressTypes(byType) {
  if (!byType) return [];
  const known = new Set(ASSIGNED_PROGRESS_TYPES.filter(([id]) => id !== "other").map(([id]) => id));
  const other = newBucket();
  for (const [id, metric] of Object.entries(byType)) {
    if (known.has(id)) continue;
    other.completed += metric.completed;
    other.total += metric.total;
  }
  return ASSIGNED_PROGRESS_TYPES.map(([id, label]) => ({
    id, label, metric: id === "other" ? finish(other) : Object.hasOwn(byType, id) ? byType[id] : null,
  })).filter(({ metric }) => metric?.total > 0);
}
