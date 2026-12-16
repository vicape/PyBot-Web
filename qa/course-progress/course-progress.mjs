// Isolated experiment. Inputs must already be scoped by a trusted loader.
// A version identifies an immutable instructional revision, not an assignment or a URL.
// Never derive plan.items from ACL entries or mutable library content.
const present = (x) => typeof x === 'string' && x.trim().length > 0;
const keyOf = (row) => row && [row.sourceId, row.itemId, row.revision].every(present)
  ? JSON.stringify([row.sourceId, row.itemId, row.revision]) : null;

const unknown = (reason) => ({ state: 'unavailable', reason });
const metric = (done, total) => ({ state: total ? 'available' : 'not_applicable',
  done, total, percent: total ? done * 100 / total : null });

export function deriveCourseProgress({ scope, assignments, plan }) {
  const fail = (reason) => ({ enabled: unknown(reason), full: unknown(reason) });
  if (!scope || ![scope.courseId, scope.studentId].every(present) || scope.verified !== true) {
    return fail('unverified_scope');
  }
  if (!assignments || assignments.complete !== true || !Array.isArray(assignments.rows)) {
    return fail('incomplete_assignments');
  }

  const active = new Set();
  const completed = new Set();
  const unresolved = new Set();
  const observations = new Map();
  for (const row of assignments.rows) {
    if (!row || row.courseId !== scope.courseId || row.studentId !== scope.studentId) {
      return fail('scope_mismatch');
    }
    if (row.entitled === false) continue; // Historical facts for a removed/unassigned student are irrelevant.
    if (row.entitled !== true || typeof row.enabled !== 'boolean') return fail('unknown_assignment_state');
    if (!row.enabled) continue;
    const id = keyOf(row);
    if (!id || !present(row.assignmentId)) return fail('missing_revision');
    const observationId = JSON.stringify([row.assignmentId, id]);
    if (observations.has(observationId) && observations.get(observationId) !== row.completed) {
      return fail('conflicting_facts');
    }
    observations.set(observationId, row.completed);
    active.add(id);
    if (row.completed === true) completed.add(id);
    else if (row.completed !== false) unresolved.add(id);
  }
  // A verified completion of the same revision suffices; otherwise no inference from unknown.
  for (const id of unresolved) if (!completed.has(id)) return fail('unknown_completion');
  const enabled = metric(completed.size, active.size);

  if (!plan || plan.authority !== 'approved_curriculum' || plan.complete !== true
      || plan.courseId !== scope.courseId || plan.studentId !== scope.studentId
      || !present(plan.planVersion) || !Array.isArray(plan.items)) {
    return { enabled, full: unknown('unverified_curriculum') };
  }
  const planned = new Set();
  for (const row of plan.items) {
    const id = keyOf(row);
    if (!id || planned.has(id)) return { enabled, full: unknown('invalid_curriculum') };
    planned.add(id);
  }
  // Ancillary activities or obsolete revisions need an explicit policy before producing a percentage.
  for (const id of active) {
    if (!planned.has(id)) return { enabled, full: unknown('assignment_outside_curriculum') };
  }
  return { enabled, full: metric(completed.size, planned.size) };
}

