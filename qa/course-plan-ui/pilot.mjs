import {fixture} from "./fixture.mjs";
const $=document.getElementById("root");
const query=new URLSearchParams(location.search);
const api=fixture(query.get("scenario")||"");
const state={data:null,picked:new Set(),audience:new Set(),item:"",stage:"edit",busy:false,conflict:false,error:"",message:""};
window.pilotFixtureOperations=api.operations; // QA evidence only.
const make=(tag,props={},...children)=>{
  const node=document.createElement(tag);
  for(const [k,v] of Object.entries(props)) {
    if(k.startsWith("on"))node.addEventListener(k.slice(2).toLowerCase(),v);
    else if(k==="class")node.className=v;
    else if(k==="checked"||k==="disabled"||k==="selected")node[k]=Boolean(v);
    else if(v!==undefined)node.setAttribute(k,v);
  }
  for(const child of children.flat(Infinity)) if(child!=null)node.append(child);
  return node;
};
const element=(tag,content,props)=>make(tag,props,content);
const btn=(text,click,props)=>make("button",{type:"button",onClick:click,...props},text);
const focus=(selector)=>requestAnimationFrame(()=>document.querySelector(selector)?.focus());
const announce=(msg)=>{state.message=msg;};
const reload=async()=>{
  const d=await api.load();
  const old=state.data;
  state.data=d;
  if(d.role==="teacher"){
    const allowed=new Set(d.study.map(x=>x.id));
    state.picked=new Set((old?[...state.picked]:d.established).filter(x=>allowed.has(x)));
    state.audience=new Set();
    state.item="";
  }
  state.stage="edit";state.busy=false;state.error="";state.conflict=false;render();
};
const task=async(action)=>{
  if(state.busy||state.conflict||state.data.role!=="teacher")return;
  state.busy=true;state.error="";state.message="";render();
  try{
    const r=await action();
    if(r.code){
      state.conflict=r.code==="CONFLICT";
      state.error=state.conflict?"El programa cambió. Actualizá la versión y revisá tu selección antes de confirmar de nuevo.":"No pudimos confirmar el permiso o el destinatario. Revisá el curso y volvé a intentarlo.";
      state.stage="edit";
    }
  }catch{
    state.error="No pudimos confirmar el resultado. Actualizá el estado antes de volver a intentar.";
    state.conflict=true;state.stage="edit";
  }finally{state.busy=false;render();if(state.error)focus("#error");else focus("#notice");}
};
const checkbox=(id,text,set,disabled)=>make("label",{},
 make("input",{type:"checkbox",value:id,checked:set.has(id),disabled,onChange:(ev)=>{
  ev.target.checked?set.add(id):set.delete(id);render();focus('input[value="'+id+'"]');
 }}),text);
