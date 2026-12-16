import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {openVerifiedVideoFixture} from "./verified-player.mjs";

const bytes="synthetic payload: unit test only";
const contract={sha256:createHash("sha256").update(bytes).digest("hex"),revision:"same-storage-path-v1",durationMs:600000};
const input=new Blob([bytes],{type:"video/webm"});

test("the same path with different bytes and nonvideo media don't get instrumentation",async()=>{
  assert.equal(await openVerifiedVideoFixture(new Blob(["different bytes"],{type:"video/webm"}),contract),null);
  assert.equal(await openVerifiedVideoFixture(new Blob([bytes],{type:"text/plain"}),contract),null);
  assert.equal(await openVerifiedVideoFixture(input,{...contract,sha256:undefined}),null);
});

test("the fixture exclusively measures the verified native player source and duration",async()=>{
  const asset=await openVerifiedVideoFixture(input,contract);
  assert.equal(asset.revision,contract.revision);
  try {
    const ranges=[[0,120],[110,135],[580,600]];
    const media={currentSrc:asset.url,duration:600,played:{length:ranges.length,start:i=>ranges[i][0],end:i=>ranges[i][1]}};
    assert.deepEqual(asset.batchesFor(media),[[[0,135000],[580000,600000]]]);
    assert.equal(asset.batchesFor({...media,currentSrc:"blob:switched"}),null);
    assert.equal(asset.batchesFor({...media,duration:625}),null);
    asset.close();
    assert.equal(asset.batchesFor(media),null);
  } finally { asset.close(); }
});
