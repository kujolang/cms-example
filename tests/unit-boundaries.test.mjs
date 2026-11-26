import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { zipSync, strToU8 } from "fflate";
import { inspectExtensionPackage } from "../lib/extension-package.ts";
import { readJsonObject } from "../lib/http-body.ts";
import { BoundedRateLimit } from "../lib/bounded-rate-limit.ts";
import { cmsServerRequest } from "../lib/cms-server-client.ts";

const originalFetch = globalThis.fetch;
const originalNodeEnv = process.env.NODE_ENV;
const originalToken = process.env.CMS_API_TOKEN;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalToken === undefined) delete process.env.CMS_API_TOKEN;
  else process.env.CMS_API_TOKEN = originalToken;
});

test("rate-limit state stays bounded and expired keys are reclaimed", () => {
  const limiter = new BoundedRateLimit(2, 100, 3);
  assert.equal(limiter.consume("a", 0), true);
  assert.equal(limiter.consume("a", 1), true);
  assert.equal(limiter.consume("a", 2), false);
  limiter.consume("b", 3);
  limiter.consume("c", 4);
  assert.equal(limiter.consume("d", 5), false);
  assert.equal(limiter.consume("a", 6), false);
  assert.equal(limiter.size, 3);
  assert.equal(limiter.consume("a", 101), true);
  assert.ok(limiter.size <= 3);
});

test("server client rejects the published development token in production", async () => {
  process.env.NODE_ENV = "production";
  delete process.env.CMS_API_TOKEN;
  globalThis.fetch = async () => { throw new Error("fetch should not be reached"); };
  await assert.rejects(cmsServerRequest("/v1"), /CMS_API_TOKEN must be configured/);
});

test("server client reports malformed upstream JSON without leaking its body", async () => {
  process.env.NODE_ENV = "test";
  process.env.CMS_API_TOKEN = "test-secret";
  globalThis.fetch = async () => new Response("<html>upstream details</html>", { status: 502 });
  await assert.rejects(cmsServerRequest("/v1"), /invalid JSON response \(502\)/);
});

test("CMS outbound requests preserve exactly one configured credential", async () => {
  process.env.CMS_API_TOKEN = "test-secret";
  globalThis.fetch = async (_url, options) => {
    assert.equal(options.redirect, "manual");
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers.get("authorization"), null);
    assert.equal(options.headers.get("x-cms-session"), "fixture-session");
    return Response.json({ ok: true, data: { verified: true } });
  };
  const result = await cmsServerRequest("/v1/auth/me", { session: "fixture-session", headers: { Authorization: "Bearer other" } });
  assert.deepEqual(result, { verified: true });
});

test("CMS outbound redirects stop before another request", async () => {
  process.env.CMS_API_TOKEN = "test-secret";
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return Response.redirect("https://other.example.test/contact", 302);
  };
  await assert.rejects(cmsServerRequest("/v1"), /redirects are not allowed/);
  assert.equal(requests, 1);
});

test("bounded JSON admission handles streaming input, types, and declared length", async () => {
  const request = (body, headers = {}) => new Request("https://cms.example.test/api", {
    method: "POST", body, duplex: "half", headers: { "content-type": "application/json", ...headers },
  });
  assert.deepEqual(await readJsonObject(request('{"hello":"world"}'), 32), { hello: "world" });
  await assert.rejects(readJsonObject(request("[]"), 16), { status: 400 });
  await assert.rejects(readJsonObject(request("{}", { "content-length": "17" }), 16), { status: 413 });
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(12));
      controller.enqueue(new Uint8Array(12));
      controller.close();
    },
  });
  await assert.rejects(readJsonObject(request(stream), 16), { status: 413 });
});

test("extension ZIP inspection verifies the manifest and the exact upload bytes", async () => {
  const manifest = { schema: "kujo.plugin/v1", key: "fixture" };
  const compressed = zipSync({
    "kujo-plugin.json": strToU8(JSON.stringify(manifest)),
    "assets/notes.txt": strToU8("Example fixture."),
  }, { level: 6 });
  const bundle = await inspectExtensionPackage(new File([compressed], "fixture.zip"));
  assert.equal(bundle.kind, "plugin");
  assert.deepEqual(bundle.manifest, manifest);
  assert.deepEqual(bundle.bytes, compressed);
  assert.equal(bundle.package.file_count, 2);
  assert.match(bundle.package.sha256, /^[0-9a-f]{64}$/);
  await assert.rejects(inspectExtensionPackage(new File([compressed.subarray(0, -1)], "incomplete.zip")), /ZIP archive/);
});
