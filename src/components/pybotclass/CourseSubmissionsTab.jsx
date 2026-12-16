import { t } from "../../i18n.js";
import { useEffect, useMemo, useRef, useState } from "react";
import CourseSubmissionTimeline from "./CourseSubmissionTimeline.jsx";
import { Link } from "react-router-dom";
import { fetchCourseSubmissionOverview } from "../../platform/pybotClassApi.js";
import { reopenSubmissionForStudent } from "../../platform/activitySubmissions.js";
import {
  INBOX_FILTERS,
  deriveInboxFilterId,
  deriveSubmissionWindow,
  deriveTimeliness,
} from "../../platform/submissionWorkflow.js";
import {
  formatDateTime,
  localizeInboxFilters,
  submissionOverviewLabel,
  timelinessLabel,
} from "./pyclassI18n.js";
import {
  PbcAlert,
  PbcLoading,
  PbcSection,
  PbcSubTabs,
} from "./PyBotClassUi.jsx";

function statusPill(filterId) {
  const label = submissionOverviewLabel(filterId);
  if (filterId === "por_corregir" || filterId === "reentregadas") {
    return <span className="pbc-pill pbc-pill--warn">{label}</span>;
  }
  if (filterId === "revision_solicitada") {
    return <span className="pbc-pill pbc-pill--warn">{label}</span>;
  }
  if (filterId === "evaluadas" || filterId === "cerradas") {
    return <span className="pbc-pill pbc-pill--ok">{label}</span>;
  }
  return <span className="pbc-pill pbc-pill--muted">{label}</span>;
}

/**
 * Overview de entregas del curso.
 * La corrección vive solo en ActivityPage (código + nota + Classroom).
 */
export default function CourseSubmissionsTab({ courseId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("todas");
  const [busyId, setBusyId] = useState("");
  const [actionMsg, setActionMsg] = useState("");
  const [history, setHistory] = useState(null);
  const historyTrigger = useRef(null);
  const selectedHistory = history?.courseId === courseId ? history.row : null;

  const load = async () => {
    setLoading(true);
    const { rows: data, error } = await fetchCourseSubmissionOverview(courseId);
    setErr(error || "");
    setRows(data);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, [courseId]);

  const enriched = useMemo(
    () =>
      rows.map((r) => {
        const derivedStatus = deriveInboxFilterId(r);
        const late =
          r.is_late === true ||
          deriveTimeliness({
            submittedAt: r.submitted_at,
            dueAt: r.activity_due_at,
          }) === "tarde";
        const windowClosed =
          deriveSubmissionWindow({ closeAt: r.activity_close_at }) === "cerrada";
        return { ...r, derivedStatus, late, windowClosed };
      }),
    [rows],
  );

  const filtered = useMemo(() => {
    if (filter === "todas") return enriched;
    return enriched.filter((r) => r.derivedStatus === filter);
  }, [enriched, filter]);

  function closeHistory() {
    setHistory(null);
    historyTrigger.current?.focus();
  }

  const onReopenRow = async (r) => {
    const key = `${r.activity_id}:${r.student_user_id}`;
    setBusyId(key);
    setActionMsg("");
    const out = await reopenSubmissionForStudent(r.activity_id, r.student_user_id);
    setBusyId("");
    if (!out.ok) {
      setErr(out.error || t("pcReopenFail"));
      return;
    }
    setActionMsg(`${t("pcReopened")}: ${r.student_name} · ${r.activity_title}`);
    await load();
  };

  if (loading) return <PbcLoading label={t("pcLoadingSubmissions")} />;
  if (err) return <PbcAlert variant="error">{err}</PbcAlert>;

  return (
    <PbcSection title={t("pcCourseSubmissions")} description={`${filtered.length} ${t("pcRowsCurrentFilter")}`}>
      {actionMsg ? <PbcAlert variant="info">{actionMsg}</PbcAlert> : null}
      <PbcSubTabs tabs={localizeInboxFilters(INBOX_FILTERS)} active={filter} onChange={(value)=>{setFilter(value);setHistory(null);}} />

      {filtered.length === 0 ? (
        <p className="pbc-muted">{t("pcNoSubmissionsFilter")}</p>
      ) : (
        <div className="dash-table-wrap pbc-data-scroll">
          <table className="dash-table">
            <thead>
              <tr>
                <th>{t("pcStudent")}</th>
                <th>{t("pcActivity")}</th>
                <th>{t("pcStatus")}</th>
                <th>{t("pcTimeliness")}</th>
                <th>{t("pcLastActivity")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const key = `${r.activity_id}:${r.student_user_id}`;
                const showReopen =
                  r.reopen_active !== true &&
                  (r.submission_status === "closed" ||
                    r.submission_status === "graded" ||
                    r.windowClosed);
                return (
                  <tr key={key}>
                    <td>{r.student_name}</td>
                    <td>{r.activity_title}</td>
                    <td>{statusPill(r.derivedStatus)}</td>
                    <td>
                      {r.late ? (
                        <span className="pbc-pill pbc-pill--warn">{timelinessLabel("tarde")}</span>
                      ) : r.submitted_at ? (
                        <span className="pbc-pill pbc-pill--muted">
                          {timelinessLabel("a_tiempo") || "—"}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{formatDateTime(r.progress_updated_at || r.submitted_at)}</td>
                    <td>
                      <div className="pbc-table-actions">
                        {r.submission_id ? (
                          <Link
                            className="pbc-btn pbc-btn--ghost pbc-btn--sm"
                            to={`/actividad/${r.activity_id}?alumno=${encodeURIComponent(r.student_user_id)}`}
                          >
                            {t("pcReview")}
                          </Link>
                        ) : (
                          <Link
                            className="pbc-btn pbc-btn--ghost pbc-btn--sm"
                            to={`/actividad/${r.activity_id}?alumno=${encodeURIComponent(r.student_user_id)}`}
                          >
                            {t("pcOpen")}
                          </Link>
                        )}
                        {r.submission_id ? (
                          <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm"
                            onClick={(event) => {
                              historyTrigger.current=event.currentTarget;
                              setHistory({courseId,row:r});
                            }}>
                            {t("pcCourseTimelineAction")}
                          </button>
                        ) : null}
                        {showReopen ? (
                          <button
                            type="button"
                            className="pbc-btn pbc-btn--ghost pbc-btn--sm"
                            disabled={busyId === key}
                            onClick={() => void onReopenRow(r)}
                          >
                            {t("pcReopen")}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {selectedHistory ? (
        <CourseSubmissionTimeline key={`${selectedHistory.activity_id}:${selectedHistory.student_user_id}`}
          activityId={selectedHistory.activity_id} studentId={selectedHistory.student_user_id}
          activityTitle={selectedHistory.activity_title} studentName={selectedHistory.student_name}
          onClose={closeHistory} />
      ) : null}
    </PbcSection>
  );
}
