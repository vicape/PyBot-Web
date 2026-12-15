import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const bootstrap = process.env.PYCLASS_BASELINE_MIGRATIONS;
if (!bootstrap) throw new Error("Point PYCLASS_BASELINE_MIGRATIONS to the isolated academic migration baseline.");
const db = new PGlite();
await db.exec(
  "create role anon; create role authenticated; create role service_role bypassrls;" +
  "create schema auth; create schema storage;" +
  "create table auth.users(id uuid primary key default gen_random_uuid(),email text unique, raw_app_meta_data jsonb default '{}',raw_user_meta_data jsonb default '{}',created_at timestamptz default now());" +
  "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;" +
  "create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;" +
  "create table storage.buckets(id text primary key,name text not null,public boolean default false,file_size_limit bigint,allowed_mime_types text[]);" +
  "create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid, owner_id text);" +
  "alter table storage.objects enable row level security;" +
  "create function storage.foldername(path text) returns text[] language sql immutable as $$ select (string_to_array(path,'/'))[1:array_length(string_to_array(path,'/'),1)-1] $$;"
);
let loaded = 0;
for (const p of (await readdir(bootstrap)).sort()) {
  if (!p.endsWith(".sql") || p.includes("maxplay_point5_qa_fixture") || p >= "20261214225500") continue;
  try { await db.exec(await readFile(bootstrap + "/" + p, "utf8")); }
  catch (e) { throw new Error("Baseline migration failed: " + p + ": " + e.message); }
  loaded++;
}
for (const file of ["20261214225500_pyclass_ai_drafts.sql","20261215001530_pyclass_ai_content_links.sql"]) {
  await db.exec(await readFile(new URL("../../supabase/migrations/"+file, import.meta.url), "utf8"));
}
const owner="10000000-0000-4000-8000-000000000011", other="10000000-0000-4000-8000-000000000012";
const target="30000000-0000-4000-8000-000000000011", foreign="30000000-0000-4000-8000-000000000012";
const appliedUnit="40000000-0000-4000-8000-000000000011", originalLesson="50000000-0000-4000-8000-000000000011";
const x=async(sql,args=[]) => (await db.query(sql,args)).rows[0]?.v;
async function as(role,user="") {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[user,role]);
  await db.exec("set role "+role);
}
const rpc=(suffix,args=[])=>x("select public.pyclass_ai_content_link_"+suffix+"("+args.map((_,i)=>"$"+(i+1)).join(",")+") v",args);
const pending=()=>x("select count(*)::int v from public.pyclass_ai_content_link_list($1)",[target]);
const pkg={title:"Una continuación",units:[{title:"01 · Python desde cero",lessons:[{title:"Mi primer programa",items:[
  {title:"Bienvenida",kind:"material",text:"Ejemplo de texto literal\nprint('<html>')"},
  {title:"Tu turno",kind:"exercise",text:"Creá una tarjeta en tres líneas."}
]}]}]};
await db.query("insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')",[owner,other]);
await db.query("insert into public.learning_contents(id,owner_id,title,visibility,status) values($1,$2,'Python','private','draft'),($3,$4,'No corresponde','private','draft')",[target,owner,foreign,other]);
await db.query("insert into public.content_units(id,content_id,title,position) values($1,$2,'A',2)",[appliedUnit,target]);
await db.query("insert into public.content_lessons(id,unit_id,title) values($1,$2,'From Blocks to Code')",[originalLesson,appliedUnit]);
await db.query("insert into public.content_items(lesson_id,type,title,content) values($1,'material','Texto original', '{\"secret\":\"private lesson body\"}')",[originalLesson]);
await as("anon");
await assert.rejects(rpc("create",[target]),{code:"42501"});
await assert.rejects(rpc("redeem",["pcl_"+"0".repeat(64)]),{code:"PT401"});
await as("authenticated",other);
await assert.rejects(rpc("create",[target]),{code:"PT404"});
await as("authenticated",owner);
await assert.rejects(rpc("create",[foreign]),{code:"PT404"});
const stale=await rpc("create",[target]);
const fresh=await rpc("create",[target]);
assert.match(fresh.code,/^pcl_[a-f0-9]{64}$/);
await assert.rejects(x("select count(*) v from pyclass_ai_private.content_link_grants"),{code:"42501"});
await assert.rejects(rpc("redeem",[fresh.code]),{code:"42501"});
await as("anon");
await assert.rejects(rpc("redeem",[stale.code]),{code:"PT401"});
const snapshot=await rpc("redeem",[fresh.code]);
assert.match(snapshot.session,/^pcs_[a-f0-9]{64}$/);
assert.deepEqual(snapshot.outline,[{title:"A",lessons:[{title:"From Blocks to Code",items:[{title:"Texto original",kind:"material"}]}]}]);
assert.ok(!JSON.stringify(snapshot).includes("private lesson body"));
await assert.rejects(rpc("redeem",[fresh.code]),{code:"PT401"});
await assert.rejects(rpc("submit",[snapshot.session,JSON.stringify({...pkg,content_id:foreign})]),{code:"PT422"});
await assert.rejects(rpc("submit",[snapshot.session,JSON.stringify({title:"Invalid",units:"not array"})]),{code:"PT422"});
const receipt=await rpc("submit",[snapshot.session,JSON.stringify(pkg)]);
assert.equal(receipt.content_id,target);
assert.equal((await rpc("submit",[snapshot.session,JSON.stringify(pkg)])).replayed,true);
await assert.rejects(rpc("submit",[snapshot.session,JSON.stringify({...pkg,title:"Otro"})]),{code:"PT409"});
await assert.rejects(rpc("apply",[target,receipt.proposal_id]),{code:"42501"});
await as("authenticated",other);
assert.equal(await pending(),0);
assert.equal(await rpc("read",[target,receipt.proposal_id]),null);
await assert.rejects(rpc("apply",[target,receipt.proposal_id]),{code:"PT404"});
await as("authenticated",owner);
assert.equal(await pending(),1);
assert.deepEqual(await rpc("read",[target,receipt.proposal_id]),pkg);
await db.exec("reset role");
assert.equal(await x("select count(*)::int v from public.content_units where content_id=$1",[target]),1);
await db.query("update public.learning_contents set status='published' where id=$1",[target]);
await as("authenticated",owner);
await assert.rejects(rpc("apply",[target,receipt.proposal_id]),{code:"PT409",message:"requires_private_draft"});
await db.exec("reset role");
await db.query("update public.learning_contents set status='draft' where id=$1",[target]);
await as("authenticated",owner);
assert.equal((await rpc("apply",[target,receipt.proposal_id])).units_added,1);
assert.equal((await rpc("apply",[target,receipt.proposal_id])).replayed,true);
assert.equal(await pending(),0);
await db.exec("reset role");
assert.equal(await x("select count(*)::int v from public.content_units where content_id=$1",[target]),2);
assert.equal(await x("select position v from public.content_units where title=$1",["01 · Python desde cero"]),3);
assert.equal(await x("select title v from public.content_lessons where id=$1",[originalLesson]),"From Blocks to Code");
assert.equal(await x("select content #>> '{document_json,1,content,0,text}' v from public.content_items where title='Bienvenida'"),"print('<html>')");
assert.equal(await x("select count(*)::int v from public.activities"),0);
const beforeOther=await x("select count(*)::int v from public.content_units where content_id=$1",[foreign]);
assert.equal(beforeOther,0);
await as("authenticated",owner);
const duplicateLink=await rpc("create",[target]);
await as("anon");
const duplicateSession=await rpc("redeem",[duplicateLink.code]);
const duplicate=await rpc("submit",[duplicateSession.session,JSON.stringify(pkg)]);
await as("authenticated",owner);
await assert.rejects(rpc("apply",[target,duplicate.proposal_id]),{code:"PT409",message:"duplicate_unit"});
assert.equal(await rpc("discard",[target,duplicate.proposal_id]),true);
assert.equal(await pending(),0);
const revoked=await rpc("create",[target]);
await as("anon");
const revokedSession=await rpc("redeem",[revoked.code]);
await as("authenticated",owner);
await rpc("revoke",[target]);
await as("anon");
await assert.rejects(rpc("submit",[revokedSession.session,JSON.stringify(pkg)]),{code:"PT401"});
await as("authenticated",owner);
const expired=await rpc("create",[target]);
await db.exec("reset role");
await db.exec("update pyclass_ai_private.content_link_grants set expires_at=now()-interval '1 second'");
await as("anon");
await assert.rejects(rpc("redeem",[expired.code]),{code:"PT401"});
console.log("OK: "+loaded+" baseline migrations; exact ownership, single use, fail-closed scope, idempotence, expiry, revocation, private review and append.");
await db.close();
