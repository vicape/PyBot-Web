// This is a conservative review of explicitly curated facts; it cannot certify a lesson's accuracy.
const MAX_SOURCES=4;
const tidy=s=>typeof s==="string"?s.normalize("NFC").replace(/\s+/gu," ").trim():"";
const fold=s=>tidy(s).normalize("NFD").replace(/\p{Mark}/gu,"").toLowerCase();
const id=s=>typeof s==="string"&&/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(s);
const types={
  year:()=>/(?<!\d)(?:1[0-9]{3}|20[0-9]{2})(?!\d)/gu,
  degrees:()=>/(?<!\d)\d{1,3}(?=\s*(?:°|grados?\b))/gu,
};
const hits=(s,unit)=>Object.hasOwn(types,unit)?[...s.matchAll(types[unit]())].map(x=>Number(x[0])):[];
const names=s=>Array.isArray(s)&&s.length>0&&s.length<=4&&s.every(v=>typeof v==="string"&&fold(v).length>=6&&fold(v).length<=95);
// Use text matched literally in approved material; do not accept user-supplied URLs or model-cited URLs.
export function selectApprovedMaterial(input) {
  if(!Array.isArray(input))return [];
  const known=new Set();
  return input.slice(0,MAX_SOURCES).flatMap(s=>{
    const excerpt=tidy(s?.excerpt), label=tidy(s?.label);
    if (!id(s?.id)||known.has(s.id)||!label||label.length>100||!excerpt||excerpt.length>900) return [];
    known.add(s.id);
    const checks=(Array.isArray(s.checks)?s.checks:[]).slice(0,4).flatMap(c=>{
      const quote=tidy(c?.quote);
      if(!id(c?.id)||!names(c?.phrases)||!quote||!excerpt.includes(quote)||!Number.isSafeInteger(c.number)||
        hits(fold(quote),c.unit).length!==1||hits(fold(quote),c.unit)[0]!==c.number)return [];
      return [{id:c.id,phrases:c.phrases.map(fold),unit:c.unit,number:c.number,quote}];
    });
    return [{id:s.id,label,excerpt,checks}];
  });
}

export function reviewMaterialDraft(lesson,modelEvidence,approved) {
  const sources=selectApprovedMaterial(approved);
  const byId=new Map(sources.map(s=>[s.id,s]));
  const items=Array.isArray(lesson?.items)?lesson.items:[];
  const found=[],literal=[],suspect=[];
  for(const link of Array.isArray(modelEvidence)?modelEvidence.slice(0,12):[]){
    const source=byId.get(link?.sourceId), quote=tidy(link?.quote);
    if(Number.isInteger(link?.item)&&link.item>=0&&link.item<items.length&&source&&quote.length>=20&&quote.length<=300&&source.excerpt.includes(quote))
      literal.push({item:link.item,source:source.label,quote});
    else suspect.push({kind:"unverified_quote"});
  }
  sources.forEach(source=>source.checks.forEach(check=>{
    items.forEach((item,itemIndex)=>{
      for(const clause of fold(item?.text).split(/[.!?;\n]/u)){
        if(!check.phrases.some(phrase=>clause.includes(phrase)))continue;
        if(/\b(?:no|nunca|jamas|supuesto|hipotetico|hipotetica|hipotesis|si)\b/u.test(clause)) continue;
        const numbers=[...new Set(hits(clause,check.unit))];
        if(numbers.length!==1) continue;
        if(check.unit==="degrees" && new Set([...clause.matchAll(/\d+/gu)].map(x=>Number(x[0]))).size>1)continue;
        const details={item:itemIndex,source:source.label,quote:check.quote};
        if(numbers[0]!==check.number)found.push(details);
        else literal.push(details);
      }
    });
  }));
  const status=found.length?"contradiction":!sources.length?"no_sources":
    literal.length&&!suspect.length?"evidence_matched":"unverified";
  return {status,evidence:literal.slice(0,4),conflicts:found.slice(0,4),suspectCount:suspect.length};
}
