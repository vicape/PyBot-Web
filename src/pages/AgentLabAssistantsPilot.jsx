import { useRef, useState } from "react";

const prompts={
  teacher:[["progress","¿Cómo va el curso?"],["pending","¿Qué material queda pendiente?"],["grading","¿Qué entregas faltan corregir?"]],
  learner:[["my-progress","Ver mi avance"],["hint","Pedir una pista"]],
};
const difficulties=[["start","No sé por dónde empezar"],["concept","No entiendo la diferencia"],["example","Necesito un ejemplo"]];
const teacherIntent = question => {
  const normalized=question.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  if(/\b(unidad|leccion|video|grupo|tiempo|retroalimentacion|semana|mes|nota|notas|calificacion|calificaciones)\b/.test(normalized))return null;
  if(/correg|entreg.*evalu|evalu.*entreg/.test(normalized))return "grading";
  if(/pendiente|falta/.test(normalized))return "pending";
  if(/progreso|avance|como va|complet/.test(normalized))return "progress";
  return null;
};
function Metric({label,value}){
  return <div><span>{label}: <strong>{value.done}/{value.total}{value.percent==null?"":` · ${value.percent}%`}</strong></span>
    {value.percent!=null&&<progress aria-label={label} max="100" value={value.percent} style={{display:"block",width:"100%"}}/>}</div>;
}

export default function AgentLabAssistantsPilot(){
  const [persona,setPersona]=useState("teacher");
  const [topic,setTopic]=useState("start"), [assessed,setAssessed]=useState(false);
  const [guided,setGuided]=useState(false), [question,setQuestion]=useState("");
  const [stage,setStage]=useState(0), [result,setResult]=useState(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const inFlight=useRef(null);
  const teacher=persona==="teacher";
  function reset(){
    inFlight.current?.abort();inFlight.current=null;
    setStage(0);setResult(null);setError("");setBusy(false);
  }
  async function request(intent,nextStage=0){
    if(inFlight.current)return;
    const controller=new AbortController();
    inFlight.current=controller;
    setError("");setBusy(true);setResult(null);
    try{
      const response=await fetch("/api/agent-lab/chat",{method:"POST",headers:{"Content-Type":"application/json"},
        signal:controller.signal,body:JSON.stringify({operation:"learning-assistants-pilot",persona,intent,
          ...(intent==="hint"?{topic,stage:nextStage,assessed,guided}: {})})});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"No se pudo responder.");
      if(controller.signal.aborted)return;
      setStage(nextStage);setResult(data);
    }catch(e){if(!controller.signal.aborted)setError(e.message||"No se pudo responder. Volvé a intentar.");}
    finally{if(inFlight.current===controller){inFlight.current=null;setBusy(false);}}
  }
  function ask(e){
    e.preventDefault();
    const intent=teacherIntent(question);
    if(!intent){setResult(null);setError("Este piloto solo responde sobre avance general, material pendiente y entregas por corregir. Probá una de las preguntas de ejemplo.");return;}
    request(intent);
  }
  return <main aria-label="Piloto de asistentes PyClass" className="agent-lab-scroll">
    <div className="al-shell">
      <header className="al-header"><div><p className="al-eyebrow">PyClass · Vista previa privada</p><h1>Asistente docente y tutor</h1>
        <p>Probá ambos roles en un curso de Ecosistemas con datos ficticios. No se leen ni modifican cursos reales.</p></div>
        <a href="/agent-lab">Volver a Agent Lab</a>
      </header>
      <section className="al-panel" aria-labelledby="al-actors">
        <h2 id="al-actors">¿Cómo querés probarlo?</h2>
        <label>Rol de prueba<select value={persona} onChange={e=>{reset();setQuestion("");setPersona(e.target.value);}}>
          <option value="teacher">Docente</option><option value="sample-a">Alumno de prueba A</option><option value="sample-b">Alumno de prueba B</option>
        </select></label>
        <p className="al-note">{teacher?"Consultá datos del curso de prueba. PyClass calcula las cifras; no se envían al modelo.":"Ves solo el avance de la cuenta ficticia que elegiste. El tutor te ayuda con el material habilitado."}</p>
        {teacher? <form className="al-create" onSubmit={ask}>
          <label>Pregunta sobre el curso<input value={question} onChange={e=>setQuestion(e.target.value)} maxLength={240} placeholder="Ej.: ¿Qué queda por corregir?" required /></label>
          <button className="al-primary" disabled={busy}>Consultar</button>
        </form>:<div className="al-create">
          <label>¿En qué necesitás ayuda?<select value={topic} onChange={e=>{reset();setTopic(e.target.value);}}>
            {difficulties.map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select></label>
          <label className="al-study-check"><input type="checkbox" checked={assessed} onChange={e=>{reset();setAssessed(e.target.checked);}}/> Simular una evaluación con ayudas restringidas</label>
          <label className="al-study-check"><input type="checkbox" disabled={assessed} checked={guided&&!assessed} onChange={e=>{reset();setGuided(e.target.checked);}}/> Probar IA para elegir la primera pista</label>
          <p className="al-note">Opcional. Solo se envían dos pistas y una categoría ficticia. Si la IA no está disponible, se muestra una pista preparada.</p>
        </div>}
        <div className="al-grid" style={{marginTop:"1rem"}}>
          {(teacher?prompts.teacher:prompts.learner).map(([id,label])=>
            <button type="button" className="al-secondary" key={id} disabled={busy} onClick={()=>request(id)}>{label}</button>)}
        </div>
      </section>
      {busy&&<p role="status">Consultando el curso ficticio…</p>}
      {error&&<p role="alert" className="al-warning">{error}</p>}
      {result&&<article className="al-panel al-result" aria-labelledby="pilot-result" aria-live="polite">
        <h2 id="pilot-result">{result.title}</h2>
        {result.students?.map((s,i)=><section className="al-block" key={s.name||i}>
          {s.name&&<h3>{s.name}</h3>}
          {s.enabled&&<><Metric label="Avance habilitado" value={s.enabled}/><Metric label="Avance sobre el total del curso" value={s.overall}/></>}
          {s.pending!=null&&<p>Habilitado y pendiente: <strong>{s.pending}</strong>. Aún no habilitado: <strong>{s.unavailable}</strong>.</p>}
          {s.byType&&<details><summary>Ver por tipo de contenido</summary><ul>{s.byType.map(row=><li key={row.kind}>{row.kind}: {row.done}/{row.assigned}</li>)}</ul></details>}
          {s.ungraded!=null&&<p>Entregas pendientes de corregir: <strong>{s.ungraded}</strong>.</p>}
        </section>)}
        {result.hint&&<p>{result.hint}</p>}
        {result.usedModel&&<p className="al-note">La IA eligió entre dos pistas preparadas.</p>}
        {result.guidanceUnavailable&&<p className="al-note">La IA no pudo elegir una pista. Te mostré una preparada.</p>}
        {result.hint&&!assessed&&stage<2&&<button type="button" className="al-secondary" disabled={busy} onClick={()=>request("hint",stage+1)}>Otra pista</button>}
        <p className="al-note"><strong>Evidencia:</strong> {result.evidence}</p>
      </article>}
    </div>
  </main>;
}
