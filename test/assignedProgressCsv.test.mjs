import test from "node:test";
import assert from "node:assert/strict";
import { buildAssignedProgressCsv } from "../src/platform/assignedProgressCsv.js";
import { buildStudentActivityLearningSummaries } from "../src/platform/learningStatus.js";
import { listSnapshotItems } from "../src/platform/activityItemProgress.js";
import { selectActivityProgressStudents } from "../src/platform/activityAudience.js";

function readCsv(csv) {
  const rows = csv.slice(1).trimEnd().split("\r\n").map(line => {
    const fields = [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)];
    return fields.map((m)=>m[1]?.replaceAll('""','"')??m[2]);
  });
  const headers = rows[0];
  return rows.slice(1).map(row => Object.fromEntries(headers.map((col, i)=>[col,row[i]])));
}
const time = new Date("2026-12-16T09:30:00Z");

test("export matches 36/50 and 50/50 and includes only verified assigned rows", () => {
  const distribution = [["material",18,14],["video",10,8],["exercise",12,8],["assignment",5,3],["quiz",3,2],["assessment",2,1]];
  const items = distribution.flatMap(([type, total, done])=>Array.from({length:total},(_,i)=>({id:type+"-"+i,type,done:i<done})));
  const activity = {id:"private-snapshot",content_snapshot:{sourceType:"lesson",items}};
  const students=[
    {user_id:"private-one",name:"Ana ficticia",email:"ana@ejemplo.invalid"},
    {user_id:"private-two",name:"Bruno ficticio",email:"bruno@ejemplo.invalid"},
    {user_id:"private-three",name:"Ajeno ficticio",email:"ajeno@ejemplo.invalid"},
  ];
  const records=items.flatMap(item=>students.filter((s,i)=>i!==0||item.done).map(s=>({
    activity_id:activity.id,user_id:s.user_id,snapshot_item_id:item.id,status:"completed",
  })));
  const summaries = buildStudentActivityLearningSummaries({
    activity, students:selectActivityProgressStudents(students,{scope:"subset",ids:new Set(["private-one","private-two"])}),
    progressRows:records,
  });
  const csv = buildAssignedProgressCsv({courseTitle:"Curso ficticio",activityTitle:"Trabajo ficticio",
    snapshotItems:listSnapshotItems(activity.content_snapshot),summaries,generatedAt:time,consultedAt:time});
  const result = readCsv(csv);
  assert.equal(result.length,2);
  assert.deepEqual(result.map(r=>[r.Alumno,r["Habilitado: completados"],r["Habilitado: total"],r["Habilitado: porcentaje"]]),
    [["Ana ficticia","36","50","72"],["Bruno ficticio","50","50","100"]]);
  assert.equal(result[0]["Videos: completados"],"8");
  assert.equal(result[0]["Lecturas: total"],"18");
  assert.equal(result[0]["Opcional: porcentaje"],"");
  assert.equal(result[0]["Ejemplos: total"],"");
  assert.equal(result[0]["Generado (UTC)"],"2026-12-16T09:30:00.000Z");
  assert.equal(result[0].Curso,"Curso ficticio");
  assert.doesNotMatch(csv,/private-|Ajeno ficticio|@ejemplo|Calificación/i);
});

test("spreadsheet text, aliases and missing facts stay safe", () => {
  const snapshotItems=[{snapshotItemId:"m",type:"material",config:{required:false}}];
  const summaries=[
    {student:{name:" \t=1+1",email:"teacher-fixture@ejemplo.invalid"},learning:{items:{m:{progress:{status:"not_started"}}}}},
    {student:{name:"alumno.alias",email:"Alumno.Alias@ejemplo.invalid"},learning:null},
  ];
  const csv=buildAssignedProgressCsv({courseTitle:'Curso, "A"',activityTitle:"Segunda\nlínea",snapshotItems,summaries,generatedAt:time});
  const [first,second]=readCsv(csv);
  assert.equal(first.Alumno,"'=1+1");
  assert.equal(first.Curso,'Curso, "A"');
  assert.equal(first.Actividad,"Segunda línea");
  assert.equal(first["Obligatorio: porcentaje"],"");
  assert.equal(first["Opcional: porcentaje"],"0");
  assert.equal(second.Alumno,"Alumno 2");
  assert.equal(second["Habilitado: porcentaje"],"");
  assert.equal(second["Límite del informe"],"Datos de progreso no disponibles");
  assert.doesNotMatch(csv,/@ejemplo|alumno\.alias/i);
  assert.equal(buildAssignedProgressCsv({snapshotItems,summaries:[]}),null);
});
