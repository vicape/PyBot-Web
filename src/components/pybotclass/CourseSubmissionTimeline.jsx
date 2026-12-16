import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n.js";
import { fetchCourseSubmissionTimeline } from "../../platform/courseSubmissionTimeline.js";
import { PROCESS_STATUS } from "../../platform/submissionWorkflow.js";
import { formatDateTime } from "./pyclassI18n.js";

const STATUS_KEYS={
  [PROCESS_STATUS.SUBMITTED]:"pcStatusSubmitted",
  [PROCESS_STATUS.RESUBMITTED]:"pcStatusResubmitted",
  [PROCESS_STATUS.REVIEW_REQUESTED]:"pcStatusReviewRequested",
  [PROCESS_STATUS.GRADED]:"pcStatusGraded",
  [PROCESS_STATUS.CLOSED]:"pcStatusClosed",
};

export default function CourseSubmissionTimeline({activityId,studentId,activityTitle,studentName,onClose}) {
  const [result,setResult]=useState(null);
  const heading=useRef(null);
  useEffect(()=>{
    heading.current?.focus();
    let active=true;
    fetchCourseSubmissionTimeline(activityId,studentId).then(out=>{if(active)setResult(out);});
    return()=>{active=false;};
  },[activityId,studentId]);
  return <section className="pbc-stack pbc-submission-timeline" aria-label={t("pcCourseTimelineTitle")}>
    <div className="pbc-toolbar">
      <h3 className="pbc-section__title" ref={heading} tabIndex={-1}>{t("pcCourseTimelineTitle")}: {studentName}</h3>
      <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={onClose}>{t("pcClose")}</button>
    </div>
    <p className="pbc-muted">{activityTitle}</p>
    {!result ? <p role="status">{t("pcLoadingSubmissions")}</p> : !result.available ? (
      <p role="status">{t("pcCourseTimelineUnavailable")}</p>
    ) : !result.rows.length ? <p>{t("pcCourseTimelineEmpty")}</p> : (
      <>
        {result.truncated&&<p className="pbc-muted">{t("pcCourseTimelineLatest")}</p>}
        <ol className="pbc-submission-timeline__list">
          {result.rows.map(row=><li key={row.version}>
            <strong>{t("pcCourseTimelineVersion")} {row.version} · {STATUS_KEYS[row.status]?t(STATUS_KEYS[row.status]):"—"}</strong>
            <p>{t("pcCourseTimelineSubmitted")}: {formatDateTime(row.submittedAt)}</p>
            {row.returnedAt&&<p>{t("pcStatusReviewRequested")}: {formatDateTime(row.returnedAt)}</p>}
            {row.gradedAt&&<p>{t("pcStatusGraded")}: {formatDateTime(row.gradedAt)}</p>}
            {row.closedAt&&<p>{t("pcStatusClosed")}: {formatDateTime(row.closedAt)}</p>}
            {row.feedback&&<p className="pbc-submission-timeline__feedback"><strong>{t("pcCourseTimelinePublished")}: </strong>{row.feedback}</p>}
          </li>)}
        </ol>
      </>
    )}
  </section>;
}
