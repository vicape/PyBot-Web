import ContentAiPastePanel from "./ContentAiPastePanel.jsx";
import { useCallback, useEffect, useId, useState } from "react";

const labels = {material:"Material",example:"Ejemplo",exercise:"Ejercicio",assignment:"Actividad"};
const messages = {
  PT401:"Volvé a iniciar sesión para generar el enlace.",
  PT404:"No encontré ese contenido en tu cuenta.",
  PT429:"Llegaste al límite temporal. Probá más tarde.",
  duplicate_item:"Ya existe un ítem con ese título en la lección. No se agregó nada.",
  lesson_changed:"La lección ya no está en este contenido. No se agregó nada.",
  duplicate_unit:"Hay una unidad con el mismo nombre. No se agregó nada.",
  requires_private_draft:"Solo se puede incorporar a contenido privado que esté en borrador.",
  discarded:"Esa propuesta ya fue descartada.",
};
function message(error) {
  return messages[error?.message] || messages[error?.code] || "No se pudo completar la acción. Probá de nuevo.";
}

export default function ContentAiLinkPanel({ client, contentId, title, canApply, onApplied, units, lessonsByUnit }) {
  const labelId = useId();
  const [active, setActive] = useState(null);
  const [rows, setRows] = useState([]);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [confirmApply, setConfirmApply] = useState(false);
  const refresh = useCallback(async () => {
    const {data,error:err} = await client.rpc("pyclass_ai_content_link_list",{p_content_id:contentId});
    if (!err) setRows(data ?? []);
    return err;
  },[client,contentId]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setActive(null), Math.max(0, new Date(active.until).getTime()-Date.now()));
    return () => clearTimeout(timer);
  }, [active]);

  const run = async (task) => {
    if (busy) return;
    setBusy(true);setError("");setNotice("");
    try { await task(); }
    catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  };
  const generate = () => run(async () => {
    const { data, error: err } = await client.rpc("pyclass_ai_content_link_create_context",{p_content_id:contentId});
    if (err || !/^pcl_[a-f0-9]{64}$/.test(data?.code ?? "")) throw err ?? new Error();
    const url = new URL("/api/pyclass/v1/link", window.location.origin);
    url.hash = data.code;
    setActive({url:url.href,until:data.expires_at});
    setNotice("Enlace autorizado para este contenido. Vence en 15 minutos.");
  });

  const revoke = () => run(async () => {
    const {error:err} = await client.rpc("pyclass_ai_content_link_revoke",{p_content_id:contentId});
    if (err) throw err;
    setActive(null);
    setNotice("Se revocó el enlace anterior. Las propuestas guardadas se conservaron.");
  });
  const open = (id) => run(async () => {
    setConfirmApply(false);
    const {data,error:err} = await client.rpc("pyclass_ai_content_link_read",{p_content_id:contentId,p_proposal_id:id});
    if (err || !data) throw err ?? new Error();
    setSelected(id);setPreview(data);
  });
  const apply = () => run(async () => {
    const {data,error:err} = await client.rpc("pyclass_ai_content_link_apply",{p_content_id:contentId,p_proposal_id:selected});
    if (err || data?.applied !== true) throw err ?? new Error();
    setSelected(null);setPreview(null);setConfirmApply(false);
    await refresh();
    setNotice("La propuesta se agregó a este contenido. No se publicó ni se asignó nada.");
    onApplied?.();
  });
  const discard = () => run(async () => {
    const {data,error:err} = await client.rpc("pyclass_ai_content_link_discard",{p_content_id:contentId,p_proposal_id:selected});
    if (err || data !== true) throw err ?? new Error();
    setSelected(null);setPreview(null);setConfirmApply(false);
    await refresh();
    setNotice("Propuesta descartada sin tocar tu contenido.");
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(active.url); setNotice("Enlace copiado."); }
    catch { setNotice("Copiá el enlace desde el campo de texto."); }
  };

  return (<>
    <div>
      <button type="button" className="pbc-btn pbc-btn--ghost" onClick={generate} disabled={busy}
        title="Autoriza a leer el índice y extractos de las lecciones de este contenido y guardar una propuesta">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M10 3l1.9 5.1L17 10l-5.1 1.9L10 17l-1.9-5.1L3 10l5.1-1.9L10 3ZM18 13v6m-3-3h6"/>
        </svg>
        Generar enlace para IA
      </button>
      <p className="pbc-content-editor__hint">Autoriza a la IA a leer el índice y extractos de este contenido, y a dejar una propuesta.</p>
      {active ? (
        <div>
          <label htmlFor={labelId}>Enlace temporal para {title}</label>
          <input id={labelId} type="text" readOnly value={active.url}
            spellCheck={false} autoComplete="off" onFocus={(e) => e.target.select()} style={{width:"100%"}} />
          <button type="button" className="pbc-btn pbc-btn--ghost" onClick={copy}>Copiar enlace</button>
          <p>Pegalo solo en el chat con el conector PyClass. Permite ver el índice, leer extractos de las lecciones y guardar una propuesta. No autoriza publicar, asignar ni ver notas.</p>
        </div>
      ) : null}
    </div>
    <ContentAiPastePanel client={client} contentId={contentId} title={title} units={units} lessonsByUnit={lessonsByUnit}
      onSaved={async (id) => { await refresh(); await open(id); }} />
    <details className="pbc-panel-card" id="propuestas-ia" open={rows.length > 0 || undefined}
      style={{marginBlock:"0.2rem",padding:"0.85rem",flex:"1 0 100%",order:1,boxSizing:"border-box",minWidth:0}}>
      <summary style={{cursor:"pointer"}}>Propuestas de IA para este contenido{rows.length ? ` (${rows.length})` : ""}</summary>
      <p>Revisá lo que preparó el asistente. Incorporar agrega unidades o ítems sin editar lo existente.</p>
      <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm"
        onClick={() => run(async () => { const err = await refresh(); if (err) throw err; setNotice("Propuestas actualizadas."); })}
        disabled={busy}>Actualizar propuestas</button>
      {" "}
      <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={revoke} disabled={busy}>Revocar enlace</button>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {rows.length ? (
        <ul>{rows.map((row) => <li key={row.id}>
          <button type="button" className="pbc-btn pbc-btn--ghost" disabled={busy}
            onClick={() => open(row.id)}>Revisar: {row.title}</button>
        </li>)}</ul>
      ) : <p>No hay propuestas pendientes.</p>}
      {preview ? (
        <section aria-label="Vista previa de la propuesta">
          <h2>{preview.title}</h2>
          {(preview.units ?? []).map((unit, ui) => <div key={ui}>
            <h3>{unit.title}</h3>
            {unit.lessons.map((lesson,li) => <details key={li}>
              <summary>{lesson.title}</summary>
              {lesson.items.map((item,mi) => <div key={mi}>
                <h4>{item.title} · {labels[item.kind] ?? item.kind}</h4>
                <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{item.text}</pre>
              </div>)}
            </details>)}
          </div>)}
          {(preview.add_to_lessons ?? []).map((group) => <details key={group.lesson_ref}>
            <summary>Agregar a la lección: {group.lesson_title}</summary>
            {group.items.map((item,mi) => <div key={mi}>
              <h4>{item.title} · {labels[item.kind] ?? item.kind}</h4>
              <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{item.text}</pre>
            </div>)}
          </details>)}
          {!canApply ? <p>Para incorporar la propuesta, este contenido debe ser privado y estar en borrador.</p> : null}
          {confirmApply ? <p>Se agregarán elementos a «{title}». No se tocará lo anterior.</p> : null}
          {canApply && (confirmApply
            ? <button type="button" className="pbc-btn pbc-btn--primary" onClick={apply} disabled={busy}>Confirmar incorporación</button>
            : <button type="button" className="pbc-btn pbc-btn--primary" onClick={() => setConfirmApply(true)} disabled={busy}>Incorporar propuesta</button>)}
          {" "}
          <button type="button" className="pbc-btn pbc-btn--ghost" onClick={discard} disabled={busy}>Descartar propuesta</button>
          {" "}
          <button type="button" className="pbc-btn pbc-btn--ghost"
            onClick={() => {setPreview(null);setSelected(null);setConfirmApply(false);}} disabled={busy}>Cerrar vista previa</button>
        </section>
      ) : null}
    </details>
  </>);
}
