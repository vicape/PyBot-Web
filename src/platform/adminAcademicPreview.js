export const ACADEMIC_PREVIEW_MODES = Object.freeze({
  visitor: Object.freeze({
    label: "Visitante",
    description: "Vista de lectura. La visibilidad real del contenido no cambia.",
  }),
  student: Object.freeze({
    label: "Alumno",
    description: "Recorrido del curso y del material asignado, sin sesión de alumno, entregas ni progreso.",
  }),
  creator: Object.freeze({
    label: "Creador",
    description: "Estructura de origen, materiales y rúbricas. Solo SuperAdmin puede editar y guardar en el original.",
  }),
});

export function academicPreviewMode(value) {
  return Object.hasOwn(ACADEMIC_PREVIEW_MODES, value) ? value : "creator";
}

export function getAcademicVisibility(row) {
  if (row?.visibility === "community" && row.status === "published") return "Disponible en Comunidad";
  if (row?.visibility === "courses") return "Compartido con cursos, no público";
  if (row?.status === "draft") return "Borrador, no visible en Comunidad";
  return "Privado, no visible en Comunidad";
}

const SNAPSHOT_TYPES = new Set(["content", "unit", "lesson", "exercise", "task"]);
export function selectAdminActivityPreview(row) {
  const value = row?.content_snapshot;
  if (value && typeof value === "object" && !Array.isArray(value) && SNAPSHOT_TYPES.has(value.sourceType)) {
    return { kind: "snapshot", snapshot: value };
  }
  if (typeof row?.content_lesson_id === "string" && row.content_lesson_id) {
    return { kind: "lesson", id: row.content_lesson_id };
  }
  return { kind: "activity" };
}
