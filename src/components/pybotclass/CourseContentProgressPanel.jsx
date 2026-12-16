import { useEffect, useMemo, useRef, useState } from "react";
import AssessmentCoverageSummary from "./AssessmentCoverageSummary.jsx";
import { deriveAssessmentCoverage } from "../../platform/assessmentCoverage.js";
import CourseActivityProgressMatrix from "./CourseActivityProgressMatrix.jsx";
import { nextTeacherReviewStep } from "../../platform/teacherReviewStep.js";
import AssignedProgressBySection from "./AssignedProgressBySection.jsx";
import AssignedProgressByType from "./AssignedProgressByType.jsx";
import { Link } from "react-router-dom";
import { fetchActivityProgressAudience, selectActivityProgressStudents } from "../../platform/activityAudience.js";
import { buildAssignedProgressCsv, downloadAssignedProgressCsv } from "../../platform/assignedProgressCsv.js";
import { buildTeacherActivityTimeCsv, deriveTeacherActivityTimes, formatTeacherActivityTime } from "../../platform/teacherActivityTimeCsv.js";
import { deriveAssignedProgressBySection, deriveAssignedProgressMetrics } from "../../platform/assignedProgressMetrics.js";
import { listSnapshotItems } from "../../platform/activityItemProgress.js";
import {
  buildStudentActivityLearningSummaries,
  fetchCourseLearningStatusOverview,
  formatEngagementDisplay,
  formatPerformanceDisplay,
  formatProgressDisplay,
} from "../../platform/learningStatus.js";
import {
  PbcLoading,
  PbcSection,
} from "./PyBotClassUi.jsx";

/**
 * Teacher overview: Progress · Active time · Performance (Point 6).
 * Drill-down: activity → student → unit/lesson/item.
 */
