import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { readFileSync, readdirSync, createWriteStream, createReadStream } from "node:fs";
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
const pg={host:"127.0.0.1",port:57052,database:"postgres",user:"postgres",password};
const dbName="rehearsal_"+randomBytes(6).toString("hex");
const pgUri=`postgres://postgres:${password}@127.0.0.1:57052/${dbName}?sslmode=disable&options=-c%20search_path%3Dauth%2Cpublic`;
const authOrigin="http://127.0.0.1:57053", restOrigin="http://127.0.0.1:57054";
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
  launch(pgRoot+"/bin/postgres",["-D","pgdata","-p","57052","-h","127.0.0.1","-c","unix_socket_directories=","-c","shared_buffers=32MB","-c","max_connections=25"],"pg-run.log",{LD_LIBRARY_PATH:pgRoot+"/lib"});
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
    GOTRUE_API_HOST:"127.0.0.1",PORT:"57053",GOTRUE_SITE_URL:authOrigin,GOTRUE_MAILER_AUTOCONFIRM:"true",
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
  await db.query("set pyclass_lab.enable_video_history='yes'");
  await db.query(readFileSync(testRoot+"/qa/video-history/video-history-lab.sql","utf8"));
  await db.query(readFileSync(testRoot+"/qa/verified-video-e2e/verified-binding.sql","utf8"));
  launch("./postgrest-bin",[],"rest-run.log",{
    PGRST_DB_URI:`postgres://authenticator:${pgrstPassword}@127.0.0.1:57052/${dbName}?sslmode=disable`,
    PGRST_DB_SCHEMAS:"public,pyclass_video_history_lab",PGRST_DB_ANON_ROLE:"anon",PGRST_JWT_SECRET:signedBy,
    PGRST_SERVER_HOST:"127.0.0.1",PGRST_SERVER_PORT:"57054",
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
    people[label]={id:session.user.id,token:session.access_token,email:payload.email};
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

  const {createVideoManifestLab}=await import(pathToFileURL(resolve(testRoot,"qa/video-manifest/verified-video.mjs")));
  const {coverageBatches}=await import(pathToFileURL(resolve(testRoot,"qa/video-history/session-coverage.mjs")));
  const {openVideoBrowserFixture}=await import(pathToFileURL(resolve(testRoot,"qa/verified-video-e2e/browser-fixture.mjs")));
  const scope={ownerId:people.teacher.id,courseId:course,lessonId:(await db.query("select gen_random_uuid() id")).rows[0].id};
  const manifest=createVideoManifestLab({privateRoot:resolve("synthetic-video-assets"),
    ffprobePath:process.env.QA_FFPROBE||"/usr/bin/ffprobe",maxBytes:1024*1024,
    authorize:async(mode,s,x)=>x.ownerId===people.teacher.id&&x.courseId===course&&x.lessonId===scope.lessonId
      && (s.userId===people.teacher.id || mode==="read"&&s.userId===people.a.id)});
  const upload=(path)=>manifest.storeOwnedUpload({session:{userId:people.teacher.id},scope,source:createReadStream(path)});
  const mediaRefFor=id=>"content-media://"+scope.ownerId+"/"+scope.courseId+"/"+scope.lessonId+"/"+id+".mp4";
  const register=async(media)=>{
    assert.equal(media.state,"verified");
    const ref=mediaRefFor(media.mediaId);
    await db.query(`insert into pyclass_video_history_lab.verified_assets(media_id,owner_id,course_id,revision,duration_ms,media_ref)
      values($1,$2,$3,$4,$5,$6)`,[media.mediaId,scope.ownerId,scope.courseId,media.revision,media.durationMs,ref]);
    return ref;
  };
  const snapshot=(mediaRef)=>({schemaVersion:3,sourceType:"lesson",sourceId:scope.lessonId,items:[{
    snapshotItemId:"watched-video",type:"video",content:{url:mediaRef},
    config:{coverageRevision:"untrusted-json-only",coverageDurationMs:8888},
  }]});
  const clip1=process.env.QA_CLIP_1,clip2=process.env.QA_CLIP_2;
  const first=await upload(clip1), second=await upload(clip2);
  const ref1=await register(first),ref2=await register(second);
  assert.notEqual(first.revision,second.revision);
  await db.query("update public.activities set content_snapshot=$2 where id=$1",[review,JSON.stringify(snapshot(ref1))]);

  const makeClient=(role)=>createClient(restOrigin,"local-fixture-key",{
    accessToken:async()=>people[role].token,
    global:{fetch:(url,opts)=>fetch(typeof url==="string"?url.replace("/rest/v1",""):url,{...opts,signal:AbortSignal.timeout(8000)})},
  }).schema("pyclass_video_history_lab");
  const call=async(client,p_ranges=null,p_expected_revision=null)=>{
    const r=await client.rpc("own_coverage",{p_activity_id:review,p_snapshot_item_id:"watched-video",p_ranges,p_expected_revision});
    if(r.error)throw new Error(r.error.code+" "+r.error.message);
    return r.data;
  };
  const a=makeClient("a"), b=makeClient("b"), unrelated=makeClient("other");
  assert.deepEqual(await call(a),{ok:false,error:"unsupported_media"});
  const cannotForge=await a.from("verified_bindings").insert({activity_id:review,item_id:"watched-video",asset_id:first.mediaId});
  assert.equal(cannotForge.error?.code,"42501");
  await db.query("insert into pyclass_video_history_lab.verified_bindings(activity_id,item_id,asset_id) values($1,$2,$3)",[review,"watched-video",first.mediaId]);
  assert.deepEqual(await call(a),{ok:true,revision:first.revision,durationMs:2000,coveredMs:null});
  assert.deepEqual(await call(b),{ok:false,error:"forbidden"});
  assert.deepEqual(await call(unrelated),{ok:false,error:"forbidden"});
  assert.deepEqual(await call(a,[[0,10]],"untrusted-json-only"),{ok:false,error:"revision_mismatch"});
  const observe=(await db.query(`select
    (select count(*) from public.activity_item_progress where activity_id=$1) items,
    (select coalesce(jsonb_agg(jsonb_build_array(status,grade,version) order by id),'[]') from public.activity_submissions where activity_id=$1) evaluations`,[review])).rows[0];
  assert.deepEqual(await manifest.readVersion({session:{userId:people.a.id},scope,mediaId:first.mediaId}),first);
  const browser=await openVideoBrowserFixture(resolve("synthetic-video-assets","files",scope.ownerId,scope.courseId,scope.lessonId,first.mediaId+".mp4"));
  const ranges=[];
  try{
    const s1=await browser.sample({seekTo:0,stopAt:.55,width:390});
    const batch1=coverageBatches(s1,first)?.[0];
    assert.ok(batch1?.length>0&&batch1[0][0]===0);
    const result1=await call(a,batch1,first.revision);
    assert.ok(result1.ok&&result1.coveredMs>=500&&result1.coveredMs<1050);
    assert.deepEqual(await call(a,batch1,first.revision),result1);
    ranges.push(...batch1);
    // New authenticated client and a fresh browser page. The sample contains only the new segment.
    const refreshed=await asAuth("/token?grant_type=password",{email:people.a.email,password});
    assert.equal(refreshed.user.id,people.a.id);
    people.a.token=refreshed.access_token;
    const a2=makeClient("a");
    assert.deepEqual(await call(a2),result1);
    const s2=await browser.sample({seekTo:1.25,stopAt:1.72,width:1440});
    const batch2=coverageBatches(s2,first)?.[0];
    assert.ok(batch2?.length>0&&batch2[0][0]>=1200);
    ranges.push(...batch2);
    const combined=await call(a2,batch2,first.revision);
    assert.ok(combined.coveredMs>result1.coveredMs);
    const points=new Set();
    for(const [lo,hi] of ranges)for(let i=lo;i<hi;i++)points.add(i);
    assert.equal(combined.coveredMs,points.size);
    assert.deepEqual(await call(a2,batch2,first.revision),combined);
    assert.deepEqual(await call(b,batch2,first.revision),{ok:false,error:"forbidden"});
    // Even a genuine second manifest cannot be substituted just by changing assigned JSON.
    await db.query("update public.activities set content_snapshot=$2 where id=$1",[review,JSON.stringify(snapshot(ref2))]);
    assert.deepEqual(await call(a2),{ok:false,error:"unsupported_media"});
    await db.query("update pyclass_video_history_lab.verified_bindings set asset_id=$2 where activity_id=$1",[review,second.mediaId]);
    assert.deepEqual(await call(a2),{ok:true,revision:second.revision,durationMs:2000,coveredMs:null});
    assert.deepEqual(await call(a2,batch2,first.revision),{ok:false,error:"revision_mismatch"});
    const {rows:[history]}=await db.query("select revision from pyclass_video_history_lab.coverage where activity_id=$1",[review]);
    assert.equal(history.revision,first.revision);
    console.log(JSON.stringify({browserNative:true,mobile:390,desktop:1440,serverVerified:true,authScoped:true,
      checkedAcrossSessions:true,unionDedup:true,seekGapNotCounted:true,originalCoveredMs:combined.coveredMs,
      unverifiedSnapshotRejected:true,replacementHasNoHistory:true}));
  }finally{await browser.close();}
  const nowObserved=(await db.query(`select
    (select count(*) from public.activity_item_progress where activity_id=$1) items,
    (select coalesce(jsonb_agg(jsonb_build_array(status,grade,version) order by id),'[]') from public.activity_submissions where activity_id=$1) evaluations`,[review])).rows[0];
  assert.deepEqual(nowObserved,observe);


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
