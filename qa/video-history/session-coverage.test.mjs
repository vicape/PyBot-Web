import test from "node:test";
import assert from "node:assert/strict";
import { coverageBatches, flushVideoHistoryBatches } from "./session-coverage.mjs";

test("only canonical played intervals become capped retry-safe integer batches",()=>{
  const contract={revision:"revision-a",durationMs:600000};
  const played={durationSeconds:600,playedRanges:[[0,120],[85,109],[540,600],[600,600]]};
  assert.deepEqual(coverageBatches(played,contract),[[[0,120000],[540000,600000]]]);
  assert.deepEqual(coverageBatches({durationSeconds:600,playedRanges:[]},contract),[]);
  assert.equal(coverageBatches({durationSeconds:300,playedRanges:[[0,3]]},contract),null);
});

test("offline reports unsent intervals, retries can complete, and another revision discards them",async()=>{
  const revision="revision-a";
  const packets=[[[0,3]],[[8,10]],[[18,23]]];
  let calls=0;
  const offline=await flushVideoHistoryBatches(packets,revision,()=>revision,async()=>{
    if(++calls===2)throw new Error("Disconnected");
    return {ok:true,revision};
  });
  assert.deepEqual(offline,{sent:1,pending:packets.slice(1),state:"offline"});
  assert.deepEqual(await flushVideoHistoryBatches(offline.pending,revision,()=>revision,async()=>({ok:true,revision})),{sent:2,pending:[],state:"saved"});
  assert.deepEqual(await flushVideoHistoryBatches(offline.pending,revision,()=>"revision-b",async()=>{throw Error("unexpected send");}),{sent:0,pending:[],state:"discarded"});
});
