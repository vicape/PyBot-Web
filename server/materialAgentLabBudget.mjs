// Only deployed from a server that fixes provider key, pinned model and request origin.
export async function runQuotaBoundAgentLab({actorId,contentId,model,keyFingerprint,renderRequest,reserve,claim,invoke}) {
  // renderRequest controls the exact bounded provider envelope. Allow explicit overhead
  // and output cap; no request received from the browser may select these values.
  const req=renderRequest();
  if(typeof req?.body!=="string" || Buffer.byteLength(req.body,"utf8")>24000 ||
      !Number.isSafeInteger(req.maxOutputTokens) || req.maxOutputTokens<1 || req.maxOutputTokens>3000) {
    return {status:"invalid"};
  }
  const estimatedTokens=Buffer.byteLength(req.body,"utf8")+req.maxOutputTokens+512;
  const budget={actorId,contentId,model,keyFingerprint,estimatedTokens};
  try {
    const id=await reserve(budget);
    if(!id || typeof id!=="string") return {status:"unavailable"};
    if(await claim({...budget,id})!==true) return {status:"unavailable"};
    // Exactly one attempt. An ambiguous network outcome or truncation consumes the reservation.
    const out=await invoke(req);
    return out?.finish==="complete" ? {status:"complete",result:out} : {status:"incomplete"};
  }catch(e){
    return {status:e?.status===429?"limit":"unavailable"};
  }
}
