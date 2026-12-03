// Run: node --test tests/
// analyze-start calls the background function over HTTP; on a private
// Netlify site that call must carry the visitor's login, or it gets 401.
import test from "node:test";
import assert from "node:assert/strict";
import { forwardedAuth } from "../netlify/functions/analyze-start.mjs";

test("visitor's cookie and password header are passed on", () => {
  const request = new Request("https://example.netlify.app/.netlify/functions/analyze-start", {
    headers: { cookie: "nf_jwt=abc", authorization: "Basic dXNlcjpwYXNz", "x-other": "1" }
  });
  assert.deepEqual(forwardedAuth(request), { cookie: "nf_jwt=abc", authorization: "Basic dXNlcjpwYXNz" });
});

test("public site: nothing extra is sent", () => {
  assert.deepEqual(forwardedAuth(new Request("https://example.netlify.app/")), {});
});
