import { lazy, Suspense, useEffect, useState } from "react";
import { t } from "../../i18n.js";
import { ContentOpenRow, ContentPath, useContentHeading } from "../content-editor/ContentPath.jsx";
import PbcIcon from "../pybotclass/PbcIcon.jsx";
import { parseContentMediaRef, resolveContentMediaUrl } from "../content-editor/contentMedia.js";
import { fetchAdminAcademicDetail, fetchAdminAcademicPage } from "../../platform/adminApi.js";

import { ACADEMIC_PREVIEW_MODES, academicPreviewMode, getAcademicVisibility, selectAdminActivityPreview } from "../../platform/adminAcademicPreview.js";

import { academicEditSpec } from "../../platform/adminAcademicEdit.js";

const CreatorEdit = lazy(() => import("./AdminAcademicEditForm.jsx"));
const SnapshotViewer = lazy(() => import("../content-editor/AssignedContentSnapshotViewer.jsx"));
const AssignedLessonViewer = lazy(() => import("../content-editor/AssignedLessonViewer.jsx"));
const labels = {
  institutions: "Instituciones", institutionCourses: "Cursos de la institución", community: "Comunidad",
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

function Detail({ kind, id, mode = "creator" }) {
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
  if (result.error) return <p role="alert" className="pbc-alert pbc-alert--error">{t("pcPathLoadError")}</p>;
  const data = result.row;
  const content = data.document_json ?? data.content?.document_json ?? data.content?.document;
  const blocks = Array.isArray(content) ? content : content?.blocks;
  const displayText = kind === "item"
    ? mode === "creator" ? data.content : data.content?.body ?? data.content?.instructions ?? data.content?.prompt
    : blocks?.length ? null : data.document_json ?? data.content;
  const fields = [
    ["Contenido", displayText], ["Código inicial", data.starter_code],
    ...(mode === "creator" ? [
      ["Configuración", data.config], ["Lección PyBot", data.pybot_lesson_id], ["Puntaje máximo", data.max_points],
    ] : []),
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

function StudentActivityPreview({ id }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let live = true;
    fetchAdminAcademicDetail("activityPreview", id).then(
      (value) => { if (live) setResult(value); },
      () => { if (live) setResult({ error: "No se pudo abrir la actividad." }); },
    );
    return () => { live = false; };
  }, [id]);
  if (!result) return <p role="status">Cargando actividad…</p>;
  if (result.error) return <p role="alert" className="pbc-alert pbc-alert--error">{result.error}</p>;
  const row = result.row;
  const preview = selectAdminActivityPreview(row);
  return (
    <div className="pbc-activity-lesson">
      <p className="auth-card__muted">Vista previa general. No representa las asignaciones personales de un alumno.</p>
      {preview.kind === "snapshot" ? (
        <Suspense fallback={<p role="status">Abriendo material asignado…</p>}>
          <SnapshotViewer key={id} snapshot={preview.snapshot} interactive={false} />
        </Suspense>
      ) : preview.kind === "lesson" ? (
        <Detail key={preview.id} kind="lesson" id={preview.id} mode="student" />
      ) : (
        <p>No hay material adjunto a esta actividad.</p>
      )}
      {row.starter_code ? (
        <div><strong>Código inicial</strong><pre style={{ whiteSpace: "pre-wrap" }}>{row.starter_code}</pre></div>
      ) : null}
    </div>
  );
}

function AcademicRow({ section: querySection, row, orgById, mode, courseCatalog = false, catalogCards = false, onBrowse }) {
  const section = querySection === "community" ? "contents" : querySection === "institutionCourses" ? "courses" : querySection;
  const [edited, setEdited] = useState(null);
  const [revision, setRevision] = useState(0);
  const title = edited?.title || edited?.name || row.title || row.name || (section === "activityRubrics" ? "Rúbrica" : "Sin título");
  const rowDescription = edited && Object.hasOwn(edited,"description") ? edited.description : row.description || row.descriptor;
  const meta = [
    mode === "creator" && row.owner_name && `Propietario: ${row.owner_name}`,
    section === "courses" && (row.org_id ? orgById?.get(row.org_id)?.name || row.org_id : "Curso personal"),
    section === "contents" && mode === "visitor" ? getAcademicVisibility(row) : null,
    mode === "creator" ? row.status : null, mode === "creator" ? row.visibility : null, row.item_type || row.type || row.block_type,
    row.scoring_mode === "points" ? "Por puntos" : row.scoring_mode === "qualitative" ? "Cualitativa" : null,
    row.points != null ? `${row.points} puntos` : row.max_points != null ? `Máximo: ${row.max_points}` : null,
  ].filter(Boolean).join(" · ");
  const nested = {
    institutions: ["institutionCourses"], courses: ["activities"], contents: ["units"], units: ["lessons"], lessons: ["items", "blocks"],
    activities: ["activityRubrics"], activityRubrics: ["activityCriteria"],
    activityCriteria: ["activityLevels"], rubrics: ["templateCriteria"], templateCriteria: ["templateLevels"],
  }[section] || [];
  const detail = { lessons: "lesson", items: "item", blocks: "block", activities: "activity" }[section];

  const browse = onBrowse ? () => onBrowse({ section, row, title }) : null;
  if (browse && !catalogCards) {
    return <li><ContentOpenRow title={title} description={rowDescription} onOpen={browse} /></li>;
  }

  if (courseCatalog || catalogCards) {
    const institution = row.org_id ? orgById?.get(row.org_id)?.name : null;
    return (
      <li className="pbc-course-card pbc-course-card--catalog">
        <div className="pbc-course-card__body">
          <div className="pbc-course-card__lead">
            <span className="pbc-course-card__icon" aria-hidden><PbcIcon name={{ institutions: "institution", contents: "content", rubrics: "rubrics" }[section] || "course"} size={20} /></span>
            <div className="pbc-course-card__identity">
              <h3 className="pbc-course-card__title">{title}</h3>
              <p className="pbc-course-card__meta">
                {t(section === "institutions" ? "pcCatalogCreatedBy" : "pcCourseAuthor")}: <strong>{row.author_name || t("pcCourseAuthorUnavailable")}</strong>
              </p>
              {institution ? <p className="pbc-course-card__meta">{institution}</p> : null}
              {catalogCards && section === "contents" ? <p className="pbc-course-card__meta">{getAcademicVisibility(row)}</p> : null}
              {catalogCards && rowDescription ? <p className="pbc-course-card__meta">{rowDescription}</p> : null}
            </div>
          </div>
          {browse ? (
            <button type="button" className="pbc-btn pbc-btn--ghost pbc-content-path__back" onClick={browse}
              aria-label={`${t("pcOpen")} ${title}`}>
              {t("pcOpen")} <span aria-hidden="true">›</span>
            </button>
          ) : (
            <>
          {mode === "creator" && academicEditSpec(section) ? (
            <Fold title="Editar original">
              <Suspense fallback={<p role="status">Abriendo edición…</p>}>
                <CreatorEdit section={section} id={row.id} onSaved={setEdited} />
              </Suspense>
            </Fold>
          ) : null}
          {nested.map((part) => (
            <Fold key={part} title={section === "courses" ? t("pcOpenCourse") : labels[part]}>
              <AcademicList
                section={part}
                parentId={row.id}
                mode={mode}
                catalogCards={part === "institutionCourses"}
              />
            </Fold>
          ))}
            </>
          )}
        </div>
      </li>
    );
  }
  return (
    <li style={{ marginBlock: "0.5rem" }}>
      <strong>{title}</strong>
      {meta ? <div>{meta}</div> : null}
      {rowDescription ? <div>{rowDescription}</div> : null}
      {mode === "creator" && academicEditSpec(section) ? (
        <Fold title="Editar original">
          <Suspense fallback={<p role="status">Abriendo edición…</p>}>
            <CreatorEdit section={section} id={row.id} onSaved={(fields) => { setEdited(fields); setRevision((n) => n+1); }} />
          </Suspense>
        </Fold>
      ) : null}
      {section === "activities" && mode === "student" ? (
        <Fold title="Abrir como alumno"><StudentActivityPreview id={row.id} /></Fold>
      ) : detail ? (
        <Fold title={mode === "creator" ? "Ver detalle" : "Abrir material"}><Detail key={revision} kind={detail} id={row.id} mode={mode} /></Fold>
      ) : null}
      {nested.map((part) => (
        <Fold key={part} title={labels[part]}><AcademicList section={part} parentId={row.id} mode={mode} /></Fold>
      ))}
    </li>
  );
}

function AcademicList({ section, parentId = null, orgById, mode, courseCatalog = false, catalogCards = false, authorId = null, onBrowse, overrides }) {
  const [rows, setRows] = useState([]);
  const [next, setNext] = useState(null);
  const [request, setRequest] = useState({ cursor: null });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    fetchAdminAcademicPage(section, { parentId, cursor: request.cursor, authorId }).then(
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
  }, [section, parentId, request, authorId]);
  const load = (cursor) => {
    setError(null);
    setLoading(true);
    setRequest({ cursor });
  };
  return (
    <div>
      {rows.length ? (
        <ul className={courseCatalog || catalogCards ? "pbc-course-grid pbc-course-catalog-grid" : onBrowse ? "pbc-content-level-list" : undefined}>
          {rows.map((r) => <AcademicRow key={r.id} section={section} row={overrides?.[r.id] ? { ...r, ...overrides[r.id] } : r} orgById={orgById} mode={mode} courseCatalog={courseCatalog} catalogCards={catalogCards} onBrowse={onBrowse} />)}
        </ul>
      ) : null}
      {!rows.length && !loading && !error ? <p>No hay registros.</p> : null}
      {loading ? <p role="status">Cargando…</p> : null}
      {error ? <p role="alert" className="pbc-alert pbc-alert--error">{t("pcPathLoadError")}</p> : null}
      {!loading && error ? (
        <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={() => load(request.cursor)}>Reintentar</button>
      ) : null}
      {!loading && !error && next ? (
        <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={() => load(next)}>Cargar más</button>
      ) : null}
    </div>
  );
}

