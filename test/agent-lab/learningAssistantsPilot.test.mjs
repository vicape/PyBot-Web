import assert from "node:assert/strict";
import test from "node:test";
import { prepareLearningPilot,runLearningPilot } from "../../server/learningAssistantsPilot.js";

const teacher = intent=>({operation:"learning-assistants-pilot",persona:"teacher",intent});
const tutor = overrides=>({operation:"learning-assistants-pilot",persona:"sample-a",intent:"hint",
  topic:"concept",stage:0,assessed:false,guided:true,...overrides});

test("teacher sees 36/50, 72%, and different enabled/course denominators",async()=>{
  const response=await runLearningPilot(teacher("progress"));
  assert.equal(response.students.length,2);
  const [a,b]=response.students;
  assert.deepEqual(a.enabled,{done:36,total:50,percent:72});
  assert.deepEqual(a.byType.map(x=>x.done),[14,8,8,3,2,1]);
  assert.deepEqual(b.enabled,{done:24,total:40,percent:60});
  assert.deepEqual(b.overall,{done:24,total:50,percent:48});
  assert.equal(b.pending,16);assert.equal(b.unavailable,10);
  assert.match(response.evidence,/ficticio/);
});
test("teacher pending figures exclude unassigned material and grading is not scored zero",async()=>{
  const pending=await runLearningPilot(teacher("pending"));
  assert.equal(pending.students[0].pending,14);
  assert.equal(pending.students[1].pending,16);
  const grades=await runLearningPilot(teacher("grading"));
  assert.deepEqual(grades.students.map(x=>Object.keys(x)),[["name","ungraded"],["name","ungraded"]]);
});
test("each synthetic learner receives only their own view; student-to-teacher and overrides are denied",async()=>{
  for(const [persona,total] of [["sample-a",50],["sample-b",40]]){
    const response=await runLearningPilot({persona,intent:"my-progress"});
    assert.equal(response.students.length,1);
    assert.equal(response.students[0].enabled.total,total);
    assert.ok(!/Alumno de prueba/.test(JSON.stringify(response)));
    assert.equal(await runLearningPilot({persona,intent:"grading"}),null);
    assert.equal(await runLearningPilot({persona,intent:"my-progress",userId:"some-other-user"}),null);
  }
  assert.equal(prepareLearningPilot({persona:"sample-a",intent:"my-progress",courseId:"other-course"}),null);
  assert.equal(prepareLearningPilot({persona:"teacher",intent:"constructor"}),null);
});
test("assessment flag never calls the model or returns a task-specific hint",async()=>{
  const response=await runLearningPilot(tutor({assessed:true}),()=>assert.fail("Unexpected model call"));
  assert.match(response.hint,/no puedo dar pistas/);
});
test("model gets only authored options and a category; only approved selection can be rendered",async()=>{
  let called=false;
  const response=await runLearningPilot(tutor({}),input=>{
    called=true;assert.deepEqual(Object.keys(input),["topic","options"]);
    assert.equal(input.options.length,2);
    assert.equal(input.topic,"No entiendo la diferencia");
    return 1;
  });
  assert.ok(called);assert.ok(response.usedModel);assert.match(response.hint,/plantas/);
  const fallback=await runLearningPilot(tutor({}),()=>"<una respuesta libre>");
  assert.ok(fallback.guidanceUnavailable);assert.equal(fallback.usedModel,false);
  assert.ok(!fallback.hint.includes("una respuesta libre"));
  assert.equal(await runLearningPilot(tutor({topic:"free-text with a student's name"})),null);
  assert.equal(await runLearningPilot(tutor({studentName:"Personal data"})),null);
});
test("pilot continues without the model after outage or with local-only hints",async()=>{
  const response=await runLearningPilot(tutor({}),()=>{throw new Error("offline");});
  assert.equal(response.guidanceUnavailable,true);
  assert.match(response.hint,/recurso/);
  const next=await runLearningPilot(tutor({stage:1}),()=>assert.fail("No retry"));
  assert.equal(next.title,"Pista 2");
  const local=await runLearningPilot(tutor({guided:false}),()=>assert.fail("Local only"));
  assert.equal(local.usedModel,false);
  assert.equal(await runLearningPilot(tutor({stage:3}),()=>assert.fail("Invalid stage")),null);
});