export default function CourseContentProgressPanel({ courseId, courseTitle, allowTeacherTools = false }) {
  const [overview, setOverview] = useState(null);
  const [consultedAt, setConsultedAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [selectedActivityId, setSelectedActivityId] = useState("");
  const [audienceResult, setAudienceResult] = useState(null);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const detailHeading = useRef(null);
  const matrixDetail = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!courseId) return;
      setLoading(true);
      setErr("");
      const { overview: data, error, missingMigration } = await fetchCourseLearningStatusOverview(
        courseId,
      );
      if (cancelled) return;
      if (missingMigration) {
        setOverview(null);
        setErr("");
        setLoading(false);
        return;
      }
      if (error) setErr(error);
      else {
        setOverview(data);
        setConsultedAt(new Date());
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  const activities = useMemo(() => {
    const rows = overview?.activities || [];
    return rows.filter((a) => listSnapshotItems(a.content_snapshot).length > 0);
  }, [overview]);

  const students = overview?.students || [];

  const selectedActivity = activities.find((a) => a.id === selectedActivityId) || activities[0];

  useEffect(() => {
    if (!selectedActivityId && activities[0]?.id) {
      setSelectedActivityId(activities[0].id);
    }
  }, [activities, selectedActivityId]);

  const activityId = selectedActivity?.id;
  const audience = audienceResult?.courseId === courseId && audienceResult?.activityId === activityId
    ? audienceResult.value : null;
  const audienceAvailable = audience && audience.scope !== "unknown";

  useEffect(() => {
    if (!courseId || !activityId) return;
    let active = true;
    setAudienceResult(null);
    fetchActivityProgressAudience(courseId, activityId).then((value) => {
      if (active) setAudienceResult({ courseId, activityId, value });
    });
    return () => { active = false; };
  }, [courseId, activityId]);

  const studentSummaries = useMemo(() => {
    if (!selectedActivity || !audienceAvailable) return [];
    const engagementAvailable =
      overview?.missingLearningStatusRpc !== true && overview?.engagementUnavailable !== true;
    return buildStudentActivityLearningSummaries({
      activity: selectedActivity,
      students: selectActivityProgressStudents(students, audience),
      progressRows: overview?.progress || [],
      engagementRows: overview?.engagement || [],
      submissionRows: overview?.submissions || [],
      itemSubmissionRows: overview?.item_submissions || [],
      engagementAvailable,
    });
  }, [selectedActivity, students, overview, audience, audienceAvailable]);

  const timeRows=useMemo(()=>deriveTeacherActivityTimes({
    overview, activity:selectedActivity, students:studentSummaries.map(s=>s.student),
    audience, courseId, teacher:allowTeacherTools,
  }),[overview,selectedActivity,studentSummaries,audience,courseId,allowTeacherTools]);
  const timeByStudent=useMemo(()=>new Map((timeRows || []).map(row=>[row.studentId,row])),[timeRows]);
  const canExportTime=Boolean(consultedAt && timeRows?.some(row=>row.state==="recorded"));
  function downloadTime() {
    if(!canExportTime)return;
    const now=new Date();
    downloadAssignedProgressCsv(buildTeacherActivityTimeCsv({
      rows:timeRows,courseTitle,activityTitle:selectedActivity.title,consultedAt,generatedAt:now,
    }),now,"pyclass-tiempo-activo-actividad");
  }
  const drillStudent = studentSummaries.find((s) => s.student.user_id === selectedStudentId);
  useEffect(() => {
    const target = matrixDetail.current;
    if (target && target.id === selectedActivity?.id && target.studentId === drillStudent?.student.user_id) {
      detailHeading.current?.focus();
      matrixDetail.current = null;
    }
  }, [selectedActivity, drillStudent]);
  const assignedMetrics = useMemo(() => drillStudent
    ? deriveAssignedProgressMetrics(listSnapshotItems(selectedActivity.content_snapshot), drillStudent.learning.items)
    : null, [drillStudent, selectedActivity]);

  const sectionProgress = useMemo(()=>assignedMetrics && drillStudent
    ? deriveAssignedProgressBySection(listSnapshotItems(selectedActivity.content_snapshot),drillStudent.learning.items)
    : null,[assignedMetrics,drillStudent,selectedActivity]);
  const assessmentCoverage = useMemo(() => deriveAssessmentCoverage(drillStudent, {
    itemResultsAvailable: overview?.missingLearningStatusRpc !== true && Array.isArray(overview?.item_submissions),
    activityResultsAvailable: overview?.missingLearningStatusRpc !== true && Array.isArray(overview?.submissions),
  }), [drillStudent, overview]);

  const canExport = Boolean(audienceAvailable && studentSummaries.length && Array.isArray(overview?.progress));
  function downloadProgress() {
    if (!canExport) return;
    const now = new Date();
    const csv = buildAssignedProgressCsv({
      courseTitle, activityTitle: selectedActivity.title, consultedAt, generatedAt: now,
      snapshotItems: listSnapshotItems(selectedActivity.content_snapshot),
      summaries: studentSummaries,
    });
    downloadAssignedProgressCsv(csv, now);
  }

  const verifiedOverview = allowTeacherTools && overview?.ok === true && overview.course_id === courseId
    && !overview.missingLearningStatusRpc && Array.isArray(overview.activities) && Array.isArray(overview.students);
  const step = allowTeacherTools && selectedActivity && ["task","exercise"].includes(selectedActivity.activity_kind)
    ? nextTeacherReviewStep({verifiedOverview, activity:selectedActivity, students, audience, submissions:overview?.submissions})
    : null;

  if (loading) return <PbcLoading label="Cargando progreso…" />;
  if (err) return <p className="pbc-alert pbc-alert--error">{err}</p>;
  if (!activities.length) {
    return (
      <PbcSection
        title="Progreso de contenido"
        description="Progreso, tiempo activo y rendimiento (dimensiones independientes)."
      >
        <div className="pbc-content-progress-empty">
          <p className="pbc-content-progress-empty__title">{"Sin asignaciones con ítems"}</p>
          <p className="pbc-content-progress-empty__desc">
            {"Las asignaciones nuevas de Contenido con ítems mostrarán el progreso aquí."}
          </p>
        </div>
      </PbcSection>
    );
  }

  return (
    <PbcSection
      title="Progreso de contenido"
      description="Progreso · Tiempo activo · Rendimiento (no se infieren entre sí)."
    >
      <div className="pbc-form-grid" style={{ marginBottom: "0.75rem" }}>
        <div>
          <label className="auth-org-label" htmlFor="ccp-activity">
            Actividad
          </label>
          <select
            id="ccp-activity"
            className="auth-org-input auth-org-input--block"
            value={selectedActivity?.id || ""}
            onChange={(e) => {
              matrixDetail.current = null;
              setSelectedActivityId(e.target.value);
              setSelectedStudentId("");
            }}
          >
            {activities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {selectedActivity ? (
        <p className="auth-card__muted" style={{ marginTop: 0 }}>
          Promedio de progreso obligatorio:{" "}
          <strong>
            {(() => {
              const withReq = studentSummaries.filter(
                (s) => !s.learning.content.progress.emptyRequired,
              );
              if (!withReq.length) return "—";
              const avg =
                withReq.reduce((sum, s) => sum + (s.learning.content.progress.percent || 0), 0) /
                withReq.length;
              return `${Math.round(avg * 10) / 10}%`;
            })()}
          </strong>
          {" · "}
          <Link className="pbc-btn pbc-btn--ghost pbc-btn--sm" to={`/actividad/${selectedActivity.id}`}>
            Abrir actividad
          </Link>
          {canExport && (
            <>
              {" "}
              <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={downloadProgress}>
                Descargar informe CSV
              </button>
            </>
          )}
        </p>
      ) : null}

      {canExportTime ? <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={downloadTime}>
        Descargar tiempo activo (CSV)
      </button> : null}

      {step ? <details className="pbc-teacher-review-step">
        <summary>Qué revisar en esta actividad</summary>
        {step.state === "verified" ? <div className="pbc-stack">
          <p className="auth-card__muted">
            Alumnos asignados: <strong>{step.eligible}</strong> · Para corregir: <strong>{step.awaiting}</strong> · Con revisión solicitada: <strong>{step.revisions}</strong>
          </p>
          <p>{step.action === "grade"
            ? "Empezá por corregir las entregas que ya recibiste."
            : step.action === "follow_up"
              ? "Revisá si el próximo paso está claro en las devoluciones que pedían cambios."
              : "No hay entregas registradas para corregir ni revisiones solicitadas en esta actividad."}</p>
          {step.action !== "nothing_pending" ? <Link
            className="pbc-btn pbc-btn--ghost pbc-btn--sm"
            to={`/dashboard/classes/${encodeURIComponent(courseId)}?tab=entregas`}>
            Abrir Entregas
          </Link> : null}
        </div> : <p className="auth-card__muted">{step.state === "none_assigned"
          ? "Esta actividad no tiene alumnos asignados en el curso."
          : !audience ? "Comprobando las entregas y a quiénes se asignó…"
            : "No se pudo verificar el estado de las entregas para esta actividad."}</p>}
      </details> : null}

      <CourseActivityProgressMatrix
        courseId={courseId} courseTitle={courseTitle} consultedAt={consultedAt}
        verifiedOverview={verifiedOverview && Array.isArray(overview.progress)}
        activities={activities} students={students} progressRows={overview?.progress}
        onOpenDetail={(id, studentId) => {
          if (selectedActivity?.id === id && drillStudent?.student.user_id === studentId) {
            detailHeading.current?.focus();
            return;
          }
          matrixDetail.current = { id, studentId };
          setSelectedActivityId(id);
          setSelectedStudentId(studentId);
        }}
      />

      {!audience ? (
        <p className="auth-card__muted" role="status">Comprobando a quiénes se asignó…</p>
      ) : !audienceAvailable ? (
        <p className="auth-card__muted" role="status">Progreso no disponible: no se pudo confirmar a quiénes se asignó.</p>
      ) : !studentSummaries.length ? (
        <p className="auth-card__muted">No hay alumnos asignados en el curso.</p>
      ) : (
      <div className="pbc-table-wrap">
        <table className="pbc-table">
          <thead>
            <tr>
              <th>{"Alumno"}</th>
              <th>{"Progreso obligatorio"}</th>
              <th>{"Tiempo activo"}</th>
              <th>{"Rendimiento"}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {studentSummaries.map(({ student, learning }) => (
              <tr key={student.user_id}>
                <td>{student.name}</td>
                <td>
                  {learning.content.progress.emptyRequired
                    ? "—"
                    : `${formatProgressDisplay(learning.content.progress)} (${learning.content.progress.completed}/${learning.content.progress.total})`}
                </td>
                <td>{allowTeacherTools?formatTeacherActivityTime(timeByStudent.get(student.user_id)):formatEngagementDisplay(learning.content.engagement)}</td>
                <td>{formatPerformanceDisplay(learning.content.performance)}</td>
                <td>
                  <button
                    type="button"
                    className="pbc-btn pbc-btn--ghost pbc-btn--sm"
                    onClick={() => setSelectedStudentId(student.user_id)}
                  >
                    {"Detalle"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {drillStudent ? (
        <div className="pbc-stack" style={{ marginTop: "1rem" }}>
          <h3 className="pbc-section__title" ref={detailHeading} tabIndex={-1}>
            Detalle: {drillStudent.student.name}
            <button
              type="button"
              className="pbc-btn pbc-btn--ghost pbc-btn--sm"
              style={{ marginLeft: "0.5rem" }}
              onClick={() => setSelectedStudentId("")}
            >
              Cerrar
            </button>
          </h3>
          <p className="auth-card__muted" style={{ marginTop: 0 }}>
            Tiempo activo {allowTeacherTools?formatTeacherActivityTime(timeByStudent.get(drillStudent.student.user_id)):formatEngagementDisplay(drillStudent.learning.content.engagement)}
          </p>
          <AssessmentCoverageSummary result={assessmentCoverage} />
          {assignedMetrics ? (
            <dl className="auth-card__muted" style={{ margin: 0, display: "flex", gap: "0.5rem 1.5rem", flexWrap: "wrap" }}>
              {[
                ["Contenido habilitado", assignedMetrics.enabled],
                ["Obligatorio", assignedMetrics.required],
                ["Opcional", assignedMetrics.optional],
              ].map(([label, metric]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd style={{ margin: 0 }}><strong>
                    {metric.percent === null ? "No aplica" : `${metric.completed}/${metric.total} · ${metric.percent}%`}
                  </strong></dd>
                </div>
              ))}
            </dl>
          ) : <p className="auth-card__muted">Desglose de contenido no disponible.</p>}
          <AssignedProgressByType byType={assignedMetrics?.byType} />
          <AssignedProgressBySection sections={sectionProgress} />
          {Object.values(drillStudent.learning.units).map((u) => (
            <div key={u.unitId || "u"} className="pbc-content-reader__unit">
              <strong>
                {u.unitTitle || "Unidad"}
                {" — "}
                Progreso obligatorio {formatProgressDisplay(u.progress)}
                {" · "}
                {formatEngagementDisplay(u.engagement)}
                {" · "}
                Rendimiento {formatPerformanceDisplay(u.performance)}
              </strong>
              <ul className="pbc-content-reader__lesson-list">
                {Object.values(drillStudent.learning.lessons)
                  .filter((l) => (l.unitId || null) === (u.unitId || null))
                  .map((l) => (
                    <li key={l.lessonId || l.lessonTitle}>
                      <span>
                        {l.lessonTitle || "Lección"}
                        {" — "}
                        Progreso obligatorio {formatProgressDisplay(l.progress)}
                        {" · "}
                        {formatEngagementDisplay(l.engagement)}
                        {" · "}
                        Rendimiento {formatPerformanceDisplay(l.performance)}
                      </span>
                      <ul>
                        {Object.values(drillStudent.learning.items)
                          .filter((it) => it.lessonId === l.lessonId)
                          .map((it) => (
                            <li key={it.snapshotItemId}>
                              {it.title || it.snapshotItemId} · {it.type}
                              {" · "}
                              {it.progress.status}
                              {it.progress.required === false ? " (opcional)" : ""}
                              {" · "}
                              {formatEngagementDisplay(it.engagement)}
                              {" · "}
                              Rendimiento {formatPerformanceDisplay(it.performance)}
                            </li>
                          ))}
                      </ul>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
    </PbcSection>
  );
}
