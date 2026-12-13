import { academicEditSpec, academicEditValues } from "./adminAcademicEdit.js";
import { getSupabase } from "../supabaseClient.js";
import { slugifyOrganizationName } from "../slugify.js";
import { updateCourseActivity } from "./courseActivityApi.js";

const LIMIT = 500;

function sb() {
  const client = getSupabase();
  if (!client) return { client: null, error: "no_client" };
  return { client, error: null };
}

export async function fetchAdminUsageSessions() {
  const { client, error } = sb();
  if (error) return { rows: [], error };

  const { data, error: e } = await client
    .from("usage_sessions")
    .select(
      "id, started_at, last_seen_at, ended_at, duration_seconds, is_authenticated, ip, ip_prefix, country, city, browser, os, landing_path, user_id",
    )
    .order("started_at", { ascending: false })
    .limit(LIMIT);

  return { rows: data ?? [], error: e?.message ?? null };
}

export async function deleteAdminUsageSession(sessionId) {
  const { client, error } = sb();
  if (error) return { ok: false, error };
  const { data, error: e } = await client.rpc("admin_delete_usage_session", {
    p_session_id: sessionId,
  });
  if (e) return { ok: false, error: e.message };
  if (!data?.ok) return { ok: false, error: data?.error || "delete_failed" };
  return { ok: true, error: null };
}

export async function deleteAdminUserTelemetry(userId) {
  const { client, error } = sb();
  if (error) return { ok: false, error };
  const { data, error: e } = await client.rpc("admin_delete_user_telemetry", {
    p_user_id: userId,
  });
  if (e) return { ok: false, error: e.message };
  if (!data?.ok) return { ok: false, error: data?.error || "delete_failed" };
  return { ok: true, deleted: data.deleted ?? 0, error: null };
}

export async function fetchAdminProfiles() {
  const { client, error } = sb();
  if (error) return { rows: [], error };

  const { data, error: e } = await client
    .from("profiles")
    .select("id, email, display_name, preferred_role, is_super_admin, created_at")
    .order("created_at", { ascending: false })
    .limit(LIMIT);

  return { rows: data ?? [], error: e?.message ?? null };
}

export async function updateAdminProfile(id, patch) {
  const { client, error } = sb();
  if (error) return { ok: false, error };

  const body = {};
  if (patch.display_name != null) body.display_name = String(patch.display_name).trim();
  if (patch.preferred_role === "teacher" || patch.preferred_role === "student") {
    body.preferred_role = patch.preferred_role;
  }
  if (typeof patch.is_super_admin === "boolean") body.is_super_admin = patch.is_super_admin;

  const { error: e } = await client.from("profiles").update(body).eq("id", id);
  return { ok: !e, error: e?.message ?? null };
}

export async function fetchAdminOrganizations() {
  const { client, error } = sb();
  if (error) return { rows: [], error };

  const { data, error: e } = await client
    .from("organizations")
    .select("id, name, slug, created_by, created_at")
    .order("created_at", { ascending: false })
    .limit(LIMIT);

  return { rows: data ?? [], error: e?.message ?? null };
}

export async function createAdminOrganization({ name, slug, createdBy }) {
  const { client, error } = sb();
  if (error) return { row: null, error };
  const n = String(name ?? "").trim();
  if (!n) return { row: null, error: "Nombre requerido" };

  let s = String(slug ?? "").trim() || slugifyOrganizationName(n);
  for (let i = 0; i < 8; i++) {
    const { data, error: e } = await client
      .from("organizations")
      .insert({ name: n, slug: s, created_by: createdBy })
      .select("id, name, slug, created_at")
      .maybeSingle();
    if (!e && data) return { row: data, error: null };
    if (e?.code === "23505") {
      s = `${slugifyOrganizationName(n)}-${Math.random().toString(36).slice(2, 7)}`;
      continue;
    }
    return { row: null, error: e?.message ?? "Error al crear colegio" };
  }
  return { row: null, error: "No hay slug disponible" };
}

export async function updateAdminOrganization(id, patch) {
  const { client, error } = sb();
  if (error) return { ok: false, error };

  const body = {};
  if (patch.name != null) body.name = String(patch.name).trim();
  if (patch.slug != null) body.slug = String(patch.slug).trim();

  const { error: e } = await client.from("organizations").update(body).eq("id", id);
  return { ok: !e, error: e?.message ?? null };
}

