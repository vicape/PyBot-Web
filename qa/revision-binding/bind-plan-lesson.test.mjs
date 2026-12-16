import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {freezeSnapshotItem} from '../../src/platform/contentAssignApi.js';
import {bindPlanLesson} from './bind-plan-lesson.mjs';

const u=(n)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const digest=(x)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const key=(m,item)=>digest([m.contentId,m.lessonId,item.id]);
const revision=(i)=>digest(['reading-revision-v1',{type:i.type,title:i.title,text:i.content.body,required:i.config.required!==false}]);

const context=()=>{
 const material={ownerId:u(1),contentId:u(2),unitId:u(3),lessonId:u(4),items:[10,11].map((n,i)=>({
     id:u(n),lesson_id:u(4),position:i+1,type:'material',title:'Lectura '+n,content:{body:'Texto de la historia de Córdoba.'},config:{required:i===0}
   })),document_json:[]};
 const activity={id:u(5),course_id:u(6),content_source_type:'lesson',content_source_id:u(4),
  content_snapshot:{
    schemaVersion:3,sourceType:'lesson',sourceId:material.lessonId,contentId:material.contentId,unitId:material.unitId,
    mediaOwnerId:material.ownerId,document_json:[],items:material.items.map(freezeSnapshotItem)
  }};
 return {actorId:u(1),courseId:u(6),teacher:true,currentPlanVersion:1,material,activity,
   approvedRevisions:new Map(material.items.map(item=>[key(material,item),new Set([revision(item)])]))};
};
const bind=(c,overrides={})=>bindPlanLesson({courseId:u(6),activityId:u(5),expectedPlanVersion:1,
 tx:{loadAuthorizedPublicationContext:async()=>c},...overrides});
test('valid reading: repeat and cosmetic reordering resolve to the same revisions',async()=>{
 const c=context();
 const a=await bind(c);
 assert.equal(a.state,'verified_candidate');
 assert.equal(a.bindings.length,2);
 c.material.items.reverse()[0].position=19;
 c.activity.content_snapshot.items[0].position=20;
 c.activity.content_snapshot.items[0].config.completion_rule='none';
 c.activity.content_snapshot.items[0].revision='client metadata is not authoritative';
 const b=await bind(c);
 assert.deepEqual(a,b);
});
test('pedagogical edits and changed required setting do not borrow an old revision',async()=>{
 const c=context();
 c.material.items[0].content.body='Texto revisado.';
 assert.equal((await bind(c)).reason,'snapshot_mismatch');
 c.activity.content_snapshot.items[0]=freezeSnapshotItem(c.material.items[0]);
 assert.equal((await bind(c)).reason,'revision_not_in_plan');
 const item=c.material.items[0];
 c.approvedRevisions.get(key(c.material,item)).add(revision(item));
 const b=await bind(c);
 assert.equal(b.state,'verified_candidate');
 c.activity.content_snapshot.items[0].config.required=false;
 assert.equal((await bind(c)).reason,'snapshot_mismatch');
});
test('community-derived teacher copy remains separate, never aliases its original',async()=>{
 const a=context(), b=context();
 const old=await bind(a);
 b.material.contentId=u(12); b.material.originalContentId=a.material.contentId;
 b.activity.content_snapshot.contentId=b.material.contentId;
 assert.equal((await bind(b)).reason,'revision_not_in_plan');
 const i=b.material.items[0];
 b.approvedRevisions=new Map(b.material.items.map(item=>[key(b.material,item),new Set([revision(item)])]));
 const local=await bind(b);
 assert.equal(local.state,'verified_candidate');
 assert.notEqual(local.bindings[0].sourceKey,old.bindings[0].sourceKey);
 assert.equal(local.bindings[0].revision,revision(i));
});
test('legacy, links, media, unknown configs and incomplete structures stay unavailable',async()=>{
 for (const mutate of [
  c=>{c.activity.content_snapshot.schemaVersion=2;},
  c=>{c.material.items[0].content.url='https://example.test/file';},
  c=>{c.material.items[0].content.body='https://example.test/reading';},
  c=>{c.material.items[0].config.completion_rule='custom';},
  c=>{c.material.items[0].type='video';},
  c=>{c.material.document_json=[{type:'paragraph'}];},
  c=>{c.activity.content_snapshot.items.pop();},
  c=>{c.activity.content_snapshot.items[1]=c.activity.content_snapshot.items[0];},
  c=>{c.material.items[0].lesson_id=u(55);},
 ]) {
  const c=context(); mutate(c); const result=await bind(c);
  assert.equal(result.state,'unavailable'); assert.ok(!Object.hasOwn(result,'bindings'));
 }
});
test('no plan, no scope, wrong owner and stale plan fail independently',async()=>{
 for (const [mutate,reason] of [
  [c=>{c.currentPlanVersion=null;},'plan_absent_or_changed'],
  [c=>{c.currentPlanVersion=2;},'plan_absent_or_changed'],
  [c=>{c.teacher=false;},'scope_not_verified'],
  [c=>{c.activity.course_id=u(99);},'scope_not_verified'],
  [c=>{c.material.ownerId=u(99);},'source_not_verified'],
  [c=>{c.activity.content_snapshot.unitId=u(99);},'source_not_verified'],
 ]) {
  const c=context(); mutate(c); assert.equal((await bind(c)).reason,reason);
 }
});
