import test from "node:test";
import assert from "node:assert/strict";
import { deriveStudentAssignedProgress } from "../src/platform/studentAssignedProgress.js";

const snapshotItems=Array.from({length:50},(_,n)=>({
  snapshotItemId:"item-"+n,type:n%2?"material":"video",config:{required:n<40},
}));
const read={activityId:"activity",userId:"student",verified:true};
const map=(n,override={})=>Object.fromEntries(snapshotItems.slice(0,n).map(({snapshotItemId})=>[snapshotItemId,{
  activity_id:"activity",user_id:"student",snapshot_item_id:snapshotItemId,status:"completed",...override,
}]));
const calculate=(n,opts)=>deriveStudentAssignedProgress({ activityId:"activity", userId:"student", read,
  snapshotItems, progressMap:map(n), ...opts });

test("student details share the enabled denominators and exact counts",()=>{
  assert.deepEqual(calculate(36).enabled,{completed:36,total:50,percent:72});
  assert.deepEqual(calculate(50).enabled,{completed:50,total:50,percent:100});
  assert.deepEqual(calculate(50).required,{completed:40,total:40,percent:100});
  assert.deepEqual(calculate(50).optional,{completed:10,total:10,percent:100});
});

test("a complete empty read is 0%, but a missing or failed read is unknown",()=>{
  assert.deepEqual(calculate(0).enabled,{completed:0,total:50,percent:0});
  assert.equal(calculate(0,{read:null}),null);
  assert.equal(calculate(0,{read:{...read,verified:false}}),null);
});

test("a stale result, different user, or different activity cannot enter the detail",()=>{
  assert.equal(calculate(36,{userId:"other"}),null);
  assert.equal(calculate(36,{activityId:"other"}),null);
  assert.equal(calculate(36,{progressMap:map(36,{user_id:"other"})}),null);
  assert.equal(calculate(36,{progressMap:map(36,{activity_id:"other"})}),null);
  const authOwnButUnassigned = {...map(36), "outside":{activity_id:"activity",user_id:"student",snapshot_item_id:"outside",status:"completed"}};
  assert.equal(calculate(36,{progressMap:authOwnButUnassigned}).enabled.completed,36);
});
