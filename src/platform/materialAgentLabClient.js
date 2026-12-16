// The host supplies a same-origin authenticated request. The view never sends a private context or output payload.
export function materialAgentLabClient(request) {
  const call=async (op,body)=>{
    const response=await request(op,body);
    const result=await response.json().catch(()=>null);
    if(result && typeof result.status==="string") return result;
    return {status:"unavailable"};
  };
  return {
    available:(contentId)=>call("available",{contentId}),
    generate:({contentId,topic,kind,language,maxWords,sourceApprovalId})=>call("generate",{contentId,topic,kind,language,maxWords,sourceApprovalId}),
    save:({contentId,revision,reviewId,confirmed})=>call("save",{contentId,revision,reviewId,confirmed}),
  };
}


// No privileged credential and no direct provider request in the browser.
export function signedMaterialAgentLabClient(supabase, fetcher=fetch) {
  const gateway=materialAgentLabClient(async (operation,body)=>{
    const {data,error}=await supabase.auth.getSession();
    const token=data?.session?.access_token;
    if(error || !token)return new Response(JSON.stringify({status:"auth"}),{status:401});
    return fetcher("/api/pyclass/v1/material-agent-lab",{
      method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({operation,...body})
    });
  });
  const rpc=async (name,args)=> {
    const {data,error}=await supabase.rpc(name,args);
    if(error)throw new Error("La referencia no está disponible.");
    return data;
  };
  return {...gateway,
    listReferences:contentId=>rpc("pyclass_agent_lab_reference_options",{p_content_id:contentId}),
    approveReference:({contentId,itemId,revision})=>rpc("pyclass_agent_lab_approve_reference",{
      p_content_id:contentId,p_item_id:itemId,p_revision:revision,p_confirm:true,
    }),
    revokeReference:({contentId,approvalId})=>rpc("pyclass_agent_lab_revoke_reference",{
      p_content_id:contentId,p_approval_id:approvalId,
    }),
  };
}
