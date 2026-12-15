import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useRequireSession } from "../platform/useRequireSession.js";

export const aiDraftsEnabled = import.meta.env.VITE_PYCLASS_AI_DRAFTS === "true";
const path = "/dashboard/ai-drafts";
const kind = { material: "Material", example: "Ejemplo", exercise: "Ejercicio", assignment: "Trabajo" };

function DraftPreview({ draft }) {
  return (
    <>
      <h2>{draft.title}</h2>
      {draft.course && <p><strong>Curso personal:</strong> {draft.course.title}</p>}
      {draft.materials?.map((item, i) => (
        <details key={i}>
          <summary>{kind[item.kind]}: {item.title}</summary>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.text}</p>
        </details>
      ))}
      {draft.rubrics?.map((rubric, i) => (
        <details key={i}>
          <summary>Rúbrica: {rubric.name} ({rubric.scoring_mode === "points" ? "por puntos" : "cualitativa"})</summary>
          {rubric.description && <p>{rubric.description}</p>}
          {rubric.criteria.map((criterion, j) => (
            <div key={j}>
              <h3>{criterion.name}</h3>
              {criterion.description && <p>{criterion.description}</p>}
              <ul>{criterion.levels.map((level, k) => (
                <li key={k}>
                  <strong>{level.name}</strong>{level.points != null && ` (${level.points} puntos)`}: {level.descriptor}
                </li>
              ))}</ul>
            </div>
          ))}
        </details>
      ))}
    </>
  );
}

export default function AiDraftsPage() {
  const { user, loading, supabase } = useRequireSession(path);
  const [drafts, setDrafts] = useState([]);
  const [keys, setKeys] = useState([]);
  const [selected, setSelected] = useState(null);
  const [label, setLabel] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    const [d, k] = await Promise.all([
      supabase.rpc("pyclass_ai_list_drafts"),
      supabase.rpc("pyclass_ai_list_keys"),
    ]);
    if (d.error || k.error) throw new Error("load");
    setDrafts(d.data ?? []);
    setKeys(k.data ?? []);
  }, [supabase]);

  const run = useCallback(async (action) => {
    setBusy(true); setFailed(false); setNotice("");
    try { await action(); }
    catch { setFailed(true); setNotice("No se pudo completar la acción. Probá de nuevo."); }
    finally { setBusy(false); }
  }, []);

  useEffect(() => { if (user && supabase) void run(refresh); }, [user, supabase, run, refresh]);
  if (loading) return <main className="dash-root"><p>Cargando…</p></main>;
  if (!user || !supabase) return null;

  const call = async (name, params) => {
    const { data, error } = await supabase.rpc(name, params);
    if (error || data == null || data === false) throw new Error(name);
    return data;
  };

  return (
    <main className="dash-root" style={{ maxWidth: 920, margin: "auto", padding: "1rem", overflowWrap: "anywhere" }}>
      <Link className="auth-link" to="/dashboard/classes">Volver a Cursos</Link>
      <h1>Borradores de IA</h1>
      <p>Revisá lo que preparó tu asistente. Nada se asigna ni se comparte al importar.</p>
      {notice && <p role={failed ? "alert" : "status"}>{notice}</p>}
      <button type="button" className="pbc-btn pbc-btn--ghost" disabled={busy} onClick={() => run(refresh)}>Actualizar</button>
      <div style={{ display: "grid", gap: "0.75rem" }}>
        {drafts.map((entry) => (
          <section key={entry.id} style={{ border: "1px solid currentColor", borderRadius: 8, padding: "0.75rem" }}>
            <button type="button" className="pbc-btn pbc-btn--ghost" disabled={busy} onClick={() => run(async () => {
              setSelected({ id: entry.id, data: await call("pyclass_ai_read_draft", { p_draft_id: entry.id }) });
            })}>{entry.title}</button>
            <p>{entry.imported?.discarded ? "Descartado" : entry.imported ? "Importado" : "Pendiente de revisar"}</p>
            {entry.imported?.course_id && <p><Link to={`/dashboard/classes/${entry.imported.course_id}`}>Abrir curso personal</Link></p>}
            {entry.imported?.content_id && <p><Link to={`/dashboard/content/${entry.imported.content_id}`}>Abrir contenido privado</Link></p>}
            {!!entry.imported?.rubric_ids?.length && <p><Link to="/dashboard/rubrics">Ver mis rúbricas</Link></p>}
            {selected?.id === entry.id && (
              <>
                <DraftPreview draft={selected.data} />
                {!entry.imported && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="pbc-btn" disabled={busy} onClick={() => run(async () => {
                    await call("pyclass_ai_import_draft", { p_draft_id: entry.id });
                    await refresh();
                    setNotice("Material importado. No se publicó ni se asignó nada.");
                  })}>Importar para editar</button>
                  <button type="button" className="pbc-btn pbc-btn--ghost" disabled={busy} onClick={() => run(async () => {
                    if (!window.confirm("¿Descartar este borrador?")) return;
                    await call("pyclass_ai_discard_draft", { p_draft_id: entry.id });
                    setSelected(null);
                    await refresh();
                  })}>Descartar</button>
                </div>}
              </>
            )}
          </section>
        ))}
      </div>
      {drafts.length >= 25 && (
        <button className="pbc-btn pbc-btn--ghost" type="button" disabled={busy} onClick={() => run(async () => {
          const more = await call("pyclass_ai_list_drafts", { p_before: drafts.at(-1).created_at });
          if (!more.length) setNotice("Ya estás viendo todos los borradores.");
          else setDrafts([...drafts, ...more]);
        })}>Ver borradores anteriores</button>
      )}
      {!busy && !failed && !drafts.length && <p>Todavía no hay borradores. Conectá un asistente para recibir el primero.</p>}
      <details style={{ marginTop: "1.5rem" }}>
        <summary>Conectar un asistente <span aria-label="Ayuda" title="La clave solo permite enviar borradores">ⓘ</span></summary>
        <p>Creá una clave por asistente. Vence a los 30 días y no permite leer cursos, alumnos ni notas.</p>
        <p>Si tu asistente acepta conectores MCP con encabezados, usá <code>{`${window.location.origin}/api/pyclass/v1/mcp`}</code>. Guardá la clave en la configuración segura del asistente, no en el chat.</p>
        <form onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const result = await call("pyclass_ai_create_key", { p_label: label });
            setToken(result.token); setLabel(""); await refresh();
          });
        }}>
          <label>Nombre del asistente <input required maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} /></label>{" "}
          <button className="pbc-btn" disabled={busy}>Crear clave</button>
        </form>
        {token && <p><label>Clave (solo se muestra ahora) <input readOnly value={token} onFocus={(e) => e.target.select()} /></label>{" "}
          <button type="button" className="pbc-btn pbc-btn--ghost" onClick={() => setToken("")}>Ocultar</button></p>}
        <ul>{keys.map((key) => (
          <li key={key.id}>{key.label} · vence {new Date(key.expires_at).toLocaleDateString("es-AR")}{" "}
            <button type="button" className="pbc-btn pbc-btn--ghost" disabled={busy} onClick={() => run(async () => {
              await call("pyclass_ai_revoke_key", { p_key_id: key.id }); setToken(""); await refresh();
            })} aria-label={`Revocar clave de ${key.label}`}>Revocar</button>
          </li>
        ))}</ul>
      </details>
    </main>
  );
}
