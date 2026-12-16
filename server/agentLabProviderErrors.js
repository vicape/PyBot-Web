export function classifyGroqFailure(error) {
  const queue=[error], seen=new Set(), statuses=[], codes=[], messages=[], names=[];
  while(queue.length&&seen.size<10){
    const e=queue.shift();
    if(!e||(typeof e!=="object"&&typeof e!=="function")||seen.has(e))continue;
    seen.add(e);
    if(["quota","credentials","size","format","timeout","provider","rejected","unknown"].includes(e.labReason))return e.labReason;
    for(const x of [e.status,e.statusCode,e.response?.status]){const n=Number(x);if(n>=400&&n<600)statuses.push(n);}
    for(const x of [e.code,e.type])if(typeof x==="string")codes.push(x.toLowerCase());
    if(typeof e.message==="string")messages.push(e.message.slice(0,240).toLowerCase());
    if(typeof e.name==="string")names.push(e.name);
    if(typeof e.responseBody==="string"&&e.responseBody.length<22000){try{queue.push(JSON.parse(e.responseBody));}catch{}}
    queue.push(e.cause,e.error,e.data,e.response?.data,e.response?.error);
    if(Array.isArray(e.errors))queue.push(...e.errors.slice(0,4));
  }
  const has=(list,pattern)=>list.some(x=>pattern.test(x));
  if(statuses.includes(429)||has(codes,/^(rate_limit_exceeded|insufficient_quota)$/)||has(messages,/rate limit reached|too many requests/))return "quota";
  if(statuses.includes(401)||statuses.includes(403)||has(codes,/^(invalid_api_key|authentication_error)$/))return "credentials";
  if(statuses.includes(413)||has(codes,/^(context_length_exceeded|request_too_large)$/)||has(messages,/request too large|maximum context length/))return "size";
  if(has(codes,/^(json_validate_failed|json_validation_failed|invalid_json)$/)||has(messages,/failed to generate json|failed to validate (?:the )?json/))return "format";
  if(statuses.includes(408)||statuses.includes(504)||has(names,/^(AbortError|TimeoutError)$/)||has(messages,/timed out|deadline exceeded|operation was aborted/))return "timeout";
  if(statuses.some(n=>n>=500))return "provider";
  if(statuses.includes(400)||statuses.includes(404)||statuses.includes(422))return "rejected";
  return "unknown";
}
export const groqFailureResponse={
  quota:{status:429,message:"Se alcanzó temporalmente la cuota de Groq. Probá de nuevo en un minuto."},
  credentials:{status:503,message:"La conexión de Agent Lab con Groq necesita revisión. No hace falta que cambies tu consigna."},
  size:{status:413,message:"La consigna y el material de referencia juntos son demasiado largos para esta consulta. Probá con una sección más específica."},
  format:{status:502,message:"Groq no devolvió una ficha en un formato válido. Probá con una versión más breve."},
  timeout:{status:504,message:"Groq tardó demasiado en responder. Podés volver a intentar."},
  provider:{status:502,message:"El proveedor no respondió correctamente. Probá de nuevo en un momento."},
  rejected:{status:502,message:"Groq rechazó esta consulta. Probá acotar la consigna o el material."},
  unknown:{status:502,message:"Agent Lab no pudo terminar esta consulta. Podés volver a intentar con la misma consigna."},
};
