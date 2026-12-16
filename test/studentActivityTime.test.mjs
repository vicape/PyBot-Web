import test from "node:test";
import assert from "node:assert/strict";
import {summarizeStudentActivityTime,fetchStudentActivityTime} from "../src/platform/studentActivityTime.js";
const scope={activityId:"a",userId:"u",courseId:"c"};
const row={id:"one",activity_id:"a",user_id:"u",active_ms:0};
test("recorded zero vs no rows, including exact elapsed totals",()=>{
 assert.deepEqual(summarizeStudentActivityTime({count:0,data:[]},scope),{state:"untracked"});
 assert.deepEqual(summarizeStudentActivityTime({count:1,data:[row]},scope),{state:"recorded",ms:0});
 assert.deepEqual(summarizeStudentActivityTime({count:2,data:[row,{...row,id:"two",active_ms:7821}]},scope),{state:"recorded",ms:7821});
});
test("refuses partial, foreign, duplicated, or malformed time",()=>{
 for(const data of [[row,row],[row,{...row,id:"two",user_id:"other"}],[row,{...row,id:"two",activity_id:"other"}],
   [row,{...row,id:"two",active_ms:null}],[row],[{...row,active_ms:-1},{...row,id:"two"}]]) {
   assert.deepEqual(summarizeStudentActivityTime({count:2,data},scope),{state:"unavailable"});
 }
});
test("does not query when the activity isn't assigned in the workspace or identity changed",async()=>{
 const workspace={scope:{courseId:"c",userId:"u"},timeActivities:[{id:"a"}]};
 let queried=0;
 const sb={auth:{getSession:async()=>({data:{session:{user:{id:"other"}}}})},from:()=>{queried++;}};
 for(const q of [scope,{...scope,activityId:"other"},{...scope,courseId:"other"},{...scope,userId:null}]) {
   assert.deepEqual(await fetchStudentActivityTime({...q,workspace},sb),{state:"unavailable"});
 }
 assert.equal(queried,0);
});
