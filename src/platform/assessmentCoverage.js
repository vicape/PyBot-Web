import { aggregatePerformance } from "./learningStatus.js";

const PUBLISHED_ACTIVITY = new Set(["graded","closed"]);

/** One assigned activity for one authorized learner; not a grade or course total. */
export function deriveAssessmentCoverage(summary, { itemResultsAvailable, activityResultsAvailable } = {}) {
  if (!summary?.learning?.items) return null;
  const assessedItems = Object.entries(summary.learning.items)
    .filter(([,item])=>item.performance?.assessable === true);
  let evaluated, applicable, numerical, scope;
  if (assessedItems.length) {
    if (!itemResultsAvailable) return null;
    scope = "items";
    applicable = assessedItems.length;
    evaluated = 0;
    numerical = [];
    for (const [id,item] of assessedItems) {
      // Latest released grades only. A qualitative graded outcome counts as evaluated
      // but never adds fictitious points to the weighted result.
      if (summary.itemScoresById?.[id]?.status !== "graded") continue;
      evaluated++;
      numerical.push(item.performance);
    }
  } else if (summary.activityPerformance?.assessable === true) {
    if (!activityResultsAvailable) return null;
    scope = "activity";
    applicable = 1;
    evaluated = PUBLISHED_ACTIVITY.has(summary.activityEvaluationStatus) ? 1 : 0;
    numerical = evaluated ? [summary.activityPerformance] : [];
  } else {
    return {scope:"unknown"};
  }
  return {
    scope, evaluated, applicable,
    percent: Math.round(evaluated / applicable * 1000) / 10,
    weighted: aggregatePerformance(numerical),
  };
}
