import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fetchAdminAcademicPage, fetchAdminAcademicDetail } from "../src/platform/adminApi.js";

const id = (n) => `e3000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const mock = (results) => {
  const calls = [];
  return {
    calls,
    from(table) {
      calls.push(["from", table]);
      const chain = {};
      for (const method of ["select","eq","order","gt","or","limit","in","maybeSingle"]) {
        chain[method] = (...args) => { calls.push([method,...args]); return chain; };
      }
      chain.then = (resolve) => resolve(results.shift());
      return chain;
    },
  };
};

test("catalog limits page size and continues after a stable id, with owner details", async () => {
  const records = Array.from({ length:51 }, (_, i) => ({ id:id(i+1), owner_id:id(900), title:"Course reading" }));
  const client = mock([
    { data: records }, { data: [{ id:id(900), display_name:"Owner" }] },
    { data: [records[50]] }, { data: [] },
  ]);
  const first = await fetchAdminAcademicPage("contents",{},client);
  assert.equal(first.rows.length,50);
  assert.equal(first.rows[0].owner_name,"Owner");
  assert.deepEqual(first.nextCursor,{id:id(50),order:null});
  const last = await fetchAdminAcademicPage("contents",{cursor:first.nextCursor},client);
  assert.equal(last.rows.length,1);
  assert.equal(last.nextCursor,null);
  assert.ok(client.calls.some(([m,col,n]) => m==="gt" && col==="id" && n===id(50)));
  assert.ok(client.calls.some(([m,max]) => m==="limit" && max===51));
});

test("child pages retain parent and break position ties with the id", async () => {
  const client = mock([{ data:[] }]);
  const r = await fetchAdminAcademicPage("lessons",{parentId:id(1),cursor:{order:3,id:id(2)}},client);
  assert.equal(r.error,null);
  assert.deepEqual(client.calls.filter(([m])=>["eq","or","order"].includes(m)),[
    ["eq","unit_id",id(1)],["order","position",{ascending:true}],
    ["or",`position.gt.3,and(position.eq.3,id.gt.${id(2)})`],["order","id",{ascending:true}],
  ]);
});

test("unknown sections, malformed ids and malformed positions never query", async () => {
  const client = mock([]);
  for (const result of [
    await fetchAdminAcademicPage("submissions",{},client),
    await fetchAdminAcademicPage("items",{parentId:"invalid"},client),
    await fetchAdminAcademicPage("items",{parentId:id(1),cursor:{id:id(2),order:"bad"}},client),
    await fetchAdminAcademicDetail("profile",id(1),client),
  ]) assert.ok(result.error);
  assert.deepEqual(client.calls,[]);
});

test("permission and missing detail errors remain visible without an empty successful result", async () => {
  const client = mock([{ error:{message:"permission denied"} },{data:null}]);
  assert.equal((await fetchAdminAcademicPage("courses",{},client)).error,"permission denied");
  assert.ok((await fetchAdminAcademicDetail("item",id(1),client)).error);
});

test("migration adds SELECT policies only; role checks and authenticated scope are mandatory", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261213133148_superadmin_academic_read.sql", import.meta.url),"utf8");
  assert.equal((sql.match(/create policy /gi)||[]).length,9);
  assert.equal((sql.match(/for select to authenticated using/gi)||[]).length,9);
  assert.match(sql,/before insert or update on public.profiles/i);
  assert.match(sql,/errcode\s*=\s*'42501'/i);
  assert.doesNotMatch(sql,/\bgrant\s+(?:update|all|insert|delete)\b/i);
});
