import test from "node:test";
import assert from "node:assert/strict";
import {selectStudyPassages} from "../../server/agentLabRetrieval.js";
import {selectStudyText} from "../../server/agentLabStudyReader.js";
import {routeStudyDraft,makeTeachingBrief,buildReviewInput,parseReview} from "../../src/lib/agentLabWorkflow.js";
import {readActiveProfiles} from "../../server/agentLabProfilesStore.js";
import {modelBrief,prepareLabRequest} from "../../src/lib/agentLabDraft.js";

test("Spanish request retrieves operational English pages, not cover or an index",()=>{
 const pages=[
  {number:2,text:"SV106: This user's manual presents the firmware revision 3.32.3."},
  {number:5,text:"TABLE OF CONTENTS Initial setup........10 Starting measurement........20 Calibration........22"},
  {number:18,text:"Switching the instrument on. To switch the power on, hold the two control keys. Initial setup follows a self-test."},
  {number:19,text:"Starting measurement: select a preset and wait for warm-up. You can then start a measurement."},
  {number:21,text:"Save the results using the save action shown on the display."}
 ];
 const picked=selectStudyPassages(pages,{type:"guide",query:"Preparación del SV106, encendido, primera medición y guardado",maxPages:3});
 assert.deepEqual(picked.map(x=>x.number),[18,19,21]);
});
test("long text finds a relevant section beyond the first 8500 chars",()=>{
 const text="Introducción de otro tema que no corresponde. ".repeat(270)+"\nEjercicio resuelto de denominador y numerador para sumar fracciones.";
 assert.match(selectStudyText(text,{type:"lesson",query:"fracciones denominador"}).text,/sumar fracciones/);
});
test("only demanding drafts get a reviewer; an exhausted estimate skips it rather than retrying",()=>{
 const p=prepareLabRequest({message:"Guía",parameters:{type:"guide",profiles:true},study:{topics:[{label:"16",evidence:"Texto principal de la fuente."}]}});
 assert.equal(routeStudyDraft(p,"directo"),"directo");
 assert.equal(routeStudyDraft(p),"especialistas");
 assert.equal(routeStudyDraft({...p,studyTopics:[]}),"directo");
 const brief=JSON.parse(makeTeachingBrief(p,modelBrief(p),{route:"especialistas",profile:{common:"Pauta común",format:"Regla local"}}));
 assert.match(brief.pedagogicalPolicy,/observable/);assert.equal(brief.customFormatPedagogy,"Regla local");
 assert.ok(buildReviewInput(p,{objective:"Leer la fuente"},{totalTokens:3000}));assert.equal(buildReviewInput(p,{},{totalTokens:7750}),null);
 assert.equal(buildReviewInput(p,{},{totalTokens:0}),null);
 assert.deepEqual(parseReview('{"findings":[{"section":"development","issue":"No hay evidencia"}],"question":""}').findings,["No hay evidencia"]);
 assert.equal(parseReview('{"findings":false}'),null);
});
test("access to versioned profiles is scoped to an authenticated stage request",async()=>{
 assert.equal(await readActiveProfiles(null,"guide",null,()=>{throw Error("No request expected");}),null);
 const revision="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
 let calls=0;
 const result=await readActiveProfiles("Bearer valid-synthetic-session-token","guide",revision,async (url,opts)=>{
   assert.equal(url.hostname,"kfjzxxqpafvqkjczdvbe.supabase.co");assert.match(opts.headers.Authorization,/Bearer/);
   return ++calls===1?Response.json([{scope:"common",agent_lab_profile_versions:{id:"active",instructions:"Perfil común"}}]):
   Response.json([{scope:"guide",id:revision,instructions:"Borrador temporal"}]);
 });
 assert.deepEqual(result,{common:"Perfil común",format:"Borrador temporal",versions:["active",revision],testing:true});
});
