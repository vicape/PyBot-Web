// Disposable UI harness. This explicit projection never returns stored keys or learner-authored data.
const string = (x) => typeof x==="string"?x.slice(0,2000):"";
const number = (x) => typeof x==="number"&&Number.isFinite(x)&&x>=0?x:null;

export function summarizeAuthorizedTimeline(value) {
 if(value?.ok!==true||!Array.isArray(value.events))return {state:"unavailable"};
 if(!value.events.length)return {state:"not_captured"};
 const visible=[];
 for(const event of value.events.slice(0,20)){
  const publishedAt=Date.parse(event.publishedAt||"");
  const {criteria,mode}=event.definition||{};
  if(!Number.isSafeInteger(event.version)||event.version<1||!Number.isFinite(publishedAt)
   ||!Array.isArray(criteria)||criteria.length===0||criteria.length>150
   ||!Array.isArray(event.results)||criteria.length!==event.results.length
   ||!["qualitative","points"].includes(mode)){return {state:"unavailable"};}
  const scores=new Map(event.results.map(r=>[r?.criterionId,r]));
  if(scores.size!==event.results.length)return {state:"unavailable"};
  const used=new Set(), rows=[];
  for(const c of criteria){
   const key=c?.criterionId;
   const r=scores.get(key);
   if(typeof key!=="string"||!key||used.has(key)||!r)return {state:"unavailable"};
   used.add(key);
   const points=mode==="points"?number(r.points):null, max=mode==="points"?number(c.maxPoints):null;
   if(points!==null&&max!==null&&points>max)return {state:"unavailable"};
   rows.push({title:string(c.name),description:string(c.description),level:string(r.levelName),definition:string(r.levelDescriptor),points,max});
  }
  visible.push({version:event.version,at:new Date(publishedAt).toISOString(),mode,rows});
 }
 return {state:"available",events:visible};
}

