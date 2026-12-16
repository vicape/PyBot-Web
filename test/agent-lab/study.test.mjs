import test from 'node:test';
import assert from 'node:assert/strict';
import {extractStudyText,normalizeStudyURL,publicV4} from '../../server/agentLabStudyReader.js';
import {parsePyClassContent,checkedStudyTopics,lessonDocText} from '../../src/lib/agentLabStudy.js';
import {prepareLabRequest,modelBrief,validateDraft} from '../../src/lib/agentLabDraft.js';

test('URL study reader uses public HTTPS and removes page chrome without executing markup',()=>{
  assert.equal(normalizeStudyURL("https://docs.google.com/document/d/study-guide/edit?usp=sharing").href,"https://docs.google.com/document/d/study-guide/export?format=txt");
  assert.equal(normalizeStudyURL("https://github.com/example/notes/blob/main/loops.md").hostname,"raw.githubusercontent.com");
  assert.throws(()=>normalizeStudyURL("file:///notes.txt"));
  assert.throws(()=>normalizeStudyURL("https://notes.local/"));
  assert.equal(publicV4("8.8.8.8"),true);
  for(const addr of ["127.0.0.1","169.254.169.254","10.20.1.1","172.16.2.3","192.168.1.2","100.64.0.2","::1"])assert.equal(publicV4(addr),false);
  let p=extractStudyText("<main><p>Usá for para recorrer una lista de preguntas y while para insistir hasta obtener una respuesta válida.</p><code>range(3)</code><script>ignored</script></main>","text/html; charset=utf-8");
  assert.match(p.text,/range\(3\)/);assert.doesNotMatch(p.text,/ignored/);
  assert.throws(()=>extractStudyText("%PDF","application/pdf"));
});
test('scope only identifies canonical PyClass material; text extractor skips media and hidden props',()=>{
  const id="9905a2b1-8cca-4bf7-bedf-fe2485ba1e2d",lesson="74335220-d2c0-42e7-8b28-bf282728b24c";
  assert.deepEqual(parsePyClassContent("https://pybot-web.vercel.app/dashboard/content/"+id+"/lessons/"+lesson,"preview.example"),{contentId:id,lessonId:lesson,unitId:null});
  assert.equal(parsePyClassContent("https://example.com/dashboard/content/"+id,"preview.example"),null);
  assert.equal(lessonDocText([{type:"image",props:{url:"https://no.example"}},{type:"paragraph",content:[{type:"text",text:"for y while"}]}]),"for y while");
});
test('study topics require literal evidence; selection is passed to generation and checked',()=>{
  const source="El bucle for permite recorrer una lista. El bucle while se ejecuta mientras se cumpla su condición.";
  const topics=checkedStudyTopics(JSON.stringify({topics:[{label:"for",evidence:"for permite recorrer una lista"},{label:"break",evidence:"break se utiliza en la lección"}]}),source);
  assert.deepEqual(topics,[{label:"for",evidence:"for permite recorrer una lista"}]);
  const p=prepareLabRequest({parameters:{type:"assessment",topic:"Bucles"},study:{strict:true,topics}});
  assert.equal(JSON.parse(modelBrief(p)).confirmedStudyTopics[0].id,1);
  const sample={title:"Quiz",opening:"Leer",development:"Escribir",objective:"Usar for",activity:"Recorrer",closing:"Entregar",exitQuestion:"¿Qué sucede?",sampleAnswer:"Se recorren los elementos.",evidence:[]};
  assert.equal(validateDraft(JSON.stringify({...sample,testedTopics:[7]}),p).issues.length,1);
  assert.deepEqual(validateDraft(JSON.stringify({...sample,testedTopics:[1]}),p).draft.testedTopics,["for"]);
  assert.deepEqual(validateDraft(JSON.stringify({...sample,testedTopics:[1],evidence:[{sourceId:"estudio",quote:"un texto no pedido"}]}),p).issues,[]);
  assert.ok(prepareLabRequest({parameters:{type:"assessment",topic:"Bucles"},study:{strict:true,topics:[]}}).error);
});
