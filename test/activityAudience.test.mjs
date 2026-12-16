import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchActivityProgressAudience,
  selectActivityProgressStudents,
} from "../src/platform/activityAudience.js";
import { buildStudentActivityLearningSummaries } from "../src/platform/learningStatus.js";

const reply = (data) => ({ data, error: null });
function client(mode, role, rows, count) {
  const calls = [];
  return {
    calls,
    rpc(name, input) {
      calls.push([name, input]);
      if (name === "activity_has_assignees") return mode;
      assert.equal(name, "is_course_teacher");
      return role;
    },
    from(name) {
      assert.equal(name, "activity_assignees");
      return {
        select(fields, opts) {
          assert.equal(fields, "user_id");
          assert.deepEqual(opts, { count: "exact" });
          return {
            eq(column, value) {
              assert.deepEqual([column, value], ["activity_id", "lesson"]);
              calls.push(["assignees"]);
              return { data: rows, count, error: null };
            },
          };
        },
      };
    },
  };
}
const roster = [{user_id:"a"}, {user_id:"b"}];
const read = (sb) => fetchActivityProgressAudience("course", "lesson", sb);

test("course-wide assignments retain the full roster without an assignee table query", async () => {
  const sb = client(reply(false));
  const audience = await read(sb);
  assert.deepEqual(selectActivityProgressStudents(roster, audience), roster);
  assert.deepEqual(sb.calls, [["activity_has_assignees", {p_activity_id:"lesson"}]]);
});

test("only assigned learners enter the panel calculations even with stale activity progress", async () => {
  const sb = client(reply(true), reply(true), [{user_id:"a"}, {user_id:"former"}], 2);
  const audience = await read(sb);
  assert.deepEqual(sb.calls.map(([name])=>name), ["activity_has_assignees", "is_course_teacher", "assignees"]);
  const activity = {id:"lesson",content_snapshot:{sourceType:"lesson",items:[{id:"first",type:"material"}]}};
  const summaries = buildStudentActivityLearningSummaries({
    activity,
    students: selectActivityProgressStudents(roster, audience),
    progressRows: [{activity_id:"lesson",user_id:"b",snapshot_item_id:"first",status:"completed"}],
  });
  assert.deepEqual(summaries.map(s => [s.student.user_id, s.learning.content.progress.percent]), [["a",0]]);
});

test("a role without the full teacher view cannot treat its RLS-filtered count as complete", async () => {
  const sb = client(reply(true), reply(false), [{user_id:"a"}], 1);
  assert.deepEqual(await read(sb), {scope:"unknown"});
  assert.equal(sb.calls.length, 2);
});

test("missing, partial, duplicate and rejected results are unknown, never all", async () => {
  const cases = [
    client(reply(null)),
    client({error:{message:"RPC not available"}}),
    client(reply(true), {error:{message:"denied"}}),
    client(reply(true), reply(true), [{user_id:"a"}], 2),
    client(reply(true), reply(true), [{user_id:"a"},{user_id:"a"}], 2),
    client(reply(true), reply(true), [{user_id:"a"}], null),
    client(reply(true), reply(true), [], 0),
    {rpc: async () => {throw new Error("Network unavailable");}},
  ];
  for(const sb of cases) {
    const audience = await read(sb);
    assert.deepEqual(audience, {scope:"unknown"});
    assert.deepEqual(selectActivityProgressStudents(roster, audience), []);
  }
});
