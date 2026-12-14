import assert from "node:assert/strict";
import test from "node:test";
import { isNativeEmailRecoveryUrl, observeNativeEmailRecovery } from "../src/platform/emailAuth.js";
const valid = "860a8722-1d2a-4da7-b55b-e0545957adcf";
const url = path => new URL(path, "https://example.test");
function fake(event, eventId="X", realId="X", initError=null) {
  let cb;
  let unsubscribed=false;
  return {
    get unsubscribed() { return unsubscribed; },
    onAuthStateChange(fn) { cb=fn; return {data:{subscription:{unsubscribe(){unsubscribed=true;}}}}; },
    async initialize() {
      if (event) setTimeout(()=>cb(event,{user:{id:eventId}}),0);
      return {error:initError};
    },
    async getUser(){return {data:{user:{id:realId}},error:null};},
  };
}
test("native callback accepts one valid code only on the email recovery route",()=>{
  assert.equal(isNativeEmailRecoveryUrl(url("/auth/password-reset?code="+valid)),true);
  for(const path of ["/auth/callback?code="+valid,"/auth/password-reset?code=garbage","/auth/password-reset?code="+valid+"&error_code=otp_expired","/auth/password-reset?code="+valid+"&code="+valid,"/auth/password-reset?code="+valid+"#token_hash=foo"]) assert.equal(isNativeEmailRecoveryUrl(url(path)),false);
});
test("the provider's recovery event and matching verified user are required",async()=>{
  const a=fake("PASSWORD_RECOVERY");
  assert.equal((await observeNativeEmailRecovery(a,50)).user.id,"X");
  assert.equal(a.unsubscribed,true);
  assert.equal(await observeNativeEmailRecovery(fake("SIGNED_IN"),20),null);
  assert.equal(await observeNativeEmailRecovery(fake("PASSWORD_RECOVERY","X","Y"),50),null);
  assert.equal(await observeNativeEmailRecovery(fake(null,"X","X",{message:"invalid"}),20),null);
});
