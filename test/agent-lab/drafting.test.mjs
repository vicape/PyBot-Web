import test from 'node:test';
import assert from 'node:assert/strict';
import {detectParameters,prepareLabRequest,validateDraft,wordCount, modelBrief} from '../../src/lib/agentLabDraft.js';
import {labImages} from '../../src/lib/agentLabImages.js';
const a={title:'Discurso',url:'https://example.org/a',text:'La inflación era señal de desorganización.'};
const b={title:'Memoria',text:'El Banco Central señaló la escasez de reservas.'};
const input={parameters:{type:'lesson',topic:'La década perdida',duration:50,maxWords:90,language:'es'},sources:[a,b]};
const data={title:"La década perdida",objective:"Comparar perspectivas.",opening:"Leer la consigna.",development:"Distinguir diagnóstico y causa.",activity:"Comparar las fuentes.",closing:"Compartir evidencias.",exitQuestion:"¿En qué se distinguen?",sampleAnswer:"Una señala un síntoma; la otra, un factor.",evidence:[{sourceId:"A",quote:"señal de desorganización"},{sourceId:"B",quote:"escasez de reservas"}]};
test('natural instructions propose common fields; multilingual and custom values work',()=>{
  assert.deepEqual(detectParameters("Armame una guía de Ciencias en alemán para 15 años de 1 hora y 30 minutos, hasta 500 palabras"),
    {language:"de",type:"guide",level:"15 años",hours:"1",minutes:"30",maxWords:"500",subject:"Ciencias"});
  const p=prepareLabRequest({...input,parameters:{...input.parameters,type:"other",customType:"Karte",language:"other",customLanguage:"Valenciano"}});
  assert.equal(p.typeName,"Karte");assert.equal(p.languageName,"Valenciano");assert.equal(JSON.parse(modelBrief(p)).language,"Valenciano");
  assert.ok(wordCount("这是一节历史课","zh")>1);
});
test('class blocks sum exactly; input sources remain verbatim; no untrusted links fetched',()=>{
  const p=prepareLabRequest(input);
  assert.deepEqual(p.minutes,[5,15,20,10]);assert.equal(p.sources[0].text,a.text);
  assert.ok(prepareLabRequest({...input,sources:[{...a,url:"javascript:alert(1)"}]}).error);
  assert.equal(prepareLabRequest({...input,parameters:{...input.parameters,duration:5}}).minutes.reduce((s,x)=>s+x,0),5);
});
test('complete draft; missing closure and misquoted evidence are flagged; over-limit drafts are not clipped',()=>{
  const p=prepareLabRequest(input);
  assert.deepEqual(validateDraft(JSON.stringify(data),p).issues,[]);
  let alleged={...data,closing:"",evidence:[{sourceId:"A",quote:"La causa fue la desorganización"},{sourceId:"B",quote:"escasez de reservas"}]};
  assert.equal(validateDraft(JSON.stringify(alleged),p).issues.length,3);
  assert.equal(validateDraft(JSON.stringify({...data,development:"historia ".repeat(200)}),p).draft,null);
  assert.equal(validateDraft(JSON.stringify(data),p,true).draft,null);
});
test('Openverse only accepts attributed eligible pictures and uses catalog thumbnails',async()=>{
  const id="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const resp=await labImages("El Niño",async(url,opt)=>{
    assert.equal(url.origin,"https://api.openverse.org");assert.equal(url.searchParams.get("q"),"El Niño");assert.equal(opt.redirect,"error");
    const base={id,license:"by",license_url:"https://creativecommons.org/licenses/by/4.0/",foreign_landing_url:"https://example.org/photo",title:"Mapa",creator:"Autora"};
    return Response.json({results:[{...base,mature:true},{...base,creator:""},{...base,foreign_landing_url:"javascript:alert(1)"},base]});
  });
  assert.equal(resp.images.length,1);assert.equal(resp.images[0].alt,"Mapa");assert.equal(resp.images[0].creator,"Autora");
  assert.equal(resp.images[0].src,"https://api.openverse.org/v1/images/"+id+"/thumb/");
  assert.equal((await labImages("x",async()=>new Response("",{status:429}))).imageStatus,"unavailable");
});
