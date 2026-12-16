import test from "node:test";
import assert from "node:assert/strict";
import {deriveTeacherActivityTimes as times,buildTeacherActivityTimeCsv as csv,formatTeacherActivityTime as time} from "../src/platform/teacherActivityTimeCsv.js";
const snapshot={teacher:true,courseId:"course",activity:{id:"act"},audience:{scope:"subset",ids:new Set(["a","b","c","d"])},
  students:[{user_id:"a",name:"=A",email:"secret@example.invalid"},{user_id:"b",name:"B"},{user_id:"c",name:"C"},{user_id:"d",name:"D"}],
  overview:{ok:true,course_id:"course",activities:[{id:"act"}],engagement:[
    {id:"first-secret",activity_id:"act",user_id:"a",target_id:"private",active_ms:45000},
    {id:"zero-secret",activity_id:"act",user_id:"b",target_id:"private",active_ms:0},
    {id:"malformed",activity_id:"act",user_id:"d",target_id:"private",active_ms:null},
    {id:"unassigned",activity_id:"act",user_id:"e",target_id:"private",active_ms:1000000},
    {id:"other",activity_id:"other-act",user_id:"a",target_id:"private",active_ms:1000000}
  ]}};
test("time states distinguish actual zero, no segments, invalid and don't count foreign rows",()=>{
 const rows=times(snapshot);
 assert.deepEqual(rows.map(r=>[r.state,r.ms??null]),[["recorded",45000],["recorded",0],["untracked",null],["unavailable",null]]);
 assert.deepEqual(rows.map(time),["45 s","0 s","Sin registros","No disponible"]);
 const file=csv({rows,courseTitle:"Historia",activityTitle:"Ejercicio",consultedAt:new Date("2026-12-16T18:00:00Z")});
 assert.match(file,/"'=A"/);
 assert.doesNotMatch(file,/secret|private|1000|@example|unassigned/i);
 assert.match(file,/"Registrado",0,/);
 assert.match(file,/"Sin registros",,/);
});
test("suppresses export when scope or source data could not be verified",()=>{
 for(const x of [{teacher:false},{courseId:"else"},{audience:{scope:"unknown"}},{audience:{scope:"subset",ids:new Set(["b"])}},{overview:{...snapshot.overview,engagementUnavailable:true}}]){
   assert.equal(times({...snapshot,...x}),null);
 }
 assert.equal(csv({rows:[{label:"A",state:"untracked"}],consultedAt:new Date()}),null);
});
