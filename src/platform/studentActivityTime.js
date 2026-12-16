import {getSupabase} from "../supabaseClient.js";

const LIMIT=500;
const unique=(rows)=>new Set(rows.map(row=>row.id)).size===rows.length;

export function summarizeStudentActivityTime(response,{activityId,userId}={}) {
  const rows=response?.data;
  if (!activityId || !userId || response?.error || !Array.isArray(rows) ||
      !Number.isSafeInteger(response.count) || rows.length!==response.count || rows.length>LIMIT ||
      !rows.every(r=>r?.id && r.activity_id===activityId && r.user_id===userId &&
        Number.isSafeInteger(r.active_ms) && r.active_ms>=0) || !unique(rows)) {
    return {state:"unavailable"};
  }
  if(!rows.length)return {state:"untracked"};
  const ms=rows.reduce((sum,r)=>sum+r.active_ms,0);
  return Number.isSafeInteger(ms)?{state:"recorded",ms}:{state:"unavailable"};
}

export async function fetchStudentActivityTime({activityId,userId,workspace,courseId},sb=getSupabase()) {
  if (!sb || !activityId || !courseId || !userId || !workspace?.scope || workspace.scope.userId!==userId ||
      workspace.scope.courseId!==courseId || !Array.isArray(workspace.timeActivities) || !workspace.timeActivities.some(a=>a.id===activityId)) return {state:"unavailable"};
  try {
    const {data,error}=await sb.auth.getSession();
    if(error || data?.session?.user?.id!==userId)return {state:"unavailable"};
    const result=await sb.from("activity_engagement_segments")
      .select("id,activity_id,user_id,active_ms",{count:"exact"})
      .eq("activity_id",activityId).eq("user_id",userId).order("id").limit(LIMIT);
    return summarizeStudentActivityTime(result,{activityId,userId});
  }catch{
    return {state:"unavailable"};
  }
}
