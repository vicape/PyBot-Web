import { createClient } from "@supabase/supabase-js";
import { profileStoreUrl,profileStorePublishable } from "./agentLabProfileConfig.js";
let client;
export function getLabProfileClient(){
 return client ||= createClient(profileStoreUrl,profileStorePublishable,{auth:{storageKey:"pyclass-agent-lab-profiles-staging",flowType:"pkce",detectSessionInUrl:false}});
}
export async function profileAuthorization(){
 try{const {data}=await getLabProfileClient().auth.getSession();return data?.session?.access_token?"Bearer "+data.session.access_token:null;}catch{return null;}
}
