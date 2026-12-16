import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { readFileSync, readdirSync, createWriteStream } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { randomBytes, randomUUID } from "node:crypto";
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
const pg={host:"127.0.0.1",port:57252,database:"postgres",user:"postgres",password};
const dbName="rehearsal_"+randomBytes(6).toString("hex");
const pgUri=`postgres://postgres:${password}@127.0.0.1:57252/${dbName}?sslmode=disable&options=-c%20search_path%3Dauth%2Cpublic`;
const authOrigin="http://127.0.0.1:57253", restOrigin="http://127.0.0.1:57254";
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
  launch(pgRoot+"/bin/postgres",["-D","pgdata","-p","57252","-h","127.0.0.1","-c","unix_socket_directories=","-c","shared_buffers=32MB","-c","max_connections=25"],"pg-run.log",{LD_LIBRARY_PATH:pgRoot+"/lib"});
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
    GOTRUE_API_HOST:"127.0.0.1",PORT:"57253",GOTRUE_SITE_URL:authOrigin,GOTRUE_MAILER_AUTOCONFIRM:"true",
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
  const onceMode=process.argv.includes("--once");
  const archiveMode=onceMode||process.argv.includes("--archive");
  if(archiveMode){
    await db.query("select set_config('pyclass_lab.enable_rubric_publication','yes',false)");
    await db.query(readFileSync(testRoot+"/qa/rubric-history/publication-lab.sql","utf8"));
    if(onceMode)await db.query(readFileSync(testRoot+"/qa/rubric-history/idempotent-publication-lab.sql","utf8"));
  }
  launch("./postgrest-bin",[],"rest-run.log",{
    PGRST_DB_URI:`postgres://authenticator:${pgrstPassword}@127.0.0.1:57252/${dbName}?sslmode=disable`,
    PGRST_DB_SCHEMAS:archiveMode?"public,pyclass_rubric_publication_lab":"public",PGRST_DB_ANON_ROLE:"anon",PGRST_JWT_SECRET:signedBy,
    PGRST_SERVER_HOST:"127.0.0.1",PGRST_SERVER_PORT:"57254",
  });
  await retry(async()=> (await fetch(restOrigin+"/",{headers:{Accept:"application/openapi+json"}})).ok);
  const marker=randomBytes(5).toString("hex"), password="Qp3!"+randomBytes(20).toString("hex");
  const people = {};
  for (const role of ["student","classmate","teacher","other"]) {
    const input={email:`rubric-fixture-${role}-${marker}@example.com`,password};
    await asAuth("/signup",input);
    const result=await asAuth("/token?grant_type=password",input);
    assert.ok(result?.user?.id && result?.access_token);
    people[role]={id:result.user.id,token:result.access_token};
  }
  const {rows:[{course,other_course,points,qual}]}=await db.query(
    "select gen_random_uuid() course,gen_random_uuid() other_course,gen_random_uuid() points,gen_random_uuid() qual");
  await db.query("insert into public.courses(id,title,created_by) values ($1,'Synthetic class',$3),($2,'Other synthetic class',$4)",[course,other_course,people.teacher.id,people.other.id]);
  await db.query("insert into public.course_members(course_id,user_id,role,source) values ($1,$3,'teacher','manual'),($1,$4,'student','manual'),($1,$5,'student','manual'),($2,$6,'teacher','manual') on conflict do nothing",
    [course,other_course,people.teacher.id,people.student.id,people.classmate.id,people.other.id]);
  await db.query("insert into public.activities(id,course_id,title,origin,created_by,activity_kind,max_points) values ($1,$2,'Points fixture','pybot',$3,'task',10),($4,$2,'Qualitative fixture','pybot',$3,'task',null)",
    [points,course,people.teacher.id,qual]);

  async function endpoint(role,path,body){
    const headers={Authorization:"Bearer "+people[role].token,"Content-Type":"application/json"};
    const response=await fetch(restOrigin+path,{method:body?"POST":"GET",headers,...(body?{body:JSON.stringify(body)}:{})});
    assert.ok(response.ok,`Unexpected status ${response.status} ${path.split("?")[0]}`);
    return response.json();
  }
  const rpc=(role,name,body)=>endpoint(role,"/rpc/"+name,body);
  const scoreQuery=(id)=>`/activity_submission_rubric_scores?select=submission_id,criterion_id,points,comment,level_name,level_descriptor&submission_id=eq.${id}`;
  const draftsQuery=(id)=>`/activity_submission_rubric_drafts?select=submission_id,criterion_id,comment&submission_id=eq.${id}`;
  const criteria=(numeric)=>[{name:numeric?"Precisión original":"Colaboración original",description:"Descripción ficticia",levels:numeric
    ? [{name:"Logrado",descriptor:"Evidencia demostrada",points:10},{name:"Parcial",descriptor:"Falta un ejemplo",points:8}]
    : [{name:"Consolidado",descriptor:"Coordinó el trabajo"},{name:"En desarrollo",descriptor:"Acompañar el intercambio"}]}];
  async function createFixture(activityId,numeric) {
    const config={p_activity_id:activityId,p_scoring_mode:numeric?"points":"qualitative",p_criteria:criteria(numeric)};
    assert.equal((await rpc("teacher","upsert_activity_rubric",config)).ok,true);
    const {rows:[choice]}=await db.query(
      "select c.id criterion_id,l.id level_id from public.activity_rubrics r join public.activity_rubric_criteria c on c.rubric_id=r.id join public.activity_rubric_levels l on l.criterion_id=c.id where r.activity_id=$1 and l.name=$2",[activityId,numeric?"Parcial":"Consolidado"]);
    assert.ok(choice?.level_id);
    const submission=await rpc("student","submit_activity",{p_activity_id:activityId,p_code:"Synthetic work"});
    assert.equal(submission.ok,true);
    return {config,choice,submission};
  }
  const legacyIds=[];
  for(const [activityId,numeric] of [[points,true],[qual,false]]) {
    const {config,choice,submission}=await createFixture(activityId,numeric);
    const id=submission.id;
    legacyIds.push(id);
    const score={...choice,comment:"Public feedback from exact version"};
    const draft=await rpc("teacher","save_activity_rubric_draft",{p_submission_id:id,p_rubric_scores:[{...choice,comment:"Draft: teacher only"}]});
    assert.equal(draft.ok,true);
    assert.equal((await endpoint("teacher",draftsQuery(id))).length,1);
    assert.deepEqual(await endpoint("student",draftsQuery(id)),[]);
    assert.deepEqual(await endpoint("student",scoreQuery(id)),[]);
    assert.equal((await db.query("select status from public.activity_submissions where id=$1",[id])).rows[0].status,"submitted");

    const graded=await rpc("teacher","grade_activity_submission",{p_submission_id:id,p_grade:numeric?8:null,p_feedback:"Synthetic general feedback",p_rubric_scores:[score]});
    assert.equal(graded.ok,true);
    assert.equal(graded.grade,numeric?8:null);
    assert.deepEqual(await endpoint("teacher",draftsQuery(id)),[]);
    const scores=await endpoint("student",scoreQuery(id));
    assert.equal(scores.length,1);
    assert.equal(scores[0].points,numeric?8:null);
    assert.equal(scores[0].level_name,numeric?"Parcial":"Consolidado");
    assert.equal(scores[0].level_descriptor,numeric?"Falta un ejemplo":"Coordinó el trabajo");
    assert.equal(scores[0].comment,score.comment);
    assert.deepEqual(await endpoint("classmate",scoreQuery(id)),[]);
    assert.deepEqual(await endpoint("other",scoreQuery(id)),[]);

    // Legal authoring RPC refuses replacing a rubric with recorded results.
    assert.equal((await rpc("teacher","upsert_activity_rubric",config)).error,"rubric_has_evaluations");
    assert.equal((await rpc("teacher","close_activity_submission",{p_submission_id:id})).ok,true);
    assert.deepEqual(await endpoint("student",scoreQuery(id)),scores);
    assert.equal((await rpc("teacher","reopen_activity_submission",{p_activity_id:activityId,p_user_id:people.student.id,p_note:"Synthetic rework"})).ok,true);
    const retry=await rpc("student","submit_activity",{p_activity_id:activityId,p_code:"Synthetic rework"});
    assert.equal(retry.ok,true);
    assert.equal(retry.version,submission.version+1);
    assert.notEqual(retry.id,id);
    assert.deepEqual(await endpoint("student",scoreQuery(retry.id)),[]);
    assert.deepEqual(await endpoint("teacher",scoreQuery(id)),scores);
    assert.deepEqual(await endpoint("student",scoreQuery(id)),[]);
    const original=(await db.query("select version,status,graded_at from public.activity_submissions where id=$1",[id])).rows[0];
    assert.equal(original.status,"returned");
    assert.equal(original.version,submission.version);
    assert.ok(original.graded_at);

    // Evidence audit, not a simulated attack: a criterion's original text is not
    // in the published fact table. The course editor's current rubric is not its archive.
    const {rows:[{columns}]}=await db.query(
      "select array_agg(column_name::text) columns from information_schema.columns where table_schema='public' and table_name='activity_submission_rubric_scores'");
    assert.ok(columns.includes("level_name")&&columns.includes("level_descriptor"));
    assert.ok(!columns.includes("criterion_name")&&!columns.includes("criterion_description"));
  }
  if(archiveMode){
    const rpcLab=async(role,name,body)=>{
      const res=await fetch(restOrigin+"/rpc/"+name,{
        method:"POST",headers:{Authorization:"Bearer "+people[role].token,"Content-Type":"application/json","Content-Profile":"pyclass_rubric_publication_lab"},
        body:JSON.stringify(body),
      });
      assert.equal(res.status,200);
      return res.json();
    };
    const read=(role,id)=>rpcLab(role,"read_publications",{p_submission_id:id});
    assert.deepEqual((await read("student",legacyIds[0])).events,[]);
    const {rows:[{id:act}]}=await db.query(
      "insert into public.activities(course_id,title,origin,created_by,activity_kind,max_points) values($1,'Future publication fixture','pybot',$2,'task',10) returning id",
      [course,people.teacher.id]);
    const {choice,submission}=await createFixture(act,true);
    const id=submission.id;
    const endpointName=onceMode?"publish_snapshot_once":"publish_with_snapshot";
    const request=(scores,key=randomUUID(),feedback="Synthetic summary",attempt=id,grade=8)=>({
      p_submission_id:attempt,p_grade:grade,p_feedback:feedback,p_scores:scores,
      ...(onceMode?{p_request_id:key}:{}),
    });
    const publish=(role,scores,key)=>rpcLab(role,endpointName,request(scores,key));
    const key=randomUUID();
    const detail=[{...choice,comment:"First publication"}];
    const draft=await rpc("teacher","save_activity_rubric_draft",{p_submission_id:id,p_rubric_scores:detail});
    assert.equal(draft.ok,true);
    assert.deepEqual((await read("student",id)).events,[]);
    assert.equal((await publish("classmate",detail)).ok,false);
    const attempts=await Promise.all([publish("teacher",detail,key),...(onceMode?[publish("teacher",detail,key)]:[])]);
    const first=attempts[0];
    assert.equal(first.ok,true);
    if(onceMode){
      assert.deepEqual(attempts[1],first);
      assert.equal((await read("teacher",id)).events.length,1);
      assert.deepEqual(await publish("teacher",[{...choice,comment:"Different payload"}],key),{ok:false,error:"request_conflict"});
      assert.deepEqual(await publish("classmate",detail,key),{ok:false,error:"forbidden"});
      assert.deepEqual(await publish("other",detail,key),{ok:false,error:"forbidden"});
      const legacyEndpoint=await fetch(restOrigin+"/rpc/publish_with_snapshot",{
        method:"POST",headers:{Authorization:"Bearer "+people.teacher.token,"Content-Type":"application/json","Content-Profile":"pyclass_rubric_publication_lab"},
        body:JSON.stringify({p_submission_id:id,p_grade:8,p_feedback:"Bypass must not save",p_scores:detail}),
      });
      assert.ok([401,403].includes(legacyEndpoint.status),legacyEndpoint.status);
      const receipt=await fetch(restOrigin+"/receipts?select=*",{
        headers:{Authorization:"Bearer "+people.student.token,"Accept-Profile":"pyclass_rubric_publication_lab"},
      });
      assert.ok([401,403].includes(receipt.status),receipt.status);
    }
    assert.equal(first.grade,8);
    const saved=(await read("student",id)).events[0];
    assert.equal(saved.version,submission.version);
    assert.equal(saved.definition.criteria[0].name,"Precisión original");
    assert.equal(saved.results[0].levelName,"Parcial");
    assert.equal(saved.results[0].points,8);
    assert.equal((await read("classmate",id)).ok,false);
    assert.equal((await read("other",id)).ok,false);
    const direct=await fetch(restOrigin+"/publication?select=*",{
      headers:{Authorization:"Bearer "+people.student.token,"Accept-Profile":"pyclass_rubric_publication_lab"},
    });
    assert.ok([401,403].includes(direct.status),direct.status);

    // Validation errors in a publish cannot remove a prior published score or create an event.
    assert.equal((await publish("teacher",[])).ok,false);
    assert.equal((await read("teacher",id)).events.length,1);
    assert.equal((await db.query("select grade from public.activity_submissions where id=$1",[id])).rows[0].grade,"8");
    assert.equal((await endpoint("teacher",scoreQuery(id))).length,1);

    assert.equal((await publish("teacher",[{...choice,comment:"Second publication"}])).ok,true);
    const second=(await read("teacher",id)).events;
    assert.equal(second.length,2);
    assert.equal(second[0].signature,saved.signature);
    assert.equal(second[1].results[0].comment,"First publication");

    // Fault injection in the disposable archive: an insertion error must roll back
    // the paired official grade rather than acknowledge a publication it could not save.
    await db.query("alter table pyclass_rubric_publication_lab.publication add constraint fixture_archive_fail check (false) not valid");
    const failedKey=randomUUID();
    const failed=await fetch(restOrigin+"/rpc/"+endpointName,{
      method:"POST",headers:{Authorization:"Bearer "+people.teacher.token,"Content-Type":"application/json","Content-Profile":"pyclass_rubric_publication_lab"},
      body:JSON.stringify(request([{...choice,comment:"Must not appear"}],failedKey,"Must not save")),
    });
    assert.ok(failed.status>=400);
    assert.deepEqual((await read("teacher",id)).events,second);
    assert.equal((await endpoint("teacher",scoreQuery(id)))[0].comment,"Second publication");
    assert.equal((await db.query("select feedback from public.activity_submissions where id=$1",[id])).rows[0].feedback,"Synthetic summary");
    await db.query("alter table pyclass_rubric_publication_lab.publication drop constraint fixture_archive_fail");
    if(onceMode){
      const receipts=async(k)=>Number((await db.query("select count(*) n from pyclass_rubric_publication_lab.receipts where request_id=$1",[k])).rows[0].n);
      assert.equal(await receipts(failedKey),0);
      const oldStatus=async()=> (await db.query("select graded_at::text,grade,feedback from public.activity_submissions where id=$1",[id])).rows[0];
      const before=await oldStatus();
      assert.deepEqual(await publish("teacher",detail,key),first);
      assert.deepEqual(await oldStatus(),before);
      assert.equal((await endpoint("teacher",scoreQuery(id)))[0].comment,"Second publication");
      await db.query("alter table pyclass_rubric_publication_lab.receipts add constraint fixture_receipt_fail check (false) not valid");
      const err=await fetch(restOrigin+"/rpc/"+endpointName,{
        method:"POST",headers:{Authorization:"Bearer "+people.teacher.token,"Content-Type":"application/json","Content-Profile":"pyclass_rubric_publication_lab"},
        body:JSON.stringify(request([{...choice,comment:"Receipt fail"}],failedKey,"Receipt fail")),
      });
      assert.ok(err.status>=400);
      assert.deepEqual(await oldStatus(),before);
      assert.deepEqual((await read("teacher",id)).events,second);
      assert.equal(await receipts(failedKey),0);
      await db.query("alter table pyclass_rubric_publication_lab.receipts drop constraint fixture_receipt_fail");
    }

    // Synthetic admin correction to current display name is deliberately performed
    // after publication; the previously frozen facts must not follow this live label.
    await db.query("update public.activity_rubric_criteria set name='Etiqueta nueva de prueba' where id=$1",[choice.criterion_id]);
    assert.equal((await publish("teacher",[{...choice,comment:"Third publication"}])).ok,true);
    const third=(await read("teacher",id)).events;
    assert.equal(third.length,3);
    assert.notEqual(third[0].signature,saved.signature);
    assert.equal(third[0].definition.criteria[0].name,"Etiqueta nueva de prueba");
    assert.equal(third[2].definition.criteria[0].name,"Precisión original");

    assert.equal((await rpc("teacher","reopen_activity_submission",{p_activity_id:act,p_user_id:people.student.id,p_note:"Synthetic rework"})).ok,true);
    const again=await rpc("student","submit_activity",{p_activity_id:act,p_code:"New synthetic version"});
    assert.equal(again.ok,true);
    assert.equal(again.version,submission.version+1);
    assert.equal((await read("student",id)).events.length,3);
    assert.deepEqual((await read("student",again.id)).events,[]);
    const {rows:[{id:qualAct}]}=await db.query(
      "insert into public.activities(course_id,title,origin,created_by,activity_kind,max_points) values($1,'Qualitative publication fixture','pybot',$2,'task',null) returning id",
      [course,people.teacher.id]);
    const q=await createFixture(qualAct,false);
    const qualRequest=request([{...q.choice,comment:"Level without points"}],key,"Synthetic qualitative summary",q.submission.id,null);
    const qualitative=await rpcLab("teacher",endpointName,qualRequest);
    if(onceMode){
      assert.deepEqual(await rpcLab("teacher",endpointName,qualRequest),qualitative);
      assert.notEqual(qualitative.eventId,first.eventId);
    }
    assert.equal(qualitative.ok,true);
    assert.equal(qualitative.grade,null);
    const qualEvent=(await read("student",q.submission.id)).events[0];
    assert.equal(qualEvent.definition.mode,"qualitative");
    assert.equal(qualEvent.results[0].levelName,"Consolidado");
    assert.equal(qualEvent.results[0].points,null);
    if(process.argv.includes("--view")){
      if(!onceMode)throw new Error("--view requires --once");
      const {checkRubricArchiveView}=await import(pathToFileURL(resolve(testRoot,"qa/rubric-view/browser-lab.mjs")));
      await checkRubricArchiveView({repo:testRoot,read,refs:{reopened:id,qualitative:q.submission.id,legacy:legacyIds[0]}});
    }
    if(onceMode){
      await db.query("update public.course_members set role='student' where course_id=$1 and user_id=$2",[course,people.teacher.id]);
      assert.deepEqual(await publish("teacher",detail,key),{ok:false,error:"forbidden"});
      assert.equal((await read("teacher",id)).ok,false);
      console.log(JSON.stringify({concurrentReplay:true,keyConflict:true,receiptFailureRollsBack:true,
        archivedEarlierGradeNotOverwritten:true,replayReauthorizes:true,noRawReceipts:true}));
    }
    console.log(JSON.stringify({archiveFutureOnly:true,draftsExcluded:true,rollbackPreservedOfficialResult:true,archiveFailureRollsBack:true,qualitativeArchiveNoFakeZero:true,
      historicalTextFrozen:true,appendOnlyRegrades:true,sameDefinitionMatches:true,changedDefinitionDiffers:true,
      ownArchivedResultSurvivesReopen:true,otherLearnersAndCoursesDenied:true,noDirectTableAccess:true}));
  }
  console.log(JSON.stringify({realAuth:true,numericGrade:8,qualitativeGrade:null,draftsTeacherOnly:true,
    closedHistoryVisibleToOwner:true,otherLearnersAndCoursesExcluded:true,reopenCreatesNewVersion:true,
    staffRetainsScoreOnOriginalVersion:true,reopenedOriginalHiddenFromStudentByCurrentPolicy:true,rubricAuthoringGuard:true,historicalCriterionTextNotStored:true}));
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
