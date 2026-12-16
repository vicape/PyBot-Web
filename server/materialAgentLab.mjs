import {reviewMaterialDraft,selectApprovedMaterial} from "./materialSourceReview.mjs";

// Isolated candidate. Every dependency must be implemented by the authenticated server.
const identifier = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(v);
const label = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
const kinds = new Set(['material','example','exercise','assignment']);
const modes = new Set(['clase','material','evaluacion']);
const languages = new Set(['es','en','de','pt','fr','ru']);
const isExact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));

function allowedScope(scope, contentId) {
  return scope?.id === contentId && scope?.authorizedEditor === true &&
    scope.visibility === 'private' && scope.status === 'draft' && identifier(scope.revision);
}

export function materialProposal(result, maxWords) {
  if (result?.finish !== 'complete' || !isExact(result?.lesson,['title','items'])) return null;
  const {title,items}=result.lesson;
  if (!label(title,160) || !Array.isArray(items) || items.length < 1 || items.length > 6) return null;
  let words=0;
  const seen=new Set();
  for(const item of items) {
    if (!isExact(item,['title','kind','text']) || !label(item.title,160) || !kinds.has(item.kind) ||
        !label(item.text,5000)) return null;
    const key=item.title.trim().toLowerCase();
    if(seen.has(key)) return null;
    seen.add(key);
    words+=item.text.trim().split(/\s+/u).length;
  }
  if(words>maxWords) return null;
  return {title:title.trim(),units:[{title:title.trim(),lessons:[{title:title.trim(),items:items.map(
    ({title,kind,text})=>({title:title.trim(),kind,text:text.trim()})
  )}]}]};
}

export async function generateForMaterial(req, deps) {
  const {contentId,topic,kind='material',language='es',maxWords=500,sourceApprovalId=null}=req??{};
  if (!identifier(contentId) || !label(topic,300) || !modes.has(kind) || !languages.has(language) ||
    (sourceApprovalId!==null && !identifier(sourceApprovalId)) || !Number.isInteger(maxWords) || maxWords<80 || maxWords>650) return {status:'invalid'};
  const actorId=await deps.authenticate();
  if (!identifier(actorId)) return {status:'auth'};
  const scope=await deps.readEditablePrivateMaterial({actorId,contentId});
  if (!allowedScope(scope,contentId)) return {status:'not_available'};
  // Only bounded curriculum metadata. Never forward request-shaped context, roster or personal data.
  const context={title:label(scope.title,160)?scope.title.trim():'',
    headings:(Array.isArray(scope.headings)?scope.headings:[]).slice(0,12)
      .filter(v=>label(v,160)).map(v=>v.trim())};
  // Only a trusted server dependency may supply already-approved curriculum excerpts;
  // a request body can't attach unreviewed text, choose a foreign source or opt out of checks.
  const sourceRef={actorId,contentId,revision:scope.revision,sourceApprovalId};
  let sources=[];
  if(sourceApprovalId!==null) {
    if(typeof deps.readApprovedSource!=="function")return {status:"stale"};
    const approved=await deps.readApprovedSource(sourceRef);
    sources=selectApprovedMaterial(approved?[approved]:[]);
    if(sources.length!==1)return {status:"stale"};
  } else if(typeof deps.getApprovedSources==="function") {
    sources=selectApprovedMaterial(await deps.getApprovedSources(sourceRef));
  }
  const modelInput={context,topic:topic.trim(),kind,language,maxWords};
  if(sources.length)modelInput.sources=sources.map(({id,label,excerpt})=>({id,label,excerpt}));
  let result;
  if (typeof deps.runFreeGeneration === "function") {
    result=await deps.runFreeGeneration({actorId,contentId,...modelInput});
  } else {
    // Kept for the isolated fake provider fixture; the release gateway has no alternate model path.
    const budget=await deps.reserveVerifiedFreeQuota({actorId,contentId,maxWords});
    if (budget?.granted!==true || budget?.verifiedFree!==true || budget?.durable!==true ||
        !identifier(budget.id)) return {status:'unavailable'};
    result=await deps.generateStructured({budgetId:budget.id,...modelInput});
  }
  const proposal=materialProposal(result,maxWords);
  if(!proposal) return {status:'regenerate'};
  const quality=reviewMaterialDraft(result.lesson,result.evidence,sources);
  // A contradicted preview is never staged, so a button or API POST cannot save it.
  if(quality.status==="contradiction")return {status:"contradiction",quality};
  const reviewId=await deps.storeBoundedPreview({...sourceRef,proposal});
  if (!identifier(reviewId)) return {status:'unavailable'};
  return {status:'preview',contentId,revision:scope.revision,reviewId,proposal,quality};
}

// The real writer must atomically check (actor, owned private draft, expected revision)
// and append a pending proposal. It must never invoke the existing apply operation.
export async function saveReviewedProposal(req,deps) {
  const {contentId,revision,confirmed,reviewId}=req??{};
  if(confirmed!==true || !identifier(contentId) || !identifier(revision) || !identifier(reviewId)) {
    return {status:'invalid'};
  }
  const actorId=await deps.authenticate();
  if(!identifier(actorId)) return {status:'auth'};
  // Storage resolves a server-issued preview ID, never a client-supplied proposal payload.
  const result=await deps.appendPendingFromPreview({actorId,contentId,revision,reviewId});
  return result?.pending===true && identifier(result.id) ?
    {status:'proposed',id:result.id,published:false,assigned:false} : {status:'not_available'};
}
