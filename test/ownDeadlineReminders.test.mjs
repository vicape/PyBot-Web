import test from "node:test";
import assert from "node:assert/strict";
import { decideOwnDeadlineReminder as decide, summarizeOwnDeadlineReminders } from "../src/platform/ownDeadlineReminders.js";
const now=Date.parse("2026-12-16T12:00:00Z");
const inHours=(n)=>new Date(now+n*3600000).toISOString();
const task=(due_at, submission_close_at, other={})=>({id:"act",title:"Historia",activity_kind:"task",due_at,submission_close_at,...other});

test("open late, actual close and next three days are distinct",()=>{
 assert.equal(decide(task(inHours(-1),null),{now}).type,"overdue");
 assert.equal(decide(task(inHours(-1),inHours(-.5)),{now}).type,"closed");
 assert.equal(decide(task(inHours(96),inHours(48)),{now}).type,"close_soon");
 assert.equal(decide(task(inHours(72),null),{now}).type,"due_soon");
 assert.equal(decide(task(inHours(72.00001),null),{now}),null);
 assert.equal(decide(task(inHours(0),null),{now}).type,"due_soon");
 assert.equal(decide(task(null,inHours(0)),{now}).type,"close_soon");
 assert.equal(decide(task(null,inHours(73)),{now}),null);
});

test("a submitted attempt or a reopen never inherits the original deadline warning",()=>{
 for(const status of ["submitted","returned","graded","closed"])assert.equal(decide(task(inHours(-2),inHours(-1)),{now,submission:{status}}),null);
 assert.equal(decide(task(inHours(-2),inHours(-1)),{now,reopenActive:true}),null);
 assert.equal(decide(task(inHours(1),"not verified"),{now}),null);
 assert.equal(decide(task("2026-12-16T09:00:00",null),{now}),null);
 assert.equal(decide(task(null,null),{now}),null);
 assert.equal(decide(task(inHours(1),null,{activity_kind:"material"}),{now}),null);
});

test("three items from exact data, favor pending actionable times over closed windows",()=>{
 const reminders=[
  decide(task(null,inHours(-.5)),{now}),decide(task(null,inHours(12)),{now}),
  decide(task(inHours(-5),null),{now}),decide(task(inHours(10),null),{now}),
 ];
 const r=summarizeOwnDeadlineReminders(reminders);
 assert.equal(r.total,4);assert.deepEqual(r.shown.map(x=>x.type),["overdue","due_soon","close_soon"]);
});
