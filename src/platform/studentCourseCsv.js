import { spreadsheetCell } from "./assignedProgressCsv.js";

// Electronic export of the already-authorized course summary. No network I/O.
const CSV_COPY={
  es:["Curso","Tipo","Fecha límite (UTC)","Consultado (UTC)","Generado (UTC)","Alcance","Actividades asignadas al momento de la consulta. No incluye notas, devoluciones ni historial.","Ejercicio","Tarea","No disponible","Asignado para lectura"],
  en:["Course","Type","Due date (UTC)","Checked (UTC)","Generated (UTC)","Scope","Activities assigned at the time of the check. Excludes grades, feedback and history.","Exercise","Task","Unavailable","Assigned reading"],
  fr:["Cours","Type","Échéance (UTC)","Consulté (UTC)","Généré (UTC)","Périmètre","Activités assignées au moment de la consultation. Sans notes, commentaires ni historique.","Exercice","Tâche","Indisponible","Lecture assignée"],
  pt:["Curso","Tipo","Prazo (UTC)","Consultado (UTC)","Gerado (UTC)","Escopo","Atividades atribuídas no momento da consulta. Sem notas, devolutivas ou histórico.","Exercício","Tarefa","Indisponível","Leitura atribuída"],
  de:["Kurs","Typ","Abgabe (UTC)","Abgerufen (UTC)","Erstellt (UTC)","Umfang","Zum Abrufzeitpunkt zugewiesene Aktivitäten. Ohne Noten, Rückmeldungen und Verlauf.","Übung","Aufgabe","Nicht verfügbar","Zugewiesene Lektüre"],
};
const STATUS_KEYS={
  actionable:"pcStudentWorkspaceActionable", review:"pcStatusReviewRequested",
  awaiting:"pcWaitingGrade", evaluated:"pcStatusGraded", closed_pending:"pcStudentWorkspaceClosed",
};
export function buildStudentCourseCsv({workspace,courseTitle,lang,translate,generatedAt=new Date()}={}) {
  if (!workspace?.reportRows?.length||workspace.assigned!==workspace.reportRows.length
      || !workspace.consultedAt || typeof translate!=="function") return null;
  const [course,kind,due,checked,generated,scope,limit,exercise,task,unavailable,reading]=CSV_COPY[lang]||CSV_COPY.es;
  const header=[course,translate("pcActivity"),kind,translate("pcStatus"),due,checked,generated,scope];
  const records=workspace.reportRows.map(row=>[
    courseTitle||course,row.title,row.kind==="exercise"?exercise:row.kind==="task"?task:row.kind==="material"?translate("pcMaterial"):unavailable,
    row.status==="assigned_material"?reading:STATUS_KEYS[row.status]?translate(STATUS_KEYS[row.status]):unavailable,row.dueAt,workspace.consultedAt,generatedAt.toISOString(),limit,
  ]);
  return "\uFEFF"+[header,...records].map(row=>row.map(spreadsheetCell).join(",")).join("\r\n")+"\r\n";
}
