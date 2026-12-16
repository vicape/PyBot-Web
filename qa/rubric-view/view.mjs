const select=document.getElementById("attempt"), result=document.getElementById("timeline");
let request=0;
const fmt=new Intl.DateTimeFormat("es-AR",{timeZone:"America/Argentina/Buenos_Aires",dateStyle:"long",timeStyle:"short",hour12:false});
const node=(tag,text="",className="")=>{
 const el=document.createElement(tag);if(text)el.textContent=text;if(className)el.className=className;return el;
};
const detail=(event,i)=>{
 const d=node("details");
 const title=node("summary","Entrega v"+event.version+" · "+(event.mode==="qualitative"?"Evaluación cualitativa":"Evaluación con puntos"));
 const at=node("time",fmt.format(new Date(event.at))+" (Buenos Aires)");at.dateTime=event.at;
 d.open=i===0;d.append(title,at);
 for(const row of event.rows){
  const group=node("div","","criterion");
  group.append(node("h3",row.title||"Criterio"));
  if(row.description)group.append(node("p",row.description,"muted"));
  if(row.level)group.append(node("p","Nivel: "+row.level));
  if(row.definition)group.append(node("p",row.definition,"muted"));
  if(event.mode==="points")group.append(node("p",row.points===null||row.max===null
    ?"Puntaje histórico no disponible":row.points+" de "+row.max+" puntos"));
  d.append(group);
 }
 return d;
};
async function render() {
 const token=++request;
 result.setAttribute("aria-busy","true");result.replaceChildren(node("p","Cargando historial…","muted"));
 let model;
 try{
  const reply=await fetch("/api/rubric?attempt="+encodeURIComponent(select.value),{cache:"no-store"});
  if(!reply.ok)throw new Error("Unavailable");
  model=await reply.json();
 }catch{model={state:"unavailable"};}
 if(token!==request)return;
 const section=node("section");
 if(model.state==="available"){
  section.append(node("h2","Publicaciones archivadas"),...model.events.map(detail));
 }else if(model.state==="not_captured"){
  section.append(node("p","Detalle histórico no disponible. Esta entrega no tiene una rúbrica archivada.","empty"));
 }else section.append(node("p","No se pudo mostrar el historial de esta entrega.","empty"));
 result.replaceChildren(section);result.setAttribute("aria-busy","false");
}
select.addEventListener("change",render);
await render();
