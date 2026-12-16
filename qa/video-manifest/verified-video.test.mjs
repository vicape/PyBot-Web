import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,readdir,rm,writeFile} from "node:fs/promises";
import {createReadStream} from "node:fs";
import {randomUUID} from "node:crypto";
import {Readable} from "node:stream";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createVideoManifestLab} from "./verified-video.mjs";

const owner={userId:randomUUID()}, learner={userId:randomUUID()}, other={userId:randomUUID()};
const scope={ownerId:owner.userId,courseId:randomUUID(),lessonId:randomUUID()};
const authorize=async(mode,session,s)=>s.courseId===scope.courseId&&s.lessonId===scope.lessonId&&
 s.ownerId===scope.ownerId&&(session.userId===owner.userId||mode==="read"&&session.userId===learner.userId);
const clip=process.env.QA_CLIP_1, replacement=process.env.QA_CLIP_2;
const stream=(p=clip)=>createReadStream(p,{highWaterMark:257});
const ffprobePath=process.env.QA_FFPROBE||"/usr/bin/ffprobe";
const withFixture=async(test,options={})=>{
 const dir=await mkdtemp(join(tmpdir(),"pyclass-verified-video-test-"));
 try {
  const lab=createVideoManifestLab({privateRoot:dir,authorize,ffprobePath,...options});
  await test(lab,dir);
 }finally{await rm(dir,{recursive:true,force:true});}
};
const where=(dir,id)=>join(dir,"files",scope.ownerId,scope.courseId,scope.lessonId,id+".mp4");

test("server derives duration and identity from streamed MP4 and separates lessons/audiences",()=>withFixture(async(lab,dir)=>{
 const result=await lab.storeOwnedUpload({session:owner,scope,source:stream(),durationMs:1000,revision:"caller cannot supply"});
 assert.equal(result.state,"verified");
 assert.equal(result.durationMs,2000);
 assert.match(result.revision,/^[a-f\d]{64}$/);
 const record=JSON.parse(await readFile(join(dir,"manifests",result.mediaId+".json"),"utf8"));
 assert.equal(record.key,[scope.ownerId,scope.courseId,scope.lessonId,result.mediaId+".mp4"].join("/"));
 assert.deepEqual(await lab.readVersion({session:learner,scope,mediaId:result.mediaId}),result);
 for(const req of [
   {session:other,scope,mediaId:result.mediaId},
   {session:learner,scope:{...scope,courseId:randomUUID()},mediaId:result.mediaId},
   {session:learner,scope:{...scope,lessonId:randomUUID()},mediaId:result.mediaId},
   {session:learner,scope,mediaId:"https://example.test/not-verified.mp4"},
   {session:learner,scope,mediaId:randomUUID()},
 ])assert.deepEqual(await lab.readVersion(req),{state:"unavailable",reason:"missing_or_unverified"});
 assert.equal((await lab.storeOwnedUpload({session:learner,scope,source:Readable.from(["none"])})).reason,"scope_not_verified");
}));

test("same video bytes use the same revision; changed bytes require a fresh path",()=>withFixture(async(lab,dir)=>{
 const original=await lab.storeOwnedUpload({session:owner,scope,source:stream()});
 const same=await lab.storeOwnedUpload({session:owner,scope,source:stream()});
 const updated=await lab.storeOwnedUpload({session:owner,scope,source:stream(replacement)});
 assert.equal(same.state,"verified");assert.equal(updated.state,"verified");
 assert.equal(same.revision,original.revision);
 assert.notEqual(same.mediaId,original.mediaId);
 assert.equal(original.durationMs,updated.durationMs);
 assert.notEqual(updated.revision,original.revision);
 assert.deepEqual(await lab.readVersion({session:learner,scope,mediaId:original.mediaId}),original);
 const originalBytes=await readFile(where(dir,original.mediaId));
 // Simulate corruption by a privileged fixture writing over the same path, same length.
 originalBytes[originalBytes.length-1]^=1;
 await writeFile(where(dir,original.mediaId),originalBytes);
 assert.equal((await lab.readVersion({session:learner,scope,mediaId:original.mediaId})).state,"unavailable");
 assert.deepEqual(await lab.readVersion({session:learner,scope,mediaId:updated.mediaId}),updated);
}));

test("wrong/missing content, oversized input, and insufficient duration evidence do not publish",()=>withFixture(async(lab,dir)=>{
 const fakeHeader=Buffer.from("000000186674797069736f6d0000020069736f6d69736f32","hex");
 for(const source of [Readable.from([Buffer.from("not video")]),Readable.from([fakeHeader]),Readable.from([Buffer.alloc(70000)])]){
  assert.equal((await lab.storeOwnedUpload({session:owner,scope,source})).state,"unavailable");
 }
 assert.deepEqual(await readdir(join(dir,"manifests")),[]);
 assert.deepEqual(await readdir(join(dir,"staging")),[]);
},{maxBytes:8192}));

test("permission revoked while validating cannot publish a verified manifest",()=>withFixture(async(lab,dir)=>{
 const r=await lab.storeOwnedUpload({session:owner,scope,source:stream()});
 assert.equal(r.reason,"scope_not_verified");
 assert.deepEqual(await readdir(join(dir,"manifests")),[]);
},{authorize:(()=>{let writes=0;return async(mode)=>mode==="write"&&++writes===1;})()}));

test("positive but longer-than-permitted video is unavailable, not a zero-duration asset",()=>withFixture(async(lab)=>{
 const r=await lab.storeOwnedUpload({session:owner,scope,source:stream()});
 assert.deepEqual(r,{state:"unavailable",reason:"upload_not_verified"});
},{maxDurationMs:1000}));

test("verified asset revision binds coverage and never reuses old queued intervals on replacement",()=>withFixture(async(lab)=>{
 const {coverageBatches,flushVideoHistoryBatches}=await import("../video-history/session-coverage.mjs");
 const p=await lab.storeOwnedUpload({session:owner,scope,source:stream()});
 const next=await lab.storeOwnedUpload({session:owner,scope,source:stream(replacement)});
 const known=await lab.readVersion({session:learner,scope,mediaId:p.mediaId});
 const batches=coverageBatches({durationSeconds:2,playedRanges:[[0,0.55],[1.5,2]]},known);
 assert.deepEqual(batches,[[[0,550],[1500,2000]]]);
 assert.equal(coverageBatches({durationSeconds:3,playedRanges:[[0,0.6]]},known),null);
 let wrote=0;
 assert.deepEqual(await flushVideoHistoryBatches(batches,known.revision,()=>next.revision,async()=>{wrote++;}),{sent:0,pending:[],state:"discarded"});
 assert.equal(wrote,0);
 assert.equal((await flushVideoHistoryBatches(batches,known.revision,()=>known.revision,async(packet,rev)=>{
   assert.deepEqual(packet,batches[0]);wrote++;return {ok:true,revision:rev};
 })).state,"saved");
 assert.equal(wrote,1);
}));
