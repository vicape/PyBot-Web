import test from "node:test";
import assert from "node:assert/strict";
import {readStudyPdf} from "../../server/agentLabPdf.js";
import {prepareLabRequest,modelBrief,validateDraft,expandValidatedDraft,DRAFT_FIELDS,detectParameters} from "../../src/lib/agentLabDraft.js";

function pdf(pages){
  const objects=["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Count "+pages.length+" /Kids ["+pages.map((_,i)=>(4+i*2)+" 0 R").join(" ")+"] >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  pages.forEach((s,i)=>{
    const stream="BT /F1 10 Tf 20 700 Td ("+s+") Tj ET";
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents "+(5+i*2)+" 0 R >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream");
  });
  let out="%PDF-1.4\n"; const xref=[0];
  objects.forEach((obj,i)=>{xref.push(out.length);out+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";});
  const ptr=out.length;
  out+="xref\n0 "+xref.length+"\n0000000000 65535 f \n"+xref.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+xref.length+" /Root 1 0 R >>\nstartxref\n"+ptr+"\n%%EOF\n";
  return Buffer.from(out);
}
test("PDF text is tied to its real page; ranges and unreadable scans are not silently ignored",async()=>{
  const input=pdf(["Table of contents for the human vibration meter and accessories","Calibration uses a separate vibration calibrator and an accelerometer"]);
  const r=await readStudyPdf(input,{pageStart:2,pageEnd:2,query:"calibration"});
  assert.deepEqual(r.pages.map(p=>p.number),[2]);assert.match(r.pages[0].text,/separate vibration calibrator/);assert.equal(r.totalPages,2);assert.equal(r.partial,true);
  await assert.rejects(readStudyPdf(input,{pageStart:3}),/no tiene esa página/);
  await assert.rejects(readStudyPdf(pdf([""])),/no tiene texto legible/);
});
test("explicit 1400-word goal flags a 302-word draft rather than treating it as complete",()=>{
  const params={type:"guide",topic:"SV106",maxWords:1400};
  assert.equal(detectParameters("Una guía de 1.400 palabras").maxWords,"1400");
  const p=prepareLabRequest({parameters:params,lengthGoal:true});
  assert.equal(JSON.parse(modelBrief(p)).minimumWords,1120);assert.equal(p.lengthTarget,1302);
  const short=Object.fromEntries(DRAFT_FIELDS.map((k,i)=>[k,i===0?"Medidor": "respuesta ".repeat(i===1?43:43)]));
  assert.equal(validateDraft(JSON.stringify(short),p).tooShort,true);
  const complete=Object.fromEntries(DRAFT_FIELDS.map(k=>[k,"respuesta ".repeat(160)]));
  assert.deepEqual(validateDraft(JSON.stringify(complete),p).issues,[]);
  assert.equal(prepareLabRequest({parameters:params,lengthGoal:true,compact:true}).minWords,0);
});
test("a guide receives verified excerpts and flags invented citations",()=>{
  const p=prepareLabRequest({parameters:{type:"guide",topic:"SV106"},study:{
    title:"SV106 Manual",topics:[{page:22,label:"Página PDF 22",evidence:"Start measurement after checking the input channel."}]}});
  assert.equal(JSON.parse(modelBrief(p)).confirmedStudyTopics[0].page,22);
  const raw=Object.fromEntries(DRAFT_FIELDS.map(k=>[k,"Una sección."]));
  assert.match(validateDraft(JSON.stringify(raw),p).issues.join(" "),/no se pudo verificar/i);
  const validated=validateDraft(JSON.stringify({...raw,studyEvidence:[{id:1,quote:"checking the input channel"}]}),p);
  assert.equal(validated.draft.studyEvidence[0].page,22);
  assert.deepEqual(validated.issues,[]);
});
test("expansion preserves sections and citations, and never replaces a draft with a shorter or oversized one",()=>{
  const p=prepareLabRequest({parameters:{type:"guide",topic:"Medición",maxWords:1400},lengthGoal:true,study:{title:"Manual",topics:[{page:15,label:"Página PDF 15",evidence:"Verificar primero la conexión del sensor."}]}});
  const raw=Object.fromEntries(DRAFT_FIELDS.map(k=>[k,"detalle ".repeat(105)]));
  const first=validateDraft(JSON.stringify({...raw,studyEvidence:[{id:1,quote:"conexión del sensor"}]}),p);
  assert.equal(first.tooShort,true);
  const result=expandValidatedDraft(JSON.stringify({additions:[
    {section:"activity",text:"práctica ".repeat(230)},
    {section:"development",text:"criterio ".repeat(180)},
    {section:"closing",text:"comprobación ".repeat(450)},
  ]}),first,p);
  assert.ok(result.words>=1120&&result.words<=1400);
  assert.ok(result.draft.activity.startsWith(first.draft.activity));
  assert.deepEqual(result.draft.studyEvidence,first.draft.studyEvidence);
  assert.equal(expandValidatedDraft("malformed",first,p),first);
});
