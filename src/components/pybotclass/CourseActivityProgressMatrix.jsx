import { useEffect, useMemo, useState } from "react";
import { fetchActivityProgressAudience } from "../../platform/activityAudience.js";
import { listSnapshotItems } from "../../platform/activityItemProgress.js";
import { indexMatrixProgress, resolveAssignedMatrixCell } from "../../platform/assignedProgressMatrix.js";
import { buildAssignedMatrixPageCsv } from "../../platform/assignedMatrixCsv.js";
import { downloadAssignedProgressCsv } from "../../platform/assignedProgressCsv.js";

const MAX_COLUMNS = 5;
const PAGE_SIZE = 25;
const CELL_LABEL = {
  loading: "Comprobando…",
  unavailable: "No disponible",
  unassigned: "No asignado",
  not_applicable: "Sin ítems",
};
const forSearch = (str) => String(str ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

export default function CourseActivityProgressMatrix({ courseId, courseTitle, consultedAt, verifiedOverview = false, activities, students, progressRows, onOpenDetail }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(() => activities.slice(0, 3).map(activity => activity.id));
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [scopeResult, setScopeResult] = useState(null);
  const selectedKey = selected.join(",");
  const displayColumns = useMemo(() => selected.map(id => activities.find(activity => activity.id === id))
    .filter(Boolean).map(activity => ({ ...activity, items: listSnapshotItems(activity.content_snapshot) })), [selected, activities]);

  useEffect(() => {
    if (!open || !selected.length) return;
    const token = { courseId, selectedKey };
    let active = true;
    setScopeResult({ token, values: new Map() });
    for (const id of selected) {
      fetchActivityProgressAudience(courseId, id).then((scope) => {
        if (active) setScopeResult((old) => old?.token === token
          ? { token, values: new Map(old.values).set(id, scope) } : old);
      });
    }
    return () => { active = false; };
  }, [open, courseId, selected, selectedKey]);

  const scopes = scopeResult?.token.courseId === courseId && scopeResult?.token.selectedKey === selectedKey
    ? scopeResult.values : null;
  const progress = useMemo(() => open
    ? indexMatrixProgress(progressRows, new Set(selected)) : null, [open, progressRows, selected]);
  const matching = useMemo(() => open
    ? students.filter(student => forSearch(student.name).includes(forSearch(filter.trim()))) : [], [open, students, filter]);
  const lastPage = Math.max(0, Math.ceil(matching.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  const visibleStudents = matching.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  const rows = visibleStudents.map(student => ({
    student,
    cells: displayColumns.map(activity => resolveAssignedMatrixCell({
      activityId: activity.id, studentId: student.user_id, snapshotItems: activity.items,
      audience: scopes?.get(activity.id), progress,
    })),
  }));
  const exportReady = verifiedOverview && displayColumns.length > 0 && rows.length > 0
    && rows.every(({ cells }) => cells.every(cell => cell.state !== "loading" && cell.state !== "unavailable"));
  const downloadVisiblePage = () => {
    if (!exportReady) return;
    const now = new Date();
    downloadAssignedProgressCsv(buildAssignedMatrixPageCsv({
      courseTitle, columns: displayColumns, rows, currentPage, pageCount: lastPage + 1,
      consultedAt, generatedAt: now, verifiedOverview,
    }), now, "pyclass-matriz-pagina");
  };

  return (
    <details className="pbc-activity-matrix" onToggle={event => { setOpen(event.currentTarget.open); if (!event.currentTarget.open) setScopeResult(null); }}>
      <summary>Matriz de avance por actividad</summary>
      {open ? <div className="pbc-stack">
        <p className="auth-card__muted">Compará el avance del contenido habilitado en hasta cinco actividades.</p>
        <div className="pbc-form-grid">
          <label>
            Buscar alumno
            <input className="auth-org-input auth-org-input--block" value={filter} onChange={event => {
              setFilter(event.target.value);
              setPage(0);
            }} />
          </label>
          <label>
            Agregar actividad
            <select className="auth-org-input auth-org-input--block" value="" disabled={selected.length >= MAX_COLUMNS}
              onChange={event => {
                const id = event.target.value;
                if (id) setSelected(current => current.length < MAX_COLUMNS && !current.includes(id) ? [...current, id] : current);
              }}>
              <option value="">Elegir…</option>
              {activities.filter(activity => !selected.includes(activity.id))
                .map(activity => <option key={activity.id} value={activity.id}>{activity.title}</option>)}
            </select>
          </label>
        </div>
        <ul className="pbc-activity-matrix__columns" aria-label="Actividades seleccionadas">
          {displayColumns.map(activity => <li key={activity.id}>
            <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm"
              aria-label={`Quitar ${activity.title}`}
              onClick={() => setSelected(current => current.filter(id => id !== activity.id))}>
              {activity.title} <span aria-hidden="true">×</span>
            </button>
          </li>)}
        </ul>
        {!displayColumns.length ? <p>Agregá una actividad para comparar.</p> : !visibleStudents.length ? (
          <p>No se encontraron alumnos.</p>
        ) : <>
          {verifiedOverview ? <div className="pbc-activity-matrix__columns">
            <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm"
              disabled={!exportReady} onClick={downloadVisiblePage}>
              Descargar esta página (CSV)
            </button>
            <span className="auth-card__muted">{exportReady
              ? "Solo las actividades y alumnos visibles en esta página. No incluye notas."
              : "La descarga se habilita cuando se verifican los datos de toda la página."}</span>
          </div> : null}
          <div className="pbc-table-wrap pbc-activity-matrix__scroll" tabIndex={0} role="region" aria-label="Matriz de avance">
            <table className="pbc-table pbc-activity-matrix__table">
              <caption>Contenido habilitado completado por alumno y actividad</caption>
              <thead><tr>
                <th scope="col">Alumno</th>
                {displayColumns.map(activity => <th key={activity.id} scope="col">{activity.title}</th>)}
              </tr></thead>
              <tbody>
                {rows.map(({ student, cells }) => <tr key={student.user_id}>
                  <th scope="row">{student.name}</th>
                  {displayColumns.map((activity, i) => {
                    const cell = cells[i];
                    return <td key={activity.id}>{cell.state !== "available" ? CELL_LABEL[cell.state] : (
                      <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm"
                        aria-label={`Ver detalle de ${student.name} en ${activity.title}: ${cell.completed} de ${cell.total}, ${cell.percent}%`}
                        onClick={() => onOpenDetail(activity.id, student.user_id)}>
                        {cell.completed}/{cell.total} · {cell.percent}%
                      </button>
                    )}</td>;
                  })}
                </tr>)}
              </tbody>
            </table>
          </div>
          {lastPage > 0 ? <div className="pbc-activity-matrix__columns">
            <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}>Anterior</button>
            <span>Página {currentPage + 1} de {lastPage + 1}</span>
            <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" disabled={currentPage === lastPage}
              onClick={() => setPage(currentPage + 1)}>Siguiente</button>
          </div> : null}
        </>}
      </div> : null}
    </details>
  );
}
