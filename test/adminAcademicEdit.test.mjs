import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { academicEditSpec, academicEditValues, changedAcademicFields } from "../src/platform/adminAcademicEdit.js";
import { saveAdminAcademicEdit } from "../src/platform/adminApi.js";

const id = "e3000000-0000-4000-8000-000000000001";

test("edit forms are defined only for bounded academic resources", () => {
  assert.equal(academicEditSpec("profiles"), null);
  assert.equal(academicEditSpec("submissions"), null);
  assert.equal(academicEditSpec("contents")[0], "content");
  assert.deepEqual(academicEditValues("item", {
    title:"Material", content:{body:"text",document_json:[],hidden:"not editable"}, config:{required:true}
  }),{title:"Material",body:"text",document:[]});
});

test("a draft preserves untouched fields and sends only explicit allowed keys", () => {
  assert.deepEqual(changedAcademicFields({title:"A",description:null,document:[]}, {
    title:"B",document:[],visibility:"community",owner_id:id
  }),{title:"B"});
});

test("the new editor calls the guarded RPC, not a general table update", async () => {
  const calls=[];
  const client={rpc(name,params){calls.push({name,params});return {data:{title:"Updated",description:null}};}};
  const result=await saveAdminAcademicEdit("contents",id,{title:"Original",description:null},{title:"Updated"},client);
  assert.equal(result.error,null);
  assert.deepEqual(calls,[{name:"admin_edit_academic_record",params:{
    p_kind:"content",p_id:id,p_expected:{title:"Original",description:null},p_patch:{title:"Updated"}
  }}]);
  assert.ok((await saveAdminAcademicEdit("profiles",id,{},{},client)).error);
  assert.equal(calls.length,1);
});

test("creator is the only preview mode rendering the new edit action", () => {
  const source=readFileSync(new URL("../src/components/admin/SuperAdminAcademicReadPanel.jsx",import.meta.url),"utf8");
  assert.match(source,/mode === "creator" && academicEditSpec\(section\) \? \(/);
});

test("migration checks the caller role before updates and grants only restricted RPC execution", () => {
  const url = new URL("../supabase/migrations/",import.meta.url);
  const migrationName="20261213134458_admin_academic_scoped_edit.sql";
  const sql=readFileSync(new URL(migrationName,url),"utf8");
  assert.match(sql,/security definer set search_path = ''/i);
  assert.ok(sql.indexOf("public.is_super_admin()") < sql.indexOf("update public.learning_contents"));
  assert.match(sql,/for update/i);
  assert.match(sql,/v_current is distinct from p_expected/i);
  assert.doesNotMatch(sql,/grant (?:update|insert|delete|all)\b/i);
  assert.doesNotMatch(sql,/set\s+(?:owner_id|visibility|is_super_admin)\s*=/i);
});
