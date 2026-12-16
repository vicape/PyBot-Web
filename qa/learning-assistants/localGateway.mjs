import { createServer } from "node:http";
import { localLearningAssistantRead } from "../../server/learningAssistantsAuthenticatedTest.js";
import { runLearningPilot } from "../../server/learningAssistantsPilot.js";

const local = /^http:\/\/127\.0\.0\.1:[1-9][0-9]{1,4}$/;
const fakeEmail = /^vic-test-(teacher|learner-a|learner-b)-[0-9a-f]{10}@example\.com$/;

export async function openRehearsalGateway({authOrigin,restOrigin,courseId,publicLessonId,evaluationId}){
  if(process.env.VERCEL || process.env.NODE_ENV==="production" || !local.test(authOrigin) || !local.test(restOrigin))
    throw new Error("Only an offline loopback rehearsal is supported");
  const gateway = createServer(async (req,res)=>{
    res.setHeader("Content-Type","application/json; charset=utf-8");
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    const send=(status,body)=>{res.writeHead(status);res.end(JSON.stringify(body));};
    const paths=["/session","/progress","/hint"];
    if(req.method!=="POST" || !paths.includes(req.url))return send(404,{error:"Ruta no disponible"});
    if(req.headers.origin && req.headers.origin!==`http://127.0.0.1:${gateway.address().port}`)return send(403,{error:"Origen no permitido"});
    if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]||""))return send(415,{error:"Formato no permitido"});
    try {
      let input="";
      for await(const part of req){
        input+=part;
        if(input.length>2048)return send(413,{error:"Pedido demasiado extenso"});
      }
      let body;
      try{body=JSON.parse(input);}catch{return send(400,{error:"Pedido no válido"});}
      if(!body||Object.getPrototypeOf(body)!==Object.prototype)return send(400,{error:"Pedido no válido"});
      if(req.url==="/session"){
        if(Object.keys(body).length!==2 || typeof body.email!=="string" || !fakeEmail.test(body.email) ||
          typeof body.password!=="string" || body.password.length<8 || body.password.length>96)
          return send(400,{error:"Usá una cuenta ficticia de esta prueba"});
        const issued=await fetch(new URL("/token?grant_type=password",authOrigin),{method:"POST",cache:"no-store",redirect:"error",
          signal:AbortSignal.timeout(5000),headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
        if(!issued.ok)return send(401,{error:"No pude iniciar sesión con esa cuenta de prueba"});
        const token=(await issued.json()).access_token;
        if(typeof token!=="string")return send(502,{error:"No pude iniciar sesión"});
        return send(200,{token});
      }
      const isHint=req.url==="/hint";
      if(isHint?(Object.keys(body).length!==2||!["lesson","evaluation"].includes(body.resource)||!Number.isInteger(body.step)||body.step<0||body.step>2)
        :Object.keys(body).length!==0)return send(400,{error:"Pedido no válido"});
      const assessed=isHint&&body.resource==="evaluation";
      // Caller never supplies a role, identity, course, or assessment policy.
      const read=await localLearningAssistantRead({authOrigin,restOrigin,courseId,
        activityId:assessed?evaluationId:publicLessonId,authorization:req.headers.authorization,mode:isHint?"student":"auto"});
      if(read.status!==200)return send(read.status,{error:read.status===401?"Volvé a iniciar sesión":"No tenés acceso a este material"});
      if(!isHint)return send(200,read.result);
      // Authenticated progress and identity are never passed to the model or hint generator.
      const result=await runLearningPilot({persona:"sample-a",intent:"hint",topic:"start",stage:body.step,assessed,guided:false});
      return send(200,{hint:result.hint,restricted:assessed,step:body.step});
    }catch{return send(502,{error:"No pude completar la consulta de prueba"});}
  });
  gateway.requestTimeout=8000;
  await new Promise((resolve,reject)=>{gateway.once("error",reject);gateway.listen(0,"127.0.0.1",resolve);});
  return {origin:`http://127.0.0.1:${gateway.address().port}`,close:()=>new Promise(resolve=>gateway.close(resolve))};
}
