const STOP=new Set(("para sobre clase guia quiero prepara usando escribi manual with from create instrumento fragmentos complete spanish material estudiar ejemplo debe recursos texto contenido anexa completo preparar pagina alumno edades incluye incluir explica preguntas paso pasos").split(" "));
const normalize=value=>String(value||"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const tokens=value=>normalize(value).match(/[\p{L}\p{N}]+/gu)||[];
const equivalents=[
 [/encend|interruptor|arranc|poner en marcha/,["switching the instrument on","switch the power on","power on","start-up","turn on"]],
 [/prepar|puesta en marcha|configur|ajust/,["initial setup","getting started","configuration","set up","preparation"]],
 [/medic|medir|ensayo/,["starting measurement","start a measurement","measurement procedure","measuring","measure"]],
 [/guard|export|almacen|grab/,["save the results","save the file","saving","export","storage"]],
 [/calibr|sensor|transduct/,["calibration","transducer","sensor"]],
 [/decada perdida|argentina|inflaci|deuda|crisis/,["inflation","debt","crisis","argentina","lost decade"]],
 [/historia|cronolog|antecedent/,["history","timeline","background"]],
 [/caus|consecuenc|efecto/,["causes","effects","consequences"]],
 [/corrient|circuit|voltaj/,["current","circuit","voltage"]],
 [/bucl|iterac|repeticion/,["loops","iteration","for","range","while"]],
 [/fracc|denominador|numerador/,["fraction","denominator","numerator"]],
 [/ciclo del agua|evaporaci|condensaci/,["water cycle","evaporation","condensation"]],
];
const roleHints={
 assessment:["worked example","practice","exercise","examples","ejercicio","práctica","ejemplo resuelto","actividad"],
 lesson:["definition","example","explanation","concept","definición","explicación","ejemplo"],
 guide:["procedure","step by step","example","how to","procedimiento","ejemplo","instrucciones"],
 rubric:["criteria","deliverable","requirements","criterios","entrega","requisitos"],
 project:["challenge","materials","deliverable","desafío","materiales","entrega"]
};
function window(text,normalized,hits,max){
 if(text.length<=max)return text;
 const strongest=hits.find(t=>normalized.includes(t));
 const at=strongest?normalized.indexOf(strongest):0;
 let start=Math.max(0,Math.min(text.length-max,at-250));
 if(start>0){const next=text.indexOf(" ",start);if(next>=0&&next<start+35)start=next+1;}
 return text.slice(start,start+max).trim();
}
export function selectStudyPassages(pages,{query="",type="",limit=8500,maxPages=6}={}){
 const q=normalize(query.replace(/https?:\/\/\S+/gi,"").slice(0,1250));
 const core=[...new Set(tokens(q).filter(t=>t.length>=4&&!STOP.has(t)&&!/^\d+$/.test(t)))].slice(0,30);
 const groups=equivalents.filter(([pattern])=>pattern.test(q)).map(([,phrases])=>phrases);
 const entries=pages.map(p=>{
  const clean=normalize(p.text);
  const words=new Set(tokens(clean));
  const front=/(table of contents|indice general|contents\s+1\b)/.test(clean.slice(0,420))||
    (p.number<=3&&/(this user.s manual presents|all rights reserved|copyright\s*©)/.test(clean.slice(0,920)));
  return {...p,clean,words,front};
 });
 const found=(p,t)=>t.includes(" ")?p.clean.includes(t):p.words.has(t)|| (t.length>=6&&p.clean.includes(t));
 const df=Object.fromEntries(core.map(t=>[t,entries.filter(p=>found(p,t)).length]));
 const scored=entries.map(p=>{
  const matches=core.filter(t=>found(p,t));
  const phraseHits=groups.flat().filter(t=>found(p,t)).sort((a,b)=>b.length-a.length);
  const groupHits=groups.map(g=>g.reduce((m,t)=>Math.max(m,found(p,t)?(t.includes(" ")?6:2):0),0));
  const hints=roleHints[type]||[];
  const content=matches.reduce((n,t)=>n+Math.log1p(entries.length/(1+df[t])),0)+groupHits.reduce((a,b)=>a+b,0);
  const bonus=content>0?hints.filter(t=>found(p,normalize(t))).length*.28:0;
  return {...p,groupHits,hits:[...phraseHits,...matches],score:content+bonus-(p.front?8:0)};
 });
 const rank=(a,b)=>b.score-a.score||a.number-b.number;
 const pool=scored.sort(rank);
 const selected=[];
 const add=p=>{if(p&&selected.length<maxPages&&!selected.includes(p))selected.push(p);};
 // Give distinct parts of the task a chance; no model call to scan the document.
 for(let i=0;i<Math.min(groups.length,4);i++){
  const ordered=pool.filter(p=>!p.front&&p.groupHits[i]>0).sort((a,b)=>b.groupHits[i]-a.groupHits[i]||rank(a,b));
  add(ordered[0]);
 }
 for(const p of pool){if(p.score>0)add(p);}
 if(!selected.length)for(const p of pool.slice(0,Math.min(3,maxPages)))add(p);
 let left=limit;
 return selected.sort((a,b)=>a.number-b.number).flatMap((p,i)=>{
  const ceiling=Math.min(2250,Math.floor(left/(selected.length-i))-32);
  if(ceiling<50)return [];
  const text=window(p.text,p.clean,p.hits,ceiling);
  left-=text.length+32;
  return [{number:p.number,text}];
 });
}
