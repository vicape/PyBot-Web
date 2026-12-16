import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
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
const testRoot=resolve(process.argv[2]);
const {makeBridge}=await import(pathToFileURL(resolve(testRoot,"qa/plan-integrity/bridge.mjs")));
const root=process.cwd(), pgRoot=root+"/node_modules/@embedded-postgres/linux-x64/native";
const password=readFileSync("pg-pass","utf8").trim();
const signedBy=randomBytes(32).toString("hex");
const pg={host:"127.0.0.1",port:56952,database:"postgres",user:"postgres",password};
const dbName="rehearsal_"+randomBytes(6).toString("hex");
const pgUri=`postgres://postgres:${password}@127.0.0.1:56952/${dbName}?sslmode=disable&options=-c%20search_path%3Dauth%2Cpublic`;
const authOrigin="http://127.0.0.1:56953", restOrigin="http://127.0.0.1:56954";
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
  launch(pgRoot+"/bin/postgres",["-D","pgdata","-p","56952","-h","127.0.0.1","-c","unix_socket_directories=","-c","shared_buffers=32MB","-c","max_connections=25"],"pg-run.log",{LD_LIBRARY_PATH:pgRoot+"/lib"});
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
    GOTRUE_API_HOST:"127.0.0.1",PORT:"56953",GOTRUE_SITE_URL:authOrigin,GOTRUE_MAILER_AUTOCONFIRM:"true",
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
  await db.query(readFileSync(testRoot+"/qa/course-plan-e2e/teacher-view.sql","utf8"));
  await db.query(readFileSync(testRoot+"/qa/plan-integrity/integrity.sql","utf8"));
  await db.query(readFileSync(testRoot+"/qa/rich-reading/rich.sql","utf8"));
  launch("./postgrest-bin",[],"rest-run.log",{
    PGRST_DB_URI:`postgres://authenticator:${pgrstPassword}@127.0.0.1:56952/${dbName}?sslmode=disable`,
    PGRST_DB_SCHEMAS:"public",PGRST_DB_ANON_ROLE:"anon",PGRST_JWT_SECRET:signedBy,
    PGRST_SERVER_HOST:"127.0.0.1",PGRST_SERVER_PORT:"56954",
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
  const ids=(await db.query("select gen_random_uuid() id from generate_series(1,5)")).rows.map(o=>o.id);
  const [content,unit,lesson,item,link]=ids;
  await db.query("insert into public.learning_contents(id,owner_id,title) values($1,$2,'Reading collection')",[content,people.teacher.id]);
  await db.query("insert into public.content_units(id,content_id,title) values($1,$2,'Unit')",[unit,content]);
  await db.query("insert into public.content_lessons(id,unit_id,title) values($1,$2,'Lesson')",[lesson,unit]);
  await db.query(`insert into public.content_items(id,lesson_id,type,title,content,config)
    values($1,$3,'material','Reading',jsonb_build_object('body','From source version one'),jsonb_build_object('required',true)),
    ($2,$3,'material','Lectura futura de prueba',jsonb_build_object('body','Lectura que no será asignada'),'{}')`,[item,link,lesson]);
  const browserRequire=createRequire(resolve(testRoot,"package.json"));
  const puppeteer=browserRequire(process.env.QA_PUPPETEER);
  const bridge=await makeBridge({repo:testRoot,course,people,reader:live,
    study:[{id:item,title:"Reading"},{id:link,title:"Lectura futura de prueba"}]});
  let browser;
  try{
    browser=await puppeteer.launch({executablePath:process.env.QA_CHROMIUM,headless:true,
      args:["--no-sandbox","--no-zygote","--single-process","--disable-gpu","--disable-dev-shm-usage"]});
    const open=async(role,width)=>{
      const c=browser.defaultBrowserContext();
      if(role)await c.setCookie(bridge.createSession(role));
      const p=await c.newPage();await p.setViewport({width,height:900});
      await p.goto(bridge.origin);
      await p.waitForFunction(()=>!document.body.innerText.includes("Cargando…"));
      return p;
    };
    const body=(page)=>page.$eval("body",n=>n.innerText);
    const has=async(page,s)=>page.waitForFunction(s=>document.body.innerText.includes(s),{},s);
    const press=async(page,text)=>{
      await page.waitForFunction(t=>[...document.querySelectorAll("button")].some(b=>b.textContent===t&&!b.disabled),{},text);
      const h=await page.evaluateHandle(t=>[...document.querySelectorAll("button")].find(b=>b.textContent===t),text);
      await h.asElement().click();
    };
    const box=(page,id)=>page.click('input[value="'+id+'"]');
    const noSession=await open(null,390);
    await has(noSession,"No tenés acceso");
    await noSession.close();
    const stranger=await open("other",1440);
    await has(stranger,"No tenés acceso");
    await stranger.close();
    const aBefore=await open("a",390);
    await has(aBefore,"El avance del programa todavía no está disponible.");
    await aBefore.close();
    const bBefore=await open("b",1440);
    await has(bBefore,"El avance del programa todavía no está disponible.");
    await bBefore.close();
    const tMobile=await open("teacher",390);
    const tDesktopStale=await open("teacher",1440);
    await box(tMobile,item);
    await box(tMobile,link);
    await press(tMobile,"Revisar programa");
    assert.equal((await db.query("select count(*)::int c from plan_lab.versions")).rows[0].c,0);
    await press(tMobile,"Confirmar publicación");
    await has(tMobile,"Versión 1 publicada");
    assert.equal((await db.query("select count(*)::int c from plan_lab.items where course_id=$1",[course])).rows[0].c,2);
    await box(tDesktopStale,link);
    await press(tDesktopStale,"Revisar programa");
    await press(tDesktopStale,"Confirmar publicación");
    await has(tDesktopStale,"El programa cambió.");
    assert.equal((await db.query("select count(*)::int c from plan_lab.versions")).rows[0].c,1);
    await press(tDesktopStale,"Actualizar versión");
    await has(tDesktopStale,"Versión publicada 1");
    assert.equal(await tDesktopStale.$eval('input[value="'+link+'"]',n=>n.checked),true);
    await tMobile.select("#reading",item);
    await box(tMobile,people.a.id);
    await press(tMobile,"Revisar asignación");
    assert.equal((await db.query("select count(*)::int c from plan_lab.frozen")).rows[0].c,0);
    await has(tMobile,"Reading → Ana");
    await press(tMobile,"Confirmar asignación");
    await has(tMobile,"Lectura asignada");
    const {rows:[binding]}=await db.query("select activity_id from plan_lab.frozen where course_id=$1 and item_id=$2",[course,item]);
    assert.ok(binding);
    assert.deepEqual((await db.query("select user_id from public.activity_assignees where activity_id=$1",[binding.activity_id])).rows,[{user_id:people.a.id}]);
    for(const page of [tMobile,tDesktopStale]){
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.close();
    }
    await db.query(`insert into public.activity_item_progress(activity_id,user_id,snapshot_item_id,source_item_id,item_type,status,completed_at)
      values($1,$2,$3::text,$3::uuid,'material','completed',now())`,[binding.activity_id,people.a.id,item]);
    const a=await open("a",390);
    await has(a,"Lecturas asignadas: 1 de 1");
    await has(a,"Programa completo: 1 de 2");
    assert.match(await body(a),/Reading/);
    assert.doesNotMatch(await body(a),/Lectura futura de prueba|Confirmar publicación|Confirmar asignación/);
    const rawA=await a.evaluate(async()=>await(await fetch("/api/state")).text());
    assert.doesNotMatch(rawA,/Lectura futura de prueba|Bruno|eyJ|@example/i);
    assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await a.close();
    const b=await open("b",1440);
    await has(b,"Todavía no tenés lecturas asignadas.");
    await has(b,"Programa completo: 0 de 2");
    assert.doesNotMatch(await body(b),/Reading|Lectura futura de prueba|Ana|Confirmar publicación/);
    const rawB=await b.evaluate(async()=>await(await fetch("/api/state")).text());
    assert.doesNotMatch(rawB,/Reading|Lectura futura de prueba|Ana|eyJ|@example/i);
    const unauthorizedReading=await live("b").from("activities").select("id").eq("id",binding.activity_id);
    assert.deepEqual(unauthorizedReading.data,[]);
    assert.equal(await b.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await b.close();
    const t=live("teacher");
    const fresh=()=>randomBytes(16).toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,"$1-$2-$3-$4-$5");
    const yes=async(q)=>{const r=await q;if(r.error)throw new Error(r.error.code+" "+r.error.message);return r.data;};
    const pub=(key,items,version=1)=>t.rpc("qa_publish_owned_readings_once",{p_course:course,p_expected:version,p_items:items,p_request:key});
    const key=fresh();
    const attempts=await Promise.all([pub(key,[item,link]),pub(key,[link,item])]);
    for(const r of attempts){assert.equal(r.error,null);assert.equal(r.data,2);}
    assert.equal((await pub(key,[item])).error?.code,"PT409");
    const pubOld=await t.rpc("qa_publish_owned_readings",{p_course:course,p_expected:2,p_items:[item]});
    assert.equal(pubOld.error?.code,"42501");
    const ass=(client,key,students,where=course)=>client.rpc("qa_assign_owned_reading_once",
      {p_course:where,p_expected:2,p_item:link,p_students:students,p_request:key});
    // The same key is independent by operation, but not accepted for a different audience.
    const assignAttempts=await Promise.all([ass(t,key,[people.a.id]),ass(t,key,[people.a.id,people.a.id])]);
    assert.equal(assignAttempts[0].error,null);
    assert.equal(assignAttempts[1].error,null);
    const assigned=assignAttempts[0].data;
    assert.equal(assignAttempts[1].data,assigned);
    assert.equal((await ass(t,key,[people.b.id])).error?.code,"PT409");
    assert.equal((await ass(live("b"),key,[people.a.id])).error?.code,"42501");
    assert.equal((await ass(t,key,[people.a.id],other_course)).error?.code,"42501");
    assert.equal((await db.query("select count(*)::int c from plan_lab.frozen where course_id=$1 and item_id=$2",[course,link])).rows[0].c,1);
    assert.equal((await t.from("activities").update({content_snapshot:{tampered:true}}).eq("id",assigned)).error?.code,"PT409");
    assert.equal((await t.from("activities").update({content_source_id:lesson}).eq("id",assigned)).error,null); // no change
    assert.equal((await t.from("activities").update({title:"Display title only"}).eq("id",assigned)).error,null);
    const preserved=await yes(t.from("activities").select("title,content_snapshot").eq("id",assigned).single());
    assert.equal(preserved.title,"Display title only");
    assert.equal(preserved.content_snapshot.items[0].title,"Lectura futura de prueba");
    const unbound=await yes(t.from("activities").update({content_snapshot:{legacy:true}}).eq("id",shared).select("content_snapshot").single());
    assert.deepEqual(unbound.content_snapshot,{legacy:true});
    // A failed attempt must not consume the key.
    const failed=fresh();
    assert.equal((await ass(t,failed,[people.other.id])).error?.code,"42501");
    assert.equal((await db.query("select count(*)::int c from plan_lab.operations where request_id=$1",[failed])).rows[0].c,0);
    assert.ok(await yes(ass(t,failed,[people.a.id])));
    // Operational fallback stops writes while retaining authorized reads and the immutable guard.
    await db.query("update plan_lab.release_control set writers_enabled=false where name='course_readings'");
    assert.equal((await pub(fresh(),[item],2)).error?.code,"PT503");
    assert.equal((await ass(t,key,[people.a.id])).error?.code,"PT503");
    const ownStill=await yes(live("a").rpc("qa_own_course_plan",{p_course:course}));
    assert.deepEqual([ownStill.version,ownStill.assigned,ownStill.completed],[2,2,1]);
    assert.equal((await t.from("activities").update({content_snapshot:{tampered:true}}).eq("id",assigned)).error?.code,"PT409");
    await db.query("update plan_lab.release_control set writers_enabled=true where name='course_readings'");
    assert.equal(await yes(ass(t,key,[people.a.id])),assigned);
    const {projectAssignedReadingDocument}=await import(pathToFileURL(resolve(testRoot,"src/platform/assignedReadingDocument.js")));
    const run=(text,styles={})=>({type:"text",text,styles});
    const doc=[
      {id:"save-1",type:"heading",props:{level:2,textAlignment:"left",textColor:"default",backgroundColor:"default"},content:[run("La ciudad industrial",{bold:true})],children:[]},
      {id:"save-2",type:"paragraph",props:{},content:[run("Una fuente cuenta una parte.",{italic:true})],children:[]},
      {id:"save-3",type:"bulletListItem",props:{},content:[run("Contrastá dos fuentes.")],children:[
        {id:"explain",type:"quote",props:{},content:[run("La comparación abre preguntas.")],children:[]}
      ]},
      {id:"tail",type:"paragraph",props:{},content:[],children:[]},
    ];
    const editRich=async(doc,n=2)=>yes(t.from("content_items").update({content:{document_json:doc,document_version:n}}).eq("id",link).select("id").single());
    // Existing write routes remain authorized to save the teacher's own working document.
    await editRich(doc);
    assert.equal((await ass(t,fresh(),[people.a.id])).error?.code,"PT409");
    const richPlan=await yes(pub(fresh(),[link],2));assert.equal(richPlan,3);
    const set=async(key=fresh())=>yes(t.rpc("qa_assign_owned_reading_once",{p_course:course,p_expected:3,p_item:link,p_students:[people.a.id],p_request:key}));
    const richFirst=await set();
    const readDoc=async(id)=> (await yes(live("a").from("activities").select("content_snapshot").eq("id",id).single())).content_snapshot.items[0];
    const firstDoc=await readDoc(richFirst);
    assert.deepEqual(projectAssignedReadingDocument(firstDoc),projectAssignedReadingDocument({type:"material",content:{document_json:doc}}));
    assert.equal(projectAssignedReadingDocument(firstDoc).omitted,false);
    assert.doesNotMatch(JSON.stringify(firstDoc),/save-1|document_version|bgcolor/);
    const cos=structuredClone(doc);
    cos[0].id="cosmetic-456";
    cos[0].props={level:2};
    cos[1].content[0].styles.bold=false;
    cos.pop();
    await editRich(cos,24);
    await yes(t.from("content_items").update({position:10}).eq("id",link).select("id").single());
    const richSecond=await set();
    const revPair=(await db.query("select revision from plan_lab.frozen where activity_id=ANY($1::uuid[]) order by revision",[[richFirst,richSecond]])).rows;
    assert.equal(revPair.length,2);assert.equal(revPair[0].revision,revPair[1].revision);
    assert.equal((await yes(live("a").rpc("qa_own_course_plan",{p_course:course}))).assigned,1);
    assert.deepEqual((await live("b").from("activities").select("id").eq("id",richSecond)).data,[]);
    const changed=structuredClone(doc);changed[0].props.level=3;
    await editRich(changed);
    assert.equal((await t.rpc("qa_assign_owned_reading_once",{p_course:course,p_expected:3,p_item:link,p_students:[people.a.id],p_request:fresh()})).error?.code,"PT409");
    for(const unsupported of [
      [{type:"file",props:{url:"https://example.test/file"},children:[]}],
      [{type:"paragraph",content:[run("Visible"),{type:"link",href:"https://example.test",content:[run("url")]}],children:[]}],
      [{type:"paragraph",content:[run("Visible"),run("Other",{strike:true})],children:[]}],
      [...doc,{type:"pybotTask",props:{solution:"not a reading"},children:[]}],
    ]) {
      await editRich(unsupported);
      assert.equal((await pub(fresh(),[link],3)).error?.code,"22023");
    }
    assert.equal((await yes(t.rpc("qa_teacher_program",{p_course:course}))).version,3);
    assert.equal((await readDoc(richFirst)).content.document_json[0].props.level,2);
    await yes(t.from("content_items").update({type:"example",content:{document_json:doc,document_version:25}}).eq("id",link).select("id").single());
    assert.equal(await yes(pub(fresh(),[link],3)),4);
    const example=await yes(t.rpc("qa_assign_owned_reading_once",{p_course:course,p_expected:4,p_item:link,p_students:[people.a.id],p_request:fresh()}));
    assert.equal((await readDoc(example)).type,"example");
    assert.equal(projectAssignedReadingDocument(await readDoc(example)).omitted,false);

    await db.query("update public.course_members set role='student' where course_id=$1 and user_id=$2",[course,people.teacher.id]);
    assert.equal((await ass(t,key,[people.a.id])).error?.code,"42501");
    console.log(JSON.stringify({richRevisionParity:true,unsafeRichFormatsRejected:true,idempotentWrites:true,boundSnapshotProtected:true,olderAssignmentsUnaffected:true,rollbackStopsWrites:true,browserThroughRealLocalAuth:true,mobile:390,desktop:1440,explicitPublication:true,staleConflict:true,
      explicitAssignment:true,oneActualRecipient:true,ownCompletionOnly:true,missingNotZero:true,otherCourseDenied:true,noFutureTitlesInResponse:true}));
  }finally{await browser?.close();await bridge.close();}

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
