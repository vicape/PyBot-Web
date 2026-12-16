import { ASSIGNED_PROGRESS_TYPES, deriveAssignedProgressMetrics, listAssignedProgressTypes } from "./assignedProgressMetrics.js";

const COLUMNS = [
  ["enabled", "Habilitado"], ["required", "Obligatorio"], ["optional", "Opcional"],
  ...ASSIGNED_PROGRESS_TYPES,
];

export function spreadsheetCell(value) {
  if (value == null) return "";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  let text = String(value).replace(/[\r\n\t\u0000-\u001F\u007F]+/g, " ");
  if (/^[\p{White_Space}\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]*[=+@\-＝＋＠－]/u.test(text)) {
    text = "'" + text;
  }
  return '"' + text.replaceAll('"', '""') + '"';
}

export function studentLabel(student, index) {
  const name = typeof student?.name === "string" ? student.name.trim() : "";
  const emailPrefix = typeof student?.email === "string" ? student.email.trim().split("@")[0] : "";
  const syntheticLabel = `Alumno ${index + 1}`;
  if (!name || /[^\s@]+@[^\s@]+/.test(name) ||
      name.toLocaleLowerCase() === emailPrefix.toLocaleLowerCase()) return syntheticLabel;
  return name;
}

/** summaries are the panel's already-authorized, filtered rows. No I/O. */
export function buildAssignedProgressCsv({
  courseTitle, activityTitle, snapshotItems, summaries, generatedAt = new Date(), consultedAt,
} = {}) {
  if (!Array.isArray(snapshotItems) || !snapshotItems.length ||
      !Array.isArray(summaries) || !summaries.length) return null;
  const header = ["Alumno", "Curso", "Actividad", "Período", "Generado (UTC)", "Datos consultados (UTC)", "Límite del informe",
    ...COLUMNS.flatMap(([, label]) => [`${label}: completados`, `${label}: total`, `${label}: porcentaje`])];
  const records = summaries.map(({student, learning}, index) => {
    const metrics = deriveAssignedProgressMetrics(snapshotItems, learning?.items);
    const byType = new Map(listAssignedProgressTypes(metrics?.byType).map(({ id, metric }) => [id, metric]));
    return [studentLabel(student, index), courseTitle || "Curso", activityTitle || "Actividad",
      "Acumulado de la actividad; sin filtro de fechas", generatedAt.toISOString(), consultedAt?.toISOString(),
      metrics ? "Solo progreso de ítems asignados; no incluye notas ni historial" : "Datos de progreso no disponibles",
      ...COLUMNS.flatMap(([key]) => {
        const metric = metrics?.[key] || byType.get(key);
        return metric?.total > 0 ? [metric.completed, metric.total, metric.percent] : [null, null, null];
      })];
  });
  return "\uFEFF" + [header, ...records].map(row => row.map(spreadsheetCell).join(",")).join("\r\n") + "\r\n";
}

export function downloadAssignedProgressCsv(csv, date = new Date(), filenamePrefix = "pyclass-progreso-actividad") {
  if (!csv) return;
  const url = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${filenamePrefix}-${date.toISOString().slice(0, 10)}.csv`;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
}
