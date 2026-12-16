import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveCourseProgress } from './course-progress.mjs';
const scope={courseId:'course',studentId:'student',verified:true};
const make=(size,done,assigned=size)=>{
  const items=Array.from({length:size},(_,i)=>({sourceId:'material',itemId:'item'+i,revision:'v1'}));
  return {scope,assignments:{complete:true,rows:items.slice(0,assigned).map((item,i)=>({...scope,...item,entitled:true,enabled:true,assignmentId:'activity',completed:i<done}))},
    plan:{authority:'approved_curriculum',courseId:scope.courseId,studentId:scope.studentId,planVersion:'plan1',complete:true,items}};
};
test('30/40 assigned vs 30/60 approved curriculum',()=>{
  const x=deriveCourseProgress(make(60,30,40));
  assert.deepEqual([x.enabled.done,x.enabled.total,x.enabled.percent,x.full.done,x.full.total,x.full.percent],[30,40,75,30,60,50]);
});
test('36/50 and 50/50',()=>{
  assert.equal(deriveCourseProgress(make(50,36)).full.percent,72);
  assert.equal(deriveCourseProgress(make(50,50)).full.percent,100);
});
test('repeat of same revision counts once, but new revision never inherits completion',()=>{
  const x=make(2,1);
  x.assignments.rows.push({...x.assignments.rows[0],assignmentId:'repeat'});
  assert.equal(deriveCourseProgress(x).enabled.percent,50);
  const next={...x.assignments.rows[0],assignmentId:'new',revision:'v2',completed:false};
  x.assignments.rows.push(next);
  assert.equal(deriveCourseProgress(x).full.reason,'assignment_outside_curriculum');
  x.plan.items.push(next);
  const result=deriveCourseProgress(x);
  assert.deepEqual([result.enabled.done,result.enabled.total,result.full.done,result.full.total],[1,3,1,3]);
});
test('excluded learner does not inherit unassigned completion',()=>{
  const x=make(2,1);
  x.assignments.rows[0].entitled=false;
  assert.equal(deriveCourseProgress(x).enabled.done,0);
  x.assignments.rows[1].studentId='other';
  assert.equal(deriveCourseProgress(x).enabled.reason,'scope_mismatch');
});
test('sharing is not a plan, and missing or contradictory evidence is not zero',()=>{
  const x=make(2,1);
  x.plan.authority='sharing_acl';
  assert.equal(deriveCourseProgress(x).full.reason,'unverified_curriculum');
  x.assignments.rows[1].completed=null;
  assert.equal(deriveCourseProgress(x).enabled.reason,'unknown_completion');
  x.assignments.rows[1].completed=false;
  x.assignments.rows.push({...x.assignments.rows[1],completed:true});
  assert.equal(deriveCourseProgress(x).enabled.reason,'conflicting_facts');
  x.assignments.complete=false;
  assert.equal(deriveCourseProgress(x).enabled.reason,'incomplete_assignments');
});
test('empty appropriate scope is not applicable; elevated/unverified scope is not readable',()=>{
  const x=make(2,0,0);
  assert.equal(deriveCourseProgress(x).enabled.state,'not_applicable');
  x.scope={...x.scope,verified:false};
  assert.equal(deriveCourseProgress(x).full.reason,'unverified_scope');
});

