// Run only against ephemeral Postgres (PGlite). See test fixture notes in docs.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const bootstrap = process.env.PYCLASS_BASELINE_MIGRATIONS;
if (!bootstrap) throw new Error("Set PYCLASS_BASELINE_MIGRATIONS to an isolated academic schema baseline.");
const db = new PGlite();

await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema storage;
create table auth.users(id uuid primary key default gen_random_uuid(),email text unique, raw_app_meta_data jsonb default '{}',raw_user_meta_data jsonb default '{}',created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
create table storage.buckets(id text primary key,name text not null,public boolean default false,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid, owner_id text);
alter table storage.objects enable row level security;
create function storage.foldername(path text) returns text[] language sql immutable as $$ select (string_to_array(path,'/'))[1:array_length(string_to_array(path,'/'),1)-1] $$;
`);
let loaded = 0;
for (const p of (await readdir(bootstrap)).sort()) {
  if (!p.endsWith(".sql") || p.includes("maxplay_point5_qa_fixture")) continue;
  try { await db.exec(await readFile(bootstrap + "/" + p, "utf8")); }
  catch (e) { throw new Error(`Baseline migration failed: ${p}: ${e.message}`); }
  loaded++;
}
await db.exec(await readFile(new URL("../../supabase/migrations/20261214225500_pyclass_ai_drafts.sql", import.meta.url), "utf8"));
const alice = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const x = async (sql, values = []) => (await db.query(sql, values)).rows[0]?.v;
const as = async (role, user = "") => {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)", [user,role]);
  await db.exec(`set role ${role}`);
};
const example = JSON.parse(await readFile(new URL("../../docs/examples/pyclass-ai-sensores.json", import.meta.url), "utf8"));
const submit = (token, envelope, key = "test-key-001") => x("select public.pyclass_ai_submit_draft($1,$2,$3::jsonb) v", [token,key,JSON.stringify(envelope)]);
await db.query("insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')", [alice,other]);
await as("anon");
await assert.rejects(x("select public.pyclass_ai_create_key('not allowed') v"), {code:"42501"});
await assert.rejects(submit("pca_"+"1".repeat(64),example), {code:"PT401"});
await as("authenticated",alice);
const key = await x("select public.pyclass_ai_create_key('Asistente QA') v");
assert.match(key.token,/^pca_[a-f0-9]{64}$/);
assert.equal(await x("select count(*)::int v from public.pyclass_ai_list_keys()"),1);
await assert.rejects(x("select count(*) v from pyclass_ai_private.integrations"),{code:"42501"});
await as("anon");
await assert.rejects(submit(key.token,{...example,owner_id:other}),{code:"PT422"});
await assert.rejects(submit(key.token,{title:"test",course:"not object"}),{code:"PT422"});
await assert.rejects(submit(key.token,{title:"test",rubrics:[{...example.rubrics[0],scoring_mode:"qualitative"}]}),{code:"PT422"});
await assert.rejects(submit(key.token,{title:"test",materials:[]}),{code:"PT422"});
const draft = await submit(key.token,example);
assert.equal(draft.replayed,false);
assert.deepEqual(await submit(key.token,example),{draft_id:draft.draft_id,replayed:true});
await assert.rejects(submit(key.token,{...example,title:"changed"}),{code:"PT409"});
await assert.rejects(x("select public.pyclass_ai_import_draft($1) v",[draft.draft_id]),{code:"42501"});
await assert.rejects(x("select public.pyclass_ai_read_draft($1) v",[draft.draft_id]),{code:"42501"});
await db.exec("reset role");
assert.equal(await x("select count(*)::int v from public.courses"),0);
assert.equal(await x("select count(*)::int v from public.learning_contents"),0);
assert.equal(await x("select count(*)::int v from public.rubric_templates"),0);
await as("authenticated",other);
assert.equal(await x("select count(*)::int v from public.pyclass_ai_list_drafts()"),0);
assert.equal(await x("select public.pyclass_ai_read_draft($1) v",[draft.draft_id]),null);
assert.equal(await x("select public.pyclass_ai_revoke_key($1) v",[key.key_id]),false);
await assert.rejects(x("select public.pyclass_ai_import_draft($1) v",[draft.draft_id]),{code:"PT404"});
await as("authenticated",alice);
assert.deepEqual(await x("select public.pyclass_ai_read_draft($1) v",[draft.draft_id]),example);
const receipt = await x("select public.pyclass_ai_import_draft($1) v",[draft.draft_id]);
assert.ok(receipt.course_id && receipt.content_id && receipt.rubric_ids.length === 1);
assert.deepEqual(await x("select public.pyclass_ai_import_draft($1) v",[draft.draft_id]),receipt);
await db.exec("reset role");
assert.equal(await x("select count(*)::int v from public.courses where created_by=$1 and org_id is null",[alice]),1);
assert.equal(await x("select count(*)::int v from public.course_members where course_id=$1 and role='teacher' and user_id=$2",[receipt.course_id,alice]),1);
assert.equal(await x("select count(*)::int v from public.course_members where course_id=$1",[receipt.course_id]),1);
assert.equal(await x("select count(*)::int v from public.learning_contents where id=$1 and owner_id=$2 and visibility='private' and preparation_status='draft'",[receipt.content_id,alice]),1);
assert.equal(await x("select count(*)::int v from public.content_items"),2);
assert.equal(await x("select content #>> '{document_json,0,content,0,text}' v from public.content_items where type='assignment'"),example.materials[1].text);
assert.equal(await x("select count(*)::int v from public.rubric_templates where owner_id=$1",[alice]),1);
assert.equal(await x("select count(*)::int v from public.rubric_template_levels"),2);
assert.equal(await x("select count(*)::int v from public.activities"),0);
await as("anon");
const discard = await submit(key.token,example,"test-key-002");
await as("authenticated",alice);
assert.equal(await x("select public.pyclass_ai_discard_draft($1) v",[discard.draft_id]),true);
await assert.rejects(x("select public.pyclass_ai_import_draft($1) v",[discard.draft_id]),{code:"PT409"});
assert.equal(await x("select public.pyclass_ai_revoke_key($1) v",[key.key_id]),true);
await as("anon");
await assert.rejects(submit(key.token,example,"test-key-003"),{code:"PT401"});
console.log(`OK: ${loaded} baseline migrations; native course, content, rubric, approval, owner isolation, replay, discard and revocation.`);
await db.close();
