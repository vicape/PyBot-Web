import {generateForMaterial,saveReviewedProposal} from "./materialAgentLab.mjs";

// Reusable by a fixed-origin HTTP handler. This adapter never decides whether to allow real billing.
export function createMaterialAgentLabAdapter({verifySession,callAsActor,stageServicePreview,reserveQuota,generateStructured,runFreeGeneration,getApprovedSources}) {
  return async (operation,bearer,request) => {
    if (operation!=="generate" && operation!=="save") return {status:"invalid"};
    try {
      const actor=await verifySession(bearer);
      if (!actor?.id || actor.role!=="authenticated") return {status:"auth"};
      const scope={actorId:actor.id};
      const invoke=(rpc,args)=>callAsActor(bearer,rpc,args);
      if(operation==="generate") return await generateForMaterial(request,{
        authenticate:async()=>scope.actorId,
        readEditablePrivateMaterial: async ({contentId})=>{
          const r=await invoke("pyclass_agent_lab_read_context",{p_content_id:contentId});
          if(!r?.revision || !Array.isArray(r.headings)) return null;
          return {id:contentId,authorizedEditor:true,visibility:"private",status:"draft",revision:r.revision,
            title:r.title,headings:r.headings.map(x=>x.label)};
        },
        reserveVerifiedFreeQuota:reserveQuota,
        generateStructured,
        runFreeGeneration,
        getApprovedSources,
        readApprovedSource:({contentId,revision,sourceApprovalId})=>invoke("pyclass_agent_lab_read_reference",{
          p_content_id:contentId,p_approval_id:sourceApprovalId,p_revision:revision
        }),
        storeBoundedPreview:({actorId,contentId,revision,proposal,sourceApprovalId})=>stageServicePreview({
          p_content_id:contentId,p_actor:actorId,p_revision:revision,p_proposal:proposal,p_source_approval_id:sourceApprovalId
        }),
      });
      return await saveReviewedProposal(request,{
        authenticate:async()=>scope.actorId,
        appendPendingFromPreview:async ({contentId,revision,reviewId})=>{
          const r=await invoke("pyclass_agent_lab_confirm_preview",{
            p_content_id:contentId,p_review_id:reviewId,p_revision:revision,
          });
          return {pending:!!r?.proposal_id,id:r?.proposal_id};
        }
      });
    } catch(e) {
      if(e?.status===401)return {status:"auth"};
      if(e?.status===404)return {status:"not_available"};
      if(e?.status===409)return {status:"stale"};
      if(e?.status===429)return {status:"limit"};
      return {status:"unavailable"};
    }
  };
}
