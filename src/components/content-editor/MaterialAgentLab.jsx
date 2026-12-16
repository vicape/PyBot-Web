import {useId,useRef,useState} from "react";

export default function MaterialAgentLab({gateway,contentId,title,onSaved}) {
  const referenceLabel=useId();
  const [options,setOptions]=useState(null);
  const [itemId,setItemId]=useState("");
  const [approval,setApproval]=useState(null);
  const [topic,setTopic]=useState("");
  const [result,setResult]=useState(null);
  const [quality,setQuality]=useState(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const working=useRef(false);
  const run=async (action)=>{
    if(working.current)return;
    working.current=true;setBusy(true);setMessage("");
    try { await action(); }
    catch { setMessage("No se pudo completar la operación. Probá de nuevo."); }
    finally { working.current=false;setBusy(false); }
  };
  const generate=(event)=>{
    event.preventDefault();
    void run(async()=>{
      setResult(null);setQuality(null);
      const out=await gateway.generate({contentId,topic,sourceApprovalId:approval?.id??null});
      if(out?.quality)setQuality(out.quality);
      if(out?.status==="preview" && out.contentId===contentId) setResult(out);
      else setMessage({
        contradiction:"Encontré una contradicción con una fuente aprobada. No se guardó el borrador.",
        regenerate:"El resultado quedó incompleto. No se guardó nada.",
        stale:"El material cambió. Volvé a generar el borrador.",
        limit:"Se alcanzó el límite disponible. No se guardó nada.",
        auth:"Volvé a iniciar sesión para continuar.",
      }[out?.status] || "Agent Lab no está disponible para este material.");
    });
  };
  const save=()=>void run(async()=>{
    const out=await gateway.save({contentId,revision:result.revision,reviewId:result.reviewId,confirmed:true});
    if(out?.status!=="proposed") {setMessage("No se guardó. El material o sus permisos pudieron haber cambiado.");return;}
    setResult(null);setQuality(null);setMessage("Propuesta guardada. No se publicó ni se asignó.");onSaved?.();
  });
  return <details style={{marginBlock:"0.75rem"}}><summary>Generar con Agent Lab</summary>
    <p>El borrador se preparará para «{title}».</p>
    {typeof gateway.listReferences==="function" ? <details style={{marginBlock:"0.5rem"}}
      onToggle={e=>{if(e.currentTarget.open&&!options&&!busy)void run(async()=>{setOptions(await gateway.listReferences(contentId));});}}>
      <summary>Usar una referencia de este material (opcional)</summary>
      <p>Elegí un texto breve del material abierto. Solo usalo si no contiene datos de estudiantes.</p>
      {options?.items?.length ? <>
        <label htmlFor={referenceLabel}>Referencia</label>
        <select id={referenceLabel} value={itemId} disabled={busy||Boolean(approval)} onChange={e=>setItemId(e.target.value)}
          style={{display:"block",maxWidth:"100%"}}>
          <option value="">Elegí un texto</option>
          {options.items.map(row=><option key={row.id} value={row.id}>{row.label}</option>)}
        </select>
        {!approval ? <button type="button" className="pbc-btn pbc-btn--ghost" disabled={busy||!itemId}
          onClick={()=>void run(async()=>{
            const authorized=await gateway.approveReference({contentId,itemId,revision:options.revision});
            if(!authorized){setMessage("No se autorizó la referencia.");return;}
            setApproval({id:authorized});setResult(null);setQuality(null);setMessage("Referencia elegida para el borrador.");
          })}>Autorizar este extracto</button> : <button type="button" className="pbc-btn pbc-btn--ghost" disabled={busy}
          onClick={()=>void run(async()=>{
            await gateway.revokeReference({contentId,approvalId:approval.id});
            setApproval(null);setItemId("");setOptions(null);setResult(null);setQuality(null);setMessage("Referencia quitada.");
            setOptions(await gateway.listReferences(contentId));
          })}>Quitar referencia autorizada</button>}
      </> : options ? <p>No hay referencias de texto breve disponibles en este material.</p>:null}
    </details>:null}
    <form onSubmit={generate}>
      <label>¿Qué querés generar?
        <textarea maxLength={300} required value={topic} disabled={busy} onChange={(e)=>{setTopic(e.target.value);setResult(null);setQuality(null);}}
          style={{display:"block",maxWidth:"100%",width:"32rem",boxSizing:"border-box"}} />
      </label>
      <button className="pbc-btn" type="submit" disabled={busy || !topic.trim()}>Generar borrador</button>
    </form>
    {busy && <p role="status">Procesando…</p>}
    {message && <p role="status">{message}</p>}
    {quality ? <section aria-label="Revisión con fuentes">
      <h3>Revisión con fuentes</h3>
      {quality.status==="no_sources" ? <p>No había fuentes aprobadas para contrastar. Revisá los datos antes de incorporar.</p> : null}
      {quality.status==="unverified" ? <p>No encontré respaldo literal suficiente para las citas. Hace falta revisión docente.</p> : null}
      {quality.status==="evidence_matched" ? <p>Algunas citas coinciden con las fuentes. Esto no verifica todo el borrador.</p> : null}
      {quality.conflicts.map((item,index)=><p key={index}>Revisá el ítem {item.item+1}: <q>{item.quote}</q> ({item.source})</p>)}
      {quality.evidence.map((item,index)=><p key={index}><q>{item.quote}</q> ({item.source})</p>)}
    </section>:null}
    {result && <section aria-label="Borrador de Agent Lab" style={{overflowWrap:"anywhere"}}>
      <h3>{result.proposal.title}</h3>
      {result.proposal.units.flatMap(u=>u.lessons.flatMap(l=>l.items)).map((item,i)=><div key={i}>
        <h4>{item.title}</h4><p style={{whiteSpace:"pre-wrap"}}>{item.text}</p>
      </div>)}
      <button className="pbc-btn" type="button" disabled={busy} onClick={save}>Guardar como propuesta</button>
    </section>}
  </details>;
}
