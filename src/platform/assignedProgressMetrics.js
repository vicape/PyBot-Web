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

/** Group only the verified assigned snapshot; never infer unit or lesson from a title. */
export function deriveAssignedProgressBySection(snapshotItems, learningItems) {
  if (!Array.isArray(snapshotItems) || !snapshotItems.length || !learningItems) return null;
  const seen = new Map(), units = new Map(), lessonOwners = new Map();
  for (const item of snapshotItems) {
    const {snapshotItemId, unitId, lessonId}=item || {};
    if (![snapshotItemId,unitId,lessonId].every(id=>typeof id==="string"&&id.trim()))return null;
    const previousOwner=lessonOwners.get(lessonId);
    if(previousOwner!==undefined&&previousOwner!==unitId)return null;
    lessonOwners.set(lessonId,unitId);
    const identity=JSON.stringify([unitId,lessonId,item.type||"material",isSnapshotItemRequired(item)]);
    if(seen.has(snapshotItemId)){
      if(seen.get(snapshotItemId)!==identity)return null;
      continue;
    }
    seen.set(snapshotItemId,identity);
    if(!units.has(unitId))units.set(unitId,{id:unitId,title:item.unitTitle||"Unidad",items:[],lessons:new Map()});
    const u=units.get(unitId);
    u.items.push(item);
    if(!u.lessons.has(lessonId))u.lessons.set(lessonId,{id:lessonId,title:item.lessonTitle||"Lección",items:[]});
    u.lessons.get(lessonId).items.push(item);
  }
  const result=[];
  for(const {id,title,items,lessons} of units.values()){
    const metrics=deriveAssignedProgressMetrics(items,learningItems);
    if(!metrics)return null;
    const children=[];
    for(const l of lessons.values()){
      const metrics=deriveAssignedProgressMetrics(l.items,learningItems);
      if(!metrics)return null;
      children.push({id:l.id,title:l.title,metrics});
    }
    result.push({id,title,metrics,lessons:children});
  }
  return result;
}