const review=()=>{
  state.stage="review";
  render();
  focus("#review");
};
const renderTeacher=(d)=>{
 const locked=state.busy||state.conflict||state.stage!=="edit";
 const picked=d.study.filter(x=>state.picked.has(x.id)), official=d.study.filter(x=>d.established.includes(x.id));
 const edited=picked.length!==official.length||picked.some(x=>!d.established.includes(x.id));
 const plan=make("section",{"aria-labelledby":"plan"},
  element("h2","Programa del curso",{id:"plan"}),
  element("span",d.version?"Versión publicada "+d.version:"Sin programa publicado",{class:"badge "+(d.version?"ok":"pending")}),
  d.version?element("p",official.length+" lecturas en la versión vigente.",{class:"hint"}):element("p","Elegí las lecturas que forman parte del programa. Publicarlo no las asigna.",{class:"hint"}),
  make("fieldset",{disabled:locked},element("legend","Mis lecturas elegibles"),
    d.study.map(x=>checkbox(x.id,x.title,state.picked,locked))),
  state.stage==="review"?make("div",{class:"separation"},
    element("h2","Revisá antes de publicar",{id:"review",tabindex:"-1"}),
    element("p","Se publicará una versión nueva con estas lecturas. Todavía no se asigna nada."),
    make("ul",{},picked.map(x=>element("li",x.title))),
    make("div",{class:"actions"},
      btn(state.busy?"Publicando…":"Confirmar publicación",()=>task(async()=>{
        const r=await api.publish(d.version,picked.map(x=>x.id));
        if(r.version){await reload();announce("Versión "+r.version+" publicada. Podés asignar lecturas ahora.");}
        return r;
      }),{class:"primary",disabled:state.busy}),
      btn("Volver a editar",()=>{state.stage="edit";render();focus("#plan");},{disabled:state.busy}))
  ):make("div",{class:"actions"},btn("Revisar programa",review,{class:"primary",disabled:locked||!picked.length||!edited})));
 const assigned=make("section",{"aria-labelledby":"assign"},
  element("h2","Asignar una lectura",{id:"assign"}),
  !d.version?element("p","Primero publicá un programa de curso.",{class:"hint"}):
  [element("p","Elegí una lectura publicada y a quién le toca.",{class:"hint"}),
   make("label",{for:"reading"},"Lectura"),
   make("select",{id:"reading",disabled:locked,onChange:ev=>{state.item=ev.target.value;render();focus("#reading");}},
      element("option","Elegí una lectura",{value:"",selected:!state.item}),
      official.map(x=>element("option",x.title,{value:x.id,selected:state.item===x.id}))),
   make("fieldset",{disabled:locked},element("legend","Alumnos del curso"),d.students.map(x=>checkbox(x.id,x.name,state.audience,locked))),
   state.stage==="assign"?make("div",{class:"separation"},
     element("h2","Confirmá a quién le toca",{id:"confirm-assign",tabindex:"-1"}),
     element("p",(official.find(x=>x.id===state.item)?.title||"")+" → "+d.students.filter(x=>state.audience.has(x.id)).map(x=>x.name).join(", ")),
     make("div",{class:"actions"},btn(state.busy?"Asignando…":"Confirmar asignación",()=>task(async()=>{
       const r=await api.assign(d.version,state.item,[...state.audience]);
       if(r.ok){state.item="";state.audience.clear();state.stage="edit";announce("Lectura asignada a los alumnos seleccionados.");}
       return r;
     }),{class:"primary",disabled:state.busy}),btn("Cancelar asignación",()=>{state.stage="edit";render();focus("#reading");},{disabled:state.busy})))
     :btn("Revisar asignación",()=>{state.stage="assign";render();focus("#confirm-assign");},{class:"primary",disabled:locked||!state.item||!state.audience.size})]);
 return [plan,assigned];
};
const renderStudent=(d)=>{
 const p=d.progress;
 const bar=(label,total)=>[
  element("p",label+": "+p.completed+" de "+total,{class:"compact"}),
  make("progress",{max:total,value:p.completed,"aria-label":label})];
 const good=p?.state==="available"&&[p.completed,p.assigned,p.planned].every(Number.isSafeInteger)&&0<=p.completed&&p.completed<=p.assigned&&p.assigned<=p.planned;
 return [
  make("section",{},element("h2","Tu avance"),
   good?[p.assigned?bar("Lecturas asignadas",p.assigned):element("p","Todavía no tenés lecturas asignadas."),
     p.planned?bar("Programa completo",p.planned):null]:element("p","El avance del programa todavía no está disponible.")),
  make("section",{},element("h2","Mis lecturas asignadas"),d.assignments.length?
    make("ul",{},d.assignments.map(a=>element("li",a.title))):element("p","No hay lecturas asignadas."))];
};
function render(){
 const d=state.data;
 $.replaceChildren(element("span","Prototipo local · datos ficticios",{class:"badge"}),element("h1",d?.course||"Programa de PyClass"),
   element("p","Esta prueba no modifica cursos reales.",{class:"hint"}),
   element("p",state.message,{id:"notice",role:"status",tabindex:"-1"}),
   ...(state.error?[element("p",state.error,{id:"error",class:"warning",role:"alert",tabindex:"-1"}),
     ...(state.conflict?[btn("Actualizar versión",async()=>{await reload();announce("Versión actualizada. Revisá tu selección.");render();focus("#notice");})]:[])]:[]),
   ...(d?.role==="teacher"?renderTeacher(d):d?.role==="student"?renderStudent(d):[element("p",d?"No tenés acceso a este programa.":"Cargando…",{role:"status"})]));
}
render();
await reload();
