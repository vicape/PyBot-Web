import { getSupabase } from "../supabaseClient.js";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 50;
const empty = (error) => ({ rows: [], next: null, error });

export async function fetchPreviewUsers({ query = "", after = null } = {}, client = getSupabase()) {
  if (!client || (after && !uuid.test(after))) return empty("No se puede consultar cuentas.");
  const { data, error } = await client.rpc("admin_preview_course_users", {
    p_query: String(query ?? "").trim().slice(0,120),
    p_after: after,
  });
  if (error) return empty(error.message);
  const rows = (data || []).slice(0,30);
  return { rows, next: data?.length > 30 ? rows.at(-1).id : null, error: null };
}

async function readPage(client, functionName, parameters, offset) {
  if (!client || !Number.isSafeInteger(offset) || offset < 0) return empty("Vista de cursos no disponible.");
  const { data, error } = await client.rpc(functionName, parameters).range(offset, offset + PAGE_SIZE);
  if (error) return empty(error.message);
  return { rows: (data || []).slice(0,PAGE_SIZE), next: data?.length > PAGE_SIZE ? offset+PAGE_SIZE : null, error: null };
}

export async function fetchPreviewCourses(subject, offset = 0, client = getSupabase()) {
  if (!uuid.test(subject || "")) return empty("Elegí una cuenta válida.");
  return readPage(client, "admin_preview_user_courses", { p_subject:subject }, offset);
}

export async function fetchPreviewActivities(subject, course, offset = 0, client = getSupabase()) {
  if (!uuid.test(subject || "") || !uuid.test(course || "")) return empty("No se encontró el curso.");
  return readPage(client, "admin_preview_user_course_activities", { p_subject:subject, p_course:course }, offset);
}

export async function fetchPreviewActivity(subject, course, activity, client = getSupabase()) {
  if (!client || ![subject,course,activity].every((id)=>uuid.test(id || ""))) {
    return { row:null, error:"Actividad no disponible." };
  }
  const { data,error } = await client.rpc("admin_preview_user_course_activities", {
    p_subject:subject,p_course:course,p_activity:activity,
  }).maybeSingle();
  return { row:data || null, error:error?.message || (data ? null : "Esta actividad no está visible para la cuenta.") };
}
