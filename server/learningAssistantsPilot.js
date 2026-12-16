// Synthetic fixture only. There is deliberately no database or client-supplied identity here.
const kinds = [
  ["Lecturas",18,14,10], ["Videos",10,8,6], ["Ejercicios",12,8,5],
  ["Trabajos",5,3,2], ["Cuestionarios",3,2,1], ["Evaluaciones",2,1,0],
];
const course = "Ecosistemas · curso ficticio";
const roster = [
  { id:"sample-a", name:"Alumno de prueba A", column:2, available:50 },
  { id:"sample-b", name:"Alumno de prueba B", column:3, available:40 },
];
const topics = Object.freeze({
  concept:"No entiendo la diferencia",
  example:"Necesito un ejemplo",
  start:"No sé por dónde empezar",
});
const hints = {
  concept:[
    ["Pensá qué cambia cuando dos seres vivos necesitan el mismo recurso.", "Ahora imaginá qué cambia si uno obtiene energía del otro.", "Explicá la diferencia con tus propias palabras sin usar los nombres de las relaciones."],
    ["Compará dos plantas que buscan luz con un ave que come un insecto.", "Preguntate en cuál de los ejemplos se comparte un recurso limitado y en cuál pasa energía de un organismo a otro.", "Dibujá una flecha para mostrar qué cambia en cada caso."],
  ],
  example:[
    ["Pensá en dos árboles jóvenes creciendo uno al lado del otro.", "¿Qué recurso les puede faltar aunque ninguno se alimente del otro?", "Cambiá un detalle del ejemplo para representar otro tipo de relación."],
    ["Imaginá una laguna con insectos, peces y aves.", "Elegí dos seres vivos. ¿Qué necesita cada uno?", "Explicá cómo podrías observar si usan el mismo recurso o si uno consume al otro."],
  ],
  start:[
    ["Subrayá los seres vivos que aparecen en la consigna.", "Al lado de cada uno, anotá qué recurso necesita.", "Compará lo anotado y escribí una razón para tu interpretación."],
    ["Leé solo el primer escenario y preguntate quién necesita qué.", "Elegí un recurso y seguí qué pasa con él entre los dos organismos.", "Hacé lo mismo con el segundo escenario antes de compararlos."],
  ],
};
const ratio = (done,total) => ({done,total,percent:total ? Math.round(done/total*1000)/10 : null});
function progress(person){
  const rows = kinds.map(row => ({kind:row[0],assigned:row[1],done:row[person.column]}));
  const done = rows.reduce((n,row)=>n+row.done,0);
  return { enabled:ratio(done,person.available), overall:ratio(done,50), pending:person.available-done, unavailable:50-person.available,
    ...(person.available===50 ? {byType:rows} : {}) };
}
const facts = {
  progress() {
    return {title:"Avance del curso",students:roster.map(p=>({name:p.name,...progress(p)})),
      evidence:"Registro ficticio de elementos habilitados y completados. El progreso total y el habilitado usan denominadores distintos."};
  },
  pending() {
    return {title:"Material habilitado pendiente",students:roster.map(p=>({name:p.name,pending:progress(p).pending,unavailable:progress(p).unavailable})),
      evidence:"Habilitados menos completados. Se excluye lo que aún no se habilitó."};
  },
  grading() {
    return {title:"Entregas pendientes de corrección",students:[{name:roster[0].name,ungraded:1},{name:roster[1].name,ungraded:0}],
      evidence:"Estado ficticio de entregas. Una entrega pendiente de corrección no es una nota cero."};
  },
};
const own = (object,key) => Object.hasOwn(object,key);
const allowedKeys = new Set(["operation","intent","persona","topic","stage","assessed","guided"]);
export function prepareLearningPilot(body) {
  if(!body || Array.isArray(body) || typeof body !== "object" || Object.keys(body).some(key=>!allowedKeys.has(key)))return null;
  if(typeof body.intent!=="string" || typeof body.persona!=="string" || (own(body,"operation") && body.operation!=="learning-assistants-pilot"))return null;
  if(body.persona==="teacher" && own(facts,body.intent) && !["topic","stage","assessed","guided"].some(k=>own(body,k)))
    return { persona:"teacher",intent:body.intent };
  if(!["sample-a","sample-b"].includes(body.persona) || !["my-progress","hint"].includes(body.intent))return null;
  if(body.intent==="my-progress" && !["topic","stage","assessed","guided"].some(k=>own(body,k)))
    return {persona:body.persona,intent:body.intent};
  if(body.intent!=="hint" || typeof body.topic!=="string" || !own(topics,body.topic) || !Number.isInteger(body.stage) || body.stage<0 || body.stage>2 ||
    typeof body.assessed!=="boolean" || typeof body.guided!=="boolean")return null;
  return {persona:body.persona,intent:"hint",topic:body.topic,stage:body.stage,assessed:body.assessed,guided:body.guided};
}
export async function runLearningPilot(body, selectHint) {
  const request = prepareLearningPilot(body);
  if(!request)return null;
  if(request.persona==="teacher")return {course,...facts[request.intent]()};
  if(request.intent==="my-progress"){
    const learner=roster.find(p=>p.id===request.persona);
    return {course,title:"Tu avance",students:[progress(learner)],evidence:"Registro ficticio de tu cuenta de prueba; no muestra información de otros alumnos."};
  }
  if(request.assessed)return {course,title:"Ayuda durante una evaluación",
    hint:"En esta evaluación no puedo dar pistas sobre la consigna. Releé qué se pide, organizá tu tiempo y consultá al docente si algo no está claro.",
    evidence:"Configuración simulada del docente: ayudas restringidas."};
  let chosen=0, usedModel=false, guidanceUnavailable=false;
  if(request.guided && request.stage===0){
    const variants=hints[request.topic].map(sequence=>sequence[request.stage]);
    try {
      // Only a fixed educational category and authored hints leave the server. No names, IDs, progress, grades or raw question.
      const selection=await selectHint({topic:topics[request.topic],options:variants});
      if(selection===0||selection===1){chosen=selection;usedModel=true;}else guidanceUnavailable=true;
    } catch {guidanceUnavailable=true;}
  }
  return {course,title:"Pista " + (request.stage+1),hint:hints[request.topic][chosen][request.stage],usedModel,guidanceUnavailable,
    evidence:"Material ficticio habilitado · Relaciones en un ecosistema. Esto es una pista, no la respuesta de una evaluación."};
}
