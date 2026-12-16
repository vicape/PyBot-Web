import { createRequire } from "node:module";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { summarizeAuthorizedTimeline } from "./project.mjs";

export async function checkRubricArchiveView({repo,read,refs}) {
 const sessions=new Map();
 const files={"/":"index.html","/view.mjs":"view.mjs"};
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,"http://127.0.0.1");
  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
  const send=(model)=>{res.setHeader("Content-Type","application/json");res.end(JSON.stringify(model));};
  try{
   if(req.method!=="GET"){res.writeHead(405);res.end();return;}
   if(files[url.pathname]){
    res.setHeader("Content-Type",url.pathname==="/view.mjs"?"text/javascript":"text/html;charset=utf-8");
    res.end(await readFile(join(repo,"qa/rubric-view",files[url.pathname])));return;
   }
   if(url.pathname!=="/api/rubric"){res.writeHead(404);res.end();return;}
   const value=(req.headers.cookie||"").split(";").map(s=>s.trim()).find(s=>s.startsWith("rubric_qa="))?.split("=")[1];
   const role=sessions.get(value);
   const requested=url.searchParams.get("attempt");
   const id=Object.hasOwn(refs,requested)?refs[requested]:null;
   if(!role||!id)return send({state:"unavailable"});
   return send(summarizeAuthorizedTimeline(await read(role,id)));
  }catch{return send({state:"unavailable"});}
 });
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const origin="http://127.0.0.1:"+server.address().port;
 let browser;
 try{
  const require=createRequire(import.meta.url);
  const p=require(process.env.QA_PUPPETEER);
  browser=await p.launch({executablePath:process.env.QA_CHROMIUM,headless:true,
   args:["--no-sandbox","--no-zygote","--single-process","--disable-gpu","--disable-dev-shm-usage"]});
  const open=async(role,width)=>{
   const c=browser.defaultBrowserContext();
   if(role){
    const value=randomBytes(24).toString("hex");sessions.set(value,role);
    await c.setCookie({name:"rubric_qa",value,url:origin,path:"/",httpOnly:true,sameSite:"Strict"});
   }
   const page=await c.newPage();await page.setViewport({width,height:850});await page.goto(origin);
   await page.waitForFunction(()=>document.getElementById("timeline").getAttribute("aria-busy")==="false");
   return page;
  };
  const contains=(p,t)=>p.waitForFunction(t=>document.getElementById("timeline").innerText.includes(t),{},t);
  for(const role of [null,"classmate","other"]){
    const page=await open(role,390);await contains(page,"No se pudo mostrar");
    const projected=await page.evaluate(async()=>await(await fetch("/api/rubric?attempt=reopened")).json());
    assert.deepEqual(projected,{state:"unavailable"});
    await page.close();
  }
  for(const [role,width] of [["teacher",1440],["student",390]]){
    const page=await open(role,width);
    await contains(page,"Etiqueta nueva de prueba");
    assert.equal(await page.$$eval("details",nodes=>nodes.length),3);
    // In the reopened attempt, newest uses the new definition; previous version keeps original.
    await page.$$eval("details",nodes=>{nodes.at(-1).open=true;});
    await contains(page,"Precisión original");
    await contains(page,"8 de 10 puntos");
    assert.match(await page.$eval("time",e=>e.dateTime),/^\d{4}-\d\d-\d\dT/);
    const exposed=await page.evaluate(async()=>await(await fetch("/api/rubric?attempt=reopened")).text());
    assert.doesNotMatch(exposed,/criterionId|eventId|submission_id|signature|comment|eyJ|@example|First publication|Synthetic/i);
    await page.select("#attempt","qualitative");await contains(page,"Nivel: Consolidado");
    assert.doesNotMatch(await page.$eval("#timeline",e=>e.innerText),/0 puntos|de 10 puntos/);
    await page.select("#attempt","legacy");await contains(page,"Detalle histórico no disponible");
    assert.equal(await page.$("details"),null);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    console.log(JSON.stringify({role,width,originalAndRegradedCriteria:true,reopenedOwnReadable:true,qualitativeNoFakeZero:true,legacyExplained:true,noPeerDisclosure:true}));
    await page.close();
  }
 }finally{
  sessions.clear();await browser?.close();await new Promise(r=>server.close(r));
 }
}
