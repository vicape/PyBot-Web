import AssignedProgressBySection from "./AssignedProgressBySection.jsx";
import AssignedProgressByType from "./AssignedProgressByType.jsx";

export default function StudentAssignedProgressPanel({ metrics }) {
  if (!metrics) return <p className="auth-card__muted">El detalle de tu avance no está disponible.</p>;
  return (
    <details className="pbc-type-progress">
      <summary>Tu avance en esta actividad</summary>
      <dl className="auth-card__muted" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem 1.5rem" }}>
        {[
          ["Contenido habilitado", metrics.enabled],
          ["Obligatorio", metrics.required],
          ["Opcional", metrics.optional],
        ].map(([label, metric]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd style={{ margin: 0 }}><strong>
              {metric.percent === null ? "No aplica" : `${metric.completed}/${metric.total} · ${metric.percent}%`}
            </strong></dd>
          </div>
        ))}
      </dl>
      <AssignedProgressByType byType={metrics.byType} />
      <AssignedProgressBySection sections={metrics.sections} />
    </details>
  );
}
