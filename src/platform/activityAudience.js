import { getSupabase } from "../supabaseClient.js";

const UNKNOWN = Object.freeze({ scope: "unknown" });

/** Resolve the audience for an activity already returned by the course overview.
 * Do not interpret an empty RLS-filtered list as a course-wide assignment. */
export async function fetchActivityProgressAudience(courseId, activityId, sb = getSupabase()) {
  if (!sb || !courseId || !activityId) return UNKNOWN;
  try {
    const mode = await sb.rpc("activity_has_assignees", { p_activity_id: activityId });
    if (mode.error || typeof mode.data !== "boolean") return UNKNOWN;
    if (!mode.data) return { scope: "all" };

    // The assignee SELECT policy gives the full view to course teachers.
    // A caller with only their own row must not mistake RLS count for a total.
    const role = await sb.rpc("is_course_teacher", { p_course_id: courseId });
    if (role.error || role.data !== true) return UNKNOWN;
    const { data, count, error } = await sb
      .from("activity_assignees")
      .select("user_id", { count: "exact" })
      .eq("activity_id", activityId);
    if (error || !Array.isArray(data) || !Number.isSafeInteger(count) ||
        count <= 0 || data.length !== count ||
        data.some((row) => typeof row?.user_id !== "string" || !row.user_id)) return UNKNOWN;

    const ids = new Set(data.map((row) => row.user_id));
    if (ids.size !== count) return UNKNOWN;
    return { scope: "subset", ids };
  } catch {
    return UNKNOWN;
  }
}

/** Intersect the verified audience with the roster returned by the overview. */
export function selectActivityProgressStudents(students, audience) {
  if (audience?.scope === "all") return students;
  if (audience?.scope !== "subset") return [];
  return students.filter((student) => audience.ids.has(student.user_id));
}
