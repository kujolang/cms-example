import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchCms } from "../lib/cms-server-client.ts";

test("a saturated CMS can recover a read within the original deadline", async t => {
  const calls = [];
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: url.href, options });
    return new Response("", { status: calls.length === 1 ? 503 : 200 });
  });
  assert.equal((await fetchCms("/v1/users")).status, 200);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(calls[0].url, calls[1].url);
  assert.equal(calls[0].options.signal, calls[1].options.signal);
  assert.equal(calls[1].options.redirect, "manual");
});

test("overload backoff stops after one retry and respects explicit server policy", async t => {
  let headers = {};
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503, headers }));
  assert.equal((await fetchCms("/v1/users")).status, 503);
  assert.equal(fetch.mock.callCount(), 2);
  await fetchCms("/v1/entries", { method: "POST", body: "{}" });
  assert.equal(fetch.mock.callCount(), 3);
  headers = { "retry-after": "30" };
  await fetchCms("/v1/users");
  assert.equal(fetch.mock.callCount(), 4);
});

test("Kujo's one-second request pool backoff is honored before retry", async t => {
  const started = performance.now();
  const times = [];
  t.mock.method(globalThis, "fetch", async () => {
    times.push(performance.now() - started);
    return times.length === 1 ? new Response("Service Unavailable", {status:503, headers:{"Retry-After":"1"}}) : new Response("ready");
  });
  assert.equal((await fetchCms("/v1/webmcp")).status, 200);
  assert.equal(times.length,2);
  assert.ok(times[1] - times[0] >= 999);
});
