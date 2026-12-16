import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { readFileSync, readdirSync, createWriteStream } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { Client } from "pg";
import { resolve } from "node:path";
if (process.env.VERCEL || process.env.NODE_ENV === "production" || !process.argv[2]) {
  throw new Error("Run only against a disposable local cluster. Pass the repository root.");
}
const testRoot = resolve(process.argv[2]);
const root=process.cwd(), pgRoot=root+"/node_modules/@embedded-postgres/linux-x64/native";
const password=readFileSync("pg-pass","utf8").trim();
const signedBy=randomBytes(32).toString("hex");
const pg={host:"127.0.0.1",port:56652,database:"postgres",user:"postgres",password};
const dbName="rehearsal_"+randomBytes(6).toString("hex");
const pgUri=`postgres://postgres:${password}@127.0.0.1:56652/${dbName}?sslmode=disable&options=-c%20search_path%3Dauth%2Cpublic`;
const authOrigin="http://127.0.0.1:56653", restOrigin="http://127.0.0.1:56654";
const workers=[];
let db;
function launch(command,args,log,env){
  const child=spawn(command,args,{env:{...process.env,...env},stdio:["ignore","pipe","pipe"]});
  const file=createWriteStream(log);
  child.stdout.pipe(file,{end:false});child.stderr.pipe(file,{end:false});
  child.on("exit",()=>file.end());
  child.on("error",e=>{console.error("Launch error:",e.code);});
  workers.push(child);return child;
}
async function retry(check,max=50){
  for(let x=0;x<max;x++){try{const result=await check();if(result)return result;}catch{}await wait(180);}
  throw new Error("Local service did not become ready");
}
async function asAuth(path,body){
  const response=await fetch(authOrigin+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw new Error("Local Auth "+path+" rejected: "+response.status+" "+(data.error_code||data.code||""));
  return data;
}
try {
  launch(pgRoot+"/bin/postgres",["-D","pgdata","-p","56652","-h","127.0.0.1","-c","unix_socket_directories=","-c","shared_buffers=32MB","-c","max_connections=25"],"pg-run.log",{LD_LIBRARY_PATH:pgRoot+"/lib"});
  db=await retry(async()=>{const c=new Client(pg);try{await c.connect();return c;}catch(e){await c.end().catch(()=>{});throw e;}});
  await db.query("CREATE DATABASE "+dbName);
  await db.end();
  db=new Client({...pg,database:dbName}); await db.connect();
  const pgrstPassword=randomBytes(23).toString("hex");
  await db.query(`
    do $$ begin
      if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists(select from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
      if not exists(select from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin login; end if;
      if not exists(select from pg_roles where rolname='authenticator') then create role authenticator noinherit login; end if;
    end $$;
    alter role authenticator password '${pgrstPassword}';
    grant anon, authenticated, service_role to authenticator;
    create schema if not exists auth; create schema if not exists storage;
    grant usage on schema auth, storage, public to anon, authenticated, service_role;
  `);
  launch("./gotrue-bin",[],"auth-run.log",{
    GOTRUE_JWT_SECRET:signedBy,GOTRUE_JWT_EXP:"3600",GOTRUE_JWT_AUD:"authenticated",
    GOTRUE_JWT_DEFAULT_GROUP_NAME:"authenticated",GOTRUE_JWT_ADMIN_ROLES:"service_role",
    GOTRUE_DB_DRIVER:"postgres",DB_NAMESPACE:"auth",DATABASE_URL:pgUri,API_EXTERNAL_URL:authOrigin,
    GOTRUE_API_HOST:"127.0.0.1",PORT:"56653",GOTRUE_SITE_URL:authOrigin,GOTRUE_MAILER_AUTOCONFIRM:"true",
    GOTRUE_DISABLE_SIGNUP:"false",GOTRUE_EXTERNAL_EMAIL_ENABLED:"true",GOTRUE_EXTERNAL_PHONE_ENABLED:"false",
  });
  await retry(async()=> (await fetch(authOrigin+"/health")).ok,100);
  console.log("GoTrue running on loopback, no SMTP");
  await db.query(`
    create or replace function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
    create or replace function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
    create or replace function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true),'')::jsonb $$;
    create table if not exists storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), name text not null, bucket_id text not null references storage.buckets(id));
    create or replace function storage.foldername(p text) returns text[] language sql immutable as $$ select (string_to_array(p,'/'))[1:array_length(string_to_array(p,'/'),1)-1] $$;
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role;
    create schema if not exists rehearsal;
    create table if not exists rehearsal.applied (name text primary key);
  `);
  const folder=testRoot+"/supabase/migrations";
  for(const name of readdirSync(folder).filter(x=>x.endsWith(".sql")).sort()){
    if(name.includes("maxplay_point5_qa_fixture") || (await db.query("select 1 from rehearsal.applied where name=$1",[name])).rowCount)continue;
    let sql=readFileSync(folder+"/"+name,"utf8");
    if(name.includes("init_platform")){
      const p=sql.match(/create policy org_select_member[\s\S]*?\n  \);/)[0];
      sql=sql.replace(p,"")+"\n"+p;
    }
    if(name.includes("fix_profiles_policy"))sql=sql.replace("create policy if not exists profiles_select_own","drop policy if exists profiles_select_own on public.profiles;\ncreate policy profiles_select_own");
    try{await db.query(sql);await db.query("insert into rehearsal.applied(name) values($1)",[name]);}
    catch(e){throw new Error("Migration "+name+": "+e.code+" "+e.message);}
  }
  console.log("Migrations applied:",(await db.query("select count(*) n from rehearsal.applied")).rows[0].n);
  await db.query(readFileSync(testRoot+"/qa/course-plan/plan.sql","utf8"));
  await db.query(readFileSync(testRoot+"/qa/atomic-reading/atomic.sql","utf8"));
  launch("./postgrest-bin",[],"rest-run.log",{
    PGRST_DB_URI:`postgres://authenticator:${pgrstPassword}@127.0.0.1:56652/${dbName}?sslmode=disable`,
    PGRST_DB_SCHEMAS:"public",PGRST_DB_ANON_ROLE:"anon",PGRST_JWT_SECRET:signedBy,
    PGRST_SERVER_HOST:"127.0.0.1",PGRST_SERVER_PORT:"56654",
  });
  await retry(async()=> (await fetch(restOrigin+"/",{headers:{Accept:"application/openapi+json"}})).ok);
  const requirePackage=createRequire(resolve(testRoot,"package.json"));
  const {createClient}=requirePackage("@supabase/supabase-js");
  const marker=randomBytes(5).toString("hex"), password="Qp3!"+randomBytes(20).toString("hex");
  const people={};
  for (const label of ["a","b","teacher","other"]) {
    const payload={email:`workspace-${label}-${marker}@example.com`,password};
    await asAuth("/signup",payload);
    const session=await asAuth("/token?grant_type=password",payload);
    people[label]={id:session.user.id,token:session.access_token};
  }
  const {rows:[{course,other_course,shared,review,hidden,done,material}]}=await db.query("select gen_random_uuid() course,gen_random_uuid() other_course,gen_random_uuid() shared,gen_random_uuid() review,gen_random_uuid() hidden,gen_random_uuid() done,gen_random_uuid() material");
  await db.query("insert into public.courses(id,title,created_by) values ($1,'Course test',$3),($2,'Other course',$4)",[course,other_course,people.teacher.id,people.other.id]);
  await db.query("insert into public.course_members(course_id,user_id,role,source) values ($1,$3,'teacher','manual'),($1,$4,'student','manual'),($1,$5,'student','manual'),($2,$6,'teacher','manual') on conflict do nothing",
    [course,other_course,people.teacher.id,people.a.id,people.b.id,people.other.id]);
  await db.query(`insert into public.activities(id,course_id,title,origin,created_by,activity_kind,max_points,submission_close_at)
    values($1,$6,'Shared task','pybot',$7,'task',10,null),
    ($2,$6,'Revise only A','pybot',$7,'task',10,now()-interval '1 day'),
    ($3,$6,'Assigned only B','pybot',$7,'task',10,null),
    ($4,$6,'Closed evaluation','pybot',$7,'task',10,null),
    ($5,$6,'Study material','pybot',$7,'material',null,null)`,[shared,review,hidden,done,material,course,people.teacher.id]);
  await db.query("insert into public.activity_assignees(activity_id,user_id) values($1,$3),($2,$4)",[review,hidden,people.a.id,people.b.id]);
  await db.query(`insert into public.activity_submissions(activity_id,user_id,status,submitted_at,returned_at,graded_at,grade,feedback)
  values($1,$4,'returned',now()-interval '2 days',now()-interval '1 day',null,null,'Revise fixture'),
  ($2,$4,'closed',now()-interval '2 days',null,now()-interval '1 day',8,'Own feedback'),
  ($3,$4,'graded',now()-interval '2 days',null,now()-interval '1 day',10,'Historical not assigned'),
  ($6,$5,'submitted',now(),null,null,null,null)`,[review,done,hidden,people.a.id,people.b.id,shared]);
  await db.query("insert into public.activity_submission_reopens(activity_id,user_id,reopened_by,active) values ($1,$2,$3,true)",[review,people.a.id,people.teacher.id]);

  // PostgREST fixture uses the existing RLS policy and exact-count semantics.
  // This lab server uses root-path REST, so strip the Supabase gateway prefix only locally.
  const live=(role)=>createClient(restOrigin,"local-fixture-key",{
    accessToken:async()=>people[role].token,
    global:{fetch:(url,opts)=>fetch(typeof url==="string"?url.replace("/rest/v1",""):url,({...opts,signal:AbortSignal.timeout(8000)}))},
  });
  const rpc=(role,name,args)=>live(role).rpc(name,args);
  const read=(role,courseId=course)=>rpc(role,"qa_own_course_plan",{p_course:courseId});
  const publish=(role,version,items)=>rpc(role,"qa_publish_owned_readings",{p_course:course,p_expected:version,p_items:items});
  const assign=(role,version,item,ids)=>rpc(role,"qa_assign_owned_reading",{p_course:course,p_expected:version,p_item:item,p_students:ids});
  const ok=async(p)=>{const {data,error}=await p;if(error)throw new Error(error.code+" "+error.message);return data;};
  const ids=(await db.query("select gen_random_uuid() id from generate_series(1,5)")).rows.map(o=>o.id);
  const [content,unit,lesson,item,link]=ids;
  await db.query("insert into public.learning_contents(id,owner_id,title) values($1,$2,'Reading collection')",[content,people.teacher.id]);
  await db.query("insert into public.content_units(id,content_id,title) values($1,$2,'Unit')",[unit,content]);
  await db.query("insert into public.content_lessons(id,unit_id,title) values($1,$2,'Lesson')",[lesson,unit]);
  await db.query(`insert into public.content_items(id,lesson_id,type,title,content,config)
    values($1,$3,'material','Reading',jsonb_build_object('body','From source version one'),jsonb_build_object('required',true)),
    ($2,$3,'material','Not verified',jsonb_build_object('body','https://example.test/notes'),'{}')`,[item,link,lesson]);
  const counts=async()=>{
    const {rows:[row]}=await db.query(`select
      (select count(*) from public.activities where course_id=$1)::int activities,
      (select count(*) from public.activity_assignees x join public.activities a on a.id=x.activity_id where a.course_id=$1)::int audience,
      (select count(*) from plan_lab.frozen where course_id=$1)::int bindings`,[course]);
    return row;
  };
  const before=await counts();
  assert.deepEqual(await ok(read("a")),{state:"unavailable"});
  assert.equal((await publish("a",0,[item])).error?.code,"42501");
  assert.equal((await publish("other",0,[item])).error?.code,"42501");
  assert.equal((await publish("teacher",0,[item,link])).error?.code,"22023");
  assert.deepEqual(await ok(read("a")),{state:"unavailable"});
  assert.equal(await ok(publish("teacher",0,[item])),1);
  assert.equal((await assign("other",1,item,[people.a.id])).error?.code,"42501");
  assert.equal((await assign("teacher",1,item,[people.a.id,people.other.id])).error?.code,"42501");
  assert.deepEqual(await counts(),before);
  await db.query(`create function plan_lab.fail_new_binding() returns trigger
   language plpgsql as $$ begin raise exception 'Fixture rejects binding' using errcode='23514'; end; $$;
   create trigger fixture_reject_binding before insert on plan_lab.frozen
   for each row execute function plan_lab.fail_new_binding()`);
  assert.equal((await assign("teacher",1,item,[people.a.id])).error?.code,"23514");
  assert.deepEqual(await counts(),before);
  await db.query("drop trigger fixture_reject_binding on plan_lab.frozen; drop function plan_lab.fail_new_binding()");
  const first=await ok(assign("teacher",1,item,[people.a.id,people.a.id]));
  assert.deepEqual(await counts(),{activities:before.activities+1,audience:before.audience+1,bindings:before.bindings+1});
  const seenA=await live("a").from("activities").select("id,content_snapshot").eq("id",first);
  assert.equal(seenA.data[0]?.content_snapshot.items[0].content.body,"From source version one");
  const seenB=await live("b").from("activities").select("id,content_snapshot").eq("id",first);
  assert.deepEqual(seenB.data,[]);
  assert.deepEqual(await ok(read("b")),{state:"available",version:1,planned:1,assigned:0,completed:0});
  assert.deepEqual(await ok(read("a")),{state:"available",version:1,planned:1,assigned:1,completed:0});
  await db.query(`insert into public.activity_item_progress(activity_id,user_id,snapshot_item_id,source_item_id,item_type,status,completed_at)
    values($1,$2,$3::text,$3::uuid,'material','completed',now())`,[first,people.a.id,item]);
  assert.equal((await ok(read("a"))).completed,1);
  await db.query("update public.content_items set position=10 where id=$1",[item]);
  await ok(assign("teacher",1,item,[people.a.id]));
  assert.deepEqual(await ok(read("a")),{state:"available",version:1,planned:1,assigned:1,completed:1});
  await db.query("update public.content_items set content=jsonb_build_object('body','From revised source') where id=$1",[item]);
  const beforeChange=await counts();
  assert.equal((await assign("teacher",1,item,[people.a.id])).error?.code,"PT409");
  assert.deepEqual(await counts(),beforeChange);
  assert.equal(await ok(publish("teacher",1,[item])),2);
  assert.equal((await assign("teacher",1,item,[people.a.id])).error?.code,"PT409");
  const second=await ok(assign("teacher",2,item,[people.a.id]));
  assert.notEqual(first,second);
  assert.deepEqual(await ok(read("a")),{state:"available",version:2,planned:1,assigned:1,completed:0});
  assert.deepEqual(await ok(read("b")),{state:"available",version:2,planned:1,assigned:0,completed:0});
  assert.equal((await read("a",other_course)).error?.code,"42501");
  const original=await live("a").from("activities").select("content_snapshot").eq("id",first);
  assert.equal(original.data[0].content_snapshot.items[0].content.body,"From source version one");
  console.log(JSON.stringify({localOnly:true,teacherOwnedSource:true,realRoleScope:true,transactionRollback:true,
    deduplicated:true,preservedOriginal:true,materialRevisionConflict:true,stalePlanDenied:true,legacyAssignmentsUntouched:true}));

} catch(e) {
  console.error(e.message);
  process.exitCode=1;
} finally{
  if(db)await db.end().catch(()=>{});
  for(const w of workers.slice(1).reverse())w.kill("SIGTERM");
  if(workers[0]?.exitCode===null){
    const cleanup=new Client(pg);
    try {
      await cleanup.connect();
      // dbName is generated in this run, not provided by the caller.
      await cleanup.query("DROP DATABASE IF EXISTS "+dbName+" WITH (FORCE)");
    }catch{console.error("Could not clean the disposable database; remove its local data directory.");}
    finally{await cleanup.end().catch(()=>{});}
  }
  workers[0]?.kill("SIGTERM");
}