export async function deleteAdminOrganization(id) {
  const { client, error } = sb();
  if (error) return { ok: false, error };
  const { error: e } = await client.from("organizations").delete().eq("id", id);
  return { ok: !e, error: e?.message ?? null };
}

export async function fetchAdminCourses() {
  const { client, error } = sb();
  if (error) return { rows: [], error };

  const { data, error: e } = await client
    .from("courses")
    .select("id, org_id, title, slug, classroom_course_id, created_by, created_at")
    .order("created_at", { ascending: false })
    .limit(LIMIT);

  return { rows: data ?? [], error: e?.message ?? null };
}

export async function createAdminCourse({ orgId, title, slug, createdBy }) {
  const { client, error } = sb();
  if (error) return { row: null, error };
  const t = String(title ?? "").trim();
  if (!orgId || !t) return { row: null, error: "Colegio y título requeridos" };

  const payload = { org_id: orgId, title: t, created_by: createdBy };
  if (slug?.trim()) payload.slug = slug.trim();

  const { data, error: e } = await client
    .from("courses")
    .insert(payload)
    .select("id, org_id, title, slug, created_at")
    .maybeSingle();

  return { row: data, error: e?.message ?? null };
}

export async function updateAdminCourse(id, patch) {
  const { client, error } = sb();
  if (error) return { ok: false, error };

  const body = {};
  if (patch.title != null) body.title = String(patch.title).trim();
  if (patch.slug != null) body.slug = String(patch.slug).trim() || null;
  if (patch.org_id) body.org_id = patch.org_id;

  const { error: e } = await client.from("courses").update(body).eq("id", id);
  return { ok: !e, error: e?.message ?? null };
}

export async function deleteAdminCourse(id) {
  const { client, error } = sb();
  if (error) return { ok: false, error };
  const { error: e } = await client.from("courses").delete().eq("id", id);
  return { ok: !e, error: e?.message ?? null };
}

export async function fetchAdminActivities() {
  const { client, error } = sb();
  if (error) return { rows: [], error };

  const { data, error: e } = await client
    .from("activities")
    .select("id, course_id, title, description, starter_code, pybot_lesson_id, created_by, created_at")
    .order("created_at", { ascending: false })
    .limit(LIMIT);

  return { rows: data ?? [], error: e?.message ?? null };
}

export async function createAdminActivity({
  courseId,
  title,
  starterCode,
  description,
  pybotLessonId,
  createdBy,
}) {
  const { client, error } = sb();
  if (error) return { row: null, error };
  const t = String(title ?? "").trim();
  if (!courseId || !t) return { row: null, error: "Curso y título requeridos" };

  const { data, error: e } = await client
    .from("activities")
    .insert({
      course_id: courseId,
      title: t,
      starter_code: starterCode ?? "",
      description: description ?? "",
      pybot_lesson_id: pybotLessonId?.trim() || null,
      created_by: createdBy,
    })
    .select("id, course_id, title, description, starter_code, pybot_lesson_id, created_at")
    .maybeSingle();

  return { row: data, error: e?.message ?? null };
}

export async function updateAdminActivity(id, patch) {
  const { client, error } = sb();
  if (error) return { ok: false, error };

  return updateCourseActivity(client, id, {
    title: patch.title,
    description: patch.description,
    pybotLessonId: patch.pybot_lesson_id,
    starterCode: patch.starter_code,
    courseId: patch.course_id,
  });
}

export async function deleteAdminActivity(id) {
  const { client, error } = sb();
  if (error) return { ok: false, error };
  const { error: e } = await client.from("activities").delete().eq("id", id);
  return { ok: !e, error: e?.message ?? null };
}

export async function fetchAdminOrgMembers() {
  const { client, error } = sb();
  if (error) return { rows: [], error };

  const { data, error: e } = await client
    .from("organization_members")
    .select("org_id, user_id, role, created_at")
    .order("created_at", { ascending: false })
    .limit(LIMIT);

  return { rows: data ?? [], error: e?.message ?? null };
}

export async function findProfileIdByEmail(email) {
  const { client, error } = sb();
  if (error) return { userId: null, error };

  const { data, error: e } = await client.rpc("find_profile_by_email", {
    p_email: String(email ?? "").trim().toLowerCase(),
  });
  if (e) return { userId: null, error: e.message };
  const row = Array.isArray(data) ? data[0] : data;
  return { userId: row?.id ?? null, error: row?.id ? null : "Usuario no encontrado (debe haber entrado al menos una vez)" };
}

