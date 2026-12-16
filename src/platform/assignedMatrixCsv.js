import { spreadsheetCell, studentLabel } from "./assignedProgressCsv.js";

const STATE_LABEL = {
  available: "Disponible",
  unassigned: "No asignado",
  not_applicable: "Sin ítems",
};

const asIso=(d)=>d instanceof Date&&Number.isFinite(d.getTime())?d.toISOString():null;
const validMetric=cell=>Number.isSafeInteger(cell.completed)&&Number.isSafeInteger(cell.total)&&cell.total>0
  && cell.completed>=0&&cell.completed<=cell.total&&Number.isFinite(cell.percent)&&cell.percent>=0&&cell.percent<=100;

/** Export only the page/columns currently visible after scope verification. No I/O. */
export function buildAssignedMatrixPageCsv({
  courseTitle,columns,rows,currentPage,pageCount,consultedAt,generatedAt=new Date(),verifiedOverview,
}={}) {
  const checked=asIso(consultedAt), generated=asIso(generatedAt);
  if(verifiedOverview!==true||!checked||!generated
      || !Number.isSafeInteger(currentPage)||!Number.isSafeInteger(pageCount)||currentPage<0||currentPage>=pageCount
      || !Array.isArray(columns)||columns.length<1||columns.length>5
      || !Array.isArray(rows)||rows.length<1||rows.length>25
      || !columns.every(c=>typeof c?.title==="string")) return null;
  const header=["Curso","Alumno","Actividad","Estado","Ítems completados","Ítems habilitados","Porcentaje habilitado",
    "Página de la matriz","Consultado (UTC)","Generado (UTC)","Alcance"];
  const records=[];
  for(const [index,{student,cells}] of rows.entries()) {
    if(!Array.isArray(cells)||cells.length!==columns.length) return null;
    const label=studentLabel(student,currentPage*25+index);
    for(const [i,cell] of cells.entries()) {
      if(!cell||!Object.hasOwn(STATE_LABEL,cell.state)||cell.state==="available"&&!validMetric(cell)) return null;
      const value=cell.state==="available"?[cell.completed,cell.total,cell.percent]:[null,null,null];
      records.push([courseTitle||"Curso",label,columns[i].title,STATE_LABEL[cell.state],...value,
        `${currentPage+1} de ${pageCount}`,checked,generated,"Solo alumnos y actividades visibles en esta página al consultar. Sin historial ni notas."]);
    }
  }
  return "\uFEFF"+[header,...records].map(row=>row.map(spreadsheetCell).join(",")).join("\r\n")+"\r\n";
}

