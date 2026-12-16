function Totals({metrics}){
  const show=(m)=>m.total ? `${m.completed}/${m.total} · ${m.percent}%` : "No aplica";
  return <dl className="auth-card__muted" style={{display:"flex",gap:"0.5rem 1rem",flexWrap:"wrap"}}>
    {[["Habilitado",metrics.enabled],["Obligatorio",metrics.required],["Opcional",metrics.optional]].map(([label,value])=>
      <div key={label}><dt>{label}</dt><dd style={{margin:0}}>{show(value)}</dd></div>)}
  </dl>;
}
export default function AssignedProgressBySection({sections}){
  if(!sections?.length)return null;
  return <details className="pbc-section-progress">
    <summary>Avance por unidad y lección</summary>
    <p>Cuenta solo lo habilitado en esta actividad.</p>
    <ul>{sections.map(unit=><li key={unit.id} data-level="unit">
      <strong style={{overflowWrap:"anywhere"}}>{unit.title}</strong>
      <Totals metrics={unit.metrics}/>
      <ul>{unit.lessons.map(lesson=><li key={lesson.id} data-level="lesson">
        <strong style={{overflowWrap:"anywhere"}}>{lesson.title}</strong><Totals metrics={lesson.metrics}/>
      </li>)}</ul>
    </li>)}</ul>
  </details>;
}
