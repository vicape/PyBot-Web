import assert from "node:assert/strict";
import test from "node:test";
import { readMediaCoverageSample, summarizeVideoCoverage } from "../src/platform/videoCoverage.js";

function sample(durationSeconds, playedRanges) { return { durationSeconds, playedRanges }; }

test("jump to the end does not count the unplayed part of a video", () => {
  const recorded = summarizeVideoCoverage(sample(600, [[0,120],[540,600]]), {thresholdRatio:.9});
  assert.equal(recorded.coveragePercent,30);
  assert.equal(recorded.coveredSeconds,180);
  assert.equal(recorded.reachesCoverageThreshold,false);
});

test("normalizes touching, repeated, overlapping and out-of-order coverage without counting twice", () => {
  const ranges = [[50,110],[0,15],[2,13],[40,50],[12,40],[0,15],[100,101]];
  const recorded = summarizeVideoCoverage(sample(100,ranges), {thresholdRatio:1});
  assert.deepEqual(recorded.coveredRanges,[[0,100]]);
  assert.equal(recorded.coveredSeconds,100);
  assert.equal(recorded.reachesCoverageThreshold,true);
  assert.equal(ranges[0][1],110);
});

test("unavailable, malformed and actual zero coverage remain distinct", () => {
  assert.equal(summarizeVideoCoverage(null),null);
  assert.equal(summarizeVideoCoverage(sample(0,[])),null);
  assert.equal(summarizeVideoCoverage(sample(10,[[undefined,3]])),null);
  assert.equal(summarizeVideoCoverage(sample(10,[[4,2]])),null);
  assert.equal(summarizeVideoCoverage(sample(10,[])).coveragePercent,0);
  assert.equal(summarizeVideoCoverage(sample(10,[])).reachesCoverageThreshold,null);
});

test("threshold uses unrounded ratio even when displayed percentage rounds to 100", () => {
  const r=summarizeVideoCoverage(sample(10000,[[0,9996]]),{thresholdRatio:1});
  assert.equal(r.coveragePercent,100);
  assert.equal(r.reachesCoverageThreshold,false);
});

test("media adapter only reads played ranges, not position, buffered, or ended", () => {
  const ranges=[[20,25],[55,60]];
  const media={ duration:60,currentTime:60,ended:true, buffered:{length:1,start:()=>0,end:()=>60},
    played:{length:ranges.length,start:i=>ranges[i][0],end:i=>ranges[i][1]} };
  assert.deepEqual(readMediaCoverageSample(media),sample(60,ranges));
  assert.equal(summarizeVideoCoverage(readMediaCoverageSample(media)).coveredSeconds,10);
  assert.equal(readMediaCoverageSample({...media,played:null}),null);
  assert.equal(readMediaCoverageSample({...media,played:{...media.played,start:()=>{throw new Error("unavailable");}}}),null);
});
