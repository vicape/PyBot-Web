import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAssignedMatrixPageCsv } from "../src/platform/assignedMatrixCsv.js";

const when=new Date("2026-12-16T08:09:10.000Z");
const fixture=()=>({courseTitle:"=Curso",columns:[{title:"@Lectura"},{title:"Actividad 2"}],rows:[
 {student:{name:"victor@example.test",email:"victor@example.test",user_id:"not-exported"},cells:[{state:"unassigned"},{state:"available",completed:0,total:4,percent:0}]},
 {student:{name:'=Ana,"QA"'},cells:[{state:"not_applicable"},{state:"available",completed:2,total:4,percent:50}]},
],currentPage:1,pageCount:2,consultedAt:when,generatedAt:when,verifiedOverview:true});

test("matrix CSV uses precisely the visible page and separates zero from not assigned",()=>{
 const csv=buildAssignedMatrixPageCsv(fixture());
 assert.ok(csv.startsWith("\uFEFF"));
 assert.equal(csv.trimEnd().split("\r\n").length,5);
 assert.match(csv,/"Alumno 26","'@Lectura","No asignado",,,,"2 de 2"/);
 assert.match(csv,/"Disponible",0,4,0/);
 assert.match(csv,/"Sin ítems",,,/);
 assert.match(csv,/"'=Ana,""QA"""/);
 assert.match(csv,/"'=Curso"/);
 assert.match(csv,/08:09:10.000Z/);
 assert.doesNotMatch(csv,/victor@example|not-exported/);
});

test("unknown, forbidden, empty or incomplete page cannot be exported as verified",()=>{
 for (const state of ["loading","unavailable","unknown"]){
  const x=fixture();x.rows[0].cells[1]={state};assert.equal(buildAssignedMatrixPageCsv(x),null);
 }
 assert.equal(buildAssignedMatrixPageCsv({...fixture(),verifiedOverview:false}),null);
 assert.equal(buildAssignedMatrixPageCsv({...fixture(),rows:[]}),null);
 assert.equal(buildAssignedMatrixPageCsv({...fixture(),consultedAt:null}),null);
 const x=fixture();x.rows[0].cells.pop();assert.equal(buildAssignedMatrixPageCsv(x),null);
});
