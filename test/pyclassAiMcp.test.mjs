import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import handler from "../api/pyclass/v1/mcp.js";

const fixture = "Bearer pca_" + "a".repeat(64);
const key = "mcp-test-001";
const draft = { title: "Curso de prueba", course: { title: "ESP32" } };
const call = { name: "submit_pyclass_draft", arguments: { idempotency_key: key, draft } };
function createReq(body, opts = {}) {
  return {
    method: opts.method ?? "POST",
    headers: { "content-type": "application/json", authorization: fixture, ...opts.headers },
    body,
  };
}
function msg(method, params = {}, id = 1) { return { jsonrpc: "2.0", id, method, params }; }
async function run(body, opts) {
  const response = { headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(n) { this.statusCode = n; return this; }, json(payload) { this.payload = payload; }, end() {} };
  await handler(createReq(body, opts), response);
  return response;
}
const contract = JSON.parse(readFileSync(new URL("../docs/pyclass-ai-drafts.openapi.json", import.meta.url)));
function expand(x) {
  if (Array.isArray(x)) return x.map(expand);
  if (!x || typeof x !== "object") return x;
  if (x.$ref) return expand(contract.components.schemas[x.$ref.split("/").at(-1)]);
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, expand(v)]));
}

test("one public contract: MCP schema mirrors REST, with one write tool", async () => {
  process.env.PYCLASS_AI_DRAFTS_ENABLED = "true";
  const init = await run(msg("initialize", { protocolVersion: "2025-06-18" }));
  assert.equal(init.payload.result.protocolVersion, "2025-06-18");
  assert.deepEqual(init.payload.result.capabilities, { tools: {} });
  const fallback = await run(msg("initialize", { protocolVersion: "2099-12-30" }));
  assert.equal(fallback.payload.result.protocolVersion, "2025-11-25");
  const list = await run(msg("tools/list"));
  assert.equal(list.payload.result.tools.length, 1);
  const [t] = list.payload.result.tools;
  assert.equal(t.name, "submit_pyclass_draft");
  assert.deepEqual(t.inputSchema.properties.draft, expand(contract.components.schemas.Draft));
  assert.equal(t.annotations.readOnlyHint, false);
  assert.equal((await run(msg("resources/list"))).payload.error.code, -32601);
});

test("transport rejects invalid wire requests, origins and missing credentials without invoking storage", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => { throw Error("Unexpected storage call"); });
  assert.equal((await run({}, { method: "GET" })).statusCode, 405);
  assert.equal((await run(msg("tools/call", call), { headers: { origin: "https://other.invalid" } })).statusCode, 403);
  assert.equal((await run(msg("tools/list"), { headers: { "mcp-protocol-version": "2099-12-30" } })).statusCode, 400);
  assert.equal((await run(msg("tools/call", call), { headers: { authorization: undefined } })).statusCode, 401);
  assert.equal((await run(msg("tools/call", call), { headers: { authorization: "Bearer user-session-token" } })).statusCode, 401);
  assert.equal((await run("{")).payload.error.code, -32700);
  assert.equal((await run(" ".repeat(104000))).statusCode, 413);
  const notification = msg("tools/call", call);
  delete notification.id;
  assert.equal((await run(notification)).statusCode, 202);
  assert.equal(upstream.mock.callCount(), 0);
});

test("requests go through the existing write guard; receipt never grants publish or assign", async (t) => {
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "example-anon";
  let replayed = false;
  const mock = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url.pathname, "/rest/v1/rpc/pyclass_ai_submit_draft");
    assert.equal(opts.headers.apikey, "example-anon");
    assert.deepEqual(JSON.parse(opts.body), { p_token: fixture.split(" ")[1], p_request_key: key, p_draft: draft });
    const result = Response.json({ draft_id: "draft-123", replayed });
    replayed = true;
    return result;
  });
  const one = await run(msg("tools/call", call, "a"));
  const retry = await run(msg("tools/call", call, "b"));
  assert.equal(mock.mock.callCount(), 2);
  assert.equal(one.payload.id, "a");
  assert.equal(one.payload.result.structuredContent.draft_id, retry.payload.result.structuredContent.draft_id);
  assert.equal(one.payload.result.structuredContent.replayed, false);
  assert.equal(retry.payload.result.structuredContent.replayed, true);
  assert.equal(one.payload.result.structuredContent.published, false);
  assert.equal(one.payload.result.structuredContent.assigned, false);
  assert.equal(one.payload.result.structuredContent.inbox_url, "https://pybot-web.vercel.app/dashboard/ai-drafts");
  assert.ok(!JSON.stringify(one.payload).includes(fixture));
});

test("expired/revoked and invalid inputs preserve the existing API guard", async (t) => {
  const data = [
    Response.json({code:"PT401",message:"not allowed"}, {status:401}),
    Response.json({code:"PT422",message:"materials.title"}, {status:422}),
    Response.json({code:"PT409",message:"conflict"}, {status:409}),
    Response.json({code:"PT429",message:"quota"}, {status:429}),
    Response.json({code:"other",message:"internal hidden text"}, {status:500}),
  ];
  t.mock.method(globalThis, "fetch", async () => data.shift());
  const a = await run(msg("tools/call", call));
  assert.equal(a.statusCode, 401);
  assert.match(a.headers["WWW-Authenticate"], /^Bearer/);
  for (const [expected, field] of [["invalid_draft","materials.title"],["idempotency_conflict"],["draft_quota_reached"],["temporarily_unavailable"]]) {
    const r = await run(msg("tools/call", call));
    assert.equal(r.payload.result.isError, true);
    assert.equal(r.payload.result.structuredContent.error, expected);
    assert.equal(r.payload.result.structuredContent.field, field);
    assert.ok(!JSON.stringify(r.payload).includes("internal hidden text"));
  }
});

test("release switch also gates the MCP transport", async () => {
  const previous = process.env.PYCLASS_AI_DRAFTS_ENABLED;
  process.env.PYCLASS_AI_DRAFTS_ENABLED = "false";
  try { assert.equal((await run(msg("tools/list"))).statusCode, 404); }
  finally { process.env.PYCLASS_AI_DRAFTS_ENABLED = previous; }
});
