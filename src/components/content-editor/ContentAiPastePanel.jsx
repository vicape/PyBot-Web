import { useId, useMemo, useRef, useState } from "react";
import { makeAiPastePrompt, parseAiPaste } from "../../platform/pyclassAiPaste.js";

const labels={material:"Material",example:"Ejemplo",exercise:"Ejercicio",assignment:"Tarea"};
export default function ContentAiPastePanel({client,contentId,title,units=[],lessonsByUnit={},onSaved}) {
  const id=useId();
  const details=useRef(null);
  const request=useRef({ signature:null,key:null });
  const [brief,setBrief]=useState("");
  const [destination,setDestination]=useState("");
  const [raw,setRaw]=useState("");
  const [showPreview,setShowPreview]=useState(false);
  const [msg,setMsg]=useState("");
  const [err,setErr]=useState("");
  const [saving,setSaving]=useState(false);
  const lessons=useMemo(()=>units.flatMap(u=>(lessonsByUnit[u.id]??[]).map(l=>({...l,unitTitle:u.title}))),[units,lessonsByUnit]);
  const target=lessons.find(x=>x.id===destination);
  const outline=units.flatMap(u=>[u.title,...(lessonsByUnit[u.id]??[]).map(l=>"  "+l.title)]).slice(0,20);
  const prompt=makeAiPastePrompt({title,brief,lesson:target,outline});
  const preview=useMemo(()=>raw.trim()?parseAiPaste(raw,{lessonRef:destination,lessonTitle:target?.title}):null,[raw,destination,target?.title]);

  const copy=async()=>{
    setErr("");setMsg("");
    try{await navigator.clipboard.writeText(prompt);setMsg("Pedido copiado. Pegalo en el chat de IA que ya usás.");}
    catch{setMsg("Seleccioná y copiá el pedido del campo de texto.");}
  };
  const save=async()=>{
    if(saving || !showPreview || !preview?.payload)return;
    setSaving(true);setErr("");setMsg("");
    try{
      const signature=JSON.stringify(preview.payload);
      if(request.current.signature!==signature) request.current={signature,key:window.crypto.randomUUID()};
      const {data,error}=await client.rpc("pyclass_ai_content_proposal_paste",{
        p_content_id:contentId,p_request_key:request.current.key,p_proposal:preview.payload,
      });
      if(error || !data?.proposal_id){
        if(error?.code==="PT429")setErr("Hay demasiadas propuestas pendientes. Revisá o descartá alguna antes de volver a guardar.");
        else if(error?.code==="PT404")setErr("El contenido o la lección ya no están disponibles en tu cuenta.");
        else setErr("No pude guardar la propuesta. No se modificó el material. Podés reintentar.");
        return;
      }
      setMsg("Propuesta guardada en este material. Todavía no se incorporó ni se publicó.");
      setShowPreview(false);
      setRaw("");
      onSaved?.(data.proposal_id);
    }catch{setErr("No pude confirmar el guardado. Reintentá sin cambiar la respuesta.");}
    finally{setSaving(false);}
  };
  const field={display:"block",width:"100%",boxSizing:"border-box"};
  return (<details className="pbc-panel-card" ref={details}
      style={{marginBlock:"0.2rem",padding:"0.85rem",flex:"1 0 100%",order:1,boxSizing:"border-box",minWidth:0}}>
    <summary style={{cursor:"pointer"}}>Usar cualquier IA</summary>
    <p>Funciona en ChatGPT, Gemini, Claude u otro chat. No necesitás instalar nada ni compartir claves.</p>
    <label htmlFor={id+"-brief"}>1. ¿Qué querés agregar?</label>
    <textarea id={id+"-brief"} value={brief} maxLength={1200} rows={2} style={field}
      placeholder="Por ejemplo: un capítulo sobre la historia de Python para chicos de 12–13" onChange={(e)=>setBrief(e.target.value)} />
    {lessons.length>0?<div>
      <label htmlFor={id+"-destination"}>Destino</label>
      <select id={id+"-destination"} style={field} value={destination} disabled={saving}
        onChange={(e)=>{setDestination(e.target.value);setShowPreview(false);setErr("");setMsg("");}}>
        <option value="">Unidad nueva en este contenido</option>
        {lessons.map(l=><option key={l.id} value={l.id}>{l.unitTitle} › {l.title}</option>)}
      </select>
    </div>:null}
    <p className="pbc-content-editor__hint">El pedido incluye el título y parte del índice. No incluye los textos de las lecciones, alumnos ni notas.</p>
    <button type="button" className="pbc-btn pbc-btn--primary" onClick={copy}>Copiar pedido para IA</button>
    <details>
      <summary>Ver el pedido antes de copiar</summary>
      <textarea readOnly value={prompt} rows={7} aria-label="Pedido para IA" style={field} onFocus={e=>e.target.select()} />
    </details>
    <div style={{marginBlock:"0.8rem"}}>
      <label htmlFor={id+"-response"}>2. Pegá acá la respuesta de la IA</label>
      <textarea id={id+"-response"} aria-describedby={id+"-paste-hint"} value={raw} rows={7} maxLength={82000} disabled={saving} style={field}
        onChange={(e)=>{setRaw(e.target.value);setShowPreview(false);setErr("");setMsg("");}}/>
      <p className="pbc-content-editor__hint" id={id+"-paste-hint"}>Pegá el texto o Markdown tal como te lo dio el chat.</p>
      <button type="button" className="pbc-btn pbc-btn--ghost" disabled={!raw.trim()||saving}
        onClick={()=>{setShowPreview(true);setErr("");setMsg("");}}>3. Ver propuesta</button>
    </div>
    {showPreview&&preview?.error?<p role="alert">{preview.error}</p>:null}
    {showPreview&&preview?.payload?<section aria-label="Vista previa del material pegado">
      <h3>{preview.title}</h3>
      <p>{preview.existingLesson?"Destino: "+preview.existingLesson:"Destino: unidad nueva"} · {preview.count} {preview.count===1?"ítem":"ítems"}</p>
      {preview.lessons.map((l,i)=><div key={i}>
        <h4>{l.title}</h4>
        {l.items.map((it,j)=><details key={j}>
          <summary>{labels[it.kind]}: {it.title}</summary>
          <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{it.text}</pre>
        </details>)}
      </div>)}
      <button type="button" className="pbc-btn pbc-btn--primary" onClick={save} disabled={saving}>
        {saving?"Guardando…":"Guardar como propuesta"}
      </button>
    </section>:null}
    {msg?<p role="status">{msg}</p>:null}
    {err?<p role="alert">{err}</p>:null}
  </details>);
}
