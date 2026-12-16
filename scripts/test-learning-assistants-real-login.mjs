import { spawn } from "node:child_process";
import { readFileSync, readdirSync, createWriteStream } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { Client } from "pg";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
if (process.env.VERCEL || process.env.NODE_ENV === "production" || !process.argv[2]) {
  throw new Error("Run only against a disposable local cluster. Pass the repository root.");
}
const testRoot = resolve(process.argv[2]);
const { localLearningAssistantRead } = await import(pathToFileURL(resolve(testRoot,"server/learningAssistantsAuthenticatedTest.js")));
const root=process.cwd(), pgRoot=root+"/node_modules/@embedded-postgres/linux-x64/native";
const password=readFileSync("pg-pass","utf8").trim();
const signedBy=randomBytes(32).toString("hex");
const pg={host:"127.0.0.1",port:56442,database:"postgres",user:"postgres",password};
const dbName="rehearsal_"+randomBytes(6).toString("hex");
const pgUri=`postgres://postgres:${password}@127.0.0.1:56442/${dbName}?sslmode=disable&options=-c%20search_path%3Dauth%2Cpublic`;
const authOrigin="http://127.0.0.1:56443", restOrigin="http://127.0.0.1:56444";
const workers=[];
let uiGateway;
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
  launch("./postgrest-bin",[],"rest-run.log",{
    PGRST_DB_URI:`postgres://authenticator:${pgrstPassword}@127.0.0.1:56442/${dbName}?sslmode=disable`,
    PGRST_DB_SCHEMAS:"public",PGRST_DB_ANON_ROLE:"anon",PGRST_JWT_SECRET:signedBy,
    PGRST_SERVER_HOST:"127.0.0.1",PGRST_SERVER_PORT:"56444",
  });
  await retry(async()=> (await fetch(restOrigin+"/",{headers:{Accept:"application/openapi+json"}})).ok);
  const marker=randomBytes(5).toString("hex"), pass="Qp3!"+randomBytes(20).toString("hex");
  const named=Object.fromEntries(await Promise.all(["teacher","learner-a","learner-b"].map(async name=>{
    const payload={email:`vic-test-${name}-${marker}@example.com`,password:pass};
    await asAuth("/signup",payload);
    const session=await asAuth("/token?grant_type=password",payload);
    assert.ok(session.access_token && session.user?.id);
    return [name,{id:session.user.id,authorization:"Bearer "+session.access_token,login:payload}];
  })));
  const {id:teacher}=named.teacher,{id:a}=named["learner-a"],{id:b}=named["learner-b"];
  const {rows:[{course,foreign_course,shared,private_activity}]}=await db.query("select gen_random_uuid() course,gen_random_uuid() foreign_course,gen_random_uuid() shared,gen_random_uuid() private_activity");
  await db.query("insert into public.courses(id,title,created_by) values($1,'Curso inventado',$3),($2,'Curso inventado de B',$4)",[course,foreign_course,teacher,b]);
  await db.query("insert into public.course_members(course_id,user_id,role,source) values ($1,$3,'teacher','manual'),($1,$4,'student','manual'),($1,$5,'student','manual'),($2,$5,'teacher','manual') on conflict (course_id,user_id) do nothing",[course,foreign_course,teacher,a,b]);
  const ids=Array.from({length:50},(_,i)=>({id:"reading-"+i,type:"material"}));
  const snapshot=JSON.stringify({sourceType:"lesson",items:ids});
  await db.query("insert into public.activities(id,course_id,title,origin,created_by,activity_kind,content_source_type,content_snapshot) values ($1,$3,'Lectura de clase','pybot',$4,'material','lesson',$5),($2,$3,'Lectura de A','pybot',$4,'material','lesson',$5)",[shared,private_activity,course,teacher,snapshot]);
  await db.query("insert into public.activity_assignees(activity_id,user_id) values($1,$2)",[private_activity,a]);
  await db.query("insert into public.activity_item_progress(activity_id,user_id,snapshot_item_id,item_type,status) select $1::uuid,$2::uuid,'reading-'||n,'material','completed' from generate_series(0,35) n union all select $1::uuid,$3::uuid,'reading-'||n,'material','completed' from generate_series(0,23) n",[shared,a,b]);
  const read=(person,mode,overrides={})=>localLearningAssistantRead({authOrigin,restOrigin,courseId:course,activityId:shared,
    authorization:named[person].authorization,mode,...overrides});
  const resultA=await read("learner-a","student");
  const resultB=await read("learner-b","student");
  assert.deepEqual(resultA,{status:200,result:{scope:"assigned-lesson",done:36,enabled:50,percent:72}});
  assert.deepEqual(resultB,{status:200,result:{scope:"assigned-lesson",done:24,enabled:50,percent:48}});
  assert.deepEqual(await read("teacher","teacher"),{status:200,result:{scope:"course-wide-assigned-lesson",learners:2,completedAll:0}});
  assert.equal((await read("learner-a","teacher")).status,403);
  assert.equal((await read("learner-b","student",{activityId:private_activity})).status,403);
  assert.equal((await read("teacher","teacher",{courseId:foreign_course})).status,403);
  assert.deepEqual(await read("teacher","teacher",{activityId:private_activity}),
    {status:200,result:{scope:"targeted-assigned-lesson",learners:1,completedAll:0}});
  assert.equal((await read("learner-a","student",{authorization:"Bearer no.valid.token"})).status,401);
  assert.equal((await read("learner-a","student",{authorization:""})).status,401);
  console.log(JSON.stringify({resultA:resultA.result,resultB:resultB.result,teacherRead:true,studentToTeacherDenied:true,
    separateCourseDenied:true,personalAssignmentDenied:true,invalidTokensDenied:true,appNoProvider:true}));
  if(process.argv.includes("--ui")){
    const { openRehearsalGateway }=await import(pathToFileURL(resolve(testRoot,"qa/learning-assistants/localGateway.mjs")));
    const { Window }=await import("happy-dom");
    const { build }=await import(pathToFileURL(resolve(testRoot,"node_modules/esbuild/lib/main.js")));
    const entry=resolve(testRoot,"qa/learning-assistants/checkAuthenticatedUi.jsx");
    const bundle=resolve(root,"learning-ui-check.mjs");
    await build({entryPoints:[entry],outfile:bundle,bundle:true,format:"esm",platform:"browser",loader:{".css":"empty"},
      define:{"process.env.NODE_ENV":"\"production\""}});
    uiGateway=await openRehearsalGateway({authOrigin,restOrigin,courseId:course,publicLessonId:shared,evaluationId:private_activity});
    const window=new Window({url:uiGateway.origin});
    Object.assign(globalThis,{window,document:window.document,FormData:window.FormData});
    const node=window.document.createElement("div");window.document.body.append(node);
    const transport=async (path,data,token)=>{
      const response=await fetch(uiGateway.origin+path,{method:"POST",signal:AbortSignal.timeout(5500),headers:{
        "Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(data)});
      const payload=await response.json();
      if(!response.ok){const error=new Error(payload.error);error.status=response.status;throw error;}
      return payload;
    };
    try{
      const {testAuthenticatedUi}=await import(pathToFileURL(bundle));
      const output=await testAuthenticatedUi({root:node,credentials:Object.fromEntries(Object.entries(named).map(([name,v])=>[name,v.login])),transport});
      console.log(JSON.stringify(output));
    }finally{await window.happyDOM.close();}
  }

} catch(e) {
  console.error(e.message);
  process.exitCode=1;
} finally{
  if(uiGateway)await uiGateway.close().catch(()=>{});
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
