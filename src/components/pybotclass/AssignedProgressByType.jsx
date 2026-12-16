const DISPLAY_TYPES = [
  ["material", "Lecturas"], ["video", "Videos"], ["exercise", "Ejercicios"],
  ["assignment", "Trabajos"], ["quiz", "Cuestionarios"], ["assessment", "Evaluaciones"],
  ["example", "Ejemplos"],
];

export default function AssignedProgressByType({ byType }) {
  if (!byType) return null;
  const known = new Set(DISPLAY_TYPES.map(([id]) => id));
  const rows = DISPLAY_TYPES.map(([id, label]) => ({
    id, label, metric: Object.hasOwn(byType, id) ? byType[id] : null,
  })).filter(({ metric }) => metric?.total > 0);
  const other = { completed: 0, total: 0 };
  for (const [id, metric] of Object.entries(byType)) {
    if (known.has(id)) continue;
    other.completed += metric.completed;
    other.total += metric.total;
  }
  if (other.total > 0) {
    rows.push({ id: "other", label: "Otros recursos", metric: {
      ...other, percent: Math.round(other.completed * 1000 / other.total) / 10,
    } });
  }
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
