import { getSupabase } from "../supabaseClient.js";
import { deriveProcessStatus } from "./submissionWorkflow.js";

const LIMIT=20;
const SELECT="activity_id,user_id,version,status,submitted_at,returned_at,graded_at,closed_at,feedback";
const RELEASED=new Set(["returned","graded","closed"]);
const FORMAL=new Set(["submitted","returned","graded","closed"]);
const validDate=(value)=> typeof value==="string" && value.trim() && Number.isFinite(Date.parse(value));

export function buildCourseSubmissionTimeline(rows, activityId, studentId) {
  if (!Array.isArray(rows)) return null;
  if (rows.some(r=>r?.activity_id!==activityId||r.user_id!==studentId)) return null;
  const seen=new Set();
  return rows.filter(row=>FORMAL.has(row.status) && validDate(row.submitted_at) &&
    Number.isSafeInteger(row.version) && row.version>0)
    .sort((a,b)=>b.version-a.version)
    .flatMap(row=>{
      if(seen.has(row.version)) return [];
      seen.add(row.version);
      const returnedAt=validDate(row.returned_at)?row.returned_at:null;
      const gradedAt=validDate(row.graded_at)?row.graded_at:null;
      const closedAt=validDate(row.closed_at)?row.closed_at:null;
      const publishedAt=row.status==="returned"?returnedAt:gradedAt;
      return [{
        version:row.version, status:deriveProcessStatus({status:row.status,version:row.version,hasSubmission:true}),
        submittedAt:row.submitted_at, returnedAt, gradedAt, closedAt,
        feedback:RELEASED.has(row.status)&&publishedAt&&typeof row.feedback==="string"?row.feedback.trim():null,
      }];
    });
}

/** Minimal projection. Existing RLS, activity and student scopes stay unchanged. */
export async function fetchCourseSubmissionTimeline(activityId, studentId, sb=getSupabase()) {
  if(!sb||!activityId||!studentId)return { rows:[],available:false };
  try{
    const {data,error}=await sb.from("activity_submissions").select(SELECT)
      .eq("activity_id",activityId).eq("user_id",studentId).neq("status","draft")
      .order("version",{ascending:false}).limit(LIMIT+1);
    const timeline=error?null:buildCourseSubmissionTimeline(data,activityId,studentId);
    if(!timeline)return {rows:[],available:false};
    return {rows:timeline.slice(0,LIMIT), available:true, truncated:timeline.length>LIMIT};
  }catch{
    return {rows:[],available:false};
  }
}
