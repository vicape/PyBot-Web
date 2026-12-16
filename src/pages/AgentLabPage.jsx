import { useEffect, useRef, useState } from "react";
import { TYPES, LANGS, detectParameters } from "../lib/agentLabDraft.js";
import "./agent-lab.css";
import { profileAuthorization } from "../lib/agentLabProfileClient.js";
import AgentLabProfileEditor from "./AgentLabProfileEditor.jsx";
import { labSetup } from "../lib/agentLabProfiles.js";
import AgentLabStudyPanel from "./AgentLabStudyPanel.jsx";
import AgentLabAssistantsPilot from "./AgentLabAssistantsPilot.jsx";

const BLANK={type:"",subject:"",topic:"",level:"",language:"",hours:"",minutes:"",maxWords:"",customType:"",customLanguage:"",objective:"",classContext:"",questionCount:"",points:"",images:"none",imageQuery:""};
const EMPTY_SOURCE={title:"",text:"",url:""};
const EXAMPLE={
  topic:"La década perdida en Argentina (1980–1989)",subject:"Historia",level:"15 años",type:"lesson",language:"es",hours:"0",minutes:"50",maxWords:"650",
};
const EXAMPLE_SOURCES=[
  {title:"Fuente A · Raúl Alfonsín, 1 de mayo de 1985",text:"Adaptación: Alfonsín presentó la inflación como señal de una economía desorganizada y la deuda externa como una consecuencia visible de decisiones del pasado.",url:"https://www.archivorta.com.ar/asset/cadena-nacional-apertura-de-sesiones-ordinarias-raul-alfonsin-01-05-1985/"},
  {title:"Fuente B · BCRA, Memoria Anual 1989",text:"Adaptación: el BCRA describió una hiperinflación durante el primer semestre que reapareció hacia fin de año. Señaló, entre otros factores, el financiamiento del déficit público y la escasez de reservas.",url:"https://www.bcra.gob.ar/publicaciones/memoria-anual-1989/"},
];
function Input({ label, ...props }) { return <label>{label}<input {...props}/></label>; }
function Select({ label, children, ...props }) { return <label>{label}<select {...props}>{children}</select></label>; }

