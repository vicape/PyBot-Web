import test from "node:test";
import assert from "node:assert/strict";
import { deriveAssignedProgressBySection, deriveAssignedProgressMetrics } from "../src/platform/assignedProgressMetrics.js";
import { deriveLearningStatusAggregates } from "../src/platform/learningStatus.js";

const specs = [
  ["material",18,14], ["video",10,8], ["exercise",12,8],
  ["assignment",5,3], ["quiz",3,2], ["assessment",2,1],
];
const items = specs.flatMap(([type,total]) => Array.from({length:total},(_,i)=>({
  snapshotItemId:type+"-"+i, sourceItemId:"src-"+type+"-"+i,type, config:{required:true},
})));
const getStatuses = (snapshotItems, completed) => deriveLearningStatusAggregates({
  snapshotItems,
  progressByItemId:Object.fromEntries(completed.map((id) => [id,{status:"completed"}])),
}).items;

test("the master acceptance fixture gives 36 of 50 with the expected counts across six types", () => {
  const completed = specs.flatMap(([type,,done])=>Array.from({length:done},(_,i)=>type+"-"+i));
  const metrics = deriveAssignedProgressMetrics(items,getStatuses(items,completed));
  assert.deepEqual(metrics.enabled,{completed:36,total:50,percent:72});
  assert.deepEqual(metrics.required,metrics.enabled);
  assert.deepEqual(metrics.optional,{completed:0,total:0,percent:null});
  for(const [type,total,done] of specs) {
    assert.equal(metrics.byType[type].completed,done);
    assert.equal(metrics.byType[type].total,total);
  }
});

test("all 50 completed yield 50/50 and 100%, using the same derivation", () => {
  const statuses = getStatuses(items,items.map(item=>item.snapshotItemId));
  assert.deepEqual(deriveAssignedProgressMetrics(items,statuses).enabled,{completed:50,total:50,percent:100});
});

test("optional, required and enabled are independent; duplicate snapshots and historical items never inflate counts", () => {
  const required = {...items[0]};
  const optional = {...items[1],config:{required:false}};
  const active = [required,optional,optional];
  const statuses = getStatuses([...active,items[2]],[optional.snapshotItemId,items[2].snapshotItemId]);
  const metrics = deriveAssignedProgressMetrics(active,statuses);
  assert.deepEqual(metrics.enabled,{completed:1,total:2,percent:50});
  assert.deepEqual(metrics.required,{completed:0,total:1,percent:0});
  assert.deepEqual(metrics.optional,{completed:1,total:1,percent:100});
});

test("missing data and conflicting snapshot identity do not produce a fabricated zero", () => {
  assert.equal(deriveAssignedProgressMetrics(items,{}),null);
  const statuses=getStatuses([items[0]],[]);
  assert.equal(deriveAssignedProgressMetrics([items[0],{...items[0],config:{required:false}}],statuses),null);
  assert.deepEqual(deriveAssignedProgressMetrics([],{}).enabled,{completed:0,total:0,percent:null});
});

test("assigned sections preserve counts, optional-only lessons and deduplicate repeated identities",()=>{
 const a={...items[0],snapshotItemId:"a",unitId:"u1",lessonId:"l1",config:{required:true}};
 const b={...items[0],snapshotItemId:"b",unitId:"u1",lessonId:"l2",config:{required:false}};
 const c={...items[0],snapshotItemId:"c",unitId:"u2",lessonId:"l3",config:{required:true}};
 const records=Object.fromEntries([["a","completed"],["b","completed"],["c","not_started"]].map(([id,status])=>[id,{progress:{status}}]));
 const parent=deriveAssignedProgressMetrics([a,b,c,a],records);
 const scoped=deriveAssignedProgressBySection([a,b,c,a],records);
 for(const kind of ["enabled","required","optional"]){
   assert.equal(scoped.reduce((n,u)=>n+u.metrics[kind].total,0),parent[kind].total);
   assert.equal(scoped.flatMap(u=>u.lessons).reduce((n,l)=>n+l.metrics[kind].completed,0),parent[kind].completed);
 }
 assert.deepEqual(scoped[0].lessons[1].metrics.required,{completed:0,total:0,percent:null});
 assert.equal(deriveAssignedProgressBySection([a,{...a,lessonId:"moved"}],records),null);
 assert.equal(deriveAssignedProgressBySection([a,{...c,lessonId:a.lessonId}],records),null);
 assert.equal(deriveAssignedProgressBySection([a,{...b,unitId:null}],records),null);
});
