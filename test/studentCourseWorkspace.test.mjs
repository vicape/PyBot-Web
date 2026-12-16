import test from "node:test";
import assert from "node:assert/strict";
import {deriveStudentCourseWorkspace,fetchStudentCourseWorkspace} from "../src/platform/studentCourseWorkspace.js";

const courseId="c",userId="s", now=Date.parse("2026-12-16T09:00:00Z");
const date=(n)=>new Date(now+n*3600000).toISOString();
const activity=(id,extra={})=>({id,course_id:courseId,title:id,activity_kind:"task",submission_close_at:null,...extra});
const submission=(activity_id,status,extra={})=>({activity_id,status,version:1,user_id:userId,activities:{course_id:courseId},...extra});
const reopened=(activity_id,extra={})=>({activity_id,active:true,user_id:userId,activities:{course_id:courseId},...extra});

test("course summary keeps closed, reviewed, in review and published evaluation counts distinct",()=>{
 const activities=[activity("read",{activity_kind:"material"}), activity("closed"),activity("revise",{submission_close_at:date(-1)}),
  activity("pending",{due_at:date(2)}),activity("waiting"),activity("no-window",{submission_close_at:date(-1)})];
 const history=[submission("closed","closed",{graded_at:date(-2),grade:8,feedback:"Visible"}),
  submission("revise","returned",{returned_at:date(-1),feedback:"Review"}),
  submission("waiting","graded",{graded_at:date(-3),grade:9,feedback:"Old attempt"}),
  submission("waiting","submitted",{version:2,feedback:"Unpublished"}),
  submission("foreign","graded",{graded_at:date(-1),grade:9,feedback:"Do not expose"})];
 const report=deriveStudentCourseWorkspace(activities,history,[reopened("revise")],{courseId,userId,now});
 assert.deepEqual([report.assigned,report.actionable,report.awaiting,report.evaluated,report.closedWithoutDelivery],[6,2,1,1,1]);
 assert.equal(report.next.id,"revise");
 assert.equal(report.next.needsRevision,true);
 assert.deepEqual(report.recent.map(r=>[r.id,r.revision,r.feedback]),[["revise",true,"Review"],["closed",false,"Visible"]]);
});
test("next activity is actionable rather than just the newest, and learner scope fails closed",()=>{
 const activities=[activity("unavailable",{submission_close_at:date(-1),due_at:date(-3)}),
 activity("lateDue",{due_at:date(15)}),activity("earlyDue",{due_at:date(2)})];
 assert.equal(deriveStudentCourseWorkspace(activities,[],[],{courseId,userId,now}).next.id,"earlyDue");
 assert.equal(deriveStudentCourseWorkspace(activities,[submission("earlyDue","graded",{user_id:"otro"})],[],{courseId,userId,now}),null);
 assert.equal(deriveStudentCourseWorkspace(activities,[],[reopened("earlyDue",{activities:{course_id:"otro"}})],{courseId,userId,now}),null);
 assert.equal(deriveStudentCourseWorkspace([],[],[],{courseId,userId,now}).assigned,0);
});
test("a partial read stays unavailable; three queries only, minimized projection",async()=>{
 const tables=[];
 const sb={auth:{getSession:async()=>({data:{session:{user:{id:userId}}}})},from(table){
   tables.push(table);
   const chain={select(fields){assert.doesNotMatch(fields,/submitted_code|email|content_snapshot/);return chain;},
    eq(){return chain;},neq(){return chain;},order(){return chain;},
    limit(){ return table==="activities"?{data:[activity("only-visible")],count:2,error:null}:{data:[],count:0,error:null}; }};
   return chain;
 }};
 assert.deepEqual(await fetchStudentCourseWorkspace(courseId,userId,sb),{workspace:null});
 assert.deepEqual(tables,["activities","activity_submissions","activity_submission_reopens"]);
 assert.deepEqual(await fetchStudentCourseWorkspace(courseId,"another",sb),{workspace:null});
 assert.equal(tables.length,3);
});
