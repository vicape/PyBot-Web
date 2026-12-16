/**
 * Local-only rehearsal of course permissions and authenticated read projections.
 * No provider calls, service key, email output, writes or preview/production entry point.
 */
const loopback = /^http:\/\/127\.0\.0\.1:[1-9][0-9]{1,4}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const counts = (done, enabled) => ({
  done, enabled, percent: enabled ? Math.round(done / enabled * 1000) / 10 : null,
});
const fail = status => ({status, result:null});
const itemsInLesson = snapshot => {
  if(snapshot?.sourceType!=="lesson" || !Array.isArray(snapshot.items))return null;
  const ids=snapshot.items.map(i=>i?.snapshotItemId || i?.id).filter(i=>typeof i==="string" && i);
  return ids.length===snapshot.items.length && new Set(ids).size===ids.length ? new Set(ids) : null;
};

export async function localLearningAssistantRead({authOrigin,restOrigin,courseId,activityId,authorization,mode},request=fetch){
  if(process.env.VERCEL || process.env.NODE_ENV==="production" || !loopback.test(authOrigin) || !loopback.test(restOrigin))
    return fail(503);
  if(!uuid.test(courseId) || !uuid.test(activityId) || !["teacher","student","auto"].includes(mode))return fail(400);
  if(typeof authorization!=="string" || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization) || authorization.length>4000)
    return fail(401);
  const load = async (origin,path,query,options={})=>{
    const url=new URL(path,origin);
    url.search = new URLSearchParams(query||{}).toString();
    return request(url,{...options,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4500),
      headers:{Authorization:authorization,...options.headers}});
  };
  const rpc=(name,body)=>load(restOrigin,`/rpc/${name}`,null,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  try {
    const auth=await load(authOrigin,"/user");
    if(!auth.ok)return fail(auth.status>=500?502:401);
    const {id}=await auth.json();
    if(typeof id!=="string"||!uuid.test(id))return fail(401);
    const member=await load(restOrigin,"/course_members",{select:"role",course_id:"eq."+courseId,user_id:"eq."+id,limit:"1"});
    if(!member.ok)return fail(member.status>=500?502:403);
    const members=await member.json();
    const role=members[0]?.role;
    if(!["teacher","student"].includes(role)||(mode!=="auto"&&role!==mode))return fail(403);
    const activity=await load(restOrigin,"/activities",{select:"id,content_snapshot",id:"eq."+activityId,course_id:"eq."+courseId,limit:"1"});
    if(!activity.ok)return fail(activity.status>=500?502:403);
    const activityRow=(await activity.json())[0];
    if(activityRow?.id!==activityId)return fail(403);
    const ids=itemsInLesson(activityRow.content_snapshot);
    if(!ids)return fail(422);
    const completed = rows => new Set(rows.filter(r=>ids.has(r.snapshot_item_id)&&r.status==="completed").map(r=>r.snapshot_item_id)).size;
    if(role==="student"){
      // Omit p_user_id; the database independently uses the validated token's auth.uid().
      const response=await rpc("get_activity_item_progress",{p_activity_id:activityId});
      if(!response.ok)return fail(response.status>=500?502:403);
      const data=await response.json();
      if(data.ok!==true||!Array.isArray(data.rows)||data.rows.some(row=>row.user_id!==id))return fail(403);
      return {status:200,result:{scope:"assigned-lesson",...counts(completed(data.rows),ids.size)}};
    }
    const response=await rpc("get_course_learning_status_overview",{p_course_id:courseId});
    if(!response.ok)return fail(response.status>=500?502:403);
    const data=await response.json();
    if(data.ok!==true||!Array.isArray(data.students)||!Array.isArray(data.progress))return fail(403);
    // Limit the denominator to the roster members actually assigned. Under RLS
    // only a teacher for this activity can see the complete assignee list.
    const hasAssignees=await rpc("activity_has_assignees",{p_activity_id:activityId});
    if(!hasAssignees.ok)return fail(hasAssignees.status>=500?502:403);
    const restricted=await hasAssignees.json();
    if(typeof restricted!=="boolean")return fail(422);
    let visibleRoster=data.students;
    if(restricted){
      const list=await load(restOrigin,"/activity_assignees",{
        select:"user_id",activity_id:"eq."+activityId,order:"user_id.asc",
      },{headers:{Prefer:"count=exact"}});
      if(!list.ok)return fail(list.status>=500?502:403);
      const rows=await list.json();
      const range=list.headers.get("content-range")?.match(/^0-(\d+)\/(\d+)$/);
      // Never widen a targeted assignment to the whole class on missing,
      // inaccessible, truncated or inconsistent data.
      if(!Array.isArray(rows)||!rows.length||!range||Number(range[1])!==rows.length-1||
        Number(range[2])!==rows.length||rows.some(row=>typeof row?.user_id!=="string"||!uuid.test(row.user_id)))
        return fail(422);
      const assigned=new Set(rows.map(row=>row.user_id));
      if(assigned.size!==rows.length)return fail(422);
      visibleRoster=data.students.filter(student=>assigned.has(student.user_id));
    }
    const byLearner=new Map();
    for(const row of data.progress) {
      if(row.activity_id!==activityId)continue;
      if(!byLearner.has(row.user_id))byLearner.set(row.user_id,[]);
      byLearner.get(row.user_id).push(row);
    }
    return {status:200,result:{scope:restricted?"targeted-assigned-lesson":"course-wide-assigned-lesson",
      learners:visibleRoster.length,completedAll:visibleRoster.filter(s=>ids.size>0&&completed(byLearner.get(s.user_id)||[])===ids.size).length}};
  } catch {
    return fail(502);
  }
}
