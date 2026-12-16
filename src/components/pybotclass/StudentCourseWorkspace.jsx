import StudentActivityTime from "./StudentActivityTime.jsx";
import { Link } from "react-router-dom";
import { getLang,t } from "../../i18n.js";
import { buildStudentCourseCsv } from "../../platform/studentCourseCsv.js";
import { downloadAssignedProgressCsv } from "../../platform/assignedProgressCsv.js";
import { formatDateTime } from "./pyclassI18n.js";
import { PbcAlert,PbcList,PbcListItem,PbcSection,PbcStatGrid } from "./PyBotClassUi.jsx";

const DEADLINE_LABEL = {
  closed: "pcStudentDeadlineClosed", overdue: "pcStudentDeadlinePassed",
  close_soon: "pcStudentDeadlineCloseSoon", due_soon: "pcStudentDeadlineDueSoon",
};

function DeadlineReminders({ reminders }) {
  if (!reminders?.shown.length) return null;
  return (
    <section aria-label={t("pcStudentDeadlineTitle")} className="pbc-stack pbc-student-deadline-reminders">
      <h3 className="pbc-section__title">{t("pcStudentDeadlineTitle")}</h3>
      <p className="pbc-muted">{t("pcStudentDeadlineScope").replace("{shown}", String(reminders.shown.length)).replace("{total}", String(reminders.total))}</p>
      <PbcList>
        {reminders.shown.map(row => <PbcListItem key={row.id} title={row.title}
          badges={<span className="pbc-pill pbc-pill--muted">{t(DEADLINE_LABEL[row.type])}</span>}
          meta={<>
            {row.dueAt ? <>{t("pcDuePrefix")}: <time dateTime={row.dueAt}>{formatDateTime(row.dueAt)}</time></> : null}
            {row.dueAt && row.closeAt ? " · " : null}
            {row.closeAt ? <>{t("pcClosePrefix")}: <time dateTime={row.closeAt}>{formatDateTime(row.closeAt)}</time></> : null}
          </>}
          actions={<Link className="pbc-btn pbc-btn--ghost pbc-btn--sm"
            to={`/actividad/${encodeURIComponent(row.id)}`}>{t("pcStudentWorkspaceOpen")}</Link>}
        />)}
      </PbcList>
    </section>
  );
}

export default function StudentCourseWorkspace({ title, workspace, courseTitle, onGoActivities }) {
  const download=()=>{
    const now=new Date();
    const csv=buildStudentCourseCsv({workspace,courseTitle,lang:getLang(),translate:t,generatedAt:now});
    downloadAssignedProgressCsv(csv,now,"pyclass-actividades-asignadas");
  };
  return <PbcSection title={title} description={t("pcStudentWorkspaceScope")}
    actions={workspace?.reportRows?.length ? <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={download}>{t("pcStudentWorkspaceDownload")}</button>:null}>
    {!workspace ? <PbcAlert variant="info">{t("pcStudentWorkspaceUnavailable")}</PbcAlert> : <>
      <PbcStatGrid items={[
        {label:t("pcStudentWorkspaceAssigned"),value:workspace.assigned},
        {label:t("pcStudentWorkspaceActionable"),value:workspace.actionable,warn:workspace.actionable>0},
        {label:t("pcWaitingGrade"),value:workspace.awaiting},
        {label:t("pcStudentWorkspaceEvaluated"),value:workspace.evaluated},
      ]}/>
      {workspace.next ? <div className="pbc-next-step">
        <p className="pbc-next-step__msg"><strong>{t("pcStudentWorkspaceNext")}:</strong> {workspace.next.title}</p>
        <Link className="pbc-btn pbc-btn--primary pbc-btn--sm" to={`/actividad/${encodeURIComponent(workspace.next.id)}`}>
          {t(workspace.next.needsRevision?"pcStudentWorkspaceReview":"pcStudentWorkspaceOpen")}
        </Link>
      </div> : null}
      <DeadlineReminders reminders={workspace.deadlineReminders} />
      {workspace.timeActivities?.length ? <StudentActivityTime key={workspace.scope.courseId+":"+workspace.scope.userId+":"+workspace.consultedAt} workspace={workspace} /> : null}
      {workspace.closedWithoutDelivery>0 ? <p className="pbc-muted">{t("pcStudentWorkspaceClosed")}: {workspace.closedWithoutDelivery}</p> : null}
      {workspace.recent.length ? <div className="pbc-stack">
        <h3 className="pbc-section__title">{t("pcStudentWorkspaceRecent")}</h3>
        <PbcList>
          {workspace.recent.map(row=><PbcListItem key={row.id} title={row.title}
            meta={row.feedback||formatDateTime(new Date(row.at).toISOString())}
            badges={<span className="pbc-pill pbc-pill--muted">
              {row.revision?t("pcStatusReviewRequested"):row.grade!=null?`${t("pcGradePrefix")} ${row.grade}${row.maxPoints!=null?`/${row.maxPoints}`:""}`:t("pcStatusGraded")}
            </span>}
            actions={<Link className="pbc-btn pbc-btn--ghost pbc-btn--sm" to={`/actividad/${encodeURIComponent(row.id)}`}>{t("pcStudentWorkspaceViewResult")}</Link>}
          />)}
        </PbcList>
      </div> : null}
    </>}
    {onGoActivities?<button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={onGoActivities}>
      {t("pcStudentWorkspaceAll")}
    </button>:null}
  </PbcSection>;
}