export async function createAdminOrgMember({ orgId, userId, role }) {
  const { client, error } = sb();
  if (error) return { ok: false, error };
  if (!orgId || !userId || !role) return { ok: false, error: "Datos incompletos" };

  const { error: e } = await client
    .from("organization_members")
    .upsert({ org_id: orgId, user_id: userId, role }, { onConflict: "org_id,user_id" });

  return { ok: !e, error: e?.message ?? null };
}

export async function updateAdminOrgMember({ orgId, userId, role }) {
  const { client, error } = sb();
  if (error) return { ok: false, error };

  const { error: e } = await client
    .from("organization_members")
    .update({ role })
    .eq("org_id", orgId)
    .eq("user_id", userId);

  return { ok: !e, error: e?.message ?? null };
}

export async function deleteAdminOrgMember({ orgId, userId }) {
  const { client, error } = sb();
  if (error) return { ok: false, error };

  const { error: e } = await client
    .from("organization_members")
    .delete()
    .eq("org_id", orgId)
    .eq("user_id", userId);

  return { ok: !e, error: e?.message ?? null };
}

export async function fetchAdminCourseMembers() {
  const { client, error } = sb();
  if (error) return { rows: [], error };

  const { data, error: e } = await client
    .from("course_members")
    .select("course_id, user_id, role, source, created_at")
    .order("created_at", { ascending: false })
    .limit(LIMIT);

  return { rows: data ?? [], error: e?.message ?? null };
}

export async function createAdminCourseMember({ courseId, userId, role }) {
  const { client, error } = sb();
  if (error) return { ok: false, error };

  const { error: e } = await client.from("course_members").upsert(
    { course_id: courseId, user_id: userId, role, source: "manual" },
    { onConflict: "course_id,user_id" },
  );

  return { ok: !e, error: e?.message ?? null };
}

export async function deleteAdminCourseMember({ courseId, userId }) {
  const { client, error } = sb();
  if (error) return { ok: false, error };

  const { error: e } = await client
    .from("course_members")
    .delete()
    .eq("course_id", courseId)
    .eq("user_id", userId);

  return { ok: !e, error: e?.message ?? null };
}

// Deliberately separate from the existing admin CRUD and each user's personal lists.
const ADMIN_ACADEMIC_PAGE_SIZE = 50;
const academicUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const academicLists = {
  courses: ["courses", "id,title,org_id,created_by", null, null, "created_by"],
  institutions: ["organizations", "id,name,slug,created_by", null, null, "created_by"],
  institutionCourses: ["courses", "id,title,org_id,created_by", "org_id", null, "created_by"],
  community: ["learning_contents", "id,title,description,visibility,status,owner_id,original_creator_id", null, null, "owner_id"],
  contents: ["learning_contents", "id,title,description,visibility,status,owner_id,original_creator_id", null, null, "owner_id"],
  rubrics: ["rubric_templates", "id,name,description,scoring_mode,owner_id", null, null, "owner_id"],
  units: ["content_units", "id,title,description,position", "content_id", "position"],
  lessons: ["content_lessons", "id,title,description,position,parent_lesson_id,item_type", "unit_id", "position"],
  items: ["content_items", "id,title,type,position", "lesson_id", "position"],
  blocks: ["lesson_blocks", "id,title,block_type,position", "lesson_id", "position"],
  activities: ["activities", "id,title,description,created_by", "course_id", null, "created_by"],
  activityRubrics: ["activity_rubrics", "id,activity_id,scoring_mode", "activity_id"],
  activityCriteria: ["activity_rubric_criteria", "id,name,description,max_points,sort_order", "rubric_id", "sort_order"],
  activityLevels: ["activity_rubric_levels", "id,name,descriptor,points,sort_order", "criterion_id", "sort_order"],
  templateCriteria: ["rubric_template_criteria", "id,name,description,sort_order", "template_id", "sort_order"],
  templateLevels: ["rubric_template_levels", "id,name,descriptor,points,sort_order", "criterion_id", "sort_order"],
};
const academicDetails = {
  lesson: ["content_lessons", "id,document_json"],
  item: ["content_items", "id,content,config"],
  block: ["lesson_blocks", "id,content,starter_code"],
  activity: ["activities", "id,starter_code,pybot_lesson_id,max_points"],
  activityPreview: ["activities", "id,title,description,starter_code,content_lesson_id,content_snapshot"],
};

