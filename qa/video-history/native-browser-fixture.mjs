import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {readFileSync} from "node:fs";
import puppeteer from "puppeteer-core";
const before=readFileSync("first.webm"), after=readFileSync("replacement.webm"), app=readFileSync("app.js");
const sha=(body)=>createHash("sha256").update(body).digest("hex");
const old={sha256:sha(before),durationMs:20000,revision:"revision-v1"};
const next={sha256:sha(after),durationMs:20000,revision:"revision-v2"};
assert.notEqual(old.sha256,next.sha256);
let current=before;
const server=createServer((req,res)=>{
 if(req.url==="/media.webm"){
  res.setHeader("Content-Type","video/webm");
  res.setHeader("Cache-Control","no-store");
  res.end(current);return;
 }
 if(req.url==="/app.js"){
  res.setHeader("Content-Type","text/javascript");
  res.end(app);return;
 }
 res.setHeader("Content-Type","text/html; charset=utf-8");
 res.end('<meta name="viewport" content="width=device-width, initial-scale=1"><video muted controls></video><script src="/app.js"></script>');
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
try {
 browser=await puppeteer.launch({executablePath:process.cwd()+"/../chrome-headless-shell-linux64/chrome-headless-shell",headless:true,args:["--no-sandbox","--no-zygote","--single-process","--disable-gpu","--disable-dev-shm-usage","--autoplay-policy=no-user-gesture-required"],timeout:10000});
 for(const width of [390,1440]){
  current=before;
  const page=await browser.newPage();
  await page.setViewport({width,height:850});
  await page.goto("http://127.0.0.1:"+server.address().port);
  const bind=(contract)=>page.evaluate(async(contract)=>{
   const bytes=await(await fetch("/media.webm",{cache:"no-store"})).blob();
   const asset=await window.verifyFixture(bytes,contract);
   if(!asset)return false;
   window.bound?.close();
   window.bound=asset;
   const video=document.querySelector("video");
   await new Promise((resolve,reject)=>{
    video.addEventListener("loadedmetadata",resolve,{once:true});
    video.addEventListener("error",()=>reject(Error("fixture media failed")),{once:true});
    video.src=asset.url;
    video.load();
   });
   return true;
  },contract);
  const play=(start,until)=>page.evaluate(async(start,until)=>{
   const video=document.querySelector("video");
   if(Math.abs(video.currentTime-start)>.01) await new Promise(resolve=>{video.addEventListener("seeked",resolve,{once:true});video.currentTime=start;});
   video.playbackRate=2;
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error("Playback timed out")),8000);
    const stop=()=>{if(video.currentTime<until&&!video.ended)return;video.pause();video.removeEventListener("timeupdate",stop);clearTimeout(timer);resolve();};
    video.addEventListener("timeupdate",stop);video.play().catch(reject);
   });
   return window.bound.batchesFor(video);
  },start,until);
  const sum=batches=>batches.flat().reduce((n,[a,b])=>n+b-a,0);
  assert.ok(await bind(old));
  const first=sum(await play(0,3));
  const repeated=sum(await play(0,2));
  const skipped=sum(await play(18,20));
  assert.equal(first,repeated);
  assert.ok(first>=2900&&first<=3900,first);
  assert.ok(skipped>=4700&&skipped<=5900,skipped);
  current=after;
  assert.equal(await bind(old),false);
  assert.ok(await bind(next));
  const fresh=await page.evaluate(()=>window.bound.batchesFor(document.querySelector("video")));
  assert.deepEqual(fresh,[]);
  console.log(JSON.stringify({width,firstMs:first,replayedMs:repeated,afterJumpMs:skipped,sameUrlDifferentBytesRejected:true,newRevisionStartsEmpty:true}));
  await page.close();
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
