import { useEffect, useState } from "react";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import { fetchAdminAcademicEdit, saveAdminAcademicEdit } from "../../platform/adminApi.js";
import { changedAcademicFields } from "../../platform/adminAcademicEdit.js";
import { isSafeLessonLink, resolveContentMediaUrl } from "../content-editor/contentMedia.js";
import { pybotContentSchema, pybotDictionary } from "../content-editor/pybotContentSchema.jsx";
import "@blocknote/mantine/style.css";
import "../../styles/lesson-blocknote.css";

const textLabels = { title:"Título o nombre", description:"Descripción", body:"Texto", starterCode:"Código inicial" };

function DocumentEdit({ document, onChange, disabled }) {
  const editor = useCreateBlockNote({
    schema: pybotContentSchema,
    initialContent: Array.isArray(document) && document.length ? document : undefined,
    dictionary: pybotDictionary,
    trailingBlock: false,
    animations: false,
    links: { isValidLink: isSafeLessonLink },
    resolveFileUrl: resolveContentMediaUrl,
  });
  return (
    <div className="pbc-lesson-doc">
      <h4>Documento</h4>
      <BlockNoteView
        editor={editor}
        editable={!disabled}
        filePanel={false}
        comments={false}
        onChange={() => onChange(editor.document)}
      />
    </div>
  );
}

export default function AdminAcademicEditForm({ section, id, onSaved }) {
  const [original, setOriginal] = useState(null);
  const [draft, setDraft] = useState({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    fetchAdminAcademicEdit(section, id).then(
      (result) => { if (live) { setOriginal(result.fields); setError(result.error || ""); } },
      () => { if (live) setError("No se pudo cargar la edición."); },
    );
    return () => { live = false; };
  }, [section, id, reload]);

  const change = (key, value) => {
    setSaved(false);
    setDraft((values) => ({ ...values, [key]: value }));
  };
  const changes = original ? changedAcademicFields(original, draft) : {};
  const submit = async (e) => {
    e.preventDefault();
    if (!original || !Object.keys(changes).length || saving) return;
    setError("");
    setSaving(true);
    try {
      const result = await saveAdminAcademicEdit(section, id, original, changes);
      if (result.error) {
        setError(result.error);
        return;
      }
      setOriginal(result.fields);
      setDraft({});
      setSaved(true);
      onSaved?.(result.fields);
    } catch {
      setError("No se pudo confirmar el guardado.");
    } finally {
      setSaving(false);
    }
  };
  if (!original && !error) return <p role="status">Cargando edición…</p>;
  return (
    <form onSubmit={submit} className="pbc-admin__creator-edit">
      <p>Los cambios se guardan en el recurso original. Conservan el propietario, la visibilidad y las asignaciones.</p>
      {error ? <p role="alert" className="pbc-alert pbc-alert--error">{error}</p> : null}
      {saved ? <p role="status">Cambios guardados.</p> : null}
      {original ? Object.entries(original).filter(([key]) => key !== "document").map(([key, value]) => (
        <label key={key} style={{ display:"block", marginBlock:"0.5rem" }}>
          {textLabels[key]}
          {key === "title" ? (
            <input className="pbc-input" maxLength={180} disabled={saving} value={draft[key] ?? value ?? ""} onChange={(e) => change(key,e.target.value)} />
          ) : (
            <textarea className="pbc-input" rows={3} maxLength={32000} disabled={saving} value={draft[key] ?? value ?? ""} onChange={(e) => change(key,e.target.value)} />
          )}
        </label>
      )) : null}
      {original && Object.hasOwn(original,"document") ? (
        <DocumentEdit key={`${id}-${reload}`} document={original.document} onChange={(value) => change("document",value)} disabled={saving} />
      ) : null}
      {original ? <button type="submit" className="pbc-btn pbc-btn--primary" disabled={saving || !Object.keys(changes).length}>
        {saving ? "Guardando…" : "Guardar cambios"}
      </button> : null}
      {error ? <button type="button" className="pbc-btn pbc-btn--ghost" disabled={saving} onClick={() => {
        setOriginal(null); setError(""); setDraft({}); setReload((n) => n + 1);
      }}>Volver a cargar</button> : null}
    </form>
  );
}
