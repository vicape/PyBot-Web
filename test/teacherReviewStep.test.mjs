import test from "node:test";
import assert from "node:assert/strict";
import { nextTeacherReviewStep as advise } from "../src/platform/teacherReviewStep.js";
const base=()=>({
 verifiedOverview:true,activity:{id:"history",activity_kind:"task"},students:[{user_id:"a",email:"hidden"},{user_id:"b"},{user_id:"c"}],
 audience:{scope:"subset",ids:new Set(["a","b","former"])},
 submissions:[
  {activity_id:"history",user_id:"a",status:"submitted",version:2,code:"private code",grade:8},
  {activity_id:"history",user_id:"b",status:"returned",version:1,feedback:"not exported"},
  {activity_id:"math",user_id:"b",status:"submitted",version:2},
  {activity_id:"history",user_id:"c",status:"submitted",version:1},
  {activity_id:"history",user_id:"former",status:"returned",version:1},
 ]});
test("verified current audience with returned versus awaiting, one account per activity",()=>{
 const x=base();
 assert.deepEqual(advise(x),{state:"verified",eligible:2,awaiting:1,revisions:1,action:"grade"});
 x.submissions[0].status="graded";
 assert.deepEqual(advise(x),{state:"verified",eligible:2,awaiting:0,revisions:1,action:"follow_up"});
 assert.doesNotMatch(JSON.stringify(advise(x)),/user_id|private|email|code|grade":8|feedback/);
});
test("zero work, empty audience and unavailable are not interchangeable",()=>{
 const x=base();
 assert.deepEqual(advise({...x,submissions:[]}),{state:"verified",eligible:2,awaiting:0,revisions:0,action:"nothing_pending"});
 assert.equal(advise({...x,audience:{scope:"subset",ids:new Set(["not-here"])}}).state,"none_assigned");
 assert.equal(advise({...x,verifiedOverview:false}).state,"unavailable");
 assert.equal(advise({...x,audience:{scope:"unknown"}}).state,"unavailable");
 assert.equal(advise({...x,submissions:undefined}).state,"unavailable");
 x.submissions[0].status="draft";
 assert.equal(advise(x).state,"unavailable");
});
test("similar tasks across subjects are treated alike; missing or duplicate latest attempts fail closed",()=>{
 const x=base();
 x.activity={id:"math",activity_kind:"exercise"};
 assert.deepEqual(advise(x),{state:"verified",eligible:2,awaiting:1,revisions:0,action:"grade"});
 x.submissions.push({...x.submissions[2],version:3});
 assert.equal(advise(x).state,"unavailable");
 assert.equal(advise({...x,activity:{...x.activity,activity_kind:"material"}}).state,"not_applicable");
});
