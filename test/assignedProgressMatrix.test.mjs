import test from "node:test";
import assert from "node:assert/strict";
import { indexMatrixProgress, resolveAssignedMatrixCell } from "../src/platform/assignedProgressMatrix.js";

const snapshotItems = Array.from({length:50},(_,i)=>({
  snapshotItemId:"item-"+i, type:i % 2 ? "material" : "video", config:{required:i<40},
}));
const rows = (activity_id,user_id,count) => snapshotItems.slice(0,count).map(({snapshotItemId})=>({
  activity_id,user_id,snapshot_item_id:snapshotItemId,status:"completed",
}));
const progress = indexMatrixProgress([...rows("communal","a",36),...rows("communal","b",50),...rows("targeted","b",50)],new Set(["communal","targeted"]));
const cell=(activityId,studentId,audience, options)=>resolveAssignedMatrixCell({
  activityId, studentId, audience, progress, snapshotItems,...options,
});

test("matrix uses exact enabled denominators and activity/learner isolation",()=>{
  assert.deepEqual(cell("communal","a",{scope:"all"}),{state:"available",completed:36,total:50,percent:72});
  assert.deepEqual(cell("communal","b",{scope:"all"}),{state:"available",completed:50,total:50,percent:100});
  const subset={scope:"subset",ids:new Set(["a"])};
  assert.deepEqual(cell("targeted","b",subset),{state:"unassigned"});
  assert.deepEqual(cell("targeted","a",subset),{state:"available",completed:0,total:50,percent:0});
});

test("missing facts, pending scopes, exclusions, and empty content are separate",()=>{
  assert.deepEqual(cell("targeted","b",null),{state:"loading"});
  assert.deepEqual(cell("targeted","b",{scope:"unknown"}),{state:"unavailable"});
  assert.deepEqual(cell("communal","a",{scope:"all"},{progress:null}),{state:"unavailable"});
  assert.deepEqual(cell("communal","a",{scope:"all"},{snapshotItems:[]}),{state:"not_applicable"});
});
