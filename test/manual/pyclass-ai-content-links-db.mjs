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
  if (!p.endsWith(".sql") || p.includes("maxplay_point5_qa_fixture") || (/^\d/.test(p) && p >= "20261214225500")) continue;
  try { await db.exec(await readFile(bootstrap + "/" + p, "utf8")); }
  catch (e) { throw new Error("Baseline migration failed: " + p + ": " + e.message); }
  loaded++;
}
for (const file of ["20261214225500_pyclass_ai_drafts.sql","20261215001530_pyclass_ai_content_links.sql","20261215002730_pyclass_ai_context.sql","20261215005630_pyclass_ai_proposal_paste.sql"]) {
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

await db.exec("reset role");
await db.query("update public.learning_contents set description='Sin experiencia previa',language_code='es',recommended_age_min=12,recommended_age_max=13,estimated_minutes=600 where id=$1",[target]);
await db.query("update public.content_items set content=$1::jsonb where lesson_id=$2",
  [JSON.stringify({document_json:[
    {type:"heading",content:[{type:"text",text:"Bloques y Python"}]},
    {type:"paragraph",content:[{type:"text",text:"Usamos print. Contacto: demo@school.invalid https://www.example.invalid/privado"}]},
    {type:"image",props:{url:"https://www.example.invalid/secreto"}},
    {type:"paragraph",content:[{type:"link",href:"https://www.example.invalid/otro",content:[{type:"text",text:"Etiqueta omitida"}]}]},
  ],config:{private_data:"DO NOT SHARE"}}),originalLesson]);
const foreignLesson=await x("insert into public.content_units(content_id,title) values($1,'Otra unidad') returning id v",[foreign])
  .then(u=>x("insert into public.content_lessons(unit_id,title) values($1,'Otra lección') returning id v",[u]));
await as("authenticated",owner);
const legacyLink=await rpc("create",[target]);
await as("anon");
const legacy=await rpc("redeem_context",[legacyLink.code]);
assert.equal(legacy.lesson_context_allowed,false);
assert.equal(legacy.content_profile,undefined);
await assert.rejects(rpc("lesson_context",[legacy.session,originalLesson]),{code:"PT401"});
const added={title:"Más práctica",add_to_lessons:[{lesson_ref:originalLesson,items:[{title:"Mi primera salida",kind:"exercise",text:"Predecí qué imprime el programa."}]}]};
await assert.rejects(rpc("submit_context",[legacy.session,JSON.stringify(added)]),{code:"PT401"});

await as("authenticated",owner);
const richLink=await rpc("create_context",[target]);
await as("anon");
const context=await rpc("redeem_context",[richLink.code]);
assert.equal(context.lesson_context_allowed,true);
assert.equal(context.content_profile.age_min,12);
assert.equal(context.content_profile.age_max,13);
assert.equal(context.content_profile.description,"Sin experiencia previa");
assert.equal(context.outline[0].lessons[0].lesson_ref,originalLesson);
const summary=await rpc("lesson_context",[context.session,originalLesson]);
assert.match(summary.items[0].excerpt,/Bloques y Python\nUsamos print/);
assert.match(summary.items[0].excerpt,/\[correo omitido\] \[enlace omitido\]/);
assert.doesNotMatch(JSON.stringify(summary),/school\.invalid|example\.invalid|private_data|Etiqueta omitida/);
await assert.rejects(rpc("lesson_context",[context.session,foreignLesson]),{code:"PT404"});
await assert.rejects(rpc("submit_context",[context.session,JSON.stringify({...added,add_to_lessons:[{...added.add_to_lessons[0],lesson_ref:foreignLesson}]})]),{code:"PT404"});
const addition=await rpc("submit_context",[context.session,JSON.stringify(added)]);
assert.equal(addition.content_id,target);
assert.equal((await rpc("submit_context",[context.session,JSON.stringify(added)])).replayed,true);
await as("authenticated",owner);
const enriched=await rpc("read",[target,addition.proposal_id]);
assert.equal(enriched.add_to_lessons[0].lesson_title,"From Blocks to Code");
await db.exec("reset role");
assert.equal(await x("select count(*)::int v from public.content_items where lesson_id=$1",[originalLesson]),1);
await as("authenticated",owner);
const plus=await rpc("apply",[target,addition.proposal_id]);
assert.equal(plus.units_added,0);
assert.equal(plus.items_added,1);
assert.equal((await rpc("apply",[target,addition.proposal_id])).replayed,true);
await db.exec("reset role");
assert.equal(await x("select count(*)::int v from public.content_items where lesson_id=$1",[originalLesson]),2);
assert.equal(await x("select title v from public.content_lessons where id=$1",[originalLesson]),"From Blocks to Code");
assert.equal(await x("select count(*)::int v from public.content_items where lesson_id=$1",[foreignLesson]),0);
await as("authenticated",owner);
await rpc("revoke",[target]);
await as("anon");
await assert.rejects(rpc("lesson_context",[context.session,originalLesson]),{code:"PT401"});
console.log("OK: public guide, scoped metadata, legacy read isolation, sanitized excerpts, cross-content rejection, existing-lesson append and review.");


await as("anon");
const paste=(contentId,key,data)=>x("select public.pyclass_ai_content_proposal_paste($1,$2,$3::jsonb) v",[contentId,key,JSON.stringify(data)]);
const pasteKey="60000000-0000-4000-8000-000000000011";
await assert.rejects(paste(target,pasteKey,added),{code:"42501"});
await as("authenticated",other);
await assert.rejects(paste(target,pasteKey,added),{code:"PT404"});
await as("authenticated",owner);
await assert.rejects(paste(target,pasteKey,{...added,add_to_lessons:[{...added.add_to_lessons[0],lesson_ref:foreignLesson}]}),{code:"PT404"});
const pasted={...added,title:"Pegar desde cualquier IA",add_to_lessons:[{lesson_ref:originalLesson,items:[{title:"Práctica pegada",kind:"exercise",text:"Compará las salidas."}]}]};
const pastedReceipt=await paste(target,pasteKey,pasted);
assert.equal(pastedReceipt.replayed,false);
assert.equal((await paste(target,pasteKey,pasted)).replayed,true);
await assert.rejects(paste(target,pasteKey,{...pasted,title:"Otro"}),{code:"PT409"});
assert.equal((await rpc("read",[target,pastedReceipt.proposal_id])).add_to_lessons[0].lesson_title,"From Blocks to Code");
await db.exec("reset role");
assert.equal(await x("select count(*)::int v from public.content_items where lesson_id=$1",[originalLesson]),2);
assert.equal(await x("select grant_id v from pyclass_ai_private.content_link_proposals where id=$1",[pastedReceipt.proposal_id]),null);
await as("authenticated",owner);
assert.equal((await rpc("apply",[target,pastedReceipt.proposal_id])).items_added,1);
await db.exec("reset role");
assert.equal(await x("select count(*)::int v from public.content_items where lesson_id=$1",[originalLesson]),3);
console.log("OK: clipboard proposal owner isolation, no external grant, scoped target, retries and human review.");

await db.close();
