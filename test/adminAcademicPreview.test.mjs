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

test("catalog scopes default to all only for an actual SuperAdmin and preserve Mis cursos links", async () => {
  const { resolveCourseCatalog } = await import("../src/platform/uxIaHelpers.js");
  for (const role of [false, "superadmin", null, 1]) {
    for (const catalog of ["all", "people", "mine", null]) {
      assert.equal(resolveCourseCatalog(role, catalog, ""), "mine");
    }
  }
  assert.equal(resolveCourseCatalog(true, null, ""), "all");
  assert.equal(resolveCourseCatalog(true, null, "#mis-cursos"), "mine");
  assert.equal(resolveCourseCatalog(true, "people", ""), "people");
  assert.equal(resolveCourseCatalog(true, "mine", ""), "mine");
});

test("catalog resolves the recorded course creator's display name and no identifier fallback for the card", async () => {
  const { fetchAdminAcademicPage } = await import("../src/platform/adminApi.js");
  const creator = "e3000000-0000-4000-8000-000000000001";
  const missing = "e3000000-0000-4000-8000-000000000002";
  const calls = [];
  const mock = {
    from(table) { calls.push(table); return this; },
    select(fields) { calls.push(fields); return this; },
    order() { return this; },
    limit(size) {
      assert.equal(size, 51);
      return { data: [
        { id: "a", title: "Course A", created_by: creator },
        { id: "b", title: "Course B", created_by: missing },
        { id: "c", title: "Imported Course", created_by: null },
      ] };
    },
    in(field, ids) {
      assert.equal(field, "id");
      assert.deepEqual(ids, [creator, missing]);
      return { data: [{ id: creator, display_name: " Ana Pérez " }] };
    },
  };
  const result = await fetchAdminAcademicPage("courses", {}, mock);
  assert.equal(result.error, null);
  assert.deepEqual(result.rows.map((r) => r.author_name), ["Ana Pérez", null, null]);
  assert.deepEqual(calls, ["courses", "id,title,org_id,created_by", "profiles", "id,display_name"]);
});

test("menu catalogs scope authors, institution course IDs and Community publications before pagination", async () => {
  const { fetchAdminAcademicPage } = await import("../src/platform/adminApi.js");
  const id = "e3000000-0000-4000-8000-000000000001";
  const calls = [];
  const client = {
    from(table) { calls.push(["table", table]); return this; },
    select() { return this; },
    or(value) { calls.push(["or", value]); return this; },
    eq(...args) { calls.push(["eq", ...args]); return this; },
    order() { return this; },
    limit(size) { calls.push(["limit", size]); return { data: [] }; },
  };
  await fetchAdminAcademicPage("community", { authorId: id }, client);
  assert.deepEqual(calls.splice(0), [
    ["table", "learning_contents"],
    ["or", `original_creator_id.eq.${id},and(original_creator_id.is.null,owner_id.eq.${id})`],
    ["eq", "visibility", "community"], ["eq", "status", "published"], ["limit", 51],
  ]);
  await fetchAdminAcademicPage("institutionCourses", { parentId: id }, client);
  assert.deepEqual(calls.splice(0), [["table", "courses"], ["eq", "org_id", id], ["limit", 51]]);
  await fetchAdminAcademicPage("institutions", { authorId: id }, client);
  assert.deepEqual(calls.splice(0), [["table", "organizations"], ["eq", "created_by", id], ["limit", 51]]);
  assert.equal((await fetchAdminAcademicPage("rubrics", { authorId: "invalid" }, client)).error, "Autor no válido.");
  assert.deepEqual(calls, []);
});

test("SuperAdmin unit catalog reads lessons from the current schema and pages by unit and position", async () => {
  const { fetchAdminAcademicPage } = await import("../src/platform/adminApi.js");
  const unit = "e3000000-0000-4000-8000-000000000021";
  const ids = Array.from({ length: 51 }, (_, n) => `e3000000-0000-4000-8000-${String(n + 100).padStart(12, "0")}`);
  const known = new Set(["id", "title", "description", "position"]);
  const calls = [];
  const client = {
    from(table) { calls.push(["table", table]); return this; },
    select(fields) {
      calls.push(["select", fields]);
      for (const key of fields.split(",")) {
        assert.ok(known.has(key), `column content_lessons.${key} does not exist`);
      }
      return this;
    },
    eq(...args) { calls.push(["eq", ...args]); return this; },
    order(name) { calls.push(["order", name]); return this; },
    or(filter) { calls.push(["cursor", filter]); return this; },
    limit(count) {
      assert.equal(count, 51);
      return { data: ids.map((id, i) => ({ id, title: `Lección ${i + 1}`, position: i })) };
    },
  };
  const result = await fetchAdminAcademicPage("lessons", { parentId: unit }, client);
  assert.equal(result.error, null);
  assert.equal(result.rows.length, 50);
  assert.equal(result.rows[0].title, "Lección 1");
  assert.deepEqual(result.nextCursor, { id: ids[49], order: 49 });
  assert.deepEqual(calls.splice(0), [
    ["table", "content_lessons"], ["select", "id,title,description,position"],
    ["eq", "unit_id", unit], ["order", "position"], ["order", "id"],
  ]);
  await fetchAdminAcademicPage("lessons", { parentId: unit, cursor: result.nextCursor }, client);
  assert.ok(calls.some(([kind, query]) => kind === "cursor" && query.includes(ids[49])));
});
