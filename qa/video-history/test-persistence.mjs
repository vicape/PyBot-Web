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
const pg={host:"127.0.0.1",port:56442,database:"postgres",user:"postgres",password};
const dbName="rehearsal_"+randomBytes(6).toString("hex");
const pgUri=`postgres://postgres:${password}@127.0.0.1:56442/${dbName}?sslmode=disable&options=-c%20search_path%3Dauth%2Cpublic`;
const authOrigin="http://127.0.0.1:56443", restOrigin="http://127.0.0.1:56444";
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
  launch(pgRoot+"/bin/postgres",["-D","pgdata","-p","56442","-h","127.0.0.1","-c","unix_socket_directories=","-c","shared_buffers=32MB","-c","max_connections=25"],"pg-run.log",{LD_LIBRARY_PATH:pgRoot+"/lib"});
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
    GOTRUE_API_HOST:"127.0.0.1",PORT:"56443",GOTRUE_SITE_URL:authOrigin,GOTRUE_MAILER_AUTOCONFIRM:"true",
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
  await db.query("select set_config('pyclass_lab.enable_video_history','yes',false)");
  await db.query(readFileSync(testRoot+"/qa/video-history/video-history-lab.sql","utf8"));
  launch("./postgrest-bin",[],"rest-run.log",{
    PGRST_DB_URI:`postgres://authenticator:${pgrstPassword}@127.0.0.1:56442/${dbName}?sslmode=disable`,
    PGRST_DB_SCHEMAS:"public,pyclass_video_history_lab",PGRST_DB_ANON_ROLE:"anon",PGRST_JWT_SECRET:signedBy,
    PGRST_SERVER_HOST:"127.0.0.1",PGRST_SERVER_PORT:"56444",
  });
  await retry(async()=> (await fetch(restOrigin+"/",{headers:{Accept:"application/openapi+json"}})).ok);
  const marker=randomBytes(5).toString("hex"), password="Qp3!"+randomBytes(20).toString("hex");
  const people = {};
  for (const name of ["alice","bob","teacher","other_course"]) {
    const info={email:`video-fixture-${name}-${marker}@example.com`,password};
    await asAuth("/signup",info);
    const login=await asAuth("/token?grant_type=password",info);
    assert.ok(login.user?.id && login.access_token);
    people[name]={id:login.user.id,token:login.access_token};
  }
  const alice=people.alice.id, bob=people.bob.id, teacher=people.teacher.id, outsider=people.other_course.id;
  const {rows:[{course,other_course,activity,other_activity}]}=await db.query(
    "select gen_random_uuid() course,gen_random_uuid() other_course,gen_random_uuid() activity,gen_random_uuid() other_activity");
  await db.query("insert into public.courses(id,title,created_by) values ($1,'Synthetic class',$3),($2,'Other synthetic class',$4)",[course,other_course,teacher,outsider]);
  await db.query("insert into public.course_members(course_id,user_id,role,source) values ($1,$3,'teacher','manual'),($1,$4,'student','manual'),($1,$5,'student','manual'),($2,$6,'teacher','manual') on conflict do nothing",
    [course,other_course,teacher,alice,bob,outsider]);

  const doc=(revision)=>({sourceType:"lesson",items:[
    {snapshotItemId:"video-a",type:"video",config:{coverageRevision:revision,coverageDurationMs:600000},content:{url:"content-media://synthetic/immutable.mp4"}},
    {snapshotItemId:"external",type:"video",content:{url:"https://example.invalid/mutable"}},
    {snapshotItemId:"reading",type:"material"},
  ]});
  await db.query("insert into public.activities(id,course_id,title,origin,created_by,activity_kind,content_source_type,content_snapshot) values ($1,$2,'Assigned video','pybot',$3,'material','lesson',$4),($5,$6,'Other course video','pybot',$7,'material','lesson',$4)",
    [activity,course,teacher,doc("asset-v01"),other_activity,other_course,outsider]);
  await db.query("insert into public.activity_assignees(activity_id,user_id) values($1,$2)",[activity,alice]);
  await db.query("insert into public.activity_item_progress(activity_id,user_id,snapshot_item_id,item_type,status,metadata) values($1,$2,'video-a','video','in_progress','{\"preserve\":true}')",[activity,alice]);
  const post=async(name,args={})=>{
    const headers={"Content-Type":"application/json","Content-Profile":"pyclass_video_history_lab","Accept-Profile":"pyclass_video_history_lab"};
    if (name) headers.Authorization="Bearer "+people[name].token;
    const response=await fetch(restOrigin+"/rpc/own_coverage",{
      method:"POST",headers,
      body:JSON.stringify({p_activity_id:activity,p_snapshot_item_id:"video-a",...args}),
    });
    return {status:response.status,data:await response.json()};
  };
  const own=async(args)=> (await post("alice",args)).data;
  assert.ok([401,403,406].includes((await post(null)).status));
  assert.equal((await post("bob")).data.error,"forbidden");
  assert.equal((await post("teacher")).data.error,"forbidden");
  assert.equal((await post("other_course")).data.error,"forbidden");
  assert.equal((await post("alice",{p_activity_id:other_activity})).data.error,"forbidden");
  const prototypeDirect=await fetch(restOrigin+"/coverage?select=*",{headers:{Authorization:"Bearer "+people.alice.token,"Accept-Profile":"pyclass_video_history_lab"}});
  assert.ok([401,403].includes(prototypeDirect.status),prototypeDirect.status);
  assert.equal((await own({p_snapshot_item_id:"external"})).error,"unsupported_media");
  assert.equal((await own({p_snapshot_item_id:"reading"})).error,"unsupported_media");
  const first=await own();
  assert.equal(first.ok,true);
  assert.equal(first.coveredMs,null);
  assert.equal(first.durationMs,600000);
  const write=(ranges,revision=first.revision)=>own({p_expected_revision:revision,p_ranges:ranges});
  assert.equal((await write([])).coveredMs,0);
  assert.equal((await write([[0,120000]])).coveredMs,120000);
  const concurrent=await Promise.all([write([[110000,200000]]),write([[540000,600000]])]);
  assert.ok(concurrent.every(r=>r.ok));
  assert.equal((await own()).coveredMs,260000);
  assert.equal((await write([[0,120000],[540000,600000]])).coveredMs,260000);
  assert.equal((await write([[400000,700000]])).error,"invalid_ranges");
  assert.equal((await write([[80000,60000]])).error,"invalid_ranges");
  assert.equal((await write(Array.from({length:129},()=>[0,1000]))).error,"too_many_ranges");
  assert.equal((await own()).coveredMs,260000);

  // Revision changes never merge prior media and stale retries don't overwrite the new revision.
  await db.query("update public.activities set content_snapshot=$2 where id=$1",[activity,doc("asset-v02")]);
  const revisionTwo=await own();
  assert.notEqual(revisionTwo.revision,first.revision);
  assert.equal(revisionTwo.coveredMs,null);
  assert.equal((await write([[0,600000]])).error,"revision_mismatch");
  assert.equal((await write([[1000,4000]],revisionTwo.revision)).coveredMs,3000);
  await db.query("update pyclass_video_history_lab.coverage set updated_at=now()-interval '91 days' where activity_id=$1 and revision=$2",[activity,revisionTwo.revision]);
  assert.equal((await own()).coveredMs,null);
  assert.equal((await write([[100,1000]],revisionTwo.revision)).coveredMs,900);
  await db.query("update pyclass_video_history_lab.coverage set updated_at=now()-interval '91 days' where activity_id=$1 and revision=$2",[activity,first.revision]);
  const purgeDenied=await fetch(restOrigin+"/rpc/purge_expired_coverage",{
    method:"POST",headers:{Authorization:"Bearer "+people.alice.token,"Content-Profile":"pyclass_video_history_lab","Content-Type":"application/json"},body:"{}",
  });
  assert.ok([401,403,404].includes(purgeDenied.status),purgeDenied.status);
  const deleted=(await db.query("select pyclass_video_history_lab.purge_expired_coverage() n")).rows[0].n;
  assert.equal(deleted,"1");
  assert.equal((await own()).coveredMs,900);

  const progress=(await db.query("select status,metadata from public.activity_item_progress where activity_id=$1 and user_id=$2",[activity,alice])).rows;
  assert.deepEqual(progress,[{status:"in_progress",metadata:{preserve:true}}]);

  // Losing the assignment also revokes immediate read/write access to previously recorded coverage.
  await db.query("update public.activity_assignees set user_id=$2 where activity_id=$1",[activity,bob]);
  assert.equal((await own()).error,"forbidden");
  assert.equal((await post("bob")).data.coveredMs,null);
  console.log(JSON.stringify({realAuth:true,ownOnly:true,crossCourseBlocked:true,tablePrivate:true,
    unionUniqueMs:260000,replaysIdempotent:true,concurrentPreserved:true,revisionIsolation:true,
    missingVersusZero:true,expiresOnRead:true,physicalPurge:true,assignmentRevocation:true,existingProgressUnchanged:true}));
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