export default function AgentLabPage() {
  return new URLSearchParams(location.search).get("asistentes")==="1"
    ? <AgentLabAssistantsPilot/> : <AgentLabMaterials/>;
}
function AgentLabMaterials() {
  const [p,setP]=useState(BLANK), [notes,setNotes]=useState(""), [sources,setSources]=useState([]);
  const [uploads,setUploads]=useState([]), [result,setResult]=useState(null), [hidden,setHidden]=useState([]);
  const [error,setError]=useState(""), [busy,setBusy]=useState(false), [failedPhotos,setFailedPhotos]=useState([]);
  const [last,setLast]=useState(null),[testProfile,setTestProfile]=useState(null);
  const [study,setStudy]=useState({active:false,ready:false,topics:[],strict:true});
  const detected=detectParameters(notes);
  const effectiveType=p.type||detected.type||"lesson";
  const settings=labSetup(effectiveType,p,detected);
  const suggestedUrl=notes.match(/https:\/\/[^\s<>"\]]+?\.pdf(?:[?#][^\s<>"\])]+)?/i)?.[0]||"";
  const isAssessment=effectiveType==="assessment";
  const end=useRef(null), more=useRef(null), materials=useRef(null), localUrls=useRef([]);
  useEffect(()=>()=>{localUrls.current.forEach(URL.revokeObjectURL);},[]);
  const field=(key)=>({value:p[key],onChange:e=>setP(prev=>({...prev,[key]:e.target.value}))});
  function sample() {
    setP({...BLANK,...EXAMPLE,topic:""}); setSources(EXAMPLE_SOURCES.map(s=>({...s})));
    setNotes("La década perdida en Argentina (1980–1989). Distinguí causas y consecuencias. Pedí una evidencia de cada fuente en la pregunta de salida.");
    if(materials.current) materials.current.open=true;
  }
  function fileChange(event) {
    const files=Array.from(event.target.files||[]).slice(0,2);
    if(files.some(f=>!/^image\/(png|jpeg|webp|gif)$/.test(f.type)||f.size>5*1024*1024)) {
      setError("Elegí imágenes PNG, JPG, WebP o GIF de hasta 5 MB cada una."); return;
    }
    const next=files.map((f,i)=>({id:"local-"+i+"-"+f.lastModified,src:URL.createObjectURL(f),alt:f.name,title:f.name}));
    localUrls.current.push(...next.map(x=>x.src)); setUploads(next); setError("");
  }
  async function run(event,compact=false,expand=false,repair=false) {
    event.preventDefault();
    if(busy) return;
    const setup=Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v||detected[k]||""]));
    const {duration,count,points}=settings;
    if(!compact&&!expand&&!repair&&(duration!=null&&(duration<5||duration>480)||isAssessment&&(!Number.isInteger(count)||count<1||count>15||!Number.isInteger(points)||points<count||points>1000))){
      if(more.current)more.current.open=true;
      setError("Revisá la duración, la cantidad de consignas o el puntaje en Contexto y ajustes.");return;
    }
    if(!compact&&!expand&&((study.active&&(!study.ready||!study.topics.length))||(!study.active&&suggestedUrl))){
      if(materials.current)materials.current.open=true;
      setError("Confirmá qué material querés usar, o quitalo para generar sin ese material.");return;
    }
    const data=compact||expand||repair ? last : {message:notes, sources, study:study.ready?study:undefined,lengthGoal:!isAssessment&&!!setup.maxWords, parameters:{...setup,type:effectiveType,profiles:true,duration,questionCount:count,points,maxWords:Number(setup.maxWords||(isAssessment?1100:650))},
      localImages: setup.images==="upload" ? uploads : []};
    if(!data) return;
    setBusy(true);setError("");
    if(!compact&&!expand&&!repair) {setResult(null);setHidden([]);setLast(data);}
    try {
      const {localImages,...payload}=data;
      const authorization=await profileAuthorization();
      const testRevision=testProfile&&(testProfile.scope==="common"||testProfile.scope===effectiveType)?testProfile.id:undefined;
      const pilotMode=new URLSearchParams(location.search).get("piloto")==="directo"?"directo":undefined;
      const send=async body=>{
        const response=await fetch("/api/agent-lab/chat",{method:"POST",headers:{"Content-Type":"application/json",...(authorization?{Authorization:authorization}:{})},body:JSON.stringify({...body,pilotMode,testRevision})});
        const r=await response.json();
        if(!response.ok)throw new Error(r.error||"No se pudo generar la ficha.");
        return r;
      };
      const base=expand?result:await send({...payload,compact,...(repair?{reviewNotes:result?.workflow?.findings||[]}: {})});
      if(repair&&!base.draft){setError("La corrección no salió completa. Conservé el borrador anterior.");return;}
      setResult({...base,localImages});
      if(base.tooShort&&base.draft&&payload.parameters.type!=="assessment"&&base.workflow?.route!=="especialistas"){
        try {
          const next=await send({...payload,expand:true,prior:base.draft});
          if(next.words>base.words)setResult({...base,...next,localImages});
        } catch { /* El borrador original sigue disponible para revisión. */ }
      }
      setHidden([]);setFailedPhotos([]);
    } catch(e) {setError(e.message||"No se pudo generar la ficha.");}
    finally{setBusy(false);}
  }
  const pics=[...(result?.localImages||[]),...(result?.images||[])].filter(x=>!hidden.includes(x.id));
  const warnings=result?.issues||[];
  const language=LANGS[result?.language]&&result?.language!=="other"?result.language:undefined;
  const labels = result?.type==="rubric" ? ["Instrucciones","Criterios","Niveles y descriptores","Aplicación del puntaje","Autoevaluación","Ejemplo de valoración"] :
    result?.type==="guide" ? ["Antes de empezar","Explicación y ejemplos","Práctica","En síntesis","Para comprobar lo aprendido","Respuestas orientativas"] :
    result?.type==="assessment" ? ["Instrucciones","Material de apoyo","Consignas","Entrega y revisión","Pregunta final","Solucionario o pauta"] :
    ["Apertura","Desarrollo","Actividad","Cierre","Pregunta de salida","Respuesta posible · para el docente"];
  function picture(x) { return x&&<figure className="al-picture" key={x.id}>
    {failedPhotos.includes(x.id)?<p>No se pudo cargar la imagen.</p>:<img src={x.src} alt={x.alt} referrerPolicy="no-referrer" onError={()=>setFailedPhotos(prev=>[...prev,x.id])}/>}
    <figcaption>{x.title}{x.original&&<> · {x.creatorUrl?<a href={x.creatorUrl} target="_blank" rel="noreferrer">{x.creator}</a>:x.creator} · <a href={x.licenseUrl} target="_blank" rel="noreferrer">{x.license}</a> · <a href={x.original} target="_blank" rel="noreferrer">Fuente original</a></>}</figcaption>
    <button type="button" onClick={()=>setHidden(v=>[...v,x.id])}>Quitar imagen</button>
  </figure>; }
  function block(key,label,index,image) {if((result.draft.exam||result.type==="guide")&&!result.draft[key]&&!image)return null;return <section className="al-block">
    <h3>{label} {key==="activity"&&result.draft.exam?<small>{result.draft.exam.count} consignas · {result.draft.exam.points} puntos</small>:null}{result.minutes?.length===4&&<small>{result.minutes[index]} min</small>}</h3>
    <p className="al-text" lang={language}>{result.draft[key]}</p>{image}
  </section>;}
  return <main aria-label="Agent Lab" tabIndex={0} className="agent-lab-scroll">
    <div className="al-shell">
    <header className="al-header"><div><p className="al-eyebrow">PyClass · Vista previa privada</p><h1>Agent Lab</h1><p>Prepará material para tu clase y revisalo antes de usarlo.</p></div>
      <button type="button" className="al-secondary" disabled={busy} onClick={sample}>Cargar ejemplo de Historia</button></header>
    <form className="al-panel al-create" onSubmit={run}>
      <div className="al-grid al-essentials">
        <Select label="¿Qué querés crear?" {...field("type")}><option value="">Automático · {TYPES[effectiveType]}</option>{Object.entries(TYPES).map(([k,v])=><option value={k} key={k}>{v}</option>)}</Select>
        <Input label="Curso o edad (opcional)" placeholder="Ej.: 13 años" maxLength={100} {...field("level")}/>
      </div>
      {p.type==="other"&&<Input label="Nombre del formato" required maxLength={80} {...field("customType")}/>}
      <label>Tema o consigna<textarea required={!p.topic} placeholder={settings.profile.hint} value={notes} onChange={e=>setNotes(e.target.value)} maxLength={2500} rows={3}/></label>
      <p className="al-note al-plan" aria-live="polite">{TYPES[effectiveType]} · {settings.duration!=null?settings.duration+" min · ":""}{isAssessment?settings.count+" consignas · ":""}{LANGS[p.language||detected.language||"es"]} · {settings.profile.summary}</p>
      {settings.longExam&&<p className="al-warning" role="status">Es una evaluación larga. PyClass va a respetar los {settings.duration} minutos solicitados. Podés cambiarlos en Ajustes.</p>}
      <details ref={materials} className="al-disclosure">
        <summary>{study.ready?"Material agregado":"Agregar material"} <small>{study.ready?study.title:"Opcional"}</small></summary>
        <AgentLabStudyPanel onScope={setStudy} busy={busy} assessment={isAssessment} type={effectiveType} query={p.topic+" "+notes} suggestedUrl={suggestedUrl}/>
        <details open={sources.length>0||undefined}><summary>Incluir un texto para entregar al alumno</summary>
        {sources.map((s,index)=><fieldset className="al-source" key={index}><legend>Fuente {String.fromCharCode(65+index)}</legend>
          <div className="al-grid">{["title","url"].map((k)=><Input key={k} label={k==="title"?"Título":"Enlace HTTPS (opcional)"} value={s[k]} maxLength={k==="title"?160:700} onChange={e=>setSources(list=>list.map((a,i)=>i===index?{...a,[k]:e.target.value}:a))}/>)}</div>
          <label>Texto para conservar<textarea value={s.text} rows={3} maxLength={1600} onChange={e=>setSources(list=>list.map((a,i)=>i===index?{...a,text:e.target.value}:a))}/></label>
          <button type="button" className="al-tertiary" onClick={()=>setSources(v=>v.filter((_,i)=>i!==index))}>Quitar fuente {String.fromCharCode(65+index)}</button>
        </fieldset>)}
        <button type="button" className="al-secondary" disabled={sources.length>=3} onClick={()=>setSources(v=>[...v,{...EMPTY_SOURCE}])}>Agregar texto para entregar</button>

        </details>
      </details>
      <details ref={more} className="al-disclosure">
        <summary>Contexto y ajustes <small>Opcional</small></summary>
        <p className="al-note">PyClass ya adapta la ficha al tipo elegido. Cambiá solo lo que necesites para este borrador.</p>
        <label>Contexto del grupo<textarea value={p.classContext} onChange={field("classContext").onChange} maxLength={1200} rows={3} placeholder="Ej.: Ya vieron bucles for, pero todavía no while. Solo hay papel, no computadoras."/></label>
        <div className="al-grid">
          <Input label="Materia" placeholder="Ej.: Ciencias" maxLength={100} {...field("subject")}/>
          <Input label="Objetivo de aprendizaje" placeholder="¿Qué deberían poder hacer?" maxLength={320} {...field("objective")}/>
          <Select label="Idioma del material" {...field("language")}><option value="">Sugerido · {LANGS[detected.language||"es"]}</option>{Object.entries(LANGS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</Select>
          {p.language==="other"&&<Input label="Otro idioma" required maxLength={60} {...field("customLanguage")}/>}
          {settings.duration!=null&&<Input label="Duración en minutos" type="number" min="5" max="480" placeholder={String(settings.duration)} value={p.hours!==""||p.minutes!==""?String(Number(p.hours||0)*60+Number(p.minutes||0)):""} onChange={e=>setP(v=>({...v,hours:e.target.value===""?"":"0",minutes:e.target.value}))}/>}
          {isAssessment?<><Input label="Cantidad de consignas" type="number" min="1" max="15" placeholder={String(settings.count)} {...field("questionCount")}/>
            <Input label="Puntaje total" type="number" min={settings.count} max="1000" placeholder={String(settings.points)} {...field("points")}/></>:
            <Input label="Máximo de palabras" type="number" min="80" max="1400" placeholder="Automático" {...field("maxWords")}/>}
        </div>
        <Select label="Imágenes" {...field("images")}><option value="none">Sin imágenes</option><option value="upload">Usar las que subo</option><option value="search">Buscar imágenes con licencia abierta</option></Select>
        {p.images==="upload"&&<><Input label="Hasta dos imágenes, 5 MB cada una" type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={fileChange}/>
          {uploads.map(u=><Input key={u.id} label={"Texto alternativo de "+u.title} value={u.alt} maxLength={180} onChange={e=>setUploads(v=>v.map(i=>i.id===u.id?{...i,alt:e.target.value}:i))}/>)}
          <p className="al-note">Las imágenes propias quedan en este navegador y no se envían a Groq.</p></>}
        {p.images==="search"&&<><Input label="Qué imagen buscar (opcional)" placeholder="Ej.: mapa de anomalías del Pacífico" maxLength={140} {...field("imageQuery")}/>
          <p className="al-note">Se envía a Openverse solo esta búsqueda o el tema, no la consigna ni las fuentes. Búsqueda hecha con Openverse: no implica su aval.</p></>}

      </details>
      {testProfile&&<p className="al-note">Probando un perfil sin activarlo{testProfile.scope!=="common"&&testProfile.scope!==effectiveType?" · elegí "+TYPES[testProfile.scope]:""}. <button type="button" className="al-tertiary" onClick={()=>setTestProfile(null)}>Volver a perfiles activos</button></p>}
      <button type="submit" className="al-primary" disabled={busy}>{busy?"Generando…":"Generar borrador"}</button>
    </form>
    {error&&<p role="alert" className="al-warning">{error}</p>}
    {result&&<article className="al-panel al-result" aria-labelledby="al-result-title">
      <header><p className="al-eyebrow">{warnings.length?"Borrador incompleto":"Borrador para revisión docente"}</p><h2 id="al-result-title" lang={language}>{result.draft?.title||"Resultado de la generación"}</h2>
      {result.draft&&<button type="button" className="al-tertiary" onClick={()=>{end.current?.focus({preventScroll:true});end.current?.scrollIntoView({block:"center"});}}>Ir al final de la respuesta</button>}
      {result.words!=null&&<p className="al-note">{result.words} palabras generadas · {result.lengthTarget>0?"objetivo aproximado: "+result.lengthTarget+" · ":""}máximo {result.maxWords}</p>}</header>
      {warnings.length>0&&<div className="al-warning" role="status"><ul>{warnings.map(w=><li key={w}>{w}</li>)}</ul>{result.tooShort&&result.type!=="assessment"?<button type="button" disabled={busy} onClick={e=>run(e,false,true)}>Ampliar al objetivo</button>:!result.draft&&<button type="button" disabled={busy} onClick={e=>run(e,true)}>Generar una versión más breve</button>}</div>}
      {result.workflow?.route==="especialistas"&&<p className="al-note">Revisión adicional: {result.workflow.review==="sin observaciones"?"sin observaciones en las secciones revisadas":result.workflow.review==="corregido"?"observaciones enviadas al redactor; revisá la versión corregida":result.workflow.review==="pendiente"?"pendiente; revisá el borrador antes de usarlo":"hay observaciones para revisar"}.</p>}
      {result.workflow?.review==="observaciones"&&result.workflow.findings?.length>0&&<button type="button" disabled={busy} onClick={e=>run(e,false,false,true)}>Corregir con estas observaciones</button>}
      {result.workflow&&new URLSearchParams(location.search).has("piloto")&&<p className="al-note">Piloto: {result.workflow.route} · {result.workflow.calls} consultas · {result.workflow.tokens} tokens informados · {(result.workflow.ms/1000).toFixed(1)} s</p>}
      {result.imageStatus==="ok"&&<p className="al-note">Imágenes localizadas con Openverse; Openverse no avala esta ficha. Revisá su pertinencia y licencia antes de usarla.</p>}
      {result.imageStatus==="empty"&&<p role="status">No encontré imágenes con los permisos requeridos. La ficha queda sin imágenes de catálogo.</p>}
      {result.imageStatus==="unavailable"&&<p role="status">Openverse no pudo responder. La ficha se generó igual.</p>}
      {result.draft&&<>
        {result.draft.testedTopics?.length>0&&<p className="al-note">Temas declarados en la evaluación: {result.draft.testedTopics.join(", ")}. Revisá las consignas antes de usarla.</p>}
        <section className="al-block"><h3>Objetivo</h3><p className="al-text" lang={language}>{result.draft.objective}</p></section>
        {block("opening",labels[0],0,picture(pics[0]))}{block("development",labels[1],1,picture(pics[1]))}
        {result.sources?.length>0&&<section className="al-block"><h3>Material para entregar · fuentes originales</h3>
        {result.sources.map(s=><div key={s.id} className="al-original"><strong>{s.id} · {s.title}</strong><p className="al-text">{s.text}</p>{s.url&&<a href={s.url} target="_blank" rel="noreferrer">Abrir fuente original</a>}</div>)}</section>}
        {block("activity",labels[2],2)}{block("closing",labels[3],3)}
        <section className="al-block">{!result.draft.exam&&result.draft.exitQuestion&&<><h3>{labels[4]}</h3><p className="al-text" lang={language}>{result.draft.exitQuestion}</p></>}
          {result.draft.exam&&<p className="al-note">Solo para el docente · {result.draft.exam.points} puntos en total</p>}
          {result.draft.sampleAnswer&&<><h3>{labels[5]}</h3><p className="al-text" lang={language}>{result.draft.sampleAnswer}</p></>}
          {result.draft.studyEvidence?.length>0&&<><h4>Material consultado</h4>
            {result.studyReference?.url?<a href={result.studyReference.url} target="_blank" rel="noreferrer">{result.studyReference.title}</a>:<p>{result.studyReference?.title}</p>}
            {result.draft.studyEvidence.map((e,i)=><blockquote key={i}>{e.page?"Página PDF "+e.page:e.label}: {e.quote}</blockquote>)}</>}
          {result.draft.evidence.length>0&&<><h4>Evidencia para revisar</h4>{result.draft.evidence.map((e,i)=><blockquote key={i}>Fuente {e.sourceId}: {e.quote}</blockquote>)}
          <p className="al-note">Se comprobó que los fragmentos aparecen en las fuentes; revisá su interpretación antes de usar la ficha.</p></>}
        </section>
      </>}
      <p ref={end} tabIndex={-1} className="al-note">Fin de la respuesta</p>
    </article>}
    {new URLSearchParams(location.search).has("perfiles")&&<AgentLabProfileEditor onTry={setTestProfile}/>}
    <p className="al-note">Laboratorio. La consigna y los textos de las fuentes se envían a Groq. No incluyas datos de estudiantes. Nada se guarda ni se publica en PyClass.</p>
    </div>
  </main>;
}
