// Lab only. Call from a trusted server transaction, never as a client validation API.
import { createHash } from 'node:crypto';

const id = (s) => typeof s === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const object=(x)=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const hash=(value)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=(reason)=>({state:'unavailable',reason});

// Intentionally tiny admissible subset. Structured documents and media need their own
// version/validation contract. URLs, paths and other references are not attestation.
const plain=(x)=> typeof x==='string'&&x.length<=32000 &&
  !/[<>{}\[\]\\]/u.test(x) &&
  !/(?:https?:|data:|blob:|www\.|\/\/|\b(?:attachment|embed|iframe):)/iu.test(x);

const itemProjection=(item)=>{
  if(!object(item)||item.type!=='material'||!plain(item.title)||!object(item.content)
     ||!object(item.config)||Object.keys(item.content).sort().join(',')!=='body'
     ||!plain(item.content.body)||!item.content.body.trim()
     ||Object.keys(item.config).some(k=>k!=='required'&&k!=='completion_rule')
     ||(Object.hasOwn(item.config,'required')&&typeof item.config.required!=='boolean') || item.config.completion_rule!==undefined && !['none','marked_complete'].includes(item.config.completion_rule)) return null;
  return {type:item.type,title:item.title,text:item.content.body,required:item.config.required!==false};
};

export async function bindPlanLesson({tx,courseId,activityId,expectedPlanVersion}={}) {
  if(!id(courseId)||!id(activityId)||!Number.isSafeInteger(expectedPlanVersion)||expectedPlanVersion<1)
    return fail('request_invalid');
  const context=await tx.loadAuthorizedPublicationContext({courseId,activityId});
  if(!context||context.courseId!==courseId||context.activity?.id!==activityId
      ||context.activity?.course_id!==courseId || context.teacher!==true || !id(context.actorId))
    return fail('scope_not_verified');
  if(context.currentPlanVersion!==expectedPlanVersion) return fail('plan_absent_or_changed');
  const a=context.activity, snapshot=a.content_snapshot, material=context.material;
  if(a.content_source_type!=='lesson'||snapshot?.schemaVersion!==3||snapshot?.sourceType!=='lesson')
    return fail('unsupported_snapshot');
  if(!material||material.ownerId!==context.actorId||!id(material.contentId)||!id(material.unitId)||!id(material.lessonId)
     ||a.content_source_id!==material.lessonId||snapshot.sourceId!==material.lessonId
     ||snapshot.contentId!==material.contentId||snapshot.unitId!==material.unitId
     ||snapshot.mediaOwnerId!==material.ownerId)
    return fail('source_not_verified');
  if(!Array.isArray(material.document_json)||material.document_json.length
      ||!Array.isArray(snapshot.document_json)||snapshot.document_json.length
      ||!Array.isArray(material.items)||!Array.isArray(snapshot.items)
      ||material.items.length !== snapshot.items.length||!material.items.length||material.items.length>150)
    return fail('unverified_item_set');

  const items=new Map();
  for(const item of material.items) {
    if(!id(item?.id)||item.lesson_id!==material.lessonId||items.has(item.id)) return fail('unverified_item_set');
    items.set(item.id,item);
  }
  const seen=new Set(),bindings=[];
  for(const item of snapshot.items) {
    if(!id(item?.sourceItemId)||item.snapshotItemId!==item.sourceItemId||seen.has(item.sourceItemId))
      return fail('unverified_item_set');
    seen.add(item.sourceItemId);
    const a=itemProjection(items.get(item.sourceItemId)), b=itemProjection(item);
    if(!a||!b) return fail('source_format_not_verified');
    if(hash(a)!==hash(b)) return fail('snapshot_mismatch');
    // Identity is the local teacher-owned copy, never mutable lineage metadata.
    const sourceKey=hash([material.contentId,material.lessonId,item.sourceItemId]);
    const revision=hash(['reading-revision-v1',a]);
    bindings.push({sourceKey,revision,itemId:item.sourceItemId,snapshotItemId:item.snapshotItemId});
  }
  for(const entry of bindings) {
    if(!context.approvedRevisions?.get(entry.sourceKey)?.has(entry.revision))
      return fail('revision_not_in_plan');
  }
  // The caller can persist all bindings within the same trusted transaction once the
  // course authorization, material, plan version and activity write are locked/verified.
  return {state:'verified_candidate',bindings};
}

