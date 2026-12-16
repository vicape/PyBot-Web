import { Link } from "react-router-dom";
import { getLang,t } from "../../i18n.js";
import { buildStudentCourseCsv } from "../../platform/studentCourseCsv.js";
import { downloadAssignedProgressCsv } from "../../platform/assignedProgressCsv.js";
import { formatDateTime } from "./pyclassI18n.js";
import { PbcAlert,PbcList,PbcListItem,PbcSection,PbcStatGrid } from "./PyBotClassUi.jsx";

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
