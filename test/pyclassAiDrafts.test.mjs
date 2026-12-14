import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import handler from "../api/pyclass/v1/drafts.js";

const schema = JSON.parse(await readFile(new URL("../docs/pyclass-ai-drafts.openapi.json", import.meta.url)));
const example = JSON.parse(await readFile(new URL("../docs/examples/pyclass-ai-sensores.json", import.meta.url)));
const sampleToken = "pca_" + "a".repeat(64);
const fakePublicKey = "sb_publishable_test_only";

function request(overrides = {}) {
  return {
    method: "POST", headers: {
      "content-type": "application/json; charset=utf-8",
      "authorization": "Bearer " + sampleToken,
      "idempotency-key": "test-draft-0001",
    },
    body: example,
    ...overrides,
  };
}

async function invoke(req) {
  const result = { headers: {} };
  const response = {
    setHeader(name, value) { result.headers[name] = value; },
    status(status) { result.status = status; return this; },
    json(body) { result.body = body; return this; },
  };
  await handler(req, response);
  return result;
}

test("API is disabled by default and accepts POST only once enabled", async (t) => {
  t.mock.method(globalThis, "fetch", () => { throw new Error("should never call upstream"); });
  delete process.env.PYCLASS_AI_DRAFTS_ENABLED;
  assert.equal((await invoke(request())).status, 404);
  process.env.PYCLASS_AI_DRAFTS_ENABLED = "true";
  const response = await invoke(request({ method: "GET" }));
  assert.equal(response.status, 405);
  assert.equal(response.headers.Allow, "POST");
});

test("HTTP boundary rejects malformed credentials, idempotency, media type and payload", async (t) => {
  process.env.PYCLASS_AI_DRAFTS_ENABLED = "true";
  const fetch = t.mock.method(globalThis, "fetch");
  const check = async (overrides, status) => assert.equal((await invoke(request(overrides))).status, status);
  await check({headers:{}}, 401);
  await check({headers:{...request().headers,"idempotency-key":"invalid!"}}, 400);
  await check({headers:{...request().headers,"content-type":"text/plain"}}, 415);
  await check({body:"{"}, 400);
  await check({body:{text:"x".repeat(98304)}}, 413);
  assert.equal(fetch.mock.callCount(),0);
});

test("forwards only capability, idempotency key and draft; maps creation, replay and errors", async (t) => {
  process.env.PYCLASS_AI_DRAFTS_ENABLED = "true";
  process.env.VITE_SUPABASE_URL = "https://test.example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = fakePublicKey;
  const fetch = t.mock.method(globalThis, "fetch", async (url, config) => {
    assert.equal(String(url),"https://test.example.invalid/rest/v1/rpc/pyclass_ai_submit_draft");
    assert.equal(config.headers.apikey,fakePublicKey);
    assert.equal(config.headers.Authorization,undefined);
    assert.deepEqual(JSON.parse(config.body), {p_token:sampleToken,p_request_key:"test-draft-0001",p_draft:example});
    return Response.json({draft_id:"2cffd359-715b-4479-90b3-4ac0be883f80",replayed:false, private:"hidden"});
  });
  const created = await invoke(request());
  assert.equal(created.status,201);
  assert.equal(created.headers["Cache-Control"],"no-store");
  assert.deepEqual(Object.keys(created.body),["draft_id","status","replayed"]);
  fetch.mock.mockImplementation(async () => Response.json({draft_id:"same",replayed:true}));
  assert.equal((await invoke(request())).status,200);
  for (const status of [401,409,413,422,429]) {
    fetch.mock.mockImplementation(async () => Response.json({code:`PT${status}`,message:"rubrics.level.points"},{status}));
    assert.equal((await invoke(request())).status,status);
  }
  fetch.mock.mockImplementation(async () => Response.json({code:"unexpected",message:sampleToken},{status:500}));
  const hidden = await invoke(request());
  assert.equal(hidden.status,503);
  assert.equal(JSON.stringify(hidden).includes(sampleToken),false);
});

test("OpenAPI has only one write operation and a real demo package", () => {
  const { paths } = schema;
  assert.deepEqual(Object.keys(paths), ["/api/pyclass/v1/drafts"]);
  assert.deepEqual(Object.keys(paths["/api/pyclass/v1/drafts"]), ["post"]);
  assert.deepEqual(paths["/api/pyclass/v1/drafts"].post.requestBody.content["application/json"].example,example);
});
