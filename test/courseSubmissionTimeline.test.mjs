import test from "node:test";
import assert from "node:assert/strict";
import {buildCourseSubmissionTimeline, fetchCourseSubmissionTimeline} from "../src/platform/courseSubmissionTimeline.js";
import {PROCESS_STATUS} from "../src/platform/submissionWorkflow.js";

const activity="activity",student="student";
const date="2026-12-16T09:00:00Z";
const row=(version,status,extra={})=>({activity_id:activity,user_id:student,version,status,submitted_at:date,...extra});

test("formal versions preserve feedback only from real releases, never drafts",()=>{
  const history=buildCourseSubmissionTimeline([
    row(1,"returned",{returned_at:date,feedback:"Corregí un punto"}),
    row(3,"graded",{graded_at:date,feedback:"Devolución final",grade:9}),
    row(2,"submitted",{feedback:"Comentario no publicado",submitted_code:"omit"}),
    row(4,"draft",{graded_at:date,feedback:"Borrador privado"}),
    row(5,"closed",{closed_at:date,feedback:"Sin fecha de publicación"}),
  ],activity,student);
  assert.deepEqual(history.map(r=>[r.version,r.status,r.feedback]),[
    [5,PROCESS_STATUS.CLOSED,null],[3,PROCESS_STATUS.GRADED,"Devolución final"],
    [2,PROCESS_STATUS.RESUBMITTED,null],[1,PROCESS_STATUS.REVIEW_REQUESTED,"Corregí un punto"],
  ]);
  assert.equal(history[1].grade,undefined);
  assert.equal(history[2].submitted_code,undefined);
});
test("foreign rows and mismatched activities fail closed",()=>{
  assert.equal(buildCourseSubmissionTimeline([row(1,"submitted",{user_id:"other"})],activity,student),null);
  assert.equal(buildCourseSubmissionTimeline([row(1,"submitted",{activity_id:"other"})],activity,student),null);
  assert.equal(buildCourseSubmissionTimeline(null,activity,student),null);
});

test("scoped history requests only the fields needed and caps versions",async()=>{
  const calls=[];
  const chain={
    select:(fields)=>{assert.doesNotMatch(fields,/grade,|submitted_code|email|rubric/);return chain;},
    eq:(k,v)=>{calls.push([k,v]);return chain;},
    neq:(k,v)=>{calls.push([k,v]);return chain;},
    order:()=>chain,
    limit:(n)=>{assert.equal(n,21);return {data:Array.from({length:n},(_,i)=>row(i+1,"submitted")),error:null};},
  };
  const result=await fetchCourseSubmissionTimeline(activity,student,{from:(name)=>{assert.equal(name,"activity_submissions");return chain;}});
  assert.deepEqual(calls,[["activity_id",activity],["user_id",student],["status","draft"]]);
  assert.equal(result.available,true);
  assert.equal(result.truncated,true);
  assert.equal(result.rows.length,20);
  assert.equal(result.rows[0].version,21);
});
