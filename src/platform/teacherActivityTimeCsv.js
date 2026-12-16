import {spreadsheetCell,studentLabel} from "./assignedProgressCsv.js";

const FALLBACK={state:"unavailable"};
const WORDS={recorded:"Registrado",untracked:"Sin registros",unavailable:"No disponible"};

/** Source is the already-loaded teacher RPC; no network call, no roster expansion. */
export function deriveTeacherActivityTimes({overview,activity,students,audience,courseId,teacher}={}) {
  if (!teacher || !courseId || !activity?.id || overview?.ok!==true || overview.course_id!==courseId ||
    overview.missingLearningStatusRpc || overview.engagementUnavailable || !Array.isArray(overview.engagement) ||
    !Array.isArray(overview.activities) || !overview.activities.some(a=>a?.id===activity.id) ||
    !audience || !["subset","all"].includes(audience.scope) ||
    !Array.isArray(students) || !students.length || students.some(s=>!s?.user_id) ||
    new Set(students.map(s=>s.user_id)).size!==students.length ||
    (audience.scope==="subset" && (!(audience.ids instanceof Set) || students.some(s=>!audience.ids.has(s.user_id))))) return null;

  const perStudent=new Map(students.map(s=>[s.user_id,{seen:new Set(),total:0,invalid:false}]));
  for (const segment of overview.engagement){
    if (segment?.activity_id!==activity.id) continue;
    const acc=perStudent.get(segment.user_id);
    if(!acc)continue;
    if(!segment.id || !segment.target_id || !Number.isSafeInteger(segment.active_ms) || segment.active_ms<0
      || acc.seen.has(segment.id) || !Number.isSafeInteger(acc.total+segment.active_ms)){
      acc.invalid=true;continue;
    }
    acc.seen.add(segment.id);
    acc.total+=segment.active_ms;
  }
  return students.map((student,index)=>{
    const a=perStudent.get(student.user_id);
    const status=a.invalid?FALLBACK:a.seen.size?{state:"recorded",ms:a.total}:{state:"untracked"};
    return {studentId:student.user_id,label:studentLabel(student,index),...status};
  });
}

export function formatTeacherActivityTime(row) {
  if(!row||row.state!=="recorded")return WORDS[row?.state]||WORDS.unavailable;
  if(row.ms===0)return "0 s";
  if(row.ms<1000)return "< 1 s";
  const seconds=Math.floor(row.ms/1000);
  return [seconds>=3600?Math.floor(seconds/3600)+" h":"",
    seconds%3600>=60?Math.floor(seconds%3600/60)+" min":"",
    seconds%60?seconds%60+" s":""].filter(Boolean).join(" ");
}

export function buildTeacherActivityTimeCsv({rows,courseTitle,activityTitle,consultedAt,generatedAt=new Date()}={}) {
  if(!Array.isArray(rows)||!rows.length || !rows.some(r=>r.state==="recorded") ||
    !rows.every(r=>Object.hasOwn(WORDS,r.state)&&typeof r.label==="string" &&
      (r.state!=="recorded" || (Number.isSafeInteger(r.ms)&&r.ms>=0))) ||
    !(consultedAt instanceof Date) || !Number.isFinite(consultedAt.getTime())) return null;
  const header=["Alumno","Curso","Actividad","Estado","Tiempo activo registrado (segundos)","Datos consultados (UTC)","Generado (UTC)","Límite"];
  const records=rows.map(row=>[row.label,courseTitle,activityTitle,WORDS[row.state],
    row.state==="recorded"?row.ms/1000:null,consultedAt.toISOString(),generatedAt.toISOString(),
    "Solo esta actividad y alumnos asignados; sin filtro de fechas"]);
  return "\uFEFF"+[header,...records].map(row=>row.map(spreadsheetCell).join(",")).join("\r\n")+"\r\n";
}
