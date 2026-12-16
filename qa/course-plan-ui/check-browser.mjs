import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {createRequire} from "node:module";

if(process.argv.length!==4)throw new Error("Pass puppeteer-core module path and Chromium executable");
const require=createRequire(import.meta.url);
const puppeteer=require(process.argv[2]);
const files={"/":"index.html","/pilot.mjs":"pilot.mjs","/fixture.mjs":"fixture.mjs"};
const server=createServer(async(req,res)=>{
 const f=files[new URL(req.url,"http://localhost").pathname];
 if(!f){res.writeHead(404);return res.end();}
 res.setHeader("Content-Type",f.endsWith(".mjs")?"text/javascript":"text/html;charset=utf-8");
 return res.end(await readFile(join(dirname(fileURLToPath(import.meta.url)),f)));
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const url="http://127.0.0.1:"+server.address().port;
let browser;
try{
 browser=await puppeteer.launch({executablePath:process.argv[3],headless:true,
  args:["--no-sandbox","--no-zygote","--single-process","--disable-gpu","--disable-dev-shm-usage"]});
 for(const width of [390,1440]){
  const page=await browser.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(String(e)));
  await page.setViewport({width,height:880});
  const body=()=>page.$eval("body",b=>b.innerText);
  const ops=()=>page.evaluate(()=>window.pilotFixtureOperations.slice());
  const expectControl=async(label,disabled=false)=>{
   await page.waitForFunction((pattern,disabled)=>[...document.querySelectorAll("button")].some(b=>b.textContent===pattern&&b.disabled===disabled),{},label,disabled);
  };
  const click=async(label)=>{await expectControl(label);const h=await page.evaluateHandle(t=>[...document.querySelectorAll("button")].find(b=>b.textContent===t),label);await h.asElement().click();};
  const go=async(s="")=>{await page.goto(url+(s?"?scenario="+s:""));await page.waitForFunction(()=>!document.body.innerText.includes("Cargando…"));};
  await go();
  assert.match(await body(),/Sin programa publicado/);
  assert.match(await body(),/Primero publicá/);
  await expectControl("Revisar programa",true);
  await page.click('input[value="tx1"]');
  await click("Revisar programa");
  await page.waitForFunction(()=>document.activeElement?.id==="review");
  assert.deepEqual(await ops(),[]);
  await click("Volver a editar");
  assert.deepEqual(await ops(),[]);
  await click("Revisar programa");
  await click("Confirmar publicación");
  await page.waitForFunction(()=>document.body.innerText.includes("Versión 1 publicada"));
  assert.deepEqual(await ops(),["publish"]);
  await page.select("#reading","tx1");
  await page.click('input[value="a"]');
  await click("Revisar asignación");
  await page.waitForFunction(()=>document.activeElement?.id==="confirm-assign");
  assert.match(await body(),/ciudad industrial → Ana/);
  assert.deepEqual(await ops(),["publish"]);
  await click("Confirmar asignación");
  await page.waitForFunction(()=>document.body.innerText.includes("Lectura asignada"));
  assert.deepEqual(await ops(),["publish","assign"]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await go("conflict");
  await page.click('input[value="tx2"]');
  await click("Revisar programa");
  await click("Confirmar publicación");
  await page.waitForSelector('[role="alert"]');
  assert.match(await body(),/El programa cambió/);
  await expectControl("Revisar programa",true);
  assert.deepEqual(await ops(),["publish"]);
  await click("Actualizar versión");
  await page.waitForFunction(()=>document.body.innerText.includes("Versión publicada 2"));
  assert.equal(await page.$eval('input[value="tx2"]',e=>e.checked),true);
  assert.deepEqual(await ops(),["publish"]);
  await go("student");
  assert.match(await body(),/Lecturas asignadas: 1 de 1/);
  assert.match(await body(),/Programa completo: 1 de 2/);
  assert.doesNotMatch(await body(),/contrastar dos fuentes|Bruno|Confirmar asignación/);
  assert.equal((await page.$$("button")).length,0);
  await go("student-no-plan");
  assert.match(await body(),/avance del programa todavía no está disponible/);
  assert.equal((await page.$$("progress")).length,0);
  await go("denied");
  assert.match(await body(),/No tenés acceso/);
  assert.doesNotMatch(await body(),/Historia|Lecturas|Publicar/);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({width,explicitPublication:true,confirmedAudience:true,conflictRequiresReview:true,learnerSeesNoFutureMaterial:true,noPlanNotZero:true,deniedNoData:true}));
  await page.close();
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
