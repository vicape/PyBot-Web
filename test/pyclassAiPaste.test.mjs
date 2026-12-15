import assert from "node:assert/strict";
import { test } from "node:test";
import {makeAiPastePrompt,parseAiPaste} from "../src/platform/pyclassAiPaste.js";

test("the copied request works without links, accounts or privileged data",()=>{
  const prompt=makeAiPastePrompt({title:"Python",brief:"Contá su historia",outline:["Primeros pasos"],lesson:{title:"Primer programa"}});
  assert.match(prompt,/Mi pedido: Contá su historia/);
  assert.match(prompt,/lección existente: Primer programa/);
  assert.match(prompt,/no uses conectores/);
  assert.match(prompt,/Primeros pasos/);
  assert.doesNotMatch(prompt,/https?:|pcl_|Authorization/);
});
test("common Markdown maps into a new native unit with explanation and practice",()=>{
  const p=parseAiPaste("# La historia de Python\r\n## Primeros pasos\r\n### Material: De dónde viene\r\nEmpezó como un proyecto pequeño.\r\n### Ejercicio: Contalo vos\r\nResumilo en dos líneas.");
  assert.equal(p.count,2);
  assert.equal(p.payload.units[0].title,"La historia de Python");
  assert.deepEqual(p.payload.units[0].lessons[0].items.map(x=>[x.kind,x.title]),[["material","De dónde viene"],["exercise","Contalo vos"]]);
});
test("generic prose is accepted without demanding a special AI format",()=>{
  const p=parseAiPaste("Python es un lenguaje de programación.\n\nPracticá con print.",{fallbackTitle:"Introducción a Python"});
  assert.equal(p.count,1);assert.equal(p.payload.units[0].title,"Introducción a Python");
  assert.match(p.payload.units[0].lessons[0].items[0].text,/Practicá/);
  assert.ok(parseAiPaste(" # Solo un título ").error);
});
test("fences protect Python comments from becoming headings; literal HTML stays text",()=>{
  const body=["# Proyecto","# ", "## Ejecutar","### Ejemplo: Salida","\x60\x60\x60python","# comentario","print('<b>hola</b>')","\x60\x60\x60"].join("\n");
  const p=parseAiPaste(body);
  assert.equal(p.payload.units[0].lessons.at(-1).items[0].kind,"example");
  assert.match(p.payload.units[0].lessons.at(-1).items[0].text,/# comentario/);
  assert.match(p.payload.units[0].lessons.at(-1).items[0].text,/<b>hola<\/b>/);
});
test("selected lesson routes items to that lesson only",()=>{
  const lessonRef="50000000-0000-4000-8000-000000000011";
  const p=parseAiPaste("# Práctica\n## Un agrupador\n### Ejercicio: Print\nProbá dos salidas.",{lessonRef,lessonTitle:"Mi primer programa"});
  assert.equal(p.existingLesson,"Mi primer programa");
  assert.equal(p.payload.units,undefined);
  assert.equal(p.payload.add_to_lessons[0].lesson_ref,lessonRef);
  assert.ok(parseAiPaste("Hola",{lessonRef:"not-a-uuid"}).error);
  assert.ok(parseAiPaste("X".repeat(15000)).error);
  assert.ok(parseAiPaste("X".repeat(83000)).error);
});
