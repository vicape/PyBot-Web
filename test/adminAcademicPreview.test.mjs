import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACADEMIC_PREVIEW_MODES,
  academicPreviewMode,
  getAcademicVisibility,
  selectAdminActivityPreview,
} from "../src/platform/adminAcademicPreview.js";
import { fetchAdminAcademicDetail } from "../src/platform/adminApi.js";

test("the three previews use explicit modes and unknown modes fall back to the existing reader", () => {
  assert.deepEqual(Object.values(ACADEMIC_PREVIEW_MODES).map((x) => x.label), ["Visitante","Alumno","Creador"]);
  assert.equal(academicPreviewMode("student"), "student");
  assert.equal(academicPreviewMode("impersonate"), "creator");
});

test("preview does not present private, course-only or draft content as public", () => {
  assert.equal(getAcademicVisibility({ visibility:"community", status:"published" }),"Disponible en Comunidad");
  assert.match(getAcademicVisibility({ visibility:"community", status:"draft" }), /no visible/);
  assert.match(getAcademicVisibility({ visibility:"private", status:"published" }), /Privado/);
  assert.match(getAcademicVisibility({ visibility:"courses", status:"published" }), /no público/);
});

test("student reader prefers the assigned snapshot over the mutable source lesson", () => {
  const snapshot = { sourceType:"lesson", title:"Assigned copy" };
  const item = { content_snapshot:snapshot, content_lesson_id:"source-lesson" };
  assert.deepEqual(selectAdminActivityPreview(item), { kind:"snapshot", snapshot });
  assert.deepEqual(selectAdminActivityPreview({ ...item, content_snapshot:{ sourceType:"unknown" } }), { kind:"lesson", id:"source-lesson" });
  assert.deepEqual(selectAdminActivityPreview({}), { kind:"activity" });
});

test("activity preview requests only read fields from the existing activity record", async () => {
  const calls=[];
  const id="e3000000-0000-4000-8000-000000000001";
  const api={
    from(name){calls.push(["table",name]);return this;},
    select(cols){calls.push(["select",cols]);return this;},
    eq(field,value){calls.push(["eq",field,value]);return this;},
    maybeSingle(){return {data:{id,content_snapshot:{sourceType:"lesson"}}};},
  };
  const result=await fetchAdminAcademicDetail("activityPreview",id,api);
  assert.equal(result.error,null);
  assert.deepEqual(calls,[
    ["table","activities"],["select","id,title,description,starter_code,content_lesson_id,content_snapshot"],["eq","id",id],
  ]);
});

test("student preview disables submissions, progress and engagement by using the non-interactive reader", () => {
  const source=readFileSync(new URL("../src/components/admin/SuperAdminAcademicReadPanel.jsx",import.meta.url),"utf8");
  const student=source.slice(source.indexOf("function StudentActivityPreview"),source.indexOf("function AcademicRow"));
  assert.match(student, /<SnapshotViewer[^>]*interactive=\{false\}/);
  assert.doesNotMatch(student, /on(?:Submit|Complete|Start)Item|engagement=|progressByItemId=/);
});
