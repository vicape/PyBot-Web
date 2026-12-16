const denied=()=>({state:"unavailable"});

/** Computes class-level facts from the verified latest submissions and current audience.
 * Names, marks, feedback, submission IDs and work are never copied out of this projection.
 */
export function nextTeacherReviewStep({
  verifiedOverview, activity, students, audience, submissions,
}={}) {
  if(verifiedOverview!==true||!activity?.id||
    !Array.isArray(students)||!Array.isArray(submissions)||
    !["all","subset"].includes(audience?.scope)) return denied();
  if(!["exercise","task"].includes(activity.activity_kind))return {state:"not_applicable"};
  if(audience.scope==="subset"&&!(audience.ids instanceof Set))return denied();
  const roster=new Set();
  for(const row of students){
    if(typeof row?.user_id!=="string"||!row.user_id||roster.has(row.user_id))return denied();
    roster.add(row.user_id);
  }
  const eligible=new Set([...roster].filter(id=>audience.scope==="all"||audience.ids.has(id)));
  if(!eligible.size)return {state:"none_assigned"};
  let awaiting=0, revisions=0;
  const seen=new Set();
  for(const row of submissions){
    if(!row||typeof row.activity_id!=="string")return denied();
    if(row.activity_id!==activity.id)continue;
    if(typeof row.user_id!=="string"||!row.user_id)return denied();
    if(!eligible.has(row.user_id))continue;
    if(seen.has(row.user_id)||!Number.isSafeInteger(row.version)||row.version<1)return denied();
    seen.add(row.user_id);
    if(row.status==="submitted")awaiting++;
    else if(row.status==="returned")revisions++;
    // A latest draft/unknown row cannot establish the last formal result.
    else if(row.status!=="graded"&&row.status!=="closed")return denied();
  }
  return {state:"verified",eligible:eligible.size,awaiting,revisions,action:awaiting?"grade":revisions?"follow_up":"nothing_pending"};
}