export async function fetchAdminAcademicPage(section, { parentId = null, cursor = null, authorId = null } = {}, client = getSupabase()) {
  const empty = (error) => ({ rows: [], nextCursor: null, error });
  if (!client) return empty("No hay conexión con la plataforma.");
  if (!Object.hasOwn(academicLists, section)) return empty("Sección desconocida.");
  const [table, columns, parent, order, owner] = academicLists[section];
  if ((parent && !academicUuid.test(parentId || "")) || (!parent && parentId != null)) return empty("Referencia no válida.");
  if (cursor !== null && (!academicUuid.test(cursor?.id || "") || (order && !Number.isSafeInteger(cursor.order)))) {
    return empty("Página no válida.");
  }
  if (authorId !== null && (!owner || parent || !academicUuid.test(authorId))) {
    return empty("Autor no válido.");
  }
  let query = client.from(table).select(columns);
  if (parent) query = query.eq(parent, parentId);
  const hasProvenance = table === "learning_contents";
  if (authorId !== null) {
    query = hasProvenance
      ? query.or(`original_creator_id.eq.${authorId},and(original_creator_id.is.null,owner_id.eq.${authorId})`)
      : query.eq(owner, authorId);
  }
  // The Community catalog never includes private, course-only, or draft materials.
  if (section === "community") query = query.eq("visibility", "community").eq("status", "published");
  if (order) query = query.order(order, { ascending: true });
  if (cursor) {
    query = order
      ? query.or(`${order}.gt.${cursor.order},and(${order}.eq.${cursor.order},id.gt.${cursor.id})`)
      : query.gt("id", cursor.id);
  }
  const { data, error } = await query.order("id", { ascending: true }).limit(ADMIN_ACADEMIC_PAGE_SIZE + 1);
  if (error) return empty(error.message);
  const rows = (data || []).slice(0, ADMIN_ACADEMIC_PAGE_SIZE);
  let owners = new Map();
  if (owner && rows.length) {
    const ownerIds = [...new Set(rows.flatMap((row) => hasProvenance ? [row[owner], row.original_creator_id] : [row[owner]]).filter(Boolean))];
    if (ownerIds.length) {
      const result = await client.from("profiles").select("id,display_name").in("id", ownerIds);
      if (result.error) return empty(result.error.message);
      owners = new Map((result.data || []).map((p) => [p.id, p.display_name]));
    }
  }
  const last = rows.at(-1);
  return {
    rows: owner ? rows.map((row) => {
      const name = owners.get(row[owner])?.trim();
      return {
        ...row,
        owner_name: name || row[owner] || "Sin propietario",
        author_name: (hasProvenance && row.original_creator_id ? owners.get(row.original_creator_id)?.trim() : name) || null,
      };
    }) : rows,
    nextCursor: data?.length > ADMIN_ACADEMIC_PAGE_SIZE ? { id: last.id, order: order ? last[order] : null } : null,
    error: null,
  };
}

export async function fetchAdminAcademicDetail(kind, id, client = getSupabase()) {
  if (!client || !Object.hasOwn(academicDetails, kind) || !academicUuid.test(id || "")) {
    return { row: null, error: "Detalle no disponible." };
  }
  const [table, columns] = academicDetails[kind];
  const { data, error } = await client.from(table).select(columns).eq("id", id).maybeSingle();
  return { row: data || null, error: error?.message || (data ? null : "No se encontró este recurso.") };
}

export async function fetchAdminAcademicEdit(section, id, client = getSupabase()) {
  const spec = academicEditSpec(section);
  if (!client || !spec || !academicUuid.test(id || "")) return { fields: null, error: "Recurso no disponible." };
  const [kind, table, columns] = spec;
  const { data, error } = await client.from(table).select(columns).eq("id", id).maybeSingle();
  return { fields: data ? academicEditValues(kind, data) : null, error: error?.message || (data ? null : "No se encontró el recurso.") };
}

export async function saveAdminAcademicEdit(section, id, expected, changes, client = getSupabase()) {
  const spec = academicEditSpec(section);
  if (!client || !spec || !academicUuid.test(id || "")) return { fields: null, error: "Recurso no disponible." };
  const { data, error } = await client.rpc("admin_edit_academic_record", {
    p_kind: spec[0],
    p_id: id,
    p_expected: expected,
    p_patch: changes,
  });
  return { fields: data ?? null, error: error?.message || (data ? null : "No se pudo confirmar el guardado.") };
}
