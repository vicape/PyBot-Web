import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);

export async function openVideoBrowserFixture(bytesPath) {
  // This HTTP harness serves only one tiny, procedurally generated two-second clip on loopback.
  const blob=await readFile(bytesPath);
  if(blob.length>1024*1024)throw new Error("Browser fixture too large");
  const doc='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><video controls muted playsinline preload="auto"></video>';
  const srv=createServer((req,res)=>{
    if(req.url==="/fixture.mp4"){
      res.writeHead(200,{"Content-Type":"video/mp4","Content-Length":blob.length,"Cache-Control":"no-store"});
      return res.end(blob);
    }
    if(req.url!=="/"){res.writeHead(404);return res.end();}
    res.setHeader("content-type","text/html;charset=utf-8");return res.end(doc);
  });
  await new Promise(r=>srv.listen(0,"127.0.0.1",r));
  let browser;
  try{
    const p=require(process.env.QA_PUPPETEER);
    browser=await p.launch({executablePath:process.env.QA_CHROMIUM,headless:true,
      args:["--no-sandbox","--no-zygote","--single-process","--disable-gpu","--disable-dev-shm-usage"]});
    const base="http://127.0.0.1:"+srv.address().port;
    return {
      async sample({seekTo=0,stopAt,width}){
        const page=await browser.newPage();
        try{
          await page.setViewport({width,height:850});
          await page.goto(base);
          await page.$eval("video",async v=>{
            const resource=await fetch("/fixture.mp4",{cache:"no-store"});
            if(!resource.ok)throw new Error("Local fixture unavailable");
            const source=await resource.blob();
            v.src=URL.createObjectURL(source);
          });
          await page.waitForFunction(()=>document.querySelector("video").readyState>=2,{timeout:8000});
          await page.$eval("video",async(v,t)=>{
            if(t>0)await new Promise(resolve=>{v.addEventListener("seeked",resolve,{once:true});v.currentTime=t;});
            await v.play();
          },seekTo);
          await page.waitForFunction(t=>document.querySelector("video").currentTime>=t,{timeout:8000},stopAt);
          return await page.$eval("video",v=>{
            v.pause();
            return {durationSeconds:v.duration,playedRanges:Array.from({length:v.played.length},(_,i)=>[v.played.start(i),v.played.end(i)])};
          });
        }finally{await page.close();}
      },
      async close(){await browser.close();await new Promise(r=>srv.close(r));},
    };
  }catch(e){
    await browser?.close();await new Promise(r=>srv.close(r));throw e;
  }
}