function ResourceScreen({ item, mode, onBrowse, onChange, overrides }) {
  const { row, section } = item;
  const [revision, setRevision] = useState(0);
  const childGroups = {
    contents: [["units", t("pcPathUnits")]],
    units: [["lessons", t("pcPathLessons")]],
    lessons: [["items", t("pcPathMaterials")], ["blocks", labels.blocks]],
  }[section] || [];
  const detail = { lessons: "lesson", items: "item", blocks: "block" }[section];
  return (
    <>
      {mode === "creator" && academicEditSpec(section) ? (
        <Fold title="Editar original">
          <Suspense fallback={<p role="status">{t("pcLoadingGeneric")}</p>}>
            <CreatorEdit section={section} id={row.id} onSaved={(fields) => {
              setRevision((n) => n + 1);
              onChange(fields);
            }} />
          </Suspense>
        </Fold>
      ) : null}
      {detail ? <Detail kind={detail} id={row.id} mode={mode} key={revision} /> : null}
      {childGroups.map(([part, label]) => (
        <section key={part} className="pbc-content-level-section" aria-label={label}>
          <h3>{label}</h3>
          <AcademicList section={part} parentId={row.id} mode={mode} onBrowse={onBrowse} overrides={overrides} />
        </section>
      ))}
    </>
  );
}

