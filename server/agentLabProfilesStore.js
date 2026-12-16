import {profileStoreUrl,profileStorePublishable} from "../src/lib/agentLabProfileConfig.js";
export async function readActiveProfiles(bearer,type,testRevision,request=fetch){
 if(typeof bearer!=="string"||!/^Bearer [\w.-]{20,3500}$/.test(bearer))return null;
 if(!["lesson","assessment","rubric","guide","activity","project","other"].includes(type))return null;
 try {
  const url=new URL("/rest/v1/agent_lab_profile_active",profileStoreUrl);
  url.searchParams.set("scope","in.(common,"+type+")");
  url.searchParams.set("select","scope,agent_lab_profile_versions!agent_lab_profile_active_revision_fkey(id,instructions)");
  const res=await request(url,{headers:{apikey:profileStorePublishable,Authorization:bearer},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2500)});
  if(!res.ok)return null;
  const rows=await res.json();
  if(!Array.isArray(rows))return null;
  const read=scope=>rows.find(row=>row.scope===scope)?.agent_lab_profile_versions;
  let common=read("common"),format=read(type);
  let testing=false;
  if(typeof testRevision==="string"&&/^[a-f0-9-]{36}$/i.test(testRevision)){
   const testUrl=new URL("/rest/v1/agent_lab_profile_versions",profileStoreUrl);
   testUrl.searchParams.set("id","eq."+testRevision);
   testUrl.searchParams.set("select","scope,id,instructions");
   const tested=await request(testUrl,{headers:{apikey:profileStorePublishable,Authorization:bearer},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2500)});
   const t=tested.ok?(await tested.json())?.[0]:null;
   if(t?.scope==="common"){common=t;testing=true;}else if(t?.scope===type){format=t;testing=true;}
  }
  return {common:common?.instructions,format:format?.instructions,versions:[common?.id,format?.id].filter(Boolean),testing};
 }catch{return null;}
}
