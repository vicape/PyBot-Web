const guidance={
  history:["Marcá quién produjo la fuente y en qué contexto.","Buscá un dato del texto que sostenga tu interpretación.","Compará tu interpretación con otra fuente: ¿qué cambia?"],
  math:["Anotá qué datos tenés y qué necesitás encontrar.","Relacioná una definición de la lectura con un ejemplo simple.","Probá un caso distinto y explicá por qué funciona el mismo método."],
  general:["Leé la consigna y anotá en una frase qué se pide.","Revisá un ejemplo y anotá qué criterio te ayuda a entenderlo.","Explicá lo leído con tus propias palabras y anotá una duda."],
};
const because={
 not_started:"No hay un inicio registrado para esa lectura asignada.",
 in_progress:"La lectura asignada figura en curso.",
 completed:"Marcaste esa lectura asignada como completada.",
};
const unavailable=()=>({state:"unavailable",text:"No pude verificar una lectura asignada para darte una sugerencia.",reason:"No se muestra ningún avance estimado."});
export function studySuggestion(facts,step){
 if(facts?.state==="restricted")return {state:"restricted",text:"Releé la consigna, organizá tu tiempo y preguntale al docente si algo no está claro.",
   reason:"La actividad está configurada como evaluación. No se muestran pistas sobre el contenido."};
 if(facts?.state!=="reading"||!Object.hasOwn(guidance,facts.subject)||!Object.hasOwn(because,facts.progress)
   ||!Number.isSafeInteger(step)||step<0||step>2)return unavailable();
 return {state:"reading",text:guidance[facts.subject][step],reason:because[facts.progress]};
}

// The current authentication/course context is set by the verified app, not prompt text.
// Writes are impossible here; a stale response is discarded on context change/sign-out.
export function createScopedStudyGuide(fetchFacts,show){
 let active=null, serial=0;
 const clean=()=>show(null);
 return {
  setContext(context){
   serial++;
   active=context?.sessionKey&&context?.courseId&&context?.activityId?{...context}:null;
   clean();
  },
  async next(step){
   const context=active;
   if(!context)return;
   const ticket=++serial;
   try{
    const facts=await fetchFacts({courseId:context.courseId,activityId:context.activityId});
    if(active!==context||serial!==ticket)return;
    show(studySuggestion(facts,step));
   }catch{
    if(active===context&&serial===ticket)show(unavailable());
   }
  },
  signOut(){serial++;active=null;clean();},
 };
}