function ContentCatalogBrowser({ section, mode, title, authorId }) {
  const [trail, setTrail] = useState([]);
  const [overrides, setOverrides] = useState({});
  const current = trail.at(-1);
  const headingRef = useContentHeading(current?.row.id || "catalog");
  const open = (entry) => setTrail((prev) => [...prev, entry]);
  const back = () => setTrail((prev) => prev.slice(0, -1));
  return (
    <>
      <div hidden={Boolean(current)}>
        <h3 tabIndex={-1} ref={!current ? headingRef : null} className="pbc-visually-hidden">{title}</h3>
        <AcademicList section={section} mode={mode} catalogCards authorId={authorId} onBrowse={open} overrides={overrides} />
      </div>
      {trail.map((item, index) => (
        <div key={item.row.id} hidden={index !== trail.length - 1}>
          <ContentPath title={item.title} parents={[title, ...trail.slice(0, index).map((entry) => entry.title)]}
            onBack={back} backLabel={item.section === "lessons" ? t("pcPathBackUnit") : item.section === "units" ? t("pcPathBackUnits") : t("pcBack")}
            headingRef={index === trail.length - 1 ? headingRef : null} />
          <ResourceScreen item={item} mode={mode} onBrowse={open} overrides={overrides} onChange={(fields) => {
            const changes = { title: fields.title, description: fields.description };
            const patch = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
            setOverrides((previous) => ({ ...previous, [item.row.id]: { ...previous[item.row.id], ...patch } }));
            setTrail((prev) => prev.map((entry) => entry.row.id === item.row.id
              ? { ...entry, title: fields.title || entry.title, row: { ...entry.row, ...patch } } : entry));
          }} />
        </div>
      ))}
    </>
  );
}

export default function SuperAdminAcademicReadPanel({ section, orgById, mode, onMode, courseCatalog = false, catalogTitle = null, authorId = null }) {
  const selected = academicPreviewMode(mode);
  const title = catalogTitle || (courseCatalog ? t("pcAllCoursesCatalog") : null);
  return (
    <section className={title ? "pbc-courses-section" : undefined} aria-label={title || `Consulta: ${labels[section]}`}>
      {title ? (
        <h2 className="pbc-section-head__title">{title}</h2>
      ) : (
        <h2>{labels[section]} · {selected === "creator" ? "Edición supervisada" : "Solo lectura"}</h2>
      )}
      <div className="pbc-filter-tabs" role="group" aria-label="Ver como">
        {Object.entries(ACADEMIC_PREVIEW_MODES).map(([id, view]) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === selected}
            onClick={() => onMode(id)}
            className={`pbc-filter-tab${id === selected ? " pbc-filter-tab--active" : ""}`}
          >
            {view.label}
          </button>
        ))}
      </div>
      <p className="auth-card__muted">{ACADEMIC_PREVIEW_MODES[selected].description}</p>
      {catalogTitle && (section === "contents" || section === "community") ? (
        <ContentCatalogBrowser key={`${section}-${authorId || "all"}`} section={section} mode={selected} title={title} authorId={authorId} />
      ) : (
      <AcademicList
        key={`${section}-${selected}-${authorId || "all"}`}
        section={section}
        orgById={orgById}
        mode={selected}
        courseCatalog={courseCatalog}
        catalogCards={Boolean(catalogTitle)}
        authorId={authorId}
      />
      )}
    </section>
  );
}
