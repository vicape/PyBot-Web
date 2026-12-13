import { lazy, Suspense, useEffect, useState } from "react";
import { parseContentMediaRef, resolveContentMediaUrl } from "../content-editor/contentMedia.js";
import { fetchAdminAcademicDetail, fetchAdminAcademicPage } from "../../platform/adminApi.js";

const AssignedLessonViewer = lazy(() => import("../content-editor/AssignedLessonViewer.jsx"));
const labels = {
  courses: "Cursos", contents: "Contenidos", rubrics: "Rúbricas", units: "Unidades",
  lessons: "Lecciones e ítems de unidad", items: "Ítems y materiales", blocks: "Bloques de la lección",
  activities: "Actividades", activityRubrics: "Rúbrica de la actividad", activityCriteria: "Criterios",
  activityLevels: "Niveles", templateCriteria: "Criterios", templateLevels: "Niveles",
};

function Fold({ title, children }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{title}</summary>
      {open ? children : null}
    </details>
  );
}


function MaterialLink({ content }) {
  const raw = [content?.url, content?.src, content?.fileUrl, content?.videoUrl, content?.href]
    .find((value) => typeof value === "string" && (parseContentMediaRef(value) || /^https:\/\//i.test(value)));
  const privateRef = parseContentMediaRef(raw);
  const [resolved, setResolved] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  if (!raw) return null;
  const href = privateRef ? resolved : raw;
  if (href) return <a href={href} target="_blank" rel="noopener noreferrer">Abrir material</a>;
  const resolve = async () => {
    setLoading(true);
    setError(false);
    try {
      const url = await resolveContentMediaUrl(raw);
      if (!/^https:\/\//i.test(url)) throw new Error("unavailable");
      setResolved(url);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };
  return (
    <p>
      <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" disabled={loading} onClick={resolve}>
        {loading ? "Preparando material…" : "Preparar enlace al material"}
      </button>
      {error ? <span role="alert"> El archivo no está disponible.</span> : null}
    </p>
  );
}

function Detail({ kind, id }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let live = true;
    fetchAdminAcademicDetail(kind, id).then(
      (value) => { if (live) setResult(value); },
      () => { if (live) setResult({ error: "No se pudo cargar el detalle." }); },
    );
    return () => { live = false; };
  }, [kind, id]);

  if (!result) return <p role="status">Cargando detalle…</p>;
  if (result.error) return <p role="alert" className="pbc-alert pbc-alert--error">{result.error}</p>;
  const data = result.row;
  const content = data.document_json ?? data.content?.document_json ?? data.content?.document;
  const blocks = Array.isArray(content) ? content : content?.blocks;
  const fields = [
    ["Contenido", kind === "item" ? data.content : blocks?.length ? null : data.document_json ?? data.content],
    ["Configuración", data.config], ["Código inicial", data.starter_code],
    ["Lección PyBot", data.pybot_lesson_id], ["Puntaje máximo", data.max_points],
  ].filter(([, value]) => value !== undefined && value !== null && value !== "");
  return (
    <>
      {blocks?.length ? (
        <Suspense fallback={<p role="status">Abriendo documento…</p>}>
          <AssignedLessonViewer lessonId={id} initialContent={blocks} />
        </Suspense>
      ) : null}
      {kind === "item" ? <MaterialLink content={data.content} /> : null}
      {fields.map(([label, value]) => (
        <div key={label}>
          <strong>{label}</strong>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {typeof value === "object" ? JSON.stringify(value, null, 2) : String(value)}
          </pre>
        </div>
      ))}
      {!fields.length && !blocks?.length ? <p>Sin detalle registrado.</p> : null}
    </>
  );
}

function AcademicRow({ section, row, orgById }) {
  const title = row.title || row.name || (section === "activityRubrics" ? "Rúbrica" : "Sin título");
  const meta = [
    row.owner_name && `Propietario: ${row.owner_name}`,
    section === "courses" && (row.org_id ? orgById?.get(row.org_id)?.name || row.org_id : "Curso personal"),
    row.status, row.visibility, row.item_type || row.type || row.block_type,
    row.scoring_mode === "points" ? "Por puntos" : row.scoring_mode === "qualitative" ? "Cualitativa" : null,
    row.points != null ? `${row.points} puntos` : row.max_points != null ? `Máximo: ${row.max_points}` : null,
  ].filter(Boolean).join(" · ");
  const nested = {
    courses: ["activities"], contents: ["units"], units: ["lessons"], lessons: ["items", "blocks"],
    activities: ["activityRubrics"], activityRubrics: ["activityCriteria"],
    activityCriteria: ["activityLevels"], rubrics: ["templateCriteria"], templateCriteria: ["templateLevels"],
  }[section] || [];
  const detail = { lessons: "lesson", items: "item", blocks: "block", activities: "activity" }[section];

  return (
    <li style={{ marginBlock: "0.5rem" }}>
      <strong>{title}</strong>
      {meta ? <div>{meta}</div> : null}
      {row.description || row.descriptor ? <div>{row.description || row.descriptor}</div> : null}
      {detail ? <Fold title="Ver detalle"><Detail kind={detail} id={row.id} /></Fold> : null}
      {nested.map((part) => (
        <Fold key={part} title={labels[part]}><AcademicList section={part} parentId={row.id} /></Fold>
      ))}
    </li>
  );
}

function AcademicList({ section, parentId = null, orgById }) {
  const [rows, setRows] = useState([]);
  const [next, setNext] = useState(null);
  const [request, setRequest] = useState({ cursor: null });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    fetchAdminAcademicPage(section, { parentId, cursor: request.cursor }).then(
      (result) => {
        if (!live) return;
        setLoading(false);
        setError(result.error);
        if (!result.error) {
          setRows((previous) => request.cursor ? [...previous, ...result.rows] : result.rows);
          setNext(result.nextCursor);
        }
      },
      () => {
        if (live) { setLoading(false); setError("No se pudo cargar la consulta académica."); }
      },
    );
    return () => { live = false; };
  }, [section, parentId, request]);
  const load = (cursor) => {
    setError(null);
    setLoading(true);
    setRequest({ cursor });
  };
  return (
    <div>
      {rows.length ? <ul>{rows.map((r) => <AcademicRow key={r.id} section={section} row={r} orgById={orgById} />)}</ul> : null}
      {!rows.length && !loading && !error ? <p>No hay registros.</p> : null}
      {loading ? <p role="status">Cargando…</p> : null}
      {error ? <p role="alert" className="pbc-alert pbc-alert--error">{error}</p> : null}
      {!loading && error ? (
        <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={() => load(request.cursor)}>Reintentar</button>
      ) : null}
      {!loading && !error && next ? (
        <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={() => load(next)}>Cargar más</button>
      ) : null}
    </div>
  );
}

export default function SuperAdminAcademicReadPanel({ section, orgById }) {
  return (
    <section aria-label={`Consulta: ${labels[section]}`}>
      <h2>{labels[section]} · Solo lectura</h2>
      <AcademicList key={section} section={section} orgById={orgById} />
    </section>
  );
}
