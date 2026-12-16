import {createServer} from "node:http";
import {randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
const roleLabels={a:"Ana",b:"Bruno"};

export async function makeBridge({repo,course,people,reader,study}) {
 const active=new Map();
 const pageFiles={"/":"index.html","/pilot.mjs":"pilot.mjs"};
 const assignedIds=new Set();
 const localAdapter=`export function fixture(){const operations=[];
 const call=async(path,data)=>{
  const r=await fetch(path,data===undefined?{cache:"no-store"}:{
   method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
  });
  return r.json();
 };
 return {operations,load:()=>call("/api/state"),
  publish:(version,items)=>{operations.push("publish");return call("/api/publish",{version,items,request:crypto.randomUUID()});},
  assign:(version,item,students)=>{operations.push("assign");return call("/api/assign",{version,item,students,request:crypto.randomUUID()});}};
 }`;
 const server=createServer(async(req,res)=>{
  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
  const parsed=new URL(req.url,"http://127.0.0.1");
  const path=parsed.pathname;
  const send=(status,value)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(value));};
  try{
   if(pageFiles[path]){res.setHeader("Content-Type",path==="/"?"text/html;charset=utf-8":"text/javascript");
    return res.end(await readFile(join(repo,"qa/course-plan-ui",pageFiles[path])));}
   if(path==="/fixture.mjs"){
    res.setHeader("Content-Type","text/javascript");return res.end(localAdapter);}
   if(!["/api/state","/api/publish","/api/assign"].includes(path))return send(404,{code:"UNKNOWN"});
   const cookie=(req.headers.cookie||"").split(";").map(s=>s.trim()).find(s=>s.startsWith("lab_session="))?.split("=")[1];
   const role=active.get(cookie);
   if(!role)return send(path==="/api/state"?200:403,path==="/api/state"?{role:"denied"}:{code:"DENIED"});
   const client=reader(role);
   if(path==="/api/state"&&req.method==="GET"){
    if(role==="teacher"){
     const plan=await client.rpc("qa_teacher_program",{p_course:course});
     if(plan.error)return send(200,{role:"denied"});
     return send(200,{role:"teacher",course:"Historia · Curso ficticio",...plan.data,study,
       students:["a","b"].map(x=>({id:people[x].id,name:roleLabels[x]}))});
    }
    const p=await client.rpc("qa_own_course_plan",{p_course:course});
    if(p.error)return send(200,{role:"denied"});
    // Request only newly written lab activity IDs, then rely on real activities RLS to filter.
    const visible=assignedIds.size?await client.from("activities").select("id,title").eq("course_id",course).in("id",[...assignedIds]):{data:[]};
    if(visible.error)return send(500,{role:"denied"});
    return send(200,{role:"student",course:"Historia · Curso ficticio",progress:p.data,assignments:visible.data});
   }
   // This lab uses fixed UI paths and CSRF protection. Identity/course never come from the request.
   if(req.method!=="POST"||req.headers.origin!==origin||req.headers["content-type"]!=="application/json")
    return send(403,{code:"DENIED"});
   let input="";
   for await(const chunk of req){input+=chunk;if(input.length>10_000)return send(413,{code:"DENIED"});}
   const body=JSON.parse(input);
   const args=path==="/api/publish"?{p_course:course,p_expected:body.version,p_items:body.items,p_request:body.request}:
    {p_course:course,p_expected:body.version,p_item:body.item,p_students:body.students,p_request:body.request};
   const response=await client.rpc(path==="/api/publish"?"qa_publish_owned_readings_once":"qa_assign_owned_reading_once",args);
   if(response.error){const conflict=response.error.code==="PT409";return send(conflict?409:403,{code:conflict?"CONFLICT":"DENIED"});}
   if(path==="/api/assign"){assignedIds.add(response.data);return send(200,{ok:true});}
   return send(200,{version:response.data});
  }catch{send(500,{code:"DENIED"});}
 });
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const origin="http://127.0.0.1:"+server.address().port;
 return {origin, createSession(role){
  if(!Object.hasOwn(people,role))throw new Error("role missing");
  const opaque=randomBytes(24).toString("hex");active.set(opaque,role);
  return {name:"lab_session",value:opaque,url:origin,path:"/",httpOnly:true,sameSite:"Strict"};
 },async close(){active.clear();await new Promise(r=>server.close(r));}};
}
