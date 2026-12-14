import test from "node:test";
import assert from "node:assert/strict";
import {emailAuthEnabled, safeEmailAuthNext, emailAuthTarget, emailRegistrationFields, readEmailAuthToken} from "../src/platform/emailAuth.js";

const origin="https://pyclass.example";
test("feature is off unless enabled explicitly",()=>{
  assert.equal(emailAuthEnabled({}),false);
  assert.equal(emailAuthEnabled({VITE_PYCLASS_EMAIL_AUTH:"false"}),false);
  assert.equal(emailAuthEnabled({VITE_PYCLASS_EMAIL_AUTH:"true"}),true);
});
test("keeps internal invite path and uses a safe default elsewhere",()=>{
  assert.equal(safeEmailAuthNext("/join?code=DEMO",origin),"/join?code=DEMO");
  for (const value of [null, "https://example.com", "//example.com", "/\\example.com", "/foo/../auth/callback", "/login/"]) {
    assert.equal(safeEmailAuthNext(value,origin),"/dashboard/classes");
  }
});
test("registration supplies only a display name, never access roles",()=>{
  const fields=emailRegistrationFields({email:" test@example.org ", displayName:" Alex ", password:"same string ", origin, role:"super_admin"});
  assert.deepEqual(fields,{email:"test@example.org",password:"same string ",options:{emailRedirectTo:origin+"/auth/email-confirm",data:{full_name:"Alex"}}});
  assert.equal(emailAuthTarget(origin,"recovery"),origin+"/auth/password-reset");
});
test("callback accepts only a plausible token in the fragment",()=>{
  const hash="c".repeat(64);
  assert.equal(readEmailAuthToken("#token_hash="+hash),hash);
  assert.equal(readEmailAuthToken("#token_hash=short"),null);
  assert.equal(readEmailAuthToken("#type=recovery"),null);
});
