import { getSupabase } from "../supabaseClient.js";
import { getContent, getLesson, listContentUnits, listUnitLessons, listLessonItems } from "../platform/contentApi.js";
import { lessonDocText } from "./agentLabStudy.js";

export async function studyPyClassMaterial(scope) {
  const {data:{user}={}}=await getSupabase().auth.getUser();
  if(!user)throw new Error("Abrí sesión de PyClass en esta vista previa para leer tus unidades. También podés pegar el texto o adjuntar un TXT.");
  const {content}=await getContent(scope.contentId);
  if(!content||content.owner_id!==user.id)throw new Error("No pude abrir ese material con tu sesión. Elegí uno propio o adjuntá un fragmento.");
  const units=await listContentUnits(scope.contentId);
  if(units.error)throw new Error("No se pudieron cargar las unidades de este material.");
  if(!scope.unitId&&!scope.lessonId)return {units:units.rows.map(x=>({id:x.id,title:x.title})),title:content.title};
  let lessonIds;
  let title=content.title;
  if(scope.lessonId){lessonIds=[scope.lessonId];}
  else{
    const unit=units.rows.find(x=>x.id===scope.unitId);
    if(!unit)throw new Error("La unidad no pertenece al material seleccionado.");
    title=unit.title;const lessons=await listUnitLessons(unit.id);
    if(lessons.error)throw new Error("No se pudieron cargar las lecciones de esta unidad.");
    lessonIds=lessons.rows.map(x=>x.id);
  }
  const pieces=[];
  for(const id of lessonIds.slice(0,8)){
    const {lesson}=await getLesson(id);
    if(!lesson||lesson.content_units?.content_id!==scope.contentId)throw new Error("No pude verificar el acceso a una lección del material.");
    if(scope.lessonId)title=lesson.title;
    pieces.push(lesson.title,lesson.description,lessonDocText(lesson.document_json));
    const items=await listLessonItems(id);
    if(items.error)throw new Error("No se pudieron cargar los materiales de una lección.");
    for(const item of items.rows){
      if(!["material","example","exercise"].includes(item.type))continue;
      const c=item.content;
      pieces.push(item.title,lessonDocText(c?.document_json),...["body","description","instructions","prompt","text"].map(k=>typeof c?.[k]==="string"?c[k]:""));
    }
    if(pieces.join("\n").length>8500)break;
  }
  const text=pieces.filter(Boolean).join("\n\n").trim();
  if(text.length<70)throw new Error("No encontré suficiente texto de estudio en lo seleccionado. Podés pegar un fragmento.");
  return {text:text.slice(0,8500),partial:text.length>8500||lessonIds.length>8,title};
}
