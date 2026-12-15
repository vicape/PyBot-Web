import { useEffect, useRef, useState } from "react";
import { TYPES, LANGS, detectParameters } from "../lib/agentLabDraft.js";
import "./agent-lab.css";
import AgentLabStudyPanel from "./AgentLabStudyPanel.jsx";

const BLANK={type:"",subject:"",topic:"",level:"",language:"",hours:"",minutes:"",maxWords:"",customType:"",customLanguage:"",objective:"",images:"none",imageQuery:""};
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
  const [p,setP]=useState(BLANK), [notes,setNotes]=useState(""), [sources,setSources]=useState([]);
  const [uploads,setUploads]=useState([]), [result,setResult]=useState(null), [hidden,setHidden]=useState([]);
  const [error,setError]=useState(""), [busy,setBusy]=useState(false), [failedPhotos,setFailedPhotos]=useState([]);
  const [last,setLast]=useState(null), [languageSearch,setLanguageSearch]=useState("");
  const [study,setStudy]=useState({active:false,ready:false,topics:[],strict:true});
  const effectiveType=p.type||detectParameters(notes).type;
  const suggestedUrl=notes.match(/https:\/\/[^\s<>"\]]+?\.pdf(?:[?#][^\s<>"\])]+)?/i)?.[0]||"";
  const isAssessment=effectiveType==="assessment";
  useEffect(()=>setStudy({active:false,ready:false,topics:[],strict:true}),[isAssessment]);
  const end=useRef(null), more=useRef(null), localUrls=useRef([]);
  useEffect(()=>()=>{localUrls.current.forEach(URL.revokeObjectURL);},[]);
  const field=(key)=>({value:p[key],onChange:e=>setP(prev=>({...prev,[key]:e.target.value}))});
  function fillDetected() {
    const guess=detectParameters(notes);
    setP(prev=>Object.fromEntries(Object.entries(prev).map(([k,v])=>[k,v||guess[k]||""])));
  }
  function sample() {
    setP({...BLANK,...EXAMPLE}); setSources(EXAMPLE_SOURCES.map(s=>({...s})));
    setNotes("Distinguí causas y consecuencias. Pedí una evidencia de cada fuente en la pregunta de salida.");
    if(more.current) more.current.open=true;
  }
  function fileChange(event) {
    const files=Array.from(event.target.files||[]).slice(0,2);
    if(files.some(f=>!/^image\/(png|jpeg|webp|gif)$/.test(f.type)||f.size>5*1024*1024)) {
      setError("Elegí imágenes PNG, JPG, WebP o GIF de hasta 5 MB cada una."); return;
    }
    const next=files.map((f,i)=>({id:"local-"+i+"-"+f.lastModified,src:URL.createObjectURL(f),alt:f.name,title:f.name}));
    localUrls.current.push(...next.map(x=>x.src)); setUploads(next); setError("");
  }
  async function run(event,compact=false,expand=false) {
    event.preventDefault();
    if(busy) return;
    const detected=detectParameters(notes);
    const setup=Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v||detected[k]||""]));
    const duration=setup.hours===""&&setup.minutes==="" ? 50 : Number(setup.hours||0)*60+Number(setup.minutes||0);
    if(!compact&&!expand&&((study.active&&(!study.ready||!study.topics.length))||(!study.active&&suggestedUrl))){
      setError("Leé el enlace en Material de referencia y dejá al menos un fragmento o tema seleccionado. Para generar sin ese material, quitá el enlace.");return;
    }
    const data=compact||expand ? last : {message:notes, sources, study:study.ready?study:undefined,lengthGoal:!!setup.maxWords, parameters:{...setup,duration,maxWords:Number(setup.maxWords||650)},
      localImages: setup.images==="upload" ? uploads : []};
    if(!data) return;
    setBusy(true);setError("");
    if(!compact&&!expand) {setResult(null);setHidden([]);setLast(data);}
    try {
      const {localImages,...payload}=data;
      const send=async body=>{
        const response=await fetch("/api/agent-lab/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
        const r=await response.json();
        if(!response.ok)throw new Error(r.error||"No se pudo generar la ficha.");
        return r;
      };
      const base=expand?result:await send({...payload,compact});
      if(!compact&&!expand)setP(setup);
      setResult({...base,localImages});
      if(base.tooShort&&base.draft){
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
    result?.type==="assessment" ? ["Instrucciones","Material de apoyo","Consignas","Entrega y revisión","Pregunta final","Solucionario o pauta"] :
    ["Apertura","Desarrollo","Actividad","Cierre","Pregunta de salida","Respuesta posible · para el docente"];
  function picture(x) { return x&&<figure className="al-picture" key={x.id}>
    {failedPhotos.includes(x.id)?<p>No se pudo cargar la imagen.</p>:<img src={x.src} alt={x.alt} referrerPolicy="no-referrer" onError={()=>setFailedPhotos(prev=>[...prev,x.id])}/>}
    <figcaption>{x.title}{x.original&&<> · {x.creatorUrl?<a href={x.creatorUrl} target="_blank" rel="noreferrer">{x.creator}</a>:x.creator} · <a href={x.licenseUrl} target="_blank" rel="noreferrer">{x.license}</a> · <a href={x.original} target="_blank" rel="noreferrer">Fuente original</a></>}</figcaption>
    <button type="button" onClick={()=>setHidden(v=>[...v,x.id])}>Quitar imagen</button>
  </figure>; }
  function block(key,label,index,image) {return <section className="al-block">
    <h3>{label}{result.minutes?.length===4&&<small>{result.minutes[index]} min</small>}</h3>
    <p className="al-text" lang={language}>{result.draft[key]}</p>{image}
  </section>;}
  return <main aria-label="Agent Lab" tabIndex={0} className="agent-lab-scroll">
    <div className="al-shell">
    <header className="al-header"><div><p className="al-eyebrow">PyClass · Vista previa privada</p><h1>Agent Lab</h1><p>Prepará material para tu clase y revisalo antes de usarlo.</p></div>
      <button type="button" className="al-secondary" disabled={busy} onClick={sample}>Cargar ejemplo de Historia</button></header>
    <form className="al-panel" onSubmit={run}>
      <div className="al-grid">
        <Select label="Tipo de material" {...field("type")}><option value="">Detectar o usar clase completa</option>{Object.entries(TYPES).map(([k,v])=><option value={k} key={k}>{v}</option>)}</Select>
        {p.type==="other"&&<Input label="¿Qué querés crear?" required maxLength={80} {...field("customType")}/>}
        <Input label="Materia" placeholder="Ej.: Ciencias" maxLength={100} {...field("subject")}/>
        <Input label="Tema" placeholder="Ej.: El fenómeno de El Niño" maxLength={180} {...field("topic")}/>
        <Input label="Curso o edad" placeholder="Ej.: 15 años" maxLength={100} {...field("level")}/>
        <div><Select label="Idioma del material" {...field("language")}><option value="">Detectar o usar español</option>{Object.entries(LANGS).filter(([k,v])=>k===p.language||k==="other"||v.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().includes(languageSearch.normalize("NFD").replace(/\p{M}/gu,"").trim().toLowerCase())).map(([k,v])=><option value={k} key={k}>{v}</option>)}</Select>
        <Input label="Filtrar idiomas" type="search" value={languageSearch} onChange={e=>setLanguageSearch(e.target.value)} placeholder="Escribí el nombre de un idioma"/></div>
        {p.language==="other"&&<Input label="Otro idioma" required maxLength={60} {...field("customLanguage")}/>}
        <fieldset className="al-time"><legend>Duración</legend><Input label="Horas" type="number" min="0" max="8" placeholder="0" {...field("hours")}/>
          <Input label="Minutos" type="number" min="0" max="59" placeholder="50" {...field("minutes")}/></fieldset>
      </div>
      <label>Consigna libre<textarea placeholder="Ej.: Armame una guía de Ciencias en alemán para 15 años, sin Internet." value={notes} onChange={e=>setNotes(e.target.value)} onBlur={fillDetected} maxLength={2500} rows={3}/></label>
      <button type="button" className="al-tertiary" onClick={fillDetected}>Completar casillas desde la consigna</button>
      <AgentLabStudyPanel key={effectiveType==="assessment"?"assessment":"reference"} onScope={setStudy} busy={busy} assessment={effectiveType==="assessment"} query={p.topic+" "+notes} suggestedUrl={suggestedUrl}/>
      <details ref={more} className="al-options"><summary>Más opciones · objetivo, extensión, fuentes e imágenes</summary>
        <div className="al-grid">
          <Input label="Objetivo de aprendizaje" placeholder="¿Qué deberían poder hacer al final?" maxLength={320} {...field("objective")}/>
          <Input label="Máximo de palabras" type="number" min="80" max="1400" placeholder="650" {...field("maxWords")}/>
        </div>
        <p className="al-note">Si indicás un máximo, el agente apunta a acercarse sin pasarse. Los textos originales no cuentan.</p>
        <h2>Fuentes del docente</h2>
        {sources.map((s,index)=><fieldset className="al-source" key={index}><legend>Fuente {String.fromCharCode(65+index)}</legend>
          <div className="al-grid">{["title","url"].map((k)=><Input key={k} label={k==="title"?"Título":"Enlace HTTPS (opcional)"} value={s[k]} maxLength={k==="title"?160:700} onChange={e=>setSources(list=>list.map((a,i)=>i===index?{...a,[k]:e.target.value}:a))}/>)}</div>
          <label>Texto para conservar<textarea value={s.text} rows={3} maxLength={1600} onChange={e=>setSources(list=>list.map((a,i)=>i===index?{...a,text:e.target.value}:a))}/></label>
          <button type="button" className="al-tertiary" onClick={()=>setSources(v=>v.filter((_,i)=>i!==index))}>Quitar fuente {String.fromCharCode(65+index)}</button>
        </fieldset>)}
        <button type="button" className="al-secondary" disabled={sources.length>=3} onClick={()=>setSources(v=>[...v,{...EMPTY_SOURCE}])}>Agregar fuente</button>
        <Select label="Imágenes" {...field("images")}><option value="none">Sin imágenes</option><option value="upload">Usar las que subo</option><option value="search">Buscar imágenes con licencia abierta</option></Select>
        {p.images==="upload"&&<><Input label="Hasta dos imágenes, 5 MB cada una" type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={fileChange}/>
          {uploads.map(u=><Input key={u.id} label={"Texto alternativo de "+u.title} value={u.alt} maxLength={180} onChange={e=>setUploads(v=>v.map(i=>i.id===u.id?{...i,alt:e.target.value}:i))}/>)}
          <p className="al-note">Las imágenes propias quedan en este navegador y no se envían a Groq.</p></>}
        {p.images==="search"&&<><Input label="Qué imagen buscar (opcional)" placeholder="Ej.: mapa de anomalías del Pacífico" maxLength={140} {...field("imageQuery")}/>
          <p className="al-note">Se envía a Openverse solo esta búsqueda o el tema, no la consigna ni las fuentes. Búsqueda hecha con Openverse: no implica su aval.</p></>}
      </details>
      <button type="submit" className="al-primary" disabled={busy}>{busy?"Generando…":"Generar ficha"}</button>
    </form>
    {error&&<p role="alert" className="al-warning">{error}</p>}
    {result&&<article className="al-panel al-result" aria-labelledby="al-result-title">
      <header><p className="al-eyebrow">{warnings.length?"Borrador incompleto":"Borrador para revisión docente"}</p><h2 id="al-result-title" lang={language}>{result.draft?.title||"Resultado de la generación"}</h2>
      {result.draft&&<button type="button" className="al-tertiary" onClick={()=>{end.current?.focus({preventScroll:true});end.current?.scrollIntoView({block:"center"});}}>Ir al final de la respuesta</button>}
      {result.words!=null&&<p className="al-note">{result.words} palabras generadas · {result.lengthTarget>0?"objetivo aproximado: "+result.lengthTarget+" · ":""}máximo {result.maxWords}</p>}</header>
      {warnings.length>0&&<div className="al-warning" role="status"><ul>{warnings.map(w=><li key={w}>{w}</li>)}</ul>{result.tooShort?<button type="button" disabled={busy} onClick={e=>run(e,false,true)}>Ampliar al objetivo</button>:!result.draft&&<button type="button" disabled={busy} onClick={e=>run(e,true)}>Generar una versión más breve</button>}</div>}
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
        <section className="al-block"><h3>{labels[4]}</h3><p className="al-text" lang={language}>{result.draft.exitQuestion}</p>
          <h3>{labels[5]}</h3><p className="al-text" lang={language}>{result.draft.sampleAnswer}</p>
          {result.draft.studyEvidence?.length>0&&<><h4>Material consultado</h4>
            {result.studyReference?.url?<a href={result.studyReference.url} target="_blank" rel="noreferrer">{result.studyReference.title}</a>:<p>{result.studyReference?.title}</p>}
            {result.draft.studyEvidence.map((e,i)=><blockquote key={i}>{e.page?"Página PDF "+e.page:e.label}: {e.quote}</blockquote>)}</>}
          {result.draft.evidence.length>0&&<><h4>Evidencia para revisar</h4>{result.draft.evidence.map((e,i)=><blockquote key={i}>Fuente {e.sourceId}: {e.quote}</blockquote>)}
          <p className="al-note">Se comprobó que los fragmentos aparecen en las fuentes; revisá su interpretación antes de usar la ficha.</p></>}
        </section>
      </>}
      <p ref={end} tabIndex={-1} className="al-note">Fin de la respuesta</p>
    </article>}
    <p className="al-note">Laboratorio. La consigna y los textos de las fuentes se envían a Groq. No incluyas datos de estudiantes. Nada se guarda ni se publica en PyClass.</p>
    </div>
  </main>;
}
