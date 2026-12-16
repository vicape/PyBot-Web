import { listAssignedProgressTypes } from "../../platform/assignedProgressMetrics.js";

export default function AssignedProgressByType({ byType }) {
  const rows = listAssignedProgressTypes(byType);
  if (!rows.length) return null;

  return (
    <details className="pbc-type-progress">
      <summary>Avance por tipo de contenido</summary>
      <ul className="pbc-type-progress__list">
        {rows.map(({ id, label, metric }) => {
          const { percent } = metric;
          return (
            <li key={id} className="pbc-type-progress__row">
              <span>{label}</span>
              <strong>{metric.completed}/{metric.total} · {percent}%</strong>
              <span className="pbc-type-progress__track" aria-hidden="true">
                <span style={{ width: `${percent}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
