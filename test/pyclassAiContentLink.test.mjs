import assert from "node:assert/strict";
import { test } from "node:test";
import handler,{parseClassLink} from "../api/pyclass/v1/link-mcp.js";
import landing from "../api/pyclass/v1/link.js";

const link="https://pybot-web.vercel.app/api/pyclass/v1/link#pcl_"+"b".repeat(64);
const session="pcs_"+"c".repeat(64);
const target="20000000-0000-4000-8000-000000000010";
const proposalId="20000000-0000-4000-8000-000000000011";
function call(name,args) { return {jsonrpc:"2.0",method:"tools/call",id:6,params:{name,arguments:args}}; }
async function run(body,{method="POST",headers={},fn=handler}={}) {
  const out={
    headers:{},setHeader(k,v){this.headers[k]=v;},
    status(v){this.code=v;return this;},json(v){this.data=v;},
    send(v){this.data=v;},end(){},
  };
  await fn({method,headers:{"content-type":"application/json",...headers},body},out);
  return out;
}
test("pure link parsing rejects invented destinations and never fetches a submitted URL",async () => {
  assert.equal(parseClassLink(link),link.split("#")[1]);
  for (const bad of [
    link.replace("pybot-web.vercel.app","phishing.example"),
    link.replace("/link","/drafts"),
    link.replace("#","?key="),
    link.replace("#","?manual=1#"),
    link.replace("https://","https://user@"),
    link.replace("https:","http:"),
    link.slice(0,-1),
  ]) assert.equal(parseClassLink(bad),null,bad);
});
test("GET and HEAD only return a generic page, never redeem; notifications and wrong origins never write", async (t) => {
  process.env.PYCLASS_AI_CLASS_LINKS_ENABLED="true";
  const spy=t.mock.method(globalThis,"fetch",async()=>assert.fail("Unexpected request"));
  const get=await run("",{fn:landing,method:"GET"});
  assert.equal(get.code,200);assert.match(get.data,/Visitar esta página no usa el enlace/);
  assert.ok(!get.data.includes("pcl_"));assert.equal(get.headers["Referrer-Policy"],"no-referrer");
  assert.equal((await run("",{fn:landing,method:"HEAD"})).data,undefined);
  assert.equal((await run("",{fn:landing})).code,405);
  const n=call("open_pyclass_class_link",{link});delete n.id;
  assert.equal((await run(n)).code,202);
  assert.equal((await run(call("open_pyclass_class_link",{link}),{headers:{origin:"https://other.invalid"}})).code,403);
  assert.equal((await run(call("open_pyclass_class_link",{link}),{method:"GET"})).code,405);
  assert.equal(spy.mock.callCount(),0);
});
test("one public tool list; exact capability payloads; no owner or target injection",async(t) => {
  process.env.VITE_SUPABASE_URL="https://database.invalid";
  process.env.VITE_SUPABASE_ANON_KEY="synthetic-public-key";
  const seen=[];
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    assert.equal(url.origin,"https://database.invalid");
    seen.push([url.pathname,JSON.parse(opts.body)]);
    if(url.pathname.endsWith("_redeem")) return Response.json({session,content_title:"Info",outline:[]});
    return Response.json({proposal_id:proposalId,content_id:target,replayed:false});
  });
  const init=await run({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25"}});
  assert.equal(init.data.result.protocolVersion,"2025-11-25");
  const available=await run({jsonrpc:"2.0",id:2,method:"tools/list"});
  assert.deepEqual(available.data.result.tools.map(t=>t.name),["open_pyclass_class_link","save_pyclass_class_proposal"]);
  const open=await run(call("open_pyclass_class_link",{link}));
  assert.equal(open.data.result.structuredContent.session,session);
  const proposed={title:"Capítulo",units:[]};
  const bad=await run(call("save_pyclass_class_proposal",{session,proposal:proposed,owner_id:target}));
  assert.equal(bad.data.error.code,-32602);
  const saved=await run(call("save_pyclass_class_proposal",{session,proposal:proposed}));
  assert.equal(saved.data.result.structuredContent.published,false);
  assert.equal(saved.data.result.structuredContent.assigned,false);
  assert.match(saved.data.result.structuredContent.review_url,new RegExp(target+"\\?"));
  assert.ok(!JSON.stringify(saved.data).includes(session));
  assert.deepEqual(seen,[
    ["/rest/v1/rpc/pyclass_ai_content_link_redeem",{p_code:link.split("#")[1]}],
    ["/rest/v1/rpc/pyclass_ai_content_link_submit",{p_session:session,p_proposal:proposed}],
  ]);
});
test("revocation and database failures never disclose secret or upstream text; feature flag disables both routes",async(t)=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({code:"PT401",message:link},{status:401}));
  const r=await run(call("open_pyclass_class_link",{link}));
  assert.equal(r.data.result.isError,true);
  assert.equal(r.data.result.structuredContent.error,"invalid_grant");
  assert.ok(!JSON.stringify(r.data).includes(link));
  process.env.PYCLASS_AI_CLASS_LINKS_ENABLED="false";
  assert.equal((await run(call("open_pyclass_class_link",{link}))).code,404);
  assert.equal((await run("",{fn:landing,method:"GET"})).code,404);
});
