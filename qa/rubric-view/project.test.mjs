import test from "node:test";
import assert from "node:assert/strict";
import {summarizeAuthorizedTimeline as project} from "./project.mjs";
const event=(mode,points)=>({version:1,publishedAt:"2026-12-16T12:00:00Z",eventId:"Internal",signature:"Not delivered",
 definition:{mode,criteria:[{criterionId:"id-a",name:"Exacto",description:"Descripción",maxPoints:10}]},
 results:[{criterionId:"id-a",levelName:"En progreso",levelDescriptor:"Primer paso",points,comment:"Private not requested"}]});

test("keeps actual numeric zero and hides points for qualitative outcomes",()=>{
 const all=project({ok:true,events:[event("points",0),event("qualitative",0)]});
 assert.equal(all.events[0].rows[0].points,0);
 assert.equal(all.events[1].rows[0].points,null);
 assert.doesNotMatch(JSON.stringify(all),/id-a|Internal|signature|not requested|criterionId/);
});
test("verified empty archive, denied request and invalid correspondence are distinct",()=>{
 assert.deepEqual(project({ok:true,events:[]}),{state:"not_captured"});
 assert.deepEqual(project({ok:false,events:[]}),{state:"unavailable"});
 const mismatched=event("points",8);mismatched.results[0].criterionId="id-b";
 assert.deepEqual(project({ok:true,events:[mismatched]}),{state:"unavailable"});
 assert.deepEqual(project({ok:true,events:[event("points",99)]}),{state:"unavailable"});
});
