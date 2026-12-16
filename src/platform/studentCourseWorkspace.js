import { getSupabase } from "../supabaseClient.js";
import { decideOwnDeadlineReminder, summarizeOwnDeadlineReminders } from "./ownDeadlineReminders.js";
import { canStudentSubmit, deriveProcessStatus, deriveSubmissionWindow, PROCESS_STATUS } from "./submissionWorkflow.js";

const countComplete=(result,limit)=>!result?.error&&Array.isArray(result?.data)&&
  Number.isSafeInteger(result.count)&&result.count===result.data.length&&result.count<=limit;
const date=(value)=>typeof value==="string"&&value.trim()&&Number.isFinite(Date.parse(value))?Date.parse(value):null;
const dueOrder=(a,b)=>(date(a.due_at)??Infinity)-(date(b.due_at)??Infinity) || a.title.localeCompare(b.title);
const SCORED = new Set(["graded","closed"]);

export function deriveStudentCourseWorkspace(activities, submissions, reopens, {courseId,userId,now=Date.now()}={}) {
  if (!courseId || !userId || !Array.isArray(activities) || !Array.isArray(submissions) || !Array.isArray(reopens) || !activities.every(a=>a?.id&&a.course_id===courseId&&typeof a.title==="string") ||
      new Set(activities.map(a=>a.id)).size!==activities.length ||
      !submissions.every(s=>s?.user_id===userId&&s.activities?.course_id===courseId&&Number.isSafeInteger(s.version)) ||
      !reopens.every(r=>r?.user_id===userId&&r.activities?.course_id===courseId)) return null;
  const active = new Set(reopens.filter(row=>row.active===true).map(row=>row.activity_id));
  const latest = new Map();
  for (const row of submissions) {
    if (row.status==="draft") continue;
    if (!latest.has(row.activity_id)||latest.get(row.activity_id).version<row.version) latest.set(row.activity_id,row);
  }
  let awaiting=0, evaluated=0, closedWithoutDelivery=0;
  const actionable=[],recent=[],reportRows=[],reminders=[];
  for (const activity of activities) {
    const kind=activity.activity_kind;
    const due=date(activity.due_at);
    const reportRow={title:activity.title, kind, dueAt:due===null?null:new Date(due).toISOString()};
    if (kind!=="exercise"&&kind!=="task") {
      reportRows.push({...reportRow,status:kind==="material"?"assigned_material":"unavailable"});
      continue;
    }
    const submitted=latest.get(activity.id);
    const isEvaluated=SCORED.has(submitted?.status);
    if (isEvaluated) evaluated++;
    if (submitted?.status==="submitted") awaiting++;
    const reopenActive=active.has(activity.id);
    const reminder=decideOwnDeadlineReminder(activity,{submission:submitted,reopenActive,now});
    if(reminder)reminders.push(reminder);
    const windowStatus=deriveSubmissionWindow({closeAt:activity.submission_close_at,reopenActive,now});
    const processStatus=deriveProcessStatus({status:submitted?.status,version:submitted?.version,hasSubmission:Boolean(submitted)});
    let reportStatus="unavailable";
    if (canStudentSubmit({processStatus,windowStatus,reopenActive})) {
      reportStatus=processStatus===PROCESS_STATUS.REVIEW_REQUESTED||reopenActive?"review":"actionable";
      actionable.push({ id:activity.id,title:activity.title,due_at:activity.due_at,
        needsRevision:processStatus===PROCESS_STATUS.REVIEW_REQUESTED||reopenActive });
    } else if (!submitted||submitted.status==="returned") {
      closedWithoutDelivery++;
      reportStatus="closed_pending";
    } else if (submitted.status==="submitted") reportStatus="awaiting";
    else if (isEvaluated) reportStatus="evaluated";
    reportRows.push({...reportRow,status:reportStatus});
    const revision=submitted?.status==="returned";
    const at=date(revision?submitted?.returned_at:submitted?.graded_at);
    if ((revision||isEvaluated)&&at!==null) recent.push({
      id:activity.id,title:activity.title,at,revision,
      grade:isEvaluated?submitted.grade:null,maxPoints:activity.max_points,
      feedback:typeof submitted.feedback==="string"?submitted.feedback.trim():null,
    });
  }
  actionable.sort((a,b)=>Number(b.needsRevision)-Number(a.needsRevision)||dueOrder(a,b));
  recent.sort((a,b)=>b.at-a.at);
  return {assigned:activities.length,actionable:actionable.length,awaiting,evaluated,closedWithoutDelivery,
    next:actionable[0]||null,recent:recent.slice(0,5),reportRows,consultedAt:new Date(now).toISOString(),
    scope:{courseId,userId},timeActivities:activities.map(({id,title})=>({id,title})).sort((a,b)=>a.title.localeCompare(b.title)),
    deadlineReminders:summarizeOwnDeadlineReminders(reminders)};
}

/** A fixed number of course-scoped queries, never a request for each activity. */
export async function fetchStudentCourseWorkspace(courseId,userId,sb=getSupabase()) {
  if(!sb||!courseId||!userId)return {workspace:null};
  try{
    const {data:auth,error:authError}=await sb.auth.getSession();
    if(authError||auth?.session?.user?.id!==userId)return {workspace:null};
    const [activities,submissions,reopens]=await Promise.all([
      sb.from("activities").select("id,course_id,title,activity_kind,due_at,submission_close_at,max_points",{count:"exact"})
        .eq("course_id",courseId).order("id").limit(500),
      sb.from("activity_submissions").select("activity_id,user_id,status,version,graded_at,returned_at,grade,feedback,activities!inner(course_id)",{count:"exact"})
        .eq("user_id",userId).eq("activities.course_id",courseId).neq("status","draft").order("id").limit(1000),
      sb.from("activity_submission_reopens").select("activity_id,user_id,active,activities!inner(course_id)",{count:"exact"})
        .eq("user_id",userId).eq("activities.course_id",courseId).eq("active",true).order("activity_id").limit(500),
    ]);
    if(!countComplete(activities,500)||!countComplete(submissions,1000)||!countComplete(reopens,500))return {workspace:null};
    return {workspace:deriveStudentCourseWorkspace(activities.data,submissions.data,reopens.data,{courseId,userId})};
  }catch{
    return {workspace:null};
  }
}
