import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fetchPreviewActivities, fetchPreviewActivity, fetchPreviewCourses, fetchPreviewUsers } from "../src/platform/adminUserCoursesApi.js";

const uuid = (n) => `e7000000-0000-4000-8000-${String(n).padStart(12,"0")}`;

test("account picker searches server-side and paginates without exposing unrelated profile fields", async () => {
  const rows=Array.from({length:31},(_,i)=>({id:uuid(i+1),display_name:"Name"}));
  let seen;
  const client={rpc(name,args){seen={name,args};return {data:rows};}};
  const r=await fetchPreviewUsers({query:" learner ",after:uuid(0)},client);
  assert.deepEqual(seen,{name:"admin_preview_course_users",args:{p_query:"learner",p_after:uuid(0)}});
  assert.equal(r.rows.length,30);
  assert.equal(r.next,uuid(30));
});

test("course and activity requests stay scoped to the selected subject", async () => {
  const calls=[];
  const api={rpc(name,p){calls.push([name,p]);return {
    range(a,b){calls.push([a,b]);return {data:[]};},
    maybeSingle(){return {data:{activity_id:uuid(3)}};}
  };}};
  await fetchPreviewCourses(uuid(1),0,api);
  await fetchPreviewActivities(uuid(1),uuid(2),50,api);
  await fetchPreviewActivity(uuid(1),uuid(2),uuid(3),api);
  assert.deepEqual(calls,[
    ["admin_preview_user_courses",{p_subject:uuid(1)}],[0,50],
    ["admin_preview_user_course_activities",{p_subject:uuid(1),p_course:uuid(2)}],[50,100],
    ["admin_preview_user_course_activities",{p_subject:uuid(1),p_course:uuid(2),p_activity:uuid(3)}]
  ]);
  assert.ok((await fetchPreviewActivities("bad",uuid(2),0,api)).error);
  assert.equal(calls.length,5);
});

test("permission errors never fall back to the global catalog", async () => {
  const api={rpc(){return {range(){return {error:{message:"Permission denied"}};}};}};
  assert.deepEqual(await fetchPreviewCourses(uuid(1),0,api),{rows:[],next:null,error:"Permission denied"});
});

test("normal and admin course lists share a resolver that browser roles cannot invoke directly", () => {
  const dir=new URL("../supabase/migrations/",import.meta.url);
  const migration=readdirSync(dir).find(x=>x.endsWith("_admin_user_course_preview.sql"));
  const sql=readFileSync(new URL(migration,dir),"utf8");
  assert.match(sql,/_pybotclass_courses_for_subject\(auth\.uid\(\), p_org_id\)/);
  assert.match(sql,/_pybotclass_courses_for_subject\(p_subject, null\)/);
  assert.match(sql,/revoke all on function public\._pybotclass_courses_for_subject\(uuid,uuid\) from public, anon, authenticated, service_role/i);
  assert.equal((sql.match(/not coalesce\(public\.is_super_admin\(\), false\)/g) || []).length,3);
});

test("the preview renders the same course cards in read-only mode, without logging in as the subject", () => {
  const s=readFileSync(new URL("../src/components/admin/AdminUserCoursesPanel.jsx",import.meta.url),"utf8");
  assert.match(s,/<CourseCards filtered=\{visible\} readOnly/);
  assert.match(s,/<SnapshotViewer snapshot=\{data\.snapshot\} interactive=\{false\}/);
  assert.doesNotMatch(s,/setSession|signIn|onSubmitItem|onCompleteItem|gradebook/);
});
